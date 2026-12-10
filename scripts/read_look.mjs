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
import { resolveBodySpec } from "./body_spec.mjs";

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
  "If an attached image is provided, match only her 얼굴형, 이목구비, own skin tone to this scene's 표정, angle, light; 헤어, makeup follow this prompt. If none is provided, she is a 22-year-old East Asian woman, 小脸, 오똑한 콧대, 턱선, 맑고 흰 피부. In either case, 8등신, 小头, 直角肩, 天鹅颈.";
const MALE_IDENTITY_REF =
  "If an attached image is provided, match only his 얼굴형, 이목구비, own skin tone to this scene's 표정, angle, light; 헤어, makeup follow this prompt. If none is provided, he is a 24-year-old East Asian man, 小脸, 오똑한 콧대, 턱선, clean 피부. In either case, 8등신, 小头, level shoulders.";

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
const MALE_ONLY_TOKEN_RE = /남자\s*드레스\s*삭스|남자\s*웻\s*가르마|남자\s*장발\s*하프업|남자\s*히피펌|남자\s*꾸안꾸\s*톤업|남자\s*아이돌\s*음영\s*메이크업|조각미남|냉미남|온미남|청량미남|퇴폐미남/u;

const HARD_OR_EVEN_LIGHT_RE = /직격\s*플래시|직광\s*플래시|강한\s*그림자|direct\s+flash|on-camera\s+flash|built-in\s+flash|hot-shoe\s+flash|hard\s+(?:clear\s+)?(?:shadows?|daylight|light|sun)|sharp(?:-edged)?\s+shadows?|no\s+hard\s+shadows?|네거티브\s*필|negative\s+fill|bare\s+bulb|harsh|무영|shadowless/iu;
const DEEP_FOCUS_RE = /パンフォーカス|deep\s+focus|no\s+background\s+blur|focus-free|fixed-focus|single-use|disposable|everything\s+from\s+about\s+a\s+meter\s+outward|\bf\/(?:8|10|11|16)\b|초광각|ultra[- ]?wide/iu;
const MATTE_OR_MONO_RE = /哑光|\bmatte\b|무광|흑백|\bmonochrome\b|black-and-white|black\s+and\s+white|\btri-x\b|\bhp5\b|아크로스|\bacros\b/iu;
const INTENTIONAL_CA_RE = /색수차|chromatic\s+aberration|\bprism\b|프리즘|\bhalation\b|할레이션|헐레이션|红色光晕|빛번짐|퍼플\s*프린지|purple\s+fringing|colored\s+fringing/iu;
const STUDIO_CARD_RE = /\bstudio\b|\bbackdrop\b|\bseamless\b|\bcyclorama\b|스튜디오|무지\s*배경지|배경지|无缝背景纸/iu;

const PROTECTED_GEAR_OR_STOCK_RE = /\b(?:Kodak|Fujifilm|Fuji|Fujicolor|Fujichrome|Portra|Tri-X|T-Max|Ultramax|ColorPlus|Ektar|Ektachrome|Kodachrome|Vision3|CineStill|Ilford|HP5|FP4|Delta|XP2|Fomapan|Acros|Provia|Velvia|Astia|Superia|Natura|Eterna|Sensia|Fortia|Reala|Classic\s+Neg|Classic\s+Chrome|Agfa|Polaroid|SX-70|Instax|Holga|Lomography|Diana|Leica|Summicron|Summilux|Noctilux|Hasselblad|503CW|H3D\S*|X2D|907X|XPan|Rolleiflex|Rollei|Phase\s+One|P45\+?|IQ4|Leaf\s+Aptus\S*|Contax|Yashica|Olympus|Zuiko|Camedia|Stylus|mju\S*|Canon|Canonet|PowerShot|IXY|Speedlite|Nikon|Nikkor|Coolpix|Sony|Cyber-shot|Handycam|DCR-\S+|Pentax|Takumar|Optio|Mamiya|RB67|Minolta|Rokkor|DiMAGE|Ricoh|Caplio|Panasonic|Lumix|NV-DS9|Casio|Exilim|Konica|Hexar|Hexanon|Sanyo|Xacti|ARRI|Arriflex|Alexa|RED|Komodo|Bolex|Aaton|Ang[eé]nieux|Zeiss|Planar|Makro-Planar|Sonnar|Biogon|Distagon|Tessar|Super\s+Speed|Helios|Cooke|Black\s+Pro-Mist|iPhone|Utsurundesu|QuickSnap|FunSaver|EasyShare)\b/iu;
const PROTECTED_COMMON_NOUN_RE = /^(?:sky|street|hour|light|camera|film|frame|negative|print|lens|color|colour|portrait|snapshot|photograph|still|wave|noir|gold|\d{2,4}[a-z+-]*)$/iu;

function cleanCardLine(raw) {
  let out = dropMarks(raw).trim();
  // Remove editorial parenthetical notes containing Hangul anywhere in the sentence, including 1-level nested parens.
  let prev;
  do {
    prev = out;
    out = out.replace(/\s*\((?:[^()]|\([^()]*\))*[\p{sc=Hangul}](?:[^()]|\([^()]*\))*\)/gu, "");
  } while (out !== prev);
  out = out.replace(/\s*\((?:S\d+|[A-D](?:[·,\s]+[A-D])*|any other\b)[^()]*\)/giu, "");
  out = out.replace(/\bSoft subsurface scattering gives ([^.]+?) natural skin translucency\b/giu, "Natural skin translucency across $1");
  out = out.replace(/\bSoft subsurface scattering\b/gu, "Natural skin translucency");
  out = out.replace(/\bsoft subsurface scattering\b/giu, "natural skin translucency");
  out = out.replace(/\bsubsurface scattering\b/giu, "natural skin translucency");
  out = out.replace(/\b35mm\s+SLR\b/giu, "analog SLR");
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
const normMixKey = (s) => s.normalize("NFKC").toLowerCase().replace(/[\s\-\u00b7\u30fb]+/gu, "");
const OUTSIDE_REGEX_CACHE = new Map();
let cachedLexIndex = null;

function getCompiledLexIndex(loadAll) {
  if (cachedLexIndex) return cachedLexIndex;
  const bySlugAndKey = new Map();
  const byAnyKey = new Map();
  const byTokenMixKey = new Map();
  for (const layer of loadAll()) {
    const slugMap = new Map();
    for (const row of layer.rows) {
      const tmk = normMixKey(row.token);
      if (tmk) {
        let tList = byTokenMixKey.get(tmk);
        if (!tList) {
          tList = [];
          byTokenMixKey.set(tmk, tList);
        }
        tList.push(row);
      }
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
  cachedLexIndex = { bySlugAndKey, byAnyKey, byTokenMixKey };
  return cachedLexIndex;
}

function normalizeCompiledRow(line, slug, lexIndex, cardIsFrench, cardCulture = "") {
  const parsed = splitHeadAndDesc(line);
  if (!parsed) return line;
  let { head, desc } = parsed;
  const normKey = normLexKey;
  const row =
    lexIndex.bySlugAndKey.get(slug)?.get(normKey(head)) ??
    lexIndex.byTokenMixKey.get(normMixKey(head))?.[0];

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
    const allMatchingRows = [
      row,
      ...(lexIndex.byTokenMixKey.get(normMixKey(head)) ?? []).filter((r) => r !== row),
    ];
    const allNames = [...new Set(allMatchingRows.flatMap((r) => [r.token, ...r.aliases]))]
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
  const partReplacements = [
    [/\bwith a stand collar\b/iu, "with a tailored 立领", /立领/u],
    [/\bfrog buttons\b/iu, "盘扣", /盘扣/u],
    [/\bribbon tie\b/iu, "고름", /고름/u],
    [/\bwhite collar strip\b/iu, "동정", /동정/u],
    [/\bwide sash\b/iu, "帯", /帯/u],
    [/\blatticed sliding doors\b/iu, /\bJP\b/u.test(cardCulture) ? "障子" : "창살", /障子|창살/u],
    [/\bcurved eaves\b/iu, /\bCN\b/u.test(cardCulture) ? "飞檐" : "처마", /처마|飞檐/u],
  ];
  for (const [re, rep, guard] of partReplacements) {
    if (!guard.test(`${head} ${desc}`) && re.test(desc)) {
      desc = desc.replace(re, rep);
    }
  }
  if (/旗袍/u.test(`${head} ${desc}`) && !/开衩|滚边|盘扣|立领|广袖/u.test(desc)) {
    desc = desc.replace(/\.$/u, " with a tailored 立领.");
  }
  desc = desc.replace(/\s{2,}/gu, " ").trim();
  if (!/[.?!。]$/u.test(desc)) desc += ".";
  return `${head} — ${desc}`;
}

const SMILE_OR_PLAYFUL_RE =
  /\b(?:smile|smiling|laugh|laughter|grin|beam|joy|playful|wink|mischievous|cheerful)\b|미소|웃|하하|푸\s*리르/iu;
const GLOSSY_OR_METALLIC_RE =
  /\b(?:mirror(?:ed)?|gloss(?:y)?|shiny|satin|silk|wet|neon|sunglasses|eyeglass|lens(?:es)?|crystal|chrome|glazed|lacquer|patent)\b|墨镜|유약|광택/iu;

function pickEnrichCandidate(candidates, headKey, line, usedEnrichTokens) {
  const lineNorm = normMixKey(line);
  for (const cand of candidates) {
    const blocked = cand.tokens.some(
      (tok) => usedEnrichTokens.has(normMixKey(tok)) || normMixKey(tok) === headKey || lineNorm.includes(normMixKey(tok)),
    );
    if (!blocked) {
      for (const tok of cand.tokens) usedEnrichTokens.add(normMixKey(tok));
      return cand.suffix;
    }
  }
  for (const cand of candidates) {
    const headConflict = cand.tokens.some((tok) => normMixKey(tok) === headKey || lineNorm.includes(normMixKey(tok)));
    if (!headConflict) {
      for (const tok of cand.tokens) usedEnrichTokens.add(normMixKey(tok));
      return cand.suffix;
    }
  }
  return "";
}

function getEnrichSuffix(layerKey, ctx = {}, head = "", line = "", usedEnrichTokens = new Set()) {
  const headKey = normMixKey(head);
  const lineHasGloss =
    /\b(?:glossy|gloss|glassy|glazed|wet\s+sheen|dewy)\b|물광|水光/iu.test(line) || GLOSSY_OR_METALLIC_RE.test(line);
  const preferMatte = (ctx.isMatteOrMono || MATTE_OR_MONO_RE.test(line)) && !lineHasGloss;

  if (layerKey === "Hair and makeup") {
    const pool = preferMatte
      ? [
          { tokens: ["哑光"], suffix: ", clean 哑光 finish." },
          { tokens: ["질감"], suffix: ", natural 질감." },
          { tokens: ["투명감"], suffix: ", quiet 투명감." },
        ]
      : [
          { tokens: ["윤기"], suffix: ", natural 윤기." },
          { tokens: ["투명감"], suffix: ", soft 투명감." },
          { tokens: ["질감"], suffix: ", natural 질감." },
        ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Expression") {
    if (SMILE_OR_PLAYFUL_RE.test(line)) {
      const pool = [
        { tokens: ["눈웃음"], suffix: ", gentle 눈웃음." },
        { tokens: ["미소"], suffix: ", light 미소." },
        { tokens: ["눈빛"], suffix: ", bright 눈빛." },
      ];
      return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
    }
    const pool = [
      { tokens: ["표정이 담담하다"], suffix: ", 표정이 담담하다." },
      { tokens: ["눈빛"], suffix: ", steady 눈빛." },
      { tokens: ["시선"], suffix: ", quiet 시선." },
    ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Outfit") {
    const pool = lineHasGloss
      ? [
          { tokens: ["실루엣"], suffix: ", clean 실루엣." },
          { tokens: ["질감"], suffix: ", crisp fabric 질감." },
          ...(ctx.isMatteOrMono ? [] : [{ tokens: ["은은한 광택"], suffix: ", 은은한 광택." }]),
        ]
      : [
          { tokens: ["哑光"], suffix: ", 哑光 drape." },
          { tokens: ["실루엣"], suffix: ", tailored 실루엣." },
          { tokens: ["질감"], suffix: ", tactile 질감." },
        ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Legwear") {
    const pool = [
      { tokens: ["透け感"], suffix: ", subtle 透け感." },
      { tokens: ["질감"], suffix: ", fine knit 질감." },
    ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Props and nails") {
    const pool = preferMatte
      ? [
          { tokens: ["哑光"], suffix: ", quiet 哑光 surface." },
          { tokens: ["질감"], suffix: ", crisp 질감." },
          { tokens: ["선예도"], suffix: ", crisp 선예도." },
        ]
      : ctx.isMatteOrMono
        ? [
            { tokens: ["선예도"], suffix: ", crisp 선예도." },
            { tokens: ["질감"], suffix: ", fine 질감." },
          ]
        : [
            { tokens: ["은은한 광택"], suffix: ", 은은한 광택." },
            { tokens: ["질감"], suffix: ", fine 질감." },
            { tokens: ["선예도"], suffix: ", crisp 선예도." },
          ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Pose") {
    const pool = [
      { tokens: ["空気感"], suffix: ", calm 空気感." },
      { tokens: ["여백"], suffix: ", open 여백." },
      { tokens: ["분위기"], suffix: ", quiet 분위기." },
    ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Style") {
    const pool = preferMatte
      ? [
          { tokens: ["哑光", "空気感"], suffix: ", restrained 哑光 tone, 空気感." },
          { tokens: ["여백"], suffix: ", tonal 여백." },
          { tokens: ["분위기"], suffix: ", understated 분위기." },
        ]
      : [
          { tokens: ["은은한 광택"], suffix: ", balanced 은은한 광택." },
          { tokens: ["분위기"], suffix: ", editorial 분위기." },
          { tokens: ["여백"], suffix: ", calm 여백." },
        ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Scene") {
    const pool = [
      { tokens: ["空気感"], suffix: ", quiet 空気感." },
      { tokens: ["余白"], suffix: ", open 余白." },
      { tokens: ["여백"], suffix: ", calm 여백." },
      { tokens: ["분위기"], suffix: ", lived-in 분위기." },
    ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Light") {
    const pool =
      ctx.isHardOrEvenLight || HARD_OR_EVEN_LIGHT_RE.test(line)
        ? [
            { tokens: ["高光", "暗部"], suffix: ", clear 高光 and 暗部." },
            ...(ctx.isStudioCard ? [] : [{ tokens: ["자연광"], suffix: ", balanced 자연광." }]),
            { tokens: ["계조"], suffix: ", clean 계조." },
            { tokens: ["空气感"], suffix: ", clear 空気感." },
          ]
        : [
            { tokens: ["やわらかい影"], suffix: ", やわらかい影." },
            { tokens: ["柔光"], suffix: ", gentle 柔光." },
            ...(ctx.isStudioCard ? [] : [{ tokens: ["자연광"], suffix: ", calm 자연광." }]),
            { tokens: ["계조"], suffix: ", clean 계조." },
          ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Optics") {
    const pool = [
      { tokens: ["高光", "暗部"], suffix: ", controlled 高光, smooth 暗部." },
      { tokens: ["白飛び", "黒つぶれ"], suffix: ", no 白飛び or 黒つぶれ." },
      { tokens: ["선예도"], suffix: ", crisp 선예도." },
      { tokens: ["계조"], suffix: ", smooth 계조." },
    ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  if (layerKey === "Camera") {
    const lineHasBlur = /\b(?:blurred|bokeh|shallow|out of focus|soft\s+discs)\b|虚化|ボケ|아웃포커싱/iu.test(line);
    if ((ctx.isDeepFocus || DEEP_FOCUS_RE.test(line)) && !lineHasBlur) {
      const pool = [
        { tokens: ["パンフォーカス"], suffix: ", crisp パンフォーカス." },
        { tokens: ["大景深"], suffix: ", crisp 大景深." },
        { tokens: ["自然透视"], suffix: ", clean 自然透视." },
      ];
      return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
    }
    const pool = [
      { tokens: ["背景のボケ"], suffix: ", smooth 背景のボケ." },
      { tokens: ["虚化"], suffix: ", smooth 虚化." },
      { tokens: ["아웃포커싱"], suffix: ", gentle 아웃포커싱." },
    ];
    return pickEnrichCandidate(pool, headKey, line, usedEnrichTokens);
  }
  return "";
}

function enrichDescIfPureAscii(line, layerKey, ctx = {}, usedEnrichTokens = new Set()) {
  const parsed = splitHeadAndDesc(line);
  if (!parsed) return line;
  if (NATIVE_CJK_RE.test(parsed.desc)) return line;
  const suffix = getEnrichSuffix(layerKey, ctx, parsed.head, line, usedEnrichTokens);
  if (!suffix) return line;
  const trimmed = parsed.desc.replace(/[.?!。]+$/u, "");
  return `${parsed.head} — ${trimmed}${suffix}`;
}

const OBJECT_HER_FOLLOW_RE =
  "(?=\\s*(?:[.,;!?)]|$|\\b(?:and|or|but|while|as|so|who|which|that|all|just|slightly|pointed|looking|standing|sitting|leaning|holding|smiling|turning|watching|walking|reaching|facing|in|on|at|to|from|with|for|by|under|over|behind|beside|near|around|against|inside|outside|across|through|into|onto|toward|towards|past|above|below|before|after)\\b))";
const MALE_PREP_HER_RE = new RegExp(
  `\\b(behind|beside|around|near|toward|towards|at|on|under|with|past|for|from|over|against|above|below|before|after|between|through|across|into|onto|upon|about|of)\\s+her\\b${OBJECT_HER_FOLLOW_RE}`,
  "giu",
);
const MALE_VERB_HER_ADJ_RE = new RegExp(
  `\\b(drops?|puts?|places?|keeps?|leaves?|holds?|frames?|centers?|catches?|pulls?|pushes?|sets?)\\s+her\\s+(dead|pointed|sharp|clear|still|calm|warm|cool|dry|framed|lit|centered|off|slightly|just|right|straight|squarely|low|high)\\b`,
  "giu",
);

function adaptMalePronouns(line) {
  return line
    .replace(/\bA young woman\b/gu, "A young man")
    .replace(/\ba young woman\b/gu, "a young man")
    .replace(/\bA woman\b/gu, "A man")
    .replace(/\ba woman\b/gu, "a man")
    .replace(MALE_VERB_HER_ADJ_RE, "$1 him $2")
    .replace(/\bher\b(?=\s*(?:[.,;!?)]|$))/gu, "him")
    .replace(MALE_PREP_HER_RE, "$1 him")
    .replace(/\bShe\b/gu, "He")
    .replace(/\bshe\b/gu, "he")
    .replace(/\bHer\b/gu, "His")
    .replace(/\bher\b/gu, "his")
    .replace(/\bherself\b/gu, "himself")
    .replace(/\bHerself\b/gu, "Himself");
}

function ensureIndefiniteArticle(phrase) {
  const trimmed = String(phrase ?? "").trim();
  if (!trimmed || /^(?:an?|the)\b/iu.test(trimmed)) return trimmed;
  if (!/\b(?:camera|compact|camcorder|print|frame|negative|phone|handycam|body)\b$/iu.test(trimmed)) {
    return trimmed;
  }
  const needsAn = /^(?:(?:8|11|18)(?:\b|[- ])|[aeiou])/iu.test(trimmed) && !/^(?:uni|use|one|eu)/iu.test(trimmed);
  return `${needsAn ? "an" : "a"} ${trimmed}`;
}

function canonicalizeSlot(layerKey, rawSlot) {
  const slot = rawSlot.trim();
  if (layerKey === "Expression") return "expression";
  if (layerKey === "Pose") return "pose";
  if (layerKey === "Optics" && /^body-/iu.test(slot)) return "body-response";
  if (/^hair-/iu.test(slot)) return "hair";
  if (/^flash-/iu.test(slot)) return "flash";
  if (/^lip-/iu.test(slot)) return "lip";
  if (/^blush-/iu.test(slot)) return "blush";
  if (/^palette-/iu.test(slot)) return "palette";
  if (/^style-/iu.test(slot)) return "style";
  if (/^outfit-(?:dress|knit|alt)$/iu.test(slot)) return "outfit";
  if (/^face-light-/iu.test(slot)) return "face-light";
  if (/^catchlight-/iu.test(slot)) return "catchlight";
  if (/^stock-/iu.test(slot)) return "stock";
  if (/^tone-/iu.test(slot)) return "tone";
  return slot;
}

function extractPositiveFactsContext(factsMap, branch) {
  const chunks = [];
  for (const [k, raw] of Object.entries(factsMap)) {
    if (!raw || k === "closer") continue;
    const strippedOtherBranches = raw.replace(/\(([A-D](?:[·,\s]+[A-D])*)\b[^()]*\)/gu, (full, letters) =>
      (letters.match(/[A-D]/g) ?? []).includes(branch) ? full : " ",
    );
    for (const clause of strippedOtherBranches.split(/[.。\n]+/u)) {
      const c = clause.trim();
      if (!c) continue;
      if (/(?:아니다|없음|없다|않는다|쓰지\s*않는다|말하지\s*않는다)/u.test(c)) continue;
      chunks.push(c);
    }
  }
  return chunks.join(" ");
}

function resolveMediumOpener(factsMedium, branch) {
  const full = String(factsMedium ?? "");
  const beforeStandalone = full.split(/혼자 쓸 때/u)[0] ?? full;
  let opener =
    /`(An? [^`]+)`/.exec(beforeStandalone)?.[1] ??
    /`(An? [^`]+)`/.exec(full)?.[1] ??
    "A portrait photograph";

  if (!branch) return opener;

  // 1. Direct branch-specific full backticked opener (`An? ...`) before "혼자 쓸 때"
  const directRe = new RegExp(
    `(?:^|[^A-Za-z])(?:[A-D][·,\\s]*)*${branch}(?:[·,\\s]*[A-D])*(?:\\([^)]*\\))?\\s*(?:갈래)?(?:는|에서는)\\s*(?:[^\\n:]*?:\\s*)?\\x60(An? [^\\x60]+)\\x60`,
    "u",
  );
  const directMatch = directRe.exec(beforeStandalone);
  if (directMatch) {
    opener = directMatch[1].trim();
  } else {
    const parenBranchRe = new RegExp(`\\(${branch}\\s*갈래[^)]*\\)은[^\\x60\\n]*첫 줄 전체를\\s*\\x60(An? [^\\x60]+)\\x60`, "u");
    const parenMatch = parenBranchRe.exec(full);
    if (parenMatch) {
      opener = parenMatch[1].trim();
    } else {
      // 2. Ellipsis tail override (`…shot on ...` or `…Kodak ...`)
      const ellipsisRe = new RegExp(
        `(?:^|[^A-Za-z])(?:[A-D][·,\\s]*)*${branch}(?:[·,\\s]*[A-D])*\\s*(?:갈래)?(?:는|에서는)\\s*(?:반전 필름이라\\s*|흑백이면\\s*)?\\x60(?:…|\\.\\.\\.)\\s*([^\\x60]+)\\x60`,
        "u",
      );
      const ellipsisMatch = ellipsisRe.exec(full);
      if (ellipsisMatch) {
        const tail = ellipsisMatch[1].trim();
        if (/^shot\s+on\b/iu.test(tail) && /\bshot\s+on\b/iu.test(opener)) {
          opener = opener.replace(/\bshot\s+on\s+.+$/iu, tail);
        } else if (/^(?:Kodak|Fujifilm|Fuji|Ilford)\b/iu.test(tail) && /\b(?:Kodak|Fujifilm|Fuji|Ilford)\b/iu.test(opener)) {
          opener = opener.replace(/\b(?:Kodak|Fujifilm|Fuji|Ilford)\s+.+$/iu, tail);
        }
      }
    }
  }

  // 3. Branch-specific suffix ("B 갈래는 끝에 `in pure monochrome`을 붙인다")
  const appendRe = new RegExp(
    `(?:^|[^A-Za-z])${branch}\\s*(?:갈래)?는\\s*끝에\\s*\\x60([^\\x60]+)\\x60(?:을|를)\\s*붙인다`,
    "u",
  );
  const appendMatch = appendRe.exec(full);
  if (appendMatch && !opener.toLowerCase().includes(appendMatch[1].trim().toLowerCase())) {
    opener = `${opener} ${appendMatch[1].trim()}`;
  }

  // 4. Stock / medium phrase / decade branch overrides
  if (branch === "B" && /B\s*갈래[^`\n]*`(Kodak Gold 200)`/u.test(full)) {
    opener = opener.replace(/\bKodak Portra 400\b/gu, "Kodak Gold 200");
  }
  if (branch === "B" && /B의\s*필름[^`\n]*`(in black and white on silver-gelatin film)`/u.test(full)) {
    opener = opener.replace(/\bon color negative\b/iu, "in black and white on silver-gelatin film");
  }
  if (branch === "D" && /D는\s*`(on a pocket digital compact)`/u.test(full)) {
    opener = opener.replace(/\bon color negative\b/iu, "on a pocket digital compact");
  }
  const decadeRe = new RegExp(`\\((?:[A-D]·)*${branch}(?:·[A-D])*\\s*갈래는\\s*(19\\d0s)\\)`, "u");
  const decadeMatch = decadeRe.exec(full);
  if (decadeMatch) {
    opener = opener.replace(/\b19\d0s\b/u, decadeMatch[1]);
  }

  return opener;
}

function resolveRealismLine(card, branch, set, mediumSentence, hasSkinTextureInBody, hasPerson) {
  const fixedSec = card.find("끄는 고정 몫");
  const fixedRows = fixedSec ? fixedSec.lines.filter((l) => isRow(l) && !isHeadOrRule(l)).map(splitRow) : [];
  const realismRow = fixedRows.find(([slot]) => slot.split(/,\s*/).includes("realism"));
  const lowResMedium = /\b(?:small-sensor\s+ccd|ccd\s+compact|camcorder|minidv|vhs|single-use|disposable|instant-film|instant-print|polaroid|16mm|iphone|smartphone|toy[- ]camera)\b/iu.test(mediumSentence);
  if (realismRow) {
    const how = realismRow[1] ?? "";
    const explicitlyEnabled = new RegExp(
      `(?:^|[^A-Za-z])(?:[A-D][·,\\s]*)*${branch}(?:[·,\\s]*[A-D])*(?:\\([^)]*\\))?\\s*(?:는|은)\\s*(?:realism 줄을 그대로\\s*)?켠다`,
      "u",
    ).test(how);
    if (!explicitlyEnabled) {
      const appliesAll = /모든 갈래/.test(how);
      const branchChanged = how
        .split(/[.。]/u)
        .some((clause) => /바꾼다|native resolution/.test(clause) && new RegExp(`(?:^|[^A-Za-z])${branch}(?:[^A-Za-z]|$)`).test(clause));
      const setChanged = set && new RegExp(`\\b${set}\\b`, "iu").test(how) && !new RegExp(`${set}\\s*제외`, "iu").test(how);
      const setOnlyRule = /^S\d+은\b/u.test(how.trim());
      if (appliesAll || branchChanged || setChanged || (!setOnlyRule && lowResMedium)) {
        const directNative = /`(native resolution — [^`]+)`/.exec(how)?.[1];
        if (directNative && !directNative.includes("…")) return cleanCardLine(directNative);
        const medSeg = how.split(/질감은/u)[0] ?? how;
        const medAfterLabel = medSeg.split(/매체 구절은/u)[1] ?? "";
        const branchMedRe = new RegExp(
          `(?:^|[^A-Za-z])(?:[A-D][·,\\s]*)*${branch}(?:[·,\\s]*[A-D])*\\s*(?:갈래)?(?:는)?\\s*\\x60([^\\x60]+)\\x60`,
          "u",
        );
        const rawMedPhrase =
          branchMedRe.exec(medAfterLabel)?.[1] ??
          /`([^`]+)`/.exec(medAfterLabel)?.[1] ??
          "the camera medium";
        const medPhrase = ensureIndefiniteArticle(rawMedPhrase);

        const texSeg = how.split(/질감은/u)[1] ?? "";
        const branchTexRe = new RegExp(
          `(?:^|[^A-Za-z])(?:[A-D][·,\\s]*)*${branch}(?:[·,\\s]*[A-D])*\\s*(?:갈래)?(?:는)?\\s*\\x60([^\\x60]+)\\x60`,
          "u",
        );
        const texPhrase =
          branchTexRe.exec(texSeg)?.[1] ??
          /^\s*(?:[A-Z·]+\s*)?`([^`]+)`/.exec(texSeg)?.[1] ??
          "natural medium grain and skin that shows no individual pores";
        return cleanCardLine(`native resolution — The frame holds the resolution of ${medPhrase} and no more: ${texPhrase}`);
      }
    }
  }
  if (lowResMedium) {
    return "native resolution — The frame holds the native resolution of a compact camera medium and no more: natural sensor or film texture and skin that shows no individual pores.";
  }
  if (!hasPerson) {
    return "극사실 — 8K 실사 detail: crisp 선예도, real surface 질감, natural wear.";
  }
  if (hasSkinTextureInBody) {
    return "극사실 — 8K 실사 detail: crisp 선예도, real fabric 질감, natural wear.";
  }
  return "극사실 — 8K 실사 detail: real 피부결, crisp 선예도, fabric 질감.";
}

export async function compileLook(text, {
  branch = null,
  set = null,
  pair = null,
  engine = "seedream",
  gender = "female",
  ref = "keep",
  subject = "person",
  body = "default",
  height = null,
  frame = null,
  volume = null,
  ratio = null,
  minor = false,
} = {}) {
  if (!["female", "male"].includes(gender)) return { error: `--gender must be female or male (got ${gender})` };
  if (!["person", "none"].includes(subject)) return { error: `--subject must be person or none (got ${subject})` };
  if (!["keep", "face-only", "none"].includes(ref)) return { error: `--ref must be keep, face-only, or none (got ${ref})` };
  let bodySpec;
  try {
    bodySpec = resolveBodySpec({ gender, body, height, frame, volume, ratio, minor });
  } catch (err) {
    return { error: err.message };
  }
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
  let baseMediumOpener = resolveMediumOpener(factsMap.medium ?? "", branch).replace(/[.?!]+$/u, "").trim();
  if (gender === "male") baseMediumOpener = adaptMalePronouns(baseMediumOpener);
  const mediumOpener = !/[:]|,\s| of /u.test(baseMediumOpener)
    ? subject === "person"
      ? `${baseMediumOpener}, framing a ${gender === "male" ? "man" : "woman"}.`
      : `${baseMediumOpener}, showing the scene.`
    : /[.?!]$/u.test(baseMediumOpener)
      ? baseMediumOpener
      : `${baseMediumOpener}.`;
  const closerToken = /`([^`]+)`/.exec(factsMap.closer ?? "")?.[1] ?? "실사";
  const positiveFactsContext = extractPositiveFactsContext(factsMap, branch);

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

  const [{ checkText }, { loadAll }, { compactEnglishFrame, mixInlineNativeTerms, trimVerboseEnglishTail, hasSynonymInText, lowerPrompt }] = await Promise.all([
    import("./check_prompt.mjs"),
    import("./find_tokens.mjs"),
    import("./lower_prompt.mjs"),
  ]);
  const lexIndex = getCompiledLexIndex(loadAll);
  const cardCulture = meta["문화권"] ?? "";
  const cardIsFrench = /\bFR\b/u.test(cardCulture);

  const buildLayeredForPair = (chosenPair) => {
    const rawLayerMap = new Map();
    const lowResCard = /\b(?:small-sensor\s+ccd|ccd\s+compact|camcorder|minidv|vhs|single-use|disposable|instant-film|instant-print|polaroid|16mm|iphone|smartphone|toy[- ]camera)\b/iu.test(baseMediumOpener);
    const usedHeadsAcrossLayers = new Set();
    const usedEnrichTokens = new Set();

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
        } else if (
          MALE_CUE_IN_FEMALE_RE.test(row.line) ||
          MALE_ONLY_TOKEN_RE.test(row.line) ||
          MALE_ONLY_TOKEN_RE.test(row.token)
        ) {
          continue;
        }
        const normalizedLine = normalizeCompiledRow(row.line, slug, lexIndex, cardIsFrench, cardCulture);
        if (!normalizedLine) continue;

        const normSlot = canonicalizeSlot(layerSec.key, row.slot);
        if (normSlot === "body-response" && bodyPicked) continue;

        const headText = splitHeadAndDesc(normalizedLine)?.head ?? row.token;
        const headKey = normMixKey(headText);
        const existing = bySlot.get(normSlot);
        const matchesSet = Boolean(setBundle && mentions(setBundle, row.token));
        const hasNativeHead = NATIVE_CJK_RE.test(headText);
        const freshAcrossLayers = !usedHeadsAcrossLayers.has(headKey);
        const better =
          !existing ||
          (matchesSet && !existing.matchesSet) ||
          (matchesSet === existing.matchesSet && freshAcrossLayers && !existing.freshAcrossLayers) ||
          (matchesSet === existing.matchesSet && freshAcrossLayers === existing.freshAcrossLayers && hasNativeHead && !existing.hasNativeHead);
        if (better) {
          bySlot.set(normSlot, { ...row, line: normalizedLine, headKey, matchesSet, hasNativeHead, freshAcrossLayers });
          if (normSlot === "body-response") bodyPicked = true;
        }
      }

      const maxLines = MAX_LINES_BY_LAYER[layerSec.key] ?? 2;
      const seenLayerHeads = new Set();
      const orderedPicked = [...bySlot.values()]
        .sort(
          (a, b) =>
            Number(b.matchesSet) - Number(a.matchesSet) ||
            Number(b.freshAcrossLayers) - Number(a.freshAcrossLayers) ||
            Number(b.hasNativeHead) - Number(a.hasNativeHead),
        )
        .filter((item) => {
          if (!item.headKey) return true;
          if (seenLayerHeads.has(item.headKey)) return false;
          seenLayerHeads.add(item.headKey);
          return true;
        })
        .slice(0, maxLines);

      let pickedLines = orderedPicked.map((r) => {
        if (r.headKey) usedHeadsAcrossLayers.add(r.headKey);
        let line = gender === "male" ? adaptMalePronouns(r.line) : r.line;
        if (lowResCard) {
          line = line
            .replace(/\b(?:visible|fine|open|natural|individual|real)\s+(?:skin\s+)?pores?\b/giu, "natural tonal grain")
            .replace(/\bwhile pores still show\b/giu, "with soft natural finish")
            .replace(/\bpores?\b/giu, "surface tone");
        }
        return line;
      });

      if (pickedLines.length) rawLayerMap.set(layerSec.key, pickedLines);
    }

    const rawPairPose = chosenPair
      ? normalizeCompiledRow(cleanCardLine(chosenPair[2] ?? ""), "pose", lexIndex, cardIsFrench, cardCulture) ?? cleanCardLine(chosenPair[2] ?? "")
      : "";
    const rawPairCam = chosenPair
      ? normalizeCompiledRow(cleanCardLine(chosenPair[3] ?? ""), "camera", lexIndex, cardIsFrench, cardCulture) ?? cleanCardLine(chosenPair[3] ?? "")
      : "";

    const rawChosenAll = [...rawLayerMap.values(), [rawPairPose, rawPairCam]].flat().filter(Boolean).join("\n");
    const rawSceneLight = [...(rawLayerMap.get("Scene") ?? []), ...(rawLayerMap.get("Light") ?? [])].join("\n");
    const rawOpticsCam = [...(rawLayerMap.get("Optics") ?? []), rawPairCam].filter(Boolean).join("\n");
    const rawMatteSources = [
      baseMediumOpener,
      factsMap.medium ?? "",
      factsMap.palette ?? "",
      ...(rawLayerMap.get("Hair and makeup") ?? []),
      ...(rawLayerMap.get("Style") ?? []),
    ].join("\n");
    const fullProbe = `${baseMediumOpener}\n${positiveFactsContext}\n${rawChosenAll}`;
    const explicitShallow = /\b(?:shallow\s+depth|wide[- ]open|razor-thin\s+focal|soft\s+discs|creamy\s+falloff)\b|아웃포커싱|浅景深/iu.test(rawOpticsCam);
    const ctx = {
      isHardOrEvenLight: HARD_OR_EVEN_LIGHT_RE.test(fullProbe),
      isDeepFocus: DEEP_FOCUS_RE.test(`${baseMediumOpener}\n${rawOpticsCam}`) && !explicitShallow,
      isMatteOrMono: MATTE_OR_MONO_RE.test(rawMatteSources),
      hasIntentionalCA: INTENTIONAL_CA_RE.test(fullProbe),
      isStudioCard: STUDIO_CARD_RE.test(`${baseMediumOpener}\n${positiveFactsContext}\n${rawSceneLight}`),
    };

    const trimLineDesc = (line) => {
      const p = splitHeadAndDesc(line);
      if (!p) return line;
      const trimmed = trimVerboseEnglishTail(p.desc, { minEnWords: 4, minKeepChars: 14 });
      return `${p.head} — ${trimmed}`;
    };

    const layerMap = new Map();
    for (const [key, lines] of rawLayerMap.entries()) {
      layerMap.set(
        key,
        lines.map((line) => enrichDescIfPureAscii(trimLineDesc(line), key, ctx, usedEnrichTokens)),
      );
    }

    if (subject === "person" && gender === "male" && !layerMap.has("Hair and makeup")) {
      layerMap.set("Hair and makeup", [
        ctx.isMatteOrMono
          ? "댄디컷 — Short layered dark hair styled cleanly across the forehead with neat sideburns and a clean 哑光 finish while keeping the brows open."
          : "댄디컷 — Short layered dark hair styled cleanly across the forehead with neat sideburns and natural 윤기 while keeping the brows open.",
      ]);
    }
    if (subject === "person" && gender === "male" && !layerMap.has("Outfit")) {
      layerMap.set("Outfit", [
        "와이드 슬랙스 — Relaxed charcoal wool tailored trousers paired with a clean 哑光 structured top hanging in straight lines.",
      ]);
    }
    if (subject === "person" && !layerMap.has("Scene")) {
      layerMap.set("Scene", [
        ctx.isStudioCard
          ? "무지 배경지 — A plain matte neutral backdrop hangs cleanly behind the subject inside quiet 空気感."
          : "창가 실내 — A quiet interior wall with soft ambient falloff frames the subject inside calm 空気感.",
      ]);
    }

    const outfitText = (layerMap.get("Outfit") ?? []).join(" ");
    if (gender === "male" || LONG_BOTTOM_RE.test(outfitText)) {
      layerMap.delete("Legwear");
    }

    const existingOpticsText = (layerMap.get("Optics") ?? []).join(" ");
    if (chosenPair) {
      if (subject === "person" && rawPairPose) {
        const pLine = enrichDescIfPureAscii(trimLineDesc(gender === "male" ? adaptMalePronouns(rawPairPose) : rawPairPose), "Pose", ctx, usedEnrichTokens);
        layerMap.set("Pose", [pLine]);
      }
      const cLine = enrichDescIfPureAscii(trimLineDesc(gender === "male" ? adaptMalePronouns(rawPairCam) : rawPairCam), "Camera", ctx, usedEnrichTokens);
      const camLines = [cLine];
      if (!FOCAL_MENTION_RE.test(`${cLine} ${existingOpticsText} ${baseMediumOpener}`)) {
        camLines.push(
          ctx.isDeepFocus
            ? "大景深 — Wide-to-normal lens, crisp パンフォーカス front to back."
            : "自然透视 — 标准至中长焦 lens, honest proportions, smooth 虚化.",
        );
      }
      layerMap.set("Camera", camLines.filter(Boolean));
    } else {
      layerMap.set("Camera", [
        ctx.isDeepFocus
          ? "パンフォーカス — Eye-level vertical 3:4 frame, honest proportions, crisp 大景深."
          : "自然透视 — Eye-level vertical 3:4 frame, 标准至中长焦 lens, smooth 背景のボケ.",
      ]);
    }

    if (layerMap.has("Light")) {
      const lights = layerMap.get("Light");
      const joined = lights.join(" ");
      if (subject === "person" && lights.length < 2 && !/catchlight|캐치라이트|眼神光/iu.test(joined)) {
        lights.push("캐치라이트 — Crisp small glint in each iris, clear 空気感.");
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
          optics.push(
            lowResCard
              ? "디지털 노이즈 — Fine subtle 噪点 sits quietly in the 暗部."
              : ctx.hasIntentionalCA
                ? "하이라이트 롤오프 — Smooth tonal transitions hold controlled 高光 and deep 暗部."
                : "색수차 억제 — Clean tonal transitions hold controlled 高光 and deep 暗部.",
          );
        }
      }
    }
    if (subject === "person" && layerMap.has("Expression")) {
      const exprs = layerMap.get("Expression");
      if (!/표정|눈빛|눈꺼풀|입꼬리|미간|시선|미소|눈웃음|きょとん|ぼんやり|眼神|嘴角/u.test(exprs.join(" "))) {
        const parsed0 = splitHeadAndDesc(exprs[0]);
        const chunks0 = (parsed0?.desc ?? "").match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu) ?? [];
        if (chunks0.length <= 1) {
          if (SMILE_OR_PLAYFUL_RE.test(exprs[0])) {
            exprs[0] = exprs[0].replace(/\.$/u, " with gentle 눈웃음.");
          } else {
            exprs[0] = exprs[0].replace(/\.$/u, ", 표정이 담담하다.");
          }
        }
      }
    }

    // Drop duplicate skin texture mentions between Hair/Makeup and Optics/Camera so portrait/skin-repeat never fires.
    if (layerMap.has("Hair and makeup")) {
      const hmHasSkin = layerMap.get("Hair and makeup").some((l) => SKIN_MENTION_RE.test(l));
      if (hmHasSkin) {
        if (layerMap.has("Optics")) {
          layerMap.set(
            "Optics",
            layerMap.get("Optics").map((l) =>
              l
                .replace(/,?\s*down to each crisp eyelash/giu, "")
                .replace(/\band the fine vellus hair on the cheek\s*/giu, "")
                .replace(/,?\s*with no skin smoothing applied/giu, "")
                .replace(/\bskin texture\b/giu, "facial micro-contrast"),
            ),
          );
        }
        if (layerMap.has("Camera")) {
          layerMap.set(
            "Camera",
            layerMap.get("Camera").map((l) =>
              l.replace(/\b(?:real\s+)?skin[ -](?:texture|detail|pores?)\b/giu, "facial micro-contrast"),
            ),
          );
        }
      }
    }

    // Ensure balanced 3-script coverage (>= 2 Hangul, >= 2 Han, >= 2 Kana chunks) across body layers even when Identity/Finish are stripped.
    const countBodyScripts = () => {
      const bodyStr = [...layerMap.values()].flat().join("\n");
      return {
        bodyStr,
        hangul: (bodyStr.match(/\p{sc=Hangul}+/gu) ?? []).length,
        han: (bodyStr.match(/\p{sc=Han}+/gu) ?? []).length,
        kana: (bodyStr.match(/[\p{sc=Hiragana}\p{sc=Katakana}]+/gu) ?? []).length,
      };
    };
    const appendBodyScriptToken = (layerCandidates) => {
      for (const { layer, token, suffix, allowed = true } of layerCandidates) {
        if (!allowed || !layerMap.has(layer)) continue;
        const bodyAll = [...layerMap.values()].flat().join("\n");
        if (bodyAll.includes(token)) continue;
        const lines = layerMap.get(layer);
        for (let i = 0; i < lines.length; i += 1) {
          const parsedLine = splitHeadAndDesc(lines[i]);
          if (!parsedLine) continue;
          const descChunks = (parsedLine.desc.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu) ?? []).length;
          if (descChunks >= 3) continue;
          lines[i] = lines[i].replace(/\.$/u, suffix);
          usedEnrichTokens.add(normMixKey(token));
          return true;
        }
      }
      return false;
    };
    if (subject === "person") {
      for (let guard = 0; guard < 2 && countBodyScripts().kana < 2; guard += 1) {
        const added = appendBodyScriptToken([
          { layer: "Camera", token: "パンフォーカス", suffix: " with crisp パンフォーカス.", allowed: ctx.isDeepFocus },
          { layer: "Camera", token: "背景のボケ", suffix: " with smooth 背景のボケ.", allowed: !ctx.isDeepFocus },
          { layer: "Light", token: "やわらかい影", suffix: " casting やわらかい影.", allowed: !ctx.isHardOrEvenLight },
          { layer: "Optics", token: "白飛び", suffix: " free of 白飛び.", allowed: true },
          { layer: "Optics", token: "黒つぶれ", suffix: " free of 黒つぶれ.", allowed: true },
          { layer: "Camera", token: "ボケ", suffix: " with gentle ボケ.", allowed: !ctx.isDeepFocus },
        ]);
        if (!added) break;
      }
      for (let guard = 0; guard < 2 && countBodyScripts().hangul < 2; guard += 1) {
        const added = appendBodyScriptToken([
          { layer: "Optics", token: "선예도", suffix: " with clean 선예도.", allowed: true },
          { layer: "Optics", token: "계조", suffix: " with smooth tonal 계조.", allowed: true },
          { layer: "Scene", token: "여백", suffix: " with calm 여백.", allowed: true },
          { layer: "Style", token: "분위기", suffix: " with an understated 분위기.", allowed: true },
          { layer: "Light", token: "자연광", suffix: " with balanced 자연광 tone.", allowed: !ctx.isStudioCard },
          { layer: "Outfit", token: "실루엣", suffix: " with a clean 실루엣.", allowed: true },
        ]);
        if (!added) break;
      }
      for (let guard = 0; guard < 2 && countBodyScripts().han < 2; guard += 1) {
        const added = appendBodyScriptToken([
          { layer: "Camera", token: "大景深", suffix: " with crisp 大景深.", allowed: ctx.isDeepFocus },
          { layer: "Camera", token: "虚化", suffix: " with smooth 虚化.", allowed: !ctx.isDeepFocus },
          { layer: "Scene", token: "空気感", suffix: " inside quiet 空気感.", allowed: true },
          { layer: "Scene", token: "余白", suffix: " with open 余白.", allowed: true },
          { layer: "Optics", token: "高光", suffix: " holding controlled 高光.", allowed: true },
        ]);
        if (!added) break;
      }
    } else {
      const curCounts = countBodyScripts();
      if (curCounts.kana < 1 && layerMap.has("Camera")) {
        appendBodyScriptToken([
          { layer: "Camera", token: "パンフォーカス", suffix: " with crisp パンフォーカス.", allowed: ctx.isDeepFocus },
          { layer: "Camera", token: "背景のボケ", suffix: " with smooth 背景のボケ.", allowed: !ctx.isDeepFocus },
        ]);
      }
      if (curCounts.han < 1 && layerMap.has("Camera")) {
        appendBodyScriptToken([
          { layer: "Camera", token: "大景深", suffix: " with crisp 大景深.", allowed: ctx.isDeepFocus },
          { layer: "Camera", token: "虚化", suffix: " with smooth 虚化.", allowed: !ctx.isDeepFocus },
        ]);
      }
    }

    // Count non-CJK heads; if native-head ratio < 65% (on US/FR cards), add compact KR/CN/JP fixed-line companions where slots are open.
    const allLinesList = [...layerMap.values()].flat();
    const nativeHeadCount = allLinesList.filter((l) => NATIVE_CJK_RE.test(splitHeadAndDesc(l)?.head ?? "")).length;
    if (subject === "person" && allLinesList.length > 0 && (nativeHeadCount + 3) / (allLinesList.length + 3) < 0.68) {
      const hairExtraTail = ctx.isMatteOrMono ? "with clean 哑光 definition." : "with subtle 윤기.";
      const lightExtraTail = ctx.isHardOrEvenLight ? "inside clear 空気感." : "with やわらかい影 along the jawline.";
      const extras = [
        [
          "Hair and makeup",
          gender === "male"
            ? `결을 살린 일자 눈썹 — Natural straight brows with clean hair strokes ${hairExtraTail}`
            : `점막 아이라인 — A hair-thin dark tightline along the upper lash roots frames clear eyes ${hairExtraTail}`,
        ],
        ["Light", `캐치라이트 — One crisp point of light sits in each iris ${lightExtraTail}`],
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

    const allChosenHeads = [...layerMap.values()]
      .flat()
      .map((l) => splitHeadAndDesc(l)?.head)
      .filter(Boolean);
    const headCounts = new Map();
    for (const h of allChosenHeads) {
      const hk = normMixKey(h);
      headCounts.set(hk, (headCounts.get(hk) ?? 0) + 1);
    }
    // Map each chosen head strictly by row.token (matching check_prompt's sources.rowsByToken) so unrelated alias rows never corrupt prose.
    const aliasesByHead = new Map();
    for (const h of allChosenHeads) {
      const hk = normMixKey(h);
      if (aliasesByHead.has(hk)) continue;
      const matchedRows = lexIndex.byTokenMixKey.get(hk) ?? [];
      const list = [];
      for (const r of matchedRows) {
        for (const a of r.aliases) {
          const ak = normMixKey(a);
          if (!ak || ak.length < 2 || ak === hk || hk.includes(ak) || ak.includes(hk)) continue;
          if (NATIVE_CJK_RE.test(a)) continue;
          const trimmed = a.trim();
          if (PROTECTED_COMMON_NOUN_RE.test(trimmed)) continue;
          const words = trimmed.split(/\s+/u);
          if (words.length < 2 && trimmed.length < 7) continue;
          const isGearOrBrand = PROTECTED_GEAR_OR_STOCK_RE.test(trimmed) || r.kind === "gear" || r.kind === "brand";
          list.push({ alias: trimmed, lower: trimmed.toLowerCase(), words, tail: words.at(-1), head: h, isGearOrBrand });
        }
      }
      aliasesByHead.set(hk, list.sort((a, b) => b.alias.length - a.alias.length));
    }
    const allCrossSet = new Set([...aliasesByHead.values()].flat().map((x) => normMixKey(x.alias)));
    const SINGLE_WORD_FALLBACKS = new Map([
      ["cloisonne", "enamel"],
      ["cloisonné", "enamel"],
      ["overcast", "cloud-diffused"],
      ["vignetting", "corner falloff"],
      ["vignette", "corner shading"],
      ["halation", "red edge bloom"],
      ["chromatic aberration", "color fringing"],
    ]);
    const scrubOutsideAliases = (str, excludeHead = null) => {
      const exKey = excludeHead ? normMixKey(excludeHead) : null;
      let s = str;
      let sLower = s.toLowerCase();
      for (const [hk, list] of aliasesByHead.entries()) {
        if (hk === exKey && (headCounts.get(hk) ?? 0) <= 1) continue;
        for (const item of list) {
          if (!sLower.includes(item.lower)) continue;
          // Never add a 3rd native chunk to a line description (keeps mix/line happy) when substituting a gear/brand head.
          if (item.isGearOrBrand && !NATIVE_CJK_RE.test(item.head)) continue;
          let re = OUTSIDE_REGEX_CACHE.get(item.alias);
          if (!re) {
            re = new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(item.alias)}(?![A-Za-z0-9-])`, "giu");
            OUTSIDE_REGEX_CACHE.set(item.alias, re);
          }
          re.lastIndex = 0;
          if (!re.test(s)) continue;
          re.lastIndex = 0;
          const tail = item.tail ?? "";
          const safeTail =
            !item.isGearOrBrand &&
            item.words.length >= 2 &&
            tail.length >= 3 &&
            !/^\d/u.test(tail) &&
            !PROTECTED_GEAR_OR_STOCK_RE.test(tail) &&
            !PROTECTED_COMMON_NOUN_RE.test(tail) &&
            !allCrossSet.has(normMixKey(tail));
          const mapped = SINGLE_WORD_FALLBACKS.get(item.lower);
          const replacement = item.isGearOrBrand
            ? item.head
            : mapped
              ? mapped
              : safeTail
                ? tail.toLowerCase()
                : NATIVE_CJK_RE.test(item.head)
                  ? item.head
                  : "element";
          s = s.replace(re, (matched) => {
            if (/^[A-Z]/u.test(matched) && /^[a-z]/u.test(replacement)) {
              return replacement[0].toUpperCase() + replacement.slice(1);
            }
            return replacement;
          });
          if (NATIVE_CJK_RE.test(replacement)) {
            const dupRe = new RegExp(`${escapeRegExp(replacement)}(?:\\s+${escapeRegExp(replacement)})+`, "gu");
            s = s.replace(dupRe, replacement);
          }
          sLower = s.toLowerCase();
        }
      }
      return s.replace(/\s{2,}/gu, " ").trim();
    };

    const openerClean = mediumOpener;
    const forbiddenNativeKeys = new Set();
    for (const h of allChosenHeads) {
      const hk = normMixKey(h);
      if (hk) forbiddenNativeKeys.add(hk);
      for (const r of lexIndex.byTokenMixKey.get(hk) ?? []) {
        for (const name of [r.token, ...r.aliases]) {
          const nk = normMixKey(name);
          if (nk) forbiddenNativeKeys.add(nk);
        }
      }
    }
    const inlineMixCtx = { ...ctx, lowResCard };
    for (const [k, lines] of layerMap.entries()) {
      const isExprOrStyle = k === "Expression" || k === "Style";
      layerMap.set(
        k,
        lines.map((l) => {
          const p = splitHeadAndDesc(l);
          if (!p) return l;
          let desc = scrubOutsideAliases(p.desc, p.head);
          desc = compactEnglishFrame(desc, { mode: "gpt-image" });
          desc = mixInlineNativeTerms(desc, {
            ctx: inlineMixCtx,
            head: p.head,
            forbiddenKeys: forbiddenNativeKeys,
            isExprOrStyle,
            enforceLineFrame: true,
            maxSubstitutions: 14,
          });
          if (!/[.?!。]$/u.test(desc)) desc += ".";
          return `${p.head} — ${desc}`;
        }),
      );
    }

    if (!bodySpec.isDefault && subject === "person" && bodySpec.outfitFitLine && layerMap.has("Outfit")) {
      layerMap.set("Outfit", [...layerMap.get("Outfit"), bodySpec.outfitFitLine]);
    }
    if (!bodySpec.isDefault && subject === "person" && bodySpec.cameraFullBodyNote && layerMap.has("Camera")) {
      const camLines = [...layerMap.get("Camera")];
      const fullBodyIdx = camLines.findIndex((l) => /전신|full[- ]?body|full[- ]?length|全身/iu.test(l));
      if (fullBodyIdx !== -1) {
        const promptProbe = `${baseMediumOpener}\n${[...layerMap.values()].flat().join("\n")}`;
        const existingMm = new Set(
          [
            ...promptProbe.matchAll(
              /(?<![\p{L}\p{N}_.])(\d{1,3})\s?mm\b(?!\s+(?:film|grain|negative|stock|format|cinema|print|slide|super|camera|slr|dslr|tlr|rangefinder|compact))/giu,
            ),
          ].map((m) => Number(m[1])),
        );
        let note = bodySpec.cameraFullBodyNote.trim();
        const noteMm = [...note.matchAll(/(\d{1,3})mm\b/giu)].map((m) => Number(m[1]));
        const hasFocalConflict =
          (existingMm.size > 0 && noteMm.some((v) => !existingMm.has(v))) ||
          (/\b(?:ultra[- ]?wide|fish[- ]?eye|wide[- ]angle\s+(?:lens|shot|view|selfie)|wide\s+lens)\b|超广角|广角镜头|広角レンズ/iu.test(promptProbe) &&
            /\b50(?:-85)?mm\b/iu.test(note));
        if (hasFocalConflict) {
          note = note
            .replace(/\b(?:on|with)\s+(?:a\s+)?50(?:-85)?mm(?:\s+lens)?\b/giu, "with balanced perspective")
            .replace(/\b50(?:-85)?mm\s+(?:lens|framing)\b/giu, "balanced framing")
            .replace(/\b50(?:-85)?mm\b/giu, "balanced perspective");
        }
        note = scrubOutsideAliases(note, splitHeadAndDesc(camLines[fullBodyIdx])?.head ?? null);
        if (note && !camLines[fullBodyIdx].includes(note)) {
          const baseLine = camLines[fullBodyIdx].replace(/\s+$/u, "");
          const sep = /[.?!。]$/u.test(baseLine) ? " " : ". ";
          camLines[fullBodyIdx] = `${baseLine}${sep}${note}`;
          layerMap.set("Camera", camLines);
        }
      }
    }

    const bodyTextAll = [...layerMap.values()].flat().join("\n");
    const hasSkinTextureInBody = SKIN_MENTION_RE.test(bodyTextAll);
    const combinedNoMfCcd = `${baseMediumOpener}\n${bodyTextAll}`.replace(
      /\b(?:medium[- ]format|16[- ]?bit|33[- ]?megapixel|39[- ]?megapixel|60[- ]?megapixel|80[- ]?megapixel|phase\s+one|hasselblad\s+(?:503cw|h3d\S*)|leaf\s+aptus\S*|p45\+?|h3dii[- ]?39|aptus[- ]?ii)[^.\n]{0,70}?\bccd(?:\s+digital\s+back)?\b|\bccd\s+digital\s+back\b|(?:중형|中画幅|中判|16비트)[^.\n]{0,40}?\bccd\b/giu,
      "medium-format digital back",
    );
    const hasLowResInBody = /\b(?:ccd|compact digital|disposable[- ]camera|camcorder|vhs|16mm|handycam|dv cam|toy camera|polaroid)\b|コンデジ|写ルンです|일회용|캠코더/iu.test(
      combinedNoMfCcd,
    );

    const blocks = [openerClean];
    if (subject === "person") {
      const baseIdentity = gender === "male" ? MALE_IDENTITY_REF : FEMALE_IDENTITY_REF;
      const resolvedIdentity = bodySpec.isDefault
        ? baseIdentity
        : baseIdentity.replace(/In either case,.*$/u, bodySpec.identityClause);
      blocks.push(`## Identity Reference\n${resolvedIdentity}`);
    }
    for (const key of CANONICAL_COMPILE_LAYERS) {
      const lines = layerMap.get(key);
      if (lines && lines.length) {
        blocks.push(`## ${key}\n${lines.join("\n")}`);
      }
    }

    const mediumPhrase = baseMediumOpener.replace(/^An?\s+/iu, "").replace(/\.$/u, "");
    const closerSafe = !cardIsFrench && !NATIVE_CJK_RE.test(closerToken) ? "실사" : closerToken;
    const resolvedRealism = resolveRealismLine(
      card,
      branch,
      set ? String(set).toUpperCase() : null,
      baseMediumOpener,
      hasSkinTextureInBody,
      subject === "person",
    );
    const realismLine =
      hasLowResInBody && !/\bnative resolution\b/iu.test(resolvedRealism)
        ? "native resolution — The frame holds the native resolution of a compact camera medium and no more: natural grain and surface texture with skin that shows no individual pores."
        : resolvedRealism;
    const wherePhrase = ctx.isStudioCard ? "in a studio" : "on location";
    const antiCgToken =
      /\bCN\b/u.test(cardCulture) && !/\bKR\b/u.test(cardCulture)
        ? "真人实拍"
        : /\bJP\b/u.test(cardCulture) && !/\bKR\b/u.test(cardCulture)
          ? "実写"
          : "실사 촬영";
    const antiCgLine =
      subject === "person"
        ? `${antiCgToken} — Real person photographed ${wherePhrase}, never illustration, anime, 3D render or CGI.`
        : `${antiCgToken} — Real photograph shot ${wherePhrase}, never illustration, 3D render or CGI.`;
    blocks.push(`## Finish\n${closerSafe} — The whole frame reads as a real ${mediumPhrase}.\n${realismLine}\n${antiCgLine}`);
    return blocks.join("\n\n");
  };

  let bestLayered = null;
  let bestValidation = null;
  let bestPairNum = candidatePairs[0]?.[0]?.trim() ?? null;
  for (const cand of candidatePairs.length ? candidatePairs : [null]) {
    const candidateText = buildLayeredForPair(cand);
    const rep = checkText(candidateText, { engine: "gpt-image", surface: "s3" });
    const hasPosePlace = rep.warnings.some((w) => w.code === "coherence/pose-place");
    if (!bestLayered) {
      bestLayered = candidateText;
      bestValidation = rep;
      bestPairNum = cand?.[0]?.trim() ?? null;
    }
    if (rep.ok && !hasPosePlace && rep.warnings.length === 0) {
      bestLayered = candidateText;
      bestValidation = rep;
      bestPairNum = cand?.[0]?.trim() ?? null;
      break;
    }
  }

  if (engine === "gpt-image") {
    const validation = bestValidation ?? checkText(bestLayered, { engine: "gpt-image", surface: "s3" });
    return {
      prompt: bestLayered,
      layered: bestLayered,
      engine,
      branch,
      set: set ? String(set).toUpperCase() : null,
      pair: bestPairNum,
      gender,
      body: bodySpec.id,
      ref,
      validation,
    };
  }

  let lowered;
  try {
    lowered = lowerPrompt(bestLayered, { engine, ref, bodySpec });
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
    body: bodySpec.id,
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
  read_look.mjs <slug|path> --compile [--branch <A|B|C|D>] [--set S<n>] [--pair <n>] [--engine seedream|gpt-image|nano-banana|soul|midjourney|flux] [--gender female|male] [--body <id>] [--height <v>] [--frame <v>] [--volume <v>] [--ratio <v>] [--minor] [--ref keep|face-only|none] [--subject person|none] [--json]
  add --full to print the card text as written (with the 이유 column and source marks)`;
const VALUE_FLAGS = [
  "--branch",
  "--set",
  "--pair",
  "--engine",
  "--gender",
  "--body",
  "--height",
  "--frame",
  "--volume",
  "--ratio",
  "--ref",
  "--subject",
];

export async function runCli(rawArgv = process.argv.slice(2)) {
  const argv = Array.isArray(rawArgv) ? rawArgv : [];
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (argv.includes("--list")) {
    try {
      process.stdout.write(listCards(fs.readFileSync(path.join(LOOKS, "index.md"), "utf8")));
    } catch {
      process.stderr.write("read_look: cannot read looks/index.md\n");
      return 2;
    }
    return 0;
  }
  const target = argv.find((a, i) => !a.startsWith("--") && !VALUE_FLAGS.includes(argv[i - 1]));
  const wantsOutline = argv.includes("--outline"), wantsFacts = argv.includes("--facts"), wantsCompile = argv.includes("--compile");
  const branch = valueOf(argv, "--branch"), set = valueOf(argv, "--set"), pair = valueOf(argv, "--pair");
  const full = argv.includes("--full");
  if (!target || (!wantsOutline && !wantsFacts && !wantsCompile && branch === null && set === null)) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  let text;
  try {
    text = fs.readFileSync(resolveCard(target), "utf8");
  } catch {
    process.stderr.write(`read_look: cannot read ${target}\n`);
    return 2;
  }
  if (wantsCompile) {
    const engine = valueOf(argv, "--engine") ?? "seedream";
    const gender = valueOf(argv, "--gender") ?? "female";
    const body = valueOf(argv, "--body") ?? "default";
    const height = valueOf(argv, "--height");
    const frame = valueOf(argv, "--frame");
    const volume = valueOf(argv, "--volume");
    const ratio = valueOf(argv, "--ratio");
    const minor = argv.includes("--minor");
    const ref = valueOf(argv, "--ref") ?? "keep";
    const subject = valueOf(argv, "--subject") ?? "person";
    const compiled = await compileLook(text, {
      branch,
      set,
      pair,
      engine,
      gender,
      body,
      height,
      frame,
      volume,
      ratio,
      minor,
      ref,
      subject,
    });
    if (compiled.error) {
      process.stderr.write(`read_look: ${compiled.error}\n`);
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
    process.stderr.write(`read_look: ${result.error}\n`);
    return 2;
  }
  process.stdout.write(result.text);
  return 0;
}

export const main = runCli;

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  process.exitCode = await runCli(process.argv.slice(2));
}
