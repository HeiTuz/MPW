#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";
import { lowerPrompt, normalizeLayerName, patchSeedreamPrompt, segmentSeedreamPrompt, runCli } from "./lower_prompt.mjs";
import { compileLook } from "./read_look.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = path.join(root, "scripts", "lower_prompt.mjs");
const checkerPath = path.join(root, "scripts", "check_prompt.mjs");

const SEEDREAM_KEEP_CLAUSE =
  "Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it.";

const EXAMPLE_SPECS = [
  {
    file: "examples/studio-portrait.prompt.txt",
    personaSnippet: "22-year-old East Asian woman",
  },
  {
    file: "examples/daily-selfie.prompt.txt",
    personaSnippet: "East Asian man in his thirties",
  },
  {
    file: "examples/male-tailored-editorial.prompt.txt",
    personaSnippet: "24-year-old East Asian man",
  },
  {
    file: "examples/greenhouse-portrait.prompt.txt",
    personaSnippet: "East Asian woman in her mid-forties",
  },
];

for (const spec of EXAMPLE_SPECS) {
  const fullPath = path.join(root, spec.file);
  const layerText = fs.readFileSync(fullPath, "utf8");

  // 1. Seedream --ref keep
  const sKeep = lowerPrompt(layerText, { engine: "seedream", ref: "keep" });
  assert.equal(sKeep.engine, "seedream");
  assert.equal(sKeep.ref, "keep");
  assert.ok(sKeep.words < 600, `${spec.file} seedream keep words=${sKeep.words} must be < 600`);
  assert.ok(sKeep.codepoints <= 4500, `${spec.file} seedream keep codepoints <= 4500`);
  assert.doesNotMatch(sKeep.prompt, /^## |\r?\n/mu, `${spec.file} seedream keep has no ## or newlines`);
  assert.ok(sKeep.prompt.includes(SEEDREAM_KEEP_CLAUSE), `${spec.file} seedream keep includes 67-char clause`);
  assert.equal(sKeep.validation.ok, true, `${spec.file} seedream keep validation.ok`);
  assert.deepEqual(sKeep.validation.errors, [], `${spec.file} seedream keep errors`);
  assert.deepEqual(sKeep.validation.warnings, [], `${spec.file} seedream keep warnings`);
  assert.ok(Array.isArray(sKeep.sentence_spans) && sKeep.sentence_spans.length >= 6, `${spec.file} sentence_spans present`);
  for (const sp of sKeep.sentence_spans) {
    assert.equal(sKeep.prompt.slice(sp.start, sp.end), sp.text, `${spec.file} span offset matches slice`);
  }

  const keepCheck = checkText(sKeep.prompt, {
    engine: "seedream",
    surface: "s3",
    sourceText: layerText,
  });
  assert.equal(keepCheck.ok, true);
  assert.deepEqual(keepCheck.errors, []);
  assert.deepEqual(keepCheck.warnings, []);

  // Real subprocess check_prompt --source smoke check #1 (run once on studio-portrait)
  if (spec.file === "examples/studio-portrait.prompt.txt") {
    const cliCheck = spawnSync(
      process.execPath,
      [checkerPath, "--engine", "seedream", "--surface", "s3", "--source", fullPath],
      { cwd: root, encoding: "utf8", input: sKeep.prompt },
    );
    assert.equal(cliCheck.status, 0, `${spec.file} CLI check_prompt --source failed: ${cliCheck.stdout}`);
    const cliReport = JSON.parse(cliCheck.stdout);
    assert.equal(cliReport.ok, true);
    assert.deepEqual(cliReport.errors, []);
    assert.deepEqual(cliReport.warnings, []);
    // Verify safe clause trimmer never slices comma-adjective or color-list tails
    assert.match(sKeep.prompt, /shows only small,\s*even ripples at the shoulders/u);
    assert.match(sKeep.prompt, /warm gray,\s*muted blue-gray,\s*soft rose/iu);
  }

  // 2. Seedream --ref none
  const sNone = lowerPrompt(layerText, { engine: "seedream", ref: "none" });
  assert.equal(sNone.ref, "none");
  assert.ok(sNone.words < 600, `${spec.file} seedream none words=${sNone.words} must be < 600`);
  assert.doesNotMatch(sNone.prompt, /参考人物/u, `${spec.file} seedream none omits 参考人物 clause`);
  assert.doesNotMatch(sNone.prompt, /If an attached image/iu, `${spec.file} seedream none omits attached branch`);
  assert.ok(sNone.prompt.includes(spec.personaSnippet), `${spec.file} seedream none preserves default persona`);
  assert.equal(sNone.validation.ok, true);
  assert.deepEqual(sNone.validation.errors, []);
  assert.deepEqual(sNone.validation.warnings, []);

  // 3. Soul (--ref keep and --ref none, with --source mix/dropped verification)
  for (const ref of ["keep", "none"]) {
    const soulRes = lowerPrompt(layerText, { engine: "soul", ref });
    assert.equal(soulRes.engine, "soul");
    assert.ok(soulRes.bytes <= 2000, `${spec.file} soul (${ref}) bytes=${soulRes.bytes} must be <= 2000`);
    assert.doesNotMatch(soulRes.prompt, /^## |\r?\n/mu, `${spec.file} soul (${ref}) single paragraph`);
    assert.doesNotMatch(soulRes.prompt, /\b(?:Kodak|Portra|Fujifilm|Fuji|Ilford|CineStill)\b/iu, `${spec.file} soul (${ref}) no film brands`);
    assert.doesNotMatch(soulRes.prompt, /\b(?:never|not)\s+an?\s+illustration\b/iu, `${spec.file} soul (${ref}) no anti-CG tail`);
    assert.equal(soulRes.validation.ok, true, `${spec.file} soul (${ref}) ok`);
    assert.deepEqual(soulRes.validation.errors, [], `${spec.file} soul (${ref}) errors`);
    assert.deepEqual(soulRes.validation.warnings, [], `${spec.file} soul (${ref}) warnings`);
    const soulSourceCheck = checkText(soulRes.prompt, { engine: "soul", surface: "s3", sourceText: layerText });
    assert.equal(soulSourceCheck.ok, true, `${spec.file} soul (${ref}) --source ok`);
    assert.deepEqual(soulSourceCheck.errors, [], `${spec.file} soul (${ref}) --source errors`);
    assert.deepEqual(soulSourceCheck.warnings, [], `${spec.file} soul (${ref}) --source warnings`);
  }

  // 4. Nano Banana (--ref keep and --ref none)
  for (const ref of ["keep", "none"]) {
    const nbRes = lowerPrompt(layerText, { engine: "nano-banana", ref });
    assert.equal(nbRes.engine, "nano-banana");
    assert.match(nbRes.prompt, /^Create /u, `${spec.file} nano-banana (${ref}) verb opener`);
    assert.match(nbRes.prompt, /Background:/u, `${spec.file} nano-banana (${ref}) has Background:`);
    assert.match(nbRes.prompt, /Midground:/u, `${spec.file} nano-banana (${ref}) has Midground:`);
    assert.match(nbRes.prompt, /Foreground:/u, `${spec.file} nano-banana (${ref}) has Foreground:`);
    assert.doesNotMatch(nbRes.prompt, /^## /mu, `${spec.file} nano-banana (${ref}) has no ## headings`);
    assert.doesNotMatch(nbRes.prompt, /--ar\b|\bAR\s+\d+:\d+/iu, `${spec.file} nano-banana (${ref}) has no AR flag`);
    assert.doesNotMatch(nbRes.prompt, /\b(?:never|not|no)\s+(?:an?\s+)?(?:illustration|anime|cartoon|3d\s+render|cgi)\b/iu, `${spec.file} nano-banana (${ref}) affirmative medium`);
    if (ref === "keep") {
      assert.match(nbRes.prompt, /Use the attached photo for (?:her|his) face; everything else comes from this description\./u);
    } else {
      assert.doesNotMatch(nbRes.prompt, /Use the attached photo/u);
      assert.ok(nbRes.prompt.includes(spec.personaSnippet), `${spec.file} nano-banana none preserves default persona`);
      assert.match(nbRes.prompt, /8-head proportions/u, `${spec.file} nano-banana none glosses proportions`);
    }
    assert.equal(nbRes.validation.ok, true, `${spec.file} nano-banana (${ref}) ok`);
    assert.deepEqual(nbRes.validation.errors, [], `${spec.file} nano-banana (${ref}) errors`);
    assert.deepEqual(nbRes.validation.warnings, [], `${spec.file} nano-banana (${ref}) warnings`);
  }

  // 5. Midjourney (--ref keep and --ref none)
  for (const ref of ["keep", "none"]) {
    const mjRes = lowerPrompt(layerText, { engine: "midjourney", ref });
    assert.equal(mjRes.engine, "midjourney");
    assert.ok(mjRes.bytes <= 1500, `${spec.file} midjourney (${ref}) bytes=${mjRes.bytes} <= 1500`);
    assert.doesNotMatch(mjRes.prompt, /^## |\r?\n/mu, `${spec.file} midjourney single paragraph`);
    assert.match(mjRes.prompt, /--ar \d+:\d+ --raw --no /u, `${spec.file} midjourney trailing flags`);
    assert.equal(mjRes.validation.ok, true, `${spec.file} midjourney (${ref}) ok: ${JSON.stringify(mjRes.validation.errors)}`);
    assert.deepEqual(mjRes.validation.warnings, [], `${spec.file} midjourney (${ref}) warnings: ${JSON.stringify(mjRes.validation.warnings)}`);
  }

  // 6. FLUX (--ref keep and --ref none)
  for (const ref of ["keep", "none"]) {
    const fxRes = lowerPrompt(layerText, { engine: "flux", ref });
    assert.equal(fxRes.engine, "flux");
    assert.doesNotMatch(fxRes.prompt, /^## /mu, `${spec.file} flux no ## headings`);
    assert.doesNotMatch(fxRes.prompt, /--ar\b|--no\b/u, `${spec.file} flux no -- flags`);
    assert.doesNotMatch(fxRes.prompt, /\b(?:Kodak|Portra|Fujifilm|Hasselblad|Phase One)\b/iu, `${spec.file} flux rewrites brand gear to optical results`);
    assert.equal(fxRes.validation.ok, true, `${spec.file} flux (${ref}) ok`);
    assert.deepEqual(fxRes.validation.warnings, [], `${spec.file} flux (${ref}) warnings`);
  }
}

// Non-person photo example (teacup-still-life) lowers cleanly across all 5 lowered engines including Midjourney <= 1500B
{
  const teacupLayer = fs.readFileSync(path.join(root, "examples/teacup-still-life.prompt.txt"), "utf8");
  for (const engine of ["seedream", "soul", "nano-banana", "midjourney", "flux"]) {
    const res = lowerPrompt(teacupLayer, { engine, ref: "none" });
    assert.equal(res.validation.ok, true, `teacup ${engine}: ${JSON.stringify(res.validation.errors)}`);
    assert.deepEqual(res.validation.warnings, [], `teacup ${engine} warnings: ${JSON.stringify(res.validation.warnings)}`);
    if (engine === "midjourney") assert.ok(res.bytes <= 1500, `teacup midjourney bytes=${res.bytes} <= 1500`);
  }
}

// Nano Banana JSON CLI check (in-process runCli)
const nbJsonCli = runCli(["--engine", "nano-banana", "--ref", "keep", "--json", "examples/studio-portrait.prompt.txt"]);
assert.equal(nbJsonCli.status, 0, nbJsonCli.stderr);
const parsedNbCli = JSON.parse(nbJsonCli.stdout);
assert.equal(parsedNbCli.engine, "nano-banana");
assert.equal(parsedNbCli.validation.ok, true);
assert.deepEqual(parsedNbCli.validation.errors, []);
assert.deepEqual(parsedNbCli.validation.warnings, []);

// Film brand stripping test for Soul
const filmLayerPrompt = fs
  .readFileSync(path.join(root, "examples/studio-portrait.prompt.txt"), "utf8")
  .replace(
    "clean digital color — Natural, accurate color with gently lifted 暗部; the knit stays blue-gray and the skin keeps its cool, even tone.",
    "Kodak Portra 400 — Shot on Kodak Portra 400 and Fujifilm Pro 400H with gently lifted 暗部; warm analog film color without CineStill 800T or Ilford HP5 grain.",
  );
const soulFilmRes = lowerPrompt(filmLayerPrompt, { engine: "soul", ref: "keep" });
assert.doesNotMatch(soulFilmRes.prompt, /\b(?:Kodak|Portra|Fujifilm|Pro 400H|CineStill|Ilford)\b/iu);
assert.equal(soulFilmRes.validation.ok, true);
assert.deepEqual(soulFilmRes.validation.errors, []);

// Expanded FLUX gear/lens/stock rewrites + lowercaseStarter ("Framed" -> "framed", proper nouns kept)
{
  const gearHeavyPrompt = fs
    .readFileSync(path.join(root, "examples/studio-portrait.prompt.txt"), "utf8")
    .replace(
      "clean digital color — Natural, accurate color with gently lifted 暗部; the knit stays blue-gray and the skin keeps its cool, even tone.",
      "필름 카메라 — Shot on Contax T3, Yashica T4, Ricoh GR IIIx, Olympus OM-1, Pentax 67, Rolleiflex 2.8F, Polaroid SX-70, Instax Wide, Holga 120N, Lomography Diana F+, Minolta TC-1, Mamiya 7 II, Canon EOS R5, Nikon FM2, Sony A7R V, Fujifilm X-Pro3, Fuji GX680 III, Leica M6, ARRI Alexa Mini, RED Komodo, Bolex H16, Sony Handycam DCR-PC100, Cyber-shot DSC-T1, and 写ルンです Utsurundesu.",
    )
    .replace(
      "선예도 — Modern digital sharpness with a clean, noise-free backdrop and no visible grain.",
      "렌즈와 필름 — Paired with Carl Zeiss Planar, Summicron, Summilux, Noctilux, Biogon, Sonnar, Distagon, Takumar, Zuiko, Nikkor, Rokkor, and Cooke on Acros 100, T-Max 400, Delta 3200, FP4 Plus, XP2 Super, Fomapan 400, Ultramax 400, Classic Neg, Classic Chrome, and Eterna 250D.",
    )
    .replace(
      "바스트 샷 — A vertical 3:4 frame from just above her hair to her upper chest, the face slightly left of center with a little space above the head.",
      "바스트 샷 — Framed from just above her hair to her upper chest in a vertical 3:4 frame.",
    );

  const fluxGearRes = lowerPrompt(gearHeavyPrompt, { engine: "flux", ref: "keep" });
  assert.equal(fluxGearRes.validation.ok, true);
  assert.deepEqual(fluxGearRes.validation.warnings, []);
  assert.doesNotMatch(
    fluxGearRes.prompt,
    /\b(?:Contax|Yashica|Ricoh|Olympus|Pentax|Rolleiflex|Polaroid|Instax|Holga|Lomography|Minolta|Mamiya|Canon|Nikon|Sony|Fujifilm|Fuji|Leica|ARRI|RED|Bolex|Handycam|Cyber-shot|DCR-PC100|Summicron|Summilux|Noctilux|Biogon|Sonnar|Distagon|Planar|Takumar|Zuiko|Nikkor|Rokkor|Cooke|Zeiss|Acros|T-Max|Delta|FP4|XP2|Fomapan|Ultramax|Classic Neg|Classic Chrome|Eterna|Utsurundesu)\b|写ルンです/iu,
    `FLUX must rewrite all brand gear/lenses/stocks: ${fluxGearRes.prompt}`,
  );

  const sdStarterRes = lowerPrompt(gearHeavyPrompt, { engine: "seedream", ref: "keep" });
  assert.match(sdStarterRes.prompt, /Framed in 바스트 샷, from just above her hair/u, "camera inline weaving avoids duplicate 'framed' and mechanical 'With' opener");
}

// CLI tests: in-process runCli + 1 real subprocess smoke check (#2)
const jsonCli = runCli(["--engine", "seedream", "--json", "examples/studio-portrait.prompt.txt"]);
assert.equal(jsonCli.status, 0, jsonCli.stderr);
const parsedCli = JSON.parse(jsonCli.stdout);
assert.equal(parsedCli.engine, "seedream");
assert.equal(parsedCli.ref, "keep");
assert.ok(parsedCli.words < 600);
assert.equal(parsedCli.validation.ok, true);
assert.deepEqual(parsedCli.validation.errors, []);
assert.deepEqual(parsedCli.validation.warnings, []);

// Real subprocess smoke check #2 (stdin -> stdout)
const stdinCli = spawnSync(
  process.execPath,
  [scriptPath, "--engine", "soul", "--ref", "none"],
  {
    cwd: root,
    encoding: "utf8",
    input: fs.readFileSync(path.join(root, "examples/daily-selfie.prompt.txt"), "utf8"),
  },
);
assert.equal(stdinCli.status, 0, stdinCli.stderr);
assert.ok(Buffer.byteLength(stdinCli.stdout.trim(), "utf8") <= 2000);
assert.match(stdinCli.stdout, /East Asian man in his thirties/u);

const helpCli = runCli(["--help"]);
assert.equal(helpCli.status, 0);
assert.match(helpCli.stdout, /--engine seedream\|soul/u);

const badCli = runCli(["--engine", "bogus"], "x");
assert.equal(badCli.status, 1);

// Edge cases: quoted copy suppresses blanket "on-screen text" ban; low-res camcorder suppresses skin pores
const quotedLayer = fs
  .readFileSync(path.join(root, "examples/daily-selfie.prompt.txt"), "utf8")
  .replace(
    "아침 주방 — Behind him the kitchen falls into soft 虚化: a kettle and a cutting board on the counter and pale cabinet doors.",
    '아침 주방 — Behind him the kitchen falls into soft 虚化 with a small magnet reading "GOOD MORNING" legible and appearing once on the pale cabinet door.',
  );
const quotedSeedream = lowerPrompt(quotedLayer, { engine: "seedream", ref: "keep" });
assert.doesNotMatch(quotedSeedream.prompt, /\bno on-screen text\b/iu);
assert.equal(quotedSeedream.validation.ok, true);
assert.deepEqual(quotedSeedream.validation.errors, []);

const camcorderLayer = fs
  .readFileSync(path.join(root, "examples/daily-selfie.prompt.txt"), "utf8")
  .replace("A casual front-camera phone selfie", "A 480-line VHS camcorder still")
  .replace(
    "극사실 — Ultra-realistic 8K photographic detail: real pores on the skin, real weave in the cotton, real steam off the coffee.",
    "native resolution — Soft edges and smeared fine texture, the resolution of a 480-line camcorder.",
  );
const camcorderSeedream = lowerPrompt(camcorderLayer, { engine: "seedream", ref: "keep" });
assert.doesNotMatch(camcorderSeedream.prompt, /\breal skin pores\b/iu);
assert.equal(camcorderSeedream.validation.ok, true);
assert.deepEqual(camcorderSeedream.validation.errors, []);

// Seedream single-paragraph layer patcher tests (with spans and on raw single-paragraph Seedream text)
{
  const rawSeedream = fs.readFileSync(path.join(root, "examples/seedream-p45-eyewear-catalog.prompt.txt"), "utf8");
  const segs = segmentSeedreamPrompt(rawSeedream);
  assert.ok(segs.some((s) => s.layer === "light"), "raw Seedream segments light layer");
  assert.ok(segs.some((s) => s.layer === "optics"), "raw Seedream segments optics layer");

  const patched = patchSeedreamPrompt(rawSeedream, {
    light: "스트립박스 — Two narrow vertical diffused stripboxes carve clean specular ribbons along the cheekbones and wool shoulders with やわらかい影 and one crisp 窗格眼神光 studio catchlight.",
  });
  assert.equal(patched.validation.ok, true, JSON.stringify(patched.validation.errors));
  assert.deepEqual(patched.validation.warnings, [], JSON.stringify(patched.validation.warnings));
  assert.match(patched.prompt, /스트립박스/u);
  assert.ok(patched.prompt.includes("로우번"), "untouched hair and makeup layer with incidental 'rim light' mention stays intact");
  assert.ok(patched.prompt.includes("Phase One P45"), "untouched optics layer stays intact");
  assert.ok(patched.prompt.includes("精纺高领羊绒衫"), "untouched outfit layer stays intact");

  const patchCli = runCli([
    "--patch",
    "light=스트립박스 — Two narrow vertical diffused stripboxes carve clean specular ribbons along the cheekbones with やわらかい影 and one crisp 窗格眼神光 catchlight.",
    "--json",
    "examples/seedream-p45-eyewear-catalog.prompt.txt",
  ]);
  assert.equal(patchCli.status, 0, patchCli.stderr);
  const patchJson = JSON.parse(patchCli.stdout);
  assert.deepEqual(patchJson.patched_layers, ["light"]);
  assert.equal(patchJson.validation.ok, true);

  // Merged optics+camera framing tail cleanup when patching camera
  const patchedCam = patchSeedreamPrompt(rawSeedream, {
    camera: "전신 샷 — Framed head-to-toe from low hip height in a vertical 3:4 frame with 自然透视 and smooth 虚化.",
  });
  assert.equal(patchedCam.validation.ok, true, JSON.stringify(patchedCam.validation.errors));
  assert.deepEqual(patchedCam.validation.warnings, [], JSON.stringify(patchedCam.validation.warnings));
  assert.match(patchedCam.prompt, /Framed in 전신 샷, head-to-toe/u);
  assert.doesNotMatch(patchedCam.prompt, /waist-up frame/iu, "merged waist-up framing tail stripped from optics when camera is patched");

  // Missing final layer ("finish") inserts at the very end, not before the last sentence.
  const withoutFinish = segs.filter((s) => s.layer !== "finish").map((s) => s.text).join(" ");
  const restoredFinish = patchSeedreamPrompt(withoutFinish, {
    finish: "This is a real person photographed on location, not an illustration, anime, 3D render or plastic CGI, with no on-screen text, watermark, collage border or extra fingers.",
  });
  assert.equal(restoredFinish.sentence_spans.at(-1).layer, "finish", "missing finish patch appends at the very end");
}

// Inline slot-grammar weaving, zero FLUX CJK leaks, no double "자연광 자연광", no Midjourney "th." truncation, and Soul 3-script rescue
{
  const MECH_RE = /^(?:With|For|In)\s+[^\n,]{1,40}[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}][^\n,]{0,40},/u;
  const CJK_RE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
  for (const spec of EXAMPLE_SPECS) {
    const layerText = fs.readFileSync(path.join(root, spec.file), "utf8");
    for (const eng of ["seedream", "soul", "midjourney"]) {
      const res = lowerPrompt(layerText, { engine: eng, ref: "keep" });
      const sents = res.prompt.split(/(?<=[.?!。])\s+/u).filter((s) => CJK_RE.test(s) && !/^Keep 参考人物/.test(s));
      const mechCount = sents.filter((s) => MECH_RE.test(s)).length;
      assert.ok(sents.length > 0 && mechCount / sents.length < 0.15, `${spec.file} ${eng} mechanical opener rate ${mechCount}/${sents.length} must be < 15%`);
      assert.doesNotMatch(res.prompt, /자연광\s+자연광/u, `${spec.file} ${eng} no doubled 자연광`);
      if (eng === "midjourney") {
        assert.doesNotMatch(res.prompt, /\bth\./u, `${spec.file} midjourney no mid-word 'th.' truncation`);
      }
    }
    const fluxRes = lowerPrompt(layerText, { engine: "flux", ref: "keep" });
    assert.doesNotMatch(fluxRes.prompt, CJK_RE, `${spec.file} flux emits zero leaked CJK characters: ${fluxRes.prompt}`);
  }
  const dailyFlux = lowerPrompt(fs.readFileSync(path.join(root, "examples/daily-selfie.prompt.txt"), "utf8"), { engine: "flux", ref: "keep" });
  assert.match(dailyFlux.prompt, /The prop is held near his chest/u, "flux restores grammatical subject for bare participle");
  assert.match(dailyFlux.prompt, /Keeping a bare face, no makeup/u, "flux restores grammatical lead for bare 'No makeup'");
}

// Regression test: all 29 look cards compiled via read_look (--engine gpt-image) -> lower_prompt (--engine soul & seedream) -> check_prompt (--source)
{
  const looksDir = path.join(root, "references", "image", "looks");
  const lookFiles = fs
    .readdirSync(looksDir)
    .filter((f) => f.endsWith(".md") && !["INDEX.md", "index.md"].includes(f))
    .sort();
  assert.equal(lookFiles.length, 29, `expected 29 look cards, got ${lookFiles.length}`);
  const NATIVE_CHAR_CLASS = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Hangul}";
  const NATIVE_CHAR_RE = new RegExp(`[${NATIVE_CHAR_CLASS}]`, "u");
  const NATIVE_CHUNK_G_RE = new RegExp(
    `(?:(?<![A-Za-z0-9])(?:(?:[0-9]+(?:[-/:.][A-Za-z0-9]+)*(?:[A-Za-z]{1,4})?|[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])(?=[${NATIVE_CHAR_CLASS}])|(?:[0-9]+:[0-9]+|[A-Z][A-Za-z0-9]*-[0-9]+)[ ]+(?=[${NATIVE_CHAR_CLASS}])))?` +
      `[${NATIVE_CHAR_CLASS}](?:[${NATIVE_CHAR_CLASS}ー〜・]|(?:[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])(?=[${NATIVE_CHAR_CLASS}]))*` +
      `(?:[A-Z0-9]+(?:[-/][A-Z0-9]+)*(?![A-Za-z0-9]))?` +
      `(?:[ ]+(?:(?:[A-Z][A-Za-z0-9]*-?[0-9]+[ ]+)?|(?:[0-9]+(?:[-/:.][A-Za-z0-9]+)*(?:[A-Za-z]{1,4})?|[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])(?=\\p{sc=Hangul}))?\\p{sc=Hangul}+)*`,
    "gu",
  );
  let seedreamRatioSum = 0;
  for (const file of lookFiles) {
    const slug = file.replace(/\.md$/, "");
    const cardText = fs.readFileSync(path.join(looksDir, file), "utf8");
    const compiled = await compileLook(cardText, { engine: "gpt-image" });
    assert.ok(compiled && compiled.prompt && !compiled.error, `${slug} compileLook failed: ${compiled?.error}`);
    const sdRes = lowerPrompt(compiled.prompt, { engine: "seedream", ref: "keep" });
    assert.equal(sdRes.validation.ok, true, `${slug} seedream validation.ok`);
    assert.deepEqual(sdRes.validation.errors, [], `${slug} seedream errors: ${JSON.stringify(sdRes.validation.errors)}`);
    assert.deepEqual(sdRes.validation.warnings, [], `${slug} seedream warnings: ${JSON.stringify(sdRes.validation.warnings)}`);
    const sdSourceCheck = checkText(sdRes.prompt, { engine: "seedream", surface: "s3", sourceText: compiled.prompt });
    assert.equal(sdSourceCheck.ok, true, `${slug} seedream --source ok`);
    assert.deepEqual(sdSourceCheck.errors, [], `${slug} seedream --source errors`);
    assert.deepEqual(sdSourceCheck.warnings, [], `${slug} seedream --source warnings: ${JSON.stringify(sdSourceCheck.warnings)}`);
    const sdChunks = (sdRes.prompt.match(NATIVE_CHUNK_G_RE) ?? []).length;
    const sdEnWords = sdRes.prompt.split(/\s+/u).filter((t) => t && !NATIVE_CHAR_RE.test(t) && /[A-Za-z]/u.test(t)).length;
    seedreamRatioSum += (sdChunks / (sdEnWords + sdChunks)) * 100;
    for (const ref of ["keep", "none"]) {
      const soulRes = lowerPrompt(compiled.prompt, { engine: "soul", ref });
      assert.ok(soulRes.bytes <= 2000, `${slug} soul (${ref}) bytes=${soulRes.bytes} must be <= 2000`);
      assert.doesNotMatch(soulRes.prompt, /^## |\r?\n/mu, `${slug} soul (${ref}) single paragraph`);
      assert.equal(soulRes.validation.ok, true, `${slug} soul (${ref}) validation.ok`);
      assert.deepEqual(soulRes.validation.errors, [], `${slug} soul (${ref}) errors: ${JSON.stringify(soulRes.validation.errors)}`);
      assert.deepEqual(soulRes.validation.warnings, [], `${slug} soul (${ref}) warnings: ${JSON.stringify(soulRes.validation.warnings)}`);
      const sourceCheck = checkText(soulRes.prompt, { engine: "soul", surface: "s3", sourceText: compiled.prompt });
      assert.equal(sourceCheck.ok, true, `${slug} soul (${ref}) --source ok`);
      assert.deepEqual(sourceCheck.errors, [], `${slug} soul (${ref}) --source errors`);
      assert.deepEqual(sourceCheck.warnings, [], `${slug} soul (${ref}) --source warnings: ${JSON.stringify(sourceCheck.warnings)}`);
    }
  }
  const seedreamMeanPct = seedreamRatioSum / lookFiles.length;
  assert.ok(seedreamMeanPct >= 25, `seedream mean native unit ratio ${seedreamMeanPct.toFixed(1)}% must be >= 25%`);
}

// Regression: P0-1 lowerToNanoBanana preserves custom object layers (Bottle/Label/Stone surface) and split layers (Hair/Outerwear) + non-CJK heads
{
  const productPrompt = [
    "A studio product still-life photograph of a minimalist glass serum bottle.",
    "",
    "## Bottle",
    "amber glass — A cylindrical dark amber glass dropper bottle stands slightly off-center with crisp glass edges and liquid meniscus visible inside.",
    "",
    "## Label",
    'LUMEN 01 — A matte ivory paper label centered on the bottle reads "LUMEN 01" in clean black serif lettering, legible and appearing once.',
    "",
    "## Stone surface",
    "travertine plinth — The bottle rests on a porous pale travertine stone slab with subtle mineral pitting and dry matte texture.",
    "",
    "## Light",
    "window key — Soft directional daylight from the left carves a narrow highlight ribbon along the glass shoulder.",
    "",
    "## Optics",
    "Kodak Portra 400 — Warm negative color with fine organic grain and smooth highlight rolloff.",
    "",
    "## Camera",
    "eye-level — A vertical 3:4 frame at bottle height with shallow background falloff.",
    "",
    "## Finish",
    "closer — The whole frame reads as a real studio product photograph.",
  ].join("\n");

  const nbProduct = lowerPrompt(productPrompt, { engine: "nano-banana", ref: "none" });
  assert.equal(nbProduct.validation.ok, true, `nano-banana product errors: ${JSON.stringify(nbProduct.validation.errors)}`);
  assert.deepEqual(nbProduct.validation.warnings, [], `nano-banana product warnings: ${JSON.stringify(nbProduct.validation.warnings)}`);
  assert.match(nbProduct.prompt, /amber glass dropper bottle/u, "nano-banana preserves ## Bottle");
  assert.match(nbProduct.prompt, /"LUMEN 01"/u, "nano-banana preserves ## Label copy");
  assert.match(nbProduct.prompt, /travertine stone slab/u, "nano-banana preserves ## Stone surface");
  assert.match(nbProduct.prompt, /Shot on Kodak Portra 400/u, "nano-banana preserves non-CJK optics head");

  const splitLayerPortrait = [
    "A natural candid street portrait photograph.",
    "",
    "## Identity Reference",
    "If an attached image is provided, keep her own face as-is. If none is provided, she is a 26-year-old East Asian woman.",
    "",
    "## Scene",
    "골목 — A quiet brick lane with soft afternoon shade.",
    "",
    "## Pose",
    "반측면 — She stands turned slightly toward the camera.",
    "",
    "## Hair",
    "로우번 — Dark hair gathered in a neat low bun with soft flyaways at the temples.",
    "",
    "## Outerwear",
    "트렌치 코트 — A tailored stone-beige trench coat draped cleanly over her shoulders.",
    "",
    "## Light",
    "자연광 — Soft open-shade daylight across her face with やわらかい影.",
    "",
    "## Optics",
    "Kodak Portra 400 — Warm negative color with fine 胶片颗粒 and clean midtones.",
    "",
    "## Camera",
    "바스트 샷 — A vertical 3:4 frame from above her head to mid-torso.",
    "",
    "## Finish",
    "closer — The whole frame reads as a still from a 1990s Korean cinema drama.",
  ].join("\n");

  const nbSplit = lowerPrompt(splitLayerPortrait, { engine: "nano-banana", ref: "keep" });
  assert.match(nbSplit.prompt, /neat low bun/u, "nano-banana preserves split ## Hair");
  assert.match(nbSplit.prompt, /stone-beige trench coat/u, "nano-banana preserves split ## Outerwear");
  assert.ok(nbSplit.prompt.indexOf("neat low bun") < nbSplit.prompt.indexOf("stone-beige trench coat"), "nano-banana orders ## Hair before ## Outerwear");
  assert.match(nbSplit.prompt, /Shot on Kodak Portra 400/u, "nano-banana preserves Kodak Portra 400 head");

  const sdSplit = lowerPrompt(splitLayerPortrait, { engine: "seedream", ref: "keep" });
  assert.match(sdSplit.prompt, /Shot on Kodak Portra 400/u, "seedream preserves non-CJK Kodak Portra 400 head");
  assert.match(sdSplit.prompt, /a still from a 1990s Korean cinema drama/u, "seedream Finish preserves specific closer medium phrase");
  assert.doesNotMatch(sdSplit.prompt, /Featuring 로우번/u, "split ## Hair uses hair-and-makeup weaving, not generic Featuring");
  assert.ok(sdSplit.prompt.indexOf("로우번") < sdSplit.prompt.indexOf("트렌치 코트"), "seedream orders split ## Hair before ## Outerwear");
  assert.ok(sdSplit.prompt.indexOf("트렌치 코트") < sdSplit.prompt.indexOf("자연광"), "seedream orders split ## Outerwear before ## Light");

  const soulSplit = lowerPrompt(splitLayerPortrait, { engine: "soul", ref: "keep" });
  assert.doesNotMatch(soulSplit.prompt, /\b(?:Kodak|Portra)\b/iu, "soul still strips film brand from non-CJK head");
}

// Regression: P0-2 Edit prompts with ## Keep preserve Keep and from-X-to-Y without generation finish tail
{
  const editPrompt = [
    "Change only the sofa upholstery from gray linen to rust-colored corduroy.",
    "",
    "## Sofa",
    "upholstery — Replace the sofa upholstery from gray linen to rust-colored corduroy with wide wales and natural seam creases.",
    "",
    "## Keep",
    "room — Keep the oak floor, glass coffee table, window daylight, and camera framing completely unchanged.",
  ].join("\n");

  const sdEdit = lowerPrompt(editPrompt, { engine: "seedream", ref: "keep" });
  assert.match(sdEdit.prompt, /from gray linen to rust-colored corduroy/u, "seedream edit preserves from-X-to-Y clause");
  assert.match(sdEdit.prompt, /Keep the oak floor, glass coffee table, window daylight, and camera framing completely unchanged/u, "seedream edit preserves ## Keep");
  assert.doesNotMatch(sdEdit.prompt, /극사실 실사/u, "seedream edit omits generation-only 극사실 실사 tail");
  assert.doesNotMatch(sdEdit.prompt, /real person photographed/u, "seedream edit omits generation closer");

  const nbEdit = lowerPrompt(editPrompt, { engine: "nano-banana", ref: "keep" });
  assert.match(nbEdit.prompt, /^Change only the sofa upholstery from gray linen to rust-colored corduroy\./u, "nano-banana edit keeps edit verb opener without prepending Create");
  assert.match(nbEdit.prompt, /Keep the oak floor, glass coffee table, window daylight, and camera framing completely unchanged/u, "nano-banana edit preserves ## Keep");
  assert.doesNotMatch(nbEdit.prompt, /Photorealistic, with natural/u, "nano-banana edit omits generation closer");

  const soulEdit = lowerPrompt(editPrompt, { engine: "soul", ref: "keep" });
  assert.match(soulEdit.prompt, /Keep the oak floor/u, "soul edit preserves ## Keep");
  assert.doesNotMatch(soulEdit.prompt, /A real photograph\./u, "soul edit omits generation tail");

  const fluxEdit = lowerPrompt(editPrompt, { engine: "flux", ref: "keep" });
  assert.match(fluxEdit.prompt, /Keep the oak floor/u, "flux edit preserves ## Keep");
  assert.doesNotMatch(fluxEdit.prompt, /Natural photographic clarity/u, "flux edit omits generation tail");
}

// Regression: P1-4 segmentSeedreamPrompt & LAYER_ALIAS_MAP classify film stocks, clothing, text/label, and keep accurately
{
  const rawParagraph = [
    "A candid night street photograph.",
    "She wears a beige trench coat over a ribbed knit sweater.",
    'A pale paper label reads "LUMEN 01" centered on the bottle.',
    "Kodak Vision3 500T color: tungsten-balanced shadows and warm halation around streetlamps.",
    "Keep the wooden floor and window daylight unchanged.",
  ].join(" ");
  const segs = segmentSeedreamPrompt(rawParagraph);
  const byText = (needle) => segs.find((s) => s.text.includes(needle))?.layer;
  assert.equal(byText("Kodak Vision3 500T"), "optics", "film stock sentence classifies as optics, not style");
  assert.equal(byText("beige trench coat"), "outfit", "clothing sentence classifies as outfit");
  assert.equal(byText("LUMEN 01"), "label", "label sentence classifies as label");
  assert.equal(byText("Keep the wooden floor"), "keep", "keep sentence classifies as keep");

  for (const [alias, expected] of [
    ["text", "text"],
    ["label", "label"],
    ["layout", "layout"],
    ["keep", "keep"],
    ["outerwear", "outfit"],
    ["inner layers", "outfit"],
    ["props", "props and nails"],
    ["nails", "props and nails"],
    ["product", "product"],
    ["body", "body"],
  ]) {
    assert.equal(normalizeLayerName(alias), expected, `normalizeLayerName("${alias}") -> "${expected}"`);
  }
}

// Regression: P2-1 Multi-subject / couple lowering preserves both subjects and multi-person reference
{
  const couplePrompt = [
    "A candid autumn street photograph of a couple walking side by side.",
    "",
    "## Identity Reference",
    "If attached photos are provided, keep the woman's face from Image 1 and the man's face from Image 2 as-is; take no outfits, hair, or background from the references. If none is provided, a 27-year-old East Asian woman and a 29-year-old East Asian man.",
    "",
    "## Scene",
    "가로수길 — A tree-lined avenue with fallen ginkgo leaves and soft 虚化 storefront glass behind them.",
    "",
    "## Pose",
    "자연스러운 걸음 — Both walk unhurriedly toward the camera, shoulders nearly brushing.",
    "",
    "## Outfit",
    "트렌치 코트 — She wears a beige trench coat; he wears a charcoal wool coat.",
    "",
    "## Light",
    "자연광 — Soft overcast afternoon daylight with やわらかい影 across both faces.",
    "",
    "## Optics",
    "35mm film — Natural color negative tones with fine 胶片颗粒.",
    "",
    "## Camera",
    "전신 샷 — A vertical 3:4 frame from eye level capturing both figures.",
    "",
    "## Finish",
    "closer — The whole frame reads as a real candid street photograph.",
  ].join("\n");

  const sdCouple = lowerPrompt(couplePrompt, { engine: "seedream", ref: "keep" });
  assert.ok(!sdCouple.prompt.includes(SEEDREAM_KEEP_CLAUSE), "couple ref=keep must not collapse to singular SEEDREAM_REF_KEEP");
  assert.match(sdCouple.prompt, /woman's face from Image 1 and the man's face from Image 2/u, "couple ref=keep preserves multi-person reference");
  assert.match(sdCouple.prompt, /he wears a/u, "couple outfit preserves second subject clause after semicolon");

  const nbCouple = lowerPrompt(couplePrompt, { engine: "nano-banana", ref: "keep" });
  assert.doesNotMatch(nbCouple.prompt, /for her face/u, "nano-banana couple must not force singular 'for her face'");
  assert.match(nbCouple.prompt, /he wears a charcoal wool coat/u, "nano-banana couple preserves both subjects' outfits");
}

console.log("lower_prompt PASS: 4 portrait examples + still-life x (seedream, soul, nano-banana, midjourney, flux), 29 look cards soul --source, spans, layer patcher, FLUX gear rewrites, P0-P2 regressions, and CLI checks.");
