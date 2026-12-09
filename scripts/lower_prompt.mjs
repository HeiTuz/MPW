#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NATIVE_CHAR_CLASS = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Hangul}";
const NATIVE_CHAR_RE = new RegExp(`[${NATIVE_CHAR_CLASS}]`, "u");
const NAT_SINGLE = `[${NATIVE_CHAR_CLASS}]`;
const NAT_BODY = `[${NATIVE_CHAR_CLASS}ー〜・]`;
const NATIVE_PREFIX = `(?:[0-9]+(?:[-/:.][A-Za-z0-9]+)*(?:[A-Za-z]{1,4})?|[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])`;
const NATIVE_SPACE_PREFIX = `(?:[0-9]+:[0-9]+|[A-Z][A-Za-z0-9]*-[0-9]+)`;
const NATIVE_INFIX = `(?:[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])`;
const NATIVE_MODEL_CODE = `[A-Z][A-Za-z0-9]*-?[0-9]+`;
const NATIVE_CHUNK_G_RE = new RegExp(
  `(?:(?<![A-Za-z0-9])(?:${NATIVE_PREFIX}(?=${NAT_SINGLE})|${NATIVE_SPACE_PREFIX}[ ]+(?=${NAT_SINGLE})))?` +
    `${NAT_SINGLE}(?:${NAT_BODY}|${NATIVE_INFIX}(?=${NAT_SINGLE}))*` +
    `(?:[A-Z0-9]+(?:[-/][A-Z0-9]+)*(?![A-Za-z0-9]))?` +
    `(?:[ ]+(?:(?:${NATIVE_MODEL_CODE}[ ]+)?|${NATIVE_PREFIX}(?=\\p{sc=Hangul}))?\\p{sc=Hangul}+)*`,
  "gu",
);

const SCRIPT_HANGUL_RE = /\p{Script=Hangul}/u;
const SCRIPT_HAN_RE = /\p{Script=Han}/u;
const SCRIPT_KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const LAYER_LINE_RE = /^([^—\n]{1,80}?)\s+—\s+(\S.*)$/u;
const QUOTED_COPY_RE = /"[^"\n]{2,}"|“[^”\n]{2,}”|「[^」\n]{2,}」/u;
const UNQUOTE_G_RE = /"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/gu;
const NOT_PHOTO_OPENER_RE = /\b(?:illustration|illustrated|anime|manga|cartoon|3d|render(?:ed)?|painting|watercolou?r|drawing|sketch|vector|cgi)\b/iu;
const SEEDREAM_REF_SENTENCE_G_RE =
  /(?:Keep\s+参考人物[^.?!。\n]*?\bfrom it\b[.?!。]?|Keep the attached reference person's own face[^.?!。\n]*?\bfrom it\b[.?!。]?|Use Image \d+ only for[^.?!。\n]*[.?!。]?|保留所附参考人物原本的脸型[^。?!\n]*[。?!]?)/giu;

const SEEDREAM_REF_KEEP =
  "Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it.";

const SEEDREAM_SECTION_ORDER = [
  "scene",
  "pose",
  "props and nails",
  "expression",
  "hair and makeup",
  "outfit",
  "legwear",
  "style",
  "light",
  "optics",
  "camera",
];

const SOUL_SECTION_ORDER = [
  "scene",
  "pose",
  "props and nails",
  "expression",
  "hair and makeup",
  "outfit",
  "legwear",
  "style",
  "light",
  "optics",
  "camera",
];

const PROPER_STARTER_WORDS = new Set([
  "I",
  "Kodak",
  "Fujifilm",
  "Fuji",
  "Hasselblad",
  "Zeiss",
  "Leica",
  "Sony",
  "Canon",
  "Nikon",
  "Phase",
  "Leaf",
  "Ilford",
  "CineStill",
  "Contax",
  "Yashica",
  "Ricoh",
  "Olympus",
  "Pentax",
  "Rolleiflex",
  "Polaroid",
  "Instax",
  "Holga",
  "Lomography",
  "Minolta",
  "Mamiya",
  "Bolex",
  "Paris",
  "Parisian",
  "Seoul",
  "Tokyo",
  "Shinjuku",
  "Shibuya",
  "Hong",
  "Kowloon",
  "Beijing",
  "Jiangnan",
  "California",
  "Venice",
  "New",
  "Manhattan",
  "Brooklyn",
  "French",
  "Korean",
  "Chinese",
  "Japanese",
  "East",
  "European",
  "Asian",
  "American",
  "London",
  "Showa",
]);

const KNOWN_RATIO_RE =
  /(?:1[ \t]?[:：][ \t]?1|2[ \t]?[:：][ \t]?3|3[ \t]?[:：][ \t]?2|3[ \t]?[:：][ \t]?4|4[ \t]?[:：][ \t]?3|4[ \t]?[:：][ \t]?5|5[ \t]?[:：][ \t]?4|9[ \t]?[:：][ \t]?16|16[ \t]?[:：][ \t]?9|9[ \t]?[:：][ \t]?21|21[ \t]?[:：][ \t]?9|1[ \t]?[:：][ \t]?2|2[ \t]?[:：][ \t]?1|1[ \t]?[:：][ \t]?3|3[ \t]?[:：][ \t]?1|2\.39[ \t]?[:：][ \t]?1|1\.85[ \t]?[:：][ \t]?1)/;

const CAMERA_FRAMED_RATIO_RE = new RegExp(
  `\\b(vertical|horizontal|square)\\s+${KNOWN_RATIO_RE.source}\\s+(frame)\\b`,
  "giu",
);
const CAMERA_RATIO_SIDE_RE = new RegExp(
  `\\b${KNOWN_RATIO_RE.source}\\s+(vertical|horizontal|square)\\b`,
  "giu",
);
const CAMERA_STANDALONE_RATIO_RE = new RegExp(
  `\\b(?:aspect\\s+ratio\\s+(?:of\\s+)?|ratio\\s+)?${KNOWN_RATIO_RE.source}\\b`,
  "giu",
);

const SOUL_FILM_BRAND_RE =
  /\b(?:Kodak(?:\s+(?:Portra|Vision3|Gold|Ultramax|Ektar|Ektachrome|Tri-X|T-Max|ColorPlus))?(?:\s+\d{2,4}[A-Z]?)?|Kodachrome(?:\s+\d{2,4})?|Portra(?:\s+\d{2,4}[A-Z]?)?|Ektachrome(?:\s+\d{2,4})?|Ektar(?:\s+\d{2,4})?|Fujifilm(?:\s+(?:Pro|Superia|Velvia|Provia|C200|Natura))?(?:\s+\d{2,4}[A-Z]?)?|Fuji\s+(?:Pro|Superia|Velvia|Provia)(?:\s+\d{2,4}[A-Z]?)?|Pro\s+400H|CineStill(?:\s+\d{2,4}[A-Z]?)?|Vision3(?:\s+\d{2,4}[A-Z]?)?|Ilford(?:\s+(?:HP5|FP4|Delta|XP2)(?:\s+Plus)?(?:\s+\d{2,4})?)?|Tri-X(?:\s+\d{2,4})?|Agfa(?:\s+Vista)?(?:\s+\d{2,4})?|Lomography(?:\s+\d{2,4})?)\b/giu;

const SOUL_BEAUTY_TOKEN_MAP = [
  [/\bflawless\s+skin\b/giu, "natural skin"],
  [/\bporcelain\s+skin\b/giu, "even matte skin"],
  [/\bglass\s+skin\b/giu, "hydrated natural skin"],
  [/\bairbrushed\s+skin\b/giu, "natural skin"],
];

const ANTI_CG_PHRASE_RE =
  /,?\s*\b(?:never|not|no)\s+(?:an?\s+)?(?:illustration|anime(?:\s+frame)?|cartoon|3d\s+render|plastic(?:-skinned)?\s+cgi|cgi)\b[^.]*/giu;

function mixKey(text) {
  return text.normalize("NFKC").toLowerCase().replace(/[\s\-\u00b7\u30fb]+/gu, "");
}

function countCodepoints(text) {
  return [...text].length;
}

function countWords(text) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

function ensurePeriod(sentence) {
  const s = sentence.trim().replace(/\s+/gu, " ");
  if (!s) return "";
  return /[.?!。]$/u.test(s) ? s : `${s}.`;
}

function lowercaseStarter(text) {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const firstTokenMatch = /^([A-Za-z][A-Za-z0-9'-]*)/u.exec(trimmed);
  if (!firstTokenMatch) return trimmed;
  const word = firstTokenMatch[1];
  const bare = word.replace(/'s$/iu, "");
  if (/^[A-Z0-9-]{2,}$/u.test(bare)) return trimmed;
  if (PROPER_STARTER_WORDS.has(bare) || PROPER_STARTER_WORDS.has(word)) return trimmed;
  if (/[a-z][A-Z]/u.test(bare)) return trimmed;
  if (/^[A-Z][a-z'-]*$/u.test(word)) {
    return word[0].toLowerCase() + trimmed.slice(1);
  }
  return trimmed;
}

function capitalizeFirst(text) {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

function parseLayeredPrompt(rawText) {
  const text = rawText.replace(/^\uFEFF/u, "").replace(/\r\n/gu, "\n");
  const lines = text.split("\n");
  const openerLines = [];
  const sections = [];
  const sectionMap = new Map();
  let current = null;

  for (const rawLine of lines) {
    const headingMatch = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/u.exec(rawLine);
    if (headingMatch) {
      const name = headingMatch[1].trim();
      const norm = name.toLowerCase().replace(/\s+/gu, " ");
      current = { name, norm, rawLines: [], items: [] };
      sections.push(current);
      if (!sectionMap.has(norm)) sectionMap.set(norm, current);
      continue;
    }
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (!current) {
      openerLines.push(trimmed);
    } else {
      current.rawLines.push(trimmed);
      const lineMatch = LAYER_LINE_RE.exec(trimmed);
      if (lineMatch) {
        current.items.push({ head: lineMatch[1].trim(), desc: lineMatch[2].trim() });
      } else {
        current.items.push({ head: null, desc: trimmed });
      }
    }
  }

  return {
    mediumSentence: ensurePeriod(openerLines.join(" ")),
    sections,
    sectionMap,
  };
}

function detectGender(mediumSentence, identityText, allBodyText) {
  const probe = `${mediumSentence} ${identityText}`;
  const isMale =
    /\b(?:man|boy|male|he is|his own)\b|남성|남자/iu.test(probe) &&
    !/\b(?:woman|girl|female|she is|her own)\b|여성|여자/iu.test(probe);
  if (isMale) return "male";
  const isFemale =
    /\b(?:woman|girl|female|she is|her own)\b|여성|여자/iu.test(probe) &&
    !/\b(?:man|boy|male|he is|his own)\b|남성|남자/iu.test(probe);
  if (isFemale) return "female";
  if (/\b(?:he|his|him)\b/iu.test(allBodyText) && !/\b(?:she|her)\b/iu.test(allBodyText)) {
    return "male";
  }
  return "female";
}

function extractNoRefIdentity(identityText, gender, { concise = false } = {}) {
  const normalized = identityText.replace(/\s+/gu, " ").trim();
  const fallbackMatch = /\bIf none is provided,\s*(.+)$/iu.exec(normalized);
  let tail = fallbackMatch ? fallbackMatch[1].trim() : normalized;

  if (!fallbackMatch) {
    tail = tail.replace(/^If an attached image is provided,[^.]*\.\s*/iu, "");
    tail = tail.replace(/^Hair,\s*makeup and everything else follow this prompt\.\s*/iu, "");
  }

  const ratioSplit = /^(.*?[.?!。])\s*(In either case\b.*)$/iu.exec(tail);
  let personaSentence = ratioSplit ? ratioSplit[1].trim() : tail;
  let ratioSentence = ratioSplit ? ratioSplit[2].trim() : "";

  personaSentence = ensurePeriod(capitalizeFirst(personaSentence));

  if (concise) {
    const simpleMatch =
      /\b(?:she|he)\s+is\s+(an?\s+(?:\d{2}-year-old\s+)?(?:East Asian\s+)?(?:woman|man|person|girl|boy|student|child)(?:\s+in\s+(?:her|his|their)\s+(?:early\s+|mid[- ]?|late\s+)?(?:teens|twenties|thirties|forties|fifties))?)\b/iu.exec(
        personaSentence,
      );
    if (simpleMatch) {
      const pronoun = gender === "male" ? "He" : "She";
      return `${pronoun} is ${simpleMatch[1]}.`;
    }
    return personaSentence;
  }

  if (!ratioSentence) return [personaSentence];

  let ratioBody = ratioSentence.replace(/^In either case\s+/iu, "").trim();
  if (!/^(?:she|he|they|her|his|the)\b/iu.test(ratioBody)) {
    ratioBody = `${gender === "male" ? "He" : "She"} has ${ratioBody}`;
  } else {
    ratioBody = capitalizeFirst(ratioBody);
  }
  return [personaSentence, ensurePeriod(ratioBody)];
}

function cleanCameraRatio(desc) {
  let out = desc
    .replace(CAMERA_FRAMED_RATIO_RE, "$1 $2")
    .replace(CAMERA_RATIO_SIDE_RE, "$1")
    .replace(CAMERA_STANDALONE_RATIO_RE, "")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .trim();
  if (/^(?:a|an)\s+(?:vertical|horizontal|square)\s+frame\.?$/iu.test(out)) {
    return out;
  }
  return out;
}

const OUTFIT_PROP_NOUNS =
  "knit|sweater|cardigan|blazer|coat|trench|jacket|shirt|blouse|top|tee|dress|skirt|trousers|slacks|pants|vest|waistcoat|stockings|tights|socks|eyeglasses|glasses|sunglasses|watch|cup|mug|teacup|umbrella|bag|handbag|clutch|necklace|earrings?|ring|nails?|beanie|scarf|hat|belt|shoes?|boots?|heels?|qipao|cheongsam|hanbok|yukata|kimono|robe|uniform|suit|parka|hoodie|jeans|denim|shorts|overcoat|cloak|cape|fan|book|paperback|camera|phone|cigarette|bottle|glass|flower|bouquet|ribbon|hairpin|comb|mirror|parasol|lantern|ribbon|collar|choker|bracelet|pendant|gloves?|beret|cap|tote|satchel|backpack";
const SCENE_NOUNS =
  "studio|cafe|café|hall|gallery|room|alley|lane|street|park|corridor|backdrop|wall|plinth|interior|courtyard|shop|bookshop|kitchen|window|railing|rooftop|arcade|bridge|station|platform|beach|shore|garden|palace|temple|shrine|pavilion|sidewalk|crosswalk|bar|diner|counter|table|desk|sofa|bed|porch|balcony|staircase|elevator|subway|train|bus|car|pier|harbor|alleyway|square|plaza|market|greenhouse|forest|field|hill|road|highway|classroom|library|terrace|veranda|doorway|archway|facade|storefront|parapet";
const LIGHT_NOUNS =
  "softbox|stripbox|light|sunlight|daylight|backlight|rim\\s+light|key\\s+light|fill|flash|strobe|lamp|lamplight|neon|glow|beam|ray|window|sky|shade|shadow|bulb|lantern|reflection|catchlight|sun|moonlight|fluorescent";

const OUTFIT_MOD_NOUN_RE = new RegExp(`^(A|An|The)\\s+([^,.;]{1,60}?)\\s+(${OUTFIT_PROP_NOUNS})\\b(.*)$`, "iu");
const OUTFIT_DIRECT_NOUN_RE = new RegExp(`^(A|An|The)\\s+(${OUTFIT_PROP_NOUNS})\\b(.*)$`, "iu");
const SCENE_MOD_NOUN_RE = new RegExp(`^(A|An|The)\\s+([^,.;]{1,60}?)\\s+(${SCENE_NOUNS})\\b(.*)$`, "iu");
const SCENE_DIRECT_NOUN_RE = new RegExp(`^(A|An|The)\\s+(${SCENE_NOUNS})\\b(.*)$`, "iu");
const LIGHT_MOD_NOUN_RE = new RegExp(`^(A|An|The)\\s+([a-z-]+(?:\\s+[a-z-]+){0,2})\\s+(${LIGHT_NOUNS})\\b(.*)$`, "iu");
const BARE_PARTICIPLE_RE =
  /^(?:Held|Carried|Resting|Tucked|Pinned|Draped|Worn|Placed|Set|Hung|Hanging|Folded|Clipped|Tied|Wrapped|Balanced|Propped|Supported)\b/iu;

function weaveHeadIntoDesc(head, desc, sectionNorm, context = {}) {
  const cleanDesc = desc.replace(/\s+—\s+/gu, ", ").trim();
  if (!head || !NATIVE_CHAR_RE.test(head)) {
    return ensurePeriod(cleanDesc);
  }
  if (mixKey(cleanDesc).includes(mixKey(head))) {
    return ensurePeriod(cleanDesc);
  }
  const starter = lowercaseStarter(cleanDesc);
  const poss = context.gender === "male" ? "His" : "Her";

  if (sectionNorm === "outfit" || sectionNorm === "legwear" || sectionNorm === "props and nails") {
    const modM = OUTFIT_MOD_NOUN_RE.exec(cleanDesc);
    if (modM) {
      return ensurePeriod(`${modM[1]} ${modM[2]} ${head} ${modM[3]}${modM[4]}`);
    }
    const dirM = OUTFIT_DIRECT_NOUN_RE.exec(cleanDesc);
    if (dirM) {
      return ensurePeriod(`${dirM[1]} ${head} ${dirM[2]}${dirM[3]}`);
    }
    if (BARE_PARTICIPLE_RE.test(cleanDesc)) {
      return ensurePeriod(`A ${head} is ${starter}`);
    }
    if (/^No\s+/iu.test(cleanDesc)) {
      return ensurePeriod(`Keeping ${head}, ${starter}`);
    }
    const wearsM = /^(She|He)\s+wears\s+(a|an|the)\s+(.+)$/iu.exec(cleanDesc);
    if (wearsM) {
      return ensurePeriod(`${wearsM[1]} wears ${wearsM[2]} ${head} ${wearsM[3]}`);
    }
    if (sectionNorm === "outfit") return ensurePeriod(`Styled in ${head}, ${starter}`);
    if (sectionNorm === "legwear") return ensurePeriod(`Paired with ${head}, ${starter}`);
    return ensurePeriod(`Featuring ${head}, ${starter}`);
  }

  if (sectionNorm === "scene") {
    const modM = SCENE_MOD_NOUN_RE.exec(cleanDesc);
    if (modM) {
      return ensurePeriod(`${modM[1]} ${modM[2]} ${head} ${modM[3]}${modM[4]}`);
    }
    const dirM = SCENE_DIRECT_NOUN_RE.exec(cleanDesc);
    if (dirM) {
      return ensurePeriod(`${dirM[1]} ${head} ${dirM[2]}${dirM[3]}`);
    }
    return ensurePeriod(`Set in ${head}, ${starter}`);
  }

  if (sectionNorm === "hair and makeup") {
    if (/^No\s+makeup\b/iu.test(cleanDesc)) {
      return ensurePeriod(`Keeping ${head}, ${starter}`);
    }
    const artAdjM = /^(A|An|The)\s+([a-z-]+)\s+(.+)$/iu.exec(cleanDesc);
    if (artAdjM) {
      return ensurePeriod(`${artAdjM[1]} ${artAdjM[2]} ${head} ${artAdjM[3]}`);
    }
    const artM = /^(A|An|The)\s+(.+)$/iu.exec(cleanDesc);
    if (artM) {
      return ensurePeriod(`${artM[1]} ${head} ${artM[2]}`);
    }
    return ensurePeriod(`Styled in ${head}, ${starter}`);
  }

  if (sectionNorm === "pose") {
    if (/^(?:She|He)\s+stands\b/iu.test(cleanDesc)) {
      return ensurePeriod(`Holding a ${head} stance, ${starter}`);
    }
    if (/^(?:Seated|Standing|Leaning|Walking|Turning|Crouching|Resting|Angled|Posed|Facing|Half-turned|Turned)\b/iu.test(cleanDesc)) {
      return ensurePeriod(`Holding ${head}, ${starter}`);
    }
    return ensurePeriod(`Posed in ${head}, ${starter}`);
  }

  if (sectionNorm === "expression") {
    if (
      /^(?:The\s+|Her\s+|His\s+|Eyes|Brows|Upper\s+lids|One\s+brow|Lashes|Lips|Gaze|Mouth|A\s+|An\s+|She\s+|He\s+)/iu.test(
        cleanDesc,
      )
    ) {
      return ensurePeriod(`Showing ${head}, ${starter}`);
    }
    return ensurePeriod(`${poss} ${head} expression shows ${starter}`);
  }

  if (sectionNorm === "light") {
    const lightM = LIGHT_MOD_NOUN_RE.exec(cleanDesc);
    if (lightM) {
      return ensurePeriod(`${lightM[1]} ${lightM[2]} ${head} ${lightM[3]}${lightM[4]}`);
    }
    const litByM = /^(Lit|Illuminated)\s+by\s+(.+)$/iu.exec(cleanDesc);
    if (litByM) {
      return ensurePeriod(`${litByM[1]} by ${head}, ${litByM[2]}`);
    }
    return ensurePeriod(`Lit by ${head}, ${starter}`);
  }

  if (sectionNorm === "optics") {
    const shotOnM = /^Shot\s+on\s+(.+)$/iu.exec(cleanDesc);
    if (shotOnM) {
      return ensurePeriod(`Shot on ${head} with ${shotOnM[1]}`);
    }
    const shotWithM = /^Shot\s+with\s+(.+)$/iu.exec(cleanDesc);
    if (shotWithM) {
      return ensurePeriod(`Shot with ${head}, ${shotWithM[1]}`);
    }
    return ensurePeriod(`Shot with ${head}, ${starter}`);
  }

  if (sectionNorm === "camera") {
    const framedM = /^Framed\s+(.+)$/iu.exec(cleanDesc);
    if (framedM) {
      return ensurePeriod(`Framed in ${head}, ${framedM[1]}`);
    }
    const shotM = /^Shot\s+(.+)$/iu.exec(cleanDesc);
    if (shotM) {
      return ensurePeriod(`Shot in ${head}, ${shotM[1]}`);
    }
    return ensurePeriod(`Framed in ${head}, ${starter}`);
  }

  if (sectionNorm === "style") {
    const artAdjM = /^(A|An|The)\s+([a-z-]+)\s+(.+)$/iu.exec(cleanDesc);
    if (artAdjM) {
      return ensurePeriod(`${artAdjM[1]} ${artAdjM[2]} ${head} ${artAdjM[3]}`);
    }
    return ensurePeriod(`Styled with ${head} restraint, ${starter}`);
  }

  return ensurePeriod(`Featuring ${head}, ${starter}`);
}

function stripFilmBrandsForSoul(text) {
  let out = text
    .replace(/(?:\bshot\s+on\s+)?\b(?:Kodak|Fujifilm|Fuji|CineStill|Ilford|Agfa|Lomography)\b[^,.]*(?=[,.])/giu, (m) =>
      /\bshot\s+on\b/iu.test(m) ? "Shot on analog film" : "Analog film",
    )
    .replace(SOUL_FILM_BRAND_RE, "")
    .replace(/\bShot on\s+(?:,|\.|with)\b/giu, "Analog film look with")
    .replace(/\bShot on\s*$/giu, "Analog film look")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .replace(/,\s*,/gu, ",")
    .trim();
  for (const [re, replacement] of SOUL_BEAUTY_TOKEN_MAP) {
    out = out.replace(re, replacement);
  }
  return out;
}

function isLowResMedium(mediumSentence, finishSection) {
  const finText = finishSection ? finishSection.rawLines.join(" ") : "";
  if (/\bnative resolution\b|\bno individual pores\b/iu.test(finText)) return true;
  return /\b(?:camcorder|vhs|handycam|dv\s+tape|low-res|disposable(?:\s+camera)?)\b/iu.test(
    mediumSentence,
  );
}

function buildSeedreamFinish({ hasPerson, lowRes, hasQuotedCopy, finishSection }) {
  const noTextPart = hasQuotedCopy ? "" : "on-screen text, ";
  const finText = finishSection ? finishSection.rawLines.join(" ") : "";
  const wherePhrase = /\bphotographed\s+in\s+a\s+studio\b/iu.test(finText) ? "in a studio" : "on location";
  if (lowRes) {
    const resolutionLine =
      finishSection?.items.find((item) => /resolution|no individual pores/iu.test(item.desc))?.desc ??
      "Soft edges and smeared fine texture, the resolution of a 480-line camcorder.";
    const cleanRes = ensurePeriod(resolutionLine.replace(/\s+—\s+/gu, ", "));
    if (hasPerson) {
      return [
        cleanRes,
        `This is a real person photographed ${wherePhrase}, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark, collage border or extra fingers.`,
      ];
    }
    return [
      cleanRes,
      `This is a real photograph shot ${wherePhrase}, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark or collage border.`,
    ];
  }

  if (hasPerson) {
    return [
      "Ultra-realistic photographic detail with real skin pores and real fabric weave.",
      `This is a real person photographed ${wherePhrase}, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark, collage border or extra fingers.`,
    ];
  }

  return [
    "Ultra-realistic photographic detail with real surface texture and natural material wear.",
    `This is a real photograph shot ${wherePhrase}, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark or collage border.`,
  ];
}

function orderedBodySections(sections, preferredOrder) {
  const skip = new Set(["identity reference", "finish", "keep"]);
  const byNorm = new Map();
  const extras = [];
  for (const sec of sections) {
    if (skip.has(sec.norm)) continue;
    if (preferredOrder.includes(sec.norm)) {
      if (!byNorm.has(sec.norm)) byNorm.set(sec.norm, sec);
      else byNorm.get(sec.norm).items.push(...sec.items);
    } else {
      extras.push(sec);
    }
  }
  const ordered = [];
  for (const norm of preferredOrder) {
    if (norm === "light" && extras.length) {
      ordered.push(...extras);
    }
    if (byNorm.has(norm)) ordered.push(byNorm.get(norm));
  }
  if (!byNorm.has("light") && !preferredOrder.includes("light") && extras.length) {
    ordered.push(...extras);
  }
  return ordered;
}

function scriptCoverage(text) {
  return {
    hangul: SCRIPT_HANGUL_RE.test(text),
    han: SCRIPT_HAN_RE.test(text),
    kana: SCRIPT_KANA_RE.test(text),
  };
}

function countNativeChunks(text) {
  return (text.match(NATIVE_CHUNK_G_RE) ?? []).length;
}

function compressSentenceForSoul(sentence) {
  const semiMatch = /;\s*[^.;!?]+(?=[.!?]?$)/u.exec(sentence);
  if (semiMatch && !NATIVE_CHAR_RE.test(semiMatch[0])) {
    const withoutSemicolon = sentence.slice(0, semiMatch.index).trim();
    if (withoutSemicolon.length > 15) return ensurePeriod(withoutSemicolon);
  }
  const trailMatch = /,\s*(?:so|while|keeping|with\s+only|leaving|casting)\s+[^,.!?]+(?=[.!?]?$)/iu.exec(sentence);
  if (trailMatch && !NATIVE_CHAR_RE.test(trailMatch[0])) {
    const withoutTrailing = sentence.slice(0, trailMatch.index).trim();
    if (withoutTrailing.length > 15) return ensurePeriod(withoutTrailing);
  }
  return sentence;
}

const SUB_CLAUSE_TAIL_RE =
  /\s*,?\s*\b(?:while|so\s+that|so\s+the|as\s+the|as\s+if|keeping|leaving|creating|allowing|giving|showing|pulling|rendered\s+with|framed\s+with)\b[^.!?]+(?=[.!?]$)/iu;
const PREP_TAIL_RE =
  /\s+(?:,\s*)?\b(?:under|with|without|inside|across|along|beneath|against|behind|around|through|beside|near|at|in|from)\b\s+[^.!?,;]{8,}(?=[.!?]$)/iu;
const COORD_TAIL_RE = /\s*,\s*(?:and\s+)?[^,.;!?]{14,}(?=[.!?]$)/iu;
const DANGLING_END_RE =
  /\b(?:a|an|the|that|this|these|those|which|who|whose|and|or|but|with|to|of|in|on|at|for|from|as|so|everything|its|her|his|their|my|your|our)$/iu;

function compressEntriesProgressively(entries, maxBytes, satisfiesMix, { skipLayers = new Set(["identity", "finish"]) } = {}) {
  const join = (list) => list.map((e) => e.text).filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
  let active = entries.map((e) => ({ ...e }));

  const tryUpdateAt = (idx, candidateText) => {
    const curEntry = active[idx];
    if (!candidateText || candidateText === curEntry.text || candidateText.length >= curEntry.text.length) return false;
    if (DANGLING_END_RE.test(candidateText.replace(/[.!?。]+$/u, "").trim())) return false;
    if (curEntry.anchorHead && !mixKey(candidateText).includes(mixKey(curEntry.anchorHead))) return false;
    const trial = active.map((x, j) => (j === idx ? { ...x, text: candidateText } : x));
    if (!satisfiesMix(trial)) return false;
    active = trial;
    return true;
  };

  for (const stage of ["safe", "sub", "prep", "coord"]) {
    let passChanged = true;
    while (passChanged && Buffer.byteLength(join(active), "utf8") > maxBytes) {
      passChanged = false;
      for (let i = active.length - 1; i >= 0; i -= 1) {
        if (Buffer.byteLength(join(active), "utf8") <= maxBytes) break;
        if (skipLayers.has(active[i].layer)) continue;
        const cur = active[i].text;
        const minStart = active[i].anchorHead
          ? Math.max(0, cur.indexOf(active[i].anchorHead)) + active[i].anchorHead.length
          : 10;
        let next = cur;
        if (stage === "safe") {
          next = compressSentenceForSoul(cur);
          if (next === cur) next = trimPureEnglishTrailingClause(cur);
        } else if (stage === "sub") {
          const m = SUB_CLAUSE_TAIL_RE.exec(cur);
          if (m && m.index >= Math.max(20, minStart + 10)) next = ensurePeriod(cur.slice(0, m.index).trim());
        } else if (stage === "prep") {
          const m = PREP_TAIL_RE.exec(cur);
          if (m && m.index >= Math.max(20, minStart + 10)) next = ensurePeriod(cur.slice(0, m.index).trim());
        } else if (stage === "coord") {
          const m = COORD_TAIL_RE.exec(cur);
          if (m && m.index >= Math.max(22, minStart + 12)) next = ensurePeriod(cur.slice(0, m.index).trim());
        }
        if (tryUpdateAt(i, next)) passChanged = true;
      }
    }
  }

  return active;
}

function trimSoulSentencesToCap(entries, maxBytes, preserveThreeScripts) {
  const join = (list) => list.map((e) => e.text).filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
  const initialCombined = join(entries);
  const initCov = scriptCoverage(initialCombined);
  const minChunks = Math.min(10, countNativeChunks(initialCombined));
  const keepsScripts = (candidateList) => {
    if (!preserveThreeScripts) return true;
    const combined = join(candidateList);
    const cov = scriptCoverage(combined);
    return (
      (!initCov.hangul || cov.hangul) &&
      (!initCov.han || cov.han) &&
      (!initCov.kana || cov.kana) &&
      countNativeChunks(combined) >= minChunks
    );
  };

  let current = entries.map((e) => ({ ...e }));
  if (Buffer.byteLength(join(current), "utf8") <= maxBytes) return join(current);

  const priorityOrder = [2, 1];
  for (const prio of priorityOrder) {
    let changed = true;
    while (changed && Buffer.byteLength(join(current), "utf8") > maxBytes) {
      changed = false;
      for (let i = current.length - 1; i >= 0; i -= 1) {
        if (Buffer.byteLength(join(current), "utf8") <= maxBytes) return join(current);
        if (current[i].priority !== prio) continue;
        let compressed = compressSentenceForSoul(current[i].text);
        if (compressed === current[i].text) compressed = trimPureEnglishTrailingClause(current[i].text);
        if (compressed !== current[i].text) {
          const trial = current.map((e, idx) => (idx === i ? { ...e, text: compressed } : e));
          if (keepsScripts(trial)) {
            current = trial;
            changed = true;
          }
        }
      }
    }
  }

  for (const prio of priorityOrder) {
    for (let i = current.length - 1; i >= 0; i -= 1) {
      if (Buffer.byteLength(join(current), "utf8") <= maxBytes) return join(current);
      if (current[i].priority !== prio) continue;
      const trial = current.filter((_, idx) => idx !== i);
      if (keepsScripts(trial)) {
        current = trial;
        continue;
      }
      if (preserveThreeScripts) {
        const chunks = current[i].text.match(NATIVE_CHUNK_G_RE) ?? [];
        const sameLayerIdx = trial.findIndex((e) => e.layer && e.layer === current[i].layer);
        const targetIdx =
          sameLayerIdx >= 0
            ? sameLayerIdx
            : trial.findIndex((e) => e.layer !== "medium" && e.layer !== "identity" && e.layer !== "finish");
        if (chunks.length > 0 && targetIdx >= 0) {
          const trialText = join(trial);
          const trialCov = scriptCoverage(trialText);
          const needed =
            (!trialCov.kana && chunks.find((c) => SCRIPT_KANA_RE.test(c))) ||
            (!trialCov.hangul && chunks.find((c) => SCRIPT_HANGUL_RE.test(c))) ||
            (!trialCov.han && chunks.find((c) => SCRIPT_HAN_RE.test(c))) ||
            chunks[0];
          const targetText = trial[targetIdx].text.replace(/[.!?。]+$/u, "");
          const rescuedTrial = trial.map((e, idx) =>
            idx === targetIdx ? { ...e, text: `${targetText} with ${needed}.` } : e,
          );
          if (
            keepsScripts(rescuedTrial) &&
            Buffer.byteLength(join(rescuedTrial), "utf8") < Buffer.byteLength(join(current), "utf8")
          ) {
            current = rescuedTrial;
          }
        }
      }
    }
  }

  if (Buffer.byteLength(join(current), "utf8") > maxBytes) {
    current = compressEntriesProgressively(current, maxBytes, keepsScripts);
  }

  if (Buffer.byteLength(join(current), "utf8") > maxBytes) {
    const finishIdx = current.findIndex((e) => e.layer === "finish");
    if (finishIdx >= 0) {
      for (const shorter of ["Natural skin texture, a real photograph.", "Real photograph."]) {
        if (Buffer.byteLength(join(current), "utf8") <= maxBytes) break;
        if (current[finishIdx].text.length > shorter.length) {
          const trial = current.map((e, idx) => (idx === finishIdx ? { ...e, text: shorter } : e));
          if (keepsScripts(trial)) current = trial;
        }
      }
    }
  }

  return join(current);
}

const SAFE_TRAILING_CLAUSE_RES = [
  /;\s*[^.;!?]+(?=[.!?]?$)/u,
  /\s*,\s*(?:while|where|when|though|although|so\s+(?:that|the|her|his|its?|nothing|each|every)|as\s+(?:it|the|she|he|if)|and\s+(?:the|her|his|its?)\s+[a-z]+\s+[a-z]+|each\s+with|with\s+(?:only|no|nothing|zero|a|an|the|fine|small|soft|gentle)|the\s+camera\s+(?:at|on|set)|(?:a\s+few|her|his)\s+(?:[a-z-]+\s+){1,4}(?:falling|drifting|moving|resting|just\s+past)|(?:lightly\s+|gently\s+|softly\s+)?(?:leaving|catching|keeping|holding|casting|sitting|softening|framing|resting|creating|allowing|giving|pulling|showing|turning|leading|making|adding|letting|falling|hanging|standing|leaning|looking|opening|closing|drawing|lifting|dropping|spreading|fading|rolling|melting|blending|curving|reaching|passing|trailing|floating|tied|aged|kept|placed|retouched|pulled|set|worn|held|lit|framed|paired|warmed))\b[^,.;!?]*(?=[.!?]?$)/iu,
  /\s+(?:while\s+(?:she|he|it|the)|rather\s+than|without\s+[a-z]+ing)\b[^,.;!?]*(?=[.!?]?$)/iu,
];

function trimPureEnglishTrailingClause(sentence) {
  for (const re of SAFE_TRAILING_CLAUSE_RES) {
    const match = re.exec(sentence);
    if (!match) continue;
    if (NATIVE_CHAR_RE.test(match[0])) continue;
    const trimmed = sentence.slice(0, match.index).trim();
    if (trimmed.length >= 20) {
      return ensurePeriod(trimmed);
    }
  }
  return sentence;
}

function trimSeedreamToWordBudget(entries, maxWords = 599, maxCodepoints = 4500) {
  const join = (list) => list.map((e) => e.text).filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
  let current = entries.map((e) => ({ ...e, text: (e.text || "").replace(/\s+/gu, " ").trim() })).filter((e) => e.text);

  const overBudget = (list) => {
    const text = join(list);
    return countWords(text) > maxWords || countCodepoints(text) > maxCodepoints;
  };
  if (!overBudget(current)) return current;

  for (const prio of [2, 1]) {
    let changed = true;
    while (changed && overBudget(current)) {
      changed = false;
      for (let i = current.length - 1; i >= 0; i -= 1) {
        if (!overBudget(current)) break;
        if (current[i].priority !== prio) continue;
        const compressed = trimPureEnglishTrailingClause(current[i].text);
        if (compressed !== current[i].text) {
          current[i] = { ...current[i], text: compressed };
          changed = true;
        }
      }
    }
  }

  for (const prio of [2, 1]) {
    for (let i = current.length - 1; i >= 0; i -= 1) {
      if (!overBudget(current)) break;
      if (current[i].priority !== prio) continue;
      if (!NATIVE_CHAR_RE.test(current[i].text)) {
        current.splice(i, 1);
      }
    }
  }

  return current;
}

const SEEDREAM_CHUNK_ENRICHMENTS = [
  [/\bmorning daylight\b/iu, "morning 자연광 daylight"],
  [/\bdaylight\b/iu, "자연광 daylight"],
  [/\ba little shine\b/iu, "a little 은은한 광택 shine"],
  [/\bphone selfie\b/iu, "phone 셀카 selfie"],
  [/\bstretches the frame edges\b/iu, "adds slight 广角 stretch to the frame edges"],
  [/\bsoft shadows?\b/iu, "やわらかい影"],
];

function buildSpansFromEntries(entries) {
  const spans = [];
  let cursor = 0;
  const parts = [];
  for (let i = 0; i < entries.length; i += 1) {
    const text = (entries[i].text || "").replace(/\s+/gu, " ").trim();
    if (!text) continue;
    if (parts.length > 0) cursor += 1;
    const start = cursor;
    const end = start + text.length;
    spans.push({ layer: entries[i].layer ?? "body", index: spans.length, start, end, text });
    parts.push(text);
    cursor = end;
  }
  return { prompt: parts.join(" "), sentence_spans: spans };
}

function hasSeedreamMinMix(prompt) {
  const trimmed = prompt.trim();
  const firstSentence = trimmed.split(/[.!?\n]/u)[0] ?? "";
  if (NOT_PHOTO_OPENER_RE.test(firstSentence) || /^\p{Script=Han}/u.test(trimmed)) return true;
  const body = prompt.replace(UNQUOTE_G_RE, '""').replace(SEEDREAM_REF_SENTENCE_G_RE, " ");
  const chunkCount = countNativeChunks(body);
  const units = body.split(/\s+/u).filter((token) => token && !NATIVE_CHAR_RE.test(token)).length + chunkCount;
  const minChunks = Math.min(20, Math.max(10, Math.ceil(units / 10)));
  if (chunkCount < minChunks) return false;
  const cov = scriptCoverage(body);
  return cov.hangul && cov.han && cov.kana;
}

function ensureSeedreamMinMixEntries(entries, hasPerson) {
  const built = buildSpansFromEntries(entries);
  if (!hasPerson || hasSeedreamMinMix(built.prompt)) return built;
  const updated = entries.map((e) => ({ ...e }));
  const enrichedIndices = new Set();
  for (const [pattern, replacement] of SEEDREAM_CHUNK_ENRICHMENTS) {
    const replNativeChunks = replacement.match(NATIVE_CHUNK_G_RE) ?? [];
    for (let i = 0; i < updated.length; i += 1) {
      if (enrichedIndices.has(i)) continue;
      if (updated[i].layer === "identity reference" || updated[i].layer === "finish") continue;
      const entryKey = mixKey(updated[i].text);
      if (replNativeChunks.some((tok) => entryKey.includes(mixKey(tok)))) continue;
      if (NATIVE_CHAR_RE.test(replacement) && pattern.test(updated[i].text)) {
        const candidate = updated[i].text.replace(pattern, replacement);
        if (candidate !== updated[i].text) {
          updated[i] = { ...updated[i], text: candidate };
          enrichedIndices.add(i);
          const trial = buildSpansFromEntries(updated);
          if (hasSeedreamMinMix(trial.prompt)) return trial;
          break;
        }
      }
    }
  }
  return buildSpansFromEntries(updated);
}

function lowerToSeedream(parsed, rawText, ref) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const identityText = idSec ? idSec.rawLines.join(" ") : "";
  const allBodyText = parsed.sections
    .filter((s) => s.norm !== "identity reference" && s.norm !== "finish")
    .flatMap((s) => s.rawLines)
    .join(" ");
  const gender = detectGender(parsed.mediumSentence, identityText, allBodyText);
  const hasPerson =
    Boolean(idSec) ||
    /\b(?:wom[ae]n|m[ae]n|girls?|boys?|persons?|people|models?|students?|she|he|her|his)\b/iu.test(
      `${parsed.mediumSentence} ${allBodyText}`,
    );

  const entries = [];
  if (parsed.mediumSentence) entries.push({ text: parsed.mediumSentence, priority: 0, layer: "medium" });

  if (idSec) {
    if (ref === "keep") {
      entries.push({ text: SEEDREAM_REF_KEEP, priority: 0, layer: "identity reference" });
    } else {
      for (const s of extractNoRefIdentity(identityText, gender, { concise: false })) {
        entries.push({ text: s, priority: 0, layer: "identity reference" });
      }
    }
  }

  const protectedSections = new Set(["optics", "light", "camera", "props and nails"]);
  const bodySections = orderedBodySections(parsed.sections, SEEDREAM_SECTION_ORDER);
  for (const sec of bodySections) {
    const prio = protectedSections.has(sec.norm) ? 1 : 2;
    for (const item of sec.items) {
      let desc = item.desc;
      if (sec.norm === "camera") {
        desc = cleanCameraRatio(desc);
      }
      if (!desc) continue;
      entries.push({ text: weaveHeadIntoDesc(item.head, desc, sec.norm, { gender }), priority: prio, layer: sec.norm });
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  const hasQuotedCopy = QUOTED_COPY_RE.test(rawText);
  for (const s of buildSeedreamFinish({ hasPerson, lowRes, hasQuotedCopy, finishSection: finSec })) {
    entries.push({ text: s, priority: 0, layer: "finish" });
  }

  const budgetedEntries = trimSeedreamToWordBudget(entries, 599, 4500);
  return ensureSeedreamMinMixEntries(budgetedEntries, hasPerson);
}

function lowerToSoul(parsed, ref) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const identityText = idSec ? idSec.rawLines.join(" ") : "";
  const allBodyText = parsed.sections
    .filter((s) => s.norm !== "identity reference" && s.norm !== "finish")
    .flatMap((s) => s.rawLines)
    .join(" ");
  const gender = detectGender(parsed.mediumSentence, identityText, allBodyText);
  const hasPerson =
    Boolean(idSec) ||
    /\b(?:wom[ae]n|m[ae]n|girls?|boys?|persons?|people|models?|students?|she|he|her|his)\b/iu.test(
      `${parsed.mediumSentence} ${allBodyText}`,
    );

  const entries = [];
  if (parsed.mediumSentence) {
    entries.push({ text: stripFilmBrandsForSoul(parsed.mediumSentence), priority: 0, layer: "medium" });
  }

  if (idSec && ref === "none") {
    const conciseId = extractNoRefIdentity(identityText, gender, { concise: true });
    if (conciseId) entries.push({ text: conciseId, priority: 0, layer: "identity" });
  }

  const highPrio = new Set(["light", "optics", "camera", "pose", "outfit"]);
  const bodySections = orderedBodySections(parsed.sections, SOUL_SECTION_ORDER);
  const claimedHeadKeys = new Set();
  for (const sec of bodySections) {
    let anchorIdx = sec.items.findIndex(
      (it) => it.head && NATIVE_CHAR_RE.test(it.head) && !claimedHeadKeys.has(mixKey(it.head)),
    );
    if (anchorIdx < 0) {
      anchorIdx = sec.items.findIndex((it) => it.head && NATIVE_CHAR_RE.test(it.head));
    }
    if (anchorIdx < 0) anchorIdx = 0;

    const nonAnchorPrio = highPrio.has(sec.norm) ? 1 : 2;
    for (let idx = 0; idx < sec.items.length; idx += 1) {
      const item = sec.items[idx];
      let desc = item.desc;
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = desc.replace(ANTI_CG_PHRASE_RE, "");
      desc = stripFilmBrandsForSoul(desc);
      if (!desc) continue;
      const head = item.head && NATIVE_CHAR_RE.test(item.head) ? stripFilmBrandsForSoul(item.head) : null;
      const sentence = weaveHeadIntoDesc(head, desc, sec.norm, { gender });
      if (idx === anchorIdx) {
        const anchorHead = head && NATIVE_CHAR_RE.test(head) ? head : null;
        if (anchorHead) claimedHeadKeys.add(mixKey(anchorHead));
        entries.push({ text: sentence, priority: 0, anchorHead, layer: sec.norm });
      } else {
        entries.push({ text: sentence, priority: nonAnchorPrio, anchorHead: null, layer: sec.norm });
      }
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  const tail = hasPerson && !lowRes
    ? "Natural skin texture, visible pores, a real photograph."
    : "A real photograph.";
  entries.push({ text: tail, priority: 0, layer: "finish" });

  const fullText = entries.map((e) => e.text).join(" ");
  const cov = scriptCoverage(fullText);
  const preserveThreeScripts = hasPerson && cov.hangul && cov.han && cov.kana;
  return trimSoulSentencesToCap(entries, 2000, preserveThreeScripts);
}

const NANO_IDENTITY_GLOSS_MAP = [
  [/小脸/gu, "a small face"],
  [/오똑한\s*콧대/gu, "a defined nose bridge"],
  [/턱선/gu, "jawline"],
  [/맑고\s*흰\s*피부/gu, "clear, fair skin"],
  [/피부/gu, "skin"],
  [/8등신/gu, "8-head proportions"],
  [/小头/gu, "a small head"],
  [/直角肩/gu, "level shoulders"],
  [/天鹅颈/gu, "a long neck"],
  [/얼굴형/gu, "face shape"],
  [/이목구비/gu, "facial features"],
];

function glossNanoIdentity(text) {
  let out = text;
  for (const [re, replacement] of NANO_IDENTITY_GLOSS_MAP) {
    out = out.replace(re, replacement);
  }
  return out
    .replace(/\bwith\s+a\s+small\s+face/giu, "with a small face")
    .replace(/\ba\s+(defined|clean)\s+(?:a\s+)?/giu, "a $1 ")
    .replace(/\ba\s+a\s+/giu, "a ")
    .replace(/\s{2,}/gu, " ")
    .trim();
}

function makeNanoOpener(mediumSentence) {
  const s = (mediumSentence || "").trim();
  if (!s) return "Create a real photograph.";
  const replaced = s.replace(/^(?:this\s+is\s+)?(an?|the)\s+/iu, (_, art) => `Create ${art.toLowerCase()} `);
  if (replaced !== s) return ensurePeriod(replaced);
  if (/^(?:create|make|generate|shoot|photograph)\b/iu.test(s)) return ensurePeriod(capitalizeFirst(s));
  return ensurePeriod(`Create ${lowercaseStarter(s)}`);
}

function lowerToNanoBanana(parsed, ref) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const identityText = idSec ? idSec.rawLines.join(" ") : "";
  const allBodyText = parsed.sections
    .filter((s) => s.norm !== "identity reference" && s.norm !== "finish")
    .flatMap((s) => s.rawLines)
    .join(" ");
  const gender = detectGender(parsed.mediumSentence, identityText, allBodyText);
  const hasPerson =
    Boolean(idSec) ||
    /\b(?:wom[ae]n|m[ae]n|girls?|boys?|persons?|people|models?|students?|she|he|her|his)\b/iu.test(
      `${parsed.mediumSentence} ${allBodyText}`,
    );

  const openerParts = [makeNanoOpener(parsed.mediumSentence)];
  if (idSec && ref === "keep") {
    const possessive = gender === "male" ? "his" : "her";
    openerParts.push(`Use the attached photo for ${possessive} face; everything else comes from this description.`);
  }
  const para1 = openerParts.join(" ").trim();

  const collectSection = (norms, cleanRatio = false) => {
    const out = [];
    for (const sec of parsed.sections) {
      if (!norms.includes(sec.norm)) continue;
      for (const item of sec.items) {
        let desc = item.desc.replace(/\s+—\s+/gu, ", ").replace(ANTI_CG_PHRASE_RE, "").trim();
        if (cleanRatio) desc = cleanCameraRatio(desc);
        if (!desc) continue;
        desc = restoreEnglishClauseSubject(desc, sec.norm);
        out.push(ensurePeriod(capitalizeFirst(desc)));
      }
    }
    return out;
  };

  const bgSentences = collectSection(["scene"]);
  const midSentences = collectSection(["light"]);
  const fgSentences = [];
  if (idSec && ref === "none") {
    for (const s of extractNoRefIdentity(identityText, gender, { concise: false })) {
      fgSentences.push(ensurePeriod(glossNanoIdentity(s)));
    }
  }
  fgSentences.push(
    ...collectSection(["pose", "props and nails", "expression", "hair and makeup", "outfit", "legwear", "style"]),
  );

  const stageBlocks = [];
  if (bgSentences.length) stageBlocks.push(`Background: ${bgSentences.join(" ")}`);
  if (midSentences.length) stageBlocks.push(`Midground: ${midSentences.join(" ")}`);
  if (fgSentences.length) stageBlocks.push(`Foreground: ${fgSentences.join(" ")}`);
  const para2 = stageBlocks.join(" ").trim();

  const captureParts = [...collectSection(["camera"], true), ...collectSection(["optics"])];
  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  const closer = lowRes
    ? hasPerson
      ? "Soft edges and authentic low-resolution texture: a real photograph of a real person."
      : "Soft edges and authentic low-resolution texture: a real photograph."
    : hasPerson
      ? "Photorealistic, with natural skin texture and visible pores: a real photograph of a real person."
      : "Photorealistic, with natural surface texture and material detail: a real photograph.";
  captureParts.push(closer);
  const para3 = captureParts.join(" ").trim();

  return [para1, para2, para3].filter(Boolean).join("\n\n");
}

function extractAspectRatio(parsed, hasPerson) {
  const camSec = parsed.sectionMap.get("camera");
  const camText = camSec ? camSec.rawLines.join(" ") : "";
  const match = KNOWN_RATIO_RE.exec(camText) ?? KNOWN_RATIO_RE.exec(parsed.mediumSentence);
  if (match) return match[0].replace(/\s+/gu, "").replace("：", ":");
  return hasPerson ? "3:4" : "4:3";
}

function lowerToMidjourney(parsed, rawText, ref) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const identityText = idSec ? idSec.rawLines.join(" ") : "";
  const allBodyText = parsed.sections
    .filter((s) => s.norm !== "identity reference" && s.norm !== "finish")
    .flatMap((s) => s.rawLines)
    .join(" ");
  const gender = detectGender(parsed.mediumSentence, identityText, allBodyText);
  const hasPerson =
    Boolean(idSec) ||
    /\b(?:wom[ae]n|m[ae]n|girls?|boys?|persons?|people|models?|students?|she|he|her|his)\b/iu.test(
      `${parsed.mediumSentence} ${allBodyText}`,
    );
  const ratio = extractAspectRatio(parsed, hasPerson);
  const hasQuotedCopy = QUOTED_COPY_RE.test(rawText);
  const exclusions = hasQuotedCopy
    ? "illustration, anime, 3d render, cgi, watermark"
    : "illustration, anime, 3d render, cgi, text, watermark";
  const flagTail = ` --ar ${ratio} --raw --no ${exclusions}`;
  const maxBodyBytes = Math.max(400, 1500 - Buffer.byteLength(flagTail, "utf8"));

  const entries = [];
  if (parsed.mediumSentence) {
    entries.push({ text: parsed.mediumSentence.replace(ANTI_CG_PHRASE_RE, ""), priority: 0, anchorHead: null, layer: "medium" });
  }
  if (idSec && ref === "none") {
    const conciseId = extractNoRefIdentity(identityText, gender, { concise: true });
    if (conciseId) entries.push({ text: conciseId, priority: 0, anchorHead: null, layer: "identity" });
  }

  const bodySections = orderedBodySections(parsed.sections, SOUL_SECTION_ORDER);
  const claimedHeadKeys = new Set();
  for (const sec of bodySections) {
    let anchorIdx = sec.items.findIndex(
      (it) => it.head && NATIVE_CHAR_RE.test(it.head) && !claimedHeadKeys.has(mixKey(it.head)),
    );
    if (anchorIdx < 0) {
      anchorIdx = sec.items.findIndex((it) => it.head && NATIVE_CHAR_RE.test(it.head));
    }
    if (anchorIdx < 0) anchorIdx = 0;

    let opticsSecondPrioritized = false;
    for (let idx = 0; idx < sec.items.length; idx += 1) {
      const item = sec.items[idx];
      let desc = item.desc;
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = desc.replace(ANTI_CG_PHRASE_RE, "").replace(/--[a-z]+\b/giu, "").trim();
      if (!desc) continue;
      const text = weaveHeadIntoDesc(item.head, desc, sec.norm, { gender });
      if (idx === anchorIdx) {
        const anchorHead = item.head && NATIVE_CHAR_RE.test(item.head) ? item.head : null;
        if (anchorHead) claimedHeadKeys.add(mixKey(anchorHead));
        entries.push({ text, priority: 0, anchorHead, layer: sec.norm });
      } else if (sec.norm === "optics" && !opticsSecondPrioritized) {
        opticsSecondPrioritized = true;
        entries.push({ text, priority: 1, anchorHead: null, layer: sec.norm });
      } else {
        entries.push({ text, priority: 2, anchorHead: null, layer: sec.norm });
      }
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  entries.push({
    text: hasPerson && !lowRes ? "Real photograph, natural skin texture." : "Real photograph.",
    priority: 0,
    anchorHead: null,
    layer: "finish",
  });

  const joinActive = (arr) => arr.map((e) => e.text).filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
  const fullText = joinActive(entries);
  const initCov = scriptCoverage(fullText);
  const minChunks = Math.min(10, countNativeChunks(fullText));
  const preserveThreeScripts = hasPerson && (initCov.hangul || initCov.han || initCov.kana);
  const satisfiesMix = (arr) => {
    if (!preserveThreeScripts) return true;
    const str = joinActive(arr);
    const cov = scriptCoverage(str);
    return (
      (!initCov.hangul || cov.hangul) &&
      (!initCov.han || cov.han) &&
      (!initCov.kana || cov.kana) &&
      countNativeChunks(str) >= minChunks
    );
  };

  let active = entries.map((e) => ({ ...e }));

  // Drop priority 2 first, then priority 1 (keeping primary Optics lines when budget permits).
  // If a dropped non-anchor sentence carries the last instance of a script (e.g. やわらかい影 on a 2nd Light line), rescue that native chunk onto its section's anchor sentence first.
  for (const dropPrio of [2, 1]) {
    for (let i = active.length - 1; i >= 0; i -= 1) {
      if (Buffer.byteLength(joinActive(active), "utf8") <= maxBodyBytes) break;
      if (active[i].priority !== dropPrio) continue;
      const without = active.filter((_, idx) => idx !== i);
      if (satisfiesMix(without)) {
        active = without;
        continue;
      }
      if (preserveThreeScripts) {
        const chunks = active[i].text.match(NATIVE_CHUNK_G_RE) ?? [];
        const anchorIdx = without.findIndex((e) => e.layer === active[i].layer && e.priority === 0);
        const targetIdx = anchorIdx >= 0 ? anchorIdx : without.findIndex((e) => e.priority === 0 && e.layer !== "medium" && e.layer !== "finish");
        if (chunks.length > 0 && targetIdx >= 0) {
          const rescuedChunk = chunks.find((c) => SCRIPT_KANA_RE.test(c)) ?? chunks[0];
          const targetText = without[targetIdx].text.replace(/[.!?。]+$/u, "");
          const rescuedTrial = without.map((e, idx) =>
            idx === targetIdx ? { ...e, text: `${targetText} with ${rescuedChunk}.` } : e,
          );
          if (satisfiesMix(rescuedTrial)) {
            active = rescuedTrial;
          }
        }
      }
    }
  }

  // Compress anchor sentences progressively while preserving every layer's anchorHead and script/chunk floor.
  active = compressEntriesProgressively(active, maxBodyBytes, satisfiesMix, { skipLayers: new Set(["finish"]) });

  const tryUpdateAt = (idx, candidateText) => {
    const curEntry = active[idx];
    if (!candidateText || candidateText === curEntry.text || candidateText.length >= curEntry.text.length) return false;
    if (DANGLING_END_RE.test(candidateText.replace(/[.!?。]+$/u, "").trim())) return false;
    if (curEntry.anchorHead && !mixKey(candidateText).includes(mixKey(curEntry.anchorHead))) return false;
    const trial = active.map((x, j) => (j === idx ? { ...x, text: candidateText } : x));
    if (!satisfiesMix(trial)) return false;
    active = trial;
    return true;
  };

  // Final compact lead-in and closer trim if still a few bytes over 1,500B.
  if (Buffer.byteLength(joinActive(active), "utf8") > maxBodyBytes) {
    const finishIdx = active.findIndex((e) => e.layer === "finish");
    if (finishIdx >= 0 && active[finishIdx].text !== "Real photograph.") {
      tryUpdateAt(finishIdx, "Real photograph.");
    }
    for (let i = 0; i < active.length; i += 1) {
      if (Buffer.byteLength(joinActive(active), "utf8") <= maxBodyBytes) break;
      const compacted = active[i].text.replace(
        /^(?:With|For|In|Framed in|Shot with|Shot on|Lit by|Posed in|Showing|Styled in|Styled with|Featuring|Wearing|Paired with|Set in|Keeping|Holding)\s+([^,]{1,40}),\s+/u,
        "$1: ",
      );
      tryUpdateAt(i, compacted);
    }
  }

  const body = trimSoulSentencesToCap(active, maxBodyBytes, preserveThreeScripts);
  return `${body}${flagTail}`.trim();
}

const FLUX_GEAR_REWRITES = [
  // Medium-format digital backs & bodies (longest/most-specific first)
  [/\b(?:Hasselblad\s+(?:503CW(?:\s+medium-format\s+V-system\s+body)?|H3DII-39|H6D(?:-100c)?|X2D\s*100C|X2D|907X(?:\s*50C)?)|Phase\s+One\s+(?:P45\+?|IQ4(?:\s*150MP)?)(?:\s+\d{2,3}-megapixel\s+CCD\s+digital\s+back)?|Leaf\s+Aptus(?:-II)?(?:\s+\d{2,3}-megapixel(?:\s+Dalsa)?\s+CCD\s+digital\s+back)?|Fujifilm\s+GFX(?:\s*(?:100\s*II|100S|100))?|Fuji\s+(?:GX680\s*III|GW690III|GA645Zi))\b/giu, "medium-format 16-bit studio camera capture"],
  [/\b(?:Hasselblad\s+XPan|Fujifilm\s+TX-1)\b/giu, "panoramic wide-format analog capture"],
  [/\b(?:Hasselblad\s+500C\/M|Hasselblad|Mamiya\s+(?:RB67(?:\s+Pro\s+SD)?|7\s*II|645(?:\s+Pro)?)|Mamiya|Pentax\s+67(?:\s*II)?|Contax\s+645|Plaubel\s+Makina\s+67|Linhof\s+Technika(?:\s+4x5)?)\b/giu, "medium-format camera system"],
  [/\b(?:Rolleiflex(?:\s+2\.8F)?|Rollei\s+35S?)\b/giu, "square medium-format twin-lens optical system"],
  // Cinema cameras & camcorders
  [/\b(?:ARRI\s+Alexa\s+Mini(?:\s+LF)?|ARRI\s+16(?:SR3|SR2|SB)|Arriflex(?:\s+\w+)?|ARRI|RED\s+Komodo(?:\s+6K)?|RED(?=\s+(?:camera|cinema|digital|sensor))|Bolex(?:\s+H16(?:\s+Reflex)?)?|Aaton\s+(?:XTR(?:\s+Prod)?|Minima)|Panavision(?:\s+Millennium)?|Moviecam(?:\s+Compact)?)\b/giu, "cinema motion-picture camera capture"],
  [/\b(?:Sony\s+Handycam\s+DCR-PC100|Sony\s+DCR-TRV900|Sony\s+Handycam|DCR-PC100|DCR-TRV900|Handycam|Panasonic\s+NV-DS9|Victor\s+MiniDV|JVC\s+GR-DVL9000)\b/giu, "compact standard-definition handheld camcorder"],
  // Instant, toy & disposable cameras
  [/\b(?:Polaroid\s+(?:SX-70|600(?:\s+Sun\s+660)?|Spectra)|Polaroid)\b/giu, "white-bordered instant-print film capture"],
  [/\b(?:Fujifilm\s+Instax\s+Wide|instax\s+WIDE(?:\s+300)?|instax\s+mini(?:\s+50S)?|Instax)\b/giu, "instant-print snapshot film capture"],
  [/\b(?:Holga(?:\s+120N)?|Lomography\s+Diana\s+F\+|Lomography)\b/giu, "plastic-lens lo-fi vignette film camera"],
  [/(?:Fujifilm\s+)?(?:水中)?写ルンです(?:\s+single-use\s+film\s+camera)?|\b(?:Fujifilm\s+QuickSnap|QuickSnap|Utsurundesu|Kodak\s+FunSaver)\b/giu, "fixed-focus single-use plastic-lens film camera"],
  // Compact digital & Y2K cameras
  [/\b(?:Ricoh\s+GR\s+(?:Digital|IIIx|21)|Ricoh\s+GR1[sv]|Ricoh\s+GR|Ricoh\s+Caplio\s+R1|Ricoh)\b/giu, "sharp wide-angle street compact camera"],
  [/\b(?:Sony\s+Cyber-shot(?:\s+DSC-(?:T1|P10)|\s+DSC(?:\s+compact)?)?|Cyber-shot(?:\s+DSC(?:-(?:T1|P10))?)?|Sony\s+DSC-W35|Canon\s+PowerShot\s+(?:G2|A40|SD1000)|PowerShot(?:\s+G2)?|Canon\s+IXY(?:\s+Digital\s+900\s+IS|\s+400)?|Nikon\s+Coolpix(?:\s+(?:995|3100))?|Coolpix(?:\s+\d+)?|Olympus\s+Camedia(?:\s+C-3040)?|Olympus\s+mju[- ]mini\s+Digital|Casio\s+EXILIM(?:\s+EX-\S+)?|EXILIM(?:\s+EX-\S+)?|Fujifilm\s+FinePix\s+(?:F401|Z1)|FinePix(?:\s+\w+)?|Konica\s+Minolta\s+DiMAGE(?:\s+Xt)?|DiMAGE(?:\s+Xt)?|Panasonic\s+Lumix\s+DMC-(?:LX3|FX7)|Lumix(?:\s+DMC-\w+)?|Pentax\s+Optio\s+S4|Sanyo\s+Xacti(?:\s+DMX-C1)?|Samsung\s+Digimax\s+A400|Kodak\s+EasyShare\s+CX4200)\b/giu, "early-2000s small-sensor CCD compact camera"],
  // 35mm film & digital rangefinders, SLRs, mirrorless
  [/\b(?:Contax\s+(?:T3|T2|G2|G1|RTS\s*III|RTS3|Aria|RX)|CONTAX\s+T3|Contax)\b/giu, "crisp high-microcontrast 35mm compact rangefinder"],
  [/\b(?:Yashica\s+(?:T4|Electro\s+35)|Yashica)\b/giu, "warm punchy 35mm compact film camera"],
  [/\b(?:Olympus\s+(?:OM-1|OM-4T|mju-II|mju\s*II|mju\s*I|PEN\s+EE-3|XA|35\s+RC|Stylus\s+Zoom(?:\s+115)?)|Olympus)\b/giu, "compact analog film camera"],
  [/\b(?:Pentax\s+(?:K1000|Spotmatic(?:\s+F)?)|Pentax)\b/giu, "mechanical analog SLR camera"],
  [/\b(?:Minolta\s+(?:TC-1|CLE|Dynax\s+7|Freedom\s+Zoom(?:\s+90\s+Date)?|X-700)|Minolta)\b/giu, "compact 35mm film camera"],
  [/\b(?:Konica\s+(?:Hexar(?:\s+(?:AF|RF))?|Big\s+Mini(?:\s+F)?|C35(?:\s+EF)?)|Konica)\b/giu, "quiet 35mm street film camera"],
  [/\b(?:Leica\s+(?:M11(?:-P)?|M10(?:-R|-P)?|Monochrom|M9|M7|M6(?:\s+TTL)?|M4|M3|MP|M-A|CL|Minilux|Q3|Q2|Q|SL2(?:-S)?)|Leica)\b/giu, "crisp high-microcontrast rangefinder camera"],
  [/\b(?:Sony\s+(?:FX3|A1|A7R\s*(?:V|IV|III)|A7S\s*III|A7C\s*II|A7\s*(?:IV|III))|Sony)\b/giu, "high-resolution full-frame digital camera"],
  [/\b(?:Canon\s+(?:EOS\s+(?:R5(?:\s*C)?|R6(?:\s+Mark\s+II)?|5D\s+Mark\s+IV|1V|1N|3)|EOS-1V|5D\s+Mark\s+(?:IV|II)|New\s+F-1|F-1|AE-1(?:\s+Program)?|A-1|Canonet\s+QL17(?:\s+G-III)?|Sure\s+Shot|Speedlite)|Canonet\s+QL17(?:\s+G-III)?|Canon)\b/giu, "natural-tone full-frame camera"],
  [/\b(?:Nikon\s+(?:Z9|Z8|Z7\s*II|Z6(?:\s*II)?|Zf|D850|F100|F3|FM3A|FM2|FM|35Ti|28Ti|L35AF)|Nikon)\b/giu, "clean neutral-contrast full-frame camera"],
  [/\b(?:Fujifilm\s+(?:X-Pro3|X-T5|X-T4|X-H2S|X100V|X100VI|Natura\s+Classica|Klasse(?:\s+[WS])?))\b/giu, "compact color-profiled camera"],
  // Named lenses (before bare brand catch-alls)
  [/\b(?:(?:Carl\s+)?Zeiss\s+(?:Makro-)?Planar(?:\s+\d+mm\s*f\/[\d.]+)?|(?:Makro-)?Planar(?:\s+\d+mm\s*f\/[\d.]+)?)\b/giu, "flat-field sharp portrait optics with creamy falloff"],
  [/\b(?:(?:Carl\s+)?Zeiss\s+Sonnar(?:\s+\d+mm\s*f\/[\d.]+)?|Sonnar(?:\s+\d+mm(?:\s*f\/[\d.]+)?)?)\b/giu, "warm high-contrast compact prime optics"],
  [/\b(?:(?:Carl\s+)?Zeiss\s+Biogon(?:\s+\d+mm\s*f\/[\d.]+)?|Biogon(?:\s+\d+mm(?:\s*f\/[\d.]+)?)?)\b/giu, "low-distortion wide-angle prime optics"],
  [/\b(?:(?:Carl\s+)?Zeiss\s+Distagon(?:\s+\d+mm\s*f\/[\d.]+)?|Distagon(?:\s+\d+mm(?:\s*f\/[\d.]+)?)?)\b/giu, "crisp wide-to-normal prime optics"],
  [/\b(?:(?:Carl\s+)?Zeiss\s+Tessar|Tessar(?:\s+\d+mm)?|(?:Carl\s+)?Zeiss\s+Super\s+Speed(?:\s+T1\.3)?|Carl\s+Zeiss|Zeiss)\b/giu, "high-acuity prime glass optics"],
  [/\b(?:APO-Summicron(?:-M)?(?:\s+\d+mm\s*f\/[\d.]+(?:\s+ASPH)?)?|Summicron(?:-[MC])?(?:\s+\d+mm\s*f\/[\d.]+)?)\b/giu, "balanced high-sharpness prime optics"],
  [/\b(?:Summilux(?:-M)?(?:\s+\d+mm\s*f\/[\d.]+)?)\b/giu, "fast wide-aperture prime optics with soft highlight glow"],
  [/\b(?:Noctilux(?:-M)?(?:\s+\d+mm\s*f\/[\d.]+)?)\b/giu, "ultra-shallow-focus wide-aperture optics"],
  [/\b(?:(?:SMC\s+|Super-Multi-Coated\s+)?Takumar(?:\s+\d+mm\s*f\/[\d.]+)?)\b/giu, "warm vintage-coated portrait optics"],
  [/\b(?:(?:F\.)?Zuiko(?:\s+\d+mm\s*f\/[\d.]+)?)\b/giu, "crisp compact vintage prime optics"],
  [/\b(?:(?:AI\s+)?Nikkor(?:\s+\d+mm\s*f\/[\d.]+[A-Z]?)?)\b/giu, "clean natural-contrast prime optics"],
  [/\b(?:(?:[GM]-)?Rokkor(?:\s+\d+mm)?)\b/giu, "smooth vintage-contrast prime optics"],
  [/\b(?:Cooke(?:\s+(?:Speed\s+Panchro|S4\/i|Look|lens))?|Ang[eé]nieux(?:\s+12-120mm|\s+zoom)?|Helios\s+44-2(?:\s+58mm\s*f\/2)?|(?:EBC\s+)?Fujinon(?:\s+GX\s+M\s+100mm(?:\s*f\/4)?)?|Hexanon|XCD\s+45mm(?:\s*f\/4\s*P)?|EF\s+24-70mm\s*f\/2\.8L|FD\s+\d+mm\s*f\/[\d.]+L?)\b/giu, "characterful optical glass rendering"],
  [/\b\d{2,3}(?:-\d{2,3})?mm\s*f\/[\d.]+(?:-[\d.]+)?\b/giu, "prime portrait optics"],
  // Film stocks & color simulation profiles
  [/\b(?:Kodak\s+Portra\s*\d*|Portra\s*\d+|Fujifilm\s+Pro\s*400H|Fujicolor\s+Pro\s*400H|Pro\s*400H)(?:\s+(?:color(?:\s+negative)?|\d+mm)\s*(?:film|negative)?)?\b/giu, "warm fine-grain color-negative tonal response"],
  [/\b(?:Kodak\s+Gold\s*\d*(?:\s+120)?|Kodak\s+ColorPlus\s*\d*|Kodak\s+Ultramax\s*\d*|Ultramax(?:\s*400)?|Kodak\s+Pro\s+Image\s*\d*|Fujifilm\s+Superia(?:\s+X-TRA)?\s*\d*|Fujicolor\s+(?:Superia\s*\d*|100|Venus\s*800)|Fuji\s+Superia\s*\d*|Superia(?:\s+Premium)?\s*\d+|Fujifilm\s+Natura\s*1600|Natura\s*1600|Fujicolor\s+Reala\s*\d*|Fujifilm\s+Reala\s*\d*|Reala\s+Ace|Agfa(?:\s+Vista)?\s*\d*)(?:\s+color(?:\s+negative)?\s*(?:film)?)?\b/giu, "warm consumer color-negative gradation with fine organic grain"],
  [/\b(?:Kodak\s+Ektachrome\s*[A-Z0-9]*|Ektachrome(?:\s*[A-Z0-9]+)?|Kodak\s+Ektar\s*\d*|Ektar(?:\s*100)?|Kodachrome(?:\s*\d+)?|Fujichrome\s+(?:Provia|Velvia|Astia|Sensia|Fortia)\s*[A-Z0-9]*|Fujifilm\s+(?:Provia|Velvia|Astia)\s*[A-Z0-9]*|(?:Provia|Velvia|Astia|Sensia)\s*\d+[A-Z]*|Fortia\s+SP)(?:\s+slide\s+film)?\b/giu, "clean vivid slide-film color separation"],
  [/\b(?:CineStill\s*(?:800T|50D)?|(?:Kodak\s+)?Vision3\s*(?:500T|250D|200T|50D)(?:-inspired)?|Kodak\s+(?:5245|5279|5293))(?:\s+(?:35mm\s+)?cinema\s+negative)?\b/giu, "tungsten cinema-negative halation and color response"],
  [/\b(?:(?:Fujifilm\s+)?Classic\s+Neg(?:ative)?\.?|クラシックネガ)\b/giu, "muted cyan-shadow classic-negative color profile"],
  [/\b(?:Classic\s+Chrome)\b/giu, "restrained documentary desaturated color profile"],
  [/\b(?:(?:Fujifilm|Fuji)\s+Eterna(?:\s+\d+[A-Z]?)?|ETERNA\s+250D|Eterna(?:\s+\d+[A-Z]?)?)\b/giu, "low-saturation cinema-gamma tonal profile"],
  [/\b(?:Kodak\s+Tri-X(?:\s+Reversal\s+7266|\s*400)?|Tri-X(?:\s+Reversal\s+7266|\s*400)?|Kodak\s+T-Max(?:\s*\d+)?|T-Max(?:\s*\d+)?|Kodak\s+(?:Plus-X|Double-X(?:\s+5222)?)|Ilford\s+(?:HP5(?:\s+Plus)?|Delta(?:\s+\d+)?|FP4(?:\s+Plus)?|XP2(?:\s+Super)?)|HP5(?:\s+Plus)?|Delta\s+(?:3200|400|100)|FP4(?:\s+Plus)?|XP2(?:\s+Super)?|Ilford|Fomapan(?:\s*\d+)?|(?:Fujifilm\s+)?(?:Neopan(?:\s+100)?\s+)?Acros(?:\s+100)?(?:\s*II)?|Acros|(?:Fujifilm\s+)?Neopan(?:\s*400)?)(?:\s+black-and-white(?:\s+35mm)?\s*(?:film|negative))?\b/giu, "silver-halide monochrome tonal gradation with crisp grain"],
  // Remaining bare brand catch-alls
  [/\b(?:Fujifilm|Fuji|Kodak)\b/giu, "analog photographic"],
];

function rewriteGearToOpticalResults(text) {
  let out = text;
  for (const [re, rep] of FLUX_GEAR_REWRITES) {
    out = out.replace(re, rep);
  }
  out = out
    .replace(/\ban\s+(?=[bcdfghjklmnpqrstvwxyz])/giu, (m) => (m[0] === "A" ? "A " : "a "))
    .replace(/\ba\s+(?=[aeiou](?!ni\b|se\b|ne\b))/giu, (m) => (m[0] === "A" ? "An " : "an "))
    .replace(/\b(camera|film|capture|optics)\s+\1\b/giu, "$1")
    .replace(/\banalog photographic\s+(?:color\s+)?film\b/giu, "analog color-film emulsion")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .trim();
  return out;
}

const FLUX_CJK_GLOSS_MAP = [
  [/입꼬리가\s*살짝\s*올라가고/gu, "the mouth corners lift slightly,"],
  [/입꼬리가\s*살짝\s*올라간다/gu, "the mouth corners lift slightly"],
  [/미간이\s*편안하다/gu, "the brow stays relaxed"],
  [/눈꺼풀이\s*나른하다/gu, "his eyelids feel heavy and drowsy"],
  [/맑고\s*촉촉하다/gu, "clear and hydrated"],
  [/표정이\s*담담하다/gu, "keeping a calm expression"],
  [/은은한\s*광택/gu, "subtle sheen"],
  [/눈높이\s*촬영/gu, "eye-level framing"],
  [/점막\s*아이라인/gu, "tightline eyeliner"],
  [/표준\s*렌즈/gu, "standard lens"],
  [/표준至中长焦|标准至中长焦|標準〜中望遠/gu, "standard-to-short-telephoto"],
  [/背景のボケ/gu, "background bokeh"],
  [/やわらかい影/gu, "soft shadows"],
  [/パンフォーカス/gu, "deep focus"],
  [/バストアップ/gu, "chest-up framing"],
  [/シースルーバング/gu, "airy see-through bangs"],
  [/窓格眼神光|窗格眼神光/gu, "window-pane catchlight"],
  [/眼神光/gu, "catchlight"],
  [/空気感/gu, "quiet atmosphere"],
  [/大景深/gu, "deep depth of field"],
  [/自然透视/gu, "natural perspective"],
  [/아웃포커싱/gu, "shallow background blur"],
  [/白飛び/gu, "blown highlights"],
  [/黒つぶれ/gu, "crushed shadows"],
  [/过曝/gu, "blowing out"],
  [/高光/gu, "highlights"],
  [/暗部/gu, "shadows"],
  [/哑光/gu, "matte"],
  [/虚化/gu, "soft blur"],
  [/透け感/gu, "sheer translucency"],
  [/透明感|투명감/gu, "clear translucency"],
  [/素肌感/gu, "bare-skin finish"],
  [/余白|여백/gu, "negative space"],
  [/柔光/gu, "soft diffused light"],
  [/逆光/gu, "backlight"],
  [/自然光|자연광/gu, "natural daylight"],
  [/光晕/gu, "soft halation"],
  [/噪点/gu, "fine grain"],
  [/立领/gu, "stand collar"],
  [/盘扣/gu, "frog buttons"],
  [/고름/gu, "ribbon tie"],
  [/동정/gu, "white collar strip"],
  [/帯/gu, "wide sash"],
  [/障子/gu, "latticed sliding doors"],
  [/창살/gu, "latticed wooden frames"],
  [/처마/gu, "curved eaves"],
  [/飞檐/gu, "upturned eaves"],
  [/윤기/gu, "natural sheen"],
  [/질감/gu, "surface texture"],
  [/실루엣/gu, "silhouette"],
  [/분위기/gu, "atmosphere"],
  [/선예도/gu, "sharpness"],
  [/계조/gu, "tonal gradation"],
  [/눈웃음/gu, "gentle eye-smile"],
  [/미소/gu, "soft smile"],
  [/눈빛|시선/gu, "gaze"],
  [/ボケ/gu, "bokeh"],
  [/きょとん|ぼんやり/gu, "quietly pensive"],
  [/셀카/gu, "selfie"],
  [/广角|広角/gu, "wide-angle"],
  [/小脸/gu, "a small face"],
  [/오똑한\s*콧대/gu, "a defined nose bridge"],
  [/턱선/gu, "jawline"],
  [/맑고\s*흰\s*피부/gu, "clear, fair skin"],
  [/피부결/gu, "skin texture"],
  [/피부/gu, "skin"],
  [/모공/gu, "pores"],
  [/8등신/gu, "8-head proportions"],
  [/小头/gu, "a small head"],
  [/直角肩/gu, "level shoulders"],
  [/天鹅颈/gu, "a long neck"],
  [/얼굴형/gu, "face shape"],
  [/이목구비/gu, "facial features"],
];

function restoreEnglishClauseSubject(desc, sectionNorm) {
  const clean = desc.trim();
  if (!clean) return clean;
  if (BARE_PARTICIPLE_RE.test(clean)) {
    const subj =
      sectionNorm === "props and nails"
        ? "The prop"
        : sectionNorm === "outfit"
          ? "The garment"
          : sectionNorm === "legwear"
            ? "The hosiery"
            : "It";
    return `${subj} is ${lowercaseStarter(clean)}`;
  }
  if (/^No\s+makeup\b/iu.test(clean)) {
    return `Keeping a bare face, ${lowercaseStarter(clean)}`;
  }
  if (/^Framed\s+(?:from|at|in|as|to)\b/iu.test(clean)) {
    return `The shot is ${lowercaseStarter(clean)}`;
  }
  return clean;
}

function stripCjkForFlux(text) {
  let out = text;
  for (const [re, rep] of FLUX_CJK_GLOSS_MAP) {
    out = out.replace(re, rep);
  }
  out = out
    .replace(new RegExp(`[${NATIVE_CHAR_CLASS}ー〜・]+`, "gu"), " ")
    .replace(/\b(soft|matte|clean|natural|sheer|smooth|quiet|deep|crisp|subtle|fine|clear|open|calm|gentle)\s+\1\b/giu, "$1")
    .replace(/\b(bokeh|highlights|shadows|sheen|atmosphere|texture|space|blur|focus|grain|light)\s+\1\b/giu, "$1")
    .replace(/\bwith\s+clean\s+negative space\b/giu, "with clean negative space")
    .replace(/\bin\s+quiet\s+quiet\b/giu, "in quiet")
    .replace(/\b(inside|in|with|of|on|at)\s+(?=[,.;!?]|$)/giu, "")
    .replace(/\s*\(\s*[、,·\u30fb\u30fc\s-]*\)\s*/gu, " ")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .replace(/,\s*,/gu, ",")
    .trim();
  return out;
}

function lowerToFlux(parsed, rawText, ref) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const identityText = idSec ? idSec.rawLines.join(" ") : "";
  const allBodyText = parsed.sections
    .filter((s) => s.norm !== "identity reference" && s.norm !== "finish")
    .flatMap((s) => s.rawLines)
    .join(" ");
  const gender = detectGender(parsed.mediumSentence, identityText, allBodyText);
  const hasPerson =
    Boolean(idSec) ||
    /\b(?:wom[ae]n|m[ae]n|girls?|boys?|persons?|people|models?|students?|she|he|her|his)\b/iu.test(
      `${parsed.mediumSentence} ${allBodyText}`,
    );

  const parts = [];
  if (parsed.mediumSentence) {
    parts.push(
      ensurePeriod(stripCjkForFlux(rewriteGearToOpticalResults(parsed.mediumSentence.replace(ANTI_CG_PHRASE_RE, "")))),
    );
  }
  if (idSec) {
    if (ref === "keep") {
      const possessive = gender === "male" ? "his" : "her";
      parts.push(`Preserve the attached reference subject's facial structure, natural complexion, and proportions while styling ${possessive} wardrobe, light, and environment from this scene.`);
    } else {
      for (const s of extractNoRefIdentity(identityText, gender, { concise: false })) {
        parts.push(ensurePeriod(stripCjkForFlux(glossNanoIdentity(s))));
      }
    }
  }

  const bodySections = orderedBodySections(parsed.sections, SEEDREAM_SECTION_ORDER);
  for (const sec of bodySections) {
    for (const item of sec.items) {
      let desc = item.desc.replace(/\s+—\s+/gu, ", ").replace(ANTI_CG_PHRASE_RE, "").trim();
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = rewriteGearToOpticalResults(desc);
      desc = stripCjkForFlux(desc);
      if (!desc) continue;
      desc = restoreEnglishClauseSubject(desc, sec.norm);
      parts.push(ensurePeriod(capitalizeFirst(desc)));
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  const hasQuotedCopy = QUOTED_COPY_RE.test(rawText);
  const cleanSurfaceTail = hasQuotedCopy
    ? "keeping surrounding surfaces clean and uncrowded around the lettering."
    : "with clean, unlettered, unbranded background surfaces.";
  parts.push(
    lowRes
      ? `Authentic low-resolution optical texture with soft edges, ${cleanSurfaceTail}`
      : `Natural photographic clarity with honest surface and material micro-texture, ${cleanSurfaceTail}`,
  );
  return parts.filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
}

const LAYER_ALIAS_MAP = new Map([
  ["medium", "medium"],
  ["opener", "medium"],
  ["identity", "identity reference"],
  ["identity reference", "identity reference"],
  ["identity-reference", "identity reference"],
  ["scene", "scene"],
  ["배경", "scene"],
  ["장소", "scene"],
  ["pose", "pose"],
  ["포즈", "pose"],
  ["props", "props and nails"],
  ["props-nails", "props and nails"],
  ["props and nails", "props and nails"],
  ["소품", "props and nails"],
  ["expression", "expression"],
  ["표정", "expression"],
  ["hair", "hair and makeup"],
  ["makeup", "hair and makeup"],
  ["hair-makeup", "hair and makeup"],
  ["hair and makeup", "hair and makeup"],
  ["헤어", "hair and makeup"],
  ["메이크업", "hair and makeup"],
  ["outfit", "outfit"],
  ["의상", "outfit"],
  ["legwear", "legwear"],
  ["레그웨어", "legwear"],
  ["style", "style"],
  ["스타일", "style"],
  ["light", "light"],
  ["lighting", "light"],
  ["조명", "light"],
  ["빛", "light"],
  ["optics", "optics"],
  ["광학", "optics"],
  ["camera", "camera"],
  ["카메라", "camera"],
  ["구도", "camera"],
  ["finish", "finish"],
  ["마무리", "finish"],
]);

export function normalizeLayerName(raw) {
  const key = String(raw ?? "").trim().toLowerCase().replace(/\s+/gu, " ");
  const mapped = LAYER_ALIAS_MAP.get(key);
  if (!mapped) {
    throw new Error(`Unknown layer "${raw}". Expected one of: ${SEEDREAM_SECTION_ORDER.join(", ")}, medium, identity, finish.`);
  }
  return mapped;
}

function splitParagraphIntoSentences(text) {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean) return [];
  const sentences = [];
  let start = 0;
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '"' || ch === "“" || ch === "”") inQuotes = !inQuotes;
    if (!inQuotes && (ch === "." || ch === "!" || ch === "?" || ch === "。")) {
      const prev = clean.slice(Math.max(0, i - 3), i);
      const next = clean[i + 1] ?? "";
      // Do not split inside decimal apertures like f/2.8 or numbers 1.5
      if (ch === "." && /\d$/u.test(prev) && /^\d/u.test(next)) continue;
      if (next === "" || /\s/u.test(next)) {
        const s = clean.slice(start, i + 1).trim();
        if (s) sentences.push(s);
        start = i + 1;
        while (start < clean.length && /\s/u.test(clean[start])) start += 1;
        i = start - 1;
      }
    }
  }
  if (start < clean.length) {
    const tail = clean.slice(start).trim();
    if (tail) sentences.push(tail);
  }
  return sentences;
}

function classifySeedreamSentence(sentence, idx, total) {
  if (idx === 0 && /^(?:An?\s+|This\s+is\s+an?\s+)[^.]{0,140}\b(?:photograph|snapshot|still|selfie|portrait)\b/iu.test(sentence)) {
    return "medium";
  }
  if (/^Keep\s+参考人物/u.test(sentence) || /^(?:She|He)\s+(?:is\s+an?\s+\d{2}-year-old|has\s+(?:natural\s+)?8등신)/iu.test(sentence)) {
    return "identity reference";
  }
  if (
    idx >= total - 2 &&
    (/^(?:Ultra-realistic|The frame holds|Soft edges and smeared|This is a real (?:person|photograph))\b/iu.test(sentence) ||
      /\bnot an illustration,\s*anime,\s*3D render\b/iu.test(sentence))
  ) {
    return "finish";
  }
  if (/^Shot on\b|\b(?:digital back|color negative|slide film|16-bit|micro-contrast|film grain|胶片颗粒|噪点|白飛び|黒つぶれ)\b/iu.test(sentence)) {
    return /\b(?:frame|eye level)\b/iu.test(sentence) && !/^Shot on\b/iu.test(sentence) ? "camera" : "optics";
  }
  if (/\b(?:vertical|horizontal|square)\b[^.]{0,60}\bframe\b|\beye level\b|自然透视|パンフォーカス|\b(?:waist-up|chest-up|full-body|head-to-toe|close-up)\s+frame\b/iu.test(sentence)) {
    return "camera";
  }
  // Subject-anchored garment, hair/makeup, legwear, and props sentences often mention incidental light interaction ("catching the rim light")
  if (
    /^(?:Her|His)\s+[^.]{0,50}\b(?:hair|brows?|skin|complexion|lips?)\b/iu.test(sentence) ||
    /\b(?:ponytail|low bun|bangs|tightline|eyeliner|blush|lip tint)\b|シースルーバング|로우번|素肌感|豆沙唇|野生毛流感|점막 아이라인/iu.test(sentence)
  ) {
    return "hair and makeup";
  }
  if (/^(?:She|He)\s+wears\b/iu.test(sentence) || (/\b(?:turtleneck|cardigan|blazer|trench|blouse|trousers|slacks|skirt|dress|suit)\b/iu.test(sentence) && !/\b(?:softbox|stripbox|key light|negative fill)\b/iu.test(sentence))) {
    return "outfit";
  }
  if (/\b(?:tights|stockings|socks|hosiery|ankle socks|denier)\b|스타킹|양말/iu.test(sentence)) {
    return "legwear";
  }
  if (
    (/\b(?:eyeglasses|glasses|sunglasses|watch|cup|mug|umbrella|handbag|book|smartphone|necklace|earrings?|ring|nails?|manicure)\b|眼镜|안경|네일|우산/iu.test(sentence) &&
      !/\b(?:softbox|stripbox|key light|negative fill)\b/iu.test(sentence) &&
      !/\b(?:stands|sits|leans)\b/iu.test(sentence))
  ) {
    return "props and nails";
  }
  if (/\b(?:softbox|stripbox|key light|backlight|rim light|catchlight|眼神光|やわらかい影|daylight|sunlight|window light|flash|strobe|negative fill)\b/iu.test(sentence)) {
    return "light";
  }
  if (/^(?:Inside|In\s+a|Behind|On\s+a|At\s+a|Across)\b/iu.test(sentence)) {
    return "scene";
  }
  if (/\b(?:gaze|smile|expression|brows\s+relaxed|unsmiling)\b|표정|눈빛|눈웃음|物思い/iu.test(sentence) && !/\b(?:stands|sits|walks|leans)\b/iu.test(sentence)) {
    return "expression";
  }
  if (/\b(?:stands|sits|seated|leans|walks|crouches|turns|stance|posture)\b|반측면/iu.test(sentence)) {
    return "pose";
  }
  if (/\b(?:backdrop|studio|cafe|café|street|room|wall|courtyard|alley|interior)\b/iu.test(sentence)) {
    return "scene";
  }
  return "style";
}

export function segmentSeedreamPrompt(seedreamText) {
  const sentences = splitParagraphIntoSentences(seedreamText);
  return buildSpansFromEntries(
    sentences.map((text, idx) => ({
      text,
      layer: classifySeedreamSentence(text, idx, sentences.length),
    })),
  ).sentence_spans;
}

function formatPatchValue(rawValue, layerNorm) {
  const trimmed = String(rawValue ?? "").trim();
  if (!trimmed) throw new Error(`Empty replacement value for layer "${layerNorm}".`);
  if (["medium", "identity reference", "finish"].includes(layerNorm)) {
    return ensurePeriod(trimmed.replace(/\s+—\s+/gu, ", "));
  }
  const match = LAYER_LINE_RE.exec(trimmed);
  if (match) {
    let desc = match[2].trim();
    if (layerNorm === "camera") desc = cleanCameraRatio(desc);
    return weaveHeadIntoDesc(match[1].trim(), desc, layerNorm);
  }
  return ensurePeriod(capitalizeFirst(trimmed));
}

export function patchSeedreamPrompt(seedreamText, patches, options = {}) {
  if (typeof seedreamText !== "string" || !seedreamText.trim()) {
    throw new Error("seedreamText must be a non-empty single-paragraph Seedream prompt.");
  }
  const normalizedPatches = [];
  if (Array.isArray(patches)) {
    for (const item of patches) {
      if (typeof item === "string") {
        const eq = item.indexOf("=");
        if (eq <= 0) throw new Error(`Invalid --patch "${item}". Expected <layer>=<text>.`);
        normalizedPatches.push({ layer: normalizeLayerName(item.slice(0, eq)), value: item.slice(eq + 1) });
      } else if (item && typeof item === "object") {
        normalizedPatches.push({ layer: normalizeLayerName(item.layer), value: item.value });
      }
    }
  } else if (patches && typeof patches === "object") {
    for (const [k, v] of Object.entries(patches)) {
      normalizedPatches.push({ layer: normalizeLayerName(k), value: v });
    }
  }
  if (!normalizedPatches.length) {
    throw new Error("At least one layer patch is required.");
  }

  const baseSpans = Array.isArray(options.spans) && options.spans.length
    ? options.spans
    : segmentSeedreamPrompt(seedreamText);
  let entries = baseSpans.map((s) => ({ layer: s.layer, text: s.text }));

  const fullOrder = ["medium", "identity reference", ...SEEDREAM_SECTION_ORDER, "finish"];
  const patchedLayers = [];

  for (const { layer, value } of normalizedPatches) {
    const formatted = formatPatchValue(value, layer);
    patchedLayers.push(layer);
    const firstIdx = entries.findIndex((e) => e.layer === layer);
    if (firstIdx >= 0) {
      const nextEntries = [];
      let replaced = false;
      for (const e of entries) {
        if (e.layer === layer) {
          if (!replaced) {
            nextEntries.push({ layer, text: formatted });
            replaced = true;
          }
        } else {
          nextEntries.push(e);
        }
      }
      entries = nextEntries;
    } else {
      if (layer === "camera") {
        const mergedFrameTailRe = /,?\s*\bfrom\s+(?:a|an)\s+[^.]*?\bframe\b[^.]*(?=[.!?。]?$)/iu;
        entries = entries.map((e) =>
          e.layer === "optics" && mergedFrameTailRe.test(e.text)
            ? { ...e, text: ensurePeriod(e.text.replace(mergedFrameTailRe, "").trim()) }
            : e,
        );
      }
      const targetRank = fullOrder.indexOf(layer);
      let insertAt = entries.findIndex((e) => fullOrder.indexOf(e.layer) > targetRank);
      if (insertAt < 0) insertAt = entries.length;
      entries.splice(insertAt, 0, { layer, text: formatted });
    }
  }

  const built = buildSpansFromEntries(entries);
  const validation = checkText(built.prompt, { engine: "seedream", surface: "s3" });
  return {
    prompt: built.prompt,
    engine: "seedream",
    patched_layers: [...new Set(patchedLayers)],
    sentence_spans: built.sentence_spans,
    words: countWords(built.prompt),
    bytes: Buffer.byteLength(built.prompt, "utf8"),
    codepoints: countCodepoints(built.prompt),
    validation,
  };
}

const SUPPORTED_LOWER_ENGINES = new Set(["seedream", "soul", "nano-banana", "midjourney", "flux"]);

export function lowerPrompt(layerText, options = {}) {
  if (typeof layerText !== "string" || !layerText.trim()) {
    throw new Error("layerText must be a non-empty string.");
  }
  const engine = options.engine ?? "seedream";
  const ref = options.ref ?? "keep";
  if (!SUPPORTED_LOWER_ENGINES.has(engine)) {
    throw new Error(`Unsupported engine "${engine}". Expected "seedream", "soul", "nano-banana", "midjourney", or "flux".`);
  }
  if (ref !== "keep" && ref !== "none") {
    throw new Error(`Unsupported ref "${ref}". Expected "keep" or "none".`);
  }

  const parsed = parseLayeredPrompt(layerText);
  let prompt;
  let sentence_spans = null;
  if (engine === "seedream") {
    const built = lowerToSeedream(parsed, layerText, ref);
    prompt = built.prompt;
    sentence_spans = built.sentence_spans;
  } else if (engine === "soul") {
    prompt = lowerToSoul(parsed, ref);
  } else if (engine === "nano-banana") {
    prompt = lowerToNanoBanana(parsed, ref);
  } else if (engine === "midjourney") {
    prompt = lowerToMidjourney(parsed, layerText, ref);
  } else {
    prompt = lowerToFlux(parsed, layerText, ref);
  }

  const checkOpts =
    engine === "seedream" || engine === "midjourney" || engine === "soul"
      ? { engine, surface: "s3", sourceText: layerText }
      : engine === "flux"
        ? { engine: "unknown", surface: "s3" }
        : { engine, surface: "s3" };
  const validation = checkText(prompt, checkOpts);

  return {
    prompt,
    engine,
    ref,
    ...(sentence_spans ? { sentence_spans } : {}),
    words: countWords(prompt),
    bytes: Buffer.byteLength(prompt, "utf8"),
    codepoints: countCodepoints(prompt),
    validation,
  };
}

export const USAGE = `usage: node scripts/lower_prompt.mjs --engine seedream|soul|nano-banana|midjourney|flux [--ref keep|none] [--json] [file]
       node scripts/lower_prompt.mjs --patch <layer>=<text> [--patch <layer>=<text> ...] [--json] [seedream-file]
  Deterministically lower a layered GPT Image prompt to Seedream, Soul 2, Nano Banana, Midjourney, or FLUX format,
  or patch specific layer sentence(s) in-place inside a single-paragraph Seedream prompt.
  Reads stdin when no positional file path is given.
  --engine seedream|soul|nano-banana|midjourney|flux   target engine
  --ref keep|none                                      reference mode (default: keep)
  --patch <layer>=<line>                               replace layer sentence(s) inside a Seedream prompt
  --json                                               output structured JSON including validation & sentence_spans
  --help, -h                                           show this help`;

function parseCliArgs(argv) {
  const opts = { engine: null, ref: "keep", patches: [], json: false, help: false, file: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      continue;
    }
    if (arg === "--json") {
      opts.json = true;
      continue;
    }
    if (arg === "--engine" || arg.startsWith("--engine=")) {
      const val = arg.startsWith("--engine=") ? arg.slice(9) : argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --engine");
      opts.engine = val;
      continue;
    }
    if (arg === "--ref" || arg.startsWith("--ref=")) {
      const val = arg.startsWith("--ref=") ? arg.slice(6) : argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --ref");
      opts.ref = val;
      continue;
    }
    if (arg === "--patch" || arg.startsWith("--patch=")) {
      const val = arg.startsWith("--patch=") ? arg.slice(8) : argv[++i];
      if (!val) throw new Error("Missing value for --patch");
      opts.patches.push(val);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    if (opts.file !== null) {
      throw new Error("Only one positional file argument is accepted.");
    }
    opts.file = arg;
  }
  return opts;
}

function resolveInputFile(fileArg) {
  const direct = path.resolve(fileArg);
  if (fs.existsSync(direct)) return direct;
  const fromRoot = path.join(skillRoot, fileArg);
  if (fs.existsSync(fromRoot)) return fromRoot;
  return direct;
}

export function runCli(argv = process.argv.slice(2), stdinText) {
  try {
    const opts = parseCliArgs(Array.isArray(argv) ? argv : []);
    if (opts.help) {
      return { status: 0, stdout: `${USAGE}\n`, stderr: "" };
    }
    let input = "";
    if (opts.file) {
      input = fs.readFileSync(resolveInputFile(opts.file), "utf8");
    } else if (stdinText !== undefined) {
      input = stdinText;
    } else if (!process.stdin.isTTY) {
      try {
        input = fs.readFileSync(0, "utf8");
      } catch {
        input = "";
      }
    }
    if (opts.patches.length > 0) {
      const result = patchSeedreamPrompt(input, opts.patches);
      const stdout = opts.json ? `${JSON.stringify(result, null, 2)}\n` : `${result.prompt}\n`;
      return { status: result.validation.ok ? 0 : 1, stdout, stderr: "" };
    }
    if (!opts.engine) {
      throw new Error("--engine seedream|soul|nano-banana|midjourney|flux (or --patch <layer>=<text>) is required");
    }
    const result = lowerPrompt(input, { engine: opts.engine, ref: opts.ref });
    const stdout = opts.json ? `${JSON.stringify(result, null, 2)}\n` : `${result.prompt}\n`;
    return { status: result.validation.ok ? 0 : 1, stdout, stderr: "" };
  } catch (error) {
    return { status: 1, stdout: "", stderr: `lower_prompt: ${error.message}\n` };
  }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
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
  const argv = process.argv.slice(2);
  let needsStdin = false;
  try {
    const preview = parseCliArgs(argv);
    needsStdin = !preview.help && !preview.file && (Boolean(preview.engine) || preview.patches.length > 0);
  } catch {
    needsStdin = false;
  }
  const stdinText = needsStdin ? await readStdin() : "";
  const { status, stdout, stderr } = runCli(argv, stdinText);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = status;
}
