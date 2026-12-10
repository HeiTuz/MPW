#!/usr/bin/env node
// Search the per-layer token tables in references/image/lexicon/*.md. No dependencies, no data file: the tables are parsed directly.
// usage: node scripts/find_tokens.mjs --q "신중식,찻집" [--layers outfit,scene,camera] [--mode still|video|all] [--culture KR|CN|JP|US|FR] [--limit 6] [--json] [--aliases] [--random N]
// A query that names a look (왕가위, 港风, 홍콩 영화) also prints a "## Look card" block first: read that card before the layer rows.
// A query that only touches a card's "do not call" words (필카 감성, 폴라로이드), or shares two or more cues (비 오는 밤, 네온) with a card's summary, names and facts, prints a "## Look card candidates" block with one-line summaries instead.
// Rows print without their aliases (the search still matches them); --aliases adds them.
// Rows tagged 부분 (마당, 창살, 立领: part names of a culture's things) are called inside the English sentence, so they print once in a "## 문장 속 낱말" block after the layer rows instead of competing for the per-layer limit.
import { createHash, randomInt } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import v8 from 'node:v8';
import { drawPortraitOptions } from './draw_portrait_options.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
export const LEXICON_DIR = path.resolve(scriptsDir, '..', 'references', 'image', 'lexicon');
export const LOOKS_DIR = path.resolve(scriptsDir, '..', 'references', 'image', 'looks');
export const STILL_SLUGS = ['optics', 'light', 'pose', 'outfit', 'legwear', 'style', 'hair-makeup', 'expression', 'props-nails', 'scene', 'camera'];
export const VIDEO_SLUGS = ['camera-motion', 'subject-motion', 'audio-cue'];
export const SLUGS = [...STILL_SLUGS, ...VIDEO_SLUGS];
export const MODES = { still: STILL_SLUGS, video: VIDEO_SLUGS, all: SLUGS };
export const CULTURES = ['KR', 'CN', 'JP', 'US', 'FR'];
const COLS = 6;
const CACHE_VERSION = 4;
const CACHE_DIR = path.join(os.tmpdir(), 'mpw-cache-v1');
const cacheDisabled = () => process.env.MPW_NO_CACHE === '1';
const CULTURE_BITS = { KR: 1, CN: 2, JP: 4, US: 8, FR: 16 };

const ASCII_RE = /^[\x00-\x7f]*$/;
const norm = (s) => (ASCII_RE.test(s) ? s.toLowerCase() : s.normalize('NFKC').toLowerCase());
// Spacing variants match too: "시스루뱅" finds "시스루 뱅" (spaces, hyphens and middle dots are dropped on both sides).
// The squashed form never matches inside a word: it must equal a whole token or alias, or be its start (so "한복" does not hit "젖은 듯한 복고 컬").
const squash = (s) => norm(s).replace(/[\s\-\u2010-\u2015\u00b7\u30fb]+/g, '');
const splitRow = (line) => line.replace(/^\| | \|$/g, '').split(/(?<!\\) \| /).map((c) => c.replace(/\\\|/g, '|'));
const list = (cell) => cell.split(';').map((s) => s.trim()).filter(Boolean);

function resolveDirKey(dir) {
  const abs = path.resolve(dir);
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

const statSig = (st) => `${st.mtimeMs}:${st.size}:${st.ctimeMs}:${st.ino}`;

function cacheFilePath(kind, keyMaterial) {
  const hash = createHash('sha256').update(keyMaterial).digest('hex').slice(0, 24);
  return path.join(CACHE_DIR, `${kind}-${hash}.v8`);
}

function pruneCacheDir(dir = CACHE_DIR, maxFiles = 24) {
  try {
    const names = fs.readdirSync(dir).filter((name) => !name.endsWith('.tmp'));
    if (names.length <= maxFiles) return;
    const entries = [];
    for (let i = 0; i < names.length; i++) {
      const full = path.join(dir, names[i]);
      try {
        entries.push({ full, mtimeMs: fs.statSync(full).mtimeMs });
      } catch {}
    }
    if (entries.length <= maxFiles) return;
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const removeCount = entries.length - maxFiles;
    for (let i = 0; i < removeCount; i++) {
      try { fs.rmSync(entries[i].full, { force: true }); } catch {}
    }
  } catch {}
}

function readDiskCache(filePath, expectedSig, expectedDir) {
  if (cacheDisabled()) return null;
  try {
    const buf = fs.readFileSync(filePath);
    const entry = v8.deserialize(buf);
    if (!entry || entry.version !== CACHE_VERSION || entry.sig !== expectedSig || entry.dir !== expectedDir) return null;
    return entry.payload;
  } catch {
    return null;
  }
}

function writeDiskCache(filePath, expectedSig, expectedDir, payload) {
  if (cacheDisabled()) return;
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const buf = v8.serialize({ version: CACHE_VERSION, dir: expectedDir, sig: expectedSig, payload });
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, filePath);
    pruneCacheDir(CACHE_DIR, 24);
  } catch {
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
  }
}

function addStringMask(s, acc) {
  let x1 = acc[0], x2 = acc[1], x3 = acc[2];
  for (let j = 0; j < s.length; j++) {
    const c = s.charCodeAt(j);
    const h = (c * 2654435761) >>> 0;
    x1 |= 1 << (c & 31);
    x2 |= 1 << (h >>> 27);
    x3 |= 1 << ((h >>> 22) & 31);
  }
  acc[0] = x1; acc[1] = x2; acc[2] = x3;
}

function maskOf(s) {
  let x1 = 0, x2 = 0, x3 = 0;
  for (let j = 0; j < s.length; j++) {
    const c = s.charCodeAt(j);
    const h = (c * 2654435761) >>> 0;
    x1 |= 1 << (c & 31);
    x2 |= 1 << (h >>> 27);
    x3 |= 1 << ((h >>> 22) & 31);
  }
  return [x1, x2, x3];
}

function buildSearchRow(token, aliasList, cultureList, tagList, looks) {
  return {
    nToken: norm(token),
    sToken: squash(token),
    nAliases: aliasList.map(norm),
    sAliases: aliasList.map(squash),
    nTags: tagList.map(norm),
    sTags: tagList.map(squash),
    nLooks: norm(looks),
    lCulture: cultureList.map((c) => c.toLowerCase()),
  };
}

function parseLayerFile(slug, filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const title = (text.match(/^# (.+?)(?: 토큰)?$/m) ?? [])[1] ?? slug;
  const tokens = [];
  const aliases = [];
  const cultures = [];
  const tags = [];
  const looksArr = [];
  const kinds = [];
  const sections = [];
  const nTokens = [];
  const sTokens = [];
  const nAliases = [];
  const sAliases = [];
  const nTags = [];
  const sTags = [];
  const rows = [];
  const sRows = [];
  let section = null;
  for (const line of text.split('\n')) {
    if (/^## /.test(line)) { section = line.slice(3).trim(); continue; }
    if (!/^\| /.test(line) || /^\| (토큰|---)/.test(line)) continue;
    const cells = splitRow(line);
    if (cells.length !== COLS || !section) throw new Error(`${slug}.md: bad row: ${line.slice(0, 60)}`);
    const [token, aliasCell, cultureCell, tagCell, looks, kind] = cells;
    const aliasList = list(aliasCell);
    const tagList = list(tagCell);
    const cultureList = cultureCell.split(',').map((c) => c.trim());
    const sr = buildSearchRow(token, aliasList, cultureList, tagList, looks);
    tokens.push(token);
    aliases.push(aliasList.join('\0'));
    cultures.push(cultureList.join('\0'));
    tags.push(tagList.join('\0'));
    looksArr.push(looks);
    kinds.push(kind);
    sections.push(section);
    nTokens.push(sr.nToken);
    sTokens.push(sr.sToken);
    nAliases.push(sr.nAliases.join('\0'));
    sAliases.push(sr.sAliases.join('\0'));
    nTags.push(sr.nTags.join('\0'));
    sTags.push(sr.sTags.join('\0'));
    rows.push({ token, aliases: aliasList, culture: cultureList, tags: tagList, looks, kind, section });
    sRows.push(sr);
  }
  const n = rows.length;
  const m1 = new Int32Array(n);
  const m2 = new Int32Array(n);
  const m3 = new Int32Array(n);
  const cMask = new Uint8Array(n);
  const acc = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const sr = sRows[i];
    acc[0] = 0; acc[1] = 0; acc[2] = 0;
    addStringMask(sr.nToken, acc);
    addStringMask(sr.sToken, acc);
    for (let k = 0; k < sr.nAliases.length; k++) addStringMask(sr.nAliases[k], acc);
    for (let k = 0; k < sr.sAliases.length; k++) addStringMask(sr.sAliases[k], acc);
    for (let k = 0; k < sr.nTags.length; k++) addStringMask(sr.nTags[k], acc);
    for (let k = 0; k < sr.sTags.length; k++) addStringMask(sr.sTags[k], acc);
    for (let k = 0; k < sr.lCulture.length; k++) addStringMask(sr.lCulture[k], acc);
    addStringMask(sr.nLooks, acc);
    m1[i] = acc[0];
    m2[i] = acc[1];
    m3[i] = acc[2];
    let cm = 0;
    const cl = rows[i].culture;
    for (let k = 0; k < cl.length; k++) cm |= CULTURE_BITS[cl[k]] ?? 0;
    cMask[i] = cm;
  }
  const cols = { n, tokens, aliases, cultures, tags, looks: looksArr, kinds, sections, nTokens, sTokens, nAliases, sAliases, nTags, sTags };
  return { slug, title, cols, rows, sRows, m1, m2, m3, cMask };
}

function getPublicRow(bundle, i) {
  let r = bundle.rows[i];
  if (!r) {
    const { cols } = bundle;
    r = {
      token: cols.tokens[i],
      aliases: cols.aliases[i] ? cols.aliases[i].split('\0') : [],
      culture: cols.cultures[i] ? cols.cultures[i].split('\0') : [],
      tags: cols.tags[i] ? cols.tags[i].split('\0') : [],
      looks: cols.looks[i],
      kind: cols.kinds[i],
      section: cols.sections[i],
    };
    bundle.rows[i] = r;
  }
  return r;
}

const EMPTY_STR_ARR = [];

function getSearchRow(bundle, i) {
  let sr = bundle.sRows[i];
  if (!sr) {
    const { cols } = bundle;
    if (cols.nTokens) {
      sr = {
        nToken: cols.nTokens[i],
        sToken: cols.sTokens[i],
        nAliases: cols.nAliases[i] ? cols.nAliases[i].split('\0') : EMPTY_STR_ARR,
        sAliases: cols.sAliases[i] ? cols.sAliases[i].split('\0') : EMPTY_STR_ARR,
        nTags: cols.nTags[i] ? cols.nTags[i].split('\0') : EMPTY_STR_ARR,
        sTags: cols.sTags[i] ? cols.sTags[i].split('\0') : EMPTY_STR_ARR,
        nLooks: norm(cols.looks[i]),
        lCulture: cols.cultures[i] ? cols.cultures[i].toLowerCase().split('\0') : EMPTY_STR_ARR,
      };
    } else {
      const r = getPublicRow(bundle, i);
      sr = buildSearchRow(r.token, r.aliases, r.culture, r.tags, r.looks);
    }
    bundle.sRows[i] = sr;
  }
  return sr;
}

function ensureAllPublicRows(bundle) {
  if (bundle.allRowsHydrated) return bundle.rows;
  const n = bundle.cols.n;
  for (let i = 0; i < n; i++) if (!bundle.rows[i]) getPublicRow(bundle, i);
  bundle.allRowsHydrated = true;
  return bundle.rows;
}

const layerMemCache = new Map();
const VIDEO_SLUG_SET = new Set(VIDEO_SLUGS);
const STILL_SLUG_SET = new Set(STILL_SLUGS);

function makeLayerBundle(entry, data, allRowsHydrated) {
  return {
    filePath: entry.filePath,
    mtimeMs: entry.st.mtimeMs,
    size: entry.st.size,
    ctimeMs: entry.st.ctimeMs,
    ino: entry.st.ino,
    slug: data.slug,
    title: data.title,
    cols: data.cols,
    rows: data.rows ?? new Array(data.cols.n),
    sRows: data.sRows ?? new Array(data.cols.n),
    allRowsHydrated,
    m1: data.m1,
    m2: data.m2,
    m3: data.m3,
    cMask: data.cMask,
    byCulture: null,
  };
}

function getLayerBundle(slug, dir = LEXICON_DIR) {
  const absDir = path.resolve(dir);
  const memKey = `${absDir}\0${slug}`;
  const mem = layerMemCache.get(memKey);
  if (mem) {
    try {
      const st = fs.statSync(mem.filePath);
      if (st.mtimeMs === mem.mtimeMs && st.size === mem.size && st.ctimeMs === mem.ctimeMs && st.ino === mem.ino) {
        return mem;
      }
    } catch {
      layerMemCache.delete(memKey);
    }
  }

  const resolvedDir = resolveDirKey(absDir);
  const targetPath = path.join(resolvedDir, `${slug}.md`);
  const targetStat = fs.statSync(targetPath);

  const group = VIDEO_SLUG_SET.has(slug) ? 'video' : STILL_SLUG_SET.has(slug) ? 'still' : `single-${slug}`;
  const groupSlugs = group === 'video' ? VIDEO_SLUGS : group === 'still' ? STILL_SLUGS : [slug];
  const entries = [];
  for (let i = 0; i < groupSlugs.length; i++) {
    const s = groupSlugs[i];
    if (s === slug) {
      entries.push({ slug: s, filePath: targetPath, st: targetStat });
    } else {
      const fp = path.join(resolvedDir, `${s}.md`);
      try {
        entries.push({ slug: s, filePath: fp, st: fs.statSync(fp) });
      } catch {}
    }
  }

  const sig = entries.map((e) => `${e.slug}.md:${statSig(e.st)}`).join('|');
  const diskPath = cacheFilePath(`lexicon-${group}`, `${CACHE_VERSION}\0${resolvedDir}`);
  const cached = readDiskCache(diskPath, sig, resolvedDir);
  if (cached && Array.isArray(cached.layers) && cached.layers.length === entries.length) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const d = cached.layers[i];
      layerMemCache.set(`${absDir}\0${e.slug}`, makeLayerBundle(e, d, false));
    }
    return layerMemCache.get(memKey);
  }

  const packedLayers = new Array(entries.length);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const parsed = parseLayerFile(e.slug, e.filePath);
    packedLayers[i] = {
      slug: parsed.slug,
      title: parsed.title,
      cols: parsed.cols,
      m1: parsed.m1,
      m2: parsed.m2,
      m3: parsed.m3,
      cMask: parsed.cMask,
    };
    layerMemCache.set(`${absDir}\0${e.slug}`, makeLayerBundle(e, parsed, true));
  }
  writeDiskCache(diskPath, sig, resolvedDir, { layers: packedLayers });
  return layerMemCache.get(memKey);
}

// Parse one layer file into rows. Throws on a malformed row so a broken table is never searched silently.
export function loadLayer(slug, dir = LEXICON_DIR) {
  const bundle = getLayerBundle(slug, dir);
  const rows = ensureAllPublicRows(bundle);
  return {
    slug: bundle.slug,
    title: bundle.title,
    rows: rows.slice(),
  };
}

export const loadAll = (dir = LEXICON_DIR) => SLUGS.map((slug) => loadLayer(slug, dir));

const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordReCache = new Map();
const getWordRe = (w) => {
  let re = wordReCache.get(w);
  if (!re) {
    re = new RegExp(`(?<![\\p{sc=Latin}\\p{N}])${escapeRe(w)}(?![\\p{sc=Latin}\\p{N}])`, 'u');
    wordReCache.set(w, re);
  }
  return re;
};
const hasWord = (text, w) => getWordRe(w).test(text);

const LATIN_SINGLE_WORD_RE = /^(?=.*[a-z])[a-z0-9'.-]{3,}$/;
const HANGUL_WORD_RE = /^[가-힣]+$/;
const hangulLeftReCache = new Map();
const getHangulLeftRe = (w) => {
  let re = hangulLeftReCache.get(w);
  if (!re) {
    re = new RegExp(`(?<!\\p{sc=Hangul})${escapeRe(w)}`, 'u');
    hangulLeftReCache.set(w, re);
  }
  return re;
};
const hangulWordReCache = new Map();
const getHangulWordRe = (w) => {
  let re = hangulWordReCache.get(w);
  if (!re) {
    re = new RegExp(`(?<!\\p{sc=Hangul})${escapeRe(w)}(?!\\p{sc=Hangul})`, 'u');
    hangulWordReCache.set(w, re);
  }
  return re;
};
const hangulBatchim = (ch) => {
  const code = ch.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 ? code % 28 : -1;
};

function stemHangul(w) {
  if (!HANGUL_WORD_RE.test(w) || w.length < 2) return null;
  const len = w.length;
  if (len >= 3 && w.endsWith('에서')) {
    return { stem: w.slice(0, -2), mode: len - 2 === 1 ? 'word' : 'prefix' };
  }
  if (len >= 3 && w.endsWith('으로')) {
    const b = hangulBatchim(w[len - 3]);
    if (b > 0 && b !== 8) return { stem: w.slice(0, -2), mode: len - 2 === 1 ? 'word' : 'prefix' };
  }
  if (len >= 3 && w.endsWith('로')) {
    const b = hangulBatchim(w[len - 2]);
    if (b === 0 || b === 8) return { stem: w.slice(0, -1), mode: 'prefix' };
  }
  const prevB = hangulBatchim(w[len - 2]);
  const last = w[len - 1];
  if (last === '는') {
    if (len >= 3) return { stem: w.slice(0, -1), mode: 'prefix' };
    if (prevB > 0) return { stem: w.slice(0, 1), mode: 'prefix' };
    return null;
  }
  if (last === '게') {
    if (len >= 4 && w.endsWith('하게')) return { stem: w.slice(0, -2), mode: 'prefix' };
    if (prevB > 0 || len >= 3) return { stem: w.slice(0, -1), mode: 'prefix' };
    return null;
  }
  if (last === '은' && prevB > 0) {
    return { stem: w.slice(0, -1), mode: 'prefix' };
  }
  if (last === '한' && len >= 3) {
    return { stem: w.slice(0, -1), mode: 'prefix' };
  }
  if (last === '이' && prevB > 0) {
    return { stem: w.slice(0, -1), mode: len === 2 ? 'word' : 'prefix' };
  }
  if (last === '가' && prevB === 0) {
    return { stem: w.slice(0, -1), mode: len === 2 ? 'word' : 'prefix' };
  }
  if (last === '을' && prevB > 0) {
    return { stem: w.slice(0, -1), mode: len === 2 ? 'word' : 'prefix' };
  }
  if (last === '를' && prevB === 0) {
    return { stem: w.slice(0, -1), mode: len === 2 ? 'word' : 'prefix' };
  }
  if (last === '에') {
    return { stem: w.slice(0, -1), mode: len === 2 ? 'word' : 'prefix' };
  }
  return null;
}

function compileTerm(item) {
  const q = typeof item === 'string' ? item : item.q;
  const exact = typeof item !== 'string' && item.exact === true;
  const word = (typeof item !== 'string' && item.word === true) || (!exact && LATIN_SINGLE_WORD_RE.test(q));
  const sq = squash(q);
  const hasSq = sq.length > 0;
  const sqDiff = hasSq && sq !== q;
  const stemmed = !exact && !word ? stemHangul(q) : null;
  const stem = stemmed ? stemmed.stem : null;
  const stemRe = stemmed
    ? (stemmed.mode === 'word' ? getHangulWordRe(stem) : (stem.length === 1 ? getHangulLeftRe(stem) : null))
    : null;
  const qLeftRe = stemmed && stem.length === 1 ? getHangulLeftRe(q) : null;
  const maskBase = stem ?? q;
  const [q1, q2, q3] = maskOf(maskBase);
  const [sq1, sq2, sq3] = sqDiff && !stem ? maskOf(sq) : [q1, q2, q3];
  const wordRe = word ? getWordRe(q) : null;
  return { q, sq, hasSq, sqDiff, exact, word, wordRe, qLeftRe, stem, stemRe, q1, q2, q3, sq1, sq2, sq3, checkLooks: !exact && q.length >= 2 };
}

// Per query term: token/alias exact 100/90, partial 60/50 (stemmed 55/45), tag 30 (stemmed 25), culture code 20, looks 10. A row scores the sum over terms.
// A tag that is a look card's calling name (폴라로이드 빛샘, Kodak FunSaver) matches only a term equal to it, so "폴라로이드" does not pull every row linked to a Polaroid card.
// A term given as {q, exact:true} (a one-character word from a split phrase) scores only on an exact token, alias or tag match.
// A single non-spaced Latin word (>=3 chars) or split Latin word matches inside a token, alias, tag or description only as a whole word ("rain" does not hit "Visible Film Grain" or "Rainbow Lens Flare").
function scoreRowCompiled(row, ct, lookNameTags) {
  const { q, sq, hasSq, exact, word, wordRe, qLeftRe, stem, stemRe, checkLooks } = ct;
  const token = row.nToken, sToken = row.sToken;
  if (token === q || (hasSq && sToken === sq)) return 100;

  const aliases = row.nAliases, sAliases = row.sAliases;
  for (let i = 0; i < aliases.length; i++) {
    if (aliases[i] === q || (hasSq && sAliases[i] === sq)) return 90;
  }

  const tags = row.nTags, sTags = row.sTags;
  if (exact) {
    for (let i = 0; i < tags.length; i++) {
      if (tags[i] === q || (hasSq && sTags[i] === sq)) return 30;
    }
    return 0;
  }

  const matchQ = (s, ss) => (word ? (s.includes(q) && wordRe.test(s)) : qLeftRe ? (s.includes(q) && qLeftRe.test(s)) : (s.includes(q) || (hasSq && ss.startsWith(sq))));
  const matchStem = (s) => (stemRe ? (s.includes(stem) && stemRe.test(s)) : s.includes(stem));

  if (matchQ(token, sToken)) return 60;
  if (stem && matchStem(token)) return 55;

  for (let i = 0; i < aliases.length; i++) {
    if (matchQ(aliases[i], sAliases[i])) return 50;
  }
  if (stem) {
    for (let i = 0; i < aliases.length; i++) {
      if (matchStem(aliases[i])) return 45;
    }
  }

  for (let i = 0; i < tags.length; i++) {
    const t = tags[i], st = sTags[i];
    if (lookNameTags.has(st)) {
      if (t === q || (hasSq && st === sq)) return 30;
    } else if (matchQ(t, st)) {
      return 30;
    }
  }
  if (stem) {
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i], st = sTags[i];
      if (lookNameTags.has(st)) {
        if (t === stem) return 25;
      } else if (matchStem(t)) {
        return 25;
      }
    }
  }

  if (row.lCulture.includes(q)) return 20;

  if (checkLooks && (word ? (row.nLooks.includes(q) && wordRe.test(row.nLooks)) : qLeftRe ? (row.nLooks.includes(q) && qLeftRe.test(row.nLooks)) : row.nLooks.includes(q))) return 10;

  return 0;
}

// Decided per layer: a phrase (spaces, brackets or slashes inside) that has no strong token/alias match (score >= 40) in that layer's rows is retried word by word there.
// Digit-only words, one-character Latin words, English stopwords and filler words (감성, 느낌, 스타일, 룩, 표정, vibe) are dropped; a one-character Hangul or CJK word (비, 눈, 雨) is kept but scores on exact matches only; a Latin word matches whole words only.
// When the query called a look card, the card carries its own name and era: the words of the called name score on exact matches only
// ("Kodak Gold 200" must not hit a "gold thread" row), and era words (90년대, 90s, 1990s) are dropped from the split because the card sets the era.
const PHRASE_BREAK = /[\s()（）[\]【】「」『』/／]+/;
const FILLER_WORDS = new Set(['감성', '느낌', '스타일', '룩', '표정', 'vibe']);
const ENGLISH_STOPWORDS = new Set(['in', 'on', 'at', 'to', 'by', 'of', 'with', 'for', 'the', 'and', 'from', 'into', 'over', 'as', 'is', 'an', 'a']);
const ERA_WORD = /^(\d{2,4}년대|\d{2,4}s|\d{2,4}代|\d{2,4}年代)$/;

function poolMatchesCompiled(bundle, poolIndices, ct, lookNameTags, minScore = 30) {
  const { m1, m2, m3 } = bundle;
  const { q1, q2, q3, sq1, sq2, sq3, sqDiff } = ct;
  if (poolIndices) {
    for (let p = 0; p < poolIndices.length; p++) {
      const i = poolIndices[p];
      const a = m1[i], b = m2[i], c = m3[i];
      if (((a & q1) === q1 && (b & q2) === q2 && (c & q3) === q3) ||
          (sqDiff && (a & sq1) === sq1 && (b & sq2) === sq2 && (c & sq3) === sq3)) {
        if (scoreRowCompiled(getSearchRow(bundle, i), ct, lookNameTags) >= minScore) return true;
      }
    }
    return false;
  }
  const n = m1.length;
  for (let i = 0; i < n; i++) {
    const a = m1[i], b = m2[i], c = m3[i];
    if (((a & q1) === q1 && (b & q2) === q2 && (c & q3) === q3) ||
        (sqDiff && (a & sq1) === sq1 && (b & sq2) === sq2 && (c & sq3) === sq3)) {
      if (scoreRowCompiled(getSearchRow(bundle, i), ct, lookNameTags) >= minScore) return true;
    }
  }
  return false;
}

// Look cards: references/image/looks/index.md lists one row per card ([slug](slug.md) | name | culture | branches | axis | summary). The names that call a card and the
// words that must not call it sit only in the card's own head table (rows `부르는 이름` and `부르지 않는 말`), so the index stays short for the model.
// A card is called when the raw query contains one of its names, the reverse of the row search above. The match ignores how the query was cut:
// commas, spaces and brackets are dropped between the characters of a name. Hangul and CJK names match as text; Latin names match whole words only,
// so a short name like "WKW" never fires inside another word.
// A multi-word name whose words are not written together still calls the card when every word is in the query, in any order, with at most one other word between them
// ("캘리포니아, 골든아워", "Gold Kodak 200"); words spread over the query ("a Kodak camera, a gold silk dress, ISO 200") call nothing.
// A name or do-not-call word with a negation right next to it (no Kodak Gold, Kodak Gold 말고, 不要...) is ignored.
// Called cards come out in the order their names first appear in the query, which decides the default card when two cards share an axis.
// A card that is not called but lists a query word as one it must not answer to is offered as a candidate with its summary.
const nameWords = (alias) => norm(alias).split(/[\s\-‐-―·・]+/).filter(Boolean);
const SEP_CHARS = '\\s\\-\\u2010-\\u2015\\u00b7\\u30fb,，、;；:：.。!！?？"\'“”‘’()（）\\[\\]【】「」『』/／';
const PUNCT = /[,，、;；:：.。!！?？"'“”‘’()（）[\]【】「」『』/／]+/g;
const strip = (s) => squash(s).replace(PUNCT, '');
const isLatin = (s) => /^[a-z0-9\s\-·.']+$/.test(norm(s));
const latinNameReCache = new Map();
const getLatinNameRe = (body) => {
  let re = latinNameReCache.get(body);
  if (!re) {
    re = new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`);
    latinNameReCache.set(body, re);
  }
  return re;
};
const hasName = (name, raw, stripped) => {
  if (isLatin(name)) {
    const body = nameWords(name).map(escapeRe).join('[\\s\\-\\u00b7]*');
    return getLatinNameRe(body).test(raw);
  }
  return stripped.includes(strip(name));
};
const spanRegexes = new Map();
function nameRegex(name) {
  let re = spanRegexes.get(name);
  if (re === undefined) {
    const chars = [...strip(name)];
    re = isLatin(name)
      ? new RegExp(`(?<![a-z0-9])${nameWords(name).map(escapeRe).join('[\\s\\-\\u00b7]*')}(?![a-z0-9])`, 'g')
      : chars.length ? new RegExp(chars.map(escapeRe).join(`[${SEP_CHARS}]*`), 'gu') : null;
    spanRegexes.set(name, re);
  }
  return re;
}
function nameGuard(name) {
  if (isLatin(name)) {
    const words = nameWords(name);
    return words.length ? words[0] : '';
  }
  const chars = [...strip(name)];
  return chars.length ? chars[0] : '';
}
const spansOf = (name, text, guard = '') => {
  if (guard && !text.includes(guard)) return [];
  const re = nameRegex(name);
  if (!re) return [];
  re.lastIndex = 0;
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
};
const firstSpanOf = (entry, text) => {
  const { guard } = entry;
  if (guard && !text.includes(guard)) return null;
  const re = entry.re === undefined ? (entry.re = nameRegex(entry.name ?? entry.w)) : entry.re;
  if (!re) return null;
  re.lastIndex = 0;
  const m = re.exec(text);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
};
const hasSpan = (entry, text) => {
  const { guard } = entry;
  if (guard && !text.includes(guard)) return false;
  const re = entry.re === undefined ? (entry.re = nameRegex(entry.w ?? entry.name)) : entry.re;
  if (!re) return false;
  re.lastIndex = 0;
  return re.test(text);
};
const TOKEN = new RegExp(`[^${SEP_CHARS.replace('\\-\\u2010-\\u2015\\u00b7\\u30fb', '')}]+`, 'gu');
// The words of a multi-word name found as separate query words, in any order, with at most one other word inside the stretch they cover.
function scatteredSpanFromTokens(scatteredWords, tokens) {
  if (!scatteredWords || tokens.length < scatteredWords.length) return null;
  const slots = new Array(scatteredWords.length);
  for (let k = 0; k < scatteredWords.length; k++) {
    const { sq, latin } = scatteredWords[k];
    const found = [];
    for (let i = 0; i < tokens.length; i++) {
      const ts = tokens[i].s;
      if (latin ? ts === sq : ts.includes(sq)) found.push(i);
    }
    if (!found.length) return null;
    slots[k] = found;
  }
  let best = null;
  const picked = new Array(slots.length);
  const used = new Set();
  const walk = (k) => {
    if (k === slots.length) {
      let lo = picked[0], hi = picked[0];
      for (let m = 1; m < picked.length; m++) {
        if (picked[m] < lo) lo = picked[m];
        if (picked[m] > hi) hi = picked[m];
      }
      if (hi - lo + 1 <= scatteredWords.length + 1 && (!best || hi - lo < best.hi - best.lo)) best = { lo, hi };
      return;
    }
    const candidates = slots[k];
    for (let j = 0; j < candidates.length; j++) {
      const idx = candidates[j];
      if (!used.has(idx)) {
        used.add(idx);
        picked[k] = idx;
        walk(k + 1);
        used.delete(idx);
      }
    }
  };
  walk(0);
  return best && { start: tokens[best.lo].start, end: tokens[best.hi].end };
}
// English negators come before the name, Korean and Japanese ones after it. Blanking a negated name lets the next word of the same phrase ("no Kodak Gold") count as negated too.
const NEG_BEFORE = /(?:(?<![\p{L}\p{N}])(?:no|not|without|never)|不要|不用|别用)\s*$/u;
const NEG_AFTER = /^\s*(?:말고|없이|빼고|제외|아닌|아니고|なし|無し|抜き)/u;
const HAS_NEG_CUE = /(?:(?<![\p{L}\p{N}])(?:no|not|without|never)|不要|不用|别用|말고|없이|빼고|제외|아닌|아니고|なし|無し|抜き)/u;
function maskNegated(text, negEntries) {
  if (!HAS_NEG_CUE.test(text)) return text;
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < negEntries.length; i++) {
      const { w, guard } = negEntries[i];
      for (const { start, end } of spansOf(w, text, guard)) {
        if (!NEG_BEFORE.test(text.slice(0, start)) && !NEG_AFTER.test(text.slice(end))) continue;
        text = text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return text;
}
// What a card says about how its look appears, for matching what a photo shows (rain, neon, a flash, a bench): the names, the do-not-call words, the index summary,
// the card's own medium, palette, time and light rows, and the 요청에 이 말이 있으면 cells of 갈래 고르기, in one string.
const cueText = (card, names, avoid, summary) => {
  const section = (key) => card.split(/^## /m).find((s) => s.startsWith(key)) ?? '';
  const facts = section('고정 사실').split('\n').filter((l) => /^\| (medium|palette|time|light-key) \|/.test(l)).map((l) => splitRow(l)[1]);
  const clues = section('갈래 고르기').split('\n').filter((l) => /^\| [A-Z]/.test(l)).map((l) => splitRow(l)[1]);
  const text = norm([...names, ...avoid, summary, ...facts, ...clues].join(' '));
  return { text, stripped: strip(text) };
};

const EMPTY_LOOKS_BUNDLE = {
  looks: [],
  fileStats: [],
  sig: '',
  lookNameTags: new Set(),
  negEntries: [],
  lookMeta: [],
  namesByFirstChar: new Map(),
  unguardedNames: [],
};

function buildLooksBundle(looks, fileStats, sig) {
  const lookNameTags = new Set();
  const negWordSet = new Set();
  const lookMeta = new Array(looks.length);
  const namesByFirstChar = new Map();
  const unguardedNames = [];
  for (let i = 0; i < looks.length; i++) {
    const look = looks[i];
    const names = new Array(look.names.length);
    for (let j = 0; j < look.names.length; j++) {
      const name = look.names[j];
      lookNameTags.add(squash(name));
      negWordSet.add(name);
      const words = norm(name).split(/\s+/).filter(Boolean);
      const scatteredWords = words.length >= 2 ? words.map((w) => ({ sq: squash(w), latin: isLatin(w) })) : null;
      const guard = nameGuard(name);
      const nm = { lookIdx: i, nmIdx: j, name, re: undefined, guard, scatteredWords };
      names[j] = nm;
      if (!guard || (scatteredWords && scatteredWords.some((w) => !w.sq))) {
        unguardedNames.push(nm);
      } else {
        const ch = guard.charCodeAt(0);
        let arr = namesByFirstChar.get(ch);
        if (!arr) { arr = []; namesByFirstChar.set(ch, arr); }
        arr.push(nm);
      }
    }
    const avoid = new Array(look.avoid.length);
    for (let j = 0; j < look.avoid.length; j++) {
      const w = look.avoid[j];
      negWordSet.add(w);
      avoid[j] = { w, re: undefined, guard: nameGuard(w) };
    }
    lookMeta[i] = {
      names,
      avoid,
      allNegCheck: [...names, ...avoid],
      wordHitText: norm([...look.avoid, ...look.names, look.summary].join(' ')),
    };
  }
  const negEntries = [];
  for (const w of negWordSet) negEntries.push({ w, guard: nameGuard(w) });
  return { looks, fileStats, sig, lookNameTags, negEntries, lookMeta, namesByFirstChar, unguardedNames };
}

function parseLooksDir(resolvedDir) {
  const indexPath = path.join(resolvedDir, 'index.md');
  const indexStat = fs.statSync(indexPath);
  const fileStats = [[indexPath, indexStat.mtimeMs, indexStat.size, indexStat.ctimeMs, indexStat.ino]];
  const looks = [];
  for (const line of fs.readFileSync(indexPath, 'utf8').split('\n')) {
    if (!/^\| /.test(line) || /^\| (slug|---)/.test(line)) continue;
    const cells = splitRow(line);
    if (cells.length !== 6) throw new Error(`looks/index.md: bad row: ${line.slice(0, 60)}`);
    const [slugCell, name, culture, branches, axis, summary] = cells;
    const slug = slugCell.replace(/^\[([^\]]+)\]\(\1\.md\)$/, '$1');
    if (!['매체', '장면'].includes(axis)) throw new Error(`looks/index.md: ${slug} axis must be 매체 or 장면: ${axis}`);
    if (!summary.trim()) throw new Error(`looks/index.md: ${slug} has no summary`);
    const cardPath = path.join(resolvedDir, `${slug}.md`);
    let cardStat;
    try {
      cardStat = fs.statSync(cardPath);
    } catch {
      throw new Error(`looks/index.md: ${slug}.md is missing`);
    }
    fileStats.push([cardPath, cardStat.mtimeMs, cardStat.size, cardStat.ctimeMs, cardStat.ino]);
    const card = fs.readFileSync(cardPath, 'utf8');
    const title = (card.match(/^# (.+?)(?: — .*)?$/m) ?? [])[1] ?? slug;
    if (name !== title) throw new Error(`looks/index.md: ${slug} name ${name} is not the card title ${title}`);
    const meta = Object.fromEntries(card.split(/^## /m)[0].split('\n').filter((l) => /^\| /.test(l)).map(splitRow).filter((c) => c.length === 2));
    const names = list(meta['부르는 이름'] ?? ''), avoid = list(meta['부르지 않는 말'] ?? '');
    if (!names.length) throw new Error(`looks/${slug}.md: head table has no 부르는 이름 row`);
    looks.push({ slug, title, names, avoid, culture, branches, axis, summary, cues: cueText(card, names, avoid, summary), file: `references/image/looks/${slug}.md` });
  }
  return { looks, fileStats };
}

function looksDirSig(resolvedDir) {
  const files = fs.readdirSync(resolvedDir).filter((f) => f.endsWith('.md')).sort();
  const parts = new Array(files.length);
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    parts[i] = `${f}:${statSig(fs.statSync(path.join(resolvedDir, f)))}`;
  }
  return parts.join('|');
}

const looksMemCache = new Map();

function getLooksBundle(dir = LOOKS_DIR) {
  const absDir = path.resolve(dir);
  const mem = looksMemCache.get(absDir);
  if (mem) {
    let valid = true;
    try {
      const stats = mem.fileStats;
      for (let i = 0; i < stats.length; i++) {
        const entry = stats[i];
        const st = fs.statSync(entry[0]);
        if (st.mtimeMs !== entry[1] || st.size !== entry[2] || st.ctimeMs !== entry[3] || st.ino !== entry[4]) {
          valid = false;
          break;
        }
      }
    } catch {
      valid = false;
    }
    if (valid) return mem;
  }

  const resolvedDir = resolveDirKey(absDir);
  const indexPath = path.join(resolvedDir, 'index.md');
  if (!fs.existsSync(indexPath)) {
    looksMemCache.delete(absDir);
    return EMPTY_LOOKS_BUNDLE;
  }

  const sig = looksDirSig(resolvedDir);
  const diskPath = cacheFilePath('looks', `${CACHE_VERSION}\0${resolvedDir}`);
  const cached = readDiskCache(diskPath, sig, resolvedDir);
  if (cached && Array.isArray(cached.looks) && Array.isArray(cached.fileStats)) {
    const bundle = buildLooksBundle(cached.looks, cached.fileStats, sig);
    looksMemCache.set(absDir, bundle);
    return bundle;
  }

  const parsed = parseLooksDir(resolvedDir);
  const bundle = buildLooksBundle(parsed.looks, parsed.fileStats, sig);
  writeDiskCache(diskPath, sig, resolvedDir, { looks: parsed.looks, fileStats: parsed.fileStats });
  looksMemCache.set(absDir, bundle);
  return bundle;
}

export function loadLooks(dir = LOOKS_DIR) {
  const { looks } = getLooksBundle(dir);
  return looks.map((l) => ({
    ...l,
    names: [...l.names],
    avoid: [...l.avoid],
    cues: { ...l.cues },
  }));
}

export function findLookCards(terms, dir = LOOKS_DIR) {
  const bundle = getLooksBundle(dir);
  const { looks, negEntries, namesByFirstChar, unguardedNames } = bundle;
  if (!looks.length) return [];
  const joined = terms.length === 1 ? norm(terms[0]) : norm(terms.join(','));
  const raw = maskNegated(joined, negEntries);
  let rawTokens = null;
  let bestByLook = null;
  const checkCandidate = (nm) => {
    let span = firstSpanOf(nm, raw);
    if (!span && nm.scatteredWords) {
      rawTokens ??= [...raw.matchAll(TOKEN)].map((m) => ({ s: squash(m[0]), start: m.index, end: m.index + m[0].length }));
      span = scatteredSpanFromTokens(nm.scatteredWords, rawTokens);
    }
    if (!span) return;
    bestByLook ??= new Map();
    const prev = bestByLook.get(nm.lookIdx);
    const spanLen = span.end - span.start;
    if (!prev || span.start < prev.start || (span.start === prev.start && (spanLen > prev.len || (spanLen === prev.len && nm.nmIdx < prev.nmIdx)))) {
      bestByLook.set(nm.lookIdx, { name: nm.name, start: span.start, len: spanLen, nmIdx: nm.nmIdx });
    }
  };
  for (let i = 0; i < unguardedNames.length; i++) checkCandidate(unguardedNames[i]);
  if (raw.length <= 32) {
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      let seen = false;
      for (let k = 0; k < i; k++) {
        if (raw.charCodeAt(k) === ch) { seen = true; break; }
      }
      if (seen) continue;
      const listForChar = namesByFirstChar.get(ch);
      if (!listForChar) continue;
      for (let j = 0; j < listForChar.length; j++) checkCandidate(listForChar[j]);
    }
  } else {
    const seenChars = new Set();
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      if (seenChars.has(ch)) continue;
      seenChars.add(ch);
      const listForChar = namesByFirstChar.get(ch);
      if (!listForChar) continue;
      for (let j = 0; j < listForChar.length; j++) checkCandidate(listForChar[j]);
    }
  }
  if (!bestByLook) return [];
  const matched = [];
  for (const [lookIdx, hit] of bestByLook) {
    matched.push({ ...looks[lookIdx], matched: hit.name, at: hit.start });
  }
  return matched.length > 1 ? matched.sort((a, b) => a.at - b.at) : matched;
}

const MAX_CANDIDATES = 6;
// Culture cues in a query, matched to the culture column of looks/index.md (KR CN JP US FR). Kana in the query also means JP.
const CULTURE_CUES = {
  KR: ['한국', '서울', '한강', '성수', '홍대', '한남', '이태원', '부산', '제주', 'Korea', 'Seoul'],
  JP: ['일본', '도쿄', '신주쿠', '오사카', '교토', '시부야', 'Japan', 'Tokyo'],
  CN: ['중국', '홍콩', '상하이', '베이징', 'China', 'Hong Kong', 'Shanghai'],
  US: ['미국', '뉴욕', '캘리포니아', 'LA', 'USA', 'New York', 'California'],
  FR: ['프랑스', '파리', 'France', 'Paris'],
};
const queryCultures = (raw, stripped) => new Set([
  ...Object.entries(CULTURE_CUES).filter(([, cues]) => cues.some((c) => hasName(c, raw, stripped))).map(([code]) => code),
  ...(/[\u3040-\u30ff]/.test(raw) ? ['JP'] : []),
]);
// Query words (filler, digits, era words and one-character words dropped) that appear in a card's do-not-call words, names or summary.
const queryWords = (terms) => [...new Set(terms.flatMap((t) => norm(t).split(PHRASE_BREAK)))]
  .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !FILLER_WORDS.has(w) && !ERA_WORD.test(w));
const wordHitsFast = (text, words) => {
  let count = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^[a-z0-9'.-]+$/.test(w) ? hasWord(text, w) : text.includes(w)) count++;
  }
  return count;
};
// The cues of a query: its comma terms, or its words when it has no comma. Words every card lists (photo, snap, person) cue nothing.
const GENERIC_CUES = new Set(['사진', '스냅', '인물', '이미지', '장면', 'photo', 'image', 'picture', 'snapshot', 'snap']);
const queryCues = (text) => {
  const terms = text.split(/[,，、]/).map((t) => t.trim()).filter(Boolean);
  return [...new Set(terms.length > 1 ? terms : text.trim().split(/\s+/))]
    .filter((c) => {
      const nc = norm(c);
      return squash(nc).length >= 2 && !/^\d+$/.test(nc) && !FILLER_WORDS.has(nc) && !ENGLISH_STOPWORDS.has(nc) && !ERA_WORD.test(nc) && !GENERIC_CUES.has(nc) && !/^[가-힣]는$/.test(nc);
    });
};
const compileCues = (cues) => cues.map((c) => {
  if (isLatin(c)) {
    const body = nameWords(c).map(escapeRe).join('[\\s\\-\\u00b7]*');
    return { c, latin: true, re: getLatinNameRe(body), guard: nameGuard(c) };
  }
  return { c, latin: false, stripped: strip(c) };
});
const cueHitsFast = (look, compiledCues) => {
  const out = [];
  const { text, stripped } = look.cues;
  for (let i = 0; i < compiledCues.length; i++) {
    const cc = compiledCues[i];
    if (cc.latin ? ((!cc.guard || text.includes(cc.guard)) && cc.re.test(text)) : stripped.includes(cc.stripped)) {
      out.push(cc.c);
    }
  }
  return out;
};
// A card is offered when a query word is one of its do-not-call words (one is enough), or when two or more cues of the query are in what the card says about its look
// (비 오는 밤, 네온: a photo described by what it shows, not by the card's name). Candidates come out closest to the request first: a card of the culture the query points to,
// then more shared cues, then more query words in its words and summary, then index order. A card the query named and negated (no Kodak Gold) is not offered for shared cues.
// A card offered only for the same cues as a card above it (four cards on 네온, 우산) adds no reason and is dropped; a card with one more or other cue stays.
export function findLookCandidates(terms, called = [], dir = LOOKS_DIR) {
  const raw = norm(terms.join(','));
  const stripped = strip(raw);
  const { looks, negEntries, lookMeta } = getLooksBundle(dir);
  const masked = maskNegated(raw, negEntries);
  const noNegation = masked === raw;
  const skip = new Set(called.map((c) => c.slug));
  const cultures = queryCultures(raw, stripped);
  const words = queryWords(terms);
  const compiledCues = compileCues(queryCues(masked));
  const candidates = [];
  let idx = 0;
  for (let i = 0; i < looks.length; i++) {
    const look = looks[i];
    if (skip.has(look.slug)) continue;
    const meta = lookMeta[i];
    const hits = [];
    for (let j = 0; j < meta.avoid.length; j++) {
      const av = meta.avoid[j];
      if (hasSpan(av, masked)) hits.push(av.w);
    }
    const shared = cueHitsFast(look, compiledCues);
    const negated = !noNegation && meta.allNegCheck.some((entry) => hasSpan(entry, raw) && !hasSpan(entry, masked));
    if (!hits.length && (negated || shared.length < 2)) continue;
    const inCulture = [...cultures].some((c) => look.culture.includes(c)) ? 1 : 0;
    candidates.push({
      ...look,
      matched: hits.length ? hits.sort((a, b) => b.length - a.length)[0] : shared.join(', '),
      avoidHit: hits.length > 0,
      cueList: shared,
      cueKey: shared.join(','),
      inCulture,
      shared: shared.length,
      hits: wordHitsFast(meta.wordHitText, words),
      i: idx++,
    });
  }
  candidates.sort((a, b) => b.inCulture - a.inCulture || b.shared - a.shared || b.hits - a.hits || a.i - b.i);
  const out = [];
  const seenCueKeys = new Set();
  for (let k = 0; k < candidates.length && out.length < MAX_CANDIDATES; k++) {
    const c = candidates[k];
    if (c.avoidHit || !seenCueKeys.has(c.cueKey)) out.push(c);
    seenCueKeys.add(c.cueKey);
  }
  return out;
}

// Returns [{slug, title, matches:[row+score]}] with every match (sorted); callers cut to a limit or draw at random.
// `cards` are the look cards the query called (findLookCards); their matched names feed expandTerms.
export function search({ terms, layers = null, mode = 'all', culture = null, dir = LEXICON_DIR, cards = [] }) {
  const allowedLayers = MODES[mode] ?? SLUGS;
  const targetLayers = layers ?? allowedLayers;
  const pickedSlugs = allowedLayers.filter((slug) => targetLayers.includes(slug));
  const bundles = pickedSlugs.map((slug) => getLayerBundle(slug, dir));
  const lookNameTags = mode === 'video' ? EMPTY_LOOKS_BUNDLE.lookNameTags : getLooksBundle(LOOKS_DIR).lookNameTags;
  const base = terms.map(norm).filter(Boolean);
  const cardWords = new Set(cards.flatMap((c) => nameWords(c.matched)));
  const cardCalled = cards.length > 0;
  const compiledCache = new Map();
  const getCompiled = (key, factory) => {
    let ct = compiledCache.get(key);
    if (!ct) {
      ct = factory();
      compiledCache.set(key, ct);
    }
    return ct;
  };
  const baseCompiled = base.map((t) => getCompiled(`s:${t}`, () => compileTerm(t)));

  return bundles.map((bundle) => {
    const { slug, title, cols, cMask } = bundle;
    const n = cols.n;
    let poolIndices = null;
    if (culture) {
      bundle.byCulture ??= new Map();
      poolIndices = bundle.byCulture.get(culture);
      if (!poolIndices) {
        const bit = CULTURE_BITS[culture] ?? 0;
        const listIdx = [];
        if (bit) {
          for (let i = 0; i < n; i++) if (cMask[i] & bit) listIdx.push(i);
        } else {
          for (let i = 0; i < n; i++) if (getPublicRow(bundle, i).culture.includes(culture)) listIdx.push(i);
        }
        poolIndices = Int32Array.from(listIdx);
        bundle.byCulture.set(culture, poolIndices);
      }
    }

    const qList = [];
    for (let bi = 0; bi < base.length; bi++) {
      const t = base[bi];
      const baseCt = baseCompiled[bi];
      if (!PHRASE_BREAK.test(t) || poolMatchesCompiled(bundle, poolIndices, baseCt, lookNameTags)) {
        qList.push(baseCt);
      } else {
        const parts = t.split(PHRASE_BREAK);
        for (let pi = 0; pi < parts.length; pi++) {
          const w = parts[pi];
          if (!w || /^\d+$/.test(w) || FILLER_WORDS.has(w) || ENGLISH_STOPWORDS.has(w) || (w.length === 1 && /[a-z0-9]/.test(w)) || (cardCalled && ERA_WORD.test(w))) continue;
          if (w.length === 1 || cardWords.has(w)) {
            qList.push(getCompiled(`e:${w}`, () => compileTerm({ q: w, exact: true })));
          } else if (/^[a-z0-9'.-]+$/.test(w)) {
            qList.push(getCompiled(`w:${w}`, () => compileTerm({ q: w, word: true })));
          } else {
            qList.push(getCompiled(`s:${w}`, () => compileTerm(w)));
          }
        }
      }
    }

    const matches = [];
    if (!qList.length) return { slug, title, matches };
    const { m1, m2, m3 } = bundle;

    if (poolIndices) {
      const pn = poolIndices.length;
      const scores = new Int32Array(pn);
      for (let k = 0; k < qList.length; k++) {
        const ct = qList[k];
        const { q1, q2, q3, sq1, sq2, sq3, sqDiff } = ct;
        for (let p = 0; p < pn; p++) {
          const i = poolIndices[p];
          const a = m1[i], b = m2[i], c = m3[i];
          if (((a & q1) === q1 && (b & q2) === q2 && (c & q3) === q3) ||
              (sqDiff && (a & sq1) === sq1 && (b & sq2) === sq2 && (c & sq3) === sq3)) {
            const s = scoreRowCompiled(getSearchRow(bundle, i), ct, lookNameTags);
            if (s > 0) scores[p] += s;
          }
        }
      }
      for (let p = 0; p < pn; p++) {
        if (scores[p] > 0) matches.push({ ...getPublicRow(bundle, poolIndices[p]), score: scores[p] });
      }
    } else {
      const scores = new Int32Array(n);
      for (let k = 0; k < qList.length; k++) {
        const ct = qList[k];
        const { q1, q2, q3, sq1, sq2, sq3, sqDiff } = ct;
        for (let i = 0; i < n; i++) {
          const a = m1[i], b = m2[i], c = m3[i];
          if (((a & q1) === q1 && (b & q2) === q2 && (c & q3) === q3) ||
              (sqDiff && (a & sq1) === sq1 && (b & sq2) === sq2 && (c & sq3) === sq3)) {
            const s = scoreRowCompiled(getSearchRow(bundle, i), ct, lookNameTags);
            if (s > 0) scores[i] += s;
          }
        }
      }
      for (let i = 0; i < n; i++) {
        if (scores[i] > 0) matches.push({ ...getPublicRow(bundle, i), score: scores[i] });
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return { slug, title, matches };
  });
}

// Part-name rows (tag 부분) leave the layer lists and come back as one block of at most PART_LIMIT rows, best match first. The layer lists then hold only rows that can head a line.
// A row whose token or alias is one of the query terms prints whatever the limit (each named part must be called by its name, image-brief.md §2.1 rule 2); `more` counts the other rows left out.
export const PART_TAG = '부분';
export const PART_LIMIT = 4;
export function takeParts(results, limit = null, terms = []) {
  const asked = new Set(terms.map(squash));
  const named = (m) => [m.token, ...m.aliases].some((name) => asked.has(squash(name)));
  const parts = [];
  const layers = results.map((l) => ({
    ...l,
    matches: l.matches.filter((m) => {
      if (!m.tags.includes(PART_TAG)) return true;
      parts.push({ ...m, layer: l.slug });
      return false;
    }),
  }));
  // Best score first, then one row per layer in turn, so a 한옥 query does not fill the block with scene rows and hide the 新中式 outfit parts.
  const queues = new Map();
  const exact = parts.filter(named);
  const rest = parts.filter((m) => !named(m));
  for (const m of rest.sort((a, b) => b.score - a.score)) queues.set(m.layer, [...(queues.get(m.layer) ?? []), m]);
  const ownerCount = Math.min(queues.size, new Set(rest.map((m) => m.tags[0] || m.layer)).size);
  const effectiveLimit = limit ?? Math.min(9, Math.max(PART_LIMIT, ownerCount * 3));
  const room = Math.max(0, effectiveLimit - exact.length);
  const turns = [];
  for (let i = 0; turns.length < Math.min(room, rest.length); i++) for (const q of queues.values()) if (q[i] && turns.length < room) turns.push(q[i]);
  return { layers, parts: [...exact, ...turns], more: rest.length - turns.length };
}

// Random picks reuse draw_portrait_options so the draw works the same way (crypto.randomInt unless a picker is injected).
// Rows tagged MINOR_TAG (children and students) are never drawn at random; a direct search still returns them.
export const MINOR_TAG = '아동·학생';
export function drawRandom(results, count, pickIndex = randomInt) {
  return results.map((full) => {
    const layer = { ...full, matches: full.matches.filter((m) => !m.tags.includes(MINOR_TAG)) };
    const n = Math.min(count, layer.matches.length);
    if (n === 0) return { ...layer, matches: [] };
    const byToken = new Map(layer.matches.map((m) => [m.token, m]));
    const drawn = drawPortraitOptions({
      axes: ['pick'],
      options: layer.matches.map((m) => ({ changes: { pick: m.token } })),
      count: n,
    }, pickIndex);
    return { ...layer, matches: drawn.choices.map((c) => byToken.get(c.pick)) };
  });
}

// Two ways to read a called card, one line each: for writing a new image (outline, then the branch with its set and pair) and for extracting a prompt from a photo (facts, then the branch without pairs).
const cardBlock = (cards) => (cards.length
  ? `## Look card\n${cards.map((c) => `${c.title} [${c.axis}] — ${c.file}\nnew image: node scripts/read_look.mjs ${c.slug} --outline, then --branch <A|B|C|D> [--set S<n>] [--pair <n>]\nextract: node scripts/read_look.mjs ${c.slug} --facts, then --branch <A|B|C|D> --no-pairs`).join('\n')}\n(Read card before layers; request beats card. Use a scene set only when a specific place or prop is named, not a city or place type alone. No shell: open card file. New image: run node scripts/read_refs.mjs "references/image/image-brief.md#룩 카드" once with --outline. Extract: image-brief §12.0.)\n\n`
  : '');

const candidateBlock = (candidates) => (candidates.length
  ? `## Look card candidates\n(no card was named; write without a card if the request names a place name alone or no summary fits. New image: read first fit with \`node scripts/read_look.mjs <slug> --outline\` + \`node scripts/read_refs.mjs "references/image/image-brief.md#룩 카드"\` once. Extract: check \`--facts\` only when the photo shows medium marks (image-brief §12.0). [매체]=film/camera, [장면]=place.)\n${candidates.map((c) => `- ${c.slug} · ${c.title} [${c.axis}, ${c.culture}] — ${c.summary}`).join('\n')}\n\n`
  : '');

// --limit above 6 is the long listing, so the hint asks for at least 7.
const partBlock = (parts, more = 0) => (parts.length
  ? `## 문장 속 낱말\n(part names: use inside the English sentence, not as a line head.)\n${parts.map((m) => `${m.token} — ${m.looks} [${m.culture.join(', ')}]`).join('\n')}\n${more ? `(+${more} more: --limit ${Math.max(7, parts.length + more)})\n` : ''}`
  : '');

// Rows are candidates for one image: the author picks the one that fits (image-brief.md slot table), so the prompt never carries the other rows or a choose-one line.
export const ROWS_ARE_CANDIDATES = '(layer rows are candidates: pick one fitting row per image, omit unused rows and "choose one" wording; keep the chosen name and write its visible effect without its alias.)';

const IDENTITY_BODY_TAGS = new Set(['체형·Identity', '체형']);
const isIdentityBodyRow = (slug, tags) => slug === 'pose' && tags.some((t) => IDENTITY_BODY_TAGS.has(t));

export function formatText(results, cards = [], candidates = [], { aliases = false } = {}, parts = [], more = 0) {
  const head = cardBlock(cards) + (cards.length ? '' : candidateBlock(candidates));
  if (results.every((l) => l.matches.length === 0) && !parts.length) {
    if (cards.length) return `${head}no layer rows matched; the card above carries the look.\n`;
    return `${head}no match in any layer. Use English tokens and sentences: original-language words come only from the lexicon, a look card, fixed-lines.md or the user (image-brief.md §2.1).\n`;
  }
  const layers = `${ROWS_ARE_CANDIDATES}\n` + results.map((l) => {
    const body = l.matches.length
      ? l.matches.map((m) => `${m.token} — ${m.looks}${aliases && m.aliases.length ? ` (${m.aliases.slice(0, 4).join(', ')})` : ''} [${m.kind}${m.tags.includes('소품 필요') ? ', 소품 필요' : ''}]${isIdentityBodyRow(l.slug, m.tags) ? ' (→ ## Identity Reference)' : ''}`).join('\n')
      : 'no match';
    return `## ${l.title}\n${body}\n`;
  }).join('\n');
  return head + layers + (parts.length ? `\n${partBlock(parts, more)}` : '');
}

export function formatJson(results, terms, cards = [], candidates = [], parts = [], more = 0) {
  const layers = {};
  for (const l of results) {
    layers[l.slug] = l.matches.map(({ token, aliases, culture, tags, looks, kind, score }) => (
      isIdentityBodyRow(l.slug, tags)
        ? { token, aliases, culture, tags, looks, kind, score, target_layer: 'Identity Reference' }
        : { token, aliases, culture, tags, looks, kind, score }
    ));
  }
  return {
    query: terms,
    looks: cards.map(({ slug, title, axis, file, matched }) => ({ slug, title, axis, file, matched })),
    candidates: candidates.map(({ slug, title, axis, summary, file, matched }) => ({ slug, title, axis, summary, file, matched })),
    layers,
    words: parts.map(({ token, aliases, culture, tags, looks, kind, score, layer }) => ({ layer, token, aliases, culture, tags, looks, kind, score })),
    words_more: more,
  };
}

function parseArgs(argv) {
  const opts = { q: null, mode: 'all', layers: null, culture: null, limit: 6, json: false, aliases: false, random: 0 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--json') { opts.json = true; continue; }
    if (flag === '--aliases') { opts.aliases = true; continue; }
    const value = argv[++i];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--q') opts.q = value;
    else if (flag === '--mode') opts.mode = value.toLowerCase();
    else if (flag === '--layers') opts.layers = value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    else if (flag === '--culture') opts.culture = value.toUpperCase();
    else if (flag === '--limit') opts.limit = Number(value);
    else if (flag === '--random') opts.random = Number(value);
    else throw new Error(`unknown flag ${flag}`);
  }
  if (!Object.hasOwn(MODES, opts.mode)) throw new Error(`--mode must be one of ${Object.keys(MODES).join('|')}`);
  const allowedLayers = MODES[opts.mode];
  opts.layers ??= allowedLayers;
  const bad = opts.layers.filter((l) => !allowedLayers.includes(l));
  if (bad.length) throw new Error(`unknown layer ${bad.join(',')} (use ${allowedLayers.join(', ')})`);
  if (opts.culture && !CULTURES.includes(opts.culture)) throw new Error(`--culture must be one of ${CULTURES.join('|')}`);
  if (!Number.isInteger(opts.limit) || opts.limit < 1) throw new Error('--limit must be a positive integer');
  if (!Number.isInteger(opts.random) || opts.random < 0) throw new Error('--random must be a non-negative integer');
  if (!opts.q) throw new Error('--q "term1,term2" is required');
  opts.terms = opts.q.split(',').map((s) => s.trim()).filter(Boolean);
  if (!opts.terms.length) throw new Error('--q has no terms');
  return opts;
}

// Installs can sit behind symlinks; compare real paths so the CLI still runs.
function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

export function executeCli(argv = process.argv.slice(2)) {
  try {
    if (argv.includes('--help') || argv.includes('-h')) {
      const usage = `${fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 3).filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n')}\n`;
      return { status: 0, stdout: usage, stderr: '' };
    }
    const opts = parseArgs(argv);
    const isVideo = opts.mode === 'video';
    const cards = isVideo ? [] : findLookCards(opts.terms);
    let results = search({ ...opts, cards });
    let parts = [];
    let more = 0;
    if (opts.random) results = drawRandom(results, opts.random);
    else {
      // The block scales with distinct matched owners by default (up to 9); a --limit above 6 asks for a long listing and gets as many parts.
      ({ layers: results, parts, more } = takeParts(results, opts.limit > 6 ? opts.limit : (opts.limit < 6 ? Math.min(opts.limit, PART_LIMIT) : null), opts.terms));
      results = results.map((l) => ({ ...l, matches: l.matches.slice(0, opts.limit) }));
    }
    const candidates = isVideo ? [] : (opts.json || !cards.length ? findLookCandidates(opts.terms, cards) : []);
    const stdout = opts.json
      ? JSON.stringify(formatJson(results, opts.terms, cards, candidates, parts, more)) + '\n'
      : formatText(results, cards, candidates, opts, parts, more);
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return { status: 2, stdout: '', stderr: `find_tokens: ${error.message}\n` };
  }
}

export function runCli(argv = process.argv.slice(2), io = process) {
  const { status, stdout, stderr } = executeCli(argv);
  if (stdout) io.stdout.write(stdout);
  if (stderr) io.stderr.write(stderr);
  return status;
}

if (isMainModule()) {
  process.exitCode = runCli();
}
