#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const runCli = (args) => execFileAsync(process.execPath, [DRAW_SCRIPT, ...args], { encoding: 'utf8' }).then((r) => r.stdout);
import {
  drawFaceSpec,
  formatPrompt,
  formatSummary,
  loadFaceTraits,
  rerollFaceSpec,
  validateTraitSchema,
} from './draw_face_spec.mjs';
import { checkText } from './check_prompt.mjs';
import { loadAll } from './find_tokens.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const DRAW_SCRIPT = path.join(here, 'draw_face_spec.mjs');
const FULL_FUZZ = process.env.MPW_FULL_FUZZ === '1';
const DEFAULT_MODE_DRAWS = FULL_FUZZ ? 5000 : 1200;
const WORD_SWEEP_DRAWS = FULL_FUZZ ? 2000 : 600;
const GRAMMAR_FUZZ_DRAWS = FULL_FUZZ ? 1000 : 350;

const catalog = loadFaceTraits();

// 1. Schema & strict topological DAG verification
assert.equal(catalog.version, 2, 'catalog version must be 2');
assert.equal(catalog.groups.length, 9, 'expected 9 trait groups');
assert.equal(catalog.axes.length, 48, 'expected 48 trait axes');
const schemaProblems = validateTraitSchema(catalog);
assert.deepEqual(schemaProblems, [], `schema DAG validation failed:\n${schemaProblems.join('\n')}`);

const idxOf = (id) => catalog.axes.findIndex((a) => a.id === id);
assert.ok(idxOf('ethnicity') < idxOf('nationality'), 'ethnicity must precede nationality');
assert.ok(idxOf('facial_vibe') < idxOf('gaze_micro_mood'), 'facial_vibe must precede gaze_micro_mood');
assert.ok(idxOf('facial_vibe') < idxOf('face_shape'), 'facial_vibe must precede bone group');
assert.ok(idxOf('hair_color_texture') < idxOf('hair_style_bust'), 'hair_color_texture must precede hair_style_bust');

const optCount = (id) => catalog.axes.find((a) => a.id === id).options.length;
assert.equal(optCount('gender'), 5);
assert.equal(optCount('nationality'), 48);
assert.equal(optCount('skin_tone'), 10);
assert.equal(optCount('midface_ratio'), 5);
assert.equal(optCount('lower_face_length'), 4);
assert.equal(optCount('facial_vibe'), 29);
assert.equal(optCount('gaze_micro_mood'), 9);
assert.equal(optCount('face_shape'), 8);
assert.equal(optCount('hairline_shape'), 6);
assert.equal(optCount('skin_texture'), 7);
assert.equal(optCount('eye_shape'), 8);
assert.equal(optCount('nose_tip'), 5);
assert.equal(optCount('cupids_bow'), 4);
assert.equal(optCount('lip_natural_tone'), 7);
assert.equal(optCount('hair_color_texture'), 12);
assert.equal(optCount('hair_style_bust'), 33);
assert.equal(optCount('facial_hair'), 8);

// Single-source-of-truth gate: every cultural mix token in face-traits.json must exist in references/image/lexicon/*.md
const lexiconTerms = new Set();
const poseCanonicalTokens = new Set();
for (const layer of loadAll()) {
  for (const row of layer.rows) {
    lexiconTerms.add(row.token.trim().toLowerCase());
    for (const alias of row.aliases || []) lexiconTerms.add(alias.trim().toLowerCase());
    if (layer.slug === 'pose') poseCanonicalTokens.add(row.token.trim());
  }
}
const missingMix = [];
for (const axis of catalog.axes) {
  for (const opt of axis.options) {
    if (opt.mix && !lexiconTerms.has(opt.mix.trim().toLowerCase())) {
      missingMix.push(`${axis.id}.${opt.id} -> ${opt.mix}`);
    }
  }
}
assert.deepEqual(missingMix, [], `face-traits.json mix tokens missing from lexicon/*.md:\n${missingMix.join('\n')}`);

// Verify every ethnicity has >= 3 eligible nationalities
const natAxis = catalog.axes.find((a) => a.id === 'nationality');
for (const eth of catalog.axes.find((a) => a.id === 'ethnicity').options) {
  const matching = natAxis.options.filter((n) => n.require?.ethnicity?.includes(eth.id));
  assert.ok(matching.length >= 3, `ethnicity ${eth.id} has only ${matching.length} nationalities`);
}

// 2. Determinism check
const a1 = drawFaceSpec({ seed: 'det-seed-v461', mode: 'realistic' });
const a2 = drawFaceSpec({ seed: 'det-seed-v461', mode: 'realistic' });
assert.deepEqual(a1, a2, 'same seed must produce identical spec');
assert.equal(formatPrompt(a1), formatPrompt(a2), 'same seed must produce identical seedream prompt');
assert.equal(formatPrompt(a1, { engine: 'gpt-image' }), formatPrompt(a2, { engine: 'gpt-image' }), 'same seed must produce identical gpt-image prompt');

// 3. 5,000-draw Default Mode Gate (neutral expression locked + 0.0% contradictions + female facial_hair omitted)
const WARM_VIBES = new Set([
  'warm_approachable', 'clear_airy', 'guileless_fresh', 'puppy_gentle',
  'sunlit_athletic', 'first_love_pure', 'juicy_bright_fresh',
  'tofu_soft_pure', 'boyish_youth_fresh',
  'deer_gentle_pure', 'bear_warm_sturdy',
]);
const COOL_VIBES = new Set([
  'cool_detached', 'sharp_intense', 'urban_chic', 'feline_aloof',
  'grounded_steady', 'melancholic_poetic', 'high_fashion_editorial',
  'ennui_languid', 'icy_cool_aloof', 'wolf_sharp_charisma',
  'fox_sharp_charm', 'noble_prince_refined', 'sculpted_chiseled_male',
]);
const WARM_MOODS = new Set(['subtle_warmth', 'gentle_amusement', 'open_curious']);
const COOL_MOODS = new Set(['cool_aloof', 'focused_piercing', 'distant_wistful', 'languid_composed']);
const SHORT_OR_TIED_HAIR = new Set([
  'short_neat_crop', 'classic_side_part_taper', 'textured_buzz_cut',
  'sleek_low_bun', 'loose_low_ponytail', 'short_tapered_afro',
  'neat_cornrow_braids_pulled_back', 'slicked_back_undercut',
  'collarbone_layered_cut_tucked', 'chin_length_straight_bob_tucked',
  'shoulder_length_soft_waves_behind_ears',
  'korean_dandy_cut', 'see_through_dandy', 'comma_part_hair',
  'center_part_curtain', 'as_perm_part', 'guile_cut_asym',
  'shadow_perm_crop', 'ivy_league_short', 'two_block_pomade',
  'spin_swallow_perm', 'french_crop_fade', 'high_skin_fade',
  'classic_pompadour_quiff', 'waves_360_taper', 'mens_half_up_long',
]);
const STRAIGHT_HAIR = new Set([
  'jet_black_straight', 'dark_espresso_fine', 'chestnut_brown_silky',
  'ash_brown_straight', 'honey_blonde_fine',
]);
const COIL_BLOCKED_STYLES = new Set([
  'classic_side_part_taper', 'swept_back_medium_layers', 'collarbone_layered_cut_tucked',
  'chin_length_straight_bob_tucked', 'shoulder_length_soft_waves_behind_ears',
  'long_straight_center_part_pulled_back', 'long_loose_waves_swept_behind_shoulders',
  'slicked_back_undercut',
  'korean_dandy_cut', 'see_through_dandy', 'comma_part_hair',
  'center_part_curtain', 'as_perm_part', 'medium_leaf_cut',
  'guile_cut_asym', 'shadow_perm_crop', 'ivy_league_short', 'two_block_pomade',
  'semi_mullet_wolf', 'spin_swallow_perm', 'wet_parted_fringe',
  'classic_pompadour_quiff', 'mens_half_up_long',
]);

const LIGHT_IRIS = new Set(['slate_blue', 'cool_steel_grey', 'muted_olive_green', 'hazel_green_flecked']);
const BLONDE_RED_HAIR = new Set(['copper_ginger_loose_curl', 'honey_blonde_fine', 'dirty_blonde_wavy', 'warm_auburn_wavy']);
const STRAIGHT_SMOOTH_HAIR = new Set(['jet_black_straight', 'soft_black_wavy', 'dark_espresso_fine', 'chestnut_brown_silky', 'ash_brown_straight']);

const FEMALE_ONLY_MIX_RE = /直角肩|天鹅颈|풍성한\s*여신\s*웨이브|청순\s*무쌍\s*눈매|樱桃小口|花瓣唇|과즙상|初恋脸|냉미녀|온미녀|단아한\s*고전미|明艳挂|艶髪ロング/u;
const MALE_GENDERED_MIX_RE = /조각미남|냉미남|온미남|청량미남|소년미|귀공자상|남자\s*웻\s*가르마|남자\s*장발\s*하프업/u;
const GRAMMAR_HYGIENE_RE = /\ban European\b|\ban Ukrainian\b|\ban [\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]|\ba (?!eu|ukrain|uni[a-z]|use|one\b|once\b|u[bcdfghjklmpqrstvwxyz][aeiou])[aeiou]|  +|, ,|\.\.|with ,|and ,|\ba a\b|3일 수염 three-day|Chevron Mustache thick|\b(?:French Crop|High Skin Fade|Classic Pompadour|360 Waves) (?:styled|clipped)|they are\s*[.,;]/i;
const MALE_ONLY_VIBES = new Set([
  'sculpted_chiseled_male', 'noble_prince_refined', 'boyish_youth_fresh',
  'dino_sculpted_charm', 'wolf_sharp_charisma', 'bear_warm_sturdy',
]);
const MALE_ONLY_HAIRS = new Set([
  'classic_side_part_taper', 'ivy_league_short', 'two_block_pomade',
  'spin_swallow_perm', 'wet_parted_fringe', 'french_crop_fade',
  'high_skin_fade', 'classic_pompadour_quiff', 'mens_half_up_long', 'waves_360_taper',
  'korean_dandy_cut', 'see_through_dandy', 'comma_part_hair',
  'as_perm_part', 'guile_cut_asym', 'shadow_perm_crop',
]);

let contradictions = 0;
const contradictionDetails = [];
for (let i = 0; i < DEFAULT_MODE_DRAWS; i += 1) {
  const s = drawFaceSpec({ seed: `compat-v471-${i}`, mode: 'realistic' });
  const t = s.traits;
  assert.equal(t.gaze_micro_mood.id, 'steady_calm', `default draw ${i} must lock steady_calm`);
  const natOpt = natAxis.options.find((n) => n.id === t.nationality.id);
  const checks = [
    [!natOpt.require.ethnicity.includes(t.ethnicity.id), 'ethnicity × nationality mismatch'],
    [t.ethnicity.id === 'black_african' && ['porcelain_pale', 'fair_ivory', 'light_beige'].includes(t.skin_tone.id), 'black_african × pale skin'],
    [['east_asian', 'white_european'].includes(t.ethnicity.id) && ['deep_chestnut', 'dark_espresso', 'deepest_ebony'].includes(t.skin_tone.id), 'east_asian/european × deep skin'],
    [['east_asian', 'southeast_asian', 'south_asian', 'black_african'].includes(t.ethnicity.id) && LIGHT_IRIS.has(t.iris_color.id), 'ethnicity × light iris (realistic)'],
    [['east_asian', 'southeast_asian', 'south_asian'].includes(t.ethnicity.id) && (BLONDE_RED_HAIR.has(t.hair_color_texture.id) || t.hair_color_texture.id === 'tight_black_coils'), 'asian × blonde/red/coils (realistic)'],
    [t.ethnicity.id === 'black_african' && (BLONDE_RED_HAIR.has(t.hair_color_texture.id) || STRAIGHT_SMOOTH_HAIR.has(t.hair_color_texture.id)), 'black_african × blonde/red/straight (realistic)'],
    [t.ethnicity.id === 'white_european' && t.hair_color_texture.id === 'tight_black_coils', 'white_european × tight_black_coils (realistic)'],
    [['white_european', 'black_african', 'middle_eastern_north_african', 'south_asian', 'hispanic_latino'].includes(t.ethnicity.id) && t.eyelid_type.id === 'monolid_smooth', 'ethnicity × monolid (realistic)'],
    [['golden_brown', 'deep_chestnut', 'dark_espresso', 'deepest_ebony'].includes(t.skin_tone.id) && t.lip_natural_tone.id === 'pale_soft_pink', 'dark skin × pale_soft_pink lip (realistic)'],
    [['deep_chestnut', 'dark_espresso', 'deepest_ebony'].includes(t.skin_tone.id) && t.lip_natural_tone.id === 'muted_neutral_beige', 'deep skin × muted_neutral_beige lip (realistic)'],
    [['porcelain_pale', 'fair_ivory', 'light_beige'].includes(t.skin_tone.id) && ['two_tone_plum_brown', 'deep_cocoa_rose'].includes(t.lip_natural_tone.id), 'pale skin × deep lip (realistic)'],
    [['male', 'trans_man'].includes(t.gender.id) && t.neck_shoulder.id === 'slender_long_level', 'male/trans_man × slender_long_level'],
    [['male', 'trans_man'].includes(t.gender.id) && t.jawline.id === 'narrow_v_tapered', 'male/trans_man × narrow_v_tapered'],
    [['female', 'trans_woman'].includes(t.gender.id) && t.neck_shoulder.id === 'broad_structured', 'female/trans_woman × broad_structured'],
    [['female', 'trans_woman'].includes(t.gender.id) && t.hairline_shape.id === 'm_shaped_receded', 'female/trans_woman × m_shaped_receded'],
    [['female', 'trans_woman'].includes(t.gender.id) && t.face_shape.id === 'square_compact' && t.jawline.id === 'angular_strong', 'female/trans_woman+square × angular_strong'],
    [['female', 'trans_woman'].includes(t.gender.id) && t.facial_hair.id !== 'none', 'female/trans_woman × facial_hair!=none'],
    [['female', 'trans_woman'].includes(t.gender.id) && MALE_ONLY_HAIRS.has(t.hair_style_bust.id), 'female/trans_woman × men-only haircut'],
    [['female', 'trans_woman'].includes(t.gender.id) && MALE_ONLY_VIBES.has(t.facial_vibe.id), 'female/trans_woman × male-only vibe'],
    [t.hair_color_texture.id !== 'tight_black_coils' && t.hair_style_bust.id === 'waves_360_taper', 'non-coils × waves_360_taper'],
    [t.age_band.id === 'early_20s' && t.facial_hair.id === 'chevron_mustache', 'early_20s × chevron_mustache (realistic)'],
    [t.face_shape.id === 'round_soft' && t.midface_ratio.id === 'long_midface', 'round_soft × long_midface'],
    [t.face_shape.id === 'heart_tapered' && t.lower_face_length.id === 'deep_structured_lower_third', 'heart_tapered × deep_structured_lower_third'],
    [t.age_band.id === 'early_20s' && t.under_eye.id === 'defined_tear_trough', 'early_20s × defined_tear_trough'],
    [t.age_band.id === 'early_20s' && t.cheek_volume.id === 'lean_taut_hollow', 'early_20s × lean_taut_hollow'],
    [t.age_band.id === 'late_40s_50s' && t.cheek_volume.id === 'full_plump_buccal', 'late_40s_50s × full_plump_buccal'],
    [WARM_VIBES.has(t.facial_vibe.id) && t.mouth_rest.id === 'slightly_downturned_corners', 'warm_vibe × slightly_downturned_corners'],
    [STRAIGHT_HAIR.has(t.hair_color_texture.id) && ['short_tapered_afro', 'medium_curls_pinned_away_from_face'].includes(t.hair_style_bust.id), 'straight × afro/curls'],
    [t.hair_color_texture.id === 'tight_black_coils' && COIL_BLOCKED_STYLES.has(t.hair_style_bust.id), 'coils × straight/swept style'],
    [SHORT_OR_TIED_HAIR.has(t.hair_style_bust.id) && t.ear_shape.id === 'hidden_by_hair', 'short/tied hair × hidden_by_hair'],
  ];
  for (const [bad, label] of checks) {
    if (bad) {
      contradictions += 1;
      if (contradictionDetails.length < 10) contradictionDetails.push(`seed=compat-v471-${i}: ${label}`);
    }
  }
  if (i < 60 && ['female', 'trans_woman'].includes(t.gender.id)) {
    const sum = formatSummary(s, catalog);
    assert.ok(!sum.includes('수염') && !sum.includes('면도'), `female summary must omit facial hair:\n${sum}`);
    for (const fullTraits of [false, true]) {
      const pr = formatPrompt(s, { fullTraits });
      assert.ok(!/\b(?:clean-shaven|stubble|beard|mustache|goatee)\b/i.test(pr), `female prompt must omit facial hair (fullTraits=${fullTraits})`);
    }
  }
}
assert.equal(contradictions, 0, `expected 0 contradictions in ${DEFAULT_MODE_DRAWS} realistic draws, got ${contradictions}:\n${contradictionDetails.join('\n')}`);

// 3b. Verify --mode diverse relaxes realistic_exclude and --lock overrides it
let diverseNonDarkIris = 0;
for (let i = 0; i < 200; i += 1) {
  const sd = drawFaceSpec({ seed: `div-${i}`, mode: 'diverse', lock: { ethnicity: 'east_asian' } });
  if (LIGHT_IRIS.has(sd.traits.iris_color.id)) diverseNonDarkIris += 1;
}
assert.ok(diverseNonDarkIris > 0, 'diverse mode should allow non-dark irises on east_asian');
const lockOverride = drawFaceSpec({ seed: 'ovr-1', mode: 'realistic', lock: { ethnicity: 'east_asian', iris_color: 'slate_blue' } });
assert.equal(lockOverride.traits.iris_color.id, 'slate_blue', '--lock must override realistic_exclude');

// 4. 500-draw --allow-mood Gate (0.0% vibe×mood contradictions & >= 7 distinct moods)
const seenMoods = new Set();
for (let i = 0; i < 500; i += 1) {
  const s = drawFaceSpec({ seed: `mood-v461-${i}`, mode: 'realistic', allowMood: true });
  const t = s.traits;
  seenMoods.add(t.gaze_micro_mood.id);
  assert.ok(!(WARM_VIBES.has(t.facial_vibe.id) && COOL_MOODS.has(t.gaze_micro_mood.id)), `warm_vibe × cool_mood on mood-v461-${i}`);
  assert.ok(!(COOL_VIBES.has(t.facial_vibe.id) && WARM_MOODS.has(t.gaze_micro_mood.id)), `cool_vibe × warm_mood on mood-v461-${i}`);
}
assert.ok(seenMoods.size >= 7, `expected >= 7 distinct moods under allowMood, got ${seenMoods.size}`);

// 5. Salience Budget Gate (200 draws, 100% >= 8)
for (let i = 0; i < 200; i += 1) {
  const s = drawFaceSpec({ seed: `salience-${i}`, mode: 'realistic' });
  assert.ok(s.salient_count >= 8, `draw salience-${i} had salient_count=${s.salient_count} < 8`);
}

// 6. Stratified Batch Gate (20 batches of --count 10)
const axisIds = catalog.axes.map((a) => a.id);
let totalHamming = 0;
let totalPairs = 0;
for (let b = 0; b < 20; b += 1) {
  const batch = drawFaceSpec({ count: 10, seed: `batch-v461-${b}`, mode: 'realistic' });
  assert.equal(batch.length, 10);
  const uniq = (id) => new Set(batch.map((s) => s.traits[id].id)).size;
  assert.equal(uniq('ethnicity'), 8, `batch ${b}: expected 8/8 ethnicities`);
  assert.equal(uniq('age_band'), 5, `batch ${b}: expected 5/5 age_bands`);
  assert.equal(uniq('gender'), 5, `batch ${b}: expected 5/5 genders`);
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
assert.ok(avgHamming > 32, `expected avg pairwise Hamming > 32 across 48 axes, got ${avgHamming.toFixed(2)}`);

// 7. Zero-Duplicate-Noun, Always-Midface & Byte Budget Gate (100 default + 50 full-traits)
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
let defaultMixCountSum = 0;
for (let i = 0; i < 100; i += 1) {
  const spec = drawFaceSpec({ seed: `noun-def-${i}`, mode: 'realistic' });
  const seedreamPrompt = formatPrompt(spec, { fullTraits: false, mix: true });
  assert.doesNotMatch(seedreamPrompt, /^## |\r?\n/mu, `default seedream-${i}: must be single paragraph with no ##`);
  assert.ok([...seedreamPrompt].length <= 4500, `default seedream-${i}: exceeds 4500 codepoints`);
  assert.ok(seedreamPrompt.trim().split(/\s+/u).length < 600, `default seedream-${i}: >= 600 words`);
  assert.ok(/\p{Script=Hangul}/u.test(seedreamPrompt), `default seedream-${i}: missing Hangul`);
  assert.ok(/\p{Script=Han}/u.test(seedreamPrompt), `default seedream-${i}: missing Han`);
  assert.ok(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(seedreamPrompt), `default seedream-${i}: missing Kana`);
  assert.doesNotMatch(seedreamPrompt, GRAMMAR_HYGIENE_RE, `default seedream-${i}: grammar hygiene failed`);

  const fullPrompt = formatPrompt(spec, { fullTraits: false, mix: true, engine: 'gpt-image' });
  const idRef = extractIdentityRef(fullPrompt);
  assertZeroDupNouns(idRef, `default-${i}`);
  assert.ok(/\bmidface\b/i.test(idRef), `default-${i}: midface length must always be anchored in Identity Reference`);
  // All 3 KR/CN/JP scripts must appear in every default prompt regardless of subject nationality
  assert.ok(/\p{Script=Hangul}/u.test(fullPrompt), `default-${i}: missing Hangul`);
  assert.ok(/\p{Script=Han}/u.test(fullPrompt), `default-${i}: missing Han`);
  assert.ok(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(fullPrompt), `default-${i}: missing Kana`);
  const mixTokens = idRef.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+(?:\s+[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+)*/gu) || [];
  defaultMixCountSum += mixTokens.length;
  defaultIdBytesSum += Buffer.byteLength(idRef, 'utf8');
}
const avgDefaultIdBytes = defaultIdBytesSum / 100;
const avgMixTokens = defaultMixCountSum / 100;
assert.ok(avgMixTokens >= 5, `expected avg >= 5 mix tokens in Identity Reference, got ${avgMixTokens.toFixed(2)}`);
assert.ok(avgDefaultIdBytes <= 1500, `expected avg default Identity Reference <= 1500 bytes, got ${avgDefaultIdBytes.toFixed(1)}`);

for (let i = 0; i < 50; i += 1) {
  const spec = drawFaceSpec({ seed: `noun-full-${i}`, mode: 'realistic' });
  const idRef = extractIdentityRef(formatPrompt(spec, { fullTraits: true, engine: 'gpt-image' }));
  assertZeroDupNouns(idRef, `full-${i}`);
  const fullSeedream = formatPrompt(spec, { fullTraits: true, engine: 'seedream' });
  assert.doesNotMatch(fullSeedream, GRAMMAR_HYGIENE_RE, `full seedream-${i}: grammar hygiene failed`);
}

// 7a. Full-traits Seedream prompts keep headroom under the 600-word Seedream limit.
const sweepGenders = catalog.axes.find((a) => a.id === 'gender').options.map((o) => o.id);
const longestSeedream = { words: 0, label: '', prompt: '' };
const sweepCases = [{ seed: 'w-11486', mode: 'realistic', gender: 'male' }];
for (let i = 0; i < WORD_SWEEP_DRAWS; i += 1) {
  sweepCases.push({ seed: `w-${i}`, mode: i % 2 ? 'diverse' : 'realistic', gender: sweepGenders[i % sweepGenders.length] });
}
for (const { seed, mode, gender } of sweepCases) {
  const spec = drawFaceSpec({ seed, mode, lock: { gender }, catalog });
  const prompt = formatPrompt(spec, { engine: 'seedream', mix: true, fullTraits: true });
  const words = prompt.trim().split(/\s+/u).length;
  if (words > longestSeedream.words) Object.assign(longestSeedream, { words, label: `${seed} ${mode} ${gender}`, prompt });
  if (seed === 'w-11486') {
    const rep = checkText(prompt, { engine: 'seedream' });
    assert.equal(rep.ok, true, `w-11486 seedream check_prompt not ok: ${JSON.stringify(rep.errors)}`);
    assert.deepEqual(rep.errors, [], `w-11486 seedream check_prompt errors: ${JSON.stringify(rep.errors)}`);
    assert.deepEqual(rep.warnings, [], `w-11486 seedream check_prompt warnings: ${JSON.stringify(rep.warnings)}`);
  }
}
assert.ok(longestSeedream.words < 590, `full-traits seedream too long: ${longestSeedream.words} words (${longestSeedream.label})`);
const longestReport = checkText(longestSeedream.prompt, { engine: 'seedream' });
assert.equal(longestReport.ok, true, `longest full-traits seedream (${longestSeedream.label}) not ok: ${JSON.stringify(longestReport.errors)}`);
assert.deepEqual(longestReport.errors, [], `longest full-traits seedream (${longestSeedream.label}) errors: ${JSON.stringify(longestReport.errors)}`);
assert.deepEqual(longestReport.warnings, [], `longest full-traits seedream (${longestSeedream.label}) warnings: ${JSON.stringify(longestReport.warnings)}`);

// 7b. Every mix token in face-traits.json must exist in references/image/lexicon/*.md or fixed-lines.md.
const lexDir = path.resolve(here, '../references/image/lexicon');
const allLex = [
  ...fs.readdirSync(lexDir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(lexDir, f), 'utf8')),
  fs.readFileSync(path.resolve(here, '../references/image/fixed-lines.md'), 'utf8'),
].join('\n');
for (const axis of catalog.axes) {
  for (const opt of axis.options) {
    if (opt.mix) assert.ok(allLex.includes(opt.mix), `face-traits.json ${axis.id}.${opt.id} mix token "${opt.mix}" missing from lexicon/fixed-lines.md`);
  }
}

// 8. Real check_prompt.mjs Covering Gate (report.ok === true, errors === [], warnings === [])
const coveringLocks = [];
const maxOpts = Math.max(...catalog.axes.map((a) => a.options.length));
const genderAxis = catalog.axes.find((a) => a.id === 'gender');
for (let k = 0; k < maxOpts; k += 1) {
  const lock = {};
  const pickedOpts = [];
  for (const axis of catalog.axes) {
    if (axis.id === 'ethnicity' || axis.id === 'gender') continue; // let nationality drive ethnicity; pick compatible gender below
    const opt = axis.options[k % axis.options.length];
    lock[axis.id] = opt.id;
    pickedOpts.push(opt);
  }
  const compatibleGenders = genderAxis.options.filter((g) => pickedOpts.every((opt) => (
    (!opt.require?.gender || opt.require.gender.includes(g.id))
    && (!opt.exclude?.gender || !opt.exclude.gender.includes(g.id))
  )));
  const preferredGender = genderAxis.options[k % genderAxis.options.length];
  lock.gender = (compatibleGenders.includes(preferredGender) ? preferredGender : compatibleGenders[0] || preferredGender).id;
  coveringLocks.push({ label: `all-opts-${k}`, lock });
}
for (const g of catalog.axes.find((a) => a.id === 'gender').options) {
  coveringLocks.push({ label: `gender-${g.id}`, lock: { gender: g.id } });
}
for (const mood of catalog.axes.find((a) => a.id === 'gaze_micro_mood').options) {
  coveringLocks.push({ label: `mood-${mood.id}`, lock: { gaze_micro_mood: mood.id } });
}
for (const tone of catalog.axes.find((a) => a.id === 'skin_tone').options) {
  coveringLocks.push({ label: `tone-${tone.id}`, lock: { skin_tone: tone.id } });
}

let checkedPrompts = 0;
for (let i = 0; i < coveringLocks.length; i += 1) {
  const { label, lock } = coveringLocks[i];
  const spec = drawFaceSpec({ seed: `cov-${i}`, lock, mode: 'diverse', allowMood: true });
  for (const fullTraits of [false, true]) {
    const seedreamPrompt = formatPrompt(spec, { fullTraits });
    assert.doesNotMatch(seedreamPrompt, /^## |\r?\n/mu, `${label} (fullTraits=${fullTraits}) default seedream must be single paragraph`);
    assert.doesNotMatch(seedreamPrompt, GRAMMAR_HYGIENE_RE, `${label} (fullTraits=${fullTraits}) seedream grammar hygiene failed`);
    assert.ok([...seedreamPrompt].length <= 4500, `${label} (fullTraits=${fullTraits}) exceeds 4500 codepoints`);
    const seedreamReport = checkText(seedreamPrompt, { engine: 'seedream' });
    assert.equal(seedreamReport.ok, true, `${label} (fullTraits=${fullTraits}) seedream check_prompt not ok: ${JSON.stringify(seedreamReport.errors)}`);
    assert.deepEqual(seedreamReport.errors, [], `${label} (fullTraits=${fullTraits}) seedream check_prompt errors: ${JSON.stringify(seedreamReport.errors)}`);
    assert.deepEqual(seedreamReport.warnings, [], `${label} (fullTraits=${fullTraits}) seedream check_prompt warnings: ${JSON.stringify(seedreamReport.warnings)}`);
    checkedPrompts += 1;

    const gptPrompt = formatPrompt(spec, { fullTraits, engine: 'gpt-image' });
    assert.doesNotMatch(gptPrompt, GRAMMAR_HYGIENE_RE, `${label} (fullTraits=${fullTraits}) gpt-image grammar hygiene failed`);
    const poseHeadMatch = /## Pose\n([^—\n]+?)\s+—/u.exec(gptPrompt);
    assert.ok(poseHeadMatch, `${label} missing ## Pose line head`);
    assert.ok(poseCanonicalTokens.has(poseHeadMatch[1].trim()), `${label} Pose head "${poseHeadMatch[1].trim()}" is not a canonical token in lexicon/pose.md`);
    const gptReport = checkText(gptPrompt, { engine: 'gpt-image' });
    assert.equal(gptReport.ok, true, `${label} (fullTraits=${fullTraits}) gpt-image check_prompt not ok: ${JSON.stringify(gptReport.errors)}`);
    assert.deepEqual(gptReport.errors, [], `${label} (fullTraits=${fullTraits}) gpt-image check_prompt errors: ${JSON.stringify(gptReport.errors)}`);
    assert.deepEqual(gptReport.warnings, [], `${label} (fullTraits=${fullTraits}) gpt-image check_prompt warnings: ${JSON.stringify(gptReport.warnings)}`);
    checkedPrompts += 1;
  }
}

// 8b. 200-draw East Asian male diversity & check_prompt regression gate
const eaMaleHairs = new Set();
const eaMaleAngles = new Set();
let eaMaleBangs = 0;
for (let i = 0; i < 200; i += 1) {
  const spec = drawFaceSpec({
    seed: `ea-male-${i}`,
    mode: 'realistic',
    lock: { gender: 'male', ethnicity: 'east_asian' },
  });
  const t = spec.traits;
  assert.equal(typeof t.hair_style_bust.covers_forehead, 'boolean', `ea-male-${i} covers_forehead must be boolean`);
  eaMaleHairs.add(t.hair_style_bust.id);
  if (t.hair_style_bust.covers_forehead) eaMaleBangs += 1;

  for (const mix of [true, ...(i < 30 ? [false] : [])]) {
    const sPrompt = formatPrompt(spec, { mix, engine: 'seedream' });
    assert.doesNotMatch(sPrompt, FEMALE_ONLY_MIX_RE, `ea-male-${i} seedream (mix=${mix}) leaked female-only mix token`);
    assert.doesNotMatch(sPrompt, GRAMMAR_HYGIENE_RE, `ea-male-${i} seedream (mix=${mix}) grammar hygiene failed`);
    if (!mix) assert.doesNotMatch(sPrompt, /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u, `ea-male-${i} seedream --no-mix must contain 0 CJK chars`);
    const sRep = checkText(sPrompt, { engine: 'seedream' });
    assert.equal(sRep.ok, true, `ea-male-${i} seedream (mix=${mix}) not ok: ${JSON.stringify(sRep.errors)}`);
    assert.deepEqual(sRep.errors, [], `ea-male-${i} seedream (mix=${mix}) errors: ${JSON.stringify(sRep.errors)}`);
    if (mix) assert.deepEqual(sRep.warnings, [], `ea-male-${i} seedream (mix=${mix}) warnings: ${JSON.stringify(sRep.warnings)}`);
    else assert.deepEqual(sRep.warnings.filter((w) => !w.code.startsWith('mix/')), [], `ea-male-${i} seedream --no-mix non-mix warnings: ${JSON.stringify(sRep.warnings)}`);

    const gPrompt = formatPrompt(spec, { mix, engine: 'gpt-image' });
    assert.doesNotMatch(gPrompt, FEMALE_ONLY_MIX_RE, `ea-male-${i} gpt-image (mix=${mix}) leaked female-only mix token`);
    assert.doesNotMatch(gPrompt, GRAMMAR_HYGIENE_RE, `ea-male-${i} gpt-image (mix=${mix}) grammar hygiene failed`);
    if (!mix) assert.doesNotMatch(gPrompt, /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u, `ea-male-${i} gpt-image --no-mix must contain 0 CJK chars`);
    const poseHead = /## Pose\n([^—\n]+?)\s+—/u.exec(gPrompt)?.[1]?.trim();
    assert.ok(poseCanonicalTokens.has(poseHead), `ea-male-${i} Pose head "${poseHead}" missing from lexicon/pose.md`);
    if (mix) {
      if (poseHead === 'Standing Still') eaMaleAngles.add('front');
      else if (/opposite side/u.test(gPrompt)) eaMaleAngles.add('three_quarter_right');
      else eaMaleAngles.add('three_quarter_left');
    }
    const gRep = checkText(gPrompt, { engine: 'gpt-image' });
    assert.equal(gRep.ok, true, `ea-male-${i} gpt-image (mix=${mix}) not ok: ${JSON.stringify(gRep.errors)}`);
    assert.deepEqual(gRep.errors, [], `ea-male-${i} gpt-image (mix=${mix}) errors: ${JSON.stringify(gRep.errors)}`);
    if (mix) assert.deepEqual(gRep.warnings, [], `ea-male-${i} gpt-image (mix=${mix}) warnings: ${JSON.stringify(gRep.warnings)}`);
    else assert.deepEqual(gRep.warnings.filter((w) => !w.code.startsWith('mix/')), [], `ea-male-${i} gpt-image --no-mix non-mix warnings: ${JSON.stringify(gRep.warnings)}`);
    checkedPrompts += 2;
  }
}
assert.ok(eaMaleHairs.size >= 10, `expected >= 10 distinct East Asian male hairstyles in 200 draws, got ${eaMaleHairs.size}`);
assert.ok(eaMaleBangs >= 60, `expected >= 30% (60/200) East Asian male bangs/fringe cuts, got ${eaMaleBangs}/200`);
assert.ok(eaMaleAngles.size >= 2, `expected >= 2 distinct bust angles across 200 draws, got ${eaMaleAngles.size}`);
assert.equal(eaMaleAngles.size, 3, `expected all 3 deterministic bust angles across 200 draws, got ${[...eaMaleAngles].join(',')}`);

// 8c. trans_woman / trans_man exclusion parity & female/trans_woman 0-leak regression gate
for (let i = 0; i < 200; i += 1) {
  const tw = drawFaceSpec({ seed: `tw-parity-${i}`, mode: 'realistic', lock: { gender: 'trans_woman' } });
  assert.notEqual(tw.traits.neck_shoulder.id, 'broad_structured');
  assert.notEqual(tw.traits.hairline_shape.id, 'm_shaped_receded');
  assert.ok(!(tw.traits.face_shape.id === 'square_compact' && tw.traits.jawline.id === 'angular_strong'));
  assert.equal(tw.traits.facial_hair.id, 'none');
  assert.equal(MALE_ONLY_VIBES.has(tw.traits.facial_vibe.id), false, `trans_woman leaked male vibe ${tw.traits.facial_vibe.id}`);
  assert.equal(MALE_ONLY_HAIRS.has(tw.traits.hair_style_bust.id), false, `trans_woman leaked male hair ${tw.traits.hair_style_bust.id}`);

  const fm = drawFaceSpec({ seed: `fm-parity-${i}`, mode: 'realistic', lock: { gender: 'female' } });
  assert.equal(MALE_ONLY_VIBES.has(fm.traits.facial_vibe.id), false, `female leaked male vibe ${fm.traits.facial_vibe.id}`);
  assert.equal(MALE_ONLY_HAIRS.has(fm.traits.hair_style_bust.id), false, `female leaked male hair ${fm.traits.hair_style_bust.id}`);

  const tm = drawFaceSpec({ seed: `tm-parity-${i}`, mode: 'realistic', lock: { gender: 'trans_man' } });
  assert.notEqual(tm.traits.neck_shoulder.id, 'slender_long_level');
  assert.notEqual(tm.traits.jawline.id, 'narrow_v_tapered');
}

// 8d. Grammar hygiene (Monte Carlo + targeted European/Ukrainian/妈生好皮/facial_hair/hair_style_bust)
for (let i = 0; i < GRAMMAR_FUZZ_DRAWS; i += 1) {
  const s = drawFaceSpec({ seed: `gram-1k-${i}`, mode: i % 2 === 0 ? 'realistic' : 'diverse', allowMood: i % 4 === 0 });
  for (const engine of ['seedream', 'gpt-image']) {
    const pr = formatPrompt(s, { engine, fullTraits: i % 5 === 0 });
    assert.doesNotMatch(pr, GRAMMAR_HYGIENE_RE, `1k grammar glitch (${engine}, seed=gram-1k-${i})`);
  }
}

const euroSpec = drawFaceSpec({
  seed: 'euro-article-check',
  lock: { gender: 'female', ethnicity: 'white_european', nationality: 'american', skin_texture: 'natural_even' },
});
const euroPrompt = formatPrompt(euroSpec, { engine: 'seedream', fullTraits: true });
assert.match(euroPrompt, /\ba European American woman\b/, `expected "a European American woman" in:\n${euroPrompt}`);
assert.doesNotMatch(euroPrompt, /\ban European\b/, euroPrompt);
assert.match(euroPrompt, /\ba 妈生好皮 even satin-matte finish\b/, `expected "a 妈生好皮 even satin-matte finish" in:\n${euroPrompt}`);
assert.doesNotMatch(euroPrompt, /\ban 妈生好皮\b/, euroPrompt);

const ukrSpec = drawFaceSpec({
  seed: 'ukr-article-check',
  lock: { gender: 'male', ethnicity: 'white_european', nationality: 'ukrainian' },
});
assert.match(formatPrompt(ukrSpec, { engine: 'seedream' }), /\ba Ukrainian man\b/);

const fhHairSpec1 = drawFaceSpec({
  seed: 'fh-hair-1',
  lock: { gender: 'male', ethnicity: 'white_european', hair_style_bust: 'french_crop_fade', facial_hair: 'chevron_mustache' },
});
const fhHairP1 = formatPrompt(fhHairSpec1, { engine: 'seedream', fullTraits: true });
assert.match(fhHairP1, /sporting a thick, straight-edged chevron mustache/);
assert.match(fhHairP1, /The hair is styled in a French Crop, a short cut/);
assert.doesNotMatch(fhHairP1, GRAMMAR_HYGIENE_RE);

const fhHairSpec2 = drawFaceSpec({
  seed: 'fh-hair-2',
  lock: { gender: 'male', ethnicity: 'black_african', hair_color_texture: 'tight_black_coils', hair_style_bust: 'waves_360_taper', facial_hair: 'three_day_stubble' },
});
const fhHairP2 = formatPrompt(fhHairSpec2, { engine: 'seedream', fullTraits: true });
assert.match(fhHairP2, /sporting a 3일 수염 dark stubble shadow/);
assert.match(fhHairP2, /The hair is clipped short in 360 Waves, brushed flat into/);
assert.doesNotMatch(fhHairP2, GRAMMAR_HYGIENE_RE);

// 8e. Androgynous facial_hair.none & clash-free mix gate (200 draws)
let androClean = 0;
let androNone = 0;
for (let i = 0; i < 200; i += 1) {
  const s = drawFaceSpec({ seed: `andro-${i}`, mode: 'realistic', lock: { gender: 'androgynous' } });
  if (s.traits.facial_hair.id === 'none') {
    androNone += 1;
    const sum = formatSummary(s, catalog);
    assert.ok(!sum.includes('수염') && !sum.includes('면도'), `androgynous none summary must omit facial hair:\n${sum}`);
  }
  if (['none', 'clean_shaven'].includes(s.traits.facial_hair.id)) androClean += 1;
  for (const engine of ['seedream', 'gpt-image']) {
    const pr = formatPrompt(s, { engine, fullTraits: i % 3 === 0 });
    assert.doesNotMatch(pr, FEMALE_ONLY_MIX_RE, `andro-${i} (${engine}) leaked female-only mix token`);
    assert.doesNotMatch(pr, MALE_GENDERED_MIX_RE, `andro-${i} (${engine}) leaked male-gendered mix token`);
    assert.doesNotMatch(pr, GRAMMAR_HYGIENE_RE, `andro-${i} (${engine}) failed grammar hygiene`);
    if (i < 40) {
      const rep = checkText(pr, { engine });
      assert.equal(rep.ok, true, `andro-${i} (${engine}) checkText errors: ${JSON.stringify(rep.errors)}`);
      assert.deepEqual(rep.warnings, [], `andro-${i} (${engine}) checkText warnings: ${JSON.stringify(rep.warnings)}`);
    }
  }
}
assert.ok(androNone > 0, 'androgynous must be able to draw facial_hair.none');
assert.ok(androClean >= 110, `expected >= 55% clean-faced androgynous draws, got ${androClean}/200`);

// 9. Reverse lock propagation (nationality -> ethnicity) & pipe allowlist lock
assert.equal(drawFaceSpec({ seed: 'rev-1', lock: { nationality: 'south_sudanese' } }).traits.ethnicity.id, 'black_african');
assert.equal(drawFaceSpec({ seed: 'rev-2', lock: { nationality: 'korean_american' } }).traits.ethnicity.id, 'east_asian');
assert.equal(drawFaceSpec({ seed: 'rev-3', lock: { nationality: 'thai' } }).traits.ethnicity.id, 'southeast_asian');
assert.equal(drawFaceSpec({ seed: 'rev-4', lock: { nationality: 'dutch' } }).traits.ethnicity.id, 'white_european');

const batchPipe = drawFaceSpec({
  count: 3,
  seed: 'pipe-demo',
  lock: {
    gender: 'female',
    ethnicity: 'east_asian',
    age_band: 'early_20s|late_20s',
    facial_vibe: 'clear_airy|guileless_fresh',
    nose_bridge_height: 'high_defined_bridge',
    eye_size: 'large_open',
    lip_fullness: 'full_plush',
  },
});
assert.equal(batchPipe.length, 3);
for (const s of batchPipe) {
  assert.ok(['early_20s', 'late_20s'].includes(s.traits.age_band.id));
  assert.ok(['clear_airy', 'guileless_fresh'].includes(s.traits.facial_vibe.id));
  assert.equal(s.traits.gaze_micro_mood.id, 'steady_calm');
  assert.equal(s.traits.facial_hair.id, 'none');
}
assert.equal(new Set(batchPipe.map((s) => s.traits.nationality.id)).size, 3, '3-draw east_asian batch should have 3 distinct nationalities');
assert.equal(new Set(batchPipe.map((s) => s.traits.hair_style_bust.id)).size, 3, '3-draw batch should have 3 distinct hairstyles');

// 10. Partial reroll & CLI smoke tests
const lockedSpec = batchPipe[0];
const rerolled = rerollFaceSpec(lockedSpec, ['nose', 'facial_vibe'], { seed: 'reroll-test' });
assert.equal(rerolled.traits.gender.id, 'female');
assert.equal(rerolled.traits.gaze_micro_mood.id, 'steady_calm');
assert.ok(rerolled.rerolled.includes('nose_tip'));

const tmpFile = path.join(os.tmpdir(), `mpw-face-spec-${process.pid}.json`);
let bothOut, defaultPromptOut, noMixSeedreamOut, noMixOut, moodOut, rerollOut;
try {
  fs.writeFileSync(tmpFile, JSON.stringify(lockedSpec));
  const smokeTasks = [
    () => runCli(['--seed', 'cli-smoke', '--format', 'both']),
    () => runCli(['--seed', 'cli-smoke', '--format', 'prompt']).then((s) => s.trim()),
    () => runCli(['--seed', 'cli-smoke', '--no-mix', '--format', 'prompt']).then((s) => s.trim()),
    () => runCli(['--seed', 'cli-smoke', '--engine', 'gpt-image', '--no-mix', '--format', 'prompt']),
    () => runCli(['--seed', 'cli-smoke-mood', '--allow-mood', '--format', 'summary']),
    () => runCli(['--from-spec', tmpFile, '--reroll', 'lips', '--seed', 'cli-reroll', '--format', 'json']),
  ];
  const smokeResults = new Array(smokeTasks.length);
  const smokeConcurrency = process.env.MPW_TEST_RUNNER === '1' ? 2 : smokeTasks.length;
  let smokeIdx = 0;
  await Promise.all(Array.from({ length: smokeConcurrency }, async () => {
    while (smokeIdx < smokeTasks.length) {
      const idx = smokeIdx++;
      smokeResults[idx] = await smokeTasks[idx]();
    }
  }));
  [
    bothOut,
    defaultPromptOut,
    noMixSeedreamOut,
    noMixOut,
    moodOut,
    rerollOut,
  ] = smokeResults;
} finally {
  fs.rmSync(tmpFile, { force: true });
}

assert.ok(bothOut.includes('48개 요소'));
assert.ok(bothOut.includes('완전 무표정'));

assert.doesNotMatch(defaultPromptOut, /^## |\r?\n/mu, 'CLI default prompt must be Seedream single paragraph');
assert.match(defaultPromptOut, /柔和漫射光/u, 'default face prompt must use soft indoor diffused light');
assert.match(defaultPromptOut, /간접광/u, 'default face prompt must include bounce/indirect wrap fill');
assert.match(defaultPromptOut, /무표정/u, 'default face prompt must use canonical listed token 무표정');
assert.doesNotMatch(defaultPromptOut, /완전 무표정/u, 'default face prompt must not emit unlisted 완전 무표정');
assert.match(defaultPromptOut, /pale warm-white/u, 'default face prompt must use bright pale warm-white backdrop');
assert.doesNotMatch(defaultPromptOut, /mid-gray|from camera left|along the far cheek|高光/iu, 'default face prompt must not use dark mid-gray backdrop, one-sided directional key, or harsh specular 高光');
const defaultCliReport = checkText(defaultPromptOut, { engine: 'seedream' });
assert.equal(defaultCliReport.ok, true);
assert.deepEqual(defaultCliReport.errors, []);
assert.deepEqual(defaultCliReport.warnings, []);

assert.doesNotMatch(noMixSeedreamOut, /^## |\r?\n/mu, 'CLI --no-mix seedream must be single paragraph');
assert.doesNotMatch(noMixSeedreamOut, /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u, 'CLI --no-mix seedream must contain 0 CJK characters');
const noMixSeedreamReport = checkText(noMixSeedreamOut, { engine: 'seedream' });
assert.equal(noMixSeedreamReport.ok, true);
assert.deepEqual(noMixSeedreamReport.errors, []);
assert.deepEqual(noMixSeedreamReport.warnings.filter((w) => !w.code.startsWith('mix/')), []);

assert.ok(noMixOut.includes('## Identity Reference'));
assert.doesNotMatch(noMixOut, /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u, 'CLI --no-mix gpt-image must contain 0 CJK characters across all sections');
assert.match(noMixOut, /diffused light/iu, 'GPT Image --no-mix face prompt must use soft indoor diffused light');
assert.match(noMixOut, /pale warm-white/u, 'GPT Image face prompt must use bright pale warm-white backdrop');
assert.doesNotMatch(noMixOut, /mid-gray|from camera left|along the far cheek|高光/iu, 'GPT Image face prompt must not use dark mid-gray backdrop, one-sided directional key, or harsh specular 高光');
assert.ok(!/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(extractIdentityRef(noMixOut)), '--no-mix Identity Reference must be pure ASCII English');
const noMixGptReport = checkText(noMixOut, { engine: 'gpt-image' });
assert.equal(noMixGptReport.ok, true);
assert.deepEqual(noMixGptReport.errors, []);
assert.deepEqual(noMixGptReport.warnings.filter((w) => !w.code.startsWith('mix/')), []);

const defaultGptOut = formatPrompt(drawFaceSpec({ seed: 'cli-smoke', mode: 'realistic' }), { engine: 'gpt-image', mix: true });
assert.match(defaultGptOut, /柔和漫射光/u, 'GPT Image mixed face prompt must use soft indoor diffused light');
assert.doesNotMatch(defaultGptOut, /완전 무표정/u, 'GPT Image mixed face prompt must not emit unlisted 완전 무표정');
const defaultGptReport = checkText(defaultGptOut, { engine: 'gpt-image' });
assert.equal(defaultGptReport.ok, true);
assert.deepEqual(defaultGptReport.errors, []);
assert.deepEqual(defaultGptReport.warnings, []);

assert.ok(moodOut.includes('표정 기색 허용'));

const parsed = JSON.parse(rerollOut);
assert.equal(parsed.traits.gender.id, 'female');
assert.ok(parsed.rerolled.includes('lip_natural_tone'));

const pkg = JSON.parse(fs.readFileSync(path.resolve(here, '../package.json'), 'utf8'));
console.log(
  `draw_face_spec v${pkg.version}: OK (48 axes / 9 groups / 48 nationalities / 10 skin tones, `
  + `0/${DEFAULT_MODE_DRAWS} realistic contradictions, 200/200 salience>=8, avg Hamming ${avgHamming.toFixed(2)}, `
  + `avg IdentityRef ${avgDefaultIdBytes.toFixed(0)}B / ${avgMixTokens.toFixed(1)} mix tokens, 0 dup nouns, ${checkedPrompts} prompts 0-err/0-warn)`,
);
