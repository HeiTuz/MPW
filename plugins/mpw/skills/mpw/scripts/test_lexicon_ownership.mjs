#!/usr/bin/env node
// Regression gate: every token in references/image/lexicon/*.md has one canonical owner layer
// (outside an explicit, small dual-role allowlist required by look cards) and previously
// contaminated cross-layer zones stay clean.
import assert from 'node:assert/strict';
import { loadAll } from './find_tokens.mjs';

// Dual-role tokens intentionally referenced across two distinct layers by references/image/looks/*.md
// (e.g. 写ルンです as both handheld camera prop and disposable film optics).
const DUAL_ROLE_ALLOWLIST = new Map([
  ['写ルンです', 'optics|props-nails'],
  ['ドリームコア', 'optics|style'],
  ['透明感', 'hair-makeup|light'],
  ['美人靠', 'pose|scene'],
  ['windblown hair', 'hair-makeup|pose'],
  ['清冷感', 'expression|style'],
  ['景泰蓝', 'props-nails|style'],
  ['ブランコ', 'props-nails|scene'],
  ['vintage convertible', 'props-nails|scene'],
]);

const layers = loadAll();
const owners = new Map();

for (const { slug, rows } of layers) {
  for (const row of rows) {
    const key = row.token.trim().toLowerCase();
    if (!owners.has(key)) owners.set(key, []);
    owners.get(key).push(slug);
  }
}

const badDupes = [];
for (const [tok, slugs] of owners.entries()) {
  if (slugs.length <= 1) continue;
  const sig = [...slugs].sort().join('|');
  if (DUAL_ROLE_ALLOWLIST.get(tok) !== sig) {
    badDupes.push(`${tok}: [${slugs.join(', ')}]`);
  }
}
assert.deepEqual(badDupes, [], `Unauthorized cross-file duplicate lexicon tokens found:\n${badDupes.join('\n')}`);

const bySlug = Object.fromEntries(layers.map((l) => [l.slug, new Set(l.rows.map((r) => r.token.trim().toLowerCase()))]));

const FORBIDDEN_IN_LAYER = {
  pose: ['百叶窗切光', '直闪黑白', '逆光金边', '顶光孤立', '玻璃窗倒影', '屏风花影', '伦勃朗光', '烛光仰射', '霓虹双色侧光', '王家卫', '竹帘光影', '晨雾剪影', '阴阳脸', '舞台追光', '雨夜车灯逆光', '暮色背靠苍穹', '玉镯', '耳垂珍珠', '逆光勾边'],
  optics: ['catchlight', 'paparazzi direct flash catchlight', 'dual specular catchlight', 'neon tube ring catchlight', 'golden sunset arc catchlight', 'godox v1', 'profoto a10'],
  legwear: ['盘扣', '纯银水滴吊坠', '羊脂白玉水滴扣', '双鱼结流苏', '青铜古扣', '红丝绒盘扣', 'メタルリング', 'nymphéas', '青绿山水'],
  'props-nails': ['birkenstock', 'dr. martens', 'cuban cigar factory', 'freight elevator', 'lifeguard tower'],
};

const leaks = [];
for (const [slug, tokens] of Object.entries(FORBIDDEN_IN_LAYER)) {
  for (const tok of tokens) {
    if (bySlug[slug].has(tok.toLowerCase())) leaks.push(`${slug}.md still contains ${tok}`);
  }
}
assert.deepEqual(leaks, [], `Cross-layer ownership leaks found:\n${leaks.join('\n')}`);

const totalRows = layers.reduce((sum, l) => sum + l.rows.length, 0);
console.log(`lexicon ownership: ${layers.length} layers, ${totalRows} rows, 0 unauthorized duplicates (${DUAL_ROLE_ALLOWLIST.size} dual-role look-card exceptions), 0 contamination leaks`);
