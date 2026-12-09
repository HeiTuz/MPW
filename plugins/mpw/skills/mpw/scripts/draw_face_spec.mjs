#!/usr/bin/env node
// 48-trait bust-shot face specification drawer & MPW prompt builder (v2: causal DAG,
// stratified batch sampling, salience budget, neutral character-sheet default,
// salience-first zero-duplicate-noun prompt).
// Usage:
//   node scripts/draw_face_spec.mjs [--count N] [--seed STR] [--lock k=v|v2,k2=v3]
//     [--from-spec FILE|- --reroll axis_or_group,...] [--mode realistic|diverse]
//     [--salience K] [--allow-mood] [--no-mix] [--full-traits] [--engine seedream|gpt-image] [--format json|summary|prompt|both]
//     [--list-axes] [--list-options AXIS]
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TRAITS_PATH = path.resolve(here, '../references/image/face-traits.json');
const DEFAULT_SALIENCE = 8;
const STRATIFY_AXES = ['ethnicity', 'gender', 'age_band', 'facial_vibe'];

let cachedTraits = null;
export function loadFaceTraits(filePath = TRAITS_PATH) {
  if (filePath === TRAITS_PATH && cachedTraits) return cachedTraits;
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (filePath === TRAITS_PATH) cachedTraits = data;
  return data;
}

export function validateTraitSchema(catalog) {
  const problems = [];
  if (!catalog || !Array.isArray(catalog.groups) || !Array.isArray(catalog.axes)) {
    return ['catalog must have groups and axes arrays'];
  }
  const groupIds = new Set(catalog.groups.map((g) => g.id));
  const axisIndex = new Map();
  const axisOptions = new Map();

  for (let i = 0; i < catalog.axes.length; i += 1) {
    const axis = catalog.axes[i];
    if (axisIndex.has(axis.id)) problems.push(`duplicate axis id: ${axis.id}`);
    if (!groupIds.has(axis.group)) problems.push(`axis ${axis.id} references unknown group ${axis.group}`);
    axisIndex.set(axis.id, i);
    const optIds = new Set();
    for (const opt of axis.options) {
      if (optIds.has(opt.id)) problems.push(`duplicate option id ${opt.id} on axis ${axis.id}`);
      optIds.add(opt.id);
    }
    axisOptions.set(axis.id, optIds);
    if (axis.salient_pool && !axis.options.some((o) => !o.is_default)) {
      problems.push(`salient_pool axis ${axis.id} has no non-default option`);
    }
  }

  const checkRef = (childId, childIdx, refAxis, refVals, kind) => {
    if (!axisIndex.has(refAxis)) {
      problems.push(`${childId} ${kind} references unknown axis ${refAxis}`);
      return;
    }
    const parentIdx = axisIndex.get(refAxis);
    if (parentIdx >= childIdx) {
      problems.push(`topological DAG violation: ${childId} (idx ${childIdx}) ${kind} references ${refAxis} (idx ${parentIdx})`);
    }
    const validOpts = axisOptions.get(refAxis);
    for (const val of refVals) {
      if (!validOpts.has(val)) {
        problems.push(`${childId} ${kind} references unknown option ${refAxis}=${val}`);
      }
    }
  };

  for (let i = 0; i < catalog.axes.length; i += 1) {
    const axis = catalog.axes[i];
    for (const opt of axis.options) {
      if (opt.require) {
        for (const [depAxis, vals] of Object.entries(opt.require)) {
          checkRef(`${axis.id}.${opt.id}`, i, depAxis, vals, 'require');
        }
      }
      if (opt.exclude) {
        for (const [depAxis, vals] of Object.entries(opt.exclude)) {
          checkRef(`${axis.id}.${opt.id}`, i, depAxis, vals, 'exclude');
        }
      }
      if (opt.realistic_exclude) {
        for (const [depAxis, vals] of Object.entries(opt.realistic_exclude)) {
          checkRef(`${axis.id}.${opt.id}`, i, depAxis, vals, 'realistic_exclude');
        }
      }
      if (opt.exclude_all) {
        for (const clause of opt.exclude_all) {
          for (const [depAxis, vals] of Object.entries(clause)) {
            checkRef(`${axis.id}.${opt.id}`, i, depAxis, vals, 'exclude_all');
          }
        }
      }
      if (opt.boost) {
        for (const [depAxis, map] of Object.entries(opt.boost)) {
          checkRef(`${axis.id}.${opt.id}`, i, depAxis, Object.keys(map), 'boost');
        }
      }
    }
  }

  return problems;
}

function hashToUint32(seedStr) {
  const digest = createHash('sha256').update(String(seedStr)).digest();
  return digest.readUInt32BE(0);
}

function createPrng(seedStr) {
  let state = hashToUint32(seedStr) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rand) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildStratifiedSchedule(options, count, rand) {
  const ids = options.map((o) => o.id);
  const schedule = [];
  while (schedule.length < count) {
    const block = shuffleInPlace(ids.slice(), rand);
    for (const id of block) {
      if (schedule.length < count) schedule.push(id);
    }
  }
  return schedule;
}

function isExcluded(option, chosen, mode = 'realistic') {
  if (option.require) {
    for (const [depAxis, allowedValues] of Object.entries(option.require)) {
      const current = chosen[depAxis];
      if (current && !allowedValues.includes(current)) return true;
    }
  }
  if (option.exclude) {
    for (const [depAxis, blockedValues] of Object.entries(option.exclude)) {
      const current = chosen[depAxis];
      if (current && blockedValues.includes(current)) return true;
    }
  }
  if (mode === 'realistic' && option.realistic_exclude) {
    for (const [depAxis, blockedValues] of Object.entries(option.realistic_exclude)) {
      const current = chosen[depAxis];
      if (current && blockedValues.includes(current)) return true;
    }
  }
  if (option.exclude_all) {
    for (const clause of option.exclude_all) {
      const entries = Object.entries(clause);
      if (entries.length > 0 && entries.every(([depAxis, blockedValues]) => {
        const current = chosen[depAxis];
        return current && blockedValues.includes(current);
      })) {
        return true;
      }
    }
  }
  return false;
}

function computeWeight(option, chosen, mode) {
  let weight = mode === 'diverse' ? 1 : (option.weight ?? 10);
  if (mode === 'realistic' && option.boost) {
    for (const [depAxis, map] of Object.entries(option.boost)) {
      const current = chosen[depAxis];
      if (current && Object.hasOwn(map, current)) {
        weight *= map[current];
      }
    }
  }
  return weight > 0 ? weight : 0;
}

function pickWeighted(options, weights, rand) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return options[Math.floor(rand() * options.length)];
  let r = rand() * total;
  for (let i = 0; i < options.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return options[i];
  }
  return options[options.length - 1];
}

function resolveOption(axis, rawValue) {
  const needle = String(rawValue).trim();
  const lower = needle.toLowerCase();
  const exact = axis.options.find(
    (opt) => opt.id.toLowerCase() === lower || opt.ko === needle || opt.ko.toLowerCase() === lower,
  );
  if (exact) return exact;
  const partial = axis.options.find((opt) => opt.ko.includes(needle));
  if (partial) return partial;
  throw new Error(`unknown option "${rawValue}" for axis "${axis.id}" (valid: ${axis.options.map((o) => o.id).join(', ')})`);
}

function resolveLockOptions(axis, rawValue) {
  const parts = Array.isArray(rawValue)
    ? rawValue.map((v) => String(v).trim()).filter(Boolean)
    : String(rawValue).split('|').map((v) => v.trim()).filter(Boolean);
  if (!parts.length) throw new Error(`empty lock value for axis "${axis.id}"`);
  const seen = new Set();
  const resolved = [];
  for (const part of parts) {
    const opt = resolveOption(axis, part);
    if (!seen.has(opt.id)) {
      seen.add(opt.id);
      resolved.push(opt);
    }
  }
  return resolved;
}

function buildTraitRecord(axis, picked, isLocked) {
  return {
    id: picked.id,
    ko: picked.ko,
    en: picked.en,
    group: axis.group,
    axis_ko: axis.ko,
    is_default: Boolean(picked.is_default),
    salient_pool: Boolean(axis.salient_pool),
    ...(picked.mix ? { mix: picked.mix } : {}),
    ...(picked.multi_ethnic ? { multi_ethnic: true } : {}),
    ...(axis.id === 'hair_style_bust' || picked.covers_forehead !== undefined
      ? { covers_forehead: Boolean(picked.covers_forehead) }
      : {}),
    ...(picked.expr_ko ? { expr_ko: picked.expr_ko } : {}),
    ...(picked.expr_head ? { expr_head: picked.expr_head } : {}),
    locked: isLocked,
  };
}

function isConsistentWithDownstream(catalog, axisIdx, candidateId, chosenIds, lockedKeys, mode) {
  const probe = { ...chosenIds, [catalog.axes[axisIdx].id]: candidateId };
  for (let i = axisIdx + 1; i < catalog.axes.length; i += 1) {
    const downstreamAxis = catalog.axes[i];
    if (lockedKeys.has(downstreamAxis.id)) continue;
    const chosenOpt = downstreamAxis.options.find((o) => o.id === probe[downstreamAxis.id]);
    if (chosenOpt && isExcluded(chosenOpt, probe, mode)) return false;
  }
  return true;
}

function applySalienceBudget(catalog, chosenIds, traits, lockedKeys, mode, salienceTarget, rand) {
  const salientPoolIndices = [];
  for (let i = 0; i < catalog.axes.length; i += 1) {
    if (catalog.axes[i].salient_pool) salientPoolIndices.push(i);
  }
  const currentSalient = () => salientPoolIndices.filter((idx) => !traits[catalog.axes[idx].id].is_default);

  while (currentSalient().length < salienceTarget) {
    const candidates = [];
    for (const idx of salientPoolIndices) {
      const axis = catalog.axes[idx];
      if (lockedKeys.has(axis.id)) continue;
      if (!traits[axis.id].is_default) continue;
      const validNonDefaults = axis.options.filter(
        (opt) => !opt.is_default
          && !isExcluded(opt, chosenIds, mode)
          && isConsistentWithDownstream(catalog, idx, opt.id, chosenIds, lockedKeys, mode),
      );
      if (validNonDefaults.length > 0) {
        candidates.push({ axis, validNonDefaults });
      }
    }
    if (!candidates.length) break;
    const chosenCandidate = candidates[Math.floor(rand() * candidates.length)];
    const weights = chosenCandidate.validNonDefaults.map((opt) => computeWeight(opt, chosenIds, mode));
    const upgraded = pickWeighted(chosenCandidate.validNonDefaults, weights, rand);
    chosenIds[chosenCandidate.axis.id] = upgraded.id;
    traits[chosenCandidate.axis.id] = buildTraitRecord(chosenCandidate.axis, upgraded, false);
  }

  return salientPoolIndices
    .map((idx) => catalog.axes[idx].id)
    .filter((id) => !traits[id].is_default);
}

function drawSingle(catalog, {
  seed,
  lock = {},
  mode = 'realistic',
  avoid = {},
  salience = DEFAULT_SALIENCE,
  allowMood = false,
  preferred = {},
  preferUnused = {},
}) {
  const rand = createPrng(seed);
  const axisMap = new Map(catalog.axes.map((a) => [a.id, a]));
  for (const key of Object.keys(lock)) {
    if (!axisMap.has(key)) throw new Error(`unknown axis "${key}"`);
  }

  const chosenIds = {};
  const traits = {};
  const lockedKeys = new Set(Object.keys(lock));

  // Reverse lock propagation: if nationality is locked without locking ethnicity,
  // restrict ethnicity to the union of required ethnicities for the locked nationality option(s).
  let implicitEthnicityAllow = null;
  if (lockedKeys.has('nationality') && !lockedKeys.has('ethnicity') && axisMap.has('nationality')) {
    const lockedNats = resolveLockOptions(axisMap.get('nationality'), lock.nationality);
    const allowedEth = new Set();
    for (const nat of lockedNats) {
      for (const eth of nat.require?.ethnicity || []) allowedEth.add(eth);
    }
    if (allowedEth.size > 0) implicitEthnicityAllow = allowedEth;
  }

  for (const axis of catalog.axes) {
    let picked;
    if (lockedKeys.has(axis.id)) {
      const allowedOpts = resolveLockOptions(axis, lock[axis.id]);
      if (allowedOpts.length === 1) {
        picked = allowedOpts[0];
      } else {
        let eligible = allowedOpts.filter((opt) => !isExcluded(opt, chosenIds, mode));
        if (!eligible.length) eligible = allowedOpts;
        const prefId = preferred[axis.id];
        const prefOpt = prefId ? eligible.find((opt) => opt.id === prefId) : null;
        if (prefOpt) {
          picked = prefOpt;
        } else {
          const weights = eligible.map((opt) => computeWeight(opt, chosenIds, mode));
          picked = pickWeighted(eligible, weights, rand);
        }
      }
    } else if (axis.id === 'gaze_micro_mood' && !allowMood) {
      picked = axis.options.find((opt) => opt.id === 'steady_calm') || axis.options.find((opt) => opt.is_default) || axis.options[0];
    } else {
      let eligible = axis.options.filter((opt) => !isExcluded(opt, chosenIds, mode));
      if (axis.id === 'ethnicity' && implicitEthnicityAllow) {
        const narrowed = eligible.filter((opt) => implicitEthnicityAllow.has(opt.id));
        if (narrowed.length) eligible = narrowed;
      }
      if (!eligible.length) {
        throw new Error(`no eligible options for axis "${axis.id}" under current constraints`);
      }
      const prefId = preferred[axis.id];
      const prefOpt = prefId ? eligible.find((opt) => opt.id === prefId) : null;
      if (prefOpt) {
        picked = prefOpt;
      } else {
        if (avoid[axis.id] && eligible.length > 1) {
          const filtered = eligible.filter((opt) => opt.id !== avoid[axis.id]);
          if (filtered.length) eligible = filtered;
        }
        const usedSet = preferUnused[axis.id];
        if (usedSet && usedSet.size > 0) {
          const unused = eligible.filter((opt) => !usedSet.has(opt.id));
          if (unused.length) eligible = unused;
        }
        const weights = eligible.map((opt) => computeWeight(opt, chosenIds, mode));
        picked = pickWeighted(eligible, weights, rand);
      }
    }
    chosenIds[axis.id] = picked.id;
    traits[axis.id] = buildTraitRecord(axis, picked, lockedKeys.has(axis.id));
  }

  const salientAxes = applySalienceBudget(catalog, chosenIds, traits, lockedKeys, mode, salience, rand);

  return {
    version: catalog.version,
    seed: String(seed),
    mode,
    allow_mood: Boolean(allowMood),
    axis_count: catalog.axes.length,
    salience_target: salience,
    salient_count: salientAxes.length,
    salient_axes: salientAxes,
    locked: [...lockedKeys],
    traits,
  };
}

export function drawFaceSpec({
  count = 1,
  seed,
  lock = {},
  mode = 'realistic',
  salience = DEFAULT_SALIENCE,
  allowMood = false,
  catalog = loadFaceTraits(),
} = {}) {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('count must be a positive integer');
  if (!Number.isSafeInteger(salience) || salience < 0) throw new RangeError('salience must be a non-negative integer');
  if (mode !== 'realistic' && mode !== 'diverse') throw new Error(`unknown mode "${mode}" (use realistic or diverse)`);
  const baseSeed = seed !== undefined && seed !== null && String(seed).trim() !== ''
    ? String(seed)
    : randomBytes(4).toString('hex');

  const axisMap = new Map(catalog.axes.map((a) => [a.id, a]));
  for (const key of Object.keys(lock)) {
    if (!axisMap.has(key)) throw new Error(`unknown axis "${key}"`);
  }

  // Stratified (Latin Hypercube-style) batch schedules across unlocked parent axes
  // and multi-value allowlist locks (e.g. age_band=early_20s|late_20s).
  const schedules = {};
  if (count > 1) {
    const batchRand = createPrng(`${baseSeed}::stratify`);
    for (const axisId of STRATIFY_AXES) {
      const axis = axisMap.get(axisId);
      if (!axis) continue;
      if (Object.hasOwn(lock, axisId)) {
        const allowed = resolveLockOptions(axis, lock[axisId]);
        if (allowed.length > 1) {
          schedules[axisId] = buildStratifiedSchedule(allowed, count, batchRand);
        }
        continue;
      }
      schedules[axisId] = buildStratifiedSchedule(axis.options, count, batchRand);
    }
  }

  const specs = [];
  const seen = new Set();
  const usedHair = new Set();
  const usedNationality = new Set();

  for (let i = 0; i < count; i += 1) {
    const preferred = {};
    for (const [axisId, sched] of Object.entries(schedules)) {
      preferred[axisId] = sched[i];
    }
    const preferUnused = count > 1 ? { hair_style_bust: usedHair, nationality: usedNationality } : {};

    let attempt = 0;
    let spec;
    while (attempt < 50) {
      const derivedSeed = i === 0 && attempt === 0 ? baseSeed : `${baseSeed}#${i + 1}${attempt ? `:${attempt}` : ''}`;
      spec = drawSingle(catalog, {
        seed: derivedSeed,
        lock,
        mode,
        salience,
        allowMood,
        preferred,
        preferUnused,
      });
      const sig = JSON.stringify(Object.fromEntries(Object.entries(spec.traits).map(([k, v]) => [k, v.id])));
      if (!seen.has(sig)) {
        seen.add(sig);
        break;
      }
      attempt += 1;
    }
    if (spec?.traits?.hair_style_bust?.id) {
      usedHair.add(spec.traits.hair_style_bust.id);
    }
    if (spec?.traits?.nationality?.id) {
      usedNationality.add(spec.traits.nationality.id);
    }
    specs.push(spec);
  }
  return count === 1 ? specs[0] : specs;
}

export function rerollFaceSpec(priorSpec, rerollTargets, {
  seed,
  mode,
  salience,
  allowMood,
  catalog = loadFaceTraits(),
} = {}) {
  if (!priorSpec || !priorSpec.traits) throw new TypeError('priorSpec must contain traits');
  const groupIds = new Set(catalog.groups.map((g) => g.id));
  const axisIds = new Set(catalog.axes.map((a) => a.id));
  const toReroll = new Set();

  for (const raw of rerollTargets) {
    const target = String(raw).trim();
    if (!target) continue;
    if (groupIds.has(target)) {
      for (const axis of catalog.axes) if (axis.group === target) toReroll.add(axis.id);
    } else if (axisIds.has(target)) {
      toReroll.add(target);
    } else {
      throw new Error(`unknown reroll target "${target}"`);
    }
  }
  if (!toReroll.size) throw new Error('reroll requires at least one axis or group id');

  const lock = {};
  const avoid = {};
  for (const axis of catalog.axes) {
    const prev = priorSpec.traits[axis.id]?.id;
    if (toReroll.has(axis.id)) {
      if (prev) avoid[axis.id] = prev;
    } else if (prev) {
      lock[axis.id] = prev;
    }
  }

  const nextSeed = seed !== undefined && seed !== null && String(seed).trim() !== ''
    ? String(seed)
    : `${priorSpec.seed || 'reroll'}~${randomBytes(3).toString('hex')}`;
  const resolvedMode = mode || priorSpec.mode || 'realistic';
  const resolvedSalience = salience !== undefined ? salience : (priorSpec.salience_target ?? DEFAULT_SALIENCE);
  const resolvedAllowMood = allowMood !== undefined
    ? Boolean(allowMood)
    : (toReroll.has('gaze_micro_mood') ? true : Boolean(priorSpec.allow_mood));
  const next = drawSingle(catalog, {
    seed: nextSeed,
    lock,
    mode: resolvedMode,
    avoid,
    salience: resolvedSalience,
    allowMood: resolvedAllowMood,
  });
  next.rerolled = [...toReroll];
  next.locked = priorSpec.locked ? priorSpec.locked.filter((k) => !toReroll.has(k)) : [];
  for (const axis of catalog.axes) {
    next.traits[axis.id].locked = next.locked.includes(axis.id);
  }
  return next;
}

function pronounsFor(genderId) {
  if (genderId === 'female' || genderId === 'trans_woman') return { subj: 'she', Subj: 'She', poss: 'her', Poss: 'Her', has: 'has', isAre: 'is', meets: 'meets', holds: 'holds' };
  if (genderId === 'male' || genderId === 'trans_man') return { subj: 'he', Subj: 'He', poss: 'his', Poss: 'His', has: 'has', isAre: 'is', meets: 'meets', holds: 'holds' };
  return { subj: 'they', Subj: 'They', poss: 'their', Poss: 'Their', has: 'have', isAre: 'are', meets: 'meet', holds: 'hold' };
}

function articleFor(phrase) {
  const s = phrase.trim();
  if (/^(?:eu|ukrain|uni(?:[a-z])|use|one\b|once\b|u[bcdfghjklmpqrstvwxyz][aeiou])/i.test(s)) return 'a';
  if (/^(?:honest|hour|heir|honor)/i.test(s)) return 'an';
  return /^[aeiou]/i.test(s) ? 'an' : 'a';
}

function joinList(items) {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export function formatSummary(spec, catalog = loadFaceTraits()) {
  const salientInfo = spec.salient_count !== undefined
    ? ` · salient: ${spec.salient_count}/${spec.salience_target ?? DEFAULT_SALIENCE}`
    : '';
  const exprMode = (!spec.allow_mood && !spec.locked?.includes('gaze_micro_mood'))
    ? ' · expr: 무표정 고정'
    : ' · expr: 표정 기색 허용';
  const lines = [
    `### 얼굴 스펙 요약 (${spec.axis_count}개 요소 · seed: \`${spec.seed}\` · mode: \`${spec.mode}\`${salientInfo}${exprMode})`,
  ];
  if (spec.locked?.length) lines.push(`- 고정 축: \`${spec.locked.join(', ')}\``);
  if (spec.rerolled?.length) lines.push(`- 재추첨 축: \`${spec.rerolled.join(', ')}\``);
  for (const group of catalog.groups) {
    const items = catalog.axes
      .filter((a) => a.group === group.id)
      .filter((a) => !(a.id === 'facial_hair' && spec.traits[a.id]?.id === 'none'))
      .map((a) => {
        const picked = spec.traits[a.id];
        return `${a.ko} \`${a.id}=${picked.id}\`(${picked.ko})`;
      });
    const groupLabel = (group.id === 'hair_ears' && spec.traits.facial_hair?.id === 'none')
      ? '모발·귀'
      : group.ko;
    lines.push(`- **${groupLabel}**: ${items.join(' · ')}`);
  }
  return lines.join('\n');
}

export function formatPrompt(spec, { fullTraits = false, mix = true, engine = 'seedream' } = {}) {
  if (engine !== 'seedream' && engine !== 'gpt-image') {
    throw new Error(`unknown --engine "${engine}" (use seedream or gpt-image)`);
  }
  const t = spec.traits;
  const p = pronounsFor(t.gender.id);
  const usedMix = new Set();
  const isMale = t.gender.id === 'male' || t.gender.id === 'trans_man';
  const isAndrogynous = t.gender.id === 'androgynous';
  const FEMALE_ONLY_MIX = new Set(['直角肩', '天鹅颈', '풍성한 여신 웨이브', '樱桃小口', '花瓣唇', '艶髪ロング']);
  const MALE_ONLY_MIX = new Set([
    '조각미남', '냉미남', '온미남', '청량미남',
    '소년미', '귀공자상', '남자 웻 가르마', '남자 장발 하프업',
  ]);
  const MALE_MIX_REMAP = new Map([
    ['냉미녀', '냉미남'],
    ['온미녀', '온미남'],
    ['청순 무쌍 눈매', '무쌍 눈매'],
    ['과즙상', '청량미남'],
    ['初恋脸', '소년미'],
    ['단아한 고전미', '귀공자상'],
    ['明艳挂', '조각미남'],
  ]);
  const resolveMixToken = (trait) => {
    if (!mix || !trait?.mix) return null;
    const tok = trait.mix;
    if (isMale) {
      if (FEMALE_ONLY_MIX.has(tok)) return null;
      return MALE_MIX_REMAP.get(tok) ?? tok;
    }
    if (isAndrogynous) {
      if (tok === '청순 무쌍 눈매') return '무쌍 눈매';
      if (FEMALE_ONLY_MIX.has(tok) || MALE_MIX_REMAP.has(tok) || MALE_ONLY_MIX.has(tok)) return null;
      return tok;
    }
    if (MALE_ONLY_MIX.has(tok)) return null;
    return tok;
  };
  const withMix = (trait, text) => {
    const tok = resolveMixToken(trait);
    if (!tok || usedMix.has(tok)) return text;
    usedMix.add(tok);
    if (/^(a|an)\s+/i.test(text)) {
      const rest = text.replace(/^(a|an)\s+/i, '');
      const phrase = `${tok} ${rest}`;
      return `${articleFor(phrase)} ${phrase}`;
    }
    return `${tok} ${text}`;
  };
  const subjectNoun = t.gender.en;
  const openerNoun = `${articleFor(subjectNoun)} ${subjectNoun}`;
  let ethSubject;
  if (t.nationality?.multi_ethnic) {
    ethSubject = `${articleFor(t.ethnicity.en)} ${t.ethnicity.en} ${t.nationality.en} ${subjectNoun}`;
  } else if (t.nationality) {
    ethSubject = `${articleFor(t.nationality.en)} ${t.nationality.en} ${subjectNoun}`;
  } else {
    ethSubject = `${articleFor(t.ethnicity.en)} ${t.ethnicity.en} ${subjectNoun}`;
  }
  const agePhrase = t.age_band.en.replace(/\btheir\b/g, p.poss);

  const include = (axisId) => {
    const trait = t[axisId];
    if (!trait) return false;
    return fullTraits || Boolean(trait.locked) || !trait.is_default;
  };

  const identityLines = [];

  // 1. Subject + bone structure (single "jawline" head noun)
  const opener = include('neck_shoulder')
    ? `The subject is ${ethSubject} ${agePhrase}, with ${withMix(t.neck_shoulder, `${articleFor(t.neck_shoulder.en)} ${t.neck_shoulder.en}`)}.`
    : `The subject is ${ethSubject} ${agePhrase}.`;
  identityLines.push(opener);

  const boneParts = [];
  if (include('face_shape')) boneParts.push(withMix(t.face_shape, `${articleFor(t.face_shape.en)} ${t.face_shape.en}`));
  if (include('forehead_shape')) boneParts.push(withMix(t.forehead_shape, `${articleFor(t.forehead_shape.en)} ${t.forehead_shape.en}`));
  if (include('hairline_shape')) boneParts.push(withMix(t.hairline_shape, t.hairline_shape.en));
  if (include('cheekbone')) boneParts.push(withMix(t.cheekbone, t.cheekbone.en));
  if (include('cheek_volume')) boneParts.push(withMix(t.cheek_volume, t.cheek_volume.en));
  // Always anchor midface length in Identity Reference for character-sheet proportion stability.
  if (t.midface_ratio) boneParts.push(withMix(t.midface_ratio, t.midface_ratio.en));
  if (include('lower_face_length')) boneParts.push(withMix(t.lower_face_length, t.lower_face_length.en));
  if (include('jawline')) boneParts.push(withMix(t.jawline, `${articleFor(t.jawline.en)} ${t.jawline.en} jawline`));
  if (include('chin_shape')) boneParts.push(t.chin_shape.en);
  if (boneParts.length) {
    identityLines.push(`${p.Subj} ${p.has} ${joinList(boneParts)}.`);
  }

  // 2. Skin & complexion (single "complexion" head noun)
  const skinDetails = [];
  if (include('skin_undertone')) skinDetails.push(t.skin_undertone.en);
  if (include('skin_texture')) skinDetails.push(withMix(t.skin_texture, t.skin_texture.en));
  if (include('skin_aging')) skinDetails.push(t.skin_aging.en);
  if (include('freckles_moles')) skinDetails.push(t.freckles_moles.en);
  if (include('skin_character')) skinDetails.push(withMix(t.skin_character, t.skin_character.en));
  const skinTonePhrase = withMix(t.skin_tone, t.skin_tone.en);
  const skinSentence = skinDetails.length
    ? `${p.Poss} complexion is ${skinTonePhrase}, showing ${joinList(skinDetails)}.`
    : `${p.Poss} complexion is ${skinTonePhrase}.`;
  identityLines.push(skinSentence);

  // 3. Eyes (single "eyes" head noun)
  const eyeAdj = [];
  if (include('eye_size')) eyeAdj.push(t.eye_size.en);
  if (include('eye_shape')) eyeAdj.push(withMix(t.eye_shape, t.eye_shape.en));
  if (include('eye_tilt')) eyeAdj.push(withMix(t.eye_tilt, t.eye_tilt.en));
  const eyeNounPhrase = eyeAdj.length ? `${eyeAdj.join(', ')} eyes` : 'eyes';
  const eyePost = [`${t.iris_color.en} irises`];
  if (include('eye_spacing')) eyePost.push(withMix(t.eye_spacing, t.eye_spacing.en));
  if (include('eyelid_type')) eyePost.push(withMix(t.eyelid_type, t.eyelid_type.en));
  if (include('under_eye')) eyePost.push(withMix(t.under_eye, t.under_eye.en));
  if (include('natural_lashes')) eyePost.push(t.natural_lashes.en);
  identityLines.push(`${p.Subj} ${p.has} ${eyeNounPhrase} with ${joinList(eyePost)}.`);

  // 4. Eyebrows (single "eyebrows" head noun)
  const browAdj = [];
  if (include('brow_thickness')) browAdj.push(t.brow_thickness.en);
  if (include('brow_arch')) browAdj.push(withMix(t.brow_arch, t.brow_arch.en));
  const browPost = [];
  if (include('brow_texture')) browPost.push(withMix(t.brow_texture, t.brow_texture.en));
  if (include('brow_eye_gap')) browPost.push(t.brow_eye_gap.en);
  if (browAdj.length || browPost.length) {
    const head = browAdj.length ? `${p.Poss} eyebrows are ${joinList(browAdj)}` : `${p.Poss} eyebrows have`;
    const tail = browPost.length
      ? (browAdj.length ? `, with ${joinList(browPost)}` : ` ${joinList(browPost)}`)
      : '';
    identityLines.push(`${head}${tail}.`);
  }

  // 5. Nose & philtrum (single "nose" head noun)
  const noseParts = [];
  if (include('nose_bridge_height')) noseParts.push(withMix(t.nose_bridge_height, t.nose_bridge_height.en));
  if (include('nose_bridge_profile')) noseParts.push(withMix(t.nose_bridge_profile, t.nose_bridge_profile.en));
  if (include('nose_tip')) noseParts.push(withMix(t.nose_tip, t.nose_tip.en));
  if (include('nostril_width')) noseParts.push(t.nostril_width.en);
  if (include('philtrum')) noseParts.push(t.philtrum.en);
  if (noseParts.length) {
    identityLines.push(`${p.Poss} nose features ${joinList(noseParts)}.`);
  }

  // 6. Lips (single "lips" head noun)
  const lipPre = include('lip_fullness') ? `${withMix(t.lip_fullness, t.lip_fullness.en)} ` : '';
  const lipPost = [];
  if (include('lip_width')) lipPost.push(withMix(t.lip_width, t.lip_width.en));
  if (include('cupids_bow')) lipPost.push(withMix(t.cupids_bow, t.cupids_bow.en));
  if (include('mouth_rest')) lipPost.push(withMix(t.mouth_rest, t.mouth_rest.en));
  if (include('lip_natural_tone')) lipPost.push(t.lip_natural_tone.en);
  if (lipPre || lipPost.length) {
    const lipSentence = lipPost.length
      ? `${p.Subj} ${p.has} ${lipPre}lips with ${joinList(lipPost)}.`
      : `${p.Subj} ${p.has} ${lipPre}lips.`;
    identityLines.push(lipSentence);
  }

  // 7. Hair, facial hair, ears & overall facial vibe (single "hair" head noun)
  const hairClauses = [`${p.Poss} natural hair is ${withMix(t.hair_color_texture, t.hair_color_texture.en)}`];
  if (include('facial_hair') && t.facial_hair.id !== 'none' && t.facial_hair.en) {
    let fhDesc;
    const fhTok = resolveMixToken(t.facial_hair);
    if (fhTok && !usedMix.has(fhTok)) {
      usedMix.add(fhTok);
      if (t.facial_hair.id === 'three_day_stubble') {
        fhDesc = `sporting a ${fhTok} dark stubble shadow along the upper lip, chin, and jaw`;
      } else if (t.facial_hair.id === 'chevron_mustache') {
        fhDesc = 'sporting a thick, straight-edged chevron mustache spanning the upper lip over a clean-shaven chin';
      } else {
        const fhMatch = /^(wearing|sporting)\s+(.+)$/i.exec(t.facial_hair.en);
        if (fhMatch) {
          const rest = fhMatch[2].replace(/^(a|an)\s+/i, '');
          const phrase = `${fhTok} ${rest}`;
          fhDesc = /^(a|an)\s+/i.test(fhMatch[2])
            ? `${fhMatch[1]} ${articleFor(phrase)} ${phrase}`
            : `${fhMatch[1]} ${phrase}`;
        } else {
          fhDesc = `${fhTok} ${t.facial_hair.en}`;
        }
      }
    } else {
      fhDesc = t.facial_hair.en;
    }
    hairClauses.push(`${p.subj} ${p.isAre} ${fhDesc}`);
  }
  if (include('ear_shape')) hairClauses.push(`${p.subj} ${p.has} ${withMix(t.ear_shape, t.ear_shape.en)}`);
  identityLines.push(`${hairClauses.join('; ')}, carrying ${withMix(t.facial_vibe, t.facial_vibe.en)}.`);

  const rawExprHead = t.gaze_micro_mood.expr_head === '완전 무표정'
    ? '무표정'
    : t.gaze_micro_mood.expr_head === '차분한 냉기'
      ? '차분한 시선'
      : (t.gaze_micro_mood.expr_head || '담담한 표정');
  const exprHead = mix ? rawExprHead : 'neutral gaze';
  const exprKo = mix ? (t.gaze_micro_mood.expr_ko || '표정이 담담하다') : null;
  const openerLine = `A bright, softly lit studio casting bust-shot photograph of ${openerNoun}, framed from the chest up against a clean pale warm-white seamless studio paper backdrop.`;

  const formatHairDesc = (trait, tok) => {
    if (!tok || usedMix.has(tok)) return trait.en;
    usedMix.add(tok);
    const en = trait.en;
    if (trait.id === 'classic_pompadour_quiff') {
      return en.replace(/^styled with\b/i, `styled in a ${tok} with`);
    }
    if (trait.id === 'waves_360_taper') {
      return en.replace(/^clipped short and brushed flat into\b/i, `clipped short in ${tok}, brushed flat into`);
    }
    if (trait.id === 'mens_half_up_long') {
      return en.replace(/^worn shoulder-length with\b/i, `worn in a ${tok} shoulder-length style with`);
    }
    const artMatch = /^((?:styled|cut|permed|clipped|worn)\s+in)\s+(an?)\s+(.+)$/i.exec(en);
    if (artMatch) {
      if (tok === 'French Crop' || tok === 'High Skin Fade') {
        return `${artMatch[1]} ${articleFor(tok)} ${tok}, ${artMatch[2]} ${artMatch[3]}`;
      }
      const phrase = `${tok} ${artMatch[3]}`;
      return `${artMatch[1]} ${articleFor(phrase)} ${phrase}`;
    }
    const bareMatch = /^((?:styled|cut|permed|clipped|worn)\s+in)\s+(.+)$/i.exec(en);
    if (bareMatch) {
      return `${bareMatch[1]} ${tok} ${bareMatch[2]}`;
    }
    return `${tok} ${en}`;
  };

  const resolvedHairMix = resolveMixToken(t.hair_style_bust);
  const hairSheen = mix ? 'with clean 윤기.' : 'with a clean natural sheen.';
  const foreheadClause = t.hair_style_bust.covers_forehead
    ? `keeping the eyes and jawline clearly visible ${hairSheen}`
    : `keeping the brows, eyes and jawline fully clear ${hairSheen}`;
  const hairSentence = engine === 'seedream'
    ? `The hair is ${formatHairDesc(t.hair_style_bust, resolvedHairMix)}, ${foreheadClause}`
    : null;
  const hairHead = resolvedHairMix ?? 'face clear';
  const gptHairLine = `${hairHead} — The hair is ${t.hair_style_bust.en}, ${foreheadClause}`;

  const BUST_ANGLES = [
    {
      id: 'front',
      gptHead: 'Standing Still',
      seedreamPhrase: mix
        ? '정면 응시 front-facing bust posture facing straight toward the camera'
        : 'front-facing bust posture facing straight toward the camera',
      gptDesc: 'upright, relaxed front-facing bust posture facing straight toward the camera with both shoulders level',
    },
    {
      id: 'three_quarter_left',
      gptHead: mix ? '3/4侧颜' : 'Standing Still',
      seedreamPhrase: mix
        ? '3/4侧颜 bust posture turned only slightly toward the camera'
        : 'three-quarter bust posture turned only slightly toward the camera',
      gptDesc: 'upright, relaxed bust posture turned only slightly toward the camera with both shoulders level',
    },
    {
      id: 'three_quarter_right',
      gptHead: mix ? '3/4侧颜' : 'Standing Still',
      seedreamPhrase: mix
        ? '3/4侧颜 bust posture turned slightly toward the opposite side'
        : 'three-quarter bust posture turned slightly toward the opposite side',
      gptDesc: 'upright, relaxed bust posture turned slightly toward the opposite side with both shoulders level',
    },
  ];
  const bustAngle = BUST_ANGLES[hashToUint32(`${spec.seed || 'default'}::bust-angle`) % BUST_ANGLES.length];

  if (engine === 'seedream') {
    if (!mix) {
      return [
        openerLine,
        identityLines.join(' '),
        hairSentence,
        'No foundation, blush, or lip color is worn, leaving the bare face and natural lip color unmasked.',
        `${p.Subj} ${p.meets} the lens with ${t.gaze_micro_mood.en}.`,
        `A plain muted heather-gray matte cotton crew-neck tee sits flat against the collarbones with no print, while ${p.subj} ${p.holds} an upright, relaxed ${bustAngle.seedreamPhrase} with both shoulders level.`,
        'A bright, airy casting lookbook portrait look in low-saturation neutral tones with natural airiness against a clean seamless studio paper backdrop with no props.',
        'Broad, gentle indoor studio diffused light from wide overhead diffusion panels and soft white wall bounce wraps evenly around the whole face, keeping both cheeks evenly lit, only faint soft shadows beneath the chin, and a soft catchlight in the upper part of each iris.',
        'Clean neutral white balance and gentle low-contrast indoor studio rendering with softly lifted shadows and no specular glare on the forehead or nose bridge.',
        'A vertical 3:4 bust-up frame from the top of the head to mid-chest, shot at eye level with a standard-to-short-telephoto portrait lens keeping natural facial proportions undistorted with crisp sharpness across the entire face.',
        'Ultra-realistic photographic detail with real skin pores, natural skin texture, real hair strands and real cotton weave.',
        'This is a real person in a realistic neutral casting bust-shot photograph, not an illustration, anime, 3D render or plastic CGI, with no on-screen text, watermark, collage border or extra fingers.',
      ].join(' ');
    }
    return [
      openerLine,
      identityLines.join(' '),
      hairSentence,
      'No foundation, blush, or lip color is worn, leaving the bare 쌩얼 face and natural lip color unmasked.',
      `${p.Subj} ${p.meets} the lens with ${exprHead}, ${t.gaze_micro_mood.en}; ${exprKo}.`,
      `A plain muted heather-gray 哑光 cotton crew-neck 무지 티셔츠 sits flat against the collarbones with no print, while ${p.subj} ${p.holds} an upright, relaxed ${bustAngle.seedreamPhrase} with both shoulders level.`,
      'A bright, airy casting 룩북 portrait look in 低饱和 neutral tones with natural 空気感 against a clean 无缝背景纸 backdrop with no props.',
      'Broad, gentle indoor studio 柔和漫射光 from wide overhead diffusion panels and soft white wall 간접광 bounce wraps evenly around the whole face, keeping both cheeks evenly lit, only faint やわらかい影 beneath the chin, and a soft 캐치라이트 in the upper part of each iris.',
      'Clean neutral 白平衡 and gentle 低对比度 indoor studio rendering with softly lifted 暗部 and no 过曝 glare on the forehead or nose bridge.',
      'A vertical 3:4 バストアップ bust frame from the top of the head to mid-chest, shot at 눈높이 촬영 eye level with a 标准至中长焦 portrait lens keeping 自然透视 facial proportions undistorted with crisp 선예도 across the entire face.',
      '극사실 ultra-realistic photographic detail with real skin pores, natural 피부결, real hair strands and real cotton weave.',
      'This is a real person in a 실사 neutral casting bust-shot photograph, not an illustration, anime, 3D render or plastic CGI, with no on-screen text, watermark, collage border or extra fingers.',
    ].join(' ');
  }

  if (!mix) {
    return [
      openerLine,
      '',
      '## Identity Reference',
      identityLines.join(' '),
      '',
      '## Hair and makeup',
      gptHairLine,
      'bare face — No foundation, blush, or lip color is worn, leaving the bare face and natural lip color unmasked.',
      '',
      '## Expression',
      `${exprHead} — ${p.Subj} ${p.meets} the lens with ${t.gaze_micro_mood.en}.`,
      '',
      '## Outfit',
      'plain tee — A plain muted heather-gray matte cotton crew-neck tee sits flat against the collarbones with no print or visual distraction.',
      '',
      '## Pose',
      `${bustAngle.gptHead} — ${p.Subj} ${p.holds} an ${bustAngle.gptDesc}.`,
      '',
      '## Style',
      'lookbook — A bright, airy casting portrait look in low-saturation neutral tones with natural airiness.',
      '',
      '## Scene',
      'seamless paper — An evenly lit, clean pale warm-white matte seamless studio paper backdrop fills the frame brightly behind the shoulders with no props.',
      '',
      '## Light',
      'diffused light — Broad, gentle indoor studio diffused light from wide overhead panels and soft white wall bounce wraps evenly around the whole face, keeping both cheeks equally and calmly lit with only faint soft shadows beneath the chin.',
      'catchlight — A soft, understated diffused reflection sits gently in the upper part of each iris in calm studio air.',
      '',
      '## Optics',
      'low contrast — Clean neutral white balance and gentle low-contrast indoor studio rendering with softly lifted shadows and smooth, unclipped roll-off across the forehead and nose bridge instead of specular glare.',
      '',
      '## Camera',
      'bust-up — A vertical 3:4 bust frame from the top of the head to mid-chest, shot at eye level.',
      'portrait lens — Shot with a standard-to-short-telephoto portrait lens so facial proportions stay undistorted and sharp across the entire face.',
      '',
      '## Finish',
      'photograph — The whole frame reads as a real studio casting bust-shot photograph.',
      'photorealistic — Ultra-realistic 8K photographic detail: real skin pores, real hair strands, real cotton weave.',
      'real photograph — A real person photographed in a studio, never an illustration, anime frame, 3D render or plastic-skinned CGI.',
    ].join('\n');
  }

  return [
    openerLine,
    '',
    '## Identity Reference',
    identityLines.join(' '),
    '',
    '## Hair and makeup',
    gptHairLine,
    '쌩얼 — No foundation, blush, or lip color is worn, leaving the bare face and natural lip color unmasked.',
    '',
    '## Expression',
    `${exprHead} — ${p.Subj} ${p.meets} the lens with ${t.gaze_micro_mood.en}; ${exprKo}.`,
    '',
    '## Outfit',
    '무지 티셔츠 — A plain muted heather-gray 哑光 cotton crew-neck tee sits flat against the collarbones with no print or visual distraction.',
    '',
    '## Pose',
    `${bustAngle.gptHead} — ${p.Subj} ${p.holds} an ${bustAngle.gptDesc}.`,
    '',
    '## Style',
    '룩북 — A bright, airy casting portrait look in 低饱和 neutral tones with natural 空気感.',
    '',
    '## Scene',
    '无缝背景纸 — An evenly lit, clean pale warm-white 哑光 seamless studio paper backdrop fills the frame brightly behind the shoulders with no props.',
    '',
    '## Light',
    '柔和漫射光 — Broad, gentle indoor studio diffused light from wide overhead panels and soft white wall 간접광 bounce wraps evenly around the whole face, keeping both cheeks equally and calmly lit with only faint やわらかい影 beneath the chin.',
    '캐치라이트 — A soft, understated diffused reflection sits gently in the upper part of each iris in calm 空気感.',
    '',
    '## Optics',
    '低对比度 — Clean neutral 白平衡 and gentle low-contrast indoor studio rendering with softly lifted 暗部 and smooth, unclipped roll-off across the forehead and nose bridge instead of 过曝 glare.',
    '',
    '## Camera',
    'バストアップ — A vertical 3:4 bust frame from the top of the head to mid-chest, shot at eye level.',
    '标准至中长焦 — Shot with a 标准至中长焦 portrait lens so facial proportions stay undistorted and sharp across the entire face.',
    '',
    '## Finish',
    '실사 — The whole frame reads as a real studio casting bust-shot photograph.',
    '극사실 — Ultra-realistic 8K photographic detail: real skin pores, real hair strands, real cotton weave.',
    '실사 촬영 — A real person photographed in a studio, never an illustration, anime frame, 3D render or plastic-skinned CGI.',
  ].join('\n');
}

function parseLockArg(str) {
  const lock = {};
  if (!str) return lock;
  for (const pair of str.split(',')) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0 || eq === trimmed.length - 1) throw new Error(`invalid --lock entry "${trimmed}" (expected key=value)`);
    lock[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return lock;
}

function parseArgs(argv) {
  const opts = {
    count: 1,
    mode: 'realistic',
    format: 'json',
    salience: DEFAULT_SALIENCE,
    allowMood: false,
    mix: true,
    fullTraits: false,
    engine: 'seedream',
    lock: {},
    reroll: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--count') opts.count = Number(argv[++i]);
    else if (arg === '--seed') opts.seed = argv[++i];
    else if (arg === '--lock') Object.assign(opts.lock, parseLockArg(argv[++i]));
    else if (arg === '--from-spec') opts.fromSpec = argv[++i];
    else if (arg === '--reroll') opts.reroll.push(...argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    else if (arg === '--mode') opts.mode = argv[++i];
    else if (arg === '--salience') opts.salience = Number(argv[++i]);
    else if (arg === '--allow-mood') opts.allowMood = true;
    else if (arg === '--no-mix') opts.mix = false;
    else if (arg === '--full-traits') opts.fullTraits = true;
    else if (arg === '--engine') opts.engine = argv[++i];
    else if (arg === '--format') opts.format = argv[++i];
    else if (arg === '--list-axes') opts.listAxes = true;
    else if (arg === '--list-options') opts.listOptions = argv[++i];
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else throw new Error(`unknown argument "${arg}"`);
  }
  return opts;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const catalog = loadFaceTraits();
  if (opts.help) {
    console.log('Usage: node scripts/draw_face_spec.mjs [--count N] [--seed STR] [--lock k=v|v2,...] [--from-spec FILE|- --reroll axis|group,...] [--mode realistic|diverse] [--salience K] [--allow-mood] [--no-mix] [--full-traits] [--engine seedream|gpt-image] [--format json|summary|prompt|both] [--list-axes] [--list-options AXIS]');
    return;
  }
  if (opts.listAxes) {
    for (const group of catalog.groups) {
      const axes = catalog.axes.filter((a) => a.group === group.id).map((a) => `${a.id}(${a.ko})`);
      console.log(`${group.id} [${group.ko}]: ${axes.join(', ')}`);
    }
    return;
  }
  if (opts.listOptions) {
    const axis = catalog.axes.find((a) => a.id === opts.listOptions);
    if (!axis) throw new Error(`unknown axis "${opts.listOptions}"`);
    for (const opt of axis.options) console.log(`${opt.id}\t${opt.ko}\t${opt.en}`);
    return;
  }

  let result;
  if (opts.fromSpec) {
    const raw = opts.fromSpec === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(opts.fromSpec, 'utf8');
    const prior = JSON.parse(raw);
    result = rerollFaceSpec(prior, opts.reroll, {
      seed: opts.seed,
      mode: opts.mode,
      salience: opts.salience,
      ...(opts.allowMood ? { allowMood: true } : {}),
      catalog,
    });
  } else {
    result = drawFaceSpec({
      count: opts.count,
      seed: opts.seed,
      lock: opts.lock,
      mode: opts.mode,
      salience: opts.salience,
      allowMood: opts.allowMood,
      catalog,
    });
  }

  const list = Array.isArray(result) ? result : [result];
  if (opts.format === 'json') {
    console.log(JSON.stringify(result, null, 2));
  } else if (opts.format === 'summary') {
    console.log(list.map((spec) => formatSummary(spec, catalog)).join('\n\n---\n\n'));
  } else if (opts.format === 'prompt') {
    console.log(list.map((spec) => formatPrompt(spec, { fullTraits: opts.fullTraits, mix: opts.mix, engine: opts.engine })).join('\n\n---\n\n'));
  } else if (opts.format === 'both') {
    console.log(list.map((spec) => `${formatSummary(spec, catalog)}\n\n\`\`\`text\n${formatPrompt(spec, { fullTraits: opts.fullTraits, mix: opts.mix, engine: opts.engine })}\n\`\`\``).join('\n\n---\n\n'));
  } else {
    throw new Error(`unknown --format "${opts.format}" (use json, summary, prompt, or both)`);
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  try {
    main();
  } catch (error) {
    console.error(`draw_face_spec: ${error.message}`);
    process.exitCode = 2;
  }
}
