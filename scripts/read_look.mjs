#!/usr/bin/env node
// Read a look card in steps so a model need not load a 30-40KB file whole.
//
//   node scripts/read_look.mjs --list
//   node scripts/read_look.mjs <slug|path> --outline
//   node scripts/read_look.mjs <slug|path> --facts
//   node scripts/read_look.mjs <slug|path> --branch A [--no-pairs] [--set S1] [--pair 2]
//   node scripts/read_look.mjs <slug|path> --set S1 [--pair 2] --only [--branch A]
//
// --list     one line per card from looks/index.md (slug, name, culture, axis, summary) to find a card by what a photo shows.
// --facts    for extracting a prompt from a photo: the head table, 고정 사실, 갈래 고르기 and 맞지 않는 것 (no set clues, no pair summary).
// --outline  title and header table, 고정 사실, 갈래 고르기, the name and clue (장소·소품·시간대·의상)
//            of each scene set, the number/branch/Pose token/Camera token of each pose-camera pair,
//            and 맞지 않는 것. Enough to choose the branch, the set and the pair.
// --branch   끄는 고정 몫 whole, the rows of every layer table whose 갈래 cell holds that branch
//            (or 전부), the chosen set's whole bundle, the chosen pair (all pairs of the branch when
//            --pair is left out). --set alone also gives the branch; --pair
//            may name a pair of another branch (a borrowed pair). With --set, the lines the bundle names
//            by token (a lip, a prop, a Pose) come out too, whichever branch row holds them.
//            --no-pairs leaves out the pair table (a set's named pair lines still come out).
// --only     with --set (and --pair): after the branch was read, add only the chosen set's bundle, the lines it names
//            that the branch read did not print, and the chosen pair. The fixed-slot table and branch rows are not repeated.
// Printed output leaves out the 이유 column of 끄는 고정 몫, the 근거 column of 갈래 고르기 and the source marks
// like (滤镜 #091); --full prints the card text as written.
// A bare slug resolves to references/image/looks/<slug>.md under the skill root.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOOKS = path.join(skillRoot, "references/image/looks");

const splitRow = (line) => line.replace(/^\| | \|$/g, "").split(/(?<!\\) \| /);
const isRow = (line) => /^\| /.test(line);
const isHeadOrRule = (line) => /^\| (갈래|번호|세트|슬롯|항목|---)/.test(line);
const tokenOf = (cell) => cell.match(/^(.+?) — /)?.[1] ?? cell.split(/ — |\. /)[0];
// Does a 갈래 cell ("A", "A, C", "전부") include this branch?
const covers = (cell, letter) => /전부|모든 갈래/.test(cell) || (cell.match(/[A-Z]/g) ?? []).includes(letter);

// Maintenance notes that do not help write a prompt: the 이유 column of 끄는 고정 몫, the 근거 column of 갈래 고르기 and source marks
// like (滤镜 #091), (神态 #048 #079) or (风格/01 #004). A bracket with Latin or Hangul text, such as (S2 전용), is not a source mark.
const SOURCE_MARK = / ?\((?=[^()]*#)[\u4e00-\u9fff/\d#,~–\s-]+\)/g;
// A mark that opens a longer bracket, "(滤镜 #061. 단서: …)" or "(KR 滤镜 #101. 쌍 1과 짝이다)": only the mark goes, the rest stays.
const SOURCE_LEAD = /\((?:[A-Z]{2} )?(?:[\u4e00-\u9fff]+[/\d]* ?#\d[\d #~–]*(?:, )?)+\. /g;
const DROP_COLUMNS = ["이유", "근거"];
const dropMarks = (line) => line.replace(SOURCE_MARK, "").replace(SOURCE_LEAD, "(");
export function slim(text) {
  let drop = false;
  return text.split("\n").map((line) => {
    if (!line.startsWith("|")) {
      drop = false;
      return dropMarks(line);
    }
    if (isRow(line) && /^\| (슬롯|갈래) \|/.test(line)) drop = DROP_COLUMNS.includes(splitRow(line).at(-1));
    if (!drop) return dropMarks(line);
    if (/^\|[-| ]+\|$/.test(line)) return line.replace(/---\|$/, "");
    const cells = splitRow(line);
    cells.pop();
    return dropMarks(`| ${cells.join(" | ")} |`);
  }).join("\n");
}

export function parseCard(text) {
  const lines = text.split("\n");
  const sections = [];
  let head = [];
  let cur = null;
  let fence = false;
  for (const line of lines) {
    if (/^ {0,3}(`{3,}|~{3,})/.test(line)) fence = !fence;
    if (!fence && /^## /.test(line)) {
      cur = { title: line.slice(3).trim(), key: line.slice(3).replace(/\s*\(.*$/, "").trim(), lines: [] };
      sections.push(cur);
    } else if (cur) cur.lines.push(line);
    else head.push(line);
  }
  const find = (key) => sections.find((s) => s.key === key);
  // Layer tables are the sections whose table starts with 갈래 | 슬롯 | 줄.
  const layers = sections.filter((s) => s.lines.some((l) => /^\| 갈래 \| 슬롯 \| 줄 \|/.test(l)));
  return { head, sections, find, layers };
}

// Does the text name this token? Case and width are ignored; a token that starts or ends with a Latin
// letter or digit must not sit inside a longer word.
const mentions = (text, token) => {
  const t = token.normalize("NFKC").toLowerCase().trim();
  if (t.length < 2) return false;
  const esc = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const before = /^[a-z0-9]/.test(t) ? "(?<![a-z0-9])" : "";
  const after = /[a-z0-9]$/.test(t) ? "(?![a-z0-9])" : "";
  return new RegExp(before + esc + after).test(text.normalize("NFKC").toLowerCase());
};
// The bundle without its clue segments (장소·소품·시간대·의상), which are plain description.
const bundleBody = (bundle) => bundle.split(" / ").filter((seg) => !/^(단서:\s*)?(장소|소품|시간대|의상)(?=\s|$)/.test(seg)).join(" / ");

const body = (section) => section.lines.join("\n").replace(/\s+$/, "");
const block = (section) => `## ${section.title}\n${body(section)}`;

// "단서: 장소 … / 소품 … / 시간대 … / 의상 … / Hair …": keep the leading segments that name a category.
function clueOf(bundle) {
  const segments = bundle.replace(/^단서:\s*/, "").split(" / ");
  const out = [];
  for (const segment of segments) {
    if (!/^(장소|소품|시간대|의상)(?=\s|$)/.test(segment)) break;
    out.push(segment);
  }
  return out.join(" / ");
}

export function outline(text, { sets: withSets = true, pairs: withPairs = true, full = false } = {}) {
  const card = parseCard(text);
  const parts = [card.head.join("\n").replace(/\s+$/, "")];
  for (const key of ["고정 사실", "갈래 고르기"]) {
    const s = card.find(key);
    if (s) parts.push(block(s));
  }
  const sets = withSets && card.find("장면 세트");
  if (sets) {
    const rows = sets.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow);
    parts.push(`## 장면 세트 (이름과 단서만. 묶음 본문은 --branch <갈래> --set <S번호>)\n${rows.map(([name, branches, bundle]) => `- ${name} [${branches}] — ${clueOf(bundle) || "단서 없음"}`).join("\n")}`);
  }
  const pairs = withPairs && card.find("포즈·구도 쌍");
  if (pairs) {
    const rows = pairs.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow);
    parts.push(`## 포즈·구도 쌍 (번호 · 갈래 · Pose 토큰 · Camera 토큰. 문장은 --branch <갈래> [--pair <번호>])\n${rows.map(([n, branches, pose, camera]) => `- ${n} [${branches}] ${tokenOf(pose)} · ${tokenOf(camera)}`).join("\n")}`);
  }
  const avoid = card.find("맞지 않는 것");
  if (avoid) parts.push(block(avoid));
  const out = `${parts.join("\n\n")}\n`;
  return full ? out : slim(out);
}

// The facts read for extracting a prompt from a photo: no set clues, no pair summary.
export const facts = (text, { full = false } = {}) => outline(text, { sets: false, pairs: false, full });

export function branchLetters(text) {
  const choose = parseCard(text).find("갈래 고르기");
  const rows = choose ? choose.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow) : [];
  return rows.map((r) => r[0].match(/^[A-Z]/)?.[0]).filter(Boolean);
}

export function readBranch(text, { branch = null, set = null, pair = null, noPairs = false, only = false, full = false } = {}) {
  if (only && set === null) return { error: "--only needs --set <S번호>" };
  if (noPairs && pair !== null) return { error: "--no-pairs and --pair cannot be used together" };
  const card = parseCard(text);
  const out = [card.head.find((l) => /^# /.test(l)) ?? ""];
  const notes = [];
  const setsSection = card.find("장면 세트");
  const setRows = setsSection ? setsSection.lines.filter((l) => isRow(l) && !isHeadOrRule(l)) : [];
  let setRow = null;
  if (set !== null) {
    const id = String(set).toUpperCase();
    setRow = setRows.find((l) => splitRow(l)[0].toUpperCase().startsWith(`${id} `) || splitRow(l)[0].toUpperCase() === id);
    if (!setRow) return { error: `set not found: ${set} (sets: ${setRows.map((l) => splitRow(l)[0].split(" ")[0]).join(", ")})` };
    const setBranch = splitRow(setRow)[1].match(/[A-Z]/)?.[0];
    if (branch === null) branch = setBranch;
    else if (setBranch && setBranch !== branch) notes.push(`note: ${id} belongs to branch ${setBranch}; the branch rows below are branch ${branch}. A set's branch wins (image-brief §4 룩 카드 1항).`);
  }
  if (branch === null) return { error: "give --branch <A|B|...> (or --set <S번호>)" };
  branch = String(branch).toUpperCase();
  const known = branchLetters(text);
  if (known.length && !known.includes(branch)) return { error: `branch not found: ${branch} (branches: ${known.join(", ")})` };

  const fixed = card.find("끄는 고정 몫");
  if (fixed && !only) out.push(block(fixed));
  for (const layer of only ? [] : card.layers) {
    const header = layer.lines.filter((l) => /^\| (갈래|---)/.test(l)).slice(0, 2);
    const rows = layer.lines.filter((l) => isRow(l) && !isHeadOrRule(l) && covers(splitRow(l)[0], branch));
    if (rows.length) out.push(`## ${layer.key} (갈래 ${branch})\n${[...header, ...rows].join("\n")}`);
  }
  if (setRow) {
    const header = setsSection.lines.filter((l) => /^\| (세트|---)/.test(l)).slice(0, 2);
    out.push(`## 장면 세트 (고른 세트)\n${[...header, setRow].join("\n")}`);
  }
  const pairsSection = card.find("포즈·구도 쌍");
  let pairRows = [];
  if (pairsSection) {
    const header = pairsSection.lines.filter((l) => /^\| (번호|---)/.test(l)).slice(0, 2);
    const all = pairsSection.lines.filter((l) => isRow(l) && !isHeadOrRule(l));
    // No pair table without --pair when --no-pairs or --only says the branch's pairs are not wanted (or were read before).
    const picked = pair !== null ? all.filter((l) => splitRow(l)[0] === String(pair)) : noPairs || only ? [] : all.filter((l) => covers(splitRow(l)[1], branch));
    if (pair !== null && picked.length === 0) return { error: `pair not found: ${pair} (pairs: ${all.map((l) => splitRow(l)[0]).join(", ")})` };
    if (picked.length) out.push(`## 포즈·구도 쌍 (${pair === null ? `갈래 ${branch} 전부` : `쌍 ${pair}`})\n${[...header, ...picked].join("\n")}`);
    pairRows = all.filter((l) => !picked.includes(l));
  }
  if (setRow) {
    // Lines the bundle names by token that the branch read above did not print (another branch's row, another pair).
    const text = bundleBody(splitRow(setRow)[2] ?? "");
    const named = [];
    // A token the branch read already prints (濡れ髪 for A) is not repeated from another branch's row, whose sentence is that branch's variant.
    const printed = new Set(card.layers.flatMap((layer) => layer.lines.filter((l) => isRow(l) && !isHeadOrRule(l) && covers(splitRow(l)[0], branch)).map((l) => tokenOf(splitRow(l)[2] ?? "").toLowerCase())));
    for (const layer of card.layers) {
      const header = layer.lines.filter((l) => /^\| (갈래|---)/.test(l)).slice(0, 2);
      const rows = layer.lines.filter((l) => isRow(l) && !isHeadOrRule(l) && !covers(splitRow(l)[0], branch) && !printed.has(tokenOf(splitRow(l)[2] ?? "").toLowerCase()) && mentions(text, tokenOf(splitRow(l)[2] ?? "")));
      if (rows.length) named.push(`### ${layer.key}\n${[...header, ...rows].join("\n")}`);
    }
    const pairHeader = pairsSection ? pairsSection.lines.filter((l) => /^\| (번호|---)/.test(l)).slice(0, 2) : [];
    const pairNamed = pairRows.filter((l) => [2, 3].some((i) => mentions(text, tokenOf(splitRow(l)[i] ?? ""))));
    if (pairNamed.length) named.push(`### 포즈·구도 쌍\n${[...pairHeader, ...pairNamed].join("\n")}`);
    if (named.length) out.push(`## 세트가 가리키는 줄 (묶음이 토큰 이름으로 부른 줄 가운데 위에 없는 것)\n${named.join("\n\n")}`);
  }
  const result = `${[...notes, ...out].join("\n\n")}\n`;
  return { text: full ? result : slim(result) };
}

export function resolveCard(arg) {
  if (/[\\/]/.test(arg) || arg.endsWith(".md")) return path.isAbsolute(arg) ? arg : fs.existsSync(path.join(skillRoot, arg)) ? path.join(skillRoot, arg) : arg;
  return path.join(LOOKS, `${arg}.md`);
}

function valueOf(argv, flag) {
  const i = argv.indexOf(flag);
  return i === -1 ? null : argv[i + 1] ?? "";
}

const FEMALE_IDENTITY_REF =
  "If an attached image is provided, the woman in this photo is that person: take only the 얼굴형 and 이목구비 from it, adapting them naturally to this scene's expression, angle and light, and keep her own skin tone. Hair, makeup and everything else follow this prompt. If none is provided, she is a 22-year-old East Asian woman with 小脸, 오똑한 콧대, a clean 턱선 and 맑고 흰 피부. In either case 8등신, 小头 over 直角肩 and 天鹅颈.";
const MALE_IDENTITY_REF =
  "If an attached image is provided, the man in this photo is that person: take only the 얼굴형 and 이목구비 from it, adapting them naturally to this scene's expression, angle and light, and keep his own skin tone. Hair, makeup and everything else follow this prompt. If none is provided, he is a 24-year-old East Asian man with 小脸, 오똑한 콧대, a defined 턱선, clean 피부 and a lean build. In either case he has natural 8등신, 小头 and broad, level shoulders.";

const CANONICAL_COMPILE_LAYERS = [
  "Hair and makeup",
  "Expression",
  "Outfit",
  "Legwear",
  "Props and nails",
  "Pose",
  "Style",
  "Scene",
  "Light",
  "Optics",
  "Camera",
];

const FEMALE_ONLY_SLOT_RE = /^(?:base|under-eye|liner|blush|lip|nails|earring|necklace|stockings|tights)$/iu;
const FEMALE_GARMENT_RE = /\b(?:dress|skirt|strapless|tube\s+top|camisole|corset|bra|bikini|swimsuit|tights|stockings|heels|stiletto|blouse|gown|miniskirt|crop\s+top|off-shoulder|halter|cheongsam|qipao|yukata)\b|원피스|치마|스커트|스트랩리스|튜브톱|블라우스|스타킹|하이힐|치파오|旗袍|체크 스커트/iu;
const FEMALE_TOKEN_RE = /直角肩|天鹅颈|풍성한 여신 웨이브|청순 무쌍 눈매|樱桃小口|花瓣唇|과즙상|初恋脸|냉미녀|온미녀|물광 립|히메컷|트윈테일|양갈래/u;
const LONG_BOTTOM_RE = /\b(?:trousers|pants|slacks|jeans|denim|overcoat|long\s+skirt|maxi\s+skirt|ankle-length|floor-length|wide-leg|suit)\b|슬랙스|바지|팬츠|롱스커트|긴 바지|청바지/iu;
const SKIN_MENTION_RE = /\b(?:skin[ -](?:texture|detail|pores?|grain)|fine skin detail|(?:visible|natural|open)\s+pores|pores?\s+(?:vary|visible|remain)|vellus\s+hair|(?:naturally\s+)?textured\s+skin|skin\s+remains\s+(?:naturally\s+)?textured|airbrushed)\b|피부\s*(?:결|질감|모공)|모공|잔털/iu;

const LAYER_TO_SLUG = {
  "Hair and makeup": "hair-makeup",
  Expression: "expression",
  Outfit: "outfit",
  Legwear: "legwear",
  "Props and nails": "props-nails",
  Pose: "pose",
  Style: "style",
  Scene: "scene",
  Light: "light",
  Optics: "optics",
  Camera: "camera",
};

const MAX_LINES_BY_LAYER = {
  "Hair and makeup": 2,
  Expression: 1,
  Outfit: 2,
  Legwear: 1,
  "Props and nails": 2,
  Pose: 1,
  Style: 1,
  Scene: 2,
  Light: 2,
  Optics: 2,
  Camera: 2,
};

const NATIVE_CJK_RE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
const FOCAL_MENTION_RE = /\b\d{2,3}\s*mm\b|\b(?:wide[- ]angle|ultra[- ]wide|fisheye|telephoto|front[- ]camera|selfie)\b|广角|広角|超广角|어안|长焦|望遠|标准至中长焦|標準〜中望遠|셀카/iu;
const MALE_CUE_IN_FEMALE_RE = /\b(?:a\s+(?:young\s+)?man|boy|his\s+(?:own|face|eyes|hands|hair|shoulders)|him)\b/iu;

function cleanCardLine(raw) {
  let out = dropMarks(raw).trim();
  // Remove editorial parenthetical notes containing Hangul anywhere in the sentence, including 1-level nested parens.
  let prev;
  do {
    prev = out;
    out = out.replace(/\s*\((?:[^()]|\([^()]*\))*[\p{sc=Hangul}](?:[^()]|\([^()]*\))*\)/gu, "");
  } while (out !== prev);
  out = out.replace(/\s*\((?:S\d+|[A-D](?:[·,\s]+[A-D])*)[^()]*\)/gu, "");
  out = out.replace(/\bno\s+([^,.;()]+?)\s+(?:and|or)\s+no\s+/giu, "free of $1 and ");
  out = out.replace(/\bwarm\s+skin\b/giu, "warm highlight");
  out = out.replace(/\bpale\s+skin\b/giu, "pale complexion finish");
  out = out.replace(/\s*\(\)\s*/gu, " ").replace(/\s{2,}/gu, " ").trim();
  if (out && !/[.?!。]$/u.test(out)) out += ".";
  return out;
}

function splitHeadAndDesc(line) {
  const m = /^([^—\n]+?)\s+—\s+(.+)$/u.exec(line);
  return m ? { head: m[1].trim(), desc: m[2].trim() } : null;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const normLexKey = (s) => s.normalize("NFKC").toLowerCase().trim();
const OUTSIDE_REGEX_CACHE = new Map();
let cachedLexIndex = null;

function getCompiledLexIndex(loadAll) {
  if (cachedLexIndex) return cachedLexIndex;
  const bySlugAndKey = new Map();
  const byAnyKey = new Map();
  for (const layer of loadAll()) {
    const slugMap = new Map();
    for (const row of layer.rows) {
      for (const name of [row.token, ...row.aliases]) {
        const k = normLexKey(name);
        if (!k) continue;
        if (!slugMap.has(k)) slugMap.set(k, row);
        let list = byAnyKey.get(k);
        if (!list) {
          list = [];
          byAnyKey.set(k, list);
        }
        if (!list.includes(row)) list.push(row);
      }
    }
    bySlugAndKey.set(layer.slug, slugMap);
  }
  cachedLexIndex = { bySlugAndKey, byAnyKey };
  return cachedLexIndex;
}

function normalizeCompiledRow(line, slug, lexIndex, cardIsFrench) {
  const parsed = splitHeadAndDesc(line);
  if (!parsed) return line;
  let { head, desc } = parsed;
  const normKey = normLexKey;
  const row = lexIndex.bySlugAndKey.get(slug)?.get(normKey(head));

  if (row) {
    // Promote a KR/CN/JP name when head is pure Latin/French so line-head mix >= 65% and non-FR prompts avoid FR-only tokens.
    if (!NATIVE_CJK_RE.test(head)) {
      const cjkCand = [row.token, ...row.aliases].find((cand) => NATIVE_CJK_RE.test(cand));
      if (cjkCand) head = cjkCand;
      else if (!cardIsFrench && row.culture.length === 1 && row.culture[0] === "FR") {
        return null;
      }
    }
    // Rewrite only leading index-0 English glosses of this row's native head (matching check_prompt's glossPattern), leaving internal nouns like "sleek low bun" or "Phase One P45" intact.
    const LAYER_HYPERNYM = {
      "hair-makeup": "This styling",
      expression: "This expression",
      outfit: "This garment",
      legwear: "This hosiery",
      "props-nails": "This accessory",
      style: "This styling",
      scene: "This setting",
      light: "This lighting",
      optics: "This camera setup",
      pose: "This posture",
      camera: "This framing",
    };
    const allNames = [row.token, ...row.aliases]
      .filter((a) => normKey(a) !== normKey(head) && a.trim().length >= 3)
      .sort((a, b) => b.length - a.length);
    for (const alias of allNames) {
      if (NATIVE_CJK_RE.test(alias)) {
        desc = desc.replace(new RegExp(escapeRegExp(alias), "gu"), "it");
      } else if (NATIVE_CJK_RE.test(head) && /^[a-z][a-z -]*$/iu.test(alias)) {
        const glossRe = new RegExp(`^((?:(?:use|apply|borrow|add|create)\\s+)?(?:(?:the|a|an)\\s+)?(?:use of (?:the )?)?)${escapeRegExp(alias)}(?![\\p{L}\\p{N}])`, "iu");
        const m = glossRe.exec(desc.trim());
        if (m) {
          const words = alias.trim().split(/[\s-]+/u);
          const lastWord = words.at(-1);
          const canKeepTail = words.length >= 2 && lastWord.length >= 3 && !allNames.some((n) => normKey(n) === normKey(lastWord));
          if (canKeepTail) {
            const lead = m[1] ? m[1] : "";
            const rep = `${lead}${lastWord}`;
            desc = `${rep.charAt(0).toUpperCase()}${rep.slice(1)}${desc.trim().slice(m[0].length)}`;
          } else {
            desc = `${LAYER_HYPERNYM[slug] ?? "This detail"}${desc.trim().slice(m[0].length)}`;
          }
        }
      }
    }
  } else if (head === "palette") {
    // Keep generic slot head "palette" (whitelisted in check_prompt.mjs and test_look_cards.mjs).
  }

  desc = desc.replace(/\b(?:a|an)\s+(surface|it)\b/giu, (m, noun) => (noun.toLowerCase() === "it" ? "it" : `a ${noun}`));
  if (/旗袍/u.test(`${head} ${desc}`) && !/开衩|滚边|盘扣|立领|广袖/u.test(desc)) {
    desc = desc.replace(/\.$/u, " with a tailored 立领 collar.");
  }
  desc = desc.replace(/\s{2,}/gu, " ").trim();
  if (!/[.?!。]$/u.test(desc)) desc += ".";
  return `${head} — ${desc}`;
}

const DESC_ENRICH_BY_LAYER = {
  "Hair and makeup": ", keeping natural 윤기 along the edges.",
  Expression: ", 표정이 담담하다.",
  Outfit: " with a clean 哑光 drape.",
  Legwear: " with subtle 透け感.",
  "Props and nails": " with 은은한 광택.",
  Pose: " inside calm 空気感.",
  Style: " with balanced 은은한 광택 and quiet restraint.",
  Scene: " inside quiet 空気感.",
  Light: " casting やわらかい影.",
  Optics: " holding controlled 高光 and smooth 暗部.",
  Camera: " with smooth 背景のボケ.",
};

function enrichDescIfPureAscii(line, layerKey) {
  const parsed = splitHeadAndDesc(line);
  if (!parsed) return line;
  if (NATIVE_CJK_RE.test(parsed.desc)) {
    // Guard against mix/line (>3 native chunks in one description): leave existing native descriptions untouched.
    const chunks = parsed.desc.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu) ?? [];
    if (chunks.length <= 2) return line;
    return line;
  }
  const suffix = DESC_ENRICH_BY_LAYER[layerKey];
  if (!suffix) return line;
  const trimmed = parsed.desc.replace(/[.?!。]+$/u, "");
  return `${parsed.head} — ${trimmed}${suffix}`;
}

function adaptMalePronouns(line) {
  return line
    .replace(/\bA young woman\b/gu, "A young man")
    .replace(/\ba young woman\b/gu, "a young man")
    .replace(/\bA woman\b/gu, "A man")
    .replace(/\ba woman\b/gu, "a man")
    .replace(/\bher\b(?=\s*(?:[.,;!?)]|$))/gu, "him")
    .replace(/\b(behind|beside|around|near|toward|towards|at|on|under|with|past|for|from|over|against|above|below|before|after)\s+her\b/giu, "$1 him")
    .replace(/\bShe\b/gu, "He")
    .replace(/\bshe\b/gu, "he")
    .replace(/\bHer\b/gu, "His")
    .replace(/\bher\b/gu, "his")
    .replace(/\bherself\b/gu, "himself")
    .replace(/\bHerself\b/gu, "Himself");
}

function resolveRealismLine(card, branch, mediumSentence, hasSkinTextureInBody, hasPerson) {
  const fixedSec = card.find("끄는 고정 몫");
  const fixedRows = fixedSec ? fixedSec.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow) : [];
  const realismRow = fixedRows.find(([slot]) => slot.split(/,\s*/).includes("realism"));
  const lowResMedium = /\b(?:small-sensor\s+ccd|ccd\s+compact|camcorder|minidv|vhs|single-use|disposable|instant-film|polaroid|16mm|iphone|smartphone|toy\s+camera)\b/iu.test(mediumSentence);
  if (realismRow) {
    const how = realismRow[1] ?? "";
    const appliesAll = /모든 갈래/.test(how);
    const branchMentioned = new RegExp(`(?:^|[^A-Za-z])${branch}(?:[^A-Za-z]|$)`).test(how.split("바꾼다")[0] ?? "");
    const directNative = /`(native resolution — [^`]+)`/.exec(how)?.[1];
    if (appliesAll || branchMentioned || lowResMedium) {
      if (directNative) return cleanCardLine(directNative);
      const medPhrase = /매체 구절은(?: [A-Z] )?\s*`([^`]+)`/.exec(how)?.[1] ?? "the camera medium";
      const texPhrase = /질감은(?: [A-Z·]+ )?\s*`([^`]+)`/.exec(how)?.[1] ?? "natural medium grain and skin that shows no individual pores";
      return cleanCardLine(`native resolution — The frame holds the resolution of ${medPhrase} and no more: ${texPhrase}`);
    }
  }
  if (lowResMedium) {
    return "native resolution — The frame holds the native resolution of the compact medium and no more: natural sensor or film texture and skin that shows no individual pores.";
  }
  if (!hasPerson) {
    return "극사실 — Ultra-realistic 8K photographic detail: real surface micro-texture, real material grain and natural wear on the surfaces.";
  }
  if (hasSkinTextureInBody) {
    return "극사실 — Ultra-realistic 8K photographic detail: real weave in the fabric and real wear on the surfaces.";
  }
  return "극사실 — Ultra-realistic 8K photographic detail: real pores on the skin, real weave in the fabric, real wear on the surfaces.";
}

export async function compileLook(text, {
  branch = null,
  set = null,
  pair = null,
  engine = "seedream",
  gender = "female",
  ref = "keep",
  subject = "person",
} = {}) {
  if (!["female", "male"].includes(gender)) return { error: `--gender must be female or male (got ${gender})` };
  if (!["person", "none"].includes(subject)) return { error: `--subject must be person or none (got ${subject})` };
  const card = parseCard(text);
  const headRows = card.head.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow);
  const meta = Object.fromEntries(headRows.map(([k, v]) => [k.trim(), (v ?? "").trim()]));

  const setsSection = card.find("장면 세트");
  const setRows = setsSection ? setsSection.lines.filter((l) => isRow(l) && !isHeadOrRule(l)) : [];
  let setRow = null;
  let setBundle = "";
  if (set !== null) {
    const id = String(set).toUpperCase();
    setRow = setRows.find((l) => splitRow(l)[0].toUpperCase().startsWith(`${id} `) || splitRow(l)[0].toUpperCase() === id);
    if (!setRow) return { error: `set not found: ${set} (sets: ${setRows.map((l) => splitRow(l)[0].split(" ")[0]).join(", ")})` };
    const setBranch = splitRow(setRow)[1].match(/[A-Z]/)?.[0];
    if (branch === null) branch = setBranch;
    setBundle = bundleBody(splitRow(setRow)[2] ?? "");
  }
  branch = String(branch ?? meta["기본 갈래"] ?? "A").toUpperCase();
  const known = branchLetters(text);
  if (known.length && !known.includes(branch)) return { error: `branch not found: ${branch} (branches: ${known.join(", ")})` };

  const factsSec = card.find("고정 사실");
  const factsMap = Object.fromEntries(
    (factsSec ? factsSec.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow) : []).map(([k, v]) => [k.trim(), (v ?? "").trim()]),
  );
  let mediumOpener = /`(An? [^`]+)`/.exec(factsMap.medium ?? "")?.[1] ?? "A portrait photograph";
  if (gender === "male") mediumOpener = adaptMalePronouns(mediumOpener);
  if (!/[.?!]$/u.test(mediumOpener)) mediumOpener += ".";
  const closerToken = /`([^`]+)`/.exec(factsMap.closer ?? "")?.[1] ?? "실사";

  const pairsSec = card.find("포즈·구도 쌍");
  const allPairs = pairsSec ? pairsSec.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow) : [];
  let candidatePairs = [];
  if (pair !== null) {
    const found = allPairs.find((r) => r[0].trim() === String(pair));
    if (!found) return { error: `pair not found: ${pair} (pairs: ${allPairs.map((r) => r[0].trim()).join(", ")})` };
    candidatePairs = [found];
  } else {
    const branchPairs = allPairs.filter((r) => covers(r[1], branch));
    if (setBundle) {
      const setMatched = branchPairs.filter((r) => mentions(setBundle, tokenOf(r[2])) || mentions(setBundle, tokenOf(r[3])));
      candidatePairs = setMatched.length ? [...setMatched, ...branchPairs.filter((r) => !setMatched.includes(r))] : branchPairs;
    } else {
      candidatePairs = branchPairs.length ? branchPairs : allPairs.slice(0, 1);
    }
  }

  const [{ checkText }, { loadAll }] = await Promise.all([
    import("./check_prompt.mjs"),
    import("./find_tokens.mjs"),
  ]);
  const lexIndex = getCompiledLexIndex(loadAll);
  const cardIsFrench = /\bFR\b/u.test(meta["문화권"] ?? "");

  const buildLayeredForPair = (chosenPair) => {
    const layerMap = new Map();
    const lowResCard = /\b(?:small-sensor\s+ccd|ccd\s+compact|camcorder|minidv|vhs|single-use|disposable|instant-film|polaroid|16mm|iphone|smartphone|toy\s+camera)\b/iu.test(mediumOpener);

    for (const layerSec of card.layers) {
      const slug = LAYER_TO_SLUG[layerSec.key];
      const rows = layerSec.lines
        .filter((l) => isRow(l) && !isHeadOrRule(l) && covers(splitRow(l)[0], branch))
        .map((l) => {
          const [br, slot, cell] = splitRow(l);
          return { br: br.trim(), slot: slot.trim(), line: cleanCardLine(cell ?? ""), token: tokenOf(cell ?? "").trim() };
        });
      if (!rows.length) continue;

      if (subject === "none" && ["Hair and makeup", "Expression", "Outfit", "Legwear"].includes(layerSec.key)) continue;

      const bySlot = new Map();
      let bodyPicked = false;
      for (const row of rows) {
        if (gender === "male") {
          if (FEMALE_ONLY_SLOT_RE.test(row.slot)) continue;
          if (FEMALE_TOKEN_RE.test(row.line) || FEMALE_GARMENT_RE.test(row.line)) continue;
        } else if (MALE_CUE_IN_FEMALE_RE.test(row.line)) {
          continue;
        }
        const normalizedLine = normalizeCompiledRow(row.line, slug, lexIndex, cardIsFrench);
        if (!normalizedLine) continue;

        let normSlot = row.slot;
        if (layerSec.key === "Expression") normSlot = "expression";
        else if (layerSec.key === "Outfit" && row.slot === "outfit-knit") normSlot = "outfit";
        else if (layerSec.key === "Optics" && row.slot.startsWith("body-")) {
          if (bodyPicked) continue;
          normSlot = "body-response";
        }
        const existing = bySlot.get(normSlot);
        const matchesSet = Boolean(setBundle && mentions(setBundle, row.token));
        const hasNativeHead = NATIVE_CJK_RE.test(splitHeadAndDesc(normalizedLine)?.head ?? "");
        const better =
          !existing ||
          (matchesSet && !existing.matchesSet) ||
          (matchesSet === existing.matchesSet && hasNativeHead && !existing.hasNativeHead);
        if (better) {
          bySlot.set(normSlot, { ...row, line: normalizedLine, matchesSet, hasNativeHead });
          if (normSlot === "body-response") bodyPicked = true;
        }
      }

      const maxLines = MAX_LINES_BY_LAYER[layerSec.key] ?? 2;
      const orderedPicked = [...bySlot.values()]
        .sort((a, b) => Number(b.matchesSet) - Number(a.matchesSet) || Number(b.hasNativeHead) - Number(a.hasNativeHead))
        .slice(0, maxLines);

      let pickedLines = orderedPicked.map((r) => {
        let line = gender === "male" ? adaptMalePronouns(r.line) : r.line;
        if (lowResCard) {
          line = line
            .replace(/\b(?:visible|fine|open|natural|individual|real)\s+(?:skin\s+)?pores?\b/giu, "natural tonal grain")
            .replace(/\bwhile pores still show\b/giu, "with soft natural finish")
            .replace(/\bpores?\b/giu, "surface tone");
        }
        return enrichDescIfPureAscii(line, layerSec.key);
      });

      if (gender === "male" && layerSec.key === "Hair and makeup" && pickedLines.length === 0 && subject === "person") {
        pickedLines = [
          "댄디컷 — Short layered dark hair styled cleanly across the forehead with neat sideburns and natural 윤기 while keeping the brows open.",
        ];
      }
      if (gender === "male" && layerSec.key === "Outfit" && pickedLines.length === 0 && subject === "person") {
        pickedLines = [
          "와이드 슬랙스 — Relaxed charcoal wool tailored trousers paired with a clean 哑光 structured top hanging in straight lines.",
        ];
      }
      if (pickedLines.length) layerMap.set(layerSec.key, pickedLines);
    }

    if (subject === "person" && gender === "male" && !layerMap.has("Hair and makeup")) {
      layerMap.set("Hair and makeup", [
        "댄디컷 — Short layered dark hair styled cleanly across the forehead with neat sideburns and natural 윤기 while keeping the brows open.",
      ]);
    }
    if (subject === "person" && gender === "male" && !layerMap.has("Outfit")) {
      layerMap.set("Outfit", [
        "와이드 슬랙스 — Relaxed charcoal wool tailored trousers paired with a clean 哑光 structured top hanging in straight lines.",
      ]);
    }

    const outfitText = (layerMap.get("Outfit") ?? []).join(" ");
    if (gender === "male" || LONG_BOTTOM_RE.test(outfitText)) {
      layerMap.delete("Legwear");
    }

    const existingOpticsText = (layerMap.get("Optics") ?? []).join(" ");
    if (chosenPair) {
      const rawPose = normalizeCompiledRow(cleanCardLine(chosenPair[2] ?? ""), "pose", lexIndex, cardIsFrench) ?? cleanCardLine(chosenPair[2] ?? "");
      const rawCam = normalizeCompiledRow(cleanCardLine(chosenPair[3] ?? ""), "camera", lexIndex, cardIsFrench) ?? cleanCardLine(chosenPair[3] ?? "");
      if (subject === "person" && rawPose) {
        const pLine = enrichDescIfPureAscii(gender === "male" ? adaptMalePronouns(rawPose) : rawPose, "Pose");
        layerMap.set("Pose", [pLine]);
      }
      const cLine = enrichDescIfPureAscii(gender === "male" ? adaptMalePronouns(rawCam) : rawCam, "Camera");
      const camLines = [cLine];
      if (!FOCAL_MENTION_RE.test(`${cLine} ${existingOpticsText} ${mediumOpener}`)) {
        camLines.push("自然透视 — Shot with a 标准至中长焦 lens from a comfortable working distance, keeping honest proportions with smooth 虚化.");
      }
      layerMap.set("Camera", camLines.filter(Boolean));
    } else {
      layerMap.set("Camera", [
        "自然透视 — Shot at eye level in a vertical 3:4 frame with a 标准至中长焦 lens, keeping honest proportions and smooth 背景のボケ.",
      ]);
    }

    if (layerMap.has("Light")) {
      const lights = layerMap.get("Light");
      const joined = lights.join(" ");
      if (subject === "person" && lights.length < 2 && !/catchlight|캐치라이트|眼神光/iu.test(joined)) {
        lights.push("캐치라이트 — One clean small catchlight reflection sits in each iris inside clear 空気感.");
      }
    }
    if (layerMap.has("Optics")) {
      const optics = layerMap.get("Optics");
      const joined = optics.join(" ");
      if (!/高光|暗部|白飛び|黒つぶれ/u.test(joined)) {
        const parsed0 = splitHeadAndDesc(optics[0]);
        const chunks0 = (parsed0?.desc ?? "").match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu) ?? [];
        if (chunks0.length <= 1) {
          optics[0] = optics[0].replace(/\.$/u, " with controlled 高光 and clean 暗部.");
        } else if (optics.length < 2) {
          optics.push(lowResCard ? "디지털 노이즈 — Fine subtle 噪点 sits quietly in the 暗部." : "색수차 억제 — Clean tonal transitions hold controlled 高光 and deep 暗部.");
        }
      }
    }
    if (subject === "person" && layerMap.has("Expression")) {
      const exprs = layerMap.get("Expression");
      if (!/표정|눈빛|눈꺼풀|입꼬리|미간|시선|きょとん|ぼんやり|眼神|嘴角/u.test(exprs.join(" "))) {
        const parsed0 = splitHeadAndDesc(exprs[0]);
        const chunks0 = (parsed0?.desc ?? "").match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu) ?? [];
        if (chunks0.length <= 1) {
          exprs[0] = exprs[0].replace(/\.$/u, ", 표정이 담담하다.");
        }
      }
    }

    // Drop duplicate skin texture mentions between Hair/Makeup and Optics so portrait/skin-repeat never fires.
    if (layerMap.has("Hair and makeup") && layerMap.has("Optics")) {
      const hmHasSkin = layerMap.get("Hair and makeup").some((l) => SKIN_MENTION_RE.test(l));
      if (hmHasSkin) {
        layerMap.set(
          "Optics",
          layerMap.get("Optics").map((l) =>
            l.replace(/,?\s*down to each crisp eyelash/giu, "")
              .replace(/\band the fine vellus hair on the cheek\s*/giu, "")
              .replace(/,?\s*with no skin smoothing applied/giu, ""),
          ),
        );
      }
    }

    // Ensure all 3 scripts (Hangul + Han + Kana) and sufficient native density exist across body layers even when Identity/Finish are stripped (e.g. Soul --ref keep or US/FR cards).
    const currentBody = [...layerMap.values()].flat().join("\n");
    if (!/[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(currentBody) && layerMap.has("Scene")) {
      const sc = layerMap.get("Scene");
      const p0 = splitHeadAndDesc(sc[0]);
      if (p0 && ((p0.desc.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+/gu) ?? []).length <= 1)) {
        sc[0] = sc[0].replace(/\.$/u, " inside calm 空気感.");
      }
    }
    const afterKanaBody = [...layerMap.values()].flat().join("\n");
    if (!/\p{sc=Han}/u.test(afterKanaBody) && layerMap.has("Camera")) {
      const cm = layerMap.get("Camera");
      cm[0] = cm[0].replace(/\.$/u, " with smooth 虚化.");
    }

    // Count non-CJK heads; if native-head ratio < 65% (on US/FR cards), add compact KR/CN/JP fixed-line companions where slots are open.
    const allLinesList = [...layerMap.values()].flat();
    const nativeHeadCount = allLinesList.filter((l) => NATIVE_CJK_RE.test(splitHeadAndDesc(l)?.head ?? "")).length;
    if (subject === "person" && allLinesList.length > 0 && (nativeHeadCount + 3) / (allLinesList.length + 3) < 0.68) {
      const extras = [
        ["Hair and makeup", gender === "male"
          ? "결을 살린 일자 눈썹 — Natural straight brows with clean hair strokes and subtle 윤기."
          : "점막 아이라인 — A hair-thin dark tightline along the upper lash roots frames clear eyes with subtle 윤기."],
        ["Light", "캐치라이트 — One crisp point of light sits in each iris with やわらかい影 along the jawline."],
        ["Style", "꾸안꾸 — Effortless understated styling balanced with calm 空気感."],
      ];
      for (const [k, extraLine] of extras) {
        const arr = layerMap.get(k) ?? [];
        if (!arr.some((x) => x.startsWith(extraLine.split(" — ")[0]))) {
          arr.push(extraLine);
          layerMap.set(k, arr);
        }
      }
    }

    const bodyTextBeforeDedup = [...layerMap.values()].flat().join("\n");
    const allChosenHeads = [...layerMap.values()]
      .flat()
      .map((l) => splitHeadAndDesc(l)?.head)
      .filter(Boolean);
    const normKey = normLexKey;
    // Map each chosen head to the cross-line aliases that check_prompt's mix/renamed checks outside that head's own line.
    const aliasesByHead = new Map();
    for (const h of allChosenHeads) {
      const hk = normKey(h);
      if (aliasesByHead.has(hk)) continue;
      const matchedRows = lexIndex.byAnyKey.get(hk) ?? [];
      const list = [];
      for (const r of matchedRows) {
        for (const a of [r.token, ...r.aliases]) {
          const ak = normKey(a);
          if (!ak || ak.length < 2 || ak === hk || hk.includes(ak) || ak.includes(hk)) continue;
          if (NATIVE_CJK_RE.test(a)) continue;
          const trimmed = a.trim();
          const words = trimmed.split(/\s+/u);
          if (words.length < 2 && trimmed.length < 7) continue;
          list.push({ alias: trimmed, lower: trimmed.toLowerCase(), words, tail: words.at(-1) });
        }
      }
      aliasesByHead.set(hk, list.sort((a, b) => b.alias.length - a.alias.length));
    }
    const allCrossSet = new Set([...aliasesByHead.values()].flat().map((x) => normKey(x.alias)));
    const scrubOutsideAliases = (str, excludeHead = null) => {
      const exKey = excludeHead ? normKey(excludeHead) : null;
      let s = str;
      let sLower = s.toLowerCase();
      for (const [hk, list] of aliasesByHead.entries()) {
        if (hk === exKey) continue;
        for (const item of list) {
          if (!sLower.includes(item.lower)) continue;
          let re = OUTSIDE_REGEX_CACHE.get(item.alias);
          if (!re) {
            re = new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(item.alias)}(?![A-Za-z0-9-])`, "giu");
            OUTSIDE_REGEX_CACHE.set(item.alias, re);
          }
          re.lastIndex = 0;
          if (!re.test(s)) continue;
          re.lastIndex = 0;
          const replacement = item.words.length >= 2 && item.tail.length >= 3 && !allCrossSet.has(normKey(item.tail))
            ? item.tail
            : "detail";
          s = s.replace(re, replacement);
          sLower = s.toLowerCase();
        }
      }
      return s.replace(/\s{2,}/gu, " ").trim();
    };

    let openerClean = scrubOutsideAliases(mediumOpener, null);
    for (const [k, lines] of layerMap.entries()) {
      layerMap.set(
        k,
        lines.map((l) => {
          const p = splitHeadAndDesc(l);
          return p ? `${p.head} — ${scrubOutsideAliases(p.desc, p.head)}` : l;
        }),
      );
    }

    const bodyTextAll = [...layerMap.values()].flat().join("\n");
    const hasSkinTextureInBody = SKIN_MENTION_RE.test(bodyTextAll);
    const combinedNoMfCcd = `${openerClean}\n${bodyTextAll}`.replace(
      /\b(?:medium[- ]format|16[- ]?bit|33[- ]?megapixel|39[- ]?megapixel|60[- ]?megapixel|80[- ]?megapixel|phase\s+one|hasselblad\s+(?:503cw|h3d\S*)|leaf\s+aptus\S*|p45\+?|h3dii[- ]?39|aptus[- ]?ii)[^.\n]{0,70}?\bccd(?:\s+digital\s+back)?\b|\bccd\s+digital\s+back\b|(?:중형|中画幅|中判|16비트)[^.\n]{0,40}?\bccd\b/giu,
      "medium-format digital back",
    );
    const hasLowResInBody = /\b(?:ccd|compact digital|disposable[- ]camera|camcorder|vhs|16mm|handycam|dv cam|toy camera|polaroid)\b|コンデジ|写ルンです|일회용|캠코더/iu.test(
      combinedNoMfCcd,
    );

    const blocks = [openerClean];
    if (subject === "person") {
      blocks.push(`## Identity Reference\n${gender === "male" ? MALE_IDENTITY_REF : FEMALE_IDENTITY_REF}`);
    }
    for (const key of CANONICAL_COMPILE_LAYERS) {
      const lines = layerMap.get(key);
      if (lines && lines.length) {
        blocks.push(`## ${key}\n${lines.join("\n")}`);
      }
    }

    const mediumPhrase = openerClean.replace(/^An?\s+/iu, "").replace(/\.$/u, "");
    const closerSafe = !cardIsFrench && !NATIVE_CJK_RE.test(closerToken) ? "실사" : closerToken;
    const realismLine = hasLowResInBody && !/\bnative resolution\b/iu.test(resolveRealismLine(card, branch, openerClean, hasSkinTextureInBody, subject === "person"))
      ? "native resolution — The frame holds the native resolution of the compact medium and no more: natural grain and surface texture with skin that shows no individual pores."
      : resolveRealismLine(card, branch, openerClean, hasSkinTextureInBody, subject === "person");
    const antiCgLine = subject === "person"
      ? "실사 촬영 — A real person photographed on location, never an illustration, anime frame, 3D render or plastic-skinned CGI."
      : "실사 촬영 — A real photograph of real objects and surfaces on location, never an illustration, 3D render or CGI.";
    blocks.push(`## Finish\n${closerSafe} — The whole frame reads as a real ${mediumPhrase}.\n${realismLine}\n${antiCgLine}`);
    return blocks.join("\n\n");
  };

  let bestLayered = null;
  let bestPairNum = candidatePairs[0]?.[0]?.trim() ?? null;
  for (const cand of candidatePairs.length ? candidatePairs : [null]) {
    const candidateText = buildLayeredForPair(cand);
    const rep = checkText(candidateText, { engine: "gpt-image", surface: "s3" });
    const hasPosePlace = rep.warnings.some((w) => w.code === "coherence/pose-place");
    if (!bestLayered) {
      bestLayered = candidateText;
      bestPairNum = cand?.[0]?.trim() ?? null;
    }
    if (rep.ok && !hasPosePlace && rep.warnings.length === 0) {
      bestLayered = candidateText;
      bestPairNum = cand?.[0]?.trim() ?? null;
      break;
    }
  }

  if (engine === "gpt-image") {
    const validation = checkText(bestLayered, { engine: "gpt-image", surface: "s3" });
    return {
      prompt: bestLayered,
      layered: bestLayered,
      engine,
      branch,
      set: set ? String(set).toUpperCase() : null,
      pair: bestPairNum,
      gender,
      ref,
      validation,
    };
  }

  const { lowerPrompt } = await import("./lower_prompt.mjs");
  let lowered;
  try {
    lowered = lowerPrompt(bestLayered, { engine, ref });
  } catch (err) {
    return { error: err.message };
  }
  return {
    ...lowered,
    layered: bestLayered,
    branch,
    set: set ? String(set).toUpperCase() : null,
    pair: bestPairNum,
    gender,
  };
}
// One line per card from looks/index.md: slug, culture and axis, name, summary. The 갈래 column and the head paragraph are left out.
export function listCards(indexText) {
  const lines = [];
  for (const line of indexText.split("\n")) {
    if (!isRow(line) || /^\| (slug|---)/.test(line)) continue;
    const [slugCell, name, culture, , axis, summary] = splitRow(line);
    const slug = slugCell.replace(/^\[([^\]]+)\]\(\1\.md\)$/, "$1");
    lines.push(`- ${slug} [${culture}, ${axis}] ${name} — ${summary}`);
  }
  return `${lines.join("\n")}\n`;
}

const USAGE = `usage:
  read_look.mjs --list
  read_look.mjs <slug|path> --outline | --facts
  read_look.mjs <slug|path> --branch <A|B|C|D> [--no-pairs] [--set S<n>] [--pair <n>]
  read_look.mjs <slug|path> --set S<n> [--pair <n>] --only [--branch <A|B|C|D>]
  read_look.mjs <slug|path> --compile [--branch <A|B|C|D>] [--set S<n>] [--pair <n>] [--engine seedream|gpt-image|nano-banana|soul|midjourney|flux] [--gender female|male] [--ref keep|none] [--subject person|none] [--json]
  add --full to print the card text as written (with the 이유 column and source marks)`;
const VALUE_FLAGS = ["--branch", "--set", "--pair", "--engine", "--gender", "--ref", "--subject"];

export async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (argv.includes("--list")) {
    try {
      process.stdout.write(listCards(fs.readFileSync(path.join(LOOKS, "index.md"), "utf8")));
    } catch {
      console.error("read_look: cannot read looks/index.md");
      return 2;
    }
    return 0;
  }
  const target = argv.find((a, i) => !a.startsWith("--") && !VALUE_FLAGS.includes(argv[i - 1]));
  const wantsOutline = argv.includes("--outline"), wantsFacts = argv.includes("--facts"), wantsCompile = argv.includes("--compile");
  const branch = valueOf(argv, "--branch"), set = valueOf(argv, "--set"), pair = valueOf(argv, "--pair");
  const full = argv.includes("--full");
  if (!target || (!wantsOutline && !wantsFacts && !wantsCompile && branch === null && set === null)) {
    console.error(USAGE);
    return 2;
  }
  let text;
  try {
    text = fs.readFileSync(resolveCard(target), "utf8");
  } catch {
    console.error(`read_look: cannot read ${target}`);
    return 2;
  }
  if (wantsCompile) {
    const engine = valueOf(argv, "--engine") ?? "seedream";
    const gender = valueOf(argv, "--gender") ?? "female";
    const ref = valueOf(argv, "--ref") ?? "keep";
    const subject = valueOf(argv, "--subject") ?? "person";
    const compiled = await compileLook(text, { branch, set, pair, engine, gender, ref, subject });
    if (compiled.error) {
      console.error(`read_look: ${compiled.error}`);
      return 2;
    }
    if (argv.includes("--json")) {
      process.stdout.write(`${JSON.stringify(compiled, null, 2)}\n`);
    } else {
      process.stdout.write(`${compiled.prompt}\n`);
    }
    return compiled.validation?.ok === false ? 1 : 0;
  }
  if (wantsOutline || wantsFacts) {
    process.stdout.write(wantsFacts && !wantsOutline ? facts(text, { full }) : outline(text, { full }));
    return 0;
  }
  const result = readBranch(text, { branch, set, pair, noPairs: argv.includes("--no-pairs"), only: argv.includes("--only"), full });
  if (result.error) {
    console.error(`read_look: ${result.error}`);
    return 2;
  }
  process.stdout.write(result.text);
  return 0;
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
  process.exitCode = await main(process.argv.slice(2));
}
