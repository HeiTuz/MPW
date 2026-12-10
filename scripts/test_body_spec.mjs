#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BODY_AXES,
  BODY_ARCHETYPES,
  SEEDREAM_REF_FACE_ONLY,
  resolveBodySpec,
  extractBodyPhrasesFromIdentity,
  runCli as runBodyCli,
} from "./body_spec.mjs";
import { compileLook, runCli as runReadLookCli } from "./read_look.mjs";
import { lowerPrompt, segmentSeedreamPrompt } from "./lower_prompt.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const looksDir = path.join(root, "references", "image", "looks");
const bodyScriptPath = path.join(root, "scripts", "body_spec.mjs");
const CJK_RE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;

// 1. BODY_AXES & BODY_ARCHETYPES structural verification (12 adult archetypes: 7 female, 5 male)
assert.deepEqual(BODY_AXES.height, ["petite", "average", "tall", "runway"]);
assert.deepEqual(BODY_AXES.frame, ["delicate", "balanced", "structured", "broad"]);
assert.deepEqual(BODY_AXES.volume, [
  "slender",
  "lean-toned",
  "athletic",
  "soft-curvy",
  "glamour-curvy",
  "muscular",
  "full-figured",
]);
assert.deepEqual(BODY_AXES.ratio, ["balanced", "long-legged", "hourglass", "v-taper", "compact-balanced"]);

assert.equal(BODY_ARCHETYPES.length, 12, "exactly 12 adult archetypes");
const femaleArchs = BODY_ARCHETYPES.filter((a) => a.gender === "female");
const maleArchs = BODY_ARCHETYPES.filter((a) => a.gender === "male");
assert.equal(femaleArchs.length, 7, "7 female archetypes");
assert.equal(maleArchs.length, 5, "5 male archetypes");

for (const arch of BODY_ARCHETYPES) {
  assert.ok(arch.id && typeof arch.id === "string");
  assert.ok(Array.isArray(arch.aliases) && arch.aliases.length >= 1, `${arch.id} has aliases`);
  assert.ok(BODY_AXES.height.includes(arch.axes.height), `${arch.id} valid height`);
  assert.ok(BODY_AXES.frame.includes(arch.axes.frame), `${arch.id} valid frame`);
  assert.ok(BODY_AXES.volume.includes(arch.axes.volume), `${arch.id} valid volume`);
  assert.ok(BODY_AXES.ratio.includes(arch.axes.ratio), `${arch.id} valid ratio`);
  assert.match(arch.identityClause, /^In either case, /u, `${arch.id} identityClause`);
  assert.ok(arch.seedreamBodyClause.length > 20, `${arch.id} seedreamBodyClause`);
  assert.ok(arch.soulPhrase.length > 5, `${arch.id} soulPhrase`);
  assert.ok(arch.midjourneyPhrase.length > 5, `${arch.id} midjourneyPhrase`);
  assert.match(arch.outfitFitLine, /^[^—]+ — .+\.$/u, `${arch.id} outfitFitLine format`);
  assert.ok(arch.cameraFullBodyNote.length > 10, `${arch.id} cameraFullBodyNote`);

  // Verify outfitFitLine respects mix/line: nativeChars <= latinChars in description, no 3-word spaced native chunk in description
  const desc = arch.outfitFitLine.split(" — ")[1];
  const natChars = (desc.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu) ?? []).length;
  const latChars = (desc.match(/[A-Za-z]/gu) ?? []).length;
  assert.ok(natChars <= latChars, `${arch.id} outfitFitLine native(${natChars}) <= latin(${latChars})`);
  assert.doesNotMatch(desc, /\p{sc=Hangul}+\s+\p{sc=Hangul}+\s+\p{sc=Hangul}+/u, `${arch.id} no 3-word Hangul phrase in Outfit desc`);

  // Verify resolveBodySpec resolves by id and by every alias
  const byId = resolveBodySpec({ gender: arch.gender, body: arch.id });
  assert.equal(byId.id, arch.id);
  assert.equal(byId.isDefault, arch.id === "default");
  for (const alias of arch.aliases) {
    const byAlias = resolveBodySpec({ gender: arch.gender, body: alias });
    assert.equal(byAlias.id, arch.id, `${arch.gender} alias ${alias} -> ${arch.id}`);
  }
}

// Default canonical clauses match existing MPW output exactly
assert.equal(
  resolveBodySpec({ gender: "female", body: "default" }).identityClause,
  "In either case, 8등신, 小头, 直角肩, 天鹅颈.",
);
assert.equal(
  resolveBodySpec({ gender: "male", body: "default" }).identityClause,
  "In either case, 8등신, 小头, level shoulders.",
);

// 2. Custom 4-axis overrides
{
  const customF = resolveBodySpec({ gender: "female", height: "petite", volume: "athletic" });
  assert.equal(customF.isDefault, false);
  assert.equal(customF.axes.height, "petite");
  assert.equal(customF.axes.volume, "athletic");
  assert.match(customF.identityClause, /petite/iu);
  assert.match(customF.identityClause, /쁘띠 균형 체형/u);
  assert.match(customF.soulPhrase, /petite athletic toned build/iu);
  assert.ok(customF.outfitFitLine && customF.outfitFitLine.includes(" — "));

  const customM = resolveBodySpec({
    gender: "male",
    height: "runway",
    frame: "broad",
    volume: "muscular",
    ratio: "v-taper",
  });
  assert.equal(customM.isDefault, false);
  assert.match(customM.identityClause, /역삼각 상체/u);
  assert.match(customM.identityClause, /倒三角身材/u);
  assert.match(customM.identityClause, /逆三角形体格/u);
  assert.match(customM.seedreamBodyClause, /^He has /u);
}

// 3. Adult-only minor-safety suppression
{
  for (const gender of ["female", "male"]) {
    const safe = resolveBodySpec({
      gender,
      body: gender === "female" ? "glamour-curvy" : "broad-muscular",
      volume: "glamour-curvy",
      ratio: "hourglass",
      minor: true,
    });
    assert.equal(safe.minor, true);
    assert.equal(safe.id, "minor-neutral");
    assert.equal(safe.outfitFitLine, null, "minor suppresses garment-curve fit line");
    const combined = `${safe.identityClause} ${safe.seedreamBodyClause} ${safe.soulPhrase} ${safe.midjourneyPhrase}`;
    assert.doesNotMatch(
      combined,
      /8등신|glamour|hourglass|curvy|bust|v-taper|슬림 글래머|沙漏身材|グラマー体型|볼륨 체형/iu,
      "minor suppresses all adult glamour/curve/ratio clauses",
    );
    assert.match(safe.identityClause, /age-appropriate build/iu);
  }
}

// Invalid inputs throw clear errors
assert.throws(() => resolveBodySpec({ gender: "other" }), /Invalid gender/u);
assert.throws(() => resolveBodySpec({ gender: "female", body: "broad-muscular" }), /Unknown body archetype/u);
assert.throws(() => resolveBodySpec({ gender: "female", height: "giant" }), /Invalid height/u);

// 4. CLI checks for body_spec.mjs
{
  const listCli = runBodyCli(["--list"]);
  assert.equal(listCli.status, 0);
  assert.equal(listCli.stdout.trim().split("\n").length, 12);

  const maleListJson = runBodyCli(["--list", "--gender", "male", "--json"]);
  assert.equal(maleListJson.status, 0);
  const parsedList = JSON.parse(maleListJson.stdout);
  assert.equal(parsedList.archetypes.length, 5);

  const subRes = spawnSync(
    process.execPath,
    [bodyScriptPath, "--gender", "female", "--body", "soft-curvy", "--json"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(subRes.status, 0, subRes.stderr);
  const parsedSpec = JSON.parse(subRes.stdout);
  assert.equal(parsedSpec.id, "soft-curvy");
  assert.equal(parsedSpec.soulPhrase, "soft hourglass curves");

  assert.equal(runBodyCli(["--help"]).status, 0);
  assert.equal(runBodyCli(["--gender", "female", "--body", "nonexistent"]).status, 1);
}

// 5. read_look.mjs integration: default unchanged, non-default injects identityClause + outfitFitLine, minor suppresses
{
  const studioCard = fs.readFileSync(path.join(looksDir, "studio-medium-format-ccd.md"), "utf8");
  const defaultOmitted = await compileLook(studioCard, { engine: "gpt-image", gender: "female" });
  const defaultExplicit = await compileLook(studioCard, { engine: "gpt-image", gender: "female", body: "default" });
  assert.equal(defaultOmitted.prompt, defaultExplicit.prompt, "omitted and default body produce identical output");

  const curvyGpt = await compileLook(studioCard, {
    engine: "gpt-image",
    gender: "female",
    body: "soft-curvy",
  });
  assert.equal(curvyGpt.error, undefined);
  assert.equal(curvyGpt.body, "soft-curvy");
  assert.match(curvyGpt.prompt, /## Identity Reference[\s\S]*soft hourglass curves, 볼륨 체형, 沙漏身材, グラマー体型/u);
  assert.match(curvyGpt.prompt, /## Outfit[\s\S]*골반 라인 드레이프 — /u);

  const minorGpt = await compileLook(studioCard, {
    engine: "gpt-image",
    gender: "female",
    body: "glamour-curvy",
    minor: true,
  });
  assert.equal(minorGpt.error, undefined);
  assert.equal(minorGpt.body, "minor-neutral");
  assert.match(minorGpt.prompt, /age-appropriate build/iu);
  assert.doesNotMatch(minorGpt.prompt, /슬림 글래머|가슴선 자연 텐션/u);

  // CLI smoke check for read_look --compile --body --ref face-only
  let stdout = "";
  const origWrite = process.stdout.write;
  process.stdout.write = (chunk) => {
    stdout += String(chunk);
    return true;
  };
  let status;
  try {
    status = await runReadLookCli([
      "studio-medium-format-ccd",
      "--compile",
      "--engine",
      "seedream",
      "--gender",
      "male",
      "--body",
      "athletic-v",
      "--ref",
      "face-only",
      "--json",
    ]);
  } finally {
    process.stdout.write = origWrite;
  }
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.engine, "seedream");
  assert.equal(parsed.ref, "face-only");
  assert.equal(parsed.body, "athletic-v");
  assert.ok(parsed.prompt.includes(SEEDREAM_REF_FACE_ONLY), "CLI Seedream face-only emits exact contract clause");
  assert.match(parsed.prompt, /역삼각 상체/u, "CLI Seedream face-only preserves male athletic-v body clause");
  assert.ok(status === 0 || status === 1);
}

// 6. lowerPrompt across Seedream (keep/face-only/none), Soul, Midjourney, FLUX, Nano Banana
{
  const studioCard = fs.readFileSync(path.join(looksDir, "studio-medium-format-ccd.md"), "utf8");

  // Seedream keep vs face-only vs none
  const sdKeep = await compileLook(studioCard, { engine: "seedream", gender: "female", body: "glamour-curvy", ref: "keep" });
  assert.ok(sdKeep.prompt.includes("Keep 参考人物の顔・肤色・年龄・体型 as-is"));
  assert.doesNotMatch(sdKeep.prompt, /슬림 글래머/u, "ref=keep does not emit body archetype override");

  const sdFaceOnly = await compileLook(studioCard, {
    engine: "seedream",
    gender: "female",
    body: "glamour-curvy",
    ref: "face-only",
  });
  assert.ok(sdFaceOnly.prompt.includes(SEEDREAM_REF_FACE_ONLY), "ref=face-only emits exact SEEDREAM_REF_FACE_ONLY clause");
  assert.match(sdFaceOnly.prompt, /슬림 글래머/u, "ref=face-only preserves body archetype clause");
  assert.match(sdFaceOnly.prompt, /沙漏身材/u);
  const segs = segmentSeedreamPrompt(sdFaceOnly.prompt);
  const idSegs = segs.filter((s) => s.layer === "identity reference");
  assert.ok(idSegs.length >= 2, "segmentSeedreamPrompt classifies both face-only ref and body sentence as identity reference");

  const sdNone = await compileLook(studioCard, {
    engine: "seedream",
    gender: "female",
    body: "petite-balanced",
    ref: "none",
  });
  assert.doesNotMatch(sdNone.prompt, /参考人物/u);
  assert.match(sdNone.prompt, /22-year-old East Asian woman/u);
  assert.match(sdNone.prompt, /쁘띠 균형 체형/u);

  // Soul & Midjourney body preservation + byte caps
  for (const [gender, body, expectedSoul, expectedMj] of [
    ["female", "soft-curvy", "soft hourglass curves", "soft hourglass curves, balanced waist"],
    ["female", "petite-balanced", "petite balanced frame", "petite balanced proportions"],
    ["male", "athletic-v", "broad athletic V-taper", "athletic V-taper build"],
    ["male", "broad-muscular", "broad muscular build", "broad muscular build, strong shoulders"],
  ]) {
    for (const ref of ["none", "face-only"]) {
      const soulRes = await compileLook(studioCard, { engine: "soul", gender, body, ref });
      assert.ok(soulRes.bytes <= 2000, `soul ${gender}/${body}/${ref} bytes=${soulRes.bytes} <= 2000`);
      assert.ok(soulRes.prompt.includes(expectedSoul), `soul ${gender}/${body}/${ref} includes "${expectedSoul}"`);

      const mjRes = await compileLook(studioCard, { engine: "midjourney", gender, body, ref });
      assert.ok(mjRes.bytes <= 1500, `midjourney ${gender}/${body}/${ref} bytes=${mjRes.bytes} <= 1500`);
      assert.ok(
        mjRes.prompt.toLowerCase().includes(expectedMj.toLowerCase()),
        `midjourney ${gender}/${body}/${ref} includes "${expectedMj}": ${mjRes.prompt}`,
      );
    }
  }

  // FLUX: all 12 archetypes x (none, face-only) emit ZERO leaked CJK characters
  for (const arch of BODY_ARCHETYPES) {
    for (const ref of ["none", "face-only"]) {
      const fx = await compileLook(studioCard, { engine: "flux", gender: arch.gender, body: arch.id, ref });
      assert.equal(fx.error, undefined, `flux ${arch.gender}/${arch.id}/${ref}`);
      assert.doesNotMatch(fx.prompt, CJK_RE, `flux ${arch.gender}/${arch.id}/${ref} must have 0 CJK leaks: ${fx.prompt}`);
    }
  }

  // Nano Banana face-only emits face ref + glossed body without CJK leaks in Foreground body sentence
  const nbFaceOnly = await compileLook(studioCard, {
    engine: "nano-banana",
    gender: "female",
    body: "soft-curvy",
    ref: "face-only",
  });
  assert.match(nbFaceOnly.prompt, /Use the attached photo for her face; everything else comes from this description\./u);
  assert.match(nbFaceOnly.prompt, /soft hourglass curves/iu);
  assert.doesNotMatch(nbFaceOnly.prompt, /볼륨 체형|沙漏身材|グラマー体型/u);
}

// 7. All 29 look cards: Soul (<= 2000B) and Midjourney (<= 1500B) with ref="none" preserve body phrases with 0 errors and 0 warnings
{
  const lookFiles = fs
    .readdirSync(looksDir)
    .filter((f) => f.endsWith(".md") && !["INDEX.md", "index.md", "LICENSE-Iris.md"].includes(f))
    .sort();
  assert.equal(lookFiles.length, 29);

  for (const file of lookFiles) {
    const cardText = fs.readFileSync(path.join(looksDir, file), "utf8");
    const layered = await compileLook(cardText, { engine: "gpt-image", gender: "female" });

    const soulNone = lowerPrompt(layered.prompt, { engine: "soul", ref: "none" });
    assert.ok(soulNone.bytes <= 2000, `${file} soul none bytes=${soulNone.bytes} <= 2000`);
    assert.ok(soulNone.prompt.includes("statuesque proportions"), `${file} soul none preserves body phrase`);
    assert.equal(soulNone.validation.ok, true, `${file} soul none ok: ${JSON.stringify(soulNone.validation.errors)}`);
    assert.deepEqual(soulNone.validation.warnings, [], `${file} soul none warnings: ${JSON.stringify(soulNone.validation.warnings)}`);

    const mjNone = lowerPrompt(layered.prompt, { engine: "midjourney", ref: "none" });
    assert.ok(mjNone.bytes <= 1500, `${file} mj none bytes=${mjNone.bytes} <= 1500`);
    assert.ok(mjNone.prompt.includes("tall slender figure, small head"), `${file} mj none preserves body phrase`);
    assert.equal(mjNone.validation.ok, true, `${file} mj none ok: ${JSON.stringify(mjNone.validation.errors)}`);
    assert.deepEqual(mjNone.validation.warnings, [], `${file} mj none warnings: ${JSON.stringify(mjNone.validation.warnings)}`);
  }
}

// 8. extractBodyPhrasesFromIdentity helper direct checks
assert.deepEqual(
  extractBodyPhrasesFromIdentity("In either case, 8등신, 小头, 直角肩, 天鹅颈.", "female"),
  { soulPhrase: "statuesque proportions", midjourneyPhrase: "tall slender figure, small head" },
);
assert.deepEqual(
  extractBodyPhrasesFromIdentity("In either case, athletic V-taper, 역삼각 상체, 倒三角身材, 逆三角形体格.", "male"),
  { soulPhrase: "broad athletic V-taper", midjourneyPhrase: "athletic V-taper build" },
);

console.log(
  "body_spec PASS: 12 adult archetypes (7F/5M), custom 4-axis overrides, minor-safety suppression, CLI, read_look, Seedream keep/face-only/none, Soul/Midjourney across 29 look cards, FLUX 0-CJK-leak.",
);
