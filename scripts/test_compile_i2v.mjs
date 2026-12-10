#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileI2v, runCli } from "./compile_i2v.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cafeStill = fs.readFileSync(path.join(root, "examples/seedream-cafe-portrait.prompt.txt"), "utf8");
const seedreamStill = fs.readFileSync(path.join(root, "examples/seedream-p45-eyewear-catalog.prompt.txt"), "utf8");
const layeredStill = fs.readFileSync(path.join(root, "examples/studio-portrait.prompt.txt"), "utf8");
const teacupStill = fs.readFileSync(path.join(root, "examples/teacup-still-life.prompt.txt"), "utf8");

// 1. All 5 video engines bridge cleanly from Seedream cafe/eyewear portraits, layered portrait, and inanimate still-life prompts with 0 errors and 0 warnings.
for (const engine of ["seedance", "grok-video", "gemini-omni", "veo", "video"]) {
  for (const [label, still] of [["cafe", cafeStill], ["seedream", seedreamStill], ["layered", layeredStill], ["teacup", teacupStill]]) {
    const out = compileI2v(still, { engine, duration: 6 });
    assert.equal(out.validation.ok, true, `${engine} (${label}) errors: ${JSON.stringify(out.validation.errors)}`);
    assert.deepEqual(out.validation.warnings, [], `${engine} (${label}) warnings: ${JSON.stringify(out.validation.warnings)}`);
    assert.doesNotMatch(out.prompt, /8K|real pores|## Identity Reference|## Finish|参考人物/u, `${engine} (${label}) stripped still bleed`);
    assert.doesNotMatch(out.prompt, /[\u30fc\u30fb]/u, `${engine} (${label}) stripped Katakana prolonged/middle-dot marks`);
    assert.doesNotMatch(out.prompt, /\b(?:in|on|at|with|as|of|to|from)\s*[,.;!?]/iu, `${engine} (${label}) no stranded prepositions: ${out.prompt}`);
    assert.doesNotMatch(out.prompt, /[.,;!?]{2,}/u, `${engine} (${label}) no double punctuation`);
    assert.doesNotMatch(
      out.prompt,
      /\binside a quiet in late afternoon\b|\bglass of packed with\b|\bcasts a across\b|\binside clear with\b|\ba soft shadows\b|\b(\w+(?:\s+\w+){0,4})\s+\1\b/iu,
      `${engine} (${label}) fluent English without CJK-deletion holes or duplicate phrases: ${out.prompt}`,
    );
  }
}

// 1a. Lexicon-backed inline CJK glosses preserve nouns cleanly in English video prompts
{
  const cafeOut = compileI2v(cafeStill, { engine: "veo", duration: 6 });
  assert.match(cafeOut.prompt, /Seongsu raw-concrete cafe/iu);
  assert.match(cafeOut.prompt, /iced black coffee/iu);
  assert.match(cafeOut.prompt, /cardigan/iu);
  assert.match(cafeOut.prompt, /soft shadows/iu);
  assert.match(cafeOut.prompt, /window-pane catchlight/iu);

  const p45Out = compileI2v(seedreamStill, { engine: "veo", duration: 6 });
  assert.match(p45Out.prompt, /fine wool surface fuzz/iu);
  assert.doesNotMatch(p45Out.prompt, /fine-gauge merino wool turtleneck knit\s+fine-gauge/iu);
}

// 1b. studio-portrait.prompt.txt ("no visible grain", Hangul "비" inside syllables) never triggers rainy-street motion or eyewear/watch macro defaults.
{
  const studioOut = compileI2v(layeredStill, { engine: "seedance", duration: 6 });
  assert.notEqual(studioOut.selected.subject_motion, "유리창 빗방울 흐름");
  assert.notEqual(studioOut.selected.audio_cue, "젖은 돌길 발소리");
  assert.doesNotMatch(studioOut.prompt, /\braindrops?\b|\bpuddles?\b|\bacetate bevels\b|\bwatch dials\b/iu);
  assert.match(studioOut.prompt, /gray-blue/iu, "preserves key wardrobe context from layered still");

  const korSubstrStill = `${layeredStill}\n## Scene\n프라이빗 스튜디오 — 비율이 안정된 무지 배경지.`;
  const korSubstrOut = compileI2v(korSubstrStill, { engine: "seedance", duration: 6 });
  assert.notEqual(korSubstrOut.selected.subject_motion, "유리창 빗방울 흐름", "프라이빗/비율 must not match Hangul 비 rain cue");

  // Eyewear Seedream prompt preserves wardrobe & eyewear prop context
  const eyewearOut = compileI2v(seedreamStill, { engine: "seedance", duration: 6 });
  assert.match(eyewearOut.prompt, /turtleneck|acetate|eyeglasses/iu, "preserves wardrobe/prop context from Seedream still");
}

// 1c. Inanimate still-life (teacup-still-life.prompt.txt) gets calm tabletop/object/steam motion without human anatomy or wardrobe terms.
{
  for (const engine of ["seedance", "grok-video", "gemini-omni", "veo"]) {
    const teaOut = compileI2v(teacupStill, { engine, duration: 6 });
    assert.equal(teaOut.selected.subject_motion, "茶烟袅袅");
    assert.equal(teaOut.selected.camera_motion, "呼吸感微推");
    assert.match(teaOut.prompt, /celadon teacup/iu);
    assert.match(teaOut.prompt, /steam/iu);
    assert.doesNotMatch(
      teaOut.prompt,
      /\b(?:wardrobe|garment|head turns|eyelids|fingers|parted lips|acetate bevels|watch dials)\b/iu,
      `${engine} teacup still-life omits human/eyewear cues: ${teaOut.prompt}`,
    );
  }
}

// 1d. Non-portrait layered prompts (## Bottle, ## Label, ## Stone surface, ## Light, ## Camera) and split layers preserve subject/surface details with 0 errors and 0 warnings.
{
  const bottleStill = [
    "A product still-life photograph on a minimalist pedestal.",
    "",
    "## Bottle",
    "amber glass — A cylindrical apothecary bottle in deep amber glass with a brushed brass dropper cap.",
    "",
    "## Label",
    "cotton paper — A matte cream cotton-paper label wraps the lower third with crisp black serif typography.",
    "",
    "## Stone surface",
    "travertine — Raw honed travertine stone slab with fine natural pores beneath the bottle.",
    "",
    "## Light",
    "window light — Soft directional morning window light from camera left casts a warm amber refraction across the slab.",
    "",
    "## Camera",
    "eye-level — Eye-level 85mm close framing with gentle background bokeh.",
  ].join("\n");

  for (const engine of ["seedance", "grok-video", "gemini-omni", "veo"]) {
    const out = compileI2v(bottleStill, { engine, duration: 6 });
    assert.equal(out.validation.ok, true, `${engine} bottle errors: ${JSON.stringify(out.validation.errors)}`);
    assert.deepEqual(out.validation.warnings, [], `${engine} bottle warnings: ${JSON.stringify(out.validation.warnings)}`);
    assert.match(out.prompt, /amber glass/iu, `${engine} preserves ## Bottle detail`);
    assert.match(out.prompt, /stone/iu, `${engine} preserves ## Stone surface detail`);
  }
}

// 2. Engine slot syntax boundaries are respected.
assert.match(compileI2v(seedreamStill, { engine: "seedance" }).prompt, /@Image 1/u);
assert.match(compileI2v(seedreamStill, { engine: "grok-video" }).prompt, /<IMAGE_0>/u);
assert.doesNotMatch(compileI2v(seedreamStill, { engine: "gemini-omni" }).prompt, /@Image|<IMAGE_/u);
assert.doesNotMatch(compileI2v(seedreamStill, { engine: "veo" }).prompt, /@Image|<IMAGE_/u);

// 3. Short <=5s clip never emits 4+ timestamp beats (no coherence/video-beat-overload).
const shortClip = compileI2v(seedreamStill, {
  engine: "seedance",
  duration: 4,
  cameraMotion: "매크로 슬라이드",
  subjectMotion: "안경테 고쳐 쓰기",
  audioCue: "무음",
});
assert.equal(shortClip.validation.ok, true);
assert.deepEqual(shortClip.validation.warnings, []);
assert.equal(shortClip.selected.camera_motion, "매크로 슬라이드");
assert.equal(shortClip.selected.subject_motion, "안경테 고쳐 쓰기");
assert.equal(shortClip.selected.audio_cue, "무음");

// 4. Veo dialogue uses unquoted colon syntax; "An 8-second" / "An 11-second" / "An 18-second" article holds across engines; silence + dialogue throws.
const veoSpeech = compileI2v(layeredStill, {
  engine: "veo",
  duration: 8,
  audioCue: "Clean Dialogue Room Bed",
  dialogue: '"잠시만 기다려 주세요"',
});
assert.equal(veoSpeech.validation.ok, true);
assert.deepEqual(veoSpeech.validation.warnings, []);
assert.match(veoSpeech.prompt, /^An 8-second 24fps cinema motion clip/u);
assert.match(veoSpeech.prompt, /She says: 잠시만 기다려 주세요\./u);
assert.doesNotMatch(veoSpeech.prompt, /["“”]/u, "Veo spoken dialogue carries zero quotation marks");
assert.match(compileI2v(layeredStill, { engine: "seedance", duration: 8 }).prompt, /\ban 8-second continuous motion clip\b/u);
assert.match(compileI2v(layeredStill, { engine: "veo", duration: 11 }).prompt, /^An 11-second\b/u);
assert.match(compileI2v(layeredStill, { engine: "gemini-omni", duration: 18 }).prompt, /^An 18-second\b/u);
assert.throws(() => compileI2v(layeredStill, { engine: "veo", audioCue: "무음", dialogue: "Hello" }), /silent audio cue/);

// 5. CLI smoke check (help + file JSON).
assert.equal(runCli(["--help"]).status, 0);
const cliRes = spawnSync(
  process.execPath,
  [path.join(root, "scripts/compile_i2v.mjs"), "--engine", "grok-video", "--json", path.join(root, "examples/seedream-cafe-portrait.prompt.txt")],
  { encoding: "utf8" },
);
assert.equal(cliRes.status, 0, cliRes.stderr);
const parsed = JSON.parse(cliRes.stdout);
assert.equal(parsed.engine, "grok-video");
assert.equal(parsed.validation.ok, true);

console.log("compile_i2v: all 5 video engines, lexicon motion/audio resolution, short-clip guard, and Veo dialogue passed.");
