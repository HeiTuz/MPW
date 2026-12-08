#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileI2v, runCli } from "./compile_i2v.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const seedreamStill = fs.readFileSync(path.join(root, "examples/seedream-p45-eyewear-catalog.prompt.txt"), "utf8");
const layeredStill = fs.readFileSync(path.join(root, "examples/studio-portrait.prompt.txt"), "utf8");

// 1. All 5 video engines bridge cleanly from both Seedream single-paragraph and layered GPT-Image still prompts with 0 errors and 0 warnings.
for (const engine of ["seedance", "grok-video", "gemini-omni", "veo", "video"]) {
  for (const [label, still] of [["seedream", seedreamStill], ["layered", layeredStill]]) {
    const out = compileI2v(still, { engine, duration: 6 });
    assert.equal(out.validation.ok, true, `${engine} (${label}) errors: ${JSON.stringify(out.validation.errors)}`);
    assert.deepEqual(out.validation.warnings, [], `${engine} (${label}) warnings: ${JSON.stringify(out.validation.warnings)}`);
    assert.doesNotMatch(out.prompt, /8K|real pores|## Identity Reference|## Finish|参考人物/u, `${engine} (${label}) stripped still bleed`);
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

// 4. Veo dialogue uses unquoted colon syntax; combining silence + dialogue throws.
const veoSpeech = compileI2v(layeredStill, {
  engine: "veo",
  duration: 6,
  audioCue: "Clean Dialogue Room Bed",
  dialogue: '"잠시만 기다려 주세요"',
});
assert.equal(veoSpeech.validation.ok, true);
assert.deepEqual(veoSpeech.validation.warnings, []);
assert.match(veoSpeech.prompt, /She says: 잠시만 기다려 주세요\./u);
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
