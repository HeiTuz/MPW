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

function ensureSeedreamMinMixEntries(entries, hasPerson) {
  const built = buildSpansFromEntries(entries);
  if (!hasPerson) return built;
  const check = checkText(built.prompt, { engine: "seedream", surface: "s3" });
  if (!check.warnings.some((w) => w.code === "mix/thin")) return built;
  const updated = entries.map((e) => ({ ...e }));
  for (const [pattern, replacement] of SEEDREAM_CHUNK_ENRICHMENTS) {
    for (let i = 0; i < updated.length; i += 1) {
      if (updated[i].layer === "identity reference" || updated[i].layer === "finish") continue;
      if (NATIVE_CHAR_RE.test(replacement) && pattern.test(updated[i].text)) {
        const candidate = updated[i].text.replace(pattern, replacement);
        if (candidate !== updated[i].text) {
          updated[i] = { ...updated[i], text: candidate };
          const trial = buildSpansFromEntries(updated);
          const recheck = checkText(trial.prompt, { engine: "seedream", surface: "s3" });
          if (!recheck.warnings.some((w) => w.code === "mix/thin")) return trial;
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
      entries.push({ text: weaveHeadIntoDesc(item.head, desc, sec.norm), priority: prio, layer: sec.norm });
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
    entries.push({ text: parsed.mediumSentence.replace(ANTI_CG_PHRASE_RE, ""), priority: 0 });
  }
  if (idSec && ref === "none") {
    const conciseId = extractNoRefIdentity(identityText, gender, { concise: true });
    if (conciseId) entries.push({ text: conciseId, priority: 0 });
  }

  const bodySections = orderedBodySections(parsed.sections, SOUL_SECTION_ORDER);
  for (const sec of bodySections) {
    const anchorIdx = Math.max(
      0,
      sec.items.findIndex((it) => it.head && NATIVE_CHAR_RE.test(it.head)),
    );
    for (let idx = 0; idx < sec.items.length; idx += 1) {
      const item = sec.items[idx];
      let desc = item.desc;
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = desc.replace(ANTI_CG_PHRASE_RE, "").replace(/--[a-z]+\b/giu, "").trim();
      if (!desc) continue;
      let text = weaveHeadIntoDesc(item.head, desc, sec.norm);
      if (idx === anchorIdx) {
        text = compressSentenceForSoul(text);
        entries.push({ text, priority: 0, anchorHead: item.head && NATIVE_CHAR_RE.test(item.head) ? item.head : null });
      } else {
        entries.push({ text, priority: 2, anchorHead: null });
      }
    }
  }

  const lowRes = isLowResMedium(parsed.mediumSentence, finSec);
  entries.push({
    text: hasPerson && !lowRes ? "Real photograph, natural skin texture." : "Real photograph.",
    priority: 0,
    anchorHead: null,
  });

  const fullText = entries.map((e) => e.text).join(" ");
  const cov = scriptCoverage(fullText);
  const preserveThreeScripts = hasPerson && cov.hangul && cov.han && cov.kana;
  // Drop non-anchor sentences first if over budget; keep one anchor per layer so mix/dropped never fires.
  let active = entries.map((e) => ({ ...e }));
  const joinActive = (arr) => arr.map((e) => e.text).filter(Boolean).join(" ").replace(/\s+/gu, " ").trim();
  if (Buffer.byteLength(joinActive(active), "utf8") > maxBodyBytes) {
    active = active.filter((e) => e.priority === 0 || (preserveThreeScripts && NATIVE_CHAR_RE.test(e.text) && countNativeChunks(joinActive(active.filter((x) => x !== e))) < 10));
  }
  // Compress trailing clauses and prepositional modifiers on anchor sentences while preserving every layer's anchorHead and 3-script floor.
  const SUB_CLAUSE_TAIL_RE = /\s+(?:while|so\s+that|so\s+the|as\s+the|keeping|leaving|creating|allowing|giving|rendered\s+with|framed\s+with)\b[^.!?]+(?=[.!?]$)/iu;
  const PREP_TAIL_RE = /\s+(?:under|with|without|inside|across|along|beneath|against|behind|around|through|beside|near|at|in)\s+[^.!?,;]{8,}(?=[.!?]$)/iu;
  for (const allowPrepTrim of [false, true]) {
    let passChanged = true;
    while (passChanged && Buffer.byteLength(joinActive(active), "utf8") > maxBodyBytes) {
      passChanged = false;
      for (let i = active.length - 2; i >= 0; i -= 1) {
        if (Buffer.byteLength(joinActive(active), "utf8") <= maxBodyBytes) break;
        const cur = active[i].text;
        let next = trimPureEnglishTrailingClause(cur);
        const minStart = active[i].anchorHead ? cur.indexOf(active[i].anchorHead) + active[i].anchorHead.length : 10;
        if (next === cur) {
          const cutIdx = Math.max(cur.lastIndexOf(";"), cur.lastIndexOf(","));
          if (cutIdx >= Math.max(24, minStart + 18)) {
            next = ensurePeriod(cur.slice(0, cutIdx).trim());
          } else {
            const tailMatch = SUB_CLAUSE_TAIL_RE.exec(cur);
            if (tailMatch && tailMatch.index >= Math.max(24, minStart + 14)) {
              next = ensurePeriod(cur.slice(0, tailMatch.index).trim());
            }
          }
        }
        if (next === cur && allowPrepTrim) {
          const prepMatch = PREP_TAIL_RE.exec(cur);
          if (prepMatch && prepMatch.index >= Math.max(22, minStart + 14)) {
            next = ensurePeriod(cur.slice(0, prepMatch.index).trim());
          }
        }
        if (next !== cur && (!active[i].anchorHead || next.includes(active[i].anchorHead))) {
          const trial = active.map((x, idx) => (idx === i ? { ...x, text: next } : x));
          const trialStr = joinActive(trial);
          const tCov = scriptCoverage(trialStr);
          if (!preserveThreeScripts || (tCov.hangul && tCov.han && tCov.kana && countNativeChunks(trialStr) >= 10)) {
            active = trial;
            passChanged = true;
          }
        }
      }
    }
  }
  const body = trimSoulSentencesToCap(active, maxBodyBytes, preserveThreeScripts);
  return `${body}${flagTail}`.trim();
}

const FLUX_GEAR_REWRITES = [
  [/\b(?:Hasselblad\s+(?:503CW|H3DII-39|X2D\s*100C)|Phase\s+One\s+(?:P45\+?|IQ4)|Leaf\s+Aptus-II|Fujifilm\s+GFX\s*\S*|Mamiya\s+RB67)\b/giu, "medium-format camera"],
  [/\b(?:Zeiss\s+(?:Makro-)?Planar\s+\d+mm\s*f\/[\d.]+|\d{2,3}mm\s*f\/[\d.]+)\b/giu, "prime portrait optics"],
  [/\b(?:Sony\s+A7\S*|Canon\s+EOS\s+\S*|Nikon\s+\S*|Leica\s+\S*)\b/giu, "high-resolution full-frame camera"],
  [/\b(?:Kodak\s+Portra\s*\d*|Fujifilm\s+Pro\s*400H)\b/giu, "warm color-negative tonal response"],
  [/\b(?:Kodak\s+Gold\s*200|Kodak\s+ColorPlus\s*200|Fujifilm\s+Superia\s*\d*)\b/giu, "warm consumer color-film gradation"],
  [/\b(?:Kodak\s+Ektachrome\s*\S*|Fujichrome\s+\S*|Provia\s*\d*F?|Velvia\s*\d*|Astia\s*\d*F?)\b/giu, "clean reversal-film color separation"],
  [/\b(?:CineStill\s*800T|Vision3\s*\d*T)\b/giu, "tungsten cinema-film halation and color response"],
  [/\b(?:Kodak\s+Tri-X\s*\d*|Ilford\s+HP5\s*(?:Plus)?)\b/giu, "silver-halide monochrome tonal gradation"],
];

function rewriteGearToOpticalResults(text) {
  let out = text;
  for (const [re, rep] of FLUX_GEAR_REWRITES) {
    out = out.replace(re, rep);
  }
  return out.replace(/\s{2,}/gu, " ").replace(/\s+([,.;:!?])/gu, "$1").trim();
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
    parts.push(ensurePeriod(rewriteGearToOpticalResults(parsed.mediumSentence.replace(ANTI_CG_PHRASE_RE, ""))));
  }
  if (idSec) {
    if (ref === "keep") {
      const possessive = gender === "male" ? "his" : "her";
      parts.push(`Preserve the attached reference subject's facial structure, natural complexion, and proportions while styling ${possessive} wardrobe, light, and environment from this scene.`);
    } else {
      for (const s of extractNoRefIdentity(identityText, gender, { concise: false })) {
        parts.push(ensurePeriod(glossNanoIdentity(s)));
      }
    }
  }

  const bodySections = orderedBodySections(parsed.sections, SEEDREAM_SECTION_ORDER);
  for (const sec of bodySections) {
    for (const item of sec.items) {
      let desc = item.desc.replace(/\s+—\s+/gu, ", ").replace(ANTI_CG_PHRASE_RE, "").trim();
      if (sec.norm === "camera") desc = cleanCameraRatio(desc);
      desc = rewriteGearToOpticalResults(desc);
      if (!desc) continue;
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
    engine === "seedream" || engine === "midjourney"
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

export function runCli(argv, stdinText = "") {
  try {
    const opts = parseCliArgs(argv);
    if (opts.help) {
      return { status: 0, stdout: `${USAGE}\n`, stderr: "" };
    }
    const input = opts.file ? fs.readFileSync(path.resolve(opts.file), "utf8") : stdinText;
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
