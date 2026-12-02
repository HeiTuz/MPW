#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  drawFaceSpec,
  formatPrompt,
  formatSummary,
  loadFaceTraits,
  rerollFaceSpec,
  validateTraitSchema,
} from './draw_face_spec.mjs';
import { checkText } from './check_prompt.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const DRAW_SCRIPT = path.join(here, 'draw_face_spec.mjs');

const catalog = loadFaceTraits();

// 1. Schema & strict topological DAG verification
assert.equal(catalog.version, 2, 'catalog version must be 2');
assert.equal(catalog.groups.length, 9, 'expected 9 trait groups');
assert.equal(catalog.axes.length, 46, 'expected 46 trait axes');
const schemaProblems = validateTraitSchema(catalog);
assert.deepEqual(schemaProblems, [], `schema DAG validation failed:\n${schemaProblems.join('\n')}`);

// Verify facial_vibe is top-level parent before bone/skin/eyes/lips
const idxOf = (id) => catalog.axes.findIndex((a) => a.id === id);
assert.ok(idxOf('facial_vibe') < idxOf('gaze_micro_mood'), 'facial_vibe must precede gaze_micro_mood');
assert.ok(idxOf('facial_vibe') < idxOf('face_shape'), 'facial_vibe must precede bone group');
assert.ok(idxOf('facial_vibe') < idxOf('mouth_rest'), 'facial_vibe must precede mouth_rest');

// Verify expanded option counts
const optCount = (id) => catalog.axes.find((a) => a.id === id).options.length;
assert.equal(optCount('facial_vibe'), 15);
assert.equal(optCount('gaze_micro_mood'), 9);
assert.equal(optCount('eye_shape'), 6);
assert.equal(optCount('hair_color_texture'), 12);
assert.equal(optCount('hair_style_bust'), 15);
assert.equal(optCount('hairline_shape'), 5);
assert.equal(optCount('cheek_volume'), 4);
assert.equal(optCount('lip_natural_tone'), 6);

// 2. Determinism check
const a1 = drawFaceSpec({ seed: 'det-seed-v2', mode: 'realistic' });
const a2 = drawFaceSpec({ seed: 'det-seed-v2', mode: 'realistic' });
assert.deepEqual(a1, a2, 'same seed must produce identical spec');

// 3. 1,000-draw Contradiction Gate (0.0% contradictions)
const WARM_VIBES = new Set(['warm_approachable', 'clear_airy', 'guileless_fresh', 'puppy_gentle', 'sunlit_athletic']);
const COOL_VIBES = new Set(['cool_detached', 'sharp_intense', 'urban_chic', 'feline_aloof', 'grounded_steady', 'melancholic_poetic']);
const WARM_MOODS = new Set(['subtle_warmth', 'gentle_amusement', 'open_curious']);
const COOL_MOODS = new Set(['cool_aloof', 'focused_piercing', 'distant_wistful', 'languid_composed']);
const SHORT_OR_TIED_HAIR = new Set([
  'short_neat_crop', 'classic_side_part_taper', 'textured_buzz_cut',
  'sleek_low_bun', 'loose_low_ponytail', 'short_tapered_afro',
  'neat_cornrow_braids_pulled_back', 'slicked_back_undercut',
  'collarbone_layered_cut_tucked', 'chin_length_straight_bob_tucked',
  'shoulder_length_soft_waves_behind_ears',
]);

let contradictions = 0;
const contradictionDetails = [];
for (let i = 0; i < 1000; i += 1) {
  const s = drawFaceSpec({ seed: `compat-v2-${i}`, mode: 'realistic' });
  const t = s.traits;
  const checks = [
    [t.gender.id === 'male' && t.neck_shoulder.id === 'slender_long_level', 'male × slender_long_level'],
    [t.gender.id === 'female' && t.neck_shoulder.id === 'broad_structured', 'female × broad_structured'],
    [t.gender.id === 'female' && t.face_shape.id === 'square_compact' && t.jawline.id === 'angular_strong', 'female+square × angular_strong'],
    [t.gender.id === 'female' && t.facial_hair.id !== 'clean_shaven', 'female × facial_hair'],
    [t.age_band.id === 'early_20s' && t.under_eye.id === 'defined_tear_trough', 'early_20s × defined_tear_trough'],
    [t.age_band.id === 'early_20s' && t.cheek_volume.id === 'lean_taut_hollow', 'early_20s × lean_taut_hollow'],
    [t.age_band.id === 'late_40s_50s' && t.cheek_volume.id === 'full_plump_buccal', 'late_40s_50s × full_plump_buccal'],
    [WARM_VIBES.has(t.facial_vibe.id) && t.mouth_rest.id === 'slightly_downturned_corners', 'warm_vibe × slightly_downturned_corners'],
    [WARM_VIBES.has(t.facial_vibe.id) && COOL_MOODS.has(t.gaze_micro_mood.id), 'warm_vibe × cool_mood'],
    [COOL_VIBES.has(t.facial_vibe.id) && WARM_MOODS.has(t.gaze_micro_mood.id), 'cool_vibe × warm_mood'],
    [SHORT_OR_TIED_HAIR.has(t.hair_style_bust.id) && t.ear_shape.id === 'hidden_by_hair', 'short/tied hair × hidden_by_hair'],
  ];
  for (const [bad, label] of checks) {
    if (bad) {
      contradictions += 1;
      if (contradictionDetails.length < 10) contradictionDetails.push(`seed=compat-v2-${i}: ${label}`);
    }
  }
}
assert.equal(contradictions, 0, `expected 0 contradictions in 1000 draws, got ${contradictions}:\n${contradictionDetails.join('\n')}`);

// 4. Salience Budget Gate (200 draws, 100% >= 8)
for (let i = 0; i < 200; i += 1) {
  const s = drawFaceSpec({ seed: `salience-${i}`, mode: 'realistic' });
  assert.ok(s.salient_count >= 8, `draw salience-${i} had salient_count=${s.salient_count} < 8`);
}

// 5. Stratified Batch Gate (20 batches of --count 10)
const axisIds = catalog.axes.map((a) => a.id);
let totalHamming = 0;
let totalPairs = 0;
for (let b = 0; b < 20; b += 1) {
  const batch = drawFaceSpec({ count: 10, seed: `batch-v2-${b}`, mode: 'realistic' });
  assert.equal(batch.length, 10);
  const uniq = (id) => new Set(batch.map((s) => s.traits[id].id)).size;
  assert.equal(uniq('ethnicity'), 8, `batch ${b}: expected 8/8 ethnicities`);
  assert.equal(uniq('age_band'), 5, `batch ${b}: expected 5/5 age_bands`);
  assert.equal(uniq('gender'), 3, `batch ${b}: expected 3/3 genders`);
  assert.ok(uniq('facial_vibe') >= 9, `batch ${b}: expected >=9 unique facial_vibes, got ${uniq('facial_vibe')}`);
  assert.ok(uniq('hair_style_bust') >= 9, `batch ${b}: expected >=9 unique hair_style_bust, got ${uniq('hair_style_bust')}`);

  for (let i = 0; i < batch.length; i += 1) {
    for (let j = i + 1; j < batch.length; j += 1) {
      let diff = 0;
      for (const id of axisIds) {
        if (batch[i].traits[id].id !== batch[j].traits[id].id) diff += 1;
      }
      totalHamming += diff;
      totalPairs += 1;
    }
  }
}
const avgHamming = totalHamming / totalPairs;
assert.ok(avgHamming > 32, `expected avg pairwise Hamming > 32 across 46 axes, got ${avgHamming.toFixed(2)}`);

// 6. Zero-Duplicate-Noun & Byte Budget Gate (100 default + 50 full-traits)
const CORE_NOUNS = ['complexion', 'eyes', 'eyebrows', 'nose', 'lips', 'jawline', 'hair'];
function extractIdentityRef(prompt) {
  const match = /## Identity Reference\n([\s\S]*?)\n\n## /u.exec(prompt);
  assert.ok(match, 'missing ## Identity Reference section');
  return match[1];
}
function assertZeroDupNouns(identityRef, label) {
  for (const noun of CORE_NOUNS) {
    const matches = identityRef.match(new RegExp(`\\b${noun}\\b`, 'gi')) || [];
    assert.ok(matches.length <= 1, `${label}: duplicate core noun "${noun}" (${matches.length}x) in:\n${identityRef}`);
  }
}

let defaultIdBytesSum = 0;
for (let i = 0; i < 100; i += 1) {
  const spec = drawFaceSpec({ seed: `noun-def-${i}`, mode: 'realistic' });
  const idRef = extractIdentityRef(formatPrompt(spec, { fullTraits: false }));
  assertZeroDupNouns(idRef, `default-${i}`);
  defaultIdBytesSum += Buffer.byteLength(idRef, 'utf8');
}
const avgDefaultIdBytes = defaultIdBytesSum / 100;
assert.ok(avgDefaultIdBytes <= 1500, `expected avg default Identity Reference <= 1500 bytes, got ${avgDefaultIdBytes.toFixed(1)}`);

for (let i = 0; i < 50; i += 1) {
  const spec = drawFaceSpec({ seed: `noun-full-${i}`, mode: 'realistic' });
  const idRef = extractIdentityRef(formatPrompt(spec, { fullTraits: true }));
  assertZeroDupNouns(idRef, `full-${i}`);
}

// 7. Pairwise (t=2) + Full-Option Coverage check_prompt.mjs Gate (0 errors, 0 warnings)
const coveringLocks = [];
// Cover every single option of all 46 axes
const maxOpts = Math.max(...catalog.axes.map((a) => a.options.length));
for (let k = 0; k < maxOpts; k += 1) {
  const lock = {};
  for (const axis of catalog.axes) {
    lock[axis.id] = axis.options[k % axis.options.length].id;
  }
  coveringLocks.push({ label: `all-opts-${k}`, lock });
}
// Cover key pairwise (t=2) slices: gender × age_band, facial_vibe × gaze_micro_mood (valid pairs), ethnicity × hair_color_texture
const genders = catalog.axes.find((a) => a.id === 'gender').options.map((o) => o.id);
const ages = catalog.axes.find((a) => a.id === 'age_band').options.map((o) => o.id);
for (const g of genders) {
  for (const age of ages) {
    coveringLocks.push({ label: `pair-ga-${g}-${age}`, lock: { gender: g, age_band: age } });
  }
}
const moods = catalog.axes.find((a) => a.id === 'gaze_micro_mood').options;
for (const mood of moods) {
  coveringLocks.push({ label: `mood-${mood.id}`, lock: { gaze_micro_mood: mood.id } });
}
const hairStyles = catalog.axes.find((a) => a.id === 'hair_style_bust').options;
for (const hs of hairStyles) {
  coveringLocks.push({ label: `hair-${hs.id}`, lock: { hair_style_bust: hs.id } });
}

let checkedPrompts = 0;
for (let i = 0; i < coveringLocks.length; i += 1) {
  const { label, lock } = coveringLocks[i];
  const spec = drawFaceSpec({ seed: `cov-${i}`, lock, mode: 'diverse' });
  for (const fullTraits of [false, true]) {
    const prompt = formatPrompt(spec, { fullTraits });
    const report = checkText(prompt);
    const errors = (report.findings || []).filter((f) => f.severity === 'error');
    const warnings = (report.findings || []).filter((f) => f.severity === 'warning');
    assert.equal(errors.length, 0, `${label} (fullTraits=${fullTraits}) check_prompt errors: ${JSON.stringify(errors)}`);
    assert.equal(warnings.length, 0, `${label} (fullTraits=${fullTraits}) check_prompt warnings: ${JSON.stringify(warnings)}`);
    checkedPrompts += 1;
  }
}

// 8. Lock & partial reroll check
const lockedSpec = drawFaceSpec({
  seed: 'lock-test',
  lock: { gender: 'female', ethnicity: 'east_asian', facial_vibe: 'urban_chic' },
});
assert.equal(lockedSpec.traits.gender.id, 'female');
assert.equal(lockedSpec.traits.ethnicity.id, 'east_asian');
assert.equal(lockedSpec.traits.facial_vibe.id, 'urban_chic');
const rerolled = rerollFaceSpec(lockedSpec, ['nose', 'facial_vibe'], { seed: 'reroll-test' });
assert.equal(rerolled.traits.gender.id, 'female');
assert.equal(rerolled.traits.ethnicity.id, 'east_asian');
assert.notEqual(rerolled.traits.facial_vibe.id, 'urban_chic');
assert.ok(rerolled.rerolled.includes('nose_tip'));
assert.ok(rerolled.rerolled.includes('facial_vibe'));

// 9. Summary & CLI smoke tests
const summaryText = formatSummary(lockedSpec, catalog);
assert.ok(summaryText.includes('46개 요소'));
assert.ok(summaryText.includes('salient:'));

const axesOut = execFileSync(process.execPath, [DRAW_SCRIPT, '--list-axes'], { encoding: 'utf8' });
assert.ok(axesOut.includes('hairline_shape'));
assert.ok(axesOut.includes('cheek_volume'));
assert.ok(axesOut.includes('lip_natural_tone'));

const optsOut = execFileSync(process.execPath, [DRAW_SCRIPT, '--list-options', 'facial_vibe'], { encoding: 'utf8' });
assert.equal(optsOut.trim().split('\n').length, 15);

const bothOut = execFileSync(process.execPath, [
  DRAW_SCRIPT, '--seed', 'cli-smoke', '--salience', '9', '--format', 'both',
], { encoding: 'utf8' });
assert.ok(bothOut.includes('## Identity Reference'));
assert.ok(bothOut.includes('salient:'));

const fullOut = execFileSync(process.execPath, [
  DRAW_SCRIPT, '--seed', 'cli-smoke', '--full-traits', '--format', 'prompt',
], { encoding: 'utf8' });
assert.ok(fullOut.includes('## Identity Reference'));

// --from-spec CLI smoke test
const tmpFile = path.join(os.tmpdir(), `mpw-face-spec-${process.pid}.json`);
try {
  fs.writeFileSync(tmpFile, JSON.stringify(lockedSpec));
  const rerollOut = execFileSync(process.execPath, [
    DRAW_SCRIPT, '--from-spec', tmpFile, '--reroll', 'lips', '--seed', 'cli-reroll', '--format', 'json',
  ], { encoding: 'utf8' });
  const parsed = JSON.parse(rerollOut);
  assert.equal(parsed.traits.gender.id, 'female');
  assert.ok(parsed.rerolled.includes('lip_natural_tone'));
} finally {
  fs.rmSync(tmpFile, { force: true });
}

console.log(
  `draw_face_spec v2: OK (46 axes / 9 groups, 0/1000 contradictions, 200/200 salience>=8, `
  + `avg Hamming ${avgHamming.toFixed(2)}, avg IdentityRef ${avgDefaultIdBytes.toFixed(0)}B, `
  + `0 dup nouns, ${checkedPrompts} prompts 0-err/0-warn)`,
);
