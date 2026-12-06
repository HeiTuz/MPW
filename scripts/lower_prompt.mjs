#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";

const NATIVE_CHAR_RE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
const SCRIPT_HANGUL_RE = /\p{Script=Hangul}/u;
const SCRIPT_HAN_RE = /\p{Script=Han}/u;
const SCRIPT_KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const LAYER_LINE_RE = /^([^—\n]{1,80}?)\s+—\s+(\S.*)$/u;
const QUOTED_COPY_RE = /"[^"\n]{2,}"|“[^”\n]{2,}”|「[^」\n]{2,}」/u;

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

const LOWERCASE_STARTER_RE =
  /^(?:A|An|The|Her|His|Their|She|He|They|It|Its|One|Two|Three|Each|All|Some|No|None|Behind|Beside|Above|Below|Around|Across|Inside|Outside|Under|Over|On|In|At|From|With|Without|Soft|Warm|Cool|Deep|Dark|Light|Pale|Bright|Clean|Clear|Crisp|Empty|Fine|Very|Full|Flat|Glossy|Hair-thin|Held|Loose|Low|Matching|Medium-length|Modern|Muted|Natural|Relaxed|Restrained|Sharp|Sheer|Shot|Slim|Small|Smooth|Straight|Thin|Tiny|Ultra-thin|Wide)(?=[\s,])/u;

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
  if (!LOWERCASE_STARTER_RE.test(trimmed)) return trimmed;
  return trimmed[0].toLowerCase() + trimmed.slice(1);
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

function weaveHeadIntoDesc(head, desc, sectionNorm) {
  const cleanDesc = desc.replace(/\s+—\s+/gu, ", ").trim();
  if (!head || !NATIVE_CHAR_RE.test(head)) {
    return ensurePeriod(cleanDesc);
  }
  if (mixKey(cleanDesc).includes(mixKey(head))) {
    return ensurePeriod(cleanDesc);
  }
  const starter = lowercaseStarter(cleanDesc);
  let prefix = "With";
  if (sectionNorm === "pose") {
    prefix = "In";
  } else if (
    sectionNorm === "hair and makeup" ||
    sectionNorm === "outfit" ||
    sectionNorm === "legwear" ||
    sectionNorm === "props and nails"
  ) {
    prefix = "For";
  }
  return ensurePeriod(`${prefix} ${head}, ${starter}`);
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
  if (lowRes) {
    const finText = finishSection ? finishSection.rawLines.join(" ") : "";
    const resolutionLine =
      finishSection?.items.find((item) => /resolution|no individual pores/iu.test(item.desc))?.desc ??
      "Soft edges and smeared fine texture, the resolution of a 480-line camcorder.";
    const cleanRes = ensurePeriod(resolutionLine.replace(/\s+—\s+/gu, ", "));
    if (hasPerson) {
      return [
        cleanRes,
        `This is a real person photographed on location, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark, collage border or extra fingers.`,
      ];
    }
    return [
      cleanRes,
      `This is a real photograph shot on location, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark or collage border.`,
    ];
  }

  if (hasPerson) {
    return [
      "Ultra-realistic photographic detail with real skin pores and real fabric weave.",
      `This is a real person photographed on location, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark, collage border or extra fingers.`,
    ];
  }

  return [
    "Ultra-realistic photographic detail with real surface texture and natural material wear.",
    `This is a real photograph shot on location, not an illustration, anime, 3D render or plastic CGI, with no ${noTextPart}watermark or collage border.`,
  ];
}

function orderedBodySections(sections, preferredOrder) {
  const skip = new Set(["identity reference", "finish"]);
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
  return (text.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+/gu) ?? []).length;
}

function compressSentenceForSoul(sentence) {
  const withoutSemicolon = sentence.replace(/;\s*[^.;!?]+(?=[.!?]?$)/u, "");
  if (withoutSemicolon.length < sentence.length && withoutSemicolon.trim().length > 15) {
    return ensurePeriod(withoutSemicolon);
  }
  const withoutTrailingClause = sentence.replace(/,\s*(?:so|while|keeping|with)\s+[^,.!?]+(?=[.!?]?$)/iu, "");
  if (withoutTrailingClause.length < sentence.length && withoutTrailingClause.trim().length > 15) {
    return ensurePeriod(withoutTrailingClause);
  }
  return sentence;
}

function trimSoulSentencesToCap(entries, maxBytes, preserveThreeScripts) {
  const join = (list) => list.map((e) => e.text).filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
  const keepsScripts = (candidateList) => {
    if (!preserveThreeScripts) return true;
    const combined = join(candidateList);
    const cov = scriptCoverage(combined);
    return cov.hangul && cov.han && cov.kana && countNativeChunks(combined) >= 10;
  };

  let current = entries.map((e) => ({ ...e }));
  if (Buffer.byteLength(join(current), "utf8") <= maxBytes) return join(current);

  const priorityOrder = [2, 1];
  for (const prio of priorityOrder) {
    for (let i = current.length - 1; i >= 0; i -= 1) {
      if (Buffer.byteLength(join(current), "utf8") <= maxBytes) return join(current);
      if (current[i].priority !== prio) continue;
      const compressed = compressSentenceForSoul(current[i].text);
      if (compressed !== current[i].text) {
        const trial = current.map((e, idx) => (idx === i ? { ...e, text: compressed } : e));
        if (keepsScripts(trial)) current = trial;
      }
    }
  }

  for (const prio of priorityOrder) {
    for (let i = current.length - 1; i >= 0; i -= 1) {
      if (Buffer.byteLength(join(current), "utf8") <= maxBytes) return join(current);
      if (current[i].priority !== prio) continue;
      const trial = current.filter((_, idx) => idx !== i);
      if (keepsScripts(trial)) current = trial;
    }
  }

  return join(current);
}

function trimPureEnglishTrailingClause(sentence) {
  const candidates = [
    /;\s*([^.;!?]+)(?=[.!?]?$)/u,
    /,\s*(?:so|while|and|with|keeping|without)\s+([^,.;!?]+)(?=[.!?]?$)/iu,
    /,\s*([^,.;!?]{12,})(?=[.!?]?$)/u,
  ];
  for (const re of candidates) {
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
  let current = entries.map((e) => ({ ...e }));

  const overBudget = (list) => {
    const text = join(list);
    return countWords(text) > maxWords || countCodepoints(text) > maxCodepoints;
  };
  if (!overBudget(current)) return join(current);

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

  return join(current);
}

const SEEDREAM_CHUNK_ENRICHMENTS = [
  [/\bmorning daylight\b/iu, "morning 자연광 daylight"],
  [/\bdaylight\b/iu, "자연광 daylight"],
  [/\ba little shine\b/iu, "a little 은은한 광택 shine"],
  [/\bphone selfie\b/iu, "phone 셀카 selfie"],
  [/\bstretches the frame edges\b/iu, "adds slight 广角 stretch to the frame edges"],
  [/\bsoft shadows?\b/iu, "やわらかい影"],
];

function ensureSeedreamMinMix(text, hasPerson) {
  if (!hasPerson) return text;
  const check = checkText(text, { engine: "seedream", surface: "s3" });
  const hasThin = check.warnings.some((w) => w.code === "mix/thin");
  if (!hasThin) return text;
  let enriched = text;
  for (const [pattern, replacement] of SEEDREAM_CHUNK_ENRICHMENTS) {
    if (NATIVE_CHAR_RE.test(replacement) && pattern.test(enriched)) {
      const candidate = enriched.replace(pattern, replacement);
      if (candidate !== enriched) {
        enriched = candidate;
        const recheck = checkText(enriched, { engine: "seedream", surface: "s3" });
        if (!recheck.warnings.some((w) => w.code === "mix/thin")) {
          return enriched;
        }
      }
    }
  }
  return enriched;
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
  if (parsed.mediumSentence) entries.push({ text: parsed.mediumSentence, priority: 0 });

  if (idSec) {
    if (ref === "keep") {
      entries.push({ text: SEEDREAM_REF_KEEP, priority: 0 });
    } else {
      for (const s of extractNoRefIdentity(identityText, gender, { concise: false })) {
        entries.push({ text: s, priority: 0 });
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
      entries.push({ text: weaveHeadIntoDesc(item.head, desc, sec.norm), priority: prio });
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  const hasQuotedCopy = QUOTED_COPY_RE.test(rawText);
  for (const s of buildSeedreamFinish({ hasPerson, lowRes, hasQuotedCopy, finishSection: finSec })) {
    entries.push({ text: s, priority: 0 });
  }

  const budgeted = trimSeedreamToWordBudget(entries, 599, 4500);
  return ensureSeedreamMinMix(budgeted, hasPerson);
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
    entries.push({ text: stripFilmBrandsForSoul(parsed.mediumSentence), priority: 0 });
  }

  if (idSec && ref === "none") {
    const conciseId = extractNoRefIdentity(identityText, gender, { concise: true });
    if (conciseId) entries.push({ text: conciseId, priority: 0 });
  }

  const highPrio = new Set(["light", "optics", "camera", "pose", "outfit"]);
  const bodySections = orderedBodySections(parsed.sections, SOUL_SECTION_ORDER);
  for (const sec of bodySections) {
    const prio = highPrio.has(sec.norm) ? 1 : 2;
    for (const item of sec.items) {
      let desc = item.desc;
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = desc.replace(ANTI_CG_PHRASE_RE, "");
      desc = stripFilmBrandsForSoul(desc);
      if (!desc) continue;
      const head = item.head && NATIVE_CHAR_RE.test(item.head) ? stripFilmBrandsForSoul(item.head) : null;
      const sentence = weaveHeadIntoDesc(head, desc, sec.norm);
      entries.push({ text: sentence, priority: prio });
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  const tail = hasPerson && !lowRes
    ? "Natural skin texture, visible pores, a real photograph."
    : "A real photograph.";
  entries.push({ text: tail, priority: 0 });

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

export function lowerPrompt(layerText, options = {}) {
  if (typeof layerText !== "string" || !layerText.trim()) {
    throw new Error("layerText must be a non-empty string.");
  }
  const engine = options.engine ?? "seedream";
  const ref = options.ref ?? "keep";
  if (engine !== "seedream" && engine !== "soul" && engine !== "nano-banana") {
    throw new Error(`Unsupported engine "${engine}". Expected "seedream", "soul", or "nano-banana".`);
  }
  if (ref !== "keep" && ref !== "none") {
    throw new Error(`Unsupported ref "${ref}". Expected "keep" or "none".`);
  }

  const parsed = parseLayeredPrompt(layerText);
  let prompt;
  if (engine === "seedream") {
    prompt = lowerToSeedream(parsed, layerText, ref);
  } else if (engine === "soul") {
    prompt = lowerToSoul(parsed, ref);
  } else {
    prompt = lowerToNanoBanana(parsed, ref);
  }

  const checkOpts =
    engine === "seedream"
      ? { engine: "seedream", surface: "s3", sourceText: layerText }
      : { engine, surface: "s3" };
  const validation = checkText(prompt, checkOpts);

  return {
    prompt,
    engine,
    ref,
    words: countWords(prompt),
    bytes: Buffer.byteLength(prompt, "utf8"),
    codepoints: countCodepoints(prompt),
    validation,
  };
}

export const USAGE = `usage: node scripts/lower_prompt.mjs --engine seedream|soul|nano-banana [--ref keep|none] [--json] [file]
  Deterministically lower a layered GPT Image prompt to Seedream, Soul 2, or Nano Banana format.
  Reads stdin when no positional file path is given.
  --engine seedream|soul|nano-banana   target engine (required)
  --ref keep|none                      reference mode (default: keep)
  --json                               output structured JSON including validation summary
  --help, -h                           show this help`;

function parseCliArgs(argv) {
  const opts = { engine: null, ref: "keep", json: false, help: false, file: null };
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
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(USAGE);
      process.exit(0);
    }
    if (!opts.engine) {
      throw new Error("--engine seedream|soul|nano-banana is required");
    }
    const input = opts.file ? fs.readFileSync(path.resolve(opts.file), "utf8") : await readStdin();
    const result = lowerPrompt(input, { engine: opts.engine, ref: opts.ref });
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.prompt);
    }
    process.exitCode = result.validation.ok ? 0 : 1;
  } catch (error) {
    console.error(`lower_prompt: ${error.message}`);
    process.exitCode = 1;
  }
}
