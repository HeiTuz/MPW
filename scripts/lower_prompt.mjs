#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";
import { SEEDREAM_REF_FACE_ONLY, extractBodyPhrasesFromIdentity } from "./body_spec.mjs";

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
  "props",
  "nails",
  "expression",
  "hair and makeup",
  "hair",
  "makeup",
  "outfit",
  "outerwear",
  "inner layers",
  "legwear",
  "product",
  "label",
  "text",
  "layout",
  "style",
  "light",
  "optics",
  "camera",
];

const SOUL_SECTION_ORDER = [...SEEDREAM_SECTION_ORDER];

const WEAVE_SECTION_GROUP = new Map([
  ["hair", "hair and makeup"],
  ["makeup", "hair and makeup"],
  ["outerwear", "outfit"],
  ["inner layers", "outfit"],
  ["props", "props and nails"],
  ["nails", "props and nails"],
  ["product", "product"],
  ["label", "label"],
  ["text", "text"],
  ["layout", "layout"],
  ["keep", "keep"],
]);

const EDIT_OPENER_VERB_RE = /^(?:edit|replace|change|remove|add|swap|recolor)\b/iu;
const EDIT_OPENER_CONTEXT_RE =
  /\b(?:attached\s+photo|attached\s+image|source\s+image|input\s+image|original\s+photo|original\s+image|image\s*\d+|only)\b/iu;
const SECOND_SUBJECT_SEMI_RE =
  /^;\s*(?:he|she|they|the\s+man|the\s+woman|the\s+boy|the\s+girl|the\s+other|on\s+the\s+(?:left|right)|beside|next\s+to)\b/iu;

function isEditPrompt(parsed) {
  if (parsed.sectionMap.has("keep")) return true;
  const opener = (parsed.mediumSentence || "").trim();
  return EDIT_OPENER_VERB_RE.test(opener) && EDIT_OPENER_CONTEXT_RE.test(opener);
}

function isSpecificNonCjkHead(head) {
  if (!head || NATIVE_CHAR_RE.test(head)) return false;
  const trimmed = head.trim();
  if (!trimmed) return false;
  return (
    /[A-Z]/u.test(trimmed) ||
    QUOTED_COPY_RE.test(trimmed) ||
    /\b\d+(?:mm|mp|fps|iso)\b|f\/\d/iu.test(trimmed)
  );
}

function extractCoupleRefKeep(identityText) {
  const normalized = identityText.replace(/\s+/gu, " ").trim();
  if (!normalized) {
    return "Keep both attached reference people's faces, skin tones, ages, and builds as-is; take no outfits, hair, poses, lighting, or background from the references.";
  }
  let cleaned = normalized
    .replace(/\bIf\s+none\s+(?:is|are)\s+provided,.*$/iu, "")
    .replace(/^If\s+(?:an?\s+)?attached\s+(?:image|photo)s?\s+(?:is|are)\s+provided,\s*/iu, "")
    .trim();
  if (!cleaned) {
    return "Keep both attached reference people's faces, skin tones, ages, and builds as-is; take no outfits, hair, poses, lighting, or background from the references.";
  }
  return ensurePeriod(capitalizeFirst(cleaned));
}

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
  const hasMale = /\b(?:man|boy|male|he is|his own)\b|남성|남자/iu.test(probe);
  const hasFemale = /\b(?:woman|girl|female|she is|her own)\b|여성|여자/iu.test(probe);
  const hasCoupleCue =
    /\b(?:couple|two\s+(?:people|subjects|persons|friends|lovers|women|men)|both\s+(?:subjects|people|persons|of\s+them))\b|커플|두\s*사람|연인/iu.test(
      probe,
    );
  if ((hasMale && hasFemale) || hasCoupleCue) return "couple";
  if (hasMale) return "male";
  if (hasFemale) return "female";
  const bodyMale = /\b(?:he|his|him)\b/iu.test(allBodyText);
  const bodyFemale = /\b(?:she|her)\b/iu.test(allBodyText);
  if (bodyMale && bodyFemale) return "couple";
  if (bodyMale) return "male";
  return "female";
}

function extractNoRefIdentity(identityText, gender, { concise = false } = {}) {
  const normalized = identityText.replace(/\s+/gu, " ").trim();
  const fallbackMatch = /\bIf none (?:is|are) provided,\s*(.+)$/iu.exec(normalized);
  let tail = fallbackMatch ? fallbackMatch[1].trim() : normalized;

  if (!fallbackMatch) {
    tail = tail.replace(/^If (?:an? )?attached (?:image|photo)s? (?:is|are) provided,[^.]*\.\s*/iu, "");
    tail = tail.replace(/^Hair,\s*makeup and everything else follow this prompt\.\s*/iu, "");
  }

  const ratioSplit = /^(.*?[.?!。])\s*(In either case\b.*)$/iu.exec(tail);
  let personaSentence = ratioSplit ? ratioSplit[1].trim() : tail;
  let ratioSentence = ratioSplit ? ratioSplit[2].trim() : "";

  personaSentence = ensurePeriod(capitalizeFirst(personaSentence));

  if (concise) {
    if (gender === "couple") return personaSentence;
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
  if (!/^(?:she|he|they|her|his|their|the)\b/iu.test(ratioBody)) {
    ratioBody = `${gender === "male" ? "He has" : gender === "couple" ? "They have" : "She has"} ${ratioBody}`;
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
  const group = WEAVE_SECTION_GROUP.get(sectionNorm) ?? sectionNorm;
  if (group === "keep") {
    return ensurePeriod(cleanDesc);
  }
  const hasCjkHead = Boolean(head && NATIVE_CHAR_RE.test(head));
  const hasSpecificLatinHead = Boolean(head && !hasCjkHead && isSpecificNonCjkHead(head));
  if (!hasCjkHead && !hasSpecificLatinHead) {
    return ensurePeriod(cleanDesc);
  }
  if (mixKey(cleanDesc).includes(mixKey(head)) || cleanDesc.toLowerCase().includes(head.toLowerCase())) {
    return ensurePeriod(cleanDesc);
  }
  const starter = lowercaseStarter(cleanDesc);
  const poss = context.gender === "male" ? "His" : context.gender === "couple" ? "Their" : "Her";

  if (group === "label" || group === "text") {
    if (hasSpecificLatinHead) {
      return ensurePeriod(`${head}: ${cleanDesc}`);
    }
    return ensurePeriod(`Featuring ${head}, ${starter}`);
  }

  if (group === "layout") {
    return ensurePeriod(`Arranged with ${head}, ${starter}`);
  }

  if (group === "outfit" || group === "legwear" || group === "props and nails" || group === "product") {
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
    if (group === "outfit") return ensurePeriod(`Styled in ${head}, ${starter}`);
    if (group === "legwear") return ensurePeriod(`Paired with ${head}, ${starter}`);
    if (group === "product" && hasSpecificLatinHead) return ensurePeriod(`${head}: ${cleanDesc}`);
    return ensurePeriod(`Featuring ${head}, ${starter}`);
  }

  if (group === "scene") {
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

  if (group === "hair and makeup") {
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

  if (group === "pose") {
    if (/^(?:She|He)\s+stands\b/iu.test(cleanDesc)) {
      return ensurePeriod(`Holding a ${head} stance, ${starter}`);
    }
    if (/^(?:Seated|Standing|Leaning|Walking|Turning|Crouching|Resting|Angled|Posed|Facing|Half-turned|Turned)\b/iu.test(cleanDesc)) {
      return ensurePeriod(`Holding ${head}, ${starter}`);
    }
    return ensurePeriod(`Posed in ${head}, ${starter}`);
  }

  if (group === "expression") {
    if (
      /^(?:The\s+|Her\s+|His\s+|Their\s+|Eyes|Brows|Upper\s+lids|One\s+brow|Lashes|Lips|Gaze|Mouth|A\s+|An\s+|She\s+|He\s+|They\s+)/iu.test(
        cleanDesc,
      )
    ) {
      return ensurePeriod(`Showing ${head}, ${starter}`);
    }
    return ensurePeriod(`${poss} ${head} expression shows ${starter}`);
  }

  if (group === "light") {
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

  if (group === "optics") {
    const shotOnM = /^Shot\s+on\s+(.+)$/iu.exec(cleanDesc);
    if (shotOnM) {
      return ensurePeriod(`Shot on ${head} with ${shotOnM[1]}`);
    }
    const shotWithM = /^Shot\s+with\s+(.+)$/iu.exec(cleanDesc);
    if (shotWithM) {
      return ensurePeriod(`Shot ${hasSpecificLatinHead ? "on" : "with"} ${head}, ${shotWithM[1]}`);
    }
    return ensurePeriod(`Shot ${hasSpecificLatinHead ? "on" : "with"} ${head}, ${starter}`);
  }

  if (group === "camera") {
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

  if (group === "style") {
    const artAdjM = /^(A|An|The)\s+([a-z-]+)\s+(.+)$/iu.exec(cleanDesc);
    if (artAdjM) {
      return ensurePeriod(`${artAdjM[1]} ${artAdjM[2]} ${head} ${artAdjM[3]}`);
    }
    return ensurePeriod(`Styled with ${head} restraint, ${starter}`);
  }

  if (hasSpecificLatinHead) {
    return ensurePeriod(`${head}: ${cleanDesc}`);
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

function extractSpecificCloserMedium(finishSection) {
  if (!finishSection?.items?.length) return null;
  for (const item of finishSection.items) {
    const clean = item.desc.replace(ANTI_CG_PHRASE_RE, "").trim();
    const stillM = /\bas\s+(a\s+still\s+from\s+[^.?!。]+?)[.?!。]?$/iu.exec(clean);
    if (stillM) return stillM[1].trim();
    const readsM = /\breads?\s+as\s+(an?\s+[^.?!。]+?)[.?!。]?$/iu.exec(clean);
    if (!readsM) continue;
    let phrase = readsM[1].trim().replace(/[,;:\s]+$/u, "");
    const beforeShot = phrase.replace(/\s+shot\s+on\b.+$/iu, "").trim();
    const isGenericBase = /^an?\s+real\s+(?:still[- ]life\s+|studio\s+)?(?:photograph|photo|portrait|image)$/iu.test(
      beforeShot,
    );
    if (!isGenericBase && beforeShot.length >= 12) {
      phrase = beforeShot;
    }
    if (/^an?\s+real\s+(?:still[- ]life\s+|studio\s+)?(?:photograph|photo|portrait|image)$/iu.test(phrase)) {
      continue;
    }
    return phrase;
  }
  return null;
}

function buildSeedreamFinish({ hasPerson, lowRes, hasQuotedCopy, finishSection }) {
  const noTextPart = hasQuotedCopy ? "" : "on-screen text, ";
  const finText = finishSection ? finishSection.rawLines.join(" ") : "";
  const wherePhrase = /\bphotographed\s+in\s+a\s+studio\b/iu.test(finText) ? "in a studio" : "on location";
  const specificMedium = extractSpecificCloserMedium(finishSection);
  const mediumLead = specificMedium
    ? `実写 ${specificMedium}`
    : hasPerson
      ? `実写 real person photographed ${wherePhrase}`
      : `実写 real photo shot ${wherePhrase}`;
  const banTail = hasPerson
    ? `no illustration, anime, 3D, CGI, ${noTextPart}watermark, border or extra fingers.`
    : `no illustration, anime, 3D, CGI, ${noTextPart}watermark or border.`;
  if (lowRes) {
    const resolutionLine =
      finishSection?.items.find((item) => /resolution|no individual pores/iu.test(item.desc))?.desc ??
      "Soft edges, smeared 질감, native 480-line camcorder resolution.";
    const cleanRes = ensurePeriod(resolutionLine.replace(/\s+—\s+/gu, ", "));
    return [cleanRes, `${mediumLead}, ${banTail}`];
  }

  if (hasPerson) {
    return ["극사실 실사 detail, 피부결, 선예도, 질감.", `${mediumLead}, ${banTail}`];
  }

  return ["극사실 실사 detail, 선예도, 질감, natural wear.", `${mediumLead}, ${banTail}`];
}

function orderedBodySections(sections, preferredOrder, { includeKeep = false } = {}) {
  const skip = new Set(["identity reference", "finish"]);
  if (!includeKeep) skip.add("keep");
  const byNorm = new Map();
  const extras = [];
  for (const sec of sections) {
    if (skip.has(sec.norm)) continue;
    if (preferredOrder.includes(sec.norm) || (includeKeep && sec.norm === "keep")) {
      if (!byNorm.has(sec.norm)) byNorm.set(sec.norm, { ...sec, items: [...sec.items] });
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
  if (!preferredOrder.includes("light") && extras.length) {
    ordered.push(...extras);
  }
  if (includeKeep && byNorm.has("keep")) {
    ordered.push(byNorm.get("keep"));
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
  if (semiMatch && !NATIVE_CHAR_RE.test(semiMatch[0]) && !SECOND_SUBJECT_SEMI_RE.test(semiMatch[0])) {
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
    if (SECOND_SUBJECT_SEMI_RE.test(match[0])) continue;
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

const NATIVE_CHAR_G_RE = new RegExp(`[${NATIVE_CHAR_CLASS}]`, "gu");
const NATIVE_SPACE_PREFIX_START_RE = /^(?:[0-9]+:[0-9]+|[A-Z][A-Za-z0-9]*-[0-9]+)[ ]+/u;

const PROTECTED_MIX_SPANS_RE = new RegExp(
  [
    UNQUOTE_G_RE.source,
    "\\bphotographed\\s+in\\s+a\\s+studio\\b",
    "\\bof\\s+a\\s+(?:single-use\\s+film\\s+camera|480-line\\s+camcorder)\\b",
    "\\b(?:35mm|16mm|120)\\s+film(?:\\s+camera)?\\b",
    "\\bblack[- ]and[- ]white\\b",
    "\\bPhase\\s+One\\s+P45\\s+39-megapixel\\s+CCD\\s+digital\\s+back\\b",
    "\\bCalifornia\\s+golden\\s+hour\\s+film\\s+photograph\\s+shot\\s+on\\s+Kodak\\s+Portra\\s+400\\b",
    "\\bIlford\\s+HP5\\s+Plus\\b",
    "\\bVHS-C\\s+camcorder\\b",
    "\\banalog\\s+SLR\\b",
    "\\bsleek\\s+low\\s+bun\\b",
    "\\bNatural\\s+skin\\s+translucency\\b",
    "\\bshows\\s+only\\s+small,\\s*even\\s+ripples\\s+at\\s+the\\s+shoulders\\b",
    "\\bwarm\\s+gray,\\s*muted\\s+blue-gray,\\s*soft\\s+rose\\b",
    "\\bFramed\\s+in\\s+바스트\\s*샷,\\s*from\\s+just\\s+above\\s+her\\s+hair\\b",
    "\\bfrom\\s+his\\s+face\\b",
    "\\bbeside\\s+him\\s+pointed\\b",
    "\\bdrops\\s+him\\s+dead\\s+center\\b",
    "\\bheld\\s+near\\s+his\\s+chest\\b",
    "\\bupper\\s+chest\\b",
    "\\bbare\\s+face\\b",
    "\\bNo\\s+makeup\\b",
    "\\b(?:real|individual)\\s+(?:skin\\s+)?pores\\b",
    "\\bskin\\s+tone\\b",
    "\\bsingle-use\\s+film\\s+camera\\b",
    "\\bcolor\\s+negative\\b",
    "\\bsilver-gelatin\\s+film\\b",
    "\\bwhite\\s+balance\\b",
    "\\b(?:vertical|horizontal|square)\\s+(?:3:4\\s+|4:3\\s+|2:3\\s+|3:2\\s+|1:1\\s+)?frame\\b",
    "\\bout\\s+of\\s+frame\\b",
  ].join("|"),
  "giu",
);

const SYNONYM_GROUPS = [
  ["실루엣", "シルエット"],
  ["투명감", "透明感", "通透"],
  ["여백", "余白", "留白"],
  ["분위기", "空気感", "氛围感"],
  ["소프트박스", "ソフトボックス"],
  ["윤기", "ツヤ", "은은한 광택", "광택"],
  ["선예도", "锐度"],
  ["보케", "ボケ", "背景のボケ", "虚化", "아웃포커싱"],
  ["캐치라이트", "キャッチライト", "眼神光", "瞳の光"],
  ["플래시", "ストロボ"],
  ["자연광", "自然光"],
  ["역광", "逆光"],
  ["暗部", "그림자"],
  ["哑光", "무광", "매트"],
  ["질감", "피부결"],
];

const SYNONYM_LOOKUP = new Map();
for (const group of SYNONYM_GROUPS) {
  const keys = group.map((t) => mixKey(t));
  for (const k of keys) SYNONYM_LOOKUP.set(k, keys);
}

export function hasSynonymInText(text, token) {
  const tk = mixKey(token);
  const textKey = mixKey(text);
  if (textKey.includes(tk)) return true;
  const group = SYNONYM_LOOKUP.get(tk);
  if (!group) return false;
  return group.some((gk) => textKey.includes(gk));
}

const MIX_SMILE_RE =
  /\b(?:smile|smiling|laugh|laughter|grin|beam|joy|playful|wink|mischievous|cheerful)\b|미소|웃|하하|푸\s*리르/iu;

// Verified KR/CN/JP lexicon-listed inline substitutions (balanced across KR, CN, and JP; multi-word phrases first).
// Uses (?<![A-Za-z0-9-]) / (?![A-Za-z0-9-]) boundaries so hyphenated English compounds are never corrupted.
export const INLINE_NATIVE_MIX_RULES = [
  // Multi-word Lighting & Atmosphere (JP / CN / KR balanced)
  { re: /(?<![A-Za-z0-9-])soft\s+shadows?(?![A-Za-z0-9-])/giu, token: "やわらかい影", script: "jp", guard: "noHardLight" },
  { re: /(?<![A-Za-z0-9-])long\s+shadows?(?![A-Za-z0-9-])/giu, token: "長い影", script: "jp" },
  { re: /(?<![A-Za-z0-9-])cast\s+shadows?(?![A-Za-z0-9-])/giu, token: "落ち影", script: "jp" },
  { re: /(?<![A-Za-z0-9-])dappled\s+(?:sun)?light(?![A-Za-z0-9-])/giu, token: "木漏れ日", script: "jp" },
  { re: /(?<![A-Za-z0-9-])morning\s+(?:sun)?light(?![A-Za-z0-9-])/giu, token: "朝の光", script: "jp" },
  { re: /(?<![A-Za-z0-9-])window\s+light(?![A-Za-z0-9-])/giu, token: "窓明かり", script: "jp" },
  { re: /(?<![A-Za-z0-9-])streetlight(?:\s+glow)?(?![A-Za-z0-9-])/giu, token: "街灯の光", script: "jp" },
  { re: /(?<![A-Za-z0-9-])neon\s+signs?(?![A-Za-z0-9-])/giu, token: "ネオンサイン", script: "jp" },
  { re: /(?<![A-Za-z0-9-])neon\s+reflections?(?![A-Za-z0-9-])/giu, token: "ネオン反射", script: "jp" },
  { re: /(?<![A-Za-z0-9-])wet\s+(?:pavement|asphalt|road|street)(?![A-Za-z0-9-])/giu, token: "濡れた路面", script: "jp" },
  { re: /(?<![A-Za-z0-9-])blue\s+hour(?![A-Za-z0-9-])/giu, token: "ブルーアワー", script: "jp" },
  { re: /(?<![A-Za-z0-9-])magic\s+hour(?![A-Za-z0-9-])/giu, token: "マジックアワー", script: "jp" },
  { re: /(?<![A-Za-z0-9-])golden\s+hour(?![A-Za-z0-9-])/giu, token: "골든아워", script: "kr" },
  { re: /(?<![A-Za-z0-9-])direct\s+sunlight(?![A-Za-z0-9-])/giu, token: "직사광", script: "kr" },
  { re: /(?<![A-Za-z0-9-])natural\s+(?:day)?light(?![A-Za-z0-9-])/giu, token: "자연광", script: "kr", guard: "noStudio" },
  { re: /(?<![A-Za-z0-9-])side\s+light(?:ing)?(?![A-Za-z0-9-])/giu, token: "측면광", script: "kr" },
  { re: /(?<![A-Za-z0-9-])front\s+light(?:ing)?(?![A-Za-z0-9-])/giu, token: "순광", script: "kr" },
  { re: /(?<![A-Za-z0-9-])fill\s+light(?![A-Za-z0-9-])/giu, token: "보조광", script: "kr" },
  { re: /(?<![A-Za-z0-9-])bounce\s+light(?![A-Za-z0-9-])/giu, token: "간접광", script: "kr" },
  { re: /(?<![A-Za-z0-9-])ambient\s+light(?![A-Za-z0-9-])/giu, token: "环境光", script: "cn" },
  { re: /(?<![A-Za-z0-9-])rim\s+light(?:ing)?(?![A-Za-z0-9-])/giu, token: "リムライト", script: "jp" },
  { re: /(?<![A-Za-z0-9-])hard\s+light(?:ing)?(?![A-Za-z0-9-])/giu, token: "硬光", script: "cn" },
  { re: /(?<![A-Za-z0-9-])(?:soft|diffused?)\s+light(?:ing)?(?![A-Za-z0-9-])/giu, token: "柔光", script: "cn", guard: "noHardLight" },
  { re: /(?<![A-Za-z0-9-])key\s+light(?![A-Za-z0-9-])/giu, token: "柔光", script: "cn", guard: "noHardLight" },
  { re: /(?<![A-Za-z0-9-])(?:blown|clipped)\s+highlights?(?![A-Za-z0-9-])/giu, token: "白飛び", script: "jp" },
  { re: /(?<![A-Za-z0-9-])crushed\s+(?:shadows?|blacks?)(?![A-Za-z0-9-])/giu, token: "黒つぶれ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])shadow\s+(?:detail|side)(?![A-Za-z0-9-])/giu, token: "暗部", script: "cn" },
  { re: /(?<![A-Za-z0-9-])highlight\s+roll-?off(?![A-Za-z0-9-])/giu, token: "高光滚落", script: "cn" },
  { re: /(?<![A-Za-z0-9-])color\s+temperature(?![A-Za-z0-9-])/giu, token: "色温", script: "cn" },
  { re: /(?<![A-Za-z0-9-])low\s+contrast(?![A-Za-z0-9-])/giu, token: "低对比度", script: "cn" },
  { re: /(?<![A-Za-z0-9-])low\s+saturation(?![A-Za-z0-9-])/giu, token: "低饱和", script: "cn" },
  { re: /(?<![A-Za-z0-9-])cool[- ]toned?(?![A-Za-z0-9-])/giu, token: "冷调", script: "cn" },
  { re: /(?<![A-Za-z0-9-])warm[- ]toned?(?![A-Za-z0-9-])/giu, token: "웜톤", script: "kr" },
  // Multi-word Optics & Camera (JP / CN / KR balanced)
  { re: /(?<![A-Za-z0-9-])(?:creamy\s+|smooth\s+)?background\s+(?:bokeh|blur)(?![A-Za-z0-9-])/giu, token: "背景のボケ", script: "jp", guard: "noDeepFocus" },
  { re: /(?<![A-Za-z0-9-])foreground\s+blur(?![A-Za-z0-9-])/giu, token: "前ボケ", script: "jp", guard: "noDeepFocus" },
  { re: /(?<![A-Za-z0-9-])shallow\s+depth(?:\s+of\s+field)?(?![A-Za-z0-9-])/giu, token: "浅景深", script: "cn", guard: "noDeepFocus" },
  { re: /(?<![A-Za-z0-9-])deep\s+(?:depth\s+of\s+field|focus)(?![A-Za-z0-9-])/giu, token: "パンフォーカス", script: "jp" },
  { re: /(?<![A-Za-z0-9-])natural\s+perspective(?![A-Za-z0-9-])/giu, token: "自然透视", script: "cn" },
  { re: /(?<![A-Za-z0-9-])out\s+of\s+focus(?![A-Za-z0-9-])/giu, token: "虚化", script: "cn", guard: "noDeepFocus" },
  { re: /(?<![A-Za-z0-9-])soft\s+focus(?![A-Za-z0-9-])/giu, token: "柔焦", script: "cn" },
  { re: /(?<![A-Za-z0-9-])film\s+grain(?![A-Za-z0-9-])/giu, token: "胶片颗粒", script: "cn" },
  { re: /(?<![A-Za-z0-9-])digital\s+noise(?![A-Za-z0-9-])/giu, token: "ノイズ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])lens\s+flare(?![A-Za-z0-9-])/giu, token: "レンズフレア", script: "jp" },
  { re: /(?<![A-Za-z0-9-])light\s+leaks?(?![A-Za-z0-9-])/giu, token: "光漏れ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])(?:motion\s+blur|camera\s+shake)(?![A-Za-z0-9-])/giu, token: "手ブレ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])tonal\s+(?:gradation|separation|transitions?)(?![A-Za-z0-9-])/giu, token: "계조", script: "kr" },
  { re: /(?<![A-Za-z0-9-])standard\s+lens(?![A-Za-z0-9-])/giu, token: "標準レンズ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])wide[- ]angle(?![A-Za-z0-9-])/giu, token: "広角", script: "jp" },
  { re: /(?<![A-Za-z0-9-])eye[- ]level(?![A-Za-z0-9-])/giu, token: "눈높이", script: "kr" },
  { re: /(?<![A-Za-z0-9-])high[- ]angle(?![A-Za-z0-9-])/giu, token: "ハイアングル", script: "jp" },
  { re: /(?<![A-Za-z0-9-])low[- ]angle(?![A-Za-z0-9-])/giu, token: "ローアングル", script: "jp" },
  { re: /(?<![A-Za-z0-9-])(?:waist-up|chest-up)(?![A-Za-z0-9-])/giu, token: "バストアップ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])full[- ]body(?![A-Za-z0-9-])/giu, token: "全身ショット", script: "jp" },
  { re: /(?<![A-Za-z0-9-])close[- ]up(?![A-Za-z0-9-])/giu, token: "特写", script: "cn" },
  { re: /(?<![A-Za-z0-9-])three[- ]quarter(?![A-Za-z0-9-])/giu, token: "반측면", script: "kr" },
  // Multi-word Material, Skin, Mood, Scene
  { re: /(?<![A-Za-z0-9-])negative\s+space(?![A-Za-z0-9-])/giu, token: "余白", script: "cn" },
  { re: /(?<![A-Za-z0-9-])breathing\s+room(?![A-Za-z0-9-])/giu, token: "여백", script: "kr" },
  { re: /(?<![A-Za-z0-9-])open\s+space(?![A-Za-z0-9-])/giu, token: "留白", script: "cn" },
  { re: /(?<![A-Za-z0-9-])bare[- ]skin(?![A-Za-z0-9-])/giu, token: "素肌感", script: "cn" },
  { re: /(?<![A-Za-z0-9-])skin\s+texture(?![A-Za-z0-9-])/giu, token: "피부결", script: "kr", guard: "noLowRes" },
  { re: /(?<![A-Za-z0-9-])surface\s+texture(?![A-Za-z0-9-])/giu, token: "질감", script: "kr" },
  { re: /(?<![A-Za-z0-9-])subtle\s+sheen(?![A-Za-z0-9-])/giu, token: "은은한 광택", script: "kr", guard: "noMatteOrMono" },
  { re: /(?<![A-Za-z0-9-])trench\s+coat(?![A-Za-z0-9-])/giu, token: "风衣", script: "cn" },
  { re: /(?<![A-Za-z0-9-])rainy\s+night(?![A-Za-z0-9-])/giu, token: "雨夜", script: "cn" },
  { re: /(?<![A-Za-z0-9-])night\s+(?:view|scene)(?![A-Za-z0-9-])/giu, token: "야경", script: "kr" },
  { re: /(?<![A-Za-z0-9-])compact\s+(?:digital\s+)?camera(?![A-Za-z0-9-])/giu, token: "コンデジ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])film\s+camera(?![A-Za-z0-9-])/giu, token: "フィルムカメラ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])seamless\s+paper(?![A-Za-z0-9-])/giu, token: "배경지", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:baby\s+hairs?|flyaways?|loose\s+strands?)(?![A-Za-z0-9-])/giu, token: "おくれ毛", script: "jp" },
  { re: /(?<![A-Za-z0-9-])creamy[- ]white(?![A-Za-z0-9-])/giu, token: "奶油白", script: "cn" },
  { re: /(?<![A-Za-z0-9-])dark\s+green(?![A-Za-z0-9-])/giu, token: "墨绿", script: "cn" },
  { re: /(?<![A-Za-z0-9-])clear\s+eyes(?![A-Za-z0-9-])/giu, token: "澄んだ瞳", script: "jp" },
  { re: /(?<![A-Za-z0-9-])downcast\s+eyes(?![A-Za-z0-9-])/giu, token: "伏し目", script: "jp" },
  { re: /(?<![A-Za-z0-9-])film\s+look(?![A-Za-z0-9-])/giu, token: "胶片感", script: "cn" },
  // Single-word Lighting / Optics / Texture / Scene / Outfit (carefully balanced across JP, CN, KR)
  { re: /(?<![A-Za-z0-9-])highlights?(?![A-Za-z0-9-])/giu, token: "高光", script: "cn" },
  { re: /(?<![A-Za-z0-9-])shadows?(?![A-Za-z0-9-])/giu, token: "暗部", script: "cn" },
  { re: /(?<![A-Za-z0-9-])shade(?![A-Za-z0-9-])/giu, token: "그늘", script: "kr" },
  { re: /(?<![A-Za-z0-9-])daylight(?![A-Za-z0-9-])/giu, token: "자연광", script: "kr", guard: "noStudio" },
  { re: /(?<![A-Za-z0-9-])(?:backlight|backlit)(?![A-Za-z0-9-])/giu, token: "逆光", script: "cn" },
  { re: /(?<![A-Za-z0-9-])overcast(?![A-Za-z0-9-])/giu, token: "薄曇り", script: "jp" },
  { re: /(?<![A-Za-z0-9-])sunset(?![A-Za-z0-9-])/giu, token: "夕焼け", script: "jp" },
  { re: /(?<![A-Za-z0-9-])(?:dusk|twilight)(?![A-Za-z0-9-])/giu, token: "黄昏", script: "cn" },
  { re: /(?<![A-Za-z0-9-])catchlights?(?![A-Za-z0-9-])/giu, token: "キャッチライト", script: "jp" },
  { re: /(?<![A-Za-z0-9-])softbox(?:es)?(?![A-Za-z0-9-])/giu, token: "ソフトボックス", script: "jp" },
  { re: /(?<![A-Za-z0-9-])strobes?(?![A-Za-z0-9-])/giu, token: "ストロボ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])flash(?![A-Za-z0-9-])/giu, token: "플래시", script: "kr" },
  { re: /(?<![A-Za-z0-9-])high[- ]key(?![A-Za-z0-9-])/giu, token: "ハイキー", script: "jp" },
  { re: /(?<![A-Za-z0-9-])low[- ]key(?![A-Za-z0-9-])/giu, token: "ローキー", script: "jp" },
  { re: /(?<![A-Za-z0-9-])silhouette(?![A-Za-z0-9-])/giu, token: "シルエット", script: "jp" },
  { re: /(?<![A-Za-z0-9-])neon(?![A-Za-z0-9-])/giu, token: "霓虹", script: "cn" },
  { re: /(?<![A-Za-z0-9-])bokeh(?![A-Za-z0-9-])/giu, token: "ボケ", script: "jp", guard: "noDeepFocus" },
  { re: /(?<![A-Za-z0-9-])blur(?:red)?(?![A-Za-z0-9-])/giu, token: "虚化", script: "cn", guard: "noDeepFocus" },
  { re: /(?<![A-Za-z0-9-])halation(?![A-Za-z0-9-])/giu, token: "ハレーション", script: "jp" },
  { re: /(?<![A-Za-z0-9-])bloom(?![A-Za-z0-9-])/giu, token: "ブルーム", script: "jp" },
  { re: /(?<![A-Za-z0-9-])vignett(?:e|ing)(?![A-Za-z0-9-])/giu, token: "暗角", script: "cn" },
  { re: /(?<![A-Za-z0-9-])grain(?![A-Za-z0-9-])/giu, token: "噪点", script: "cn" },
  { re: /(?<![A-Za-z0-9-])noise(?![A-Za-z0-9-])/giu, token: "ノイズ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])sharpness(?![A-Za-z0-9-])/giu, token: "선예도", script: "kr", guard: "noLowRes" },
  { re: /(?<![A-Za-z0-9-])sharp(?![A-Za-z0-9-])/giu, token: "锐度", script: "cn", guard: "noLowRes" },
  { re: /(?<![A-Za-z0-9-])gradation(?![A-Za-z0-9-])/giu, token: "계조", script: "kr" },
  { re: /(?<![A-Za-z0-9-])desaturated(?![A-Za-z0-9-])/giu, token: "低饱和", script: "cn" },
  { re: /(?<![A-Za-z0-9-])telephoto(?![A-Za-z0-9-])/giu, token: "望遠", script: "jp" },
  { re: /(?<![A-Za-z0-9-])handheld(?![A-Za-z0-9-])/giu, token: "手持ち", script: "jp" },
  { re: /(?<![A-Za-z0-9-])selfie(?![A-Za-z0-9-])/giu, token: "셀카", script: "kr" },
  { re: /(?<![A-Za-z0-9-])matte(?![A-Za-z0-9-])/giu, token: "哑光", script: "cn" },
  { re: /(?<![A-Za-z0-9-])sheer(?![A-Za-z0-9-])/giu, token: "透け感", script: "jp" },
  { re: /(?<![A-Za-z0-9-])see-through(?![A-Za-z0-9-])/giu, token: "透け感", script: "jp" },
  { re: /(?<![A-Za-z0-9-])translucen(?:cy|t)(?![A-Za-z0-9-])/giu, token: "透明感", script: "cn" },
  { re: /(?<![A-Za-z0-9-])(?:sheen|glossy|gloss|luster)(?![A-Za-z0-9-])/giu, token: "ツヤ", script: "jp", guard: "noMatteOrMono" },
  { re: /(?<![A-Za-z0-9-])texture(?![A-Za-z0-9-])/giu, token: "질감", script: "kr" },
  { re: /(?<![A-Za-z0-9-])atmosphere(?![A-Za-z0-9-])/giu, token: "空気感", script: "cn" },
  { re: /(?<![A-Za-z0-9-])mood(?![A-Za-z0-9-])/giu, token: "분위기", script: "kr" },
  { re: /(?<![A-Za-z0-9-])minimalist(?![A-Za-z0-9-])/giu, token: "极简", script: "cn" },
  { re: /(?<![A-Za-z0-9-])minimal(?![A-Za-z0-9-])/giu, token: "미니멀", script: "kr" },
  { re: /(?<![A-Za-z0-9-])vintage(?![A-Za-z0-9-])/giu, token: "复古", script: "cn" },
  { re: /(?<![A-Za-z0-9-])retro(?![A-Za-z0-9-])/giu, token: "레트로", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cinematic(?![A-Za-z0-9-])/giu, token: "电影感", script: "cn" },
  { re: /(?<![A-Za-z0-9-])relaxed(?![A-Za-z0-9-])/giu, token: "松弛感", script: "cn" },
  { re: /(?<![A-Za-z0-9-])sepia(?![A-Za-z0-9-])/giu, token: "セピア", script: "jp" },
  { re: /(?<![A-Za-z0-9-])gaze(?![A-Za-z0-9-])/giu, token: "시선", script: "kr" },
  { re: /(?<![A-Za-z0-9-])smile(?![A-Za-z0-9-])/giu, token: "미소", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cheekbones?(?![A-Za-z0-9-])/giu, token: "광대", script: "kr" },
  { re: /(?<![A-Za-z0-9-])forehead(?![A-Za-z0-9-])/giu, token: "이마", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lips(?![A-Za-z0-9-])/giu, token: "입술", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:eyebrows?|brows)(?![A-Za-z0-9-])/giu, token: "눈썹", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:eyelashes|lashes)(?![A-Za-z0-9-])/giu, token: "속눈썹", script: "kr" },
  // Garments, Materials, Props, Scene
  { re: /(?<![A-Za-z0-9-])silk(?![A-Za-z0-9-])/giu, token: "真丝", script: "cn" },
  { re: /(?<![A-Za-z0-9-])velvet(?![A-Za-z0-9-])/giu, token: "ベルベット", script: "jp" },
  { re: /(?<![A-Za-z0-9-])linen(?![A-Za-z0-9-])/giu, token: "リネン", script: "jp" },
  { re: /(?<![A-Za-z0-9-])cashmere(?![A-Za-z0-9-])/giu, token: "캐시미어", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:knit|sweater)(?![A-Za-z0-9-])/giu, token: "니트", script: "kr" },
  { re: /(?<![A-Za-z0-9-])wool(?![A-Za-z0-9-])/giu, token: "울", script: "kr" },
  { re: /(?<![A-Za-z0-9-])jeans(?![A-Za-z0-9-])/giu, token: "ジーンズ", script: "jp" },
  { re: /(?<![A-Za-z0-9-])denim(?![A-Za-z0-9-])/giu, token: "데님", script: "kr" },
  { re: /(?<![A-Za-z0-9-])leather(?![A-Za-z0-9-])/giu, token: "가죽", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lace(?![A-Za-z0-9-])/giu, token: "레이스", script: "kr" },
  { re: /(?<![A-Za-z0-9-])tweed(?![A-Za-z0-9-])/giu, token: "트위드", script: "kr" },
  { re: /(?<![A-Za-z0-9-])satin(?![A-Za-z0-9-])/giu, token: "새틴", script: "kr" },
  { re: /(?<![A-Za-z0-9-])shirt(?![A-Za-z0-9-])/giu, token: "셔츠", script: "kr" },
  { re: /(?<![A-Za-z0-9-])jacket(?![A-Za-z0-9-])/giu, token: "재킷", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?<!clear\s)coat(?![A-Za-z0-9-])/giu, token: "코트", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cardigan(?![A-Za-z0-9-])/giu, token: "카디건", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:trousers|slacks)(?![A-Za-z0-9-])/giu, token: "スラックス", script: "jp" },
  { re: /(?<![A-Za-z0-9-])skirt(?![A-Za-z0-9-])/giu, token: "스커트", script: "kr" },
  { re: /(?<![A-Za-z0-9-])dress(?![A-Za-z0-9-])/giu, token: "원피스", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:eyeglasses|glasses)(?![A-Za-z0-9-])/giu, token: "안경", script: "kr" },
  { re: /(?<![A-Za-z0-9-])sunglasses(?![A-Za-z0-9-])/giu, token: "墨镜", script: "cn" },
  { re: /(?<![A-Za-z0-9-])stockings(?![A-Za-z0-9-])/giu, token: "丝袜", script: "cn" },
  { re: /(?<![A-Za-z0-9-])tights(?![A-Za-z0-9-])/giu, token: "타이즈", script: "kr" },
  { re: /(?<![A-Za-z0-9-])turtleneck(?![A-Za-z0-9-])/giu, token: "터틀넥", script: "kr" },
  { re: /(?<![A-Za-z0-9-])hoodie(?![A-Za-z0-9-])/giu, token: "후디", script: "kr" },
  { re: /(?<![A-Za-z0-9-])blazer(?![A-Za-z0-9-])/giu, token: "블레이저", script: "kr" },
  { re: /(?<![A-Za-z0-9-])overcoat(?![A-Za-z0-9-])/giu, token: "大衣", script: "cn" },
  { re: /(?<![A-Za-z0-9-])boots(?![A-Za-z0-9-])/giu, token: "부츠", script: "kr" },
  { re: /(?<![A-Za-z0-9-])sneakers(?![A-Za-z0-9-])/giu, token: "스니커즈", script: "kr" },
  { re: /(?<![A-Za-z0-9-])suede(?![A-Za-z0-9-])/giu, token: "스웨이드", script: "kr" },
  { re: /(?<![A-Za-z0-9-])fleece(?![A-Za-z0-9-])/giu, token: "플리스", script: "kr" },
  { re: /(?<![A-Za-z0-9-])ribbed(?![A-Za-z0-9-])/giu, token: "골지", script: "kr" },
  { re: /(?<![A-Za-z0-9-])oversized(?![A-Za-z0-9-])/giu, token: "오버사이즈", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cropped(?![A-Za-z0-9-])/giu, token: "크롭", script: "kr" },
  { re: /(?<![A-Za-z0-9-])umbrella(?![A-Za-z0-9-])/giu, token: "우산", script: "kr" },
  { re: /(?<![A-Za-z0-9-])coffee(?![A-Za-z0-9-])/giu, token: "커피", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cup(?![A-Za-z0-9-])/giu, token: "컵", script: "kr" },
  { re: /(?<![A-Za-z0-9-])mirror(?![A-Za-z0-9-])/giu, token: "거울", script: "kr" },
  { re: /(?<![A-Za-z0-9-])curtains?(?![A-Za-z0-9-])/giu, token: "커튼", script: "kr" },
  { re: /(?<![A-Za-z0-9-])bench(?![A-Za-z0-9-])/giu, token: "벤치", script: "kr" },
  { re: /(?<![A-Za-z0-9-])bricks?(?![A-Za-z0-9-])/giu, token: "벽돌", script: "kr" },
  { re: /(?<![A-Za-z0-9-])metal(?![A-Za-z0-9-])/giu, token: "금속", script: "kr" },
  { re: /(?<![A-Za-z0-9-])river(?![A-Za-z0-9-])/giu, token: "강", script: "kr" },
  { re: /(?<![A-Za-z0-9-])beach(?![A-Za-z0-9-])/giu, token: "해변", script: "kr" },
  { re: /(?<![A-Za-z0-9-])subway(?![A-Za-z0-9-])/giu, token: "지하철", script: "kr" },
  { re: /(?<![A-Za-z0-9-])taxi(?![A-Za-z0-9-])/giu, token: "택시", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lamp(?![A-Za-z0-9-])/giu, token: "램프", script: "kr" },
  { re: /(?<![A-Za-z0-9-])buttons?(?![A-Za-z0-9-])/giu, token: "단추", script: "kr" },
  { re: /(?<![A-Za-z0-9-])pockets?(?![A-Za-z0-9-])/giu, token: "주머니", script: "kr" },
  { re: /(?<![A-Za-z0-9-])scarf(?![A-Za-z0-9-])/giu, token: "스카프", script: "kr" },
  { re: /(?<![A-Za-z0-9-])necklace(?![A-Za-z0-9-])/giu, token: "목걸이", script: "kr" },
  { re: /(?<![A-Za-z0-9-])earrings?(?![A-Za-z0-9-])/giu, token: "귀걸이", script: "kr" },
  { re: /(?<![A-Za-z0-9-])nails?(?![A-Za-z0-9-])/giu, token: "네일", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lane(?![A-Za-z0-9-])/giu, token: "골목", script: "kr" },
  { re: /(?<![A-Za-z0-9-])digital(?![A-Za-z0-9-])/giu, token: "디지털", script: "kr" },
  { re: /(?<![A-Za-z0-9-])frame(?![A-Za-z0-9-])/giu, token: "프레임", script: "kr" },
  { re: /(?<![A-Za-z0-9-])skin(?![A-Za-z0-9-])/giu, token: "피부", script: "kr" },
  { re: /(?<![A-Za-z0-9-])hand(?![A-Za-z0-9-])/giu, token: "손", script: "kr" },
  { re: /(?<![A-Za-z0-9-])straight\s+hair(?![A-Za-z0-9-])/giu, token: "생머리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])medium-format(?![A-Za-z0-9-])/giu, token: "중형", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?<!color\s|slide\s|silver-gelatin\s|analog\s|35mm\s|16mm\s|120\s|single-use\s|instant\s)film(?![A-Za-z0-9-]|\s+(?:camera|grain|photograph|negative|border))/giu, token: "胶片", script: "cn" },
  { re: /(?<![A-Za-z0-9-])backdrop(?![A-Za-z0-9-])/giu, token: "배경지", script: "kr" },
  { re: /(?<![A-Za-z0-9-])studio(?![A-Za-z0-9-])/giu, token: "스튜디오", script: "kr" },
  { re: /(?<![A-Za-z0-9-])caf[eé](?![A-Za-z0-9-])/giu, token: "카페", script: "kr" },
  { re: /(?<![A-Za-z0-9-])street(?![A-Za-z0-9-])/giu, token: "거리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])alley(?![A-Za-z0-9-])/giu, token: "골목", script: "kr" },
  { re: /(?<![A-Za-z0-9-])window(?![A-Za-z0-9-])/giu, token: "창문", script: "kr" },
  { re: /(?<![A-Za-z0-9-])concrete(?![A-Za-z0-9-])/giu, token: "콘크리트", script: "kr" },
  { re: /(?<![A-Za-z0-9-])glass(?![A-Za-z0-9-])/giu, token: "유리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])morning(?![A-Za-z0-9-])/giu, token: "아침", script: "kr" },
  { re: /(?<![A-Za-z0-9-])afternoon(?![A-Za-z0-9-])/giu, token: "오후", script: "kr" },
  { re: /(?<![A-Za-z0-9-])night(?![A-Za-z0-9-])/giu, token: "밤", script: "kr" },
  // Colors & high-frequency visual nouns
  { re: /(?<![A-Za-z0-9-])white(?![A-Za-z0-9-])/giu, token: "화이트", script: "kr" },
  { re: /(?<![A-Za-z0-9-])black(?![A-Za-z0-9-])/giu, token: "블랙", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:gray|grey)(?![A-Za-z0-9-])/giu, token: "그레이", script: "kr" },
  { re: /(?<![A-Za-z0-9-])charcoal(?![A-Za-z0-9-])/giu, token: "차콜", script: "kr" },
  { re: /(?<![A-Za-z0-9-])beige(?![A-Za-z0-9-])/giu, token: "베이지", script: "kr" },
  { re: /(?<![A-Za-z0-9-])ivory(?![A-Za-z0-9-])/giu, token: "아이보리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])navy(?![A-Za-z0-9-])/giu, token: "네이비", script: "kr" },
  { re: /(?<![A-Za-z0-9-])brown(?![A-Za-z0-9-])/giu, token: "브라운", script: "kr" },
  { re: /(?<![A-Za-z0-9-])camel(?![A-Za-z0-9-])/giu, token: "카멜", script: "kr" },
  { re: /(?<![A-Za-z0-9-])burgundy(?![A-Za-z0-9-])/giu, token: "버건디", script: "kr" },
  { re: /(?<![A-Za-z0-9-])olive(?![A-Za-z0-9-])/giu, token: "올리브", script: "kr" },
  { re: /(?<![A-Za-z0-9-])pastel(?![A-Za-z0-9-])/giu, token: "파스텔", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cream(?![A-Za-z0-9-])/giu, token: "크림", script: "kr" },
  { re: /(?<![A-Za-z0-9-])silver(?![A-Za-z0-9-])/giu, token: "실버", script: "kr" },
  { re: /(?<![A-Za-z0-9-])red(?![A-Za-z0-9-])/giu, token: "레드", script: "kr" },
  { re: /(?<![A-Za-z0-9-])blue(?![A-Za-z0-9-])/giu, token: "블루", script: "kr" },
  { re: /(?<![A-Za-z0-9-])green(?![A-Za-z0-9-])/giu, token: "그린", script: "kr" },
  { re: /(?<![A-Za-z0-9-])pink(?![A-Za-z0-9-])/giu, token: "핑크", script: "kr" },
  { re: /(?<![A-Za-z0-9-])stillness(?![A-Za-z0-9-])/giu, token: "정적", script: "kr" },
  { re: /(?<![A-Za-z0-9-])contrast(?![A-Za-z0-9-])/giu, token: "대비", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:color(?:s|ing)?|tones?)(?![A-Za-z0-9-])/giu, token: "색감", script: "kr" },
  { re: /(?<![A-Za-z0-9-])reflections?(?![A-Za-z0-9-])/giu, token: "반사광", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:sunlight|sun)(?![A-Za-z0-9-])/giu, token: "햇빛", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lighting(?![A-Za-z0-9-])/giu, token: "조명", script: "kr" },
  { re: /(?<![A-Za-z0-9-])light(?![A-Za-z0-9-])/giu, token: "빛", script: "kr" },
  { re: /(?<![A-Za-z0-9-])focus(?![A-Za-z0-9-])/giu, token: "초점", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lens(?![A-Za-z0-9-])/giu, token: "렌즈", script: "kr" },
  { re: /(?<![A-Za-z0-9-])camera(?![A-Za-z0-9-])/giu, token: "카메라", script: "kr" },
  { re: /(?<![A-Za-z0-9-])portrait(?![A-Za-z0-9-])/giu, token: "인물", script: "kr" },
  { re: /(?<![A-Za-z0-9-])snapshot(?![A-Za-z0-9-])/giu, token: "스냅사진", script: "kr" },
  { re: /(?<![A-Za-z0-9-])background(?![A-Za-z0-9-])/giu, token: "배경", script: "kr" },
  { re: /(?<![A-Za-z0-9-])foreground(?![A-Za-z0-9-])/giu, token: "전경", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:interior|indoor)(?![A-Za-z0-9-])/giu, token: "실내", script: "kr" },
  { re: /(?<![A-Za-z0-9-])outdoor(?![A-Za-z0-9-])/giu, token: "야외", script: "kr" },
  { re: /(?<![A-Za-z0-9-])floor(?![A-Za-z0-9-])/giu, token: "바닥", script: "kr" },
  { re: /(?<![A-Za-z0-9-])table(?![A-Za-z0-9-])/giu, token: "테이블", script: "kr" },
  { re: /(?<![A-Za-z0-9-])chair(?![A-Za-z0-9-])/giu, token: "의자", script: "kr" },
  { re: /(?<![A-Za-z0-9-])stairs?(?![A-Za-z0-9-])/giu, token: "계단", script: "kr" },
  { re: /(?<![A-Za-z0-9-])sky(?![A-Za-z0-9-])/giu, token: "하늘", script: "kr" },
  { re: /(?<![A-Za-z0-9-])clouds?(?![A-Za-z0-9-])/giu, token: "구름", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:sea|ocean)(?![A-Za-z0-9-])/giu, token: "바다", script: "kr" },
  { re: /(?<![A-Za-z0-9-])trees?(?![A-Za-z0-9-])/giu, token: "나무", script: "kr" },
  { re: /(?<![A-Za-z0-9-])bob(?![A-Za-z0-9-])/giu, token: "단발", script: "kr" },
  { re: /(?<![A-Za-z0-9-])waves?(?![A-Za-z0-9-])/giu, token: "웨이브", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:bangs|fringe)(?![A-Za-z0-9-])/giu, token: "앞머리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])ponytail(?![A-Za-z0-9-])/giu, token: "포니테일", script: "kr" },
  { re: /(?<![A-Za-z0-9-])hair(?![A-Za-z0-9-])/giu, token: "헤어", script: "kr" },
  { re: /(?<![A-Za-z0-9-])shoulders?(?![A-Za-z0-9-])/giu, token: "어깨", script: "kr" },
  { re: /(?<![A-Za-z0-9-])neck(?![A-Za-z0-9-])/giu, token: "목선", script: "kr" },
  { re: /(?<![A-Za-z0-9-])expression(?![A-Za-z0-9-])/giu, token: "표정", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:iris|pupil)(?![A-Za-z0-9-])/giu, token: "눈동자", script: "kr" },
  { re: /(?<![A-Za-z0-9-])lip(?![A-Za-z0-9-])/giu, token: "립", script: "kr" },
  { re: /(?<![A-Za-z0-9-])depth\s+of\s+field(?![A-Za-z0-9-])/giu, token: "景深", script: "cn" },
  { re: /(?<![A-Za-z0-9-])half[- ]body(?![A-Za-z0-9-])/giu, token: "半身", script: "cn" },
  { re: /(?<![A-Za-z0-9-])cool(?![A-Za-z0-9-])/giu, token: "清冷", script: "cn" },
  { re: /(?<![A-Za-z0-9-])face(?![A-Za-z0-9-])/giu, token: "얼굴", script: "kr" },
  { re: /(?<![A-Za-z0-9-])eyes(?![A-Za-z0-9-])/giu, token: "눈빛", script: "kr" },
  { re: /(?<![A-Za-z0-9-])cheeks?(?![A-Za-z0-9-])/giu, token: "볼", script: "kr" },
  { re: /(?<![A-Za-z0-9-])nose(?![A-Za-z0-9-])/giu, token: "코", script: "kr" },
  { re: /(?<![A-Za-z0-9-])mouth(?![A-Za-z0-9-])/giu, token: "입", script: "kr" },
  { re: /(?<![A-Za-z0-9-])ears?(?![A-Za-z0-9-])/giu, token: "귀", script: "kr" },
  { re: /(?<![A-Za-z0-9-])chin(?![A-Za-z0-9-])/giu, token: "턱", script: "kr" },
  { re: /(?<![A-Za-z0-9-])waist(?![A-Za-z0-9-])/giu, token: "허리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])arms?(?![A-Za-z0-9-])/giu, token: "팔", script: "kr" },
  { re: /(?<![A-Za-z0-9-])legs?(?![A-Za-z0-9-])/giu, token: "다리", script: "kr" },
  { re: /(?<![A-Za-z0-9-])chest(?![A-Za-z0-9-])/giu, token: "가슴", script: "kr" },
  { re: /(?<![A-Za-z0-9-])walls?(?![A-Za-z0-9-])/giu, token: "벽", script: "kr" },
  { re: /(?<![A-Za-z0-9-])city(?![A-Za-z0-9-])/giu, token: "도시", script: "kr" },
  { re: /(?<![A-Za-z0-9-])room(?![A-Za-z0-9-])/giu, token: "실내", script: "kr" },
  { re: /(?<![A-Za-z0-9-])space(?![A-Za-z0-9-])/giu, token: "공간", script: "kr" },
  { re: /(?<![A-Za-z0-9-])saturation(?![A-Za-z0-9-])/giu, token: "채도", script: "kr" },
  { re: /(?<![A-Za-z0-9-])exposure(?![A-Za-z0-9-])/giu, token: "노출", script: "kr" },
  { re: /(?<![A-Za-z0-9-])aperture(?![A-Za-z0-9-])/giu, token: "조리개", script: "kr" },
  { re: /(?<![A-Za-z0-9-])rain(?![A-Za-z0-9-])/giu, token: "비", script: "kr" },
  { re: /(?<![A-Za-z0-9-])(?:haze|mist|fog)(?![A-Za-z0-9-])/giu, token: "안개", script: "kr" },
  { re: /(?<![A-Za-z0-9-])summer(?![A-Za-z0-9-])/giu, token: "여름", script: "kr" },
  { re: /(?<![A-Za-z0-9-])winter(?![A-Za-z0-9-])/giu, token: "겨울", script: "kr" },
  { re: /(?<![A-Za-z0-9-])spring(?![A-Za-z0-9-])/giu, token: "봄", script: "kr" },
  { re: /(?<![A-Za-z0-9-])autumn(?![A-Za-z0-9-])/giu, token: "가을", script: "kr" },
];

const ENGLISH_FRAME_COMPACT_RULES = [
  [/\bfrom a comfortable working distance,?\s*/giu, ""],
  [/\bin a natural,?\s+unforced way\b/giu, "naturally"],
  [/\bin a natural way\b/giu, "naturally"],
  [/\bwith zero visible brand logos\b/giu, "with no logos"],
  [/\bwithout crushing shadow detail\b/giu, "free of 黒つぶれ"],
  [/\bwith almost no\b/giu, "with minimal"],
  [/\band almost nothing on\b/giu, "and bare"],
  [/\bthat gently\b/giu, "gently"],
  [/\bvisible across the\b/giu, "across"],
  [/\bstraight into the lens\b/giu, "straight at lens"],
  [/\binto the lens\b/giu, "at lens"],
  [/\btoward the camera\b/giu, "toward lens"],
  [/\btoward the lens\b/giu, "toward lens"],
  [/\bin the background\b/giu, "in background"],
  [/\bat the edge of the frame\b/giu, "at frame edge"],
  [/\bof the frame\b/giu, "of frame"],
  [/\bthe whole frame reads as a real\b/giu, "Reads as a real"],
  [/\bwith a (clean|soft|subtle|faint|slight|gentle|quiet|calm|crisp|smooth|tailored|balanced|restrained|natural)\s+/giu, "with $1 "],
  [/\bkeeping a (clean|soft|subtle|quiet|calm|natural)\s+/giu, "keeping $1 "],
  [/\bwith natural-looking\s+/giu, "with natural "],
  [/\bremaining clearly resolved\b/giu, "clearly resolved"],
  [/\bremain clearly resolved\b/giu, "stay resolved"],
  [/\bso that the\b/giu, "so"],
  [/\bkeeping honest proportions with\b/giu, "keeping honest proportions,"],
  [/\bfrom ceiling to floor\b/giu, "ceiling to floor"],
  [/\bzero background clutter\b/giu, "no clutter"],
  [/\bwith zero creases\b/giu, "crease-free"],
  [/\band zero analog film grain\b/giu, "grain-free"],
  [/\bwith no visible grain\b/giu, "grain-free"],
];

function maskProtectedSpans(text) {
  const saved = [];
  const masked = text.replace(PROTECTED_MIX_SPANS_RE, (m) => {
    const idx = saved.length;
    saved.push(m);
    return `\uE000${idx}\uE001`;
  });
  return {
    masked,
    unmask: (s) => s.replace(/\uE000(\d+)\uE001/gu, (_, i) => saved[Number(i)] ?? ""),
  };
}

export function compactEnglishFrame(text, { mode = "gpt-image" } = {}) {
  const { masked, unmask } = maskProtectedSpans(text);
  let out = masked;
  for (const [re, rep] of ENGLISH_FRAME_COMPACT_RULES) {
    out = out.replace(re, rep);
  }
  // Drop redundant articles and redundant English modifiers directly before native tokens (pure Style 1 compaction)
  out = out
    .replace(/\b(?:the|a|an)\s+(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])/giu, "")
    .replace(/\b(?:smooth|clean|crisp|quiet|calm|subtle|gentle|soft|natural|open|clear|fine|tailored|balanced|editorial|restrained|honest|diffused?|understated|lived-in|tonal|tactile|optical|architectural|spatial|fabric|surface)\s+(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])/giu, "")
    .replace(/\b(?:is|are)\s+(?:gathered|styled|framed|lit|set|placed|hung|draped|kept|held|cut|worn|tucked|dropped|rendered)\b/giu, (m) =>
      m.replace(/^(?:is|are)\s+/iu, ""),
    )
    .replace(/\b(?:slightly|faintly|gently|softly|cleanly|calmly|quietly|lightly|unhurried|comfortable|individual)\s+/giu, "")
    .replace(/\b(?:a|an|the)\s+(?=(?:dark|pale|soft|crisp|clean|thin|fine|thick|tall|low|high|warm|cool|small|large|long|short|wide|narrow|smooth|deep|flat|bare|plain|open|quiet|calm|even|hard|bright|natural|neutral|vertical|horizontal|square|balanced|enclosed|commercial|minimal|directional|grazing|composed|thoughtful|unretouched|beveled|octagonal|dense)\s+)/giu, "")
    .replace(/\b(?:with|in|of|on|at|to|from)\s+(?:the|a|an)\s+/giu, (m) => `${m.split(/\s+/)[0]} `)
    .replace(/([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])\s+and\s+(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])/gu, "$1, ");
  if (mode === "seedream") {
    out = out
      .replace(/\bwhile\s+(?:the|her|his)\s+/giu, ", ")
      .replace(/\b(?:that|which)\s+(?:sits?|stays?|keeps?|holds?|gives?|catches?|lifts?|leaves?|turns?|falls?|runs?|hangs?|frames?)\b/giu, (m) =>
        m.replace(/^(?:that|which)\s+/iu, ""),
      )
      .replace(/\bwith\s+only\s+/giu, "with ")
      .replace(/\b(?:the|a|an)\s+(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])/giu, "")
      .replace(/,\s*,/gu, ",");
  }
  out = unmask(out)
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .trim();
  return out;
}

const COMPACT_CLAUSE_SPLIT_RES = [
  /;\s*[^.;!?]+(?=[.!?]?$)/u,
  /\s*,?\s*\b(?:so\s+that|so\s+(?:the|her|his|its?|both|every|each|nothing|she|he)|while\s+|where\s+|whose\s+|as\s+if\s+|as\s+(?:the|a|an|her|his|she|he)\s+|without\s+|rather\s+than|instead\s+of)\b[^.!?]+(?=[.!?]?$)/iu,
  /\s*,\s*(?:its|her|his|the|one|two|a|an|each|both|leaving|catching|keeping|holding|casting|softening|framing|resting|creating|allowing|giving|pulling|showing|turning|leading|making|adding|letting|falling|hanging|drifting|curving|passing|trailing|floating|lifting|dropping|spreading|fading|rolling|melting|blending|reaching|beaded|lit|rigged|worn|cut|tucked|dropped|parted|looking)\b[^.!?]+(?=[.!?]?$)/iu,
  /\s*,\s*and\s+[^,.;!?]+(?=[.!?]?$)/iu,
  /\s+\b(?:from\s+about|for\s+about|at\s+about|down\s+to|all\s+the\s+way|along\s+the\s+rims?|around\s+the\s+edges?|across\s+the\s+whole|into\s+a\s+dull|toward\s+the\s+edges?)\b[^.!?]+(?=[.!?]?$)/iu,
  /\s+\b(?:with|under|over|along|across|behind|around|against|through|into|onto|toward|towards|from|near|beside)\s+[a-z][^.!?]{8,}(?=[.!?]?$)/iu,
];

const EXTRA_DANGLING_RE =
  /\b(?:a|an|the|that|this|these|those|which|who|whose|and|or|but|with|to|of|in|on|at|for|from|as|so|everything|its|her|his|their|my|your|our|is|are|was|were|be|been|being|has|have|had|stays?|keeps?|holds?|turns?|falls?|runs?|looks?|reads?|shows?|gives?|leaves?|catches?|lifts?|hugs?|wraps?|frames?|sits?|stands?|rests?|hangs?|curves?|angles?|tilts?|leans?|faces?|meets?|drops?|pulls?|pushes?|sets?|takes?|makes?|into|onto|over|under|behind|beside|near|around|against|across|through|along|between|by|very|slightly|faintly|softly|gently|lightly|cleanly|calmly|quietly)$/iu;

export function trimVerboseEnglishTail(sentence, { minEnWords = 8, minKeepChars = 22, isEdit = false } = {}) {
  const { masked, unmask } = maskProtectedSpans(sentence);
  let cur = masked;
  for (let pass = 0; pass < 3; pass += 1) {
    const enWords = unmask(cur).split(/\s+/u).filter((t) => t && !NATIVE_CHAR_RE.test(t) && /[A-Za-z]/u.test(t)).length;
    if (enWords <= minEnWords) break;
    let changed = false;
    for (const re of COMPACT_CLAUSE_SPLIT_RES) {
      const m = re.exec(cur);
      if (!m) continue;
      if (NATIVE_CHAR_RE.test(m[0]) || /\uE000\d+\uE001/u.test(m[0])) continue;
      const tailUnmasked = unmask(m[0]);
      if (SECOND_SUBJECT_SEMI_RE.test(tailUnmasked)) continue;
      if (isEdit && /\bfrom\b.+\bto\b/iu.test(tailUnmasked)) continue;
      const head = cur.slice(0, m.index).trim().replace(/[,;:]+$/u, "").trim();
      if (head.length < minKeepChars) continue;
      const headUnmasked = unmask(head);
      if (EXTRA_DANGLING_RE.test(headUnmasked)) continue;
      cur = ensurePeriod(head);
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return unmask(cur);
}

function chunkWordCountMix(chunk) {
  return chunk.replace(NATIVE_SPACE_PREFIX_START_RE, "").split(/\s+/u).filter(Boolean).length;
}

function violatesLineMixConstraints(candidate, { isExprOrStyle = false, enforceLineFrame = false } = {}) {
  const chunks = candidate.match(NATIVE_CHUNK_G_RE) ?? [];
  const longPhrases = chunks.filter((c) => chunkWordCountMix(c) >= 3).length;
  if (longPhrases > (isExprOrStyle ? 1 : 0)) return true;
  if (enforceLineFrame) {
    const nat = (candidate.match(NATIVE_CHAR_G_RE) ?? []).length;
    const lat = (candidate.match(/[A-Za-z]/gu) ?? []).length;
    if (nat >= 6 && nat > lat - 2) return true;
  }
  return false;
}

export function mixInlineNativeTerms(
  text,
  {
    ctx = {},
    head = "",
    forbiddenKeys = null,
    isExprOrStyle = false,
    enforceLineFrame = false,
    maxSubstitutions = 6,
  } = {},
) {
  const { masked, unmask } = maskProtectedSpans(text);
  const headNorm = head ? mixKey(head) : "";
  let cur = masked;
  let applied = 0;

  for (const rule of INLINE_NATIVE_MIX_RULES) {
    if (applied >= maxSubstitutions) break;
    if (rule.guard === "noMatteOrMono" && ctx.isMatteOrMono) continue;
    if (rule.guard === "noHardLight" && ctx.isHardOrEvenLight) continue;
    if (rule.guard === "noDeepFocus" && ctx.isDeepFocus) continue;
    if (rule.guard === "noLowRes" && ctx.lowResCard) continue;
    if (rule.guard === "noStudio" && ctx.isStudioCard) continue;
    if (rule.guard === "noSmile" && MIX_SMILE_RE.test(text)) continue;

    const tokKey = mixKey(rule.token);
    if (forbiddenKeys && forbiddenKeys.has(tokKey)) continue;
    if (headNorm && (headNorm.includes(tokKey) || tokKey.includes(headNorm))) continue;
    if (hasSynonymInText(unmask(cur), rule.token)) continue;

    rule.re.lastIndex = 0;
    const match = rule.re.exec(cur);
    if (!match) continue;

    // Never substitute inside parentheses right next to native text (avoids mix/renamed paren gloss).
    const before = cur.slice(Math.max(0, match.index - 2), match.index);
    const after = cur.slice(match.index + match[0].length, match.index + match[0].length + 2);
    if (/\($/.test(before) || /^\)/.test(after)) continue;

    // Never create `[native] + optional space + [Hangul]` which merges into an unlisted multi-token chunk!
    const prevChar = before.trimEnd().slice(-1);
    const nextChar = after.trimStart().slice(0, 1);
    const tokenStartsHangul = /^\p{sc=Hangul}/u.test(rule.token);
    const prevIsNative = prevChar ? NATIVE_CHAR_RE.test(prevChar) : false;
    const nextIsHangul = nextChar ? /\p{sc=Hangul}/u.test(nextChar) : false;
    if ((prevIsNative && tokenStartsHangul) || nextIsHangul) continue;
    // Also prevent two non-Hangul native chunks glued without space
    if (prevIsNative && !/\s$/.test(before)) continue;
    if (nextChar && NATIVE_CHAR_RE.test(nextChar) && !/^\s/.test(after)) continue;

    const candidateMasked = `${cur.slice(0, match.index)}${rule.token}${cur.slice(match.index + match[0].length)}`;
    const candidateFull = unmask(candidateMasked);
    if (violatesLineMixConstraints(candidateFull, { isExprOrStyle, enforceLineFrame })) continue;

    cur = candidateMasked;
    applied += 1;
  }

  return unmask(cur)
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .trim();
}

function inferSeedreamMixContext(parsed) {
  const finSec = parsed.sectionMap.get("finish");
  const allText = `${parsed.mediumSentence}\n${parsed.sections.flatMap((s) => s.rawLines).join("\n")}`;
  const isHardOrEvenLight = /직격\s*플래시|직광\s*플래시|direct\s+flash|on-camera\s+flash|hard\s+(?:clear\s+)?shadows?|네거티브\s*필|negative\s+fill|bare\s+bulb|harsh|무영|shadowless/iu.test(allText);
  const explicitShallow = /\b(?:shallow\s+depth|wide[- ]open|razor-thin\s+focal|soft\s+discs|creamy\s+falloff)\b|아웃포커싱|浅景深/iu.test(allText);
  const isDeepFocus = /パンフォーカス|deep\s+focus|no\s+background\s+blur|focus-free|fixed-focus|single-use|disposable/iu.test(allText) && !explicitShallow;
  const isMatteOrMono = /哑光|\bmatte\b|무광|흑백|\bmonochrome\b|black-and-white|black\s+and\s+white|\btri-x\b|\bhp5\b|아크로스|\bacros\b/iu.test(allText);
  const isStudioCard = /\bstudio\b|\bbackdrop\b|\bseamless\b|스튜디오|배경지|无缝背景纸/iu.test(allText);
  const isWideOrSelfie = /\b(?:wide[- ]angle|ultra[- ]wide|fisheye|selfie|front[- ]camera|24mm|28mm|32mm)\b|广角|広角|超广角|초광각|어안|셀카/iu.test(allText);
  const lowResCard = isLowResMedium(parsed.mediumSentence, finSec);
  return { isHardOrEvenLight, isDeepFocus, isMatteOrMono, isStudioCard, isWideOrSelfie, lowResCard };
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

function extractRatioSentence(identityText, gender, bodySpec = null) {
  if (bodySpec?.seedreamBodyClause) {
    return ensurePeriod(bodySpec.seedreamBodyClause);
  }
  const normalized = identityText.replace(/\s+/gu, " ").trim();
  const ratioMatch = /\bIn either case\b[\s,]*(.+)$/iu.exec(normalized);
  if (!ratioMatch) return "";
  let ratioBody = ratioMatch[1].trim();
  if (!ratioBody) return "";
  if (!/^(?:she|he|they|her|his|their|the|natural)\b/iu.test(ratioBody)) {
    ratioBody = `${gender === "male" ? "He has" : gender === "couple" ? "They have" : "She has"} ${ratioBody}`;
  } else {
    ratioBody = capitalizeFirst(ratioBody);
  }
  return ensurePeriod(ratioBody);
}

function appendBodyPhraseToIdentity(conciseId, bodyPhrase) {
  if (!conciseId) return "";
  if (!bodyPhrase) return conciseId;
  const trimmed = conciseId.replace(/[.?!。]+$/u, "").trim();
  if (trimmed.toLowerCase().includes(bodyPhrase.toLowerCase())) return ensurePeriod(trimmed);
  return `${trimmed}, ${bodyPhrase}.`;
}

function lowerToSeedream(parsed, rawText, ref, bodySpec = null) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const isEdit = isEditPrompt(parsed);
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

  const mixCtx = inferSeedreamMixContext(parsed);
  const entries = [];
  if (parsed.mediumSentence) {
    let med = parsed.mediumSentence;
    if (!isEdit) {
      med = mixInlineNativeTerms(med, {
        ctx: mixCtx,
        isExprOrStyle: false,
        enforceLineFrame: false,
        maxSubstitutions: 6,
      });
      med = compactEnglishFrame(med, { mode: "seedream" });
    }
    entries.push({ text: ensurePeriod(med), priority: 0, layer: "medium" });
  }

  if (idSec) {
    if (ref === "keep") {
      const keepText = gender === "couple" ? extractCoupleRefKeep(identityText) : SEEDREAM_REF_KEEP;
      entries.push({ text: keepText, priority: 0, layer: "identity reference" });
    } else if (ref === "face-only") {
      const faceText = gender === "couple" ? extractCoupleRefKeep(identityText) : SEEDREAM_REF_FACE_ONLY;
      entries.push({ text: faceText, priority: 0, layer: "identity reference" });
      const bodyLine = extractRatioSentence(identityText, gender, bodySpec);
      if (bodyLine) {
        entries.push({ text: bodyLine, priority: 0, layer: "identity reference" });
      }
    } else {
      const noRefLines = extractNoRefIdentity(identityText, gender, { concise: false });
      if (bodySpec && !bodySpec.isDefault && bodySpec.seedreamBodyClause && noRefLines.length >= 1) {
        entries.push({ text: noRefLines[0], priority: 0, layer: "identity reference" });
        entries.push({ text: ensurePeriod(bodySpec.seedreamBodyClause), priority: 0, layer: "identity reference" });
      } else {
        for (const s of noRefLines) {
          entries.push({ text: s, priority: 0, layer: "identity reference" });
        }
      }
    }
  }

  const protectedSections = new Set(["optics", "light", "camera", "props and nails", "props", "nails", "keep"]);
  const bodySections = orderedBodySections(parsed.sections, SEEDREAM_SECTION_ORDER, { includeKeep: isEdit });
  for (const sec of bodySections) {
    const prio = sec.norm === "keep" ? 0 : protectedSections.has(sec.norm) ? 1 : 2;
    const isExprOrStyle = sec.norm === "expression" || sec.norm === "style";
    for (const item of sec.items) {
      let desc = item.desc;
      if (sec.norm === "camera") {
        desc = cleanCameraRatio(desc);
      }
      if (!desc) continue;
      if (sec.norm !== "keep") {
        desc = trimVerboseEnglishTail(desc, { minEnWords: 5, minKeepChars: 18, isEdit });
      }
      let woven = weaveHeadIntoDesc(item.head, desc, sec.norm, { gender });
      if (!isEdit) {
        woven = mixInlineNativeTerms(woven, {
          ctx: mixCtx,
          isExprOrStyle,
          enforceLineFrame: false,
          maxSubstitutions: 16,
        });
        woven = compactEnglishFrame(woven, { mode: "seedream" });
      }
      entries.push({ text: ensurePeriod(woven), priority: prio, layer: sec.norm });
    }
  }

  if (!isEdit) {
    const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
    const hasQuotedCopy = QUOTED_COPY_RE.test(rawText);
    for (const s of buildSeedreamFinish({ hasPerson, lowRes, hasQuotedCopy, finishSection: finSec })) {
      entries.push({ text: s, priority: 0, layer: "finish" });
    }
  }

  const budgetedEntries = trimSeedreamToWordBudget(entries, 599, 4500);
  if (isEdit) return buildSpansFromEntries(budgetedEntries);
  return ensureSeedreamMinMixEntries(budgetedEntries, hasPerson);
}

function lowerToSoul(parsed, ref, bodySpec = null) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const isEdit = isEditPrompt(parsed);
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

  if (idSec) {
    const { soulPhrase } = extractBodyPhrasesFromIdentity(identityText, gender, bodySpec);
    if (ref === "none") {
      const conciseId = extractNoRefIdentity(identityText, gender, { concise: true });
      const mergedId = appendBodyPhraseToIdentity(conciseId, soulPhrase);
      if (mergedId) entries.push({ text: mergedId, priority: 0, layer: "identity" });
    } else if (ref === "face-only" && soulPhrase) {
      entries.push({
        text: ensurePeriod(`${gender === "male" ? "He has" : gender === "couple" ? "They have" : "She has"} ${soulPhrase}`),
        priority: 0,
        layer: "identity",
      });
    }
  }

  const highPrio = new Set(["light", "optics", "camera", "pose", "outfit", "outerwear", "inner layers", "keep"]);
  const bodySections = orderedBodySections(parsed.sections, SOUL_SECTION_ORDER, { includeKeep: isEdit });
  const claimedHeadKeys = new Set();
  for (const sec of bodySections) {
    let anchorIdx = sec.items.findIndex(
      (it) => it.head && NATIVE_CHAR_RE.test(it.head) && !claimedHeadKeys.has(mixKey(it.head)),
    );
    if (anchorIdx < 0) {
      anchorIdx = sec.items.findIndex((it) => it.head && NATIVE_CHAR_RE.test(it.head));
    }
    if (anchorIdx < 0) anchorIdx = 0;

    const nonAnchorPrio = sec.norm === "keep" ? 0 : highPrio.has(sec.norm) ? 1 : 2;
    for (let idx = 0; idx < sec.items.length; idx += 1) {
      const item = sec.items[idx];
      let desc = item.desc;
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = desc.replace(ANTI_CG_PHRASE_RE, "");
      desc = stripFilmBrandsForSoul(desc);
      if (!desc) continue;
      const rawHead =
        item.head && (NATIVE_CHAR_RE.test(item.head) || isSpecificNonCjkHead(item.head))
          ? stripFilmBrandsForSoul(item.head)
          : null;
      const head = rawHead && !/^(?:Analog film|Analog film look)$/iu.test(rawHead) ? rawHead : null;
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

  if (!isEdit) {
    const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
    const tail = hasPerson && !lowRes
      ? "Natural skin texture, visible pores, a real photograph."
      : "A real photograph.";
    entries.push({ text: tail, priority: 0, layer: "finish" });
  }

  const fullText = entries.map((e) => e.text).join(" ");
  const cov = scriptCoverage(fullText);
  const preserveThreeScripts = !isEdit && hasPerson && cov.hangul && cov.han && cov.kana;
  return trimSoulSentencesToCap(entries, 2000, preserveThreeScripts);
}

const NANO_IDENTITY_GLOSS_MAP = [
  [/슬림\s*글래머/gu, "slender hourglass build"],
  [/볼륨\s*체형/gu, "curvy figure"],
  [/탄탄\s*애슬레틱/gu, "toned athletic build"],
  [/쁘띠\s*균형\s*체형/gu, "petite balanced frame"],
  [/역삼각\s*상체/gu, "athletic V-taper torso"],
  [/건장한\s*체격/gu, "broad muscular build"],
  [/슬림\s*모델\s*체격/gu, "lean editorial frame"],
  [/풍만한\s*곡선\s*체형/gu, "full-figured silhouette"],
  [/微胖丰腴/gu, "full-figured curvy build"],
  [/沙漏身材/gu, "hourglass figure"],
  [/倒三角身材/gu, "V-taper build"],
  [/精瘦身材/gu, "lean slender build"],
  [/娇小匀称/gu, "petite balanced build"],
  [/健美线条/gu, "toned athletic lines"],
  [/宽肩厚背/gu, "broad shoulders and strong back"],
  [/グラマー体型/gu, "curvy figure"],
  [/スレンダー骨格/gu, "slender frame"],
  [/小柄バランス/gu, "petite balanced proportions"],
  [/引き締まった体格/gu, "toned solid build"],
  [/逆三角形体格/gu, "V-taper build"],
  [/어깨선\s*자연\s*낙차/gu, "clean shoulder drop"],
  [/허리\s*다트\s*밀착/gu, "nipped waist tailoring"],
  [/골반\s*라인\s*드레이프/gu, "natural hip drape"],
  [/가슴선\s*자연\s*텐션/gu, "structured chest drape"],
  [/收腰剪裁/gu, "nipped waist tailoring"],
  [/垂坠贴合/gu, "fluid fitted drape"],
  [/肩线落肩/gu, "relaxed shoulder drop"],
  [/腰臀贴合/gu, "contoured waist-and-hip fit"],
  [/落ち感フィット/gu, "fluid natural drape"],
  [/ウエスト絞り/gu, "tapered waist shaping"],
  [/肩なじみ/gu, "natural shoulder fit"],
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
  [/長い影/gu, "long shadows"],
  [/落ち影/gu, "cast shadows"],
  [/木漏れ日/gu, "dappled sunlight"],
  [/朝の光/gu, "morning light"],
  [/窓明かり/gu, "window light"],
  [/街灯の光/gu, "streetlight"],
  [/ネオンサイン/gu, "neon sign"],
  [/ネオン反射/gu, "neon reflection"],
  [/濡れた路面/gu, "wet pavement"],
  [/ブルーアワー/gu, "blue hour"],
  [/マジックアワー/gu, "magic hour"],
  [/골든아워/gu, "golden hour"],
  [/직사광/gu, "direct sunlight"],
  [/측면광/gu, "side light"],
  [/순광/gu, "front light"],
  [/보조광/gu, "fill light"],
  [/간접광/gu, "bounce light"],
  [/环境光/gu, "ambient light"],
  [/リムライト/gu, "rim light"],
  [/硬光/gu, "hard light"],
  [/高光滚落/gu, "highlight rolloff"],
  [/色温/gu, "color temperature"],
  [/低对比度/gu, "low contrast"],
  [/低饱和/gu, "low saturation"],
  [/冷调/gu, "cool-toned"],
  [/浅景深/gu, "shallow depth of field"],
  [/柔焦/gu, "soft focus"],
  [/胶片颗粒/gu, "film grain"],
  [/レンズフレア/gu, "lens flare"],
  [/漏光/gu, "light leak"],
  [/手ブレ/gu, "motion blur"],
  [/눈높이/gu, "eye-level"],
  [/하이앵글/gu, "high-angle"],
  [/로우앵글/gu, "low-angle"],
  [/전신\s*샷/gu, "full-body"],
  [/特写/gu, "close-up"],
  [/반측면/gu, "three-quarter"],
  [/留白/gu, "open space"],
  [/风衣/gu, "trench coat"],
  [/雨夜/gu, "rainy night"],
  [/야경/gu, "night scene"],
  [/コンデジ/gu, "compact camera"],
  [/フィルムカメラ/gu, "film camera"],
  [/배경지/gu, "backdrop"],
  [/잔머리/gu, "flyaways"],
  [/그늘/gu, "shade"],
  [/薄曇り/gu, "overcast"],
  [/夕焼け/gu, "sunset"],
  [/夕暮れ/gu, "dusk"],
  [/黄昏/gu, "dusk"],
  [/キャッチライト/gu, "catchlight"],
  [/瞳の光/gu, "catchlight"],
  [/ソフトボックス/gu, "softbox"],
  [/ストロボ/gu, "strobe"],
  [/플래시/gu, "flash"],
  [/ハイキー/gu, "high-key"],
  [/ローキー/gu, "low-key"],
  [/シルエット/gu, "silhouette"],
  [/霓虹/gu, "neon"],
  [/ハレーション/gu, "halation"],
  [/ブルーム/gu, "bloom"],
  [/暗角/gu, "vignette"],
  [/ノイズ/gu, "noise"],
  [/望遠/gu, "telephoto"],
  [/ツヤ/gu, "sheen"],
  [/미니멀/gu, "minimal"],
  [/复古/gu, "vintage"],
  [/레트로/gu, "retro"],
  [/시네마틱/gu, "cinematic"],
  [/광대/gu, "cheekbones"],
  [/이마/gu, "forehead"],
  [/입술/gu, "lips"],
  [/눈썹/gu, "brows"],
  [/속눈썹/gu, "lashes"],
  [/真丝/gu, "silk"],
  [/亚麻/gu, "linen"],
  [/丝绒/gu, "velvet"],
  [/캐시미어/gu, "cashmere"],
  [/니트/gu, "knit"],
  [/울/gu, "wool"],
  [/데님/gu, "denim"],
  [/가죽/gu, "leather"],
  [/레이스/gu, "lace"],
  [/트위드/gu, "tweed"],
  [/새틴/gu, "satin"],
  [/셔츠/gu, "shirt"],
  [/재킷/gu, "jacket"],
  [/코트/gu, "coat"],
  [/카디건/gu, "cardigan"],
  [/슬랙스/gu, "trousers"],
  [/스커트/gu, "skirt"],
  [/원피스/gu, "dress"],
  [/안경/gu, "glasses"],
  [/선글라스/gu, "sunglasses"],
  [/스튜디오/gu, "studio"],
  [/카페/gu, "cafe"],
  [/거리/gu, "street"],
  [/골목/gu, "alley"],
  [/창문/gu, "window"],
  [/콘크리트/gu, "concrete"],
  [/유리/gu, "glass"],
  [/아침/gu, "morning"],
  [/오후/gu, "afternoon"],
  [/밤/gu, "night"],
  [/극사실/gu, "ultra-realistic"],
  [/실사/gu, "photorealistic"],
  [/実写/gu, "real-photo"],
  [/真人实拍/gu, "real-photo"],
  [/奶油白/gu, "creamy white"],
  [/墨绿/gu, "dark green"],
  [/セピア/gu, "sepia"],
  [/웜톤/gu, "warm-toned"],
  [/쿨톤/gu, "cool-toned"],
  [/화이트/gu, "white"],
  [/블랙/gu, "black"],
  [/그레이/gu, "gray"],
  [/차콜/gu, "charcoal"],
  [/베이지/gu, "beige"],
  [/아이보리/gu, "ivory"],
  [/네이비/gu, "navy"],
  [/브라운/gu, "brown"],
  [/카멜/gu, "camel"],
  [/버건디/gu, "burgundy"],
  [/올리브/gu, "olive"],
  [/파스텔/gu, "pastel"],
  [/크림/gu, "cream"],
  [/실버/gu, "silver"],
  [/레드/gu, "red"],
  [/블루/gu, "blue"],
  [/그린/gu, "green"],
  [/핑크/gu, "pink"],
  [/锐度/gu, "sharp"],
  [/胶片感/gu, "film look"],
  [/松弛感/gu, "relaxed"],
  [/极简/gu, "minimalist"],
  [/정적/gu, "stillness"],
  [/대비/gu, "contrast"],
  [/색감/gu, "tones"],
  [/반사광/gu, "reflection"],
  [/햇빛/gu, "sunlight"],
  [/조명/gu, "lighting"],
  [/빛/gu, "light"],
  [/초점/gu, "focus"],
  [/렌즈/gu, "lens"],
  [/카메라/gu, "camera"],
  [/인물/gu, "portrait"],
  [/스냅사진/gu, "snapshot"],
  [/배경/gu, "background"],
  [/전경/gu, "foreground"],
  [/실내/gu, "interior"],
  [/야외/gu, "outdoor"],
  [/바닥/gu, "floor"],
  [/테이블/gu, "table"],
  [/의자/gu, "chair"],
  [/계단/gu, "stairs"],
  [/하늘/gu, "sky"],
  [/구름/gu, "clouds"],
  [/바다/gu, "sea"],
  [/나무/gu, "trees"],
  [/단발/gu, "bob"],
  [/웨이브/gu, "waves"],
  [/앞머리/gu, "bangs"],
  [/포니테일/gu, "ponytail"],
  [/헤어/gu, "hair"],
  [/어깨/gu, "shoulders"],
  [/목선/gu, "neck"],
  [/손/gu, "hand"],
  [/표정/gu, "expression"],
  [/눈동자/gu, "iris"],
  [/립/gu, "lip"],
  [/前ボケ/gu, "foreground blur"],
  [/光漏れ/gu, "light leak"],
  [/標準レンズ/gu, "standard lens"],
  [/ハイアングル/gu, "high-angle"],
  [/ローアングル/gu, "low-angle"],
  [/全身ショット/gu, "full-body"],
  [/おくれ毛/gu, "loose strands"],
  [/澄んだ瞳/gu, "clear eyes"],
  [/伏し目/gu, "downcast eyes"],
  [/手持ち/gu, "handheld"],
  [/电影感/gu, "cinematic"],
  [/ジーンズ/gu, "jeans"],
  [/スラックス/gu, "trousers"],
  [/景深/gu, "depth of field"],
  [/半身/gu, "half-body"],
  [/清冷/gu, "cool"],
  [/얼굴/gu, "face"],
  [/볼/gu, "cheeks"],
  [/코/gu, "nose"],
  [/입/gu, "mouth"],
  [/귀/gu, "ears"],
  [/턱/gu, "chin"],
  [/허리/gu, "waist"],
  [/팔/gu, "arms"],
  [/다리/gu, "legs"],
  [/가슴/gu, "chest"],
  [/벽/gu, "wall"],
  [/도시/gu, "city"],
  [/공간/gu, "space"],
  [/채도/gu, "saturation"],
  [/노출/gu, "exposure"],
  [/조리개/gu, "aperture"],
  [/안개/gu, "haze"],
  [/여름/gu, "summer"],
  [/겨울/gu, "winter"],
  [/봄/gu, "spring"],
  [/가을/gu, "autumn"],
  [/비/gu, "rain"],
  [/ベルベット/gu, "velvet"],
  [/リネン/gu, "linen"],
  [/墨镜/gu, "sunglasses"],
  [/丝袜/gu, "stockings"],
  [/大衣/gu, "overcoat"],
  [/胶片/gu, "film"],
  [/타이즈/gu, "tights"],
  [/터틀넥/gu, "turtleneck"],
  [/후디/gu, "hoodie"],
  [/블레이저/gu, "blazer"],
  [/부츠/gu, "boots"],
  [/스니커즈/gu, "sneakers"],
  [/스웨이드/gu, "suede"],
  [/플리스/gu, "fleece"],
  [/골지/gu, "ribbed"],
  [/오버사이즈/gu, "oversized"],
  [/크롭/gu, "cropped"],
  [/우산/gu, "umbrella"],
  [/커피/gu, "coffee"],
  [/컵/gu, "cup"],
  [/거울/gu, "mirror"],
  [/커튼/gu, "curtain"],
  [/벤치/gu, "bench"],
  [/벽돌/gu, "brick"],
  [/금속/gu, "metal"],
  [/강/gu, "river"],
  [/해변/gu, "beach"],
  [/지하철/gu, "subway"],
  [/택시/gu, "taxi"],
  [/램프/gu, "lamp"],
  [/단추/gu, "buttons"],
  [/주머니/gu, "pockets"],
  [/스카프/gu, "scarf"],
  [/목걸이/gu, "necklace"],
  [/귀걸이/gu, "earrings"],
  [/네일/gu, "nails"],
  [/디지털/gu, "digital"],
  [/프레임/gu, "frame"],
  [/생머리/gu, "straight hair"],
  [/중형/gu, "medium-format"],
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
  if (/^(?:create|make|generate|shoot|photograph|edit|replace|change|remove|add|swap|recolor)\b/iu.test(s)) {
    return ensurePeriod(capitalizeFirst(s));
  }
  const replaced = s.replace(/^(?:this\s+is\s+)?(an?|the)\s+/iu, (_, art) => `Create ${art.toLowerCase()} `);
  if (replaced !== s) return ensurePeriod(replaced);
  return ensurePeriod(`Create ${lowercaseStarter(s)}`);
}

const NANO_FG_KNOWN_ORDER = [
  "pose",
  "props and nails",
  "props",
  "nails",
  "expression",
  "hair and makeup",
  "hair",
  "makeup",
  "outfit",
  "outerwear",
  "inner layers",
  "legwear",
  "product",
];
const NANO_FG_TAIL_ORDER = ["label", "text", "layout", "style"];
const NANO_EXCLUDED_FG = new Set(["identity reference", "finish", "keep", "scene", "light", "camera", "optics"]);

function lowerToNanoBanana(parsed, ref, bodySpec = null) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const isEdit = isEditPrompt(parsed);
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
  if (idSec && (ref === "keep" || ref === "face-only")) {
    if (gender === "couple") {
      openerParts.push(
        /\bImage\s*1\b/iu.test(identityText)
          ? extractCoupleRefKeep(identityText)
          : "Use the attached photos for their faces; everything else comes from this description.",
      );
    } else {
      const possessive = gender === "male" ? "his" : "her";
      openerParts.push(`Use the attached photo for ${possessive} face; everything else comes from this description.`);
    }
  }
  const para1 = openerParts.join(" ").trim();

  const formatNanoSectionItems = (sec, cleanRatio = false) => {
    const out = [];
    for (const item of sec.items) {
      let desc = item.desc.replace(/\s+—\s+/gu, ", ").replace(ANTI_CG_PHRASE_RE, "").trim();
      if (cleanRatio) desc = cleanCameraRatio(desc);
      if (!desc) continue;
      if (item.head && isSpecificNonCjkHead(item.head)) {
        desc = weaveHeadIntoDesc(item.head, desc, sec.norm, { gender });
      } else {
        desc = restoreEnglishClauseSubject(desc, sec.norm);
      }
      out.push(ensurePeriod(capitalizeFirst(desc)));
    }
    return out;
  };

  const collectSection = (norms, cleanRatio = false) => {
    const out = [];
    for (const norm of norms) {
      for (const sec of parsed.sections) {
        if (sec.norm !== norm) continue;
        out.push(...formatNanoSectionItems(sec, cleanRatio));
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
  } else if (idSec && ref === "face-only") {
    const bodyLine = extractRatioSentence(identityText, gender, bodySpec);
    if (bodyLine) fgSentences.push(ensurePeriod(glossNanoIdentity(bodyLine)));
  }

  fgSentences.push(...collectSection(NANO_FG_KNOWN_ORDER));
  const knownFgSet = new Set([...NANO_FG_KNOWN_ORDER, ...NANO_FG_TAIL_ORDER]);
  for (const sec of parsed.sections) {
    if (NANO_EXCLUDED_FG.has(sec.norm) || knownFgSet.has(sec.norm)) continue;
    fgSentences.push(...formatNanoSectionItems(sec, false));
  }
  fgSentences.push(...collectSection(NANO_FG_TAIL_ORDER));

  const stageBlocks = [];
  if (bgSentences.length) stageBlocks.push(`Background: ${bgSentences.join(" ")}`);
  if (midSentences.length) stageBlocks.push(`Midground: ${midSentences.join(" ")}`);
  if (fgSentences.length) stageBlocks.push(`Foreground: ${fgSentences.join(" ")}`);
  const para2 = stageBlocks.join(" ").trim();

  const captureParts = [...collectSection(["camera"], true), ...collectSection(["optics"])];
  if (isEdit) {
    captureParts.push(...collectSection(["keep"]));
  } else {
    const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
    const closer = lowRes
      ? hasPerson
        ? "Soft edges and authentic low-resolution texture: a real photograph of a real person."
        : "Soft edges and authentic low-resolution texture: a real photograph."
      : hasPerson
        ? "Photorealistic, with natural skin texture and visible pores: a real photograph of a real person."
        : "Photorealistic, with natural surface texture and material detail: a real photograph.";
    captureParts.push(closer);
  }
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

function lowerToMidjourney(parsed, rawText, ref, bodySpec = null) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const isEdit = isEditPrompt(parsed);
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
  if (idSec) {
    const { midjourneyPhrase } = extractBodyPhrasesFromIdentity(identityText, gender, bodySpec);
    if (ref === "none") {
      const conciseId = extractNoRefIdentity(identityText, gender, { concise: true });
      const mergedId = appendBodyPhraseToIdentity(conciseId, midjourneyPhrase);
      if (mergedId) entries.push({ text: mergedId, priority: 0, anchorHead: null, layer: "identity" });
    } else if (ref === "face-only" && midjourneyPhrase) {
      entries.push({
        text: ensurePeriod(capitalizeFirst(midjourneyPhrase)),
        priority: 0,
        anchorHead: null,
        layer: "identity",
      });
    }
  }

  const bodySections = orderedBodySections(parsed.sections, SOUL_SECTION_ORDER, { includeKeep: isEdit });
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
      if (sec.norm === "keep" || idx === anchorIdx) {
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

  if (!isEdit) {
    const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
    entries.push({
      text: hasPerson && !lowRes ? "Real photograph, natural skin texture." : "Real photograph.",
      priority: 0,
      anchorHead: null,
      layer: "finish",
    });
  }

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
  active = compressEntriesProgressively(active, maxBodyBytes, satisfiesMix, { skipLayers: new Set(["identity", "finish"]) });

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

  // Final compact lead-in, trailing native extra trim, and closer trim if still over 1,500B.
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
    let trimmedExtra = true;
    while (trimmedExtra && Buffer.byteLength(joinActive(active), "utf8") > maxBodyBytes) {
      trimmedExtra = false;
      for (let i = active.length - 1; i >= 0; i -= 1) {
        if (Buffer.byteLength(joinActive(active), "utf8") <= maxBodyBytes) break;
        if (active[i].layer === "medium" || active[i].layer === "identity" || active[i].layer === "finish") continue;
        const next = active[i].text.replace(/,\s*[^,.;!?]{1,24}[.!?。]$/u, ".");
        if (next !== active[i].text && tryUpdateAt(i, next)) {
          trimmedExtra = true;
        }
      }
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
  [/슬림\s*글래머/gu, "slender hourglass build"],
  [/볼륨\s*체형/gu, "curvy figure"],
  [/탄탄\s*애슬레틱/gu, "toned athletic build"],
  [/쁘띠\s*균형\s*체형/gu, "petite balanced frame"],
  [/역삼각\s*상체/gu, "athletic V-taper torso"],
  [/건장한\s*체격/gu, "broad muscular build"],
  [/슬림\s*모델\s*체격/gu, "lean editorial frame"],
  [/풍만한\s*곡선\s*체형/gu, "full-figured silhouette"],
  [/微胖丰腴/gu, "full-figured curvy build"],
  [/沙漏身材/gu, "hourglass figure"],
  [/倒三角身材/gu, "V-taper build"],
  [/精瘦身材/gu, "lean slender build"],
  [/娇小匀称/gu, "petite balanced build"],
  [/健美线条/gu, "toned athletic lines"],
  [/宽肩厚背/gu, "broad shoulders and strong back"],
  [/グラマー体型/gu, "curvy figure"],
  [/スレンダー骨格/gu, "slender frame"],
  [/小柄バランス/gu, "petite balanced proportions"],
  [/引き締まった体格/gu, "toned solid build"],
  [/逆三角形体格/gu, "V-taper build"],
  [/어깨선\s*자연\s*낙차/gu, "clean shoulder drop"],
  [/허리\s*다트\s*밀착/gu, "nipped waist tailoring"],
  [/골반\s*라인\s*드레이프/gu, "natural hip drape"],
  [/가슴선\s*자연\s*텐션/gu, "structured chest drape"],
  [/收腰剪裁/gu, "nipped waist tailoring"],
  [/垂坠贴合/gu, "fluid fitted drape"],
  [/肩线落肩/gu, "relaxed shoulder drop"],
  [/腰臀贴合/gu, "contoured waist-and-hip fit"],
  [/落ち感フィット/gu, "fluid natural drape"],
  [/ウエスト絞り/gu, "tapered waist shaping"],
  [/肩なじみ/gu, "natural shoulder fit"],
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
  [/長い影/gu, "long shadows"],
  [/落ち影/gu, "cast shadows"],
  [/木漏れ日/gu, "dappled sunlight"],
  [/朝の光/gu, "morning light"],
  [/窓明かり/gu, "window light"],
  [/街灯の光/gu, "streetlight"],
  [/ネオンサイン/gu, "neon sign"],
  [/ネオン反射/gu, "neon reflection"],
  [/濡れた路面/gu, "wet pavement"],
  [/ブルーアワー/gu, "blue hour"],
  [/マジックアワー/gu, "magic hour"],
  [/골든아워/gu, "golden hour"],
  [/직사광/gu, "direct sunlight"],
  [/측면광/gu, "side light"],
  [/순광/gu, "front light"],
  [/보조광/gu, "fill light"],
  [/간접광/gu, "bounce light"],
  [/环境光/gu, "ambient light"],
  [/リムライト/gu, "rim light"],
  [/硬光/gu, "hard light"],
  [/高光滚落/gu, "highlight rolloff"],
  [/色温/gu, "color temperature"],
  [/低对比度/gu, "low contrast"],
  [/低饱和/gu, "low saturation"],
  [/冷调/gu, "cool-toned"],
  [/浅景深/gu, "shallow depth of field"],
  [/柔焦/gu, "soft focus"],
  [/胶片颗粒/gu, "film grain"],
  [/レンズフレア/gu, "lens flare"],
  [/漏光/gu, "light leak"],
  [/手ブレ/gu, "motion blur"],
  [/눈높이/gu, "eye-level"],
  [/하이앵글/gu, "high-angle"],
  [/로우앵글/gu, "low-angle"],
  [/전신\s*샷/gu, "full-body"],
  [/特写/gu, "close-up"],
  [/반측면/gu, "three-quarter"],
  [/留白/gu, "open space"],
  [/风衣/gu, "trench coat"],
  [/雨夜/gu, "rainy night"],
  [/야경/gu, "night scene"],
  [/コンデジ/gu, "compact camera"],
  [/フィルムカメラ/gu, "film camera"],
  [/배경지/gu, "backdrop"],
  [/잔머리/gu, "flyaways"],
  [/그늘/gu, "shade"],
  [/薄曇り/gu, "overcast"],
  [/夕焼け/gu, "sunset"],
  [/夕暮れ/gu, "dusk"],
  [/黄昏/gu, "dusk"],
  [/キャッチライト/gu, "catchlight"],
  [/瞳の光/gu, "catchlight"],
  [/ソフトボックス/gu, "softbox"],
  [/ストロボ/gu, "strobe"],
  [/플래시/gu, "flash"],
  [/ハイキー/gu, "high-key"],
  [/ローキー/gu, "low-key"],
  [/シルエット/gu, "silhouette"],
  [/霓虹/gu, "neon"],
  [/ハレーション/gu, "halation"],
  [/ブルーム/gu, "bloom"],
  [/暗角/gu, "vignette"],
  [/ノイズ/gu, "noise"],
  [/望遠/gu, "telephoto"],
  [/ツヤ/gu, "sheen"],
  [/미니멀/gu, "minimal"],
  [/复古/gu, "vintage"],
  [/레트로/gu, "retro"],
  [/시네마틱/gu, "cinematic"],
  [/광대/gu, "cheekbones"],
  [/이마/gu, "forehead"],
  [/입술/gu, "lips"],
  [/눈썹/gu, "brows"],
  [/속눈썹/gu, "lashes"],
  [/真丝/gu, "silk"],
  [/亚麻/gu, "linen"],
  [/丝绒/gu, "velvet"],
  [/캐시미어/gu, "cashmere"],
  [/니트/gu, "knit"],
  [/울/gu, "wool"],
  [/데님/gu, "denim"],
  [/가죽/gu, "leather"],
  [/레이스/gu, "lace"],
  [/트위드/gu, "tweed"],
  [/새틴/gu, "satin"],
  [/셔츠/gu, "shirt"],
  [/재킷/gu, "jacket"],
  [/코트/gu, "coat"],
  [/카디건/gu, "cardigan"],
  [/슬랙스/gu, "trousers"],
  [/스커트/gu, "skirt"],
  [/원피스/gu, "dress"],
  [/안경/gu, "glasses"],
  [/선글라스/gu, "sunglasses"],
  [/스튜디오/gu, "studio"],
  [/카페/gu, "cafe"],
  [/거리/gu, "street"],
  [/골목/gu, "alley"],
  [/창문/gu, "window"],
  [/콘크리트/gu, "concrete"],
  [/유리/gu, "glass"],
  [/아침/gu, "morning"],
  [/오후/gu, "afternoon"],
  [/밤/gu, "night"],
  [/극사실/gu, "ultra-realistic"],
  [/실사/gu, "photorealistic"],
  [/実写/gu, "real-photo"],
  [/真人实拍/gu, "real-photo"],
  [/奶油白/gu, "creamy white"],
  [/墨绿/gu, "dark green"],
  [/セピア/gu, "sepia"],
  [/웜톤/gu, "warm-toned"],
  [/쿨톤/gu, "cool-toned"],
  [/화이트/gu, "white"],
  [/블랙/gu, "black"],
  [/그레이/gu, "gray"],
  [/차콜/gu, "charcoal"],
  [/베이지/gu, "beige"],
  [/아이보리/gu, "ivory"],
  [/네이비/gu, "navy"],
  [/브라운/gu, "brown"],
  [/카멜/gu, "camel"],
  [/버건디/gu, "burgundy"],
  [/올리브/gu, "olive"],
  [/파스텔/gu, "pastel"],
  [/크림/gu, "cream"],
  [/실버/gu, "silver"],
  [/레드/gu, "red"],
  [/블루/gu, "blue"],
  [/그린/gu, "green"],
  [/핑크/gu, "pink"],
  [/锐度/gu, "sharp"],
  [/胶片感/gu, "film look"],
  [/松弛感/gu, "relaxed"],
  [/极简/gu, "minimalist"],
  [/정적/gu, "stillness"],
  [/대비/gu, "contrast"],
  [/색감/gu, "tones"],
  [/반사광/gu, "reflection"],
  [/햇빛/gu, "sunlight"],
  [/조명/gu, "lighting"],
  [/빛/gu, "light"],
  [/초점/gu, "focus"],
  [/렌즈/gu, "lens"],
  [/카메라/gu, "camera"],
  [/인물/gu, "portrait"],
  [/스냅사진/gu, "snapshot"],
  [/배경/gu, "background"],
  [/전경/gu, "foreground"],
  [/실내/gu, "interior"],
  [/야외/gu, "outdoor"],
  [/바닥/gu, "floor"],
  [/테이블/gu, "table"],
  [/의자/gu, "chair"],
  [/계단/gu, "stairs"],
  [/하늘/gu, "sky"],
  [/구름/gu, "clouds"],
  [/바다/gu, "sea"],
  [/나무/gu, "trees"],
  [/단발/gu, "bob"],
  [/웨이브/gu, "waves"],
  [/앞머리/gu, "bangs"],
  [/포니테일/gu, "ponytail"],
  [/헤어/gu, "hair"],
  [/어깨/gu, "shoulders"],
  [/목선/gu, "neck"],
  [/손/gu, "hand"],
  [/표정/gu, "expression"],
  [/눈동자/gu, "iris"],
  [/립/gu, "lip"],
  [/前ボケ/gu, "foreground blur"],
  [/光漏れ/gu, "light leak"],
  [/標準レンズ/gu, "standard lens"],
  [/ハイアングル/gu, "high-angle"],
  [/ローアングル/gu, "low-angle"],
  [/全身ショット/gu, "full-body"],
  [/おくれ毛/gu, "loose strands"],
  [/澄んだ瞳/gu, "clear eyes"],
  [/伏し目/gu, "downcast eyes"],
  [/手持ち/gu, "handheld"],
  [/电影感/gu, "cinematic"],
  [/ジーンズ/gu, "jeans"],
  [/スラックス/gu, "trousers"],
  [/景深/gu, "depth of field"],
  [/半身/gu, "half-body"],
  [/清冷/gu, "cool"],
  [/얼굴/gu, "face"],
  [/볼/gu, "cheeks"],
  [/코/gu, "nose"],
  [/입/gu, "mouth"],
  [/귀/gu, "ears"],
  [/턱/gu, "chin"],
  [/허리/gu, "waist"],
  [/팔/gu, "arms"],
  [/다리/gu, "legs"],
  [/가슴/gu, "chest"],
  [/벽/gu, "wall"],
  [/도시/gu, "city"],
  [/공간/gu, "space"],
  [/채도/gu, "saturation"],
  [/노출/gu, "exposure"],
  [/조리개/gu, "aperture"],
  [/안개/gu, "haze"],
  [/여름/gu, "summer"],
  [/겨울/gu, "winter"],
  [/봄/gu, "spring"],
  [/가을/gu, "autumn"],
  [/비/gu, "rain"],
  [/ベルベット/gu, "velvet"],
  [/リネン/gu, "linen"],
  [/墨镜/gu, "sunglasses"],
  [/丝袜/gu, "stockings"],
  [/大衣/gu, "overcoat"],
  [/胶片/gu, "film"],
  [/타이즈/gu, "tights"],
  [/터틀넥/gu, "turtleneck"],
  [/후디/gu, "hoodie"],
  [/블레이저/gu, "blazer"],
  [/부츠/gu, "boots"],
  [/스니커즈/gu, "sneakers"],
  [/스웨이드/gu, "suede"],
  [/플리스/gu, "fleece"],
  [/골지/gu, "ribbed"],
  [/오버사이즈/gu, "oversized"],
  [/크롭/gu, "cropped"],
  [/우산/gu, "umbrella"],
  [/커피/gu, "coffee"],
  [/컵/gu, "cup"],
  [/거울/gu, "mirror"],
  [/커튼/gu, "curtain"],
  [/벤치/gu, "bench"],
  [/벽돌/gu, "brick"],
  [/금속/gu, "metal"],
  [/강/gu, "river"],
  [/해변/gu, "beach"],
  [/지하철/gu, "subway"],
  [/택시/gu, "taxi"],
  [/램프/gu, "lamp"],
  [/단추/gu, "buttons"],
  [/주머니/gu, "pockets"],
  [/스카프/gu, "scarf"],
  [/목걸이/gu, "necklace"],
  [/귀걸이/gu, "earrings"],
  [/네일/gu, "nails"],
  [/디지털/gu, "digital"],
  [/프레임/gu, "frame"],
  [/생머리/gu, "straight hair"],
  [/중형/gu, "medium-format"],
];

function restoreEnglishClauseSubject(desc, sectionNorm) {
  const clean = desc.trim();
  if (!clean) return clean;
  const group = WEAVE_SECTION_GROUP.get(sectionNorm) ?? sectionNorm;
  if (BARE_PARTICIPLE_RE.test(clean)) {
    const subj =
      group === "props and nails"
        ? "The prop"
        : group === "outfit"
          ? "The garment"
          : group === "legwear"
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

function lowerToFlux(parsed, rawText, ref, bodySpec = null) {
  const idSec = parsed.sectionMap.get("identity reference");
  const finSec = parsed.sectionMap.get("finish");
  const isEdit = isEditPrompt(parsed);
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
      if (gender === "couple") {
        parts.push("Preserve the attached reference subjects' facial structures, natural complexions, and proportions while styling their wardrobe, light, and environment from this scene.");
      } else {
        const possessive = gender === "male" ? "his" : "her";
        parts.push(`Preserve the attached reference subject's facial structure, natural complexion, and proportions while styling ${possessive} wardrobe, light, and environment from this scene.`);
      }
    } else if (ref === "face-only") {
      if (gender === "couple") {
        parts.push("Preserve the attached reference subjects' facial structures and natural complexions while styling their builds, wardrobe, light, and environment from this scene.");
      } else {
        const possessive = gender === "male" ? "his" : "her";
        parts.push(`Preserve the attached reference subject's facial structure and natural complexion while styling ${possessive} build, wardrobe, light, and environment from this scene.`);
      }
      const bodyLine = extractRatioSentence(identityText, gender, bodySpec);
      if (bodyLine) parts.push(ensurePeriod(stripCjkForFlux(glossNanoIdentity(bodyLine))));
    } else {
      for (const s of extractNoRefIdentity(identityText, gender, { concise: false })) {
        parts.push(ensurePeriod(stripCjkForFlux(glossNanoIdentity(s))));
      }
    }
  }

  const bodySections = orderedBodySections(parsed.sections, SEEDREAM_SECTION_ORDER, { includeKeep: isEdit });
  for (const sec of bodySections) {
    for (const item of sec.items) {
      let desc = item.desc.replace(/\s+—\s+/gu, ", ").replace(ANTI_CG_PHRASE_RE, "").trim();
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      if (item.head && isSpecificNonCjkHead(item.head)) {
        desc = weaveHeadIntoDesc(item.head, desc, sec.norm, { gender });
      }
      desc = rewriteGearToOpticalResults(desc);
      desc = stripCjkForFlux(desc);
      if (!desc) continue;
      desc = restoreEnglishClauseSubject(desc, sec.norm);
      parts.push(ensurePeriod(capitalizeFirst(desc)));
    }
  }

  if (!isEdit) {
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
  }
  return parts.filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
}

const LAYER_ALIAS_MAP = new Map([
  ["medium", "medium"],
  ["opener", "medium"],
  ["identity", "identity reference"],
  ["identity reference", "identity reference"],
  ["identity-reference", "identity reference"],
  ["body", "body"],
  ["체형", "body"],
  ["scene", "scene"],
  ["배경", "scene"],
  ["장소", "scene"],
  ["pose", "pose"],
  ["포즈", "pose"],
  ["props", "props and nails"],
  ["nails", "props and nails"],
  ["props-nails", "props and nails"],
  ["props and nails", "props and nails"],
  ["소품", "props and nails"],
  ["네일", "props and nails"],
  ["expression", "expression"],
  ["표정", "expression"],
  ["hair", "hair and makeup"],
  ["makeup", "hair and makeup"],
  ["hair-makeup", "hair and makeup"],
  ["hair and makeup", "hair and makeup"],
  ["헤어", "hair and makeup"],
  ["메이크업", "hair and makeup"],
  ["outfit", "outfit"],
  ["outerwear", "outfit"],
  ["inner layers", "outfit"],
  ["inner-layers", "outfit"],
  ["의상", "outfit"],
  ["legwear", "legwear"],
  ["레그웨어", "legwear"],
  ["product", "product"],
  ["제품", "product"],
  ["label", "label"],
  ["라벨", "label"],
  ["text", "text"],
  ["텍스트", "text"],
  ["layout", "layout"],
  ["레이아웃", "layout"],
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
  ["keep", "keep"],
  ["유지", "keep"],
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
  if (
    /^Keep\s+参考人物/u.test(sentence) ||
    /^Keep\s+(?:the\s+|both\s+)?(?:attached\s+)?reference\s+(?:person|people|subject)/iu.test(sentence) ||
    /^Use\s+Image\s+\d+\s+only\s+for/iu.test(sentence) ||
    /^(?:She|He)\s+(?:is\s+an?\s+\d{2}-year-old|has\s+(?:(?:natural|tall|an?|soft|broad|compact|slender|petite|lean|athletic|full-figured)\s+)?(?:8등신|petite|lean|athletic|soft\s+hourglass|slender\s+waist|full-figured|broad\s+muscular|compact\s+solid|proportions))/iu.test(
      sentence,
    )
  ) {
    return "identity reference";
  }
  if (
    /^(?:Keep|Preserve|Retain|Leave)\b[^.]{0,160}\b(?:unchanged|intact|as\s+is|as-is|the\s+same|untouched|from\s+the\s+original)\b/iu.test(
      sentence,
    ) ||
    /^(?:Preserve|Keep)\s+(?:the\s+)?(?:original|existing|rest\s+of|everything\s+else)\b/iu.test(sentence)
  ) {
    return "keep";
  }
  if (
    idx >= total - 2 &&
    (/^(?:극사실|실사|実写|真人实拍|Ultra-realistic|The frame holds|Soft edges|This is a real (?:person|photograph))\b/iu.test(sentence) ||
      /\b(?:not|never|no)\s+(?:an?\s+)?illustration,\s*anime,\s*3D\b/iu.test(sentence))
  ) {
    return "finish";
  }
  if (
    /^Shot on\b|\b(?:Kodak|Portra|Vision3|Fujifilm|Fuji|Provia|Velvia|Astia|Ilford|Tri-X|CineStill|Ektachrome|Ektar|CCD|35mm|16mm|Phase\s+One|digital\s+back|color\s+negative|slide\s+film|16-bit|micro-contrast|film\s+grain|胶片颗粒|噪点|白飛び|黒つぶれ)\b/iu.test(
      sentence,
    )
  ) {
    return /\b(?:frame|eye level)\b/iu.test(sentence) &&
      !/^(?:Shot on|Kodak|Portra|Vision3|Fujifilm|Fuji|Provia|Ilford|Phase\s+One)\b/iu.test(sentence)
      ? "camera"
      : "optics";
  }
  if (/\b(?:vertical|horizontal|square)\b[^.]{0,60}\bframe\b|\beye level\b|自然透视|パンフォーカス|\b(?:waist-up|chest-up|full-body|head-to-toe|close-up)\s+frame\b/iu.test(sentence)) {
    return "camera";
  }
  if (/\b(?:label|signage|typography|headline|subheading|lettering)\b|\breads?\s*["“「]/iu.test(sentence)) {
    return /\blabel\b/iu.test(sentence) ? "label" : "text";
  }
  // Subject-anchored garment, hair/makeup, legwear, and props sentences often mention incidental light interaction ("catching the rim light")
  if (
    /^(?:Her|His)\s+[^.]{0,50}\b(?:hair|brows?|skin|complexion|lips?)\b/iu.test(sentence) ||
    /\b(?:ponytail|low bun|bangs|tightline|eyeliner|blush|lip tint)\b|シースルーバング|로우번|素肌感|豆沙唇|野生毛流感|점막 아이라인/iu.test(sentence)
  ) {
    return "hair and makeup";
  }
  if (
    /^(?:She|He|They)\s+wears?\b/iu.test(sentence) ||
    ((/\b(?:turtleneck|cardigan|blazer|trench|coat|jacket|shirt|blouse|trousers|slacks|skirt|dress|suit|qipao|cheongsam|hanbok|knit|sweater|hoodie|overcoat|parka|jeans|denim|vest|kimono|yukata)\b|코트|재킷|셔츠|니트|원피스|스커트|카디건|한복|风衣|大衣|旗袍|精纺高领羊绒衫/iu.test(
      sentence,
    )) &&
      !/\b(?:softbox|stripbox|key light|negative fill)\b/iu.test(sentence))
  ) {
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

  const fullOrder = ["medium", "identity reference", "body", ...SEEDREAM_SECTION_ORDER, "keep", "finish"];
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
  const bodySpec = options.bodySpec ?? null;
  if (!SUPPORTED_LOWER_ENGINES.has(engine)) {
    throw new Error(`Unsupported engine "${engine}". Expected "seedream", "soul", "nano-banana", "midjourney", or "flux".`);
  }
  if (ref !== "keep" && ref !== "face-only" && ref !== "none") {
    throw new Error(`Unsupported ref "${ref}". Expected "keep", "face-only", or "none".`);
  }

  const parsed = parseLayeredPrompt(layerText);
  let prompt;
  let sentence_spans = null;
  if (engine === "seedream") {
    const built = lowerToSeedream(parsed, layerText, ref, bodySpec);
    prompt = built.prompt;
    sentence_spans = built.sentence_spans;
  } else if (engine === "soul") {
    prompt = lowerToSoul(parsed, ref, bodySpec);
  } else if (engine === "nano-banana") {
    prompt = lowerToNanoBanana(parsed, ref, bodySpec);
  } else if (engine === "midjourney") {
    prompt = lowerToMidjourney(parsed, layerText, ref, bodySpec);
  } else {
    prompt = lowerToFlux(parsed, layerText, ref, bodySpec);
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

export const USAGE = `usage: node scripts/lower_prompt.mjs --engine seedream|soul|nano-banana|midjourney|flux [--ref keep|face-only|none] [--json] [file]
       node scripts/lower_prompt.mjs --patch <layer>=<text> [--patch <layer>=<text> ...] [--json] [seedream-file]
  Deterministically lower a layered GPT Image prompt to Seedream, Soul 2, Nano Banana, Midjourney, or FLUX format,
  or patch specific layer sentence(s) in-place inside a single-paragraph Seedream prompt.
  Reads stdin when no positional file path is given.
  --engine seedream|soul|nano-banana|midjourney|flux   target engine
  --ref keep|face-only|none                            reference mode (default: keep)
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
