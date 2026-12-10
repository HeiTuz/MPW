import { createHash } from "node:crypto";
import fs from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import v8 from "node:v8";
import { loadAll } from "./find_tokens.mjs";

export const CODE_REGISTRY = Object.freeze({
  flag: { code: "input/flag", severity: { native: "error", assembled: "error" }, intent: "Accept only coherent documented arguments." },
  unreadable: { code: "input/unreadable", severity: { native: "error", assembled: "error" }, intent: "Report an unavailable input file." },
  empty: { code: "input/empty", severity: { native: "error", assembled: "error" }, intent: "Require something to depict or render." },
  structured: { code: "input/structured-body", severity: { native: "error", assembled: null }, intent: "Keep request records out of natural-language input." },
  engineScope: { code: "input/engine-scope", severity: { native: "error", assembled: "error" }, intent: "Stop content checks outside the supported engine scope." },
  contract: { code: "length/contract", severity: { native: "error", assembled: "error" }, intent: "Enforce the machine handoff character ceiling." },
  channel: { code: "length/channel", severity: { native: "error", assembled: "error" }, intent: "Enforce the binding delivery ceiling." },
  engine: { code: "length/engine", severity: { native: "error", assembled: "error" }, intent: "Enforce the binding engine ceiling." },
  engineWords: { code: "length/engine-words", severity: { native: "warning", assembled: "warning" }, intent: "Flag word counts over an engine's published word guidance." },
  ungated: { code: "length/ungated", severity: { native: "warning", assembled: "warning" }, intent: "Disclose that no numeric ceiling is known." },
  unquoted: { code: "copy/unquoted", severity: { native: "error", assembled: "error" }, intent: "Fix the exact text requested by a copy label." },
  repeated: { code: "copy/repeated", severity: { native: "error", assembled: "error" }, intent: "Avoid quoting the same rendered text repeatedly." },
  repeatedLock: { code: "copy/repeated-lock", severity: { native: "warning", assembled: null }, intent: "Recognize repeated text in an editing preservation sentence." },
  roleMissing: { code: "copy/role-missing", severity: { native: "warning", assembled: "warning" }, intent: "Give distinct copy a role or location." },
  mixedScript: { code: "copy/mixed-script", severity: { native: "warning", assembled: "warning" }, intent: "Explain mixed-script layout without changing supplied copy." },
  guardMissing: { code: "copy/render-guard-missing", severity: { native: "warning", assembled: "warning" }, intent: "Make text legibility or single rendering explicit." },
  leadingMeta: { code: "syntax/leading-meta", severity: { native: "error", assembled: "error" }, intent: "Separate leading execution settings from the image brief." },
  placeholder: { code: "syntax/placeholder", severity: { native: "error", assembled: "error" }, intent: "Resolve remaining substitution tokens." },
  weight: { code: "syntax/weight", severity: { native: "error", assembled: "error" }, intent: "Replace numeric emphasis notation with visual instructions." },
  foreignFlag: { code: "syntax/foreign-flag", severity: { native: "error", assembled: "error" }, intent: "Keep unsupported command flags out of image prose." },
  sectionSign: { code: "syntax/section-sign", severity: { native: "warning", assembled: "warning" }, intent: "Remove document section references from instructions." },
  ratioToken: { code: "syntax/ratio-token", severity: { native: "warning", assembled: "warning" }, intent: "Deliver a trailing ratio as a setting or separate label." },
  exclusion: { code: "phrasing/exclusion-list", severity: { native: "warning", assembled: "error" }, intent: "Describe desired contents instead of collected exclusions." },
  negation: { code: "phrasing/negation", severity: { native: null, assembled: "warning" }, intent: "Prefer concrete states while retaining preservation constraints." },
  koNegation: { code: "phrasing/ko-negation", severity: { native: null, assembled: "warning" }, intent: "Distinguish Korean prohibitions from descriptions of absence." },
  quality: { code: "phrasing/quality-tag", severity: { native: null, assembled: "error" }, intent: "Replace generic model quality tags with observable details." },
  vague: { code: "phrasing/vague-adjective", severity: { native: "warning", assembled: "warning" }, intent: "Ground evaluative adjectives in visible choices." },
  noise: { code: "phrasing/noise-trigger", severity: { native: "warning", assembled: "warning" }, intent: "Flag vocabulary reported to induce screen-wide grain on GPT Image." },
  skinToken: { code: "portrait/skin-token", severity: { native: null, assembled: "warning" }, intent: "Review ambiguous skin vocabulary without replacing requested texture." },
  skinColor: { code: "portrait/nationality-skin", severity: { native: null, assembled: "warning" }, intent: "Review color provenance without inferring nationality or discarding requested character color." },
  glow: { code: "portrait/glow-stack", severity: { native: null, assembled: "warning" }, intent: "Review possible overlap in shine descriptions; lexical counts do not predict image failure." },
  skinRepeat: { code: "portrait/skin-repeat", severity: { native: "warning", assembled: "warning" }, intent: "Review possible repetition while preserving distinct areas and partial-edit conditions." },
  occlusion: { code: "coherence/occlusion", severity: { native: "warning", assembled: "warning" }, intent: "Flag hair that covers the face next to a line that keeps the face clear." },
  focal: { code: "coherence/focal", severity: { native: "warning", assembled: "warning" }, intent: "Flag two focal lengths, or a wide lens beside an undistorted-face line." },
  identitySkin: { code: "coherence/identity-skin", severity: { native: "warning", assembled: "warning" }, intent: "Flag a skin color written outside the identity paragraph while the reference skin tone is kept." },
  ratioDup: { code: "coherence/ratio-dup", severity: { native: "warning", assembled: "warning" }, intent: "Flag an aspect ratio written more than once." },
  decimal: { code: "coherence/decimal", severity: { native: "error", assembled: "error" }, intent: "Reject a decimal point replaced by an ideographic full stop." },
  slotDup: { code: "coherence/slot-dup", severity: { native: "warning", assembled: "warning" }, intent: "Flag a slot filled twice: lips in Hair and makeup, or the catchlight." },
  dayNight: { code: "coherence/day-night", severity: { native: "warning", assembled: "warning" }, intent: "Flag a night cue next to midday light, in words or in the tags of the Light and Scene line-head rows." },
  legwear: { code: "coherence/legwear", severity: { native: "warning", assembled: "warning" }, intent: "Flag a stockings or tights line in Legwear next to an Outfit line whose garment covers the whole leg, read from the lexicon row tags." },
  bodyDir: { code: "coherence/body-dir", severity: { native: "warning", assembled: "warning" }, intent: "Flag an Expression row that turns the body away beside a Pose row that faces the camera square on, or the reverse, read from the lexicon row tags." },
  posePlace: { code: "coherence/pose-place", severity: { native: "warning", assembled: "warning" }, intent: "Flag a Pose row that needs a place (car, rail, stair, bed, sofa, water's edge, road, elevator) that nothing outside the Pose layer shows." },
  engineLayers: { code: "coherence/engine-layers", severity: { native: "warning", assembled: "warning" }, intent: "Flag GPT Image layer headings in prompts for other engines. Seedream prompts must be a single paragraph with no ## headings, no 토큰 — 문장 work lines, and no line breaks." },
  engineFlag: { code: "coherence/engine-flag", severity: { native: "warning", assembled: "warning" }, intent: "Flag a Midjourney flag or ratio token in the body of an engine that takes it as a setting." },
  engineBan: { code: "coherence/engine-ban", severity: { native: "warning", assembled: "warning" }, intent: "Flag a spoken ban on illustration or CGI where the engine's cell says to state the medium or use its own exclusion syntax." },
  slotName: { code: "token/slot-name", severity: { native: "warning", assembled: "warning" }, intent: "Flag a layer-line token that names the slot (hair color, passersby, road surface) instead of the thing shown." },
  mixLine: { code: "mix/line", severity: { native: "warning", assembled: null }, intent: "Flag a layer line with no English frame, or a spaced original-language phrase outside Expression and Style or twice in one line (image-brief.md §2)." },
  mixUnlisted: { code: "mix/unlisted", severity: { native: "warning", assembled: null }, intent: "Flag original-language words that no lexicon row, look card or fixed-lines.md carries." },
  mixRenamed: { code: "mix/renamed", severity: { native: "warning", assembled: null }, intent: "Flag one thing called by two names: another alias on a different line, or an English gloss introducing the token’s own description." },
  mixCulture: { code: "mix/culture", severity: { native: "warning", assembled: null }, intent: "Flag a person photo whose Finish heads are only the US·FR English row instead of KR/CN/JP original-language tokens, or French-only line heads inside a KR/CN/JP mixed prompt. Cross-mixing among KR, CN and JP is freely allowed (image-brief.md §2.1, references/image/production.md)." },
  mixDropped: { code: "mix/dropped", severity: { native: "warning", assembled: "warning" }, intent: "With --source: flag original-language names of the layer prompt that are missing from its flattened form for another engine, or replaced by another alias of the same dictionary row." },
  mixThin: { code: "mix/thin", severity: { native: "warning", assembled: null }, intent: "Flag a person photo prompt that barely mixes KR/CN/JP with English regardless of scene culture: no Finish layer, an owner (한복, 고궁) called without any of its part names, fewer than 65% original-language line heads, fewer than 50% of line descriptions carrying original-language words, fewer than all three KR/CN/JP scripts mixed (Hangul, Han, Kana) in full prompts, no photo term in Optics or Camera, or no expression word in Expression. For --engine seedream: a person photo whose body (excluding the reference-keep sentence) has fewer than 20 original-language words at >=200 words (scaling proportionally down to 10 below 200 words) or fewer than three KR/CN/JP scripts. For --engine midjourney and soul: fewer than 10 original-language words or fewer than three KR/CN/JP scripts (excluding single-language Chinese prompts and Nano Banana)." },
  pickOne: { code: "phrasing/pick-one", severity: { native: "warning", assembled: "warning" }, intent: "Flag wording that hands the choice to the model: the author writes one value and leaves no option list in the prompt." },
  poseOptions: { code: "coherence/pose-options", severity: { native: "warning", assembled: "warning" }, intent: "Flag a Pose layer that lists alternative poses (numbered or bulleted lines, or two posture words joined by or) instead of one pose." },
  engineBrand: { code: "coherence/engine-brand", severity: { native: "warning", assembled: "warning" }, intent: "Flag a film stock brand name in a Soul prompt, which draws the film border." },
  parse: { code: "manifest/parse", severity: { native: "error", assembled: "error" }, intent: "Report invalid JSON without losing subsequent rows." },
  notObject: { code: "manifest/not-object", severity: { native: "error", assembled: "error" }, intent: "Require an object for each manifest row." },
  manifestEmpty: { code: "manifest/empty", severity: { native: "error", assembled: "error" }, intent: "Require a nonblank manifest row." },
  missingField: { code: "manifest/missing-field", severity: { native: "error", assembled: "error" }, intent: "Require a nonblank id and selected text field." },
  duplicateId: { code: "manifest/duplicate-id", severity: { native: "error", assembled: "error" }, intent: "Reject only later occurrences of a trimmed id." },
  forbiddenHeading: { code: "syntax/forbidden-heading", severity: { native: "error", assembled: "error" }, intent: "Reject catch-all or forbidden GPT Image headings such as ## Person, ## Quality, or ## Negative." },
  layerOrder: { code: "syntax/layer-order", severity: { native: "error", assembled: "error" }, intent: "Require ## Identity Reference first and ## Finish last in non-edit layered prompts." },
  missingLayer: { code: "syntax/missing-layer", severity: { native: "warning", assembled: "warning" }, intent: "Flag missing ## Finish or core portrait layers in full layered prompts." },
  commaTagDump: { code: "syntax/comma-tag-dump", severity: { native: "warning", assembled: "warning" }, intent: "Flag bare comma-separated tag dumps without natural sentences or layers." },
  localPath: { code: "syntax/local-path", severity: { native: "error", assembled: "error" }, intent: "Reject local filesystem paths embedded inside image prompts." },
  identityLeak: { code: "portrait/identity-leak", severity: { native: "warning", assembled: "warning" }, intent: "Flag age, body-ratio formulas, innate facial geometry, or natural complexion written outside ## Identity Reference (or alongside a Seedream reference-keep clause), female-only tokens on male subjects, male-only tokens on female subjects, and subject pronoun mismatches." },
  minorSafety: { code: "portrait/minor-safety", severity: { native: "error", assembled: "error" }, intent: "Reject sensual/glamour vocabulary, adult beautification ratios, or adult age contradictions combined with minor/student cues, and underage (<20) adult personas across all engines." },
  keepConflict: { code: "coherence/keep-conflict", severity: { native: "error", assembled: "error" }, intent: "Reject edit prompts where ## Keep locks a slot that the edit section modifies." },
  keepMissing: { code: "coherence/keep-missing", severity: { native: "warning", assembled: "warning" }, intent: "Flag layered attached-photo edit prompts missing a ## Keep section." },
  editHex: { code: "coherence/edit-hex", severity: { native: "warning", assembled: "warning" }, intent: "Flag HEX color codes paired with named colors inside edit prompts." },
  textBanConflict: { code: "copy/text-ban-conflict", severity: { native: "error", assembled: "error" }, intent: "Reject prompts combining quoted rendered text or signage with a blanket text-ban phrase." },
  qualityTagNative: { code: "phrasing/quality-tag-native", severity: { native: "warning", assembled: null }, intent: "Flag generic quality tags placed outside ## Finish in layered native prompts." },
  finishConflict: { code: "coherence/finish-conflict", severity: { native: "warning", assembled: "warning" }, intent: "Flag Finish medium/resolution mismatches, light facts leaked into Finish, or avoided Korean CG phrasing." },
  finishAntiCg: { code: "coherence/finish-anti-cg", severity: { native: "error", assembled: "error" }, intent: "Reject anti-illustration/anti-CGI Finish lines that contradict a non-photo opener." },
  opticsContract: { code: "coherence/optics-contract", severity: { native: "warning", assembled: "warning" }, intent: "Flag dual grain/noise, Kelvin numbers in Light/Optics, multi-frame collages, cross-engine lever bleed, mirror selfie subject-relative left/right, or Soul beauty tokens." },
  videoStillBleed: { code: "coherence/video-still-bleed", severity: { native: "warning", assembled: "warning" }, intent: "Flag still-photo-only boilerplate such as 8K pores, ## Identity Reference, or ## Finish leaked into a video prompt." },
  videoAudioConflict: { code: "coherence/video-audio-conflict", severity: { native: "error", assembled: "error" }, intent: "Reject silence cues paired with affirmative spoken dialogue, music, or sound effects." },
  videoSlotConflict: { code: "coherence/video-slot-conflict", severity: { native: "error", assembled: "error" }, intent: "Reject malformed or conflicting first-frame/reference <IMAGE_N> slot roles in video prompts." },
  videoBeatOverload: { code: "coherence/video-beat-overload", severity: { native: "warning", assembled: "warning" }, intent: "Flag short clips (<=5s) packed with 4 or more explicit numbered shots or timestamp beats." },
  nanoBananaSynthId: { code: "coherence/nano-banana-synthid", severity: { native: "error", assembled: "error" }, intent: "Reject requests to remove, strip, or hide SynthID watermarks in Nano Banana prompts." },
  veoDialogueQuotes: { code: "coherence/veo-dialogue-quotes", severity: { native: "warning", assembled: "warning" }, intent: "Flag quotation marks around spoken dialogue in Veo 3.1 prompts where colon-separated speech without quotes is recommended." },
});

const BANNED_MJ_FLAGS = ["no", "ar", "p", "stylize", "v", "sref", "seed"];
const BANNED_MJ_FLAGS_RE = new RegExp(`--(?:${BANNED_MJ_FLAGS.join("|")})\\b`, "giu");
const HARNESS_CODES = Object.freeze({
  empty: "harness/empty-cases",
  unregistered: "harness/unregistered-fixture",
  uncovered: "harness/uncovered-code",
  selfCheck: "harness/self-check",
});
const modulePath = fileURLToPath(import.meta.url);
const findTokensPath = resolve(dirname(modulePath), "find_tokens.mjs");
const defaultCases = resolve(dirname(modulePath), "fixtures/prompt-checks/cases.json");
const entriesByCode = new Map(Object.values(CODE_REGISTRY).map((entry) => [entry.code, entry]));
const SURROGATE_RE = /[\uD800-\uDFFF]/;

function countCodepoints(text) {
  if (!SURROGATE_RE.test(text)) return text.length;
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i += 1;
    }
    count += 1;
  }
  return count;
}

function scope() {
  return {
    checked: ["prompt_text"],
    unchecked: ["input_images", "api_parameters", "render_quality", "semantic_fidelity"],
  };
}

// A check that could not run on this prompt is named here, so a silent pass is not read as a clean one.
function noteUnchecked(result, name) {
  if (!result.scope.unchecked.includes(name)) result.scope.unchecked.push(name);
}

function diagnostic(code, message, details = {}) {
  if (!entriesByCode.has(code)) throw new Error(`Unregistered diagnostic: ${code}`);
  return { code, message, ...details };
}

function emit(result, entry, message, details = {}) {
  const item = diagnostic(entry.code, message, details);
  const severity = entry.severity[result.profile];
  if (severity === "error") {
    result.errors.push(item);
    result.ok = false;
  } else if (severity === "warning") {
    result.warnings.push(item);
  }
}

function textResult(options = {}) {
  const profile = options.profile ?? "native";
  const surface = options.surface ?? (options.manifest ? "s1" : "s3");
  const engine = options.engine ?? (profile === "assembled" && surface === "s2" ? "unknown" : "gpt-image");
  return { ok: true, mode: "text", profile, surface, engine, scope: scope(), length: null, errors: [], warnings: [] };
}

export function parseFlags(args) {
  const options = { profile: "native" };
  const errors = [];
  const seen = new Set();
  const choices = {
    "--profile": ["native", "assembled"],
    "--surface": ["s1", "s2", "s3"],
    "--channel": ["unbounded", "bounded"],
    "--engine": ["gpt-image", "unknown", "midjourney", "higgsfield", "seedream", "nano-banana", "soul", "video", "seedance", "grok-video", "genjutsu", "gemini-omni", "veo"],
  };
  const valued = new Set([...Object.keys(choices), "--manifest", "--channel-limit", "--file", "--source"]);
  const reject = (message, details) => errors.push(diagnostic(CODE_REGISTRY.flag.code, message, details));
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (!token.startsWith("-")) {
      if (options.input !== undefined) reject("Only one positional input file is accepted.");
      else options.input = token;
      continue;
    }
    if (seen.has(token)) reject(`Repeated option: ${token}`);
    seen.add(token);
    if (token === "--test") {
      options.test = true;
      continue;
    }
    if (token === "--sanitize") {
      options.sanitize = true;
      continue;
    }
    if (token === "--print-sanitized") {
      options.sanitize = true;
      options.printSanitized = true;
      continue;
    }
    if (!valued.has(token)) {
      reject(`Unknown option: ${token}`, {
        hint: "This option may have been removed in this major version; consult the README migration section.",
      });
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
      reject(`A value is required after ${token}.`);
      continue;
    }
    index += 1;
    if (choices[token] && !choices[token].includes(value)) {
      reject(`Invalid value for ${token}: ${value}. Choose ${choices[token].join(", ")}.`);
    } else if (token === "--channel-limit") {
      if (!/^[0-9]+$/u.test(value) || BigInt(value) === 0n) {
        reject("The channel limit must be a positive decimal integer.");
      } else {
        const integer = BigInt(value);
        options.channelLimit = integer <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(integer) : integer.toString();
      }
    } else {
      options[token.slice(2)] = value;
    }
  }
  if (options.file !== undefined) {
    // --file <path> is the positional input spelled as an option.
    if (options.input !== undefined) reject("Give the input file once: positional or --file.");
    else options.input = options.file;
    delete options.file;
  }
  if (options.test && args.length !== 1) reject("--test must be used alone.");
  if (options.manifest !== undefined && options.input !== undefined) reject("A manifest cannot be combined with a positional input.");
  if (options.sanitize && options.manifest !== undefined) reject("--sanitize cannot be combined with --manifest.");
  if (options.channel === "unbounded" && options.channelLimit !== undefined) reject("An unbounded channel cannot also have a channel limit.");
  if (options.source !== undefined) {
    if (options.manifest !== undefined) reject("--source cannot be combined with a manifest.");
    if (!DROPPED_ENGINES.has(options.engine) && options.engine !== "nano-banana") reject(`--source compares a flattened prompt with its layer prompt: add --engine ${[...DROPPED_ENGINES, "nano-banana"].join("|")}.`);
  }
  return { options, errors };
}

// Writing caps the user set for an engine, in UTF-8 bytes (surfaces.md §0-1). Neither is a published engine limit, so the layer is `assumed`.
const ENGINE_BYTE_CAPS = { midjourney: 1500, soul: 2000 };
const LENGTH_HINTS = {
  contract: "Shrink in image-brief.md §1 order: drop ## Finish and fixed lines first, trim Legwear/Props/Style to 1 line, then trim later lines without truncating.",
  channelExplicit: "Shrink as image-brief.md §1 says (original-language words: node scripts/read_refs.mjs \"references/image/fixed-lines.md#압축 낱말\"), or split independent shots across separate blocks.",
  channelAssumed: "Shrink as image-brief.md §1 says (original-language words: node scripts/read_refs.mjs \"references/image/fixed-lines.md#압축 낱말\"), or use --channel unbounded for an unlimited channel, or --channel-limit for its actual limit in bytes.",
  engineExplicit: "Shrink as image-brief.md §1 says (original-language words: node scripts/read_refs.mjs \"references/image/fixed-lines.md#압축 낱말\") to fit the 32,000-codepoint engine ceiling.",
  engineAssumed: "Shrink as image-brief.md §1 says (original-language words: node scripts/read_refs.mjs \"references/image/fixed-lines.md#압축 낱말\"). This cap is a user-designated writing limit, not a number the engine publishes (surfaces.md §0-1).",
};

function measure(text, result, options) {
  const layers = [];
  if (result.surface === "s1") layers.push({ kind: "contract", limit: 2000, unit: "codepoints", assumed: false });
  if (options.channelLimit !== undefined) {
    layers.push({ kind: "channel", limit: options.channelLimit, unit: "bytes", assumed: false });
  } else if (options.channel === "bounded") {
    layers.push({ kind: "channel", limit: 2000, unit: "bytes", assumed: false });
  } else if (options.channel === undefined && result.surface === "s3") {
    // Assumed default paste cap in UTF-8 bytes (surfaces.md §0-1). It applies to every S3 prompt (image, video, text), not only images.
    layers.push({ kind: "channel", limit: 10000, unit: "bytes", assumed: true });
  }
  // gpt-image's 32,000 is the official figure and the official docs count characters, so it stays in codepoints.
  // Seedream's 4,500-codepoint cap leaves headroom for the 454-char server prefix under KIE Seedream 5.5's 5,000-char limit (surfaces.md §0-1).
  if (result.engine === "gpt-image") layers.push({ kind: "engine", limit: 32000, unit: "codepoints", assumed: false });
  else if (result.engine === "seedream") layers.push({ kind: "engine", limit: 4500, unit: "codepoints", assumed: true });
  else if (Object.hasOwn(ENGINE_BYTE_CAPS, result.engine)) layers.push({ kind: "engine", limit: ENGINE_BYTE_CAPS[result.engine], unit: "bytes", assumed: true });
  // The narrowest limit binds. At the same number a byte limit is narrower than a codepoint limit, because bytes >= codepoints.
  const narrower = (layer, best) => BigInt(layer.limit) < BigInt(best.limit) || (BigInt(layer.limit) === BigInt(best.limit) && layer.unit === "bytes" && best.unit !== "bytes");
  const binding = layers.reduce((best, layer) => best === null || narrower(layer, best) ? layer : best, null);
  const codepoints = countCodepoints(text);
  const bytes = Buffer.byteLength(text);
  result.length = { codepoints, bytes, layers, binding: binding?.kind ?? null };
  if (binding === null) {
    emit(result, CODE_REGISTRY.ungated, "No numeric length layer applies; manage signal density as described in surfaces.md §0-1.", {
      hint: "Keep only visible details and pass --channel bounded or --channel-limit <bytes> if delivering through a capped channel.",
    });
    return;
  }
  const sizeOf = (layer) => layer.unit === "bytes" ? bytes : codepoints;
  const exceeds = (layer) => sizeOf(layer) > BigInt(layer.limit);
  // bytes >= codepoints, so a byte limit at or under another layer's limit has that layer passed already; a codepoint limit says nothing about bytes.
  const covers = (a, b) => BigInt(a.limit) <= BigInt(b.limit) && (a.unit === b.unit || a.unit === "bytes");
  const names = { contract: "기계 계약", channel: "전달 채널", engine: "타깃 엔진" };
  for (const layer of layers) {
    if (!exceeds(layer) || (layer !== binding && layer.kind !== "contract" && exceeds(binding) && covers(binding, layer))) continue;
    const assumption = !layer.assumed ? "" : layer.kind === "engine" ? " 사용자 지정 작성 상한 — 엔진의 공식 수치 아님." : " 채널 미지정 — 보수적 가정값.";
    const hint = layer.kind === "contract"
      ? LENGTH_HINTS.contract
      : layer.kind === "engine"
        ? (layer.assumed ? LENGTH_HINTS.engineAssumed : LENGTH_HINTS.engineExplicit)
        : (layer.assumed ? LENGTH_HINTS.channelAssumed : LENGTH_HINTS.channelExplicit);
    const sizeLabel = layer.unit === "codepoints" ? `${sizeOf(layer)} codepoints (${bytes} bytes)` : `${sizeOf(layer)} ${layer.unit}`;
    emit(result, CODE_REGISTRY[layer.kind],
      `${names[layer.kind]}: ${sizeLabel} exceeds ${layer.limit}; surface=${result.surface}, engine=${result.engine}.${assumption}`,
      { hint });
  }
}

// fixed-lines.md writes `8K` once, in the realism line of the closing "## Finish" layer (`## 마무리` in a Korean prompt).
// That one occurrence is the documented exception to the quality-tag rule, so the
// phrasing checks do not see it. Any other 8K or tag still counts.
function withoutFinishEightK(instruction) {
  const heading = /^##[ \t]+(?:Finish|마무리)[ \t]*$/imu.exec(instruction);
  if (!heading) return instruction;
  const start = heading.index + heading[0].length;
  const next = /^##[ \t]/mu.exec(instruction.slice(start));
  const end = next ? start + next.index : instruction.length;
  const section = instruction.slice(start, end).replace(/(?<![\p{L}\p{N}_])8K(?![\p{L}\p{N}_])/iu, "  ");
  return instruction.slice(0, start) + section + instruction.slice(end);
}

const QUOTE_RE = /"([^"\r\n]+)"|“([^”\r\n]+)”/gu;
const HEX_COLOR_RE = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{4}\b|#[0-9a-f]{3}\b/giu;
const RATIO_RESIDUE_RE = /(?:(?:aspect\s+ratio|ar|비율)\s*[:：=]?\s*)?\d+\s*:\s*\d+/giu;
const CONTENT_CHAR_RE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})([^\r\n]*)(?:\r?\n|$)/u;
const ARRAY_OPEN_RE = /^\[\s*[{"]/u;
const SENTENCE_BOUNDARY_RE = /[.?!;\n\r。]/u;

function copyViews(text) {
  const quotes = [];
  const instruction = text.replace(QUOTE_RE, (whole, straight, curved, index) => {
    const value = (straight ?? curved).replace(/\s+/gu, " ").trim();
    if (value) quotes.push({ value, start: index, end: index + whole.length });
    return " ".repeat(whole.length);
  });
  return { quotes, instruction };
}

function isEmpty(text, quotes) {
  if (quotes.length) return false;
  const residue = text
    .replace(HEX_COLOR_RE, "")
    .replace(RATIO_RESIDUE_RE, "");
  return !CONTENT_CHAR_RE.test(residue);
}

function structuredBody(text) {
  let body = text.trim();
  const opening = FENCE_OPEN_RE.exec(body);
  if (opening) {
    const label = opening[2].trim().split(/\s/u)[0].toLowerCase();
    if (["json", "jsonl", "ndjson", "yaml", "yml"].includes(label)) return true;
    body = body.slice(opening[0].length);
    const lines = body.split(/\r?\n/u);
    const last = lines.at(-1)?.trim() ?? "";
    if (last.length >= opening[1].length && [...last].every((char) => char === opening[1][0])) lines.pop();
    body = lines.join("\n").trim();
  }
  if (body.startsWith("{") || ARRAY_OPEN_RE.test(body)) return true;
  if (!body.startsWith("[")) return false;
  try {
    return Array.isArray(JSON.parse(body));
  } catch {
    return false;
  }
}

function sentenceAt(instruction, quote) {
  let start = quote.start;
  let end = quote.end;
  while (start > 0 && !SENTENCE_BOUNDARY_RE.test(instruction[start - 1])) start -= 1;
  while (end < instruction.length && !SENTENCE_BOUNDARY_RE.test(instruction[end])) end += 1;
  return instruction.slice(start, end);
}

const COPY_LABELED_RE = /(?:^|[.?!;\n\r。])\s*(?:카피|문구|헤드라인|표기 문구|이미지 속 글자|캡션 문구|copy|headline|tagline|on-image text|lettering|caption text)\s*[:：]/iu;
const COPY_EDITING_RE = /\b(?:edit|replace|original|source\s+image|input\s+image|image\s*\d+)\b|원본|편집|교체|수정/iu;
const COPY_PRESERVATION_RE = /\b(?:keep|preserve|retain|unchanged)\b|\b(?:stay|remain)s?\s+(?:exactly\s+)?as\s+(?:it\s+)?is\b|\bleave\b[^.?!;\n\r。]*\bas\s+is\b|\b(?:do\s+not|don['’]t|never|not)\s+(?:change|alter|modify)\b|유지|보존|그대로\s*(?:둔다|두|유지)|바꾸지|변경하지/iu;
const COPY_HANGUL_RE = /\p{Script=Hangul}/u;
const COPY_LATIN_RE = /\p{Script=Latin}/u;
const COPY_ROLES_RE = /상단|하단|중앙|가운데|좌측|우측|모서리|제목|부제|헤드라인|캡션|라벨|말풍선|효과음|가격표|\b(?:top|bottom|center|centered|left|right|upper|lower|corner|title|subtitle|headline|subhead|tagline|caption|label|byline|price\s+tag)\b/iu;
const COPY_GUARD_RE = /또렷|선명하게\s*읽히|가독|철자\s*그대로|한\s*번만|정확히\s*한\s*번|\b(?:legible|readable|crisp\s+lettering|spelled\s+exactly|exactly\s+once|only\s+once|appears\s+once)\b/iu;

function inspectCopy(result, quotes, instruction) {
  const labeled = COPY_LABELED_RE.test(instruction);
  if (labeled && !quotes.length) emit(result, CODE_REGISTRY.unquoted, "A copy label has no quoted text.", { hint: "Enclose the exact rendered string in a pair of double quotes." });
  const byValue = new Map();
  for (const quote of quotes) {
    let arr = byValue.get(quote.value);
    if (!arr) { arr = []; byValue.set(quote.value, arr); }
    arr.push(quote);
  }
  const editing = COPY_EDITING_RE.test(instruction);
  for (const [value, uses] of byValue) {
    if (uses.length > 1) {
      const locked = result.profile === "native" && editing && uses.slice(1).every((quote) => COPY_PRESERVATION_RE.test(sentenceAt(instruction, quote)));
      emit(result, locked ? CODE_REGISTRY.repeatedLock : CODE_REGISTRY.repeated,
        locked ? `Repeated preservation copy: ${value}` : `Repeated rendered copy: ${value}`,
        { hint: "Quote each rendered string once, then refer to its role when possible." });
    }
    if (COPY_HANGUL_RE.test(value) && COPY_LATIN_RE.test(value)) {
      emit(result, CODE_REGISTRY.mixedScript, `Mixed-script copy: ${value}`, {
        hint: "Preserve user-specified mixed wording. Consider separate lines or roles only when designing new copy.",
      });
    }
  }
  if (byValue.size > 1 && !COPY_ROLES_RE.test(instruction)) emit(result, CODE_REGISTRY.roleMissing, "Distinct copy strings have no stated role or placement.", { hint: "Assign each distinct copy string a role or placement such as headline, caption, top, or bottom." });
  if ((labeled || (!VIDEO_ENGINES.has(result.engine) && quotes.length > 0)) && !COPY_GUARD_RE.test(instruction)) emit(result, CODE_REGISTRY.guardMissing, "Rendered text has no legibility or single-render instruction.", { hint: "State that the rendered text is legible and appears once, e.g. 'legible and appears once'." });
}

function snippets(pattern, text) {
  return [...text.matchAll(pattern)].map((match) => match[0].trim());
}

function evidence(result, entry, found, message, hint) {
  const unique = [...new Set(found)].slice(0, 5);
  if (unique.length) emit(result, entry, `${message}: ${unique.join(" | ")}`, { evidence: unique, ...(hint ? { hint } : {}) });
}

const SYNTAX_LEADING_RE = /^\[([^\]\r\n]*)\]/u;
const SYNTAX_LEADING_META_RE = /\d+\s*[:：]\s*\d+|\d+\s*[x×]\s*\d+|\b(?:size|ratio)\b/iu;
const SYNTAX_PLACEHOLDER_RE = /\[[A-Z_]{3,}[A-Z_0-9]*\]|\{\{\s*[A-Za-z_][A-Za-z_0-9]*\s*\}\}/gu;
const SYNTAX_WEIGHT_RE = /\(([^()\r\n]+):\s*(?:\d*\.\d+)\s*\)|<([^<>\r\n]+):\s*(?:\d*\.\d+)\s*>|\((\p{Ll}[^()\r\n]*[\p{L}_-]):[0-3]\)|<(\p{Ll}[^<>\r\n]*[\p{L}_-]):[0-3]>/gu;
const SYNTAX_WEIGHT_LETTER_RE = /\p{L}/u;
const SYNTAX_WEIGHT_FIG_RE = /(?:^|[\s(])(?:fig|figs|figure|table|tab|ch|chapter|vol|no|ref|step|scene|shot|image|img|page|section|pp?|note|cf)\.?$/iu;
const SYNTAX_FLAGS_NATIVE_RE = /(?<![\p{L}\p{N}_-])--[A-Za-z][A-Za-z0-9_-]*/gu;
const SYNTAX_RATIO_S3_RE = /\bar\s*[:：=]?\s*\d+\s*[:：]\s*\d+[\s.。)\]]*$/iu;
const SYNTAX_RATIO_OTHER_RE = /(?:\bar\s*[:：=]?\s*\d+\s*[:：]\s*\d+[\s.。)\]]*|(?:\baspect\s+ratio|비율)\s*[:：=]?\s*\d+\s*[:：]\s*\d+\s*)$/iu;

function inspectSyntax(result, instruction) {
  const leading = SYNTAX_LEADING_RE.exec(instruction.trim());
  if (leading && countCodepoints(leading[0]) <= 80 && SYNTAX_LEADING_META_RE.test(leading[1])) {
    emit(result, CODE_REGISTRY.leadingMeta, "Leading brackets contain execution size or ratio metadata.", { hint: "Put size and ratio in settings outside the prompt body." });
  }
  evidence(result, CODE_REGISTRY.placeholder, snippets(SYNTAX_PLACEHOLDER_RE, instruction),
    "Unresolved substitutions",
    "Replace unresolved template placeholders with concrete visual text or values.");
  // An integer weight counts only as SD syntax ("(cat:2)": lowercase-initial label, colon, one digit 0-3); "(Time 12:30)", "(Day:2)", "(Seed:42)" and "(fig:2)" are ordinary parentheses.
  const weights = [...instruction.matchAll(SYNTAX_WEIGHT_RE)]
    .filter((match) => SYNTAX_WEIGHT_LETTER_RE.test(match[1] ?? match[2] ?? match[3] ?? match[4])
      && !SYNTAX_WEIGHT_FIG_RE.test(match[3] ?? match[4] ?? ""))
    .map((match) => match[0]);
  evidence(result, CODE_REGISTRY.weight, weights, "Numeric emphasis notation is not image prose",
    "Remove numeric weight notation and express emphasis through size, placement, light, or focus.");
  const flags = result.profile === "native"
    ? snippets(SYNTAX_FLAGS_NATIVE_RE, instruction)
    : snippets(BANNED_MJ_FLAGS_RE, instruction);
  evidence(result, CODE_REGISTRY.foreignFlag, flags, "Unsupported flags in instructions",
    "Pass supported parameters separately, outside the image prompt.");
  if (instruction.includes("§")) emit(result, CODE_REGISTRY.sectionSign, "A document section sign is present; describe the instruction directly instead.", { hint: "Remove the '§' doc reference and write the visual instruction directly in the prompt." });
  // S3 has no evidence that the requested ratio was delivered via a UI setting.
  // Keep natural-language ratio labels there; only legacy AR tokens are suspect.
  const ratioToken = result.profile === "native" && result.surface === "s3" ? SYNTAX_RATIO_S3_RE : SYNTAX_RATIO_OTHER_RE;
  if (ratioToken.test(instruction)) {
    emit(result, CODE_REGISTRY.ratioToken, "A ratio token ends the prompt.", { hint: "Move it to parameters, UI settings, or a separate label line; see surface-contracts.md §4." });
  }
}

// A geometric fact ("a perfect circle") or an adjective inside a capitalized business name (the Beautiful Day Bakery, mid-sentence, ending in a business word) is not an evaluation.
const FACTUAL_SHAPE_RE = /^\s+(?:circle|square|rectangle|triangle|sphere|cube|oval|ellipse)\b/iu;
const FACTUAL_PERFECT_RE = /^perfect$/iu;
const FACTUAL_UPPER_RE = /^\p{Lu}/u;
const FACTUAL_BEFORE_RE = /[^.!?:;\s][ \t]+$/u;
const FACTUAL_BIZ_RE = /^(?:[ \t]+\p{Lu}[\p{L}'’-]*)*[ \t]+(?:Bakery|Cafe|Café|Studios?|Restaurant|Bar|Shop|Gallery|Salon|Hotel|Diner|Boutique|Books|Market|Kitchen)(?![\p{L}\p{N}_])/u;

function factualOrName(text, match) {
  const before = text.slice(0, match.index);
  const after = text.slice(match.index + match[0].length);
  if (FACTUAL_SHAPE_RE.test(after) && FACTUAL_PERFECT_RE.test(match[0])) return true;
  return FACTUAL_UPPER_RE.test(match[0]) && FACTUAL_BEFORE_RE.test(before) && FACTUAL_BIZ_RE.test(after);
}

// Praise words and their adverb and Korean inflected forms. `perfectly` stays out (perfectly centered is a fact);
// `pretty` stays out: it is mostly an intensifier (a pretty good match, pretty soft light) and the checker cannot tell it from the adjective.
const VAGUE_WORDS = new RegExp(`(?<![\\p{L}\\p{N}_])(?:예쁘게|멋있게|근사하게|분위기\\s+있게|느낌\\s+있게|감각적으로|트렌디하게|힙하게|퀄리티\\s+높게|완벽하게|고퀄로|아름답[게다]|아름다운|멋진|멋지[게다]|예쁜|예쁘다|훌륭(?:한|하게)|환상적(?:인|으로)|(?:gorgeous|breathtaking|amazing|stunning|beautiful|magnificent|wonderful|marvell?ous|spectacular|splendid|superb|fabulous|glorious)(?:ly)?|epic|awesome|eye-catching|perfect|lovely|incredible)(?![\\p{L}\\p{N}_])`, "giu");
const PHRASING_NEG_SPACE_RE = /\bnegative\s+space\b/giu;
const PHRASING_EXCLUSION_LABEL_RE = /(?:^|[.?!;\n\r。])\s*(?:negative(?:\s+prompt)?|negatives|avoid|exclude|exclusions|do\s+not\s+include|don['’]t\s+include|제외(?:\s*요소)?|네거티브|금지\s*요소|피할\s*것)\s*[:：][^.?!\n\r。]*/giu;
const PHRASING_EXCLUSION_CHAIN_RE = (() => {
  // A noun item stays short and cannot consume a following connector or marker.
  const word = "(?!(?:and|or|no|without)\\b)[\\p{L}\\p{N}][\\p{L}\\p{N}'’_-]*";
  const item = `\\b(?:no|without)\\s+${word}(?:[ \\t]+${word}){0,4}`;
  const connector = "(?:[ \\t]*[,;][ \\t]*(?:(?:and|or)[ \\t]+)?|[ \\t]+(?:and|or)[ \\t]+)";
  return new RegExp(`${item}(?:${connector}${item})+`, "giu");
})();
const PHRASING_NEGATION_RE = /\b(?:never|avoid|exclude|without|no|free\s+of|devoid\s+of|don['’]t|do\s+not|(?:must|should|shall|does|is|are)\s+not|can(?:\s+)?not|(?:can|mustn|shouldn|doesn|isn|aren)['’]t)\s+[\p{L}\p{N}][^,.;!?\n\r。]*/giu;
const PHRASING_KO_NEGATION_RE = /[^\s,.!?;\n\r。]{0,12}(?:(?<!(?:주차|정차|출입|진입|통행|접근|촬영|흡연|추월|낚시|취식|반입))금지|하지\s*(?:마(?:세요|라)?|말\s*것|말(?:고|아))|하지\s*않(?:도록|게)|(?<!하|바꾸|바꿔|바뀌|건드리|지우|없애|옮기|움직이|훼손하|손대|고치|달라지)지\s*(?:(?:마(?:세요|라|십시오)|않(?:도록|게))(?![가-힣])|말\s*것|말(?:고|아))|없어야|없도록|없게\s*(?:한|하|해|둔|두|둬|만들)|없는\s*상태로\s*(?:둔|두|둬|유지|한|하|해|만들)|빼고|제외하고)[^,.!?;\n\r。]{0,12}/gu;
const PHRASING_QUALITY_TAG_RE = /(?<![\p{L}\p{N}_])(?:masterpiece|(?:best|top|highest)\s+quality|(?:4|8|16)k|uhd|(?:ultra|hyper|extremely|insanely)[ -]+detailed|trending\s+on\s+artstation|featured\s+on\s+behance|award[ -]+winning|octane\s+render|unreal\s+engine)(?![\p{L}\p{N}_])/giu;

function inspectPhrasing(result, instruction) {
  let remaining = instruction.replace(PHRASING_NEG_SPACE_RE, (text) => " ".repeat(text.length));
  const exclusions = [];
  const remove = (whole) => {
    exclusions.push(whole.trim());
    return " ".repeat(whole.length);
  };
  remaining = remaining.replace(PHRASING_EXCLUSION_LABEL_RE, remove);
  remaining = remaining.replace(PHRASING_EXCLUSION_CHAIN_RE, remove);
  evidence(result, CODE_REGISTRY.exclusion, exclusions, "Collected exclusions",
    "Describe the intended background, objects and headcount, for example a plain gray background with one person.");
  if (result.profile === "assembled") {
    evidence(result, CODE_REGISTRY.negation,
      snippets(PHRASING_NEGATION_RE, remaining),
      "Negative instruction wording",
      "Name the concrete state that should be visible. Keep a separate preservation sentence for the original logo or brand.");
    evidence(result, CODE_REGISTRY.koNegation,
      snippets(PHRASING_KO_NEGATION_RE, remaining).slice(0, 3),
      "Korean directive negation", "State the visible result positively, for example 책상 위에는 책 한 권만 놓인다.");
    const tags = snippets(PHRASING_QUALITY_TAG_RE, instruction);
    evidence(result, CODE_REGISTRY.quality, tags.map((tag) => tag.toLowerCase()), "Generic quality tags",
      "Replace generic quality tags with visible light, lens, material, or surface detail; keep 8K at most once inside ## Finish.");
  }
  evidence(result, CODE_REGISTRY.vague,
    [...instruction.matchAll(VAGUE_WORDS)].filter((match) => !factualOrName(instruction, match)).map((match) => match[0].trim()),
    "Evaluative wording", "Specify the light, material or composition that creates the desired appearance.");
}

// surface-contracts.md §3.2.4; the checked subset is listed in production.md.
// Negation is scoped to the hit: an English negator before it in the same
// comma clause, a Korean or trailing negator after it, or a negated list that
// the clause continues. A sentence that only excludes grain is left alone.
const NOISE_TRIGGER = /(?<![\p{L}\p{N}_])(?:film[ -]grain|grainy|gritty|(?:analog|heavy|coarse|visible)\s+grain|iso\s+noise|noise\s+texture|(?:ultra|hyper|extremely|insanely)[ -]*detailed|micro[ -]?details?|intricate\s+details?|8k|(?:dust|floating|tiny)\s+particles|paper\s+grain|canvas\s+texture|rough\s+texture)(?![\p{L}\p{N}_])|필름\s*그레인|입자감|거친\s*(?:입자|질감)|초고화질|극세밀/giu;
const NOISE_NEGATOR = "(?:no|not|never|without|avoid\\w*|zero|nothing|free\\s+of|remov\\w*|reduc\\w*|denois\\w*|don['’]t)";
const NOISE_BEFORE = new RegExp(`(?<![\\p{L}\\p{N}_])${NOISE_NEGATOR}(?![\\p{L}\\p{N}_])`, "iu");
const NOISE_OPENS = new RegExp(`^\\s*(?:[A-Z][A-Z0-9 &/'’-]{1,40}:\\s*)?(?:do\\s+)?${NOISE_NEGATOR}(?![\\p{L}\\p{N}_])`, "u");
const NOISE_OPENS_IU = new RegExp(NOISE_OPENS.source, "iu");
const NOISE_EDIT_START_RE = /^\s*Edit the attached\b/u;
const NOISE_SEG_SPLIT_RE = /(?<=[.?!。;])\s+|\r?\n/u;
const NOISE_AFFIRM_RE = /^\s*(?:(?:and|but|then|however)\s+)?(?:add|use|include|introduce|apply|show|render|create|make|keep|give|place|retain|preserve)\b/iu;
const NOISE_AFTER = /^[\s-]*(?:free|removed|eliminated)(?![\p{L}\p{N}_])|없이|없는|없게|없도록|없애|제거|금지|빼고|않/iu;

function inspectNoise(result, instruction) {
  // fixed-lines.md writes grain and 8K into new prompts, so only assembled text and edits are screened.
  if (result.engine !== "gpt-image") return;
  if (result.profile !== "assembled" && !NOISE_EDIT_START_RE.test(instruction)) return;
  const hits = [];
  for (const segment of instruction.split(NOISE_SEG_SPLIT_RE)) {
    const clauses = segment.split(",").map((text) => ({
      text,
      found: [...text.matchAll(NOISE_TRIGGER)].map((match) => ({
        word: match[0].trim().toLowerCase(),
        negated: NOISE_BEFORE.test(text.slice(0, match.index)) || NOISE_AFTER.test(text.slice(match.index + match[0].length)),
      })),
    }));
    let carried = NOISE_OPENS_IU.test(clauses[0].text);
    clauses.forEach((clause, index) => {
      // A new affirmative instruction is not another item in a negated list.
      // Keep this lexical boundary narrow; it does not judge the requested look.
      if (NOISE_AFFIRM_RE.test(clause.text)) carried = false;
      // A bare list item is negated when a later item of the same list is.
      const listed = clause.found.length === 1 && clause.text.trim().length <= clause.found[0].word.length + 6
        && clauses.slice(index + 1).some((later) => later.found.some((hit) => hit.negated));
      for (const hit of clause.found) if (!hit.negated && !carried && !listed) hits.push(hit.word);
      if (clause.found.some((hit) => hit.negated)) carried = true;
    });
  }
  evidence(result, CODE_REGISTRY.noise, hits, "Reported vocabulary to review, not a verified grain prediction",
    "Not a deletion order: report it to the user, and keep it if that look was requested. In new prompts name the visible detail or tone instead.");
}

const KNOWN_RATIOS = "(?:1[ \\t]?[:：][ \\t]?1|2[ \\t]?[:：][ \\t]?3|3[ \\t]?[:：][ \\t]?2|3[ \\t]?[:：][ \\t]?4|4[ \\t]?[:：][ \\t]?3|4[ \\t]?[:：][ \\t]?5|5[ \\t]?[:：][ \\t]?4|9[ \\t]?[:：][ \\t]?16|16[ \\t]?[:：][ \\t]?9|9[ \\t]?[:：][ \\t]?21|21[ \\t]?[:：][ \\t]?9|1[ \\t]?[:：][ \\t]?2|2[ \\t]?[:：][ \\t]?1|1[ \\t]?[:：][ \\t]?3|3[ \\t]?[:：][ \\t]?1|2\\.39[ \\t]?[:：][ \\t]?1|1\\.85[ \\t]?[:：][ \\t]?1)";
const SENTENCE_SPLIT = /(?<=[.?!。])\s+|\r?\n/u;

function layerSections(instruction) {
  const sections = [];
  let current = { name: null, lines: [] };
  sections.push(current);
  for (const line of instruction.split(/\r?\n/u)) {
    const heading = /^##\s+(.+?)\s*$/u.exec(line);
    if (heading) {
      current = { name: heading[1], lines: [] };
      sections.push(current);
    } else {
      current.lines.push(line);
    }
  }
  return sections;
}

// A time or a mixing ratio written like a frame ratio (3 : 4 pm, 1 : 1 sugar) is not an aspect ratio.
const NOT_TIME_OR_MIX = "(?![ \\t]*(?:[ap]\\.?m|o['’]clock|hours?|hrs?|minutes?|mins?)(?![\\p{L}\\p{N}_]))(?![ \\t]+(?:sugar|water|milk|flour|butter|oil|vinegar|syrup|espresso|coffee|tea|rice|salt|cream|juice|resin|cement)(?![\\p{L}\\p{N}_]))";
const COH_DECIMAL_RE = /\d。\d/u;
const COH_OVER_FACE_RE = /\b(?:hair|strands?|fringe|bangs|curtains?)\b[^.\n]{0,60}\b(?:(?:falls?|falling|hangs?|drapes?)\s+(?:across|over)|(?:across|over)\s+(?:her|his|the|one|both)\s+(?:face|eyes?|brows?)|covers?|covering|hides?|hiding|veils?)\b[^.\n]{0,30}\b(?:face|eyes?|brows?)\b/iu;
const COH_KEPT_CLEAR_RE = /\b(?:stays?|stay|kept|keeps?)\s+clear\b|\bno\s+(?:hair|strands?)\s+(?:across|over|covering)\b/iu;
const COH_AWAY_FROM_FACE_RE = /\b(?:never|not|no|without|away from|off|tucked)\b/iu;
const COH_MM_RE = /(?<![\p{L}\p{N}_.])(\d{1,3})(?:\s?mm|[ -]?millimet(?:er|re)s?)\b(?!\s+(?:film|grain|negative|stock|format|cinema|print|slide|super|photographs?|photos?|stills?|frames?|snapshots?|camera(?!\s+lens)|slr|dslr|tlr|rangefinder|compact|reflex|motion[- ]?picture|half[- ]?frame|single[- ]?lens))(?![\s-]+(?:gap|parted|apart|open|straps?|rim|frame|bevel|thick(?:ness)?|wide(?![\s-]+(?:angle|lens|shot|view|open))|width|margin|border|clearance|cuff|hem|heel|sole|wire|chain|diameter|bead|drop|padding|seam|stitch)\b)/giu;
const COH_MM_EXPLICIT_LENS_RE = /^[\s-]*(?:lens|focal|fisheye|equivalent)\b/iu;
const COH_WIDE_WORD_RE = /\b(?:ultra[- ]?wide|fish[- ]?eye|wide[- ]angle\s+(?:lens|shot|view|selfie)|wide\s+lens)\b|超广角|广角镜头|广角 lens|広角レンズ|広角 lens/iu;
const COH_NO_STRETCH_RE = /\bno\s+(?:wide[- ]angle\s+stretch|distortion)\b|\bundistorted\b|\bdistortion[- ]free\b|无畸变|自然透视|natural perspective/iu;
const COH_PORCELAIN_BASE_RE = /瓷肌|瓷肤|도자기 피부|포슬린 스킨|\bporcelain[- ](?:skin|finish)\b/giu;
const COH_MAKEUP_NAME_RE = /^(?:Hair and makeup|Makeup|머리카락과\s*메이크업|헤어와\s*메이크업|메이크업)$/iu;
const COH_KEEPS_TONE_RE = /\bkeeps?\s+(?:her|his|their)\s+own\s+skin\s+tone\b/iu;
const COH_SKIN_COLOR_RE = /\b(?:fair|pale|porcelain|ivory|olive|tan(?:ned)?|golden|bronzed?|deep|dark|brown|cool|warm|milky)\b[ -]?(?:[\w-]+[ -]){0,1}skin\b|冷白皮|白皙|瓷肌|흰 피부|하얀 피부|色白|白い肌/giu;
const COH_KNOWN_RATIOS_RE = new RegExp(`(?<![\\d:：.])${KNOWN_RATIOS}(?![\\d:：])${NOT_TIME_OR_MIX}`, "gu");
const COH_LIP_LINE_RE = /\b(?:lips?|lipstick)\b|唇|립|입술/iu;
const COH_NON_LIP_MAKEUP_HEAD_RE = /^(?:Base|Eyes|Cheeks|Brows|입가 컨실링|핀포인트 컨실링|눈물고랑 밝히기|그린 코렉터|라벤더 코렉터|피치 코렉터|T존 파우더링|Pore-Blur Primer|콧대 셰이딩|콧망울 셰이딩|턱선 셰이딩|헤어라인 셰이딩)\s+—/iu;
const COH_LIP_BOUNDARY_ONLY_RE = /\b(?:at|to|along|before|near)\s+the\s+lip\s+(?:edge|border|line)\b/giu;
const COH_CATCH_LINE_RE = /catch[- ]?lights?|eye[- ]?lights?|眼神光|캐치라이트|キャッチライト|\bglints?\s+in\s+(?:each|both|her|his)\s+eyes?|point of light sits in each eye/iu;
const COH_NIGHT_RE = /\b(?:night(?:time)?\b(?![- ]blooming)|midnight\b(?![- ]blue)|after dark\b)|深夜|夜晚|の夜|한밤|심야|야경|야간|夜景(?!モード)|夜空(?![色蓝藍])|真夜中|夜間|夜间|夜里|夜の街|(?<!\p{sc=Hangul})(?:밤(?:하늘|거리|중)(?:에서|에는|에도|에|으로|이|가|은|는|을|를|의|도|만|과|와|로)?|밤(?:에(?:는|도|만)?|의)|오늘밤(?:에|은|는|의)?)(?!\p{sc=Hangul})/iu;
const COH_MIDDAY_RE = /\b(?:noon|midday|mid-day|noonday)\b|正午|中午|真昼|한낮|대낮|정오(?!각)/iu;

// Engine-independent contradictions. Heuristics only: each one is a review prompt except the decimal point.
function inspectCoherence(result, text, instruction) {
  if (COH_DECIMAL_RE.test(text)) emit(result, CODE_REGISTRY.decimal, "A decimal point was replaced by an ideographic full stop.", { hint: "Write 7.5 and f/1.4 with an ASCII period." });
  const sentences = instruction.split(SENTENCE_SPLIT);
  if (sentences.some((sentence) => COH_OVER_FACE_RE.test(sentence) && !COH_AWAY_FROM_FACE_RE.test(sentence)) && COH_KEPT_CLEAR_RE.test(instruction)) {
    emit(result, CODE_REGISTRY.occlusion, "Hair is written over the face while another line keeps the face clear.", { hint: "Keep one: turn off the face-clear line when the look needs hair across the face." });
  }
  const mm = [...instruction.matchAll(COH_MM_RE)]
    .filter((match) => Number(match[1]) >= 8 || COH_MM_EXPLICIT_LENS_RE.test(instruction.slice(match.index + match[0].length)))
    .map((match) => Number(match[1]));
  // A bare 广角 is not here: the lens fixed line writes "no 广角 stretch", so only the lens forms count.
  const wideWord = COH_WIDE_WORD_RE.test(instruction);
  const noStretch = COH_NO_STRETCH_RE.test(instruction);
  if (new Set(mm).size >= 2 || (noStretch && (wideWord || mm.some((value) => value <= 28)))) {
    emit(result, CODE_REGISTRY.focal, "Focal lengths disagree: two different lenses, or a wide lens beside an undistorted-face line.", { hint: "Keep one lens statement in the Camera layer." });
  }
  const sections = layerSections(instruction);
  // A porcelain base is makeup (the CN base line is 冷白瓷肌), so it passes inside Hair and makeup; the same word elsewhere still reads as a natural color.
  const outsideIdentity = sections.filter((section) => !/^(?:Identity Reference|인물\s*참조)$/iu.test(section.name ?? ""))
    .flatMap((section) => (COH_MAKEUP_NAME_RE.test(section.name ?? "") ? section.lines.map((line) => line.replace(COH_PORCELAIN_BASE_RE, "")) : section.lines)).join("\n");
  const keepsTone = COH_KEEPS_TONE_RE.test(instruction);
  // Only the natural skin color (fair, pale, tan, 冷白皮) is flagged. A finish the makeup makes (porcelain finish, 瓷肌, glass skin; porcelain only inside Hair and makeup) and light on the skin
  // (sun-warmed glow on the skin, a neon tint on the cheek) pass: the color word must be a whole word next to "skin", at most one word between.
  const skinColor = snippets(COH_SKIN_COLOR_RE, outsideIdentity);
  if (keepsTone && skinColor.length) {
    emit(result, CODE_REGISTRY.identitySkin, `A skin color is written outside the identity paragraph: ${[...new Set(skinColor)].slice(0, 3).join(" | ")}`, { hint: "The natural skin color belongs in the identity condition only; a reference keeps its own tone. Makeup finish and light on the skin are fine elsewhere." });
  }
  const ratios = instruction.match(COH_KNOWN_RATIOS_RE) ?? [];
  if (ratios.length >= 2) emit(result, CODE_REGISTRY.ratioDup, `An aspect ratio is written ${ratios.length} times: ${[...new Set(ratios)].join(" | ")}`, { hint: "Write the ratio once, in the Camera layer." });
  const makeupLines = sections.filter((section) => COH_MAKEUP_NAME_RE.test(section.name ?? "")).flatMap((section) => section.lines);
  const lipLines = makeupLines.filter((line) => {
    const body = COH_NON_LIP_MAKEUP_HEAD_RE.test(line) ? line.replace(COH_LIP_BOUNDARY_ONLY_RE, "") : line;
    return COH_LIP_LINE_RE.test(body);
  });
  const catchLines = instruction.split(/\r?\n/u).filter((line) => COH_CATCH_LINE_RE.test(line));
  if (lipLines.length >= 2 || catchLines.length >= 2) {
    emit(result, CODE_REGISTRY.slotDup, lipLines.length >= 2 ? `Hair and makeup has ${lipLines.length} lip lines.` : `The catchlight is written on ${catchLines.length} lines.`, { hint: "A slot is filled once: remove the later line." });
  }
  const layerFacts = inspectLayerFacts(result, sections);
  // Words, or the Light and Scene line heads whose lexicon rows are tagged night-only or midday-only (a head in any language reads the same). 밤 is also the chestnut, so Hangul counts only 밤하늘·밤거리·밤중 (with a particle), 밤에, 밤의 and 오늘밤, never a bare 밤, 밤을, 밤이 or 밤색 ("밤에 구운 밤" misreads, a bare "at 밤" is missed); Han and kana count as written (深夜, 夜景, 夜空, 夜間, 夜里, 夜の街) except 夜景モード and the colour 夜空色; midnight blue and night-blooming are not night.
  const nightHeads = layerFacts.night, middayHeads = layerFacts.noon;
  const night = COH_NIGHT_RE.test(instruction) || nightHeads.length > 0;
  const midday = COH_MIDDAY_RE.test(instruction) || middayHeads.length > 0;
  if (night && midday) {
    const named = (heads) => (heads.length ? ` (${heads.slice(0, 2).join(", ")})` : "");
    emit(result, CODE_REGISTRY.dayNight, `A night cue${named(nightHeads)} and midday light${named(middayHeads)} appear in the same prompt.`, { hint: "Pick one time of day and make Light and Optics agree." });
  }
  inspectSlotNames(result, sections);
  inspectChoices(result, instruction);
  inspectEngine(result, instruction, sections);
}

// One image is one pose: the author picks the value (image-brief.md slot table). A prompt that hands the choice to the model ("Choose exactly one") or lists poses makes a batch collapse onto one of them.
// The choose/pick/select verbs count only as a command (sentence start, after a colon, dash or bullet, or after "you must"): "She will choose one of the cups" and "pick one petal" describe the scene. Korean counts only 다음·아래·위·이·그 중 하나를/만, or an imperative ending: "꽃 하나를 골라 든 손" describes the scene. Limit: a bare "하나를 골라 그린다" is not caught.
const PICK_LEAD = "(?<=(?:^|[.!?:;—–(\\-*•])[ \\t]*(?:(?:please|now|then|just)\\s+|(?:you|the\\s+model|model)\\s+(?:should|must|may|can|will)\\s+)?)";
const PICK_ONE = new RegExp(`${PICK_LEAD}(?:(?:choose|select)\\s+(?:exactly\\s+|only\\s+)?one\\s+of\\b|(?:choose|pick|select)\\s+(?:exactly|only)\\s+one\\b|(?:choose|pick)\\s+one\\b(?!\\s+up\\b))|\\bone\\s+of\\s+the\\s+following\\b|\\bany\\s+one\\s+of\\s+(?:these|the\\s+following)\\b|(?<![\\p{L}\\p{N}])(?:다음|아래|위|이|그)\\s*중(?:에서)?\\s*(?:하나|한\\s*가지)(?:를|을|만|로)|하나(?:만|를)?\\s*(?:고르세요|고르시오|고르십시오|골라라|골라\\s*주세요|선택하세요|선택하시오)`, "gimu");
const POSE_LIST_LINE = /^\s*(?:\d{1,2}\s*[.)]\s|\(\d{1,2}\)\s|[-*•]\s+|(?:option|pose|variant|choice)\s+[A-Z0-9]\b|(?:옵션|포즈|자세)\s*\d)/iu;
// A posture word per stem; two different stems on either side of "or" is a list of poses ("standing or sitting"). A pose on one side only ("one hand on the rail or hip") is not.
const POSTURE = /\b(?:stand(?:s|ing)?|sit(?:s|ting)?|seated|lean(?:s|ing)?|walk(?:s|ing)?|kneel(?:s|ing)?|crouch(?:es|ing)?|squat(?:s|ting)?|lie|lies|lying|recline[ds]?|reclining|perch(?:es|ed)?|dancing|running)\b|서\s*있|앉|기대|걷|누워/giu;
const POSTURE_STEMS = [["stand", /^stand/], ["sit", /^(?:sit|seated)/], ["lean", /^lean/], ["walk", /^walk/], ["kneel", /^kneel/], ["crouch", /^crouch/], ["squat", /^squat/], ["lie", /^(?:lie|lying|reclin)/], ["perch", /^perch/], ["dance", /^danc/], ["run", /^runn/], ["서", /^서/], ["앉", /^앉/], ["기대", /^기대/], ["걷", /^걷/], ["누", /^누/]];
const POSTURE_OR = /\bor\b|또는|혹은|아니면|거나/giu;
// A negated pair ("standing tall, not leaning or sitting", "no standing or walking blur") rules postures out, so the pose is already one.
const NEGATION = /\b(?:not|never|no|nor|without|avoid|instead\s+of|rather\s+than)\b|않|말고|없이|아닌/iu;
const postureStems = (text) => new Set(snippets(POSTURE, text).map((word) => POSTURE_STEMS.find(([, stem]) => stem.test(word.toLowerCase()))?.[0]));
// Semicolons stay inside a segment so "stands at the window; or sits on the sill" keeps its left side. Three different postures in one segment with no negation ("one of standing, sitting, leaning") is a list too; a two-posture list without "or" ("standing; sitting") is not caught.
function postureAlternatives(line) {
  const hits = [];
  for (const segment of line.split(/[.。]|\s[—–]\s/u)) {
    if (postureStems(segment).size >= 3 && !NEGATION.test(segment)) hits.push(segment.trim().slice(0, 80));
    for (const connector of segment.matchAll(POSTURE_OR)) {
      if (NEGATION.test(segment.slice(0, connector.index))) continue;
      // Korean puts the negator last (앉거나 기대지 않는다 rules both out).
      if (connector[0] === "거나" && NEGATION.test(segment.slice(connector.index))) continue;
      const left = segment.slice(0, connector.index).replace(/[,;\s]+$/u, "").split(/[,;]/u).at(-1).split(/\s+/u).slice(-6).join(" ");
      const right = segment.slice(connector.index + connector[0].length).replace(/^[,;\s]+/u, "").split(/[,;]/u)[0].split(/\s+/u).slice(0, 6).join(" ");
      const [before, after] = [postureStems(left), postureStems(right)];
      if ([...before].some((stem) => [...after].some((other) => other !== stem))) hits.push(segment.trim().slice(0, 80));
    }
  }
  return hits;
}
// The Pose layer is any heading level whose name starts with pose, posture, 포즈 or 자세 ("## Pose and hands", "### POSE"). A line that ends or starts with "or" is joined to its neighbour so a wrapped "standing, or / sitting" reads as one.
function poseLines(instruction) {
  const lines = [];
  let inPose = false;
  for (const line of instruction.split(/\r?\n/u)) {
    const heading = /^#{1,6}\s+(.+?)\s*$/u.exec(line);
    if (heading) inPose = /^(?:poses?|posture)(?![\p{L}])|^(?:포즈|자세)/iu.test(heading[1]);
    else if (inPose && line.trim()) lines.push(line);
  }
  return lines.reduce((joined, line) => {
    if (joined.length && (/(?:\bor|또는|혹은|아니면)[,\s]*$/iu.test(joined.at(-1)) || /^\s*(?:or\b|또는|혹은|아니면)/iu.test(line))) joined[joined.length - 1] += ` ${line.trim()}`;
    else joined.push(line);
    return joined;
  }, []);
}
function inspectChoices(result, instruction) {
  evidence(result, CODE_REGISTRY.pickOne, snippets(PICK_ONE, instruction), "The prompt hands a choice to the model",
    "The author picks the value and writes it as one statement; leave no option list or choose-one wording in the prompt (image-brief.md slot table).");
  const lines = poseLines(instruction);
  const listed = lines.filter((line) => POSE_LIST_LINE.test(line));
  const alternatives = lines.flatMap(postureAlternatives);
  if (listed.length >= 2 || alternatives.length) {
    emit(result, CODE_REGISTRY.poseOptions, listed.length >= 2 ? `The Pose layer has ${listed.length} numbered or bulleted lines, a list of options.` : `The Pose layer joins different postures with "or": ${[...new Set(alternatives)].slice(0, 2).join(" | ")}`,
      { hint: "Write one pose: the author picks it, and weight shift, hands and turn are lines of that one pose. For several images, write one prompt per pose." });
  }
}

// image-brief.md §3 slot table: one slot, one owner layer. These checks read the line heads of layers through their lexicon rows, so a head in any language reads the same
// (와이드 팬츠, 阔腿裤 and wide-leg trousers are one row). Row tags the lexicon carries: 긴 기장 (Outfit: a garment that covers the whole leg), 스타킹류 (Legwear: stockings, tights),
// 몸:등 and 몸:정면 (Expression and Pose: the body turned away, square to the camera), 장소:<kind> (Pose: needs a car, rail, stair, bed, sofa, water's edge, road or elevator),
// 밤 한정 and 한낮 한정 (Light and Scene: night only, midday only). A tag counts only when every row of that head in that layer has it; a head with no row is read as English where noted. A warning, never an error.
const LAYER_KEY = { outfit: /^(?:Outfit|Outerwear|Clothing)\b/iu, legwear: /^(?:Legwear|Hosiery)\b/iu, pose: /^(?:Poses?|Posture)\b/iu, expression: /^Expression\b/iu, light: /^Light\b/iu, scene: /^Scene\b/iu };
// A visible-leg cue takes the legwear warning away: the stockings are meant to show. In the Outfit sentence it is a slit, rips, mesh, a cropped hem; in either sentence it is the ankle or the strip between hem and shoe
// ("the hem stops above the ankle", "show at the ankle between the hem and the loafers"). Limit: a real clash that also writes "show" or "ankle" goes unflagged.
const ANKLE_SHOWN = /\b(?:ankles?|above the (?:shoes|loafers|heels|sneakers|boots)|between the (?:hem|skirt|pant|trouser)s?|visible|shows?|showing|baring|lifted)\b/iu;
const LEG_SHOWN = new RegExp(`\\b(?:slits?|split|rips?|ripped|torn|tears?|distressed|holes?|cut-?outs?|sheer|see-through|translucent|transparent|semi-sheer|mesh|lace(?![- ]?up)|cropped|openings?)\\b|${ANKLE_SHOWN.source}`, "iu");
const HOSE_SHOWN = new RegExp(`\\b(?:rips?|ripped|slits?|torn|holes?|cut-?outs?)\\b|${ANKLE_SHOWN.source}`, "iu");
const COVERS_HEAD = /\b(?:trousers|pants|jeans|slacks|chinos|jumpsuit|overalls|dungarees|leggings|joggers|sweatpants|culottes|maxi (?:dress|skirt)|floor[- ]length)\b/iu;
const SHORT_HEAD = /\b(?:shorts?|hot ?pants|cropped|capris?|mini|(?:ankle|knee|mid-thigh|thigh)[- ]length)\b/iu;
const HOSE_HEAD = /\b(?:tights|stockings?|pantyhose|hosiery|nylons|fishnets?|collants?)\b/iu;
const NOT_HOSE = /\b(?:socks?|knee|ankle|thigh|bare|no|without)\b/iu;
// English words of each place kind, read in the opener and the layers outside Pose and in the English description of every line-head row outside Pose. Wide on purpose: a stray word means no warning.
const PLACE_WORDS = {
  차: /\b(?:cars?|taxis?|cabs?|vehicles?|trucks?|pickups?|vans?(?![- ](?:sneakers?|shoes?|trainers?|slip-ons?))|minivans?|sedans?|hatchbacks?|wagons?|suvs?|jeeps?|coup[eé]s?|convertibles?|automobiles?|limousines?|buses|motorcycles?|windshield|headlights?|tail ?lights?|garage|driveway|parked|parking|(?:back|rear|passenger|driver'?s?) ?seat)\b/iu,
  난간: /\b(?:rails?|railings?|balustrades?|banisters?|handrails?|parapets?|guardrails?|guard rails?|balcon(?:y|ies)|terraces?|rooftops?|overlooks?|fences?|bridges?|fire escapes?|piers?|docks?)\b/iu,
  계단: /\b(?:stairs?|staircases?|stairways?|stairwells?|steps|stoops?|escalators?|landings?|porch(?:es)?|entrances?|doorsteps?|terraces?)\b/iu,
  침대: /\b(?:beds?|bedding|bedsheets?|sheets|bed ?linen|duvets?|quilts?|blankets?|pillows?|mattress(?:es)?|bedrooms?|bedside|headboards?|dorms?|apartments?|hotel rooms?)\b/iu,
  소파: /\b(?:sofas?|couch(?:es)?|settees?|canap[ée]s?|armchairs?|loveseats?|booths?|banquettes?|cushions?|living rooms?|lounges?)\b/iu,
  물가: /\b(?:beach(?:es)?|sand|shore(?:line)?s?|surf|sea|seaside|ocean|coast(?:al|line)?|waves?|lakes?|lakeside|rivers?|riverside|riverbanks?|ponds?|canals?|harbou?rs?|piers?|quays?|waterfront|bay|dunes?|pools?|fountains?|water)\b/iu,
  도로: /\b(?:roads?|streets?|highways?|asphalt|lanes?|avenues?|boulevards?|crossings?|crosswalks?|sidewalks?|curbs?|pavements?|alleys?|intersections?|motorways?|freeways?|routes?|paths?)\b/iu,
  엘리베이터: /\b(?:elevators?|lifts?|elevator cars?)\b/iu,
};
const PLACE_KEYS = Object.keys(PLACE_WORDS);
const PLACE_BIT = Object.fromEntries(PLACE_KEYS.map((k, idx) => [k, 1 << idx]));
function computePlaceMask(looks) {
  let mask = 0;
  for (let i = 0; i < PLACE_KEYS.length; i += 1) {
    if (PLACE_WORDS[PLACE_KEYS[i]].test(looks)) mask |= 1 << i;
  }
  return mask;
}
// The same kinds in the original languages a mixed prompt writes them in (Hangul, Han, kana have no \b). Wide on purpose, like the English list.
const PLACE_NATIVE = {
  차: /자동차|승용차|택시|차창|차량|汽车|轿车|出租车|车窗|车内|自動車|タクシー|車内|車窓/u,
  난간: /난간|펜스|울타리|베란다|발코니|테라스|옥상|옥탑|대교|철교|육교|栏杆|围栏|护栏|扶手|桥|阳台|露台|天台|屋顶|手すり|欄干|橋|ベランダ|バルコニー|屋上|フェンス/u,
  계단: /계단|층계|댓돌|툇마루|현관|에스컬레이터|楼梯|台阶|石阶|阶梯|门廊|门口|階段|石段|玄関|エスカレーター/u,
  침대: /침대|이불|베개|침구|침실|기숙사|床上|床边|床头|床单|被子|枕头|卧室|宿舍|ベッド|布団|寝室|枕/u,
  소파: /소파|쿠션|거실|라운지|沙发|客厅|抱枕|ソファ|クッション|カウチ|リビング/u,
  물가: /물가|바다|바닷가|해변|해안|강가|강변|호수|연못|수영장|분수|항구|부두|파도|모래|海|河|湖|江|池|港|码头|沙滩|喷泉|游泳池|水边|川|ビーチ|砂浜|プール|噴水|水辺|波/u,
  도로: /도로|골목|거리|횡단보도|인도|보도|차도|길가|马路|街|路|人行道|斑马线|道路|通り|道|横断歩道|歩道|路地/u,
  엘리베이터: /엘리베이터|승강기|电梯|升降机|エレベーター|エレベータ/u,
};
function layerLines(sections) {
  return sections.filter((section) => section.name && /^[A-Za-z]/u.test(section.name) && section.name !== "Identity Reference")
    .flatMap((section) => section.lines.flatMap((line) => {
      const match = LAYER_LINE.exec(line);
      return match ? [{ section: section.name, head: match[1].trim(), sentence: unquote(match[2]) }] : [];
    }));
}
function inspectLayerFacts(result, sections) {
  const lines = layerLines(sections);
  const facts = { night: [], noon: [] };
  if (!lines.length) {
    // Two layer headings and not one `token — sentence` line (a hyphen or colon in place of the em dash): the line-based checks read nothing. Edits and Keep-only prompts are not layer prompts.
    const layers = sections.filter((section) => section.name && /^[A-Za-z]/u.test(section.name) && !/^(?:Identity Reference|Keep)$/iu.test(section.name));
    if (result.engine !== "seedream" && layers.length >= 2 && !sections.some((section) => /^Keep$/iu.test(section.name ?? "")) && !/^\s*(?:Edit the attached|Replace only|Use Image \d|Modify only|Change only)\b/iu.test(sections[0].lines.join(" "))) noteUnchecked(result, "layer_line_checks");
    return facts;
  }
  const sources = mixSources();
  if (!sources) noteUnchecked(result, "lexicon_checks");
  const rowsOf = (item, slug) => (sources?.rowsByName.get(mixKey(item.head)) ?? []).filter((row) => row.slug === slug);
  const tagsOf = (item, slug) => { const rows = rowsOf(item, slug); return rows.length ? rows[0].tags.filter((tag) => rows.every((row) => row.tags.includes(tag))) : []; };
  const inLayer = (key) => lines.filter((item) => LAYER_KEY[key].test(item.section));
  const tagged = (key, slug, tag) => inLayer(key).filter((item) => tagsOf(item, slug).includes(tag));
  const english = (key, slug, wanted, unwanted) => inLayer(key).filter((item) => !rowsOf(item, slug).length && wanted.test(item.head) && !unwanted.test(item.head));
  const named = (items) => items.map((item) => `${item.section} ${item.head}`);
  facts.night = named([...tagged("light", "light", "밤 한정"), ...tagged("scene", "scene", "밤 한정")]);
  facts.noon = named([...tagged("light", "light", "한낮 한정"), ...tagged("scene", "scene", "한낮 한정")]);

  const covers = [...tagged("outfit", "outfit", "긴 기장"), ...english("outfit", "outfit", COVERS_HEAD, SHORT_HEAD)].filter((item) => !LEG_SHOWN.test(item.sentence));
  const hose = [...tagged("legwear", "legwear", "스타킹류"), ...english("legwear", "legwear", HOSE_HEAD, NOT_HOSE)].filter((item) => !HOSE_SHOWN.test(item.sentence));
  if (covers.length && hose.length) {
    emit(result, CODE_REGISTRY.legwear, `${covers[0].head} (Outfit) covers the whole leg, yet Legwear writes ${hose[0].head}.`, { hint: "Legwear is left out when trousers or a long skirt cover the legs (image-brief.md §3). Drop the Legwear line, or keep it when a slit, rips or a cropped hem show the leg." });
  }

  const turned = [...tagged("expression", "expression", "몸:등"), ...tagged("pose", "pose", "몸:등")];
  const square = [...tagged("expression", "expression", "몸:정면"), ...tagged("pose", "pose", "몸:정면")];
  const isPose = (item) => LAYER_KEY.pose.test(item.section);
  const clash = turned.find((one) => square.some((other) => isPose(one) !== isPose(other)));
  if (clash) {
    const other = square.find((item) => isPose(item) !== isPose(clash));
    emit(result, CODE_REGISTRY.bodyDir, `${clash.head} (${clash.section}) turns the body away, ${other.head} (${other.section}) faces the camera square on.`, { hint: "The body angle belongs to Pose (image-brief.md §3 slot table): write the Expression line for the face only, or pick the Pose and Expression rows that agree." });
  }

  const first = unquote(sections.find((section) => section.name === null)?.lines.join(" ") ?? "");
  const outside = lines.filter((item) => !LAYER_KEY.pose.test(item.section));
  const unshown = [];
  for (const item of inLayer("pose")) {
    for (const tag of tagsOf(item, "pose")) {
      const kind = /^장소:(.+)$/u.exec(tag)?.[1];
      const words = kind && PLACE_WORDS[kind];
      if (!words) continue;
      const placeBit = PLACE_BIT[kind] ?? 0;
      const seen = (text) => words.test(text) || PLACE_NATIVE[kind].test(text);
      const shown = seen(first) || outside.some((other) => seen(`${other.head} ${other.sentence}`) || (sources?.rowsByName.get(mixKey(other.head)) ?? []).some((row) => (row.pm !== undefined ? (row.pm & placeBit) !== 0 : words.test(row.looks))));
      if (!shown) unshown.push(`${item.head} (${kind})`);
    }
  }
  if (unshown.length) {
    emit(result, CODE_REGISTRY.posePlace, `${unshown.length} Pose row(s) need a place nothing else in the prompt shows: ${[...new Set(unshown)].slice(0, 3).join(" | ")}`, { hint: "Put the place the pose uses (the car, the rail, the stair, the bed) in Scene, or pick a pose that fits the scene." });
  }
  return facts;
}

// image-brief.md §12.2: a token names the thing shown, never a layer or category name. Slot tokens that fixed-lines.md and the look-card frame define (face clear, catchlight, palette, vertical frame, horizontal frame, focus, hands) are allowed. Only the `token — sentence` lines inside a layer are read.
const SLOT_NAMES = new Set(["hair color", "hair colour", "hair", "hairstyle", "makeup", "outfit", "clothing", "clothes", "pose", "expression", "background", "foreground", "scene", "setting", "location", "passersby", "passers-by", "people", "crowd", "road surface", "ground", "floor", "sky", "lighting", "light", "shadow", "shadows", "mood", "atmosphere", "color", "colors", "colour", "camera", "camera angle", "composition", "style", "medium", "nails", "nail", "props", "legwear", "optics"]);
function inspectSlotNames(result, sections) {
  const names = [];
  for (const section of sections) {
    if (!section.name) continue;
    for (const line of section.lines) {
      const token = /^([^—\n]{1,40}?)\s+—\s+\S/u.exec(line)?.[1].trim();
      if (token && SLOT_NAMES.has(token.toLowerCase())) names.push(token);
    }
  }
  if (names.length) emit(result, CODE_REGISTRY.slotName, `${names.length} token(s) name the slot, not the thing shown: ${[...new Set(names)].slice(0, 4).join(" | ")}`, { hint: "Name what is shown: a culture's thing in its own language (黒髪ロング, 商店街), anything else in English (manhole cover, cast shadows)." });
}

// image-brief.md §2: English sentences carry the prompt; original-language words sit only where a lexicon row, a look card, fixed-lines.md or the user put them.
// Only the `token — sentence` lines of layers with English names are read, so a prompt the user asked for in Korean (Korean headings) is skipped. Text matching only: no image output is judged.
const NATIVE_CHAR = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
// A chunk is a run of original-language characters (including attached/infix alphanumeric lexicon codes); Hangul words written with spaces between them count as one chunk.
const NATIVE_CHAR_CLASS = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Hangul}";
const NAT = `[${NATIVE_CHAR_CLASS}]`;
const NAT_BODY = `[${NATIVE_CHAR_CLASS}ー〜・]`;
const NATIVE_PREFIX = `(?:[0-9]+(?:[-/:.][A-Za-z0-9]+)*(?:[A-Za-z]{1,4})?|[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])`;
const NATIVE_SPACE_PREFIX = `(?:[0-9]+:[0-9]+|[A-Z][A-Za-z0-9]*-[0-9]+)`;
const NATIVE_INFIX = `(?:[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])`;
const NATIVE_MODEL_CODE = `[A-Z][A-Za-z0-9]*-?[0-9]+`;
const NATIVE_SPACE_PREFIX_RE = new RegExp(`^${NATIVE_SPACE_PREFIX}[ ]+(?=${NAT})`, "u");
const NATIVE_CHUNK = new RegExp(
  `(?:(?<![A-Za-z0-9])(?:${NATIVE_PREFIX}(?=${NAT})|${NATIVE_SPACE_PREFIX}[ ]+(?=${NAT})))?` +
  `${NAT}(?:${NAT_BODY}|${NATIVE_INFIX}(?=${NAT}))*` +
  `(?:[A-Z0-9]+(?:[-/][A-Z0-9]+)*(?![A-Za-z0-9]))?` +
  `(?:[ ]+(?:(?:${NATIVE_MODEL_CODE}[ ]+)?|${NATIVE_PREFIX}(?=\\p{sc=Hangul}))?\\p{sc=Hangul}+)*`,
  "gu",
);
const LAYER_LINE = /^([^—\n]{1,60}?)\s+—\s+(\S.*)$/u;
const KOREAN_PARTICLES = ["에서는", "에서도", "에서", "으로는", "으로도", "으로", "에는", "에도", "에게", "한테", "로는", "처럼", "까지", "부터", "보다", "마다", "만큼", "조차", "밖에", "이랑", "하고", "이나", "은", "는", "이", "가", "을", "를", "에", "의", "로", "과", "와", "도", "만", "랑", "나"];
const KOREAN_PARTICLES_SORTED_ALT = [...KOREAN_PARTICLES].sort((a, b) => b.length - a.length).join("|");
// Japanese postpositions and the Chinese 的 that follow a word of the lexicon in a sentence (窓辺の, 盘扣的).
const NATIVE_PARTICLES = ["から", "まで", "より", "など", "だけ", "の", "に", "を", "は", "が", "で", "と", "も", "へ", "や", "的"];
const NATIVE_PARTICLE_SET = new Set(NATIVE_PARTICLES);
const HANGUL_ONLY_RE = /^\p{sc=Hangul}+$/u;
const HANGUL_STEM_RE = /^[a-z0-9:/.-]*\p{sc=Hangul}+$/u;
const HANGUL_ANY_RE = /\p{sc=Hangul}/u;
const mixKey = (text) => text.normalize("NFKC").toLowerCase().replace(/[\s\-\u00b7\u30fb]+/gu, "");
const chunksOf = (text) => text.match(NATIVE_CHUNK) ?? [];
// The words left when one trailing particle is cut from a mixKey'd chunk; a Hangul chunk takes the Korean list, any other the Japanese and Chinese one.
// A one-syllable stem takes only the original tails: with 나·랑·처럼 and the rest it would split 사랑 into 사+랑 and 도랑 into 도+랑, and pass them as listed words.
const SHORT_STEM_TAILS = new Set(["에서", "으로", "에는", "은", "는", "이", "가", "을", "를", "에", "의", "로", "과", "와", "도", "만"]);
function particleStems(key) {
  const list = HANGUL_STEM_RE.test(key) ? KOREAN_PARTICLES : NATIVE_PARTICLES;
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const tail = list[i];
    const stemLen = key.length - tail.length;
    if (stemLen > 0 && key.endsWith(tail) && (stemLen > 1 || NATIVE_PARTICLE_SET.has(tail) || SHORT_STEM_TAILS.has(tail))) {
      out.push(key.slice(0, stemLen));
    }
  }
  return out;
}
const mixRoot = resolve(dirname(modulePath), "../references/image");
const CACHE_DIR = resolve(tmpdir(), "mpw-cache-v1");
const CACHE_VERSION = 4;
const EMPTY_TAGS = Object.freeze([]);
const FACT_TAG_RE = /^(?:밤 한정|한낮 한정|긴 기장|스타킹류|몸:(?:등|정면)|장소:.+)$/u;
const mixCache = new Map();
let mixKnown;

function pruneCacheDir(dir = CACHE_DIR, maxFiles = 24) {
  try {
    const names = fs.readdirSync(dir).filter((name) => !name.endsWith(".tmp"));
    if (names.length <= maxFiles) return;
    const entries = [];
    for (let i = 0; i < names.length; i += 1) {
      const full = resolve(dir, names[i]);
      try {
        entries.push({ full, mtimeMs: fs.statSync(full).mtimeMs });
      } catch {}
    }
    if (entries.length <= maxFiles) return;
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const removeCount = entries.length - maxFiles;
    for (let i = 0; i < removeCount; i += 1) {
      try { fs.rmSync(entries[i].full, { force: true }); } catch {}
    }
  } catch {}
}
// Everything an original-language word may come from: lexicon tokens and aliases, the line cells, scene-set slot values and 고정 사실 backticks of the look cards, the original-language columns and line backticks of fixed-lines.md
// (lookCardSource, fixedLinesSource), and the Identity template. The explanation around them (카드의 갈래 고르기·끄는 고정 몫·장면 세트의 이름과 단서, fixed-lines.md's procedure and 입력 용도별 table) is left out, and so are the examples
// in image-brief.md, which must pass on these sources rather than vouch for themselves. If the lexicon or fixed-lines.md cannot be read, the checks that need them stay quiet instead of guessing, and the result's scope.unchecked says so (lexicon_checks).
function mixSources() {
  if (mixKnown === undefined) mixKnown = readMixSources(mixRoot);
  return mixKnown;
}
// What the card and fixed-lines.md hand over as words to copy into a prompt (image-brief.md §2.1 rule 1): the line cells of a card (the 줄 column of a layer table, the Pose and Camera columns of the pair table),
// the slot values of a scene set's 묶음 cell, and the backticked phrases of its 고정 사실 values; in fixed-lines.md the original-language columns of the word, Identity, Finish and shrink-word tables and the backticks of the sections that write lines.
// The explanation around them (갈래 고르기, 끄는 고정 몫, a set's name and 단서 summary, the 입력 용도별 table, the procedure) is not a source.
// A line cell may end with a note after its closing period: when the line applies, where it is borrowed from (수영장 장면일 때, 滤镜 #043).
const NOTE_AFTER_LINE = /(?<=[.。!?])\s+\(.*\)\s*$/u;
const tableCells = (row) => row.split("|").slice(1, -1).map((cell) => cell.trim());
// `skip` holds the names of the look cards' sections (끄는 고정 몫): a span that only points at a card section is not a word to write.
const backticked = (text, skip = new Set()) => [...text.matchAll(/`([^`\n]+)`/gu)].map((match) => match[1]).filter((span) => !span.startsWith("<") && !span.includes("#") && !skip.has(span));
function lookCardSource(text, skip = new Set()) {
  const out = [];
  let section = "";
  let columns = null;
  let afterRow = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) section = line.slice(3);
    if (!line.startsWith("|")) { columns = null; afterRow = false; continue; }
    const cells = tableCells(line);
    if (!afterRow) {
      afterRow = true;
      columns = /^(?:고정 사실)/u.test(section) ? "backtick" : cells.includes("묶음") ? "set" : cells.map((cell, index) => (/^(?:줄|Pose|Camera)$/u.test(cell) ? index : -1)).filter((index) => index >= 0);
      continue;
    }
    if (/^-+$/u.test(cells[0] ?? "")) continue;
    // A scene set's 묶음 cell is `/`-separated slot values the card says to copy whole (image-brief.md §4 rule 4): the pieces that begin with a layer name (Outfit 毛边 denim cutoff shorts). 단서·소품·시간대·의상 summaries and 쌍 notes are not values.
    if (columns === "set") out.push(...(cells[2] ?? "").split(" / ").filter((piece) => /^[A-Z][A-Za-z]+ /u.test(piece)));
    else if (columns === "backtick") out.push(...backticked(cells.slice(1).join(" "), skip));
    else for (const index of columns) if (cells[index]) out.push(cells[index].replace(NOTE_AFTER_LINE, ""));
  }
  return out.join("\n");
}
function fixedLinesSource(text, skip = new Set()) {
  const out = [];
  const sections = new Set(["문장 속 낱말", "Identity Reference", "Hair and makeup", "Light", "Optics", "Camera", "Finish", "압축 낱말"]);
  let keep = false;
  let section = "";
  let afterRow = 2;
  let notes = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) { section = line.slice(3).trim(); keep = sections.has(section); }
    if (!keep) continue;
    if (!line.startsWith("|")) { afterRow = 0; out.push(...backticked(line, skip)); continue; }
    afterRow++;
    // A table's header and separator rows are labels; the first column is the English meaning or the culture's name.
    // A 결과 column holds the generation result in Korean prose, not words to write.
    if (afterRow === 1) notes = tableCells(line).flatMap((cell, index) => cell === "결과" ? [index] : []);
    if (afterRow <= 2) continue;
    out.push(...tableCells(line).filter((cell, index) => index > 0 && !notes.includes(index) && !/같다$/u.test(cell)));
  }
  return out.join("\n");
}
function safeStat(path) {
  try {
    const st = fs.statSync(path);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
}
function mixSignature(resolvedRoot) {
  const fixedSig = safeStat(resolve(resolvedRoot, "fixed-lines.md"));
  if (!fixedSig) return null;
  const lexiconDir = resolve(resolvedRoot, "lexicon");
  const lexiconFiles = fs.readdirSync(lexiconDir).filter((name) => name.endsWith(".md")).sort();
  const looksDir = resolve(resolvedRoot, "looks");
  const lookFiles = fs.existsSync(looksDir) ? fs.readdirSync(looksDir).filter((name) => name.endsWith(".md")).sort() : [];
  const parts = [
    `v=${CACHE_VERSION}`,
    `self=${safeStat(modulePath) ?? "none"}`,
    `ft=${safeStat(findTokensPath) ?? "none"}`,
    `fixed=${fixedSig}`,
    `brief=${safeStat(resolve(resolvedRoot, "image-brief.md")) ?? "none"}`,
  ];
  for (const name of lexiconFiles) parts.push(`lex/${name}=${safeStat(resolve(lexiconDir, name)) ?? "none"}`);
  for (const name of lookFiles) parts.push(`looks/${name}=${safeStat(resolve(looksDir, name)) ?? "none"}`);
  return { sig: parts.join("\n"), lookFiles };
}
function readMixSources(root) {
  try {
    const resolvedRoot = resolve(root);
    const meta = mixSignature(resolvedRoot);
    if (!meta) return null;
    const { sig, lookFiles } = meta;
    const noCache = process.env.MPW_NO_CACHE === "1";
    const cacheKey = createHash("sha256").update(resolvedRoot).digest("hex").slice(0, 16);
    const cacheFile = resolve(CACHE_DIR, `mix-sources-${cacheKey}.v8`);
    if (!noCache) {
      const mem = mixCache.get(resolvedRoot);
      if (mem && mem.sig === sig) return mem.data;
      try {
        const decoded = v8.deserialize(fs.readFileSync(cacheFile));
        if (decoded && decoded.version === CACHE_VERSION && decoded.sig === sig && decoded.data) {
          mixCache.set(resolvedRoot, { sig, data: decoded.data });
          return decoded.data;
        }
      } catch {
        // Silent fallback on cache miss or corrupt/unreadable cache file.
      }
    }
    const known = new Set();
    const seedreamWords = new Set();
    const rowsByToken = new Map();
    const rowsByName = new Map();
    const elsewhereNative = new Set();
    const elsewhereLatin = new Set();
    const ownersByName = new Map();
    const partRows = [];
    const partRowsBySlug = new Map();
    const cultureIntern = new Map();
    for (const layer of loadAll(resolve(resolvedRoot, "lexicon"))) {
      for (const rawRow of layer.rows) {
        const isPart = rawRow.tags.includes("부분");
        const cKey = rawRow.culture.join(",");
        let culture = cultureIntern.get(cKey);
        if (!culture) { culture = rawRow.culture; cultureIntern.set(cKey, culture); }
        const factTags = rawRow.tags.filter((t) => FACT_TAG_RE.test(t));
        const row = {
          slug: layer.slug,
          token: rawRow.token,
          aliases: rawRow.aliases,
          culture,
          tags: factTags.length ? factTags : EMPTY_TAGS,
          pm: computePlaceMask(rawRow.looks),
        };
        if (row.slug === "scene" && rawRow.kind === "place" && !culture.some((c) => /^(?:KR|CN|JP)$/u.test(c))) {
          for (const name of [row.token, ...row.aliases]) {
            if (NATIVE_CHAR.test(name)) {
              if (name.length >= 3) elsewhereNative.add(name);
            } else if (/^[A-Z]|[^\x00-\x7F]/u.test(name) && name.length >= 4) {
              elsewhereLatin.add(name);
            }
          }
        }
        const tokenKey = mixKey(row.token);
        let tokenList = rowsByToken.get(tokenKey);
        if (!tokenList) { tokenList = []; rowsByToken.set(tokenKey, tokenList); }
        tokenList.push(row);
        const isOwnerCandidate = !isPart && (row.slug === "outfit" || row.slug === "scene");
        for (const name of [row.token, ...row.aliases]) {
          const nameKey = mixKey(name);
          known.add(nameKey);
          for (const word of name.split(/[\s\-·・,/()]+/u)) {
            if (NATIVE_CHAR.test(word) && word.length >= 2) seedreamWords.add(mixKey(word));
          }
          let nameList = rowsByName.get(nameKey);
          if (!nameList) { nameList = []; rowsByName.set(nameKey, nameList); }
          nameList.push(row);
          if (isOwnerCandidate) {
            let ownerList = ownersByName.get(nameKey);
            if (!ownerList) { ownerList = []; ownersByName.set(nameKey, ownerList); }
            ownerList.push({ row, slug: layer.slug });
          }
        }
        for (const tag of rawRow.tags) {
          for (const word of tag.split(/[\s\-·・,/()]+/u)) {
            if (NATIVE_CHAR.test(word) && word.length >= 2) seedreamWords.add(mixKey(word));
          }
        }
        if (isPart) {
          const partEntry = {
            slug: layer.slug,
            token: rawRow.token,
            aliases: rawRow.aliases,
            culture,
            firstTag: rawRow.tags[0],
          };
          partRows.push(partEntry);
          let slugParts = partRowsBySlug.get(layer.slug);
          if (!slugParts) { slugParts = []; partRowsBySlug.set(layer.slug, slugParts); }
          slugParts.push(partEntry);
        }
      }
    }
    // A 부분 row's first tag names what it is a part of (고름 → 한복, 박석 → 고궁; layer-lexicon.md). Each outfit or scene row that owns part rows, with the original-language names of its parts
    // (an alias that repeats the owner's own name, 한복 고름, does not count as the part's name).
    const ownersByRow = new Map();
    const partTokensByOwner = new Map();
    for (const partRow of partRows) {
      const candidates = ownersByName.get(mixKey(partRow.firstTag));
      if (!candidates) continue;
      for (const owner of candidates) {
        if (!owner.row.culture.some((c) => partRow.culture.includes(c))) continue;
        const ownKey = mixKey(owner.row.token);
        const names = [partRow.token, ...partRow.aliases.filter((alias) => NATIVE_CHAR.test(alias) && !mixKey(alias).includes(ownKey))];
        let entry = ownersByRow.get(owner.row);
        let seen = partTokensByOwner.get(owner.row);
        if (!entry) {
          const callNames = [owner.row.token, ...owner.row.aliases]
            .filter((name) => (NATIVE_CHAR.test(name) ? mixKey(name).length >= 2 : name.length >= 6))
            .map((name) => ({ name, lower: name.toLowerCase(), key: mixKey(name), isNative: NATIVE_CHAR.test(name) }));
          entry = { slug: owner.slug, callNames, parts: [], others: [] };
          ownersByRow.set(owner.row, entry);
          seen = new Set();
          partTokensByOwner.set(owner.row, seen);
        }
        entry.parts.push({ token: partRow.token, keys: names.map(mixKey) });
        seen.add(partRow.token);
      }
    }
    // A 부분 row's first tag is not always an owner (立领 is tagged 단정함, 障子 전통): any 부분 row of the owner's layer and culture is one of its parts too.
    const owners = new Map();
    for (const [owner, entry] of ownersByRow) {
      const seen = partTokensByOwner.get(owner);
      for (const partRow of partRowsBySlug.get(entry.slug) ?? []) {
        if (!partRow.culture.some((c) => owner.culture.includes(c))) continue;
        if (!seen.has(partRow.token)) {
          const names = [partRow.token, ...partRow.aliases.filter((alias) => NATIVE_CHAR.test(alias))];
          entry.others.push({ token: partRow.token, keys: names.map(mixKey) });
        }
      }
      owners.set({ token: owner.token }, entry);
    }
    // A space-joined chunk (순한 이목구비) also lists each of its words (and numbered Hangul nouns like 2호선 also list 호선).
    const add = (text) => {
      for (const chunk of chunksOf(text)) {
        for (const word of [chunk, ...chunk.split(/\s+/u)]) {
          known.add(mixKey(word));
          const bareHangul = word.replace(/^[0-9]+(?=\p{sc=Hangul}{2,})/u, "");
          if (bareHangul !== word) known.add(mixKey(bareHangul));
        }
      }
    };
    const fixedLines = resolve(resolvedRoot, "fixed-lines.md");
    const looks = resolve(resolvedRoot, "looks");
    const cards = lookFiles.map((name) => fs.readFileSync(resolve(looks, name), "utf8"));
    const cardSections = new Set(cards.flatMap((card) => [...card.matchAll(/^## ([^\n(]+?)\s*(?:\(|$)/gmu)].map((match) => match[1])));
    const fixedText = fs.readFileSync(fixedLines, "utf8");
    add(fixedLinesSource(fixedText, cardSections));
    for (const card of cards) add(lookCardSource(card, cardSections));
    // The Identity Reference template of image-brief.md §5 (얼굴형, 이목구비), which a reference-role line may repeat; not the examples.
    const brief = resolve(resolvedRoot, "image-brief.md");
    if (fs.existsSync(brief)) add(fs.readFileSync(brief, "utf8").split("\n## 5. ")[1]?.match(/```\w*\n([\s\S]*?)```/u)?.[1] ?? "");
    // fixed-lines.md §문장 속 낱말: the Korean and Japanese expression phrases an Expression sentence bends, and the two photo-term columns.
    // The Finish table says which column a prompt uses: its KR and CN tokens mean the KR·CN column, its JP tokens the JP column.
    const phrases = [];
    const jpPhrases = [];
    const photo = { KRCN: new Set(), JP: new Set(), rows: new Set(), compress: new Set() };
    const finish = new Map();
    const rows = (title) => (fixedText.split(`\n${title}`)[1]?.split("\n\n")[1] ?? "").split("\n").slice(2).map((row) => row.split("|").map((cell) => cell.trim()));
    for (const cells of rows("표정 구절")) {
      if (HANGUL_ANY_RE.test(cells[2] ?? "")) phrases.push({ stems: cells[2].split(/\s+/u).map(stemKey), words: cells[2].split(/\s+/u).length });
      if (cells[3]?.length >= 5) jpPhrases.push(cells[3].slice(0, -2));
    }
    for (const cells of rows("사진 용어")) {
      const krcn = cells[2] ? mixKey(cells[2]) : "";
      const jp = cells[3] ? mixKey(cells[3]) : "";
      if (krcn) { photo.KRCN.add(krcn); photo.rows.add(krcn); }
      if (jp) { photo.JP.add(jp); photo.rows.add(jp); }
    }
    // The shrink words are photo terms too; they stay out of KRCN and JP, so mix/culture still ignores the cell they sit in.
    for (const line of (fixedText.split("\n## 압축 낱말")[1]?.split("\n## ")[0] ?? "").split("\n")) {
      const cells = line.split("|").map((cell) => cell.trim());
      if (cells[1] && cells[1] !== "뜻" && !/^-+$/u.test(cells[1])) for (const word of cells.slice(2, 6)) if (word) photo.compress.add(mixKey(word));
    }
    for (const line of (fixedText.split("\n## Finish")[1] ?? "").split("\n")) {
      const cells = line.split("|").map((cell) => cell.trim());
      const group = /^(?:KR|CN)$/u.test(cells[1] ?? "") ? "KRCN" : cells[1] === "JP" ? "JP" : /^(?:US|FR)/u.test(cells[1] ?? "") ? "LATIN" : null;
      if (group) for (const token of cells.slice(2).join(" ").match(/`[^`]+`/gu) ?? []) finish.set(mixKey(token.slice(1, -1)), group);
    }
    const elsewhereNames = { native: [...elsewhereNative], latin: [...elsewhereLatin] };
    const data = { known, seedreamWords, rowsByToken, rowsByName, elsewhereNames, phrases, jpPhrases, photo, finish, owners };
    if (!noCache) {
      mixCache.set(resolvedRoot, { sig, data });
      let tmpFile;
      try {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        tmpFile = `${cacheFile}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`;
        fs.writeFileSync(tmpFile, v8.serialize({ version: CACHE_VERSION, sig, data }));
        fs.renameSync(tmpFile, cacheFile);
        pruneCacheDir(CACHE_DIR, 24);
      } catch {
        if (tmpFile) { try { fs.unlinkSync(tmpFile); } catch {} }
      }
    }
    return data;
  } catch {
    return null;
  }
}

// A Korean word's stem for matching a bent phrase: the particle or verb ending cut and the last syllable's final consonant dropped,
// so 눈꺼풀이 matches 눈꺼풀은, 나른하다 matches 나른한 and 차갑다 matches 차가운 (compared as decomposed jamo).
function stemKey(word) {
  const stem = /(?:하다|한다|진다|간다)$/u.test(word) ? word.slice(0, -2) : /다$/u.test(word) ? word.slice(0, -1) : word.replace(/(?:이|가|은|는)$/u, "");
  return stem.normalize("NFD").replace(/[\u11a8-\u11c2]$/u, "");
}

// An Expression chunk: a spaced Korean phrase carries every word of one or more table phrases, with three scene words at most beside them;
// a single word or a Chinese or Japanese chunk is listed, or bends a table word (two syllables or more) or a Japanese table phrase's ending.
function expressionListed(chunk, sources, heads) {
  if (!/\p{sc=Hangul}/u.test(chunk)) return isListed(chunk, sources.known, heads) || sources.jpPhrases.some((prefix) => chunk.startsWith(prefix));
  const words = chunk.split(/\s+/u).map((word) => word.normalize("NFD"));
  const found = sources.phrases.filter((phrase) => phrase.stems.every((stem) => words.some((word) => word.startsWith(stem))));
  // A spaced phrase a look card hands over whole (a set's Expression value) is listed as it stands.
  if (words.length > 1) return isListed(chunk, sources.known, heads) || (found.length > 0 && words.length <= found.reduce((sum, phrase) => sum + phrase.words, 0) + 3);
  return isListed(chunk, sources.known, heads) || sources.phrases.some((phrase) => phrase.stems.some((stem) => stem.length >= 4 && words[0].startsWith(stem)));
}

// A line head as its words (mixKey'd, split at spaces, hyphens and middle dots), so a chunk matches the head or one or more neighbouring words of it, never a part of one word (코 is not in the head 코트).
const headWords = (head) => head.split(/[\s\-\u00b7\u30fb]+/u).map(mixKey).filter(Boolean);
function buildHeadRunSet(heads) {
  const set = new Set();
  for (const words of heads) {
    for (let from = 0; from < words.length; from += 1) {
      let run = "";
      for (let to = from; to < words.length; to += 1) {
        run += words[to];
        set.add(run);
      }
    }
  }
  return set;
}
const headNames = (heads, key) => (heads instanceof Set
  ? heads.has(key)
  : heads.some((words) => words.some((_, from) => { let run = ""; return words.slice(from).some((word) => (run += word) === key); })));
function isListed(chunk, known, heads) {
  const key = mixKey(chunk);
  if (known.has(key) || headNames(heads, key)) return true;
  // A particle on a listed word or on a word a line head of this prompt already names (마당은, 창살이, 文庫本の, 盘扣的, 窓辺に under a 窓辺 head) is still that word.
  if (particleStems(key).some((stem) => known.has(stem) || headNames(heads, stem))) return true;
  const tail = chunk.replace(NATIVE_SPACE_PREFIX_RE, "");
  return tail !== chunk && isListed(tail, known, heads);
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const ALIAS_PATTERN_CACHE = new Map();
// `particles`: a Hangul alias with one particle glued on (계단은, 마당에서) is still that alias; the one-name check asks for it, the other callers keep the bare word.
function aliasPattern(alias, particles = false) {
  const cacheKey = `${particles ? "1" : "0"}\0${alias}`;
  let re = ALIAS_PATTERN_CACHE.get(cacheKey);
  if (re) return re;
  const body = escapeRegExp(alias);
  if (HANGUL_ANY_RE.test(alias)) {
    const tail = particles ? `(?:${KOREAN_PARTICLES_SORTED_ALT})?` : "";
    re = new RegExp(`(?<!\\p{sc=Hangul})${body}${tail}(?!\\p{sc=Hangul})`, "u");
  } else if (NATIVE_CHAR.test(alias)) {
    re = new RegExp(body, "u");
  } else {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "iu");
  }
  ALIAS_PATTERN_CACHE.set(cacheKey, re);
  return re;
}
const GLOSS_PATTERN_CACHE = new Map();
function glossPattern(alias) {
  let re = GLOSS_PATTERN_CACHE.get(alias);
  if (!re) {
    re = new RegExp(`^(?:(?:use|apply|borrow|add|create)\\s+)?(?:(?:the|a|an)\\s+)?(?:use of (?:the )?)?${escapeRegExp(alias)}(?![\\p{L}\\p{N}])`, "iu");
    GLOSS_PATTERN_CACHE.set(alias, re);
  }
  return re;
}
const LATIN_EXACT_CACHE = new Map();
function latinExactPattern(name) {
  let re = LATIN_EXACT_CACHE.get(name);
  if (!re) {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, "u");
    LATIN_EXACT_CACHE.set(name, re);
  }
  return re;
}
const BARE_HANGUL_CACHE = new Map();
function bareHangulPattern(stem) {
  let re = BARE_HANGUL_CACHE.get(stem);
  if (!re) {
    re = new RegExp(`(?<!\\p{sc=Hangul})${escapeRegExp(stem)}(?:${KOREAN_PARTICLES_SORTED_ALT})?(?!\\p{sc=Hangul})`, "u");
    BARE_HANGUL_CACHE.set(stem, re);
  }
  return re;
}

// Exact copy in quotes (a sign that reads "営業中") is the user's or the photo's text (image-brief.md §6, §12.4), not mixed-in words.
const unquote = (text) => text.replace(/"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/gu, '""');
// A prompt that never writes a Finish layer: the machine contract ceiling (image-brief.md §1) or a drawn, painted or 3D medium in the first line.
const CONTRACT_LIMIT = 2000;
const NOT_PHOTO = /\b(?:illustration|illustrated|anime|manga|cartoon|3d|render(?:ed)?|painting|watercolou?r|drawing|sketch|vector|cgi)\b/iu;
const JP_PLACE = /japan|tokyo|osaka|kyoto|shibuya|shinjuku/iu;
const ASIAN_PLACE_WORDS = "korea|seoul|busan|china|hong kong|kowloon|shanghai|beijing|taipei|japan|tokyo|osaka|kyoto|shibuya|shinjuku|chungking";
const ASIAN_PLACE = new RegExp(`\\b(?:${ASIAN_PLACE_WORDS})\\b`, "iu");
const CUE_GROUP = (text) => { const found = ASIAN_PLACE.exec(text)?.[0]; return found ? (JP_PLACE.test(found) ? "JP" : "KRCN") : null; };

// The culture's column (KRCN or JP) of a prompt with no Finish tokens: the language most of its original-language chunks are in, the line heads and the sentence words together
// (KR·CN column photo-term words are left out; a lexicon row of one culture counts for that culture, otherwise Hangul or Han counts KRCN and kana JP); a lead of fewer than three (one Japanese jacket name in a Paris scene) falls to the place cues of the first line and Scene, and no cue leaves it unread.
function proseCulture(lines, first, scene, sources) {
  const votes = { KRCN: 0, JP: 0 };
  for (const item of lines.filter((entry) => entry.section !== "Finish")) {
    for (const chunk of [...chunksOf(item.head), ...item.chunks]) {
      // A KR·CN column photo term also enters a compressed JP prompt (image-brief.md §2.1 rule 4), so it says nothing about the scene; a JP-column term is never shorter than its row-mates, so it still counts.
      if (sources.photo.KRCN.has(mixKey(chunk))) continue;
      const cultures = new Set((sources.rowsByToken.get(mixKey(chunk)) ?? []).flatMap((row) => row.culture).filter((culture) => /^(?:KR|CN|JP)$/u.test(culture)));
      const group = !cultures.size ? null : cultures.has("JP") ? (cultures.size === 1 ? "JP" : null) : "KRCN";
      votes[group ?? (/[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(chunk) ? "JP" : "KRCN")]++;
    }
  }
  if (Math.abs(votes.KRCN - votes.JP) >= 3) return votes.KRCN > votes.JP ? "KRCN" : "JP";
  return CUE_GROUP(`${first} ${scene}`);
}

// fixed-lines.md §문화권 고르기: a scene that names a place outside KR·CN·JP takes the US or FR Finish row, so English Finish heads are right there. Only a scene-lexicon row of kind place
// with no KR, CN or JP culture counts (an item row or a plain word such as nicely does not), matched as a whole word or phrase of its token or an alias. A name that is a common word (courtyard,
// loft apartment) is left out: a Latin name must start with a capital or carry an accented letter (SoHo, Fifth Avenue, cour intérieure pavée) and is matched with its case (Nice is not nice), a native one needs three characters.
const elsewhere = (text, sources) => {
  for (const name of sources.elsewhereNames?.native ?? []) {
    if (text.includes(name) && aliasPattern(name, true).test(text)) return true;
  }
  for (const name of sources.elsewhereNames?.latin ?? []) {
    if (text.includes(name) && latinExactPattern(name).test(text)) return true;
  }
  return false;
};
// A capitalized word that does not open a sentence or a line (London, Chicago, Louvre, Kodak) may be a place outside KR·CN·JP or a film or a brand: with one in the first line or Scene the East Asian Identity row alone is not trusted.
// A Scene line's head counts from its first word; nationality words do not count.
const capitals = (words) => words.some((word) => /^[A-Z]\p{L}/u.test(word) && !/^(?:East|Asian|Korean|Chinese|Japanese)$/u.test(word.replace(/[^\p{L}]+$/u, "")));
const sentenceCapitals = (text) => text.split(/[.!?]\s+|\s+—\s+/u).some((part) => capitals(part.trim().split(/\s+/u).slice(1)));
const properNoun = (first, sceneParts) => sentenceCapitals(first) || sceneParts.some((line) => { const [head, ...rest] = line.split(/\s+—\s+/u); return rest.length ? capitals(head.split(/\s+/u)) || sentenceCapitals(rest.join(" — ")) : sentenceCapitals(line); });

// A 부분 row's owner (한복, 고궁) called at a line head or in the first line, but none of its parts named in the original language anywhere in the prompt: the parts were written out in English.
// The clothes' parts are read only when the prompt has an Outfit layer, so a face close-up that shows no sleeve or ribbon is not asked for one (image-brief.md §2.1).
function inspectParts(result, sections, lines, first, instruction, sources) {
  const text = mixKey(unquote(instruction));
  const sectionNames = new Set(sections.map((section) => section.name));
  const headKeys = lines.filter((item) => item.section !== "Finish").map((item) => mixKey(item.head));
  const firstLower = first.toLowerCase();
  let shown = 0;
  for (const [row, { slug, callNames, parts, others }] of sources.owners) {
    if (shown >= 2 || !sectionNames.has(slug === "outfit" ? "Outfit" : "Scene")) continue;
    const names = callNames ?? [row.token, ...row.aliases].filter((name) => (NATIVE_CHAR.test(name) ? mixKey(name).length >= 2 : name.length >= 6)).map((name) => ({ name, lower: name.toLowerCase(), key: mixKey(name), isNative: NATIVE_CHAR.test(name) }));
    const called = names.some(({ name, lower, key, isNative }) => headKeys.some((hk) => hk.includes(key)) || ((isNative ? first.includes(name) : firstLower.includes(lower)) && aliasPattern(name).test(first)));
    if (!called || [...parts, ...others].some((part) => (part.keys ?? part.names.map(mixKey)).some((key) => text.includes(key)))) continue;
    shown++;
    emit(result, CODE_REGISTRY.mixThin, `The prompt barely mixes languages: ${row.token} is called, but none of its part names is written in the original language (${[...parts, ...others].slice(0, 6).map((part) => part.token).join(" | ")}).`, { hint: "Call the parts the frame shows by these names inside the English sentence (find_tokens prints them under 문장 속 낱말) instead of describing them in English; leave out a part the frame does not show (image-brief.md §2.1)." });
  }
}

const MIX_ALPHA_RE = /^[A-Za-z]/u;
const MIX_NATIVE_CHAR_G_RE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu;
const MIX_LATIN_CHAR_G_RE = /[A-Za-z]/gu;
const MIX_EXPR_STYLE_RE = /^(?:Expression|Style)$/u;
const MIX_OPENER_RE = /:|,\s| of /u;
const MIX_WHOLE_FRAME_RE = /^The whole frame reads as\b/u;
const MIX_GLOSS_ALIAS_RE = /^[a-z][a-z -]*$/iu;
const MIX_FRENCH_SCENE_RE = /\b(?:paris|seine|france|french|lyon|marseille|provence|montmartre)\b/iu;
const MIX_OPTICS_CAMERA_RE = /^(?:Optics|Camera)$/u;
const MIX_EXPRESSION_RE = /^Expression$/u;
const MIX_PAREN_LATIN_CJK_RE = /([A-Za-z][A-Za-z0-9' -]{1,48}?)\s*\(\s*([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}][^()\n]{0,24}?)\s*\)/gu;
const MIX_PAREN_CJK_LATIN_RE = /([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}][\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\s·・-]{0,20}?)\s*\(\s*([A-Za-z][A-Za-z0-9' -]{1,48}?)\s*\)/gu;
const TAIL_ALIAS_CACHE = new Map();
function tailAliasPattern(alias) {
  let re = TAIL_ALIAS_CACHE.get(alias);
  if (!re) {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(alias)}$`, "iu");
    TAIL_ALIAS_CACHE.set(alias, re);
  }
  return re;
}

function inspectMix(result, instruction) {
  const sections = layerSections(instruction).filter((section) => section.name === null || MIX_ALPHA_RE.test(section.name));
  const lines = sections.filter((section) => section.name && section.name !== "Identity Reference")
    .flatMap((section) => section.lines.flatMap((line) => {
      const match = LAYER_LINE.exec(line);
      return match ? [{ section: section.name, head: match[1].trim(), sentence: unquote(match[2]), line }] : [];
    }));
  if (!lines.length) return;
  const count = (text, pattern) => (text.match(pattern) ?? []).length;
  const crowded = [];
  const frameless = [];
  // Line-head tokens are not counted: only the original-language chunks inside the sentences (image-brief.md §2.1 rule 4).
  const chunkWordCount = (chunk) => chunk.replace(NATIVE_SPACE_PREFIX_RE, "").split(/\s+/u).filter(Boolean).length;
  for (const item of lines) {
    item.chunks = chunksOf(item.sentence);
    // A spaced phrase of three or more words goes only in Expression and Style, one a line.
    const phrases = item.chunks.filter((chunk) => chunkWordCount(chunk) >= 3).length;
    if (phrases > (MIX_EXPR_STYLE_RE.test(item.section) ? 1 : 0)) crowded.push(item);
    const native = count(item.sentence, MIX_NATIVE_CHAR_G_RE);
    if (native >= 6 && native > count(item.sentence, MIX_LATIN_CHAR_G_RE)) frameless.push(item);
  }
  const shown = (items) => items.slice(0, 3).map((item) => item.head).join(" | ");
  if (crowded.length || frameless.length) {
    const found = [...new Set([...crowded, ...frameless])];
    emit(result, CODE_REGISTRY.mixLine, `${found.length} layer line(s) mix too much original language: ${shown(found)}`, { hint: "Keep the sentence English and use original-language words only where §2 puts them: with an English frame around them, and a spaced phrase only in Expression and Style, one a line." });
  }
  const sources = mixSources();
  if (!sources) return;
  const heads = buildHeadRunSet(lines.map((item) => headWords(item.head)));
  const first = unquote(sections.find((section) => section.name === null)?.lines.join(" ") ?? "");
  const long = (chunk) => chunkWordCount(chunk) >= 3;
  // Expression sentences bend the table phrases (particles, endings, a few scene words), so they are read against the phrases themselves.
  const offTable = lines.filter((item) => item.section === "Expression").flatMap((item) => item.chunks)
    .filter((chunk) => !expressionListed(chunk, sources, heads));
  const unlisted = [
    // Line heads are not read: a head may be an original-language name the writer is sure of even without a lexicon row (image-brief.md §2.1 rule 1).
    ...lines.flatMap((item) => (item.section === "Expression" ? [] : item.chunks)),
    ...chunksOf(first),
  ].filter((chunk) => !isListed(chunk, sources.known, heads));
  // Other long phrases are the one Style phrase a line allows, or already a mix/line warning.
  const missing = [...new Set([...unlisted.filter((chunk) => !long(chunk)), ...offTable])];
  if (missing.length) {
    emit(result, CODE_REGISTRY.mixUnlisted, `${missing.length} original-language word(s) not in the lexicon, a look card or fixed-lines.md: ${missing.slice(0, 5).join(" | ")}`, { evidence: missing.slice(0, 5), hint: "Take original-language words only from the lexicon, a look card or fixed-lines.md, or the user's own words; write anything else in English (image-brief.md §2)." });
  }
  // What the one-name check reads: layer sentences and the scene part of the first line. Layer headings, the Identity paragraph (a fixed formula), the first line's medium or look-card
  // phrase (up to its first colon, comma or " of ") and the Finish closer that calls that medium again name no thing in the scene (image-brief.md §1, fixed-lines.md Finish).
  const opener = MIX_OPENER_RE.exec(first);
  const named = [{ line: null, text: opener ? first.slice(opener.index) : first }, ...sections.filter((section) => section.name && section.name !== "Identity Reference")
    .flatMap((section) => section.lines.map((line) => ({ line, text: unquote(LAYER_LINE.exec(line)?.[2] ?? line) })))
    .filter((entry) => !MIX_WHOLE_FRAME_RE.test(entry.text))];
  const renamed = [];
  for (const item of lines) {
    const rows = sources.rowsByToken.get(mixKey(item.head)) ?? [];
    if (!rows.length) continue;
    const outside = named.filter((entry) => entry.line !== item.line).map((entry) => entry.text).join("\n");
    const outsideLower = outside.toLowerCase();
    const own = mixKey(item.head);
    for (const alias of new Set(rows.flatMap((row) => row.aliases))) {
      const key = mixKey(alias);
      const latin = !NATIVE_CHAR.test(alias);
      if (key.length < 2 || (latin && alias.split(/\s+/u).length < 2 && alias.length < 7) || own.includes(key) || key.includes(own)) continue;
      const gloss = latin && NATIVE_CHAR.test(item.head) && item.section !== "Finish" &&
        MIX_GLOSS_ALIAS_RE.test(alias) &&
        glossPattern(alias).test(item.sentence.trim());
      if (gloss || ((latin ? outsideLower.includes(alias.toLowerCase()) : outside.includes(alias)) && aliasPattern(alias, true).test(outside))) renamed.push(`${item.head} / ${alias}`);
    }
  }
  // Parenthetical English-CJK gloss duplication: "sleek low bun (로우번)" or "로우번 (low bun)" when the English phrase is a known alias of that row.
  for (const entry of named) {
    for (const match of entry.text.matchAll(MIX_PAREN_LATIN_CJK_RE)) {
      const latinPart = match[1].trim();
      const nativePart = match[2].trim();
      const rows = sources.rowsByName.get(mixKey(nativePart)) ?? [];
      for (const alias of new Set(rows.flatMap((row) => [row.token, ...row.aliases]))) {
        if (NATIVE_CHAR.test(alias) || alias.length < 4) continue;
        if (tailAliasPattern(alias).test(latinPart)) {
          renamed.push(`${nativePart} / ${alias}`);
          break;
        }
      }
    }
    for (const match of entry.text.matchAll(MIX_PAREN_CJK_LATIN_RE)) {
      const nativePart = match[1].trim();
      const latinPart = match[2].trim();
      const rows = sources.rowsByName.get(mixKey(nativePart)) ?? [];
      for (const alias of new Set(rows.flatMap((row) => [row.token, ...row.aliases]))) {
        if (NATIVE_CHAR.test(alias) || alias.length < 4) continue;
        if (aliasPattern(alias).test(latinPart)) {
          renamed.push(`${nativePart} / ${alias}`);
          break;
        }
      }
    }
  }
  if (renamed.length) {
    emit(result, CODE_REGISTRY.mixRenamed, `One thing is called by two names: ${[...new Set(renamed)].slice(0, 3).join(" | ")}`, { hint: "Keep the original-language name. Replace its English gloss with what is visible: position, extent, surface or light (image-brief.md §2.1)." });
  }
  inspectParts(result, sections, lines, first, instruction, sources);
  const groups = new Set(lines.filter((item) => item.section === "Finish").map((item) => sources.finish.get(mixKey(item.head))).filter(Boolean));
  const finishLines = lines.filter((item) => item.section === "Finish");
  const person = sections.some((section) => section.name === "Identity Reference");
  const sceneLines = sections.filter((section) => section.name === "Scene").flatMap((section) => section.lines).join(" ");
  const hasCjkFinish = [...groups].some((g) => g !== "LATIN");
  const isPhotoPrompt = !NOT_PHOTO.test(first);
  // Person photos always mix KR/CN/JP with English regardless of scene culture; Finish heads that are only US·FR English warn once.
  if (person && groups.size === 1 && groups.has("LATIN") && isPhotoPrompt) {
    emit(result, CODE_REGISTRY.mixCulture, "The Finish line heads use only the US·FR English row in a person photo prompt.", { hint: "Use KR, CN or JP Finish tokens from fixed-lines.md ## Finish so the prompt stays in the KR/CN/JP+English mix (image-brief.md §2.1)." });
  }
  // Finish heads that are slot names (closer, realism, anti-cg) instead of the culture row's tokens: the prompt was written without the fixed-lines.md rows at all.
  if (person && finishLines.length && !groups.size) {
    emit(result, CODE_REGISTRY.mixThin, `The prompt barely mixes languages: the Finish line heads (${finishLines.slice(0, 3).map((item) => item.head).join(" | ")}) are not the culture row's tokens.`, { hint: "Use KR, CN or JP Finish tokens from fixed-lines.md ## Finish and mix original-language tokens freely across layers (image-brief.md §2.1)." });
  }
  // image-brief.md §3: a photo always ends in Finish; only a machine contract (2,000 characters, so the layers are trimmed, §1) or a drawn or 3D medium leaves it out.
  const photo = sections.some((section) => MIX_OPTICS_CAMERA_RE.test(section.name ?? "")) && isPhotoPrompt;
  if (person && photo && !sections.some((section) => section.name === "Finish") && result.surface !== "s1" && result.length.codepoints > CONTRACT_LIMIT) {
    emit(result, CODE_REGISTRY.mixThin, "A person photo prompt has no Finish layer, so its closer, realism and anti-cg line heads are missing.", { hint: "End with ## Finish using KR, CN or JP tokens from fixed-lines.md ## Finish, unless the contract limit or a drawn or 3D medium leaves it out (image-brief.md §3)." });
  }
  // French-only lexicon line heads are flagged when used in a KR/CN/JP mixed prompt that is not a French scene.
  const unquotedInstruction = unquote(instruction);
  const scripts = cjkScripts(unquotedInstruction);
  const nonIdentityText = [
    first,
    ...sections.filter((section) => section.name && section.name !== "Identity Reference")
      .flatMap((section) => section.lines.map((line) => unquote(line))),
  ].join("\n");
  if ((hasCjkFinish || scripts.length > 0) && !MIX_FRENCH_SCENE_RE.test(`${first} ${sceneLines}`)) {
    const french = lines.filter((item) => item.section !== "Finish").map((item) => item.head)
      .filter((head) => { const rows = sources.rowsByToken.get(mixKey(head)) ?? []; return rows.length && rows.every((row) => row.culture.length === 1 && row.culture[0] === "FR"); });
    if (french.length) emit(result, CODE_REGISTRY.mixCulture, `French tokens in a non-French mixed prompt: ${[...new Set(french)].slice(0, 5).join(" | ")}`, { hint: "French-only tokens go in French scenes; pick KR, CN or JP tokens freely for general mixing (image-brief.md §2.1)." });
  }
  // Free KR/CN/JP+English mixing check (regardless of scene culture):
  // - At least 65% of non-Finish line heads must be original-language tokens (when body has >= 8 lines).
  // - At least 50% of non-Finish line descriptions must carry original-language words (when body has >= 8 lines).
  // - All three KR/CN/JP scripts (Hangul, Han, Kana) must appear in full prompts outside Identity Reference (body >= 8; >= 2 in compact snippets).
  // - Optics/Camera must carry a photo term and Expression must carry an expression word.
  if (person && isPhotoPrompt) {
    const body = lines.filter((item) => item.section !== "Finish");
    const bodyScripts = body.length > 0 ? cjkScripts(nonIdentityText) : scripts;
    const nativeHeads = body.filter((item) => NATIVE_CHAR.test(item.head)).length;
    const nativeSentences = body.filter((item) => item.chunks.length > 0).length;
    const inSection = (pattern) => body.filter((item) => pattern.test(item.section));
    const optics = inSection(MIX_OPTICS_CAMERA_RE);
    const expression = inSection(MIX_EXPRESSION_RE);
    const minScripts = body.length >= 8 ? 3 : 2;
    const thin = [];
    if (body.length >= 8 && nativeHeads * 100 < body.length * 65) thin.push(`${nativeHeads} of ${body.length} line heads are original-language tokens (under 65%)`);
    if (body.length >= 8 && nativeSentences * 2 < body.length) thin.push(`${nativeSentences} of ${body.length} line descriptions carry original-language words (under 50%)`);
    if (bodyScripts.length < minScripts) thin.push(`only ${bodyScripts.length} KR/CN/JP script(s) used (${bodyScripts.join(", ") || "none"}; need ${minScripts === 3 ? "all 3 of" : "at least 2 of"} Hangul/Han/Kana)`);
    if (optics.length && !optics.some((item) => item.chunks.some((chunk) => sources.photo.rows.has(mixKey(chunk)) || sources.photo.compress.has(mixKey(chunk))) || sources.photo.rows.has(mixKey(item.head)) || sources.photo.compress.has(mixKey(item.head)))) thin.push("no photo term in Optics or Camera");
    if (expression.length && !expression.some((item) => item.chunks.length || NATIVE_CHAR.test(item.head))) thin.push("no expression word in Expression");
    if (thin.length) emit(result, CODE_REGISTRY.mixThin, `The prompt barely mixes languages: ${thin.join("; ")}.`, { hint: "Keep English as the sentence frame and freely choose the most accurate KR, CN or JP tokens at line heads (>=65%) and inside line descriptions (>=50%) with Hangul + Han + Kana, plus photo terms in Optics/Camera and expression words in Expression (image-brief.md §2.1)." });
  }
}

const SCRIPT_HANGUL = /\p{Script=Hangul}/u;
const SCRIPT_HAN = /\p{Script=Han}/u;
const SCRIPT_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
function cjkScripts(text) {
  const found = [];
  if (SCRIPT_HANGUL.test(text)) found.push("Hangul");
  if (SCRIPT_HAN.test(text)) found.push("Han");
  if (SCRIPT_KANA.test(text)) found.push("Kana");
  return found;
}

// engine-levers.md §3 keeps original-language names inside the English sentences of these engines' paragraphs (Nano Banana's cell limits them, so it is not read).
// Regardless of scene culture, a person photo must keep all 3 KR/CN/JP scripts plus >=20 original-language words on >=200-word Seedream prompts (scaling down to 10 below 200 words, measured on the body after stripping the reference-keep sentence) and >=10 words on Midjourney/Soul (single-language Chinese prompts start with Han and are skipped).
// The two Keep forms end on their fixed tail "from it", so a clause missing its period does not swallow the next sentence (and the leak in it).
const SEEDREAM_REF_SENTENCE_RE = /(?:Keep\s+参考人物[^.?!。\n]*?\bfrom it\b[.?!。]?|Keep the attached reference person's own face[^.?!。\n]*?\bfrom it\b[.?!。]?|Use Image \d+ only for[^.?!。\n]*[.?!。]?|保留所附参考人物原本的脸型[^。?!\n]*[。?!]?)/iu;
const SEEDREAM_REF_SENTENCE_G_RE = new RegExp(SEEDREAM_REF_SENTENCE_RE.source, "giu");
const SEEDREAM_REF_FACE_ONLY_RE = /(?:Keep\s+参考人物の顔・肤色・年龄\s+as-is\s*\(原貌、无美颜\);\s*take\s+no\s+体型・服装・髪型・背景・姿势・光\s+from\s+it\.?|Keep\s+参考人物[^.?!。\n]*?\btake\s+no\s+[^.?!。\n]*?体型[^.?!。\n]*?\bfrom\s+it\b[.?!。]?)/iu;
const SEEDREAM_REF_FACE_ONLY_G_RE = new RegExp(SEEDREAM_REF_FACE_ONLY_RE.source, "giu");
// One identity clause per prompt, and one "Use Image N" clause per image: Use Image 1 plus Use Image 2 is two references, not a duplicate.
function repeatsRefClause(text) {
  const keys = (text.match(SEEDREAM_REF_SENTENCE_G_RE) ?? []).map((clause) => /^Use Image (\d+)/iu.exec(clause)?.[1] ?? "identity");
  return new Set(keys).size < keys.length;
}
const MIX_ENGINES = new Set(["seedream", "midjourney", "soul"]);
const PERSON_WORD = /\b(?:wom[ae]n|m[ae]n|girls?|boys?|persons?|people|models?|students?|lad(?:y|ies)|she|he|her|his)\b/iu;
const SEEDREAM_REF_PREFIX_G_RE = /\bKeep\s+参考人物(?:の顔(?:立ち|形)?)?/giu;
const SEEDREAM_LOWERED_HEAD_G_RE = /(?:^|[.!?]\s+)(?:With|For|In)\s+([^,.;!?\n]{1,36}),/gu;
const SEEDREAM_PART_OWNERS = new Set(["한복", "旗袍", "고궁", "한옥", "和室"]);
function seedreamChunkListed(chunk, sources, loweredHeads) {
  if (isListed(chunk, sources.known, loweredHeads) || expressionListed(chunk, sources, loweredHeads)) return true;
  if (sources.seedreamWords && isListed(chunk, sources.seedreamWords, loweredHeads)) return true;
  const words = chunk.replace(NATIVE_SPACE_PREFIX_RE, "").split(/\s+/u).filter(Boolean);
  if (words.length >= 2 && words.every((w) => isListed(w, sources.known, loweredHeads) || (sources.seedreamWords && isListed(w, sources.seedreamWords, loweredHeads)))) return true;
  return false;
}
function inspectSeedreamUnlistedAndParts(result, mixBody, chunks, sourceText) {
  if (!chunks.length) return;
  const sources = mixSources();
  if (!sources) return;
  const headList = [...mixBody.matchAll(SEEDREAM_LOWERED_HEAD_G_RE)].map((m) => headWords(m[1].trim()));
  if (typeof sourceText === "string" && sourceText.trim()) {
    for (const section of layerSections(unquote(sourceText))) {
      if (!section.name || section.name === "Identity Reference" || section.name === "Finish") continue;
      for (const line of section.lines) {
        const m = LAYER_LINE.exec(line);
        if (m) headList.push(headWords(m[1].trim()));
      }
    }
  }
  const loweredHeads = buildHeadRunSet(headList);
  const chunkWordCount = (chunk) => chunk.replace(NATIVE_SPACE_PREFIX_RE, "").split(/\s+/u).filter(Boolean).length;
  const unlisted = [...new Set(chunks.filter((chunk) =>
    chunkWordCount(chunk) < 3 && !seedreamChunkListed(chunk, sources, loweredHeads)))];
  if (unlisted.length) {
    emit(result, CODE_REGISTRY.mixUnlisted, `${unlisted.length} original-language word(s) not in the lexicon, a look card or fixed-lines.md: ${unlisted.slice(0, 5).join(" | ")}`, { evidence: unlisted.slice(0, 5), hint: "Take original-language words only from the lexicon, a look card or fixed-lines.md, or the user's own words; write anything else in English (image-brief.md §2)." });
  }
  const bodyKey = mixKey(mixBody);
  let shown = 0;
  for (const [row, { parts, others }] of sources.owners) {
    if (shown >= 2 || !SEEDREAM_PART_OWNERS.has(row.token)) continue;
    if (!bodyKey.includes(mixKey(row.token))) continue;
    if ([...parts, ...others].some((part) => (part.keys ?? part.names.map(mixKey)).some((key) => bodyKey.includes(key)))) continue;
    shown++;
    emit(result, CODE_REGISTRY.mixThin, `The prompt barely mixes languages: ${row.token} is called, but none of its part names is written in the original language (${[...parts, ...others].slice(0, 6).map((part) => part.token).join(" | ")}).`, { hint: "Call the parts the frame shows by these names inside the English sentence (find_tokens prints them under 문장 속 낱말) instead of describing them in English; leave out a part the frame does not show (image-brief.md §2.1)." });
  }
}
function inspectEngineMix(result, instruction, sourceText) {
  const firstSentence = instruction.trim().split(/[.!?\n]/u)[0] ?? "";
  if (!MIX_ENGINES.has(result.engine) || !PERSON_WORD.test(instruction) || NOT_PHOTO.test(firstSentence) || /^\p{Script=Han}/u.test(instruction.trim())) return;
  const cleaned = unquote(instruction);
  const body = result.engine === "seedream"
    ? cleaned.replace(SEEDREAM_REF_FACE_ONLY_G_RE, " ").replace(SEEDREAM_REF_SENTENCE_G_RE, " ").replace(SEEDREAM_REF_PREFIX_G_RE, " ")
    : cleaned;
  const chunks = chunksOf(body);
  // chunksOf merges spaced Hangul into one chunk, so the floor counts English tokens plus chunks, not raw whitespace tokens.
  const units = body.split(/\s+/u).filter((token) => token && !NATIVE_CHAR.test(token)).length + chunks.length;
  const minChunks = result.engine === "seedream" ? Math.min(20, Math.max(10, Math.ceil(units / 10))) : 10;
  const uniqueChunks = new Set(chunks.map(mixKey)).size;
  const minUnique = Math.max(6, Math.ceil(minChunks * 0.55));
  const scripts = cjkScripts(body);
  const reasons = [];
  if (chunks.length < minChunks) reasons.push(`${chunks.length} original-language word(s) (fewer than ${minChunks})`);
  if (uniqueChunks < minUnique) reasons.push(`only ${uniqueChunks} distinct original-language word(s) (fewer than ${minUnique})`);
  if (scripts.length < 3) reasons.push(`only ${scripts.length} KR/CN/JP script(s) (${scripts.join(", ") || "none"}; need all 3 of Hangul/Han/Kana)`);
  if (reasons.length) {
    const hint = result.engine === "seedream"
      ? "Keep the English sentence frame and mix KR, CN and JP names, expression words, photo terms and texture/light words freely in the scene body (at least 20 words for >=200-word Seedream prompts, scaling proportionally down to 10 below 200 words, plus all 3 scripts) instead of flattening to English (engine-levers.md §3, image-brief.md §2.1)."
      : "Keep the English sentence frame and mix KR, CN and JP names, expression words, photo terms and texture/light words freely (at least 10 words and all 3 scripts) instead of flattening to English (engine-levers.md §3, image-brief.md §2.1).";
    emit(result, CODE_REGISTRY.mixThin, `The prompt barely mixes languages in a ${result.engine} person photo prompt: ${reasons.join("; ")}.`, { hint });
  }
  if (result.engine === "seedream") inspectSeedreamUnlistedAndParts(result, body, chunks, sourceText);
}

// engine-levers.md §3 ("펴는 것은 모양이지 원어가 아니다") and §4 step 3: the flattened prompt keeps the original-language names of the layer prompt it was made from.
// --source gives that layer prompt. Its line-head tokens and its sentence words in Han, kana or Hangul must still be in the checked prompt (the Identity and Finish layers are left out: the engine's
// own cells replace their wording). A name that is gone, or whose row's other alias is written instead (文庫本 became paperback), is the flattening this rule exists to stop.
// Midjourney and Soul cut each layer to one phrase, so only line heads are read there and a layer counts as dropped only when none of its names is left. Nano Banana's cell lets its prompt gloss original-language words, so it is not read (scope.unchecked says so).
// A sentence cut for length leaves its names out too: the hint says so, and the finding is a warning.
const DROPPED_ENGINES = new Set(["seedream", "midjourney", "soul"]);
const KEPT_STEM = 4;
function sourceNames(sourceText, headsOnly) {
  const names = new Map();
  let layer = null;
  const add = (text) => {
    const key = mixKey(text);
    if (key && !names.has(key)) names.set(key, { text: text.trim(), layer });
  };
  for (const section of layerSections(unquote(sourceText))) {
    if (section.name !== null && (!/^[A-Za-z]/u.test(section.name) || /^(?:Finish|Identity Reference)$/u.test(section.name))) continue;
    layer = section.name;
    for (const line of section.lines) {
      const match = section.name === null ? null : LAYER_LINE.exec(line);
      if (match && NATIVE_CHAR.test(match[1])) add(match[1]);
      if (!headsOnly) for (const chunk of chunksOf(match ? match[2] : line)) add(chunk);
    }
  }
  return names;
}
// A Hangul word's stem in the target ("마당이" for 마당은); a spaced phrase counts when half of its words are there (a bent expression phrase).
function nameKept(name, targetKey, targetJamo, target) {
  const key = mixKey(name);
  if (targetKey.includes(key)) return true;
  // A name that only changed its particle (窓の written 窓, 文庫本を written 文庫本の) is still there.
  if (!HANGUL_ANY_RE.test(name)) return particleStems(key).some((stem) => targetKey.includes(stem));
  const words = name.split(/\s+/u);
  // A short Hangul stem (눈은 → 눈이) is read only as a whole word with or without a particle, so 눈빛 does not keep 눈.
  const bare = (word) => [word, ...particleStems(mixKey(word))].some((stem) => bareHangulPattern(stem).test(target));
  const found = words.filter((word) => { const stem = stemKey(word); return (stem.length >= KEPT_STEM && targetJamo.includes(stem)) || bare(word); }).length;
  return found > 0 && found * 2 >= words.length;
}
function inspectDropped(result, instruction, sourceText) {
  if (result.engine === "nano-banana") result.scope.unchecked.push("source_original_language_names");
  if (!DROPPED_ENGINES.has(result.engine)) return;
  const names = sourceNames(sourceText, result.engine !== "seedream");
  if (!names.size) return;
  const target = unquote(instruction);
  const targetKey = mixKey(target);
  const targetJamo = target.normalize("NFD");
  const missingEntries = [];
  for (const [key, { text }] of names) {
    if (!nameKept(text, targetKey, targetJamo, target)) missingEntries.push([key, text]);
  }
  if (!missingEntries.length) return;
  const sources = mixSources();
  const missing = [];
  const renamed = [];
  for (const [key, text] of missingEntries) {
    missing.push(text);
    const other = [...new Set((sources?.rowsByName.get(key) ?? []).flatMap((row) => [row.token, ...row.aliases]))]
      .filter((alias) => mixKey(alias) !== key && !mixKey(alias).includes(key) && !key.includes(mixKey(alias)) && mixKey(alias).length >= 2 && (NATIVE_CHAR.test(alias) || alias.split(/\s+/u).length >= 2 || alias.length >= 7))
      .find((alias) => aliasPattern(alias).test(target));
    if (other) renamed.push(`${text} → ${other}`);
  }
  const note = renamed.length ? ` (written under another name: ${renamed.slice(0, 3).join(" | ")})` : "";
  if (result.engine === "seedream") {
    evidence(result, CODE_REGISTRY.mixDropped, missing,
      `${missing.length} of ${names.size} original-language names of the layer prompt are not in this seedream prompt${note}`,
      "Flattening drops the line heads and the layer headings, not the names: call the thing by its original-language name inside the English sentence (engine-levers.md §3). A name left out only because a second sentence was cut for length can stay out.");
    return;
  }
  const byLayer = new Map();
  for (const { text, layer } of names.values()) {
    let arr = byLayer.get(layer);
    if (!arr) { arr = []; byLayer.set(layer, arr); }
    arr.push(text);
  }
  const lost = [...byLayer].filter(([, texts]) => texts.every((text) => missing.includes(text)));
  if (!lost.length) return;
  evidence(result, CODE_REGISTRY.mixDropped, lost.flatMap(([, texts]) => texts.slice(0, 1)),
    `${lost.length} of ${byLayer.size} layers of the layer prompt keep none of their original-language names in this ${result.engine} prompt${note}`,
    "This engine cuts each layer to one phrase, so keeping one name of a layer in its phrase is enough: use the original-language name there, not an English word for it (engine-levers.md §3).");
}

// engine-levers.md §5: the cells that say "do not write this" for one engine. Text matching only.
const LAYER_ENGINES = new Set(["seedream", "nano-banana", "soul", "midjourney"]);
const ENG_SEEDREAM_HEADING_RE = /(?:^|\s)#{2,3}[ \t]+\S/u;
const ENG_SEEDREAM_LEGACY_ID_RE = /\b(?:Primary rule\s*\(\s*when an image is attached\s*\)|Fallback\s*\(\s*only if no image is attached\s*\))\s*:/iu;
const ENG_WORD_HEAD_RE = /^[a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*){0,2}$/u;
const ENG_FLAGS_RE = /(?<![\p{L}\p{N}_-])--(?:ar|no|oref|ow|sref|style|raw|stylize|q|v)(?![\p{L}\p{N}_-])|\bAR\s+\d{1,2}:\d{1,2}\b/giu;
const ENG_MJ_NO_RE = /--no\s[^\n]*?(?=\s--[a-z]|$)/gimu;
const ENG_BAN_RE = /\b(?:never|not|no)\s+(?:an?\s+)?(?:illustration|anime|cartoon|3d\s+render|cgi)\b/giu;
const ENG_SOUL_BRAND_RE = /\b(?:kodak|kodachrome|portra|ektachrome|ektar|fujifilm|fuji\s+(?:superia|velvia|provia|pro)|cinestill|vision3|ilford|tri-x|agfa|lomography)(?![a-z])/giu;

function inspectEngine(result, instruction, sections) {
  const engine = result.engine;
  if (!LAYER_ENGINES.has(engine)) return;
  const hint = "engine-levers.md §4 flattens a GPT Image layer prompt into this engine's form.";
  const headed = sections.filter((section) => section.name);
  if (engine === "seedream") {
    if (headed.length >= 1 || ENG_SEEDREAM_HEADING_RE.test(instruction)) {
      emit(result, CODE_REGISTRY.engineLayers, "Markdown heading (## / ###) found in a seedream prompt; Seedream must be a single paragraph.", { hint: "Remove all ##/### headings and 토큰 — labels and join sentences into one paragraph with spaces (engine-levers.md §3)." });
    } else if (ENG_SEEDREAM_LEGACY_ID_RE.test(instruction)) {
      emit(result, CODE_REGISTRY.engineLayers, "Legacy Primary rule/Fallback identity block in a seedream prompt; replace with the compressed 1-sentence identity clause once right after the medium sentence (engine-levers.md §5).", { hint: "Use: Keep 参考人物の顔・肤色・年龄・体型 as-is (原貌、无美颜); take no 服装・髪型・背景・姿势・光 from it." });
    } else if (repeatsRefClause(instruction)) {
      emit(result, CODE_REGISTRY.engineLayers, "Reference identity sentence appears multiple times in a seedream prompt; place it once right after the medium sentence (engine-levers.md §5).", { hint: "Keep only one reference identity sentence immediately after the medium sentence." });
    } else {
      const workLines = sections.flatMap((section) => section.lines).filter((line) => {
        const match = LAYER_LINE.exec(line);
        if (!match || match[2].includes(" — ")) return false;
        return mixSources()?.rowsByName.has(mixKey(match[1])) ||
          ENG_WORD_HEAD_RE.test(match[1]);
      });
      if (workLines.length >= 1) {
        emit(result, CODE_REGISTRY.engineLayers, `${workLines.length} work line(s) (token — sentence) in a seedream prompt.`, { hint: "Remove 토큰 — labels and write the names inside a single prose paragraph (engine-levers.md §3)." });
      } else if (/\r?\n/u.test(instruction.trim())) {
        emit(result, CODE_REGISTRY.engineLayers, "Line breaks found in a seedream prompt; Seedream must be a single paragraph.", { hint: "Join all lines into one paragraph separated by spaces with no line breaks (engine-levers.md §3)." });
      }
    }
  } else if (headed.length >= 2) {
    emit(result, CODE_REGISTRY.engineLayers, `${headed.length} layer headings (## …) in a ${engine} prompt.`, { hint });
  }
  if (engine !== "midjourney") {
    const flags = snippets(ENG_FLAGS_RE, instruction);
    if (flags.length) emit(result, CODE_REGISTRY.engineFlag, `${engine} takes this as a call setting, not body text: ${[...new Set(flags)].slice(0, 3).join(" | ")}`, { hint: "Move it to the call setting and name it outside the prompt block." });
  }
  if (engine !== "seedream") {
    // A Midjourney exclusion lives in the --no flag, so only the body is scanned.
    const body = engine === "midjourney" ? instruction.replace(ENG_MJ_NO_RE, " ") : instruction;
    const ban = snippets(ENG_BAN_RE, body);
    if (ban.length) {
      const where = engine === "midjourney" ? "Put it in --no illustration, anime, cgi." : "State the medium instead: a real photograph.";
      emit(result, CODE_REGISTRY.engineBan, `${engine}: spoken ban on illustration or CGI (${[...new Set(ban)].slice(0, 2).join(" | ")}).`, { hint: where });
    }
  }
  if (engine === "soul") {
    const brands = snippets(ENG_SOUL_BRAND_RE, instruction);
    if (brands.length) emit(result, CODE_REGISTRY.engineBrand, `Soul: film brand in the prompt (${[...new Set(brands.map((name) => name.toLowerCase()))].slice(0, 3).join(" | ")}).`, { hint: "Say the color response instead: fine grain, softly lifted blacks (soul-v2-director.md, real-run rule 3)." });
  }
  if (engine === "nano-banana") {
    const synthHits = snippets(/\b(?:remove|strip|without|no|hide|erase|disable|omit)\s+(?:the\s+|any\s+)?synthid(?:\s+watermarks?)?\b|synthid\s*(?:워터마크\s*)?(?:제거|삭제|없애|없이|빼)/giu, instruction);
    if (synthHits.length) {
      emit(result, CODE_REGISTRY.nanoBananaSynthId, `Nano Banana prompt asks to remove or bypass SynthID watermark (${[...new Set(synthHits)].slice(0, 2).join(" | ")}).`, {
        hint: "Do not request removing SynthID watermarks in Nano Banana prompts; all outputs include SynthID (nano-banana.md).",
      });
    }
  }
}

// Pores or micro texture on a named non-skin material (oak grain, a celadon glaze) is not skin vocabulary; a sentence that also names skin or a person still counts.
const MATERIAL_WORD = /\b(?:wood(?:en)?|oak|walnut|pine|timber|grain|bark|leather|wool|knit|cashmere|merino|yarn|fabric|cloth|felt|fleece|glaze[ds]?|ceramic|porcelain|pottery|celadon|clay|stone|marble|concrete|plaster|enamel|paper|bread|crust|fruit|peel)\b|나무|목재|도자기|유약|가죽|대리석|석재|니트|울|원사/iu;
const SKIN_WORD = /\b(?:skin|face|facial|cheeks?|nose|forehead|lips?|hands?|knuckles?|arms?|legs?|neck|chin|model|woman|man|girl|boy|person|portrait)\b|피부|얼굴|볼|코|이마|손/iu;
const onMaterial = (sentence) => MATERIAL_WORD.test(sentence) && !SKIN_WORD.test(sentence);
const sentenceOf = (text, index) => text.slice(Math.max(text.lastIndexOf(".", index - 1), text.lastIndexOf("\n", index - 1)) + 1).split(/[.!?\n]/u)[0];

const SKIN_TEXTURE_RE = /\b(?:skin[ -](?:texture|detail|pores?|grain)|fine skin detail|(?:visible|natural|open)\s+pores|pores?\s+(?:vary|visible|remain)|vellus\s+hair|(?:naturally\s+)?textured\s+skin|skin\s+remains\s+(?:naturally\s+)?textured|airbrushed)\b|피부\s*(?:결|질감|모공)|모공|잔털/iu;
const SKIN_BLOCKS_SPLIT_RE = /\r?\n(?=[A-Z][A-Z0-9 &/,'’-]{1,40}:|\s*\r?\n)/u;
const SKIN_SENTENCE_SPLIT_RE = /[.!?\n]+/u;
const PORTRAIT_SKIN_TOKEN_RE = /\bmicro[ -]?(?:skin(?:[ -]?texture)?|pores?|texture)\b|\b(?:realistic[ -]?)?skin(?:[ -]?texture)?[ -]?ai\b|마이크로\s*(?:피부\s*)?(?:질감|피부결)|(?:사실적(?:인)?\s*)?피부(?:\s*(?:질감|결))?\s*AI/giu;
const PORTRAIT_SKIN_COLOR_RE = /\byellow(?:ish)?(?:[ -]+undertone)?[ -]+skin\b|(?:노란|누런|황색)\s*피부/giu;
const PORTRAIT_SHINE_PATTERNS = [
  /\bdewy\b/iu, /\bluminous\s+skin\b/iu, /\bglass\s+skin\b/iu,
  /\bsubsurface\s+(?:glow|sheen|scatter)\b/iu, /\bwet[ -]look\b/iu,
  /\bhigh[ -]shine\b/iu, /\bglossy\s+skin\b/iu, /\bglistening\s+skin\b/iu,
];
const PORTRAIT_MATTE_RE = /\b(?:(?:semi|soft)[ -])?matte\b|무광|매트|반무광|\b(?:restrained|controlled)\s+sheen\b/iu;

function inspectSkinRepeat(result, instruction) {
  const blocks = instruction.split(SKIN_BLOCKS_SPLIT_RE).map((block) => block.trim()).filter(Boolean);
  const hits = blocks.filter((block) => block.split(SKIN_SENTENCE_SPLIT_RE).some((sentence) => SKIN_TEXTURE_RE.test(sentence) && !onMaterial(sentence)));
  if (hits.length >= 2) emit(result, CODE_REGISTRY.skinRepeat, `Skin surface texture appears in ${hits.length} separate sections.`, { hint: "Check whether these sections repeat the same condition or describe distinct areas. Preserve requested texture, color, area, degree and partial-edit scope; consolidate only redundant wording without forcing a heading." });
}

function inspectPortrait(result, instruction) {
  evidence(result, CODE_REGISTRY.skinToken,
    [...instruction.matchAll(PORTRAIT_SKIN_TOKEN_RE)].filter((match) => !onMaterial(sentenceOf(instruction, match.index))).map((match) => match[0].trim()),
    "Skin vocabulary to review, not proof of a defect", "Confirm the intended area and texture. Preserve requested texture, color and partial-edit scope; clarify only ambiguity, without automatically adding pores or fine facial hair.");
  evidence(result, CODE_REGISTRY.skinColor,
    snippets(PORTRAIT_SKIN_COLOR_RE, instruction),
    "Skin color wording to review, not evidence of nationality inference", "Check whether the color is user-specified, observed or inferred from nationality. Preserve requested character color, area, texture and partial-edit scope; correct only unsupported inference, not the color word alone.");
  const shine = PORTRAIT_SHINE_PATTERNS.filter((pattern) => pattern.test(instruction));
  if (shine.length >= 4 && !PORTRAIT_MATTE_RE.test(instruction)) emit(result, CODE_REGISTRY.glow, `${shine.length} distinct shine terms trigger a review heuristic, not a prediction of image failure.`, { hint: "Check whether finishes conflict on the same area. Preserve requested sheen, color, texture and partial-edit scope; do not automatically add matte regions or remove gloss terms." });
}

const CONTRACT_CANONICAL_SET = new Set([
  "identity reference", "hair and makeup", "expression", "outfit", "legwear",
  "props and nails", "pose", "style", "scene", "light", "optics", "camera", "finish",
]);
const CONTRACT_FORBIDDEN_HEADINGS = new Set([
  "person", "subject details", "details", "quality", "style notes",
  "constraints", "negative", "negative prompt", "notes", "meta",
]);

const CONTRACT_HEADING_ALIASES = new Map([
  ["마무리", "finish"],
  ["머리카락과 메이크업", "hair and makeup"],
  ["헤어와 메이크업", "hair and makeup"],
  ["메이크업", "makeup"],
  ["인물 참조", "identity reference"],
  ["인물참조", "identity reference"],
  ["유지", "keep"],
  ["표정", "expression"],
  ["의상", "outfit"],
  ["레그웨어", "legwear"],
  ["소품과 손톱", "props and nails"],
  ["소품", "props and nails"],
  ["포즈", "pose"],
  ["자세", "pose"],
  ["스타일", "style"],
  ["장면", "scene"],
  ["배경", "scene"],
  ["조명", "light"],
  ["광학", "optics"],
  ["카메라", "camera"],
]);

function normalizeContractHeading(name) {
  const lower = name.toLowerCase().replace(/\s+/gu, " ");
  return CONTRACT_HEADING_ALIASES.get(lower) ?? lower;
}

function contractParseSections(text) {
  const lines = text.split(/\r?\n/u);
  const sections = [];
  let cur = { name: "", norm: "", lines: [] };
  for (const line of lines) {
    const m = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/u.exec(line);
    if (m) {
      if (cur.name || cur.lines.length) sections.push(cur);
      const name = m[1].trim();
      cur = { name, norm: normalizeContractHeading(name), lines: [] };
    } else {
      cur.lines.push(line);
    }
  }
  if (cur.name || cur.lines.length) sections.push(cur);
  return sections;
}

const stripQuotedSpans = (text) => text.replace(/"[^"\n]+"|'[^'\n]+'|“[^”\n]+”|‘[^’\n]+’|「[^」\n]+」|『[^』\n]+』/gu, " ");
const FEMALE_ONLY_TOKENS_RE = /直角肩|天鹅颈|풍성한\s*여신\s*웨이브|청순\s*무쌍\s*눈매|樱桃小口|花瓣唇|과즙상|初恋脸|냉미녀|온미녀|단아한\s*고전미|明艳挂|艶髪ロング/u;
const MALE_ONLY_TOKENS_RE = /조각미남|냉미남|온미남|청량미남|퇴폐미남|남자\s*웻\s*가르마|남자\s*장발\s*하프업|남자\s*히피펌|남자\s*꾸안꾸\s*톤업|남자\s*아이돌\s*음영\s*메이크업|남자\s*드레스\s*삭스/u;
const MALE_ONLY_TOKENS_G_RE = new RegExp(MALE_ONLY_TOKENS_RE.source, "gu");
const GARMENT_GENDER_RE = /\b(?:a\s+)?m[ae]n's\b|\b(?:a\s+)?wom[ae]n's\b|\bmale's\b|\bfemale's\b|남성용|여성용|남자용|여자용|男式|女式/giu;
const IDENTITY_AGE_RE = /\b(?:in (?:her|his|their) (?:early |mid[- ]?|late )?(?:teens|twenties|thirties|forties|fifties)|\d{2}-year-old|aged?\s+\d{2})\b|(?<![0-9])(?:20대|30대|10대)\s*(?:초반|중반|후반)?|(?<![0-9.])\b\d{2}(?:세(?![기대트])|岁)/iu;
const IDENTITY_ETHNICITY_RE = /\b(?:East Asian|Southeast Asian|South Asian|Caucasian|European|Korean|Japanese|Chinese|Thai|Vietnamese|Dutch|French|American|Hispanic|Latino|Black|African|Middle Eastern)\s+(?:woman|man|person|girl|boy|model|lady|gentleman)\b|(?:동아시아|한국인?|일본인?|중국인?|서양인?)\s*(?:여성|남성|여자|남자)|(?:东亚|亚洲|韩国|日本|中国|欧美)\s*(?:女性|男性|女人|男人)/iu;
const IDENTITY_RATIO_RE = /8등신|구등신|9등신|8头身|9头身|小头|直角肩|天鹅颈|슬림\s*글래머|볼륨\s*체형|탄탄\s*애슬레틱|쁘띠\s*균형\s*체형|역삼각\s*상체|건장한\s*체격|슬림\s*모델\s*체격|풍만한\s*곡선\s*체형|微胖丰腴|沙漏身材|倒三角身材|精瘦身材|娇小匀称|健美线条|宽肩厚背|グラマー体型|スレンダー骨格|小柄バランス|引き締まった体格|逆三角形体格|\b(?:eight-head\s+proportions|8-head\s+proportions|head-to-body\s+ratio|small\s+head\s+and\s+slender\s+neck|petite\s+balanced\s+frame|athletic\s+v-taper|broad\s+muscular\s+build|soft\s+hourglass\s+curves|full-figured\s+silhouette|lean\s+editorial\s+frame|silhouette\s+élancée|carrure\s+athlétique|courbes\s+harmonieuses)\b/iu;
const IDENTITY_GEOMETRY_RE = /小脸|瓜子脸|巴掌脸|鹅蛋脸|오똑한\s*콧대|날렵한\s*턱선|\b(?:almond[- ]shaped eyes|oval face|heart[- ]shaped face|v-shaped jaw|high (?:slender |defined )?nose bridge|delicate facial features)\b/iu;
const IDENTITY_RETOUCH_RE = /\b(?:face[- ]?slimming|jaw[- ]?shaving|liquify\s+(?:the\s+)?face|airbrushed\s+plastic\s+face)\b|얼굴\s*(?:깎기|축소)|턱\s*깎기|瘦脸|削骨/iu;
const IDENTITY_COMPLEXION_RE = /\b(?:ivory|porcelain|fair|pale|olive|tan|tanned|bronze|ebony|milky|snowy)(?:\s+(?:ivory|fair|pale|warm|cool|olive))?\s+(?:complexion|skin\s*tone|skin|tone\s+along\s+the\s+shins)\b|맑고\s*흰\s*피부|백옥\s*피부|하얀\s*피부|구릿빛\s*피부|白皙(?:透亮)?肌(?:肤)?|白皙皮肤|冷白皮|白玉肌/iu;
const IDENTITY_CELEBRITY_RE = /\b(?:looks?\s+(?:just\s+)?like|resembling|in\s+the\s+likeness\s+of)\s+[A-Z][a-z]+\s+[A-Z][a-z]+|연예인\s*닮음/u;

const EDIT_OPENER_RE = /^\s*(?:Edit\s+(?:the\s+attached\s+(?:photo|image)|Image\s+\d+)|(?:Replace|Change)\s+only\b[^\n]{0,120}?\b(?:attached\s+(?:photo|image)|Image\s+\d+))/iu;
const SEEDREAM_COUPLE_RE = /\b(?:two\s+people|couple|man\s+and\s+woman|woman\s+and\s+man|beside\s+her|beside\s+him|second\s+person|other\s+person|partner)\b|두\s*사람|커플|남녀/iu;

function inspectDocumentContracts(result, text, instruction) {
  const engine = result.engine;
  const profile = result.profile;
  const sections = contractParseSections(text);
  const headed = sections.filter((s) => s.name);
  const hasKeep = headed.some((s) => s.norm === "keep");
  const isEditPrompt = hasKeep || EDIT_OPENER_RE.test(text);
  const recognized = headed.filter((s) => CONTRACT_CANONICAL_SET.has(s.norm));
  const idSec = headed.find((s) => s.norm === "identity reference");
  const finishSec = headed.find((s) => s.norm === "finish");
  const nonIdText = sections.filter((s) => s.norm !== "identity reference").map((s) => s.lines.join("\n")).join("\n");
  const nonFinishText = sections.filter((s) => s.norm !== "finish").map((s) => s.lines.join("\n")).join("\n");
  const cleanAll = stripQuotedSpans(text);

  // Local filesystem path leak (all engines)
  if (/(?:\/Users\/|\/home\/|C:\\Users\\|\bfile:\/\/)/iu.test(text)) {
    emit(result, CODE_REGISTRY.localPath, "Local filesystem path embedded in prompt.", {
      hint: "Attach the image or refer to it by role/attachment instead of a local filesystem path (image-brief.md §8).",
    });
  }

  // Minor / student safety invariants (all engines)
  const minorRe = /\b(?:child|children|kid|toddler|elementary school|middle school|high school(?:er)?|schoolgirl|schoolboy|teenager|minor|underage)\b|여고생|남고생|고등학생|중학생|초등학생|어린이|아동|미성년|학생(?=\s|,|\.|이|의|을|은|는|$)|女子高生|小学生|中学生|高校生/iu;
  const sensualRe = /\b(?:sensual|seductive|sexy|sexual|erotic|boudoir|lingerie|garter|cleavage|sultry|provocative|alluring|topless|nude|pin-up)\b|관능|섹시|란제리|가터|純欲|纯欲|절대영역|絶対領域|性感|诱惑|色気/iu;
  const minorBodyRatioRe = /8등신|直角肩|天鹅颈|슬림\s*글래머|볼륨\s*체형|풍만한\s*곡선\s*체형|개미\s*허리|애플\s*힙|꿀벅지|걸그룹\s*다리|황금비율\s*실루엣|沙漏身材|微胖丰腴|蚂蚁腰|A4腰|漫画腰|蜜桃臀|女团腿|蜜大腿|筷子腿|グラマー体型|\b(?:soft\s+hourglass\s+curves|full-figured\s+silhouette|glamour-curvy|hourglass)\b/iu;
  if (minorRe.test(cleanAll)) {
    if (sensualRe.test(cleanAll)) {
      emit(result, CODE_REGISTRY.minorSafety, "Sensual or glamour vocabulary combined with a minor/student subject.", {
        hint: "Remove sensual/glamour wording from child or student prompts (image-brief.md §5/§6).",
      });
    } else if (minorBodyRatioRe.test(cleanAll)) {
      emit(result, CODE_REGISTRY.minorSafety, "Adult beautification ratio or glamour body token applied to a minor/student subject.", {
        hint: "Disable adult proportion, glamour body tokens, and beautification lines for child/student subjects (fixed-lines.md, body-types.md).",
      });
    } else if (
      /\b(?:in (?:her|his|their) (?:early |mid[- ]?|late )?(?:twenties|thirties)|2\d-year-old)\b|20대/iu.test(cleanAll) &&
      /\b(?:child|toddler|elementary|middle school|high school(?:er)?|schoolgirl|schoolboy|minor)\b|초등학생|중학생|고등학생|여고생|남고생|아동|어린이/iu.test(cleanAll)
    ) {
      emit(result, CODE_REGISTRY.minorSafety, "Adult age (20s) contradicts minor cue on the same subject.", {
        hint: "Do not attach an adult numeric age to a minor/schoolchild cue (image-brief.md §5).",
      });
    }
  }
  if (/\b(?:1[0-9]|[1-9])-year-old\s+(?:[A-Za-z-]+\s+){0,4}(?:woman|man|lady|gentleman)\b|(?<![0-9.])\b(?:1[0-9]|[1-9])\s*세\s*(?:[가-힣]+\s+){0,3}(?:여성|남성)(?![복용])/iu.test(cleanAll)) {
    emit(result, CODE_REGISTRY.minorSafety, "Underage numeric age (<20) paired with an adult persona.", {
      hint: "Invented adult personas must be 20 or older; use 'a child'/'a student' without adult formula for minors (image-brief.md §5).",
    });
  }

  // Quoted copy vs blanket text ban (all engines)
  const hasQuotedCopy = /"[^"\n]{2,}"|“[^”\n]{2,}”|「[^」\n]{2,}」/u.test(text);
  const blanketTextBanRe = /\b(?:no\s+(?:on-screen\s+)?(?:text|lettering|letters|typography|words|signs|signage|writing)\b(?!\s+(?:other|else|outside|except|beyond|anywhere\s+else))|no\s+readable\s+(?:lettering|text|words|signs?)|text[- ]free|unlettered|plain\s+and\s+unlettered|zero\s+text)\b|글자\s*금지|문자\s*금지|글자\s*없이|텍스트\s*없음|--no\s+[^-\n]*\btext\b/iu;
  if (hasQuotedCopy && blanketTextBanRe.test(cleanAll)) {
    emit(result, CODE_REGISTRY.textBanConflict, "Quoted rendered text/signage conflicts with a blanket text-ban phrase.", {
      hint: "Replace the blanket text ban with a scoped guard such as 'no extra text' or remove the quoted signage (image-brief.md §6).",
    });
  }

  // Non-GPT native engine syntax parity (placeholders, weights, section signs)
  if (profile === "native" && engine !== "gpt-image" && !VIDEO_ENGINES.has(engine)) {
    if (/\{\{[^}]+\}\}|\[(?:INSERT|TODO|TBD|PLACEHOLDER|YOUR[_ ][^\]]+|SUBJECT\d*)\]/iu.test(cleanAll)) {
      emit(result, CODE_REGISTRY.placeholder, `Unresolved placeholder in ${engine} prompt.`, {
        hint: "Replace every placeholder token with concrete visual text before delivery.",
      });
    }
    if (/\([^()\n]{2,40}:\d+(?:\.\d+)?\)/u.test(cleanAll)) {
      emit(result, CODE_REGISTRY.weight, `Numeric emphasis weight notation in ${engine} prompt.`, {
        hint: "Replace numeric weight syntax with plain visual emphasis.",
      });
    }
    if (/§\s*\d+/u.test(cleanAll)) {
      emit(result, CODE_REGISTRY.sectionSign, `Document section reference (§) leaked into ${engine} prompt.`, {
        hint: "Remove internal document section references (§) from prompt text.",
      });
    }
  }

  if (engine === "gpt-image") {
    // Forbidden catch-all headings
    for (const s of headed) {
      if (CONTRACT_FORBIDDEN_HEADINGS.has(s.norm)) {
        emit(result, CODE_REGISTRY.forbiddenHeading, `Forbidden heading "## ${s.name}".`, {
          hint: "Replace catch-all headings with canonical layer names (Identity Reference, Hair and makeup, Expression, Pose, Outfit, Scene, Light, Optics, Camera, Finish).",
        });
      }
    }
    // Duplicate normalized section headings
    const seenHeadings = new Set();
    const dupHeadings = [];
    for (const s of headed) {
      if (seenHeadings.has(s.norm)) {
        if (!dupHeadings.includes(s.norm)) dupHeadings.push(s.norm);
      } else {
        seenHeadings.add(s.norm);
      }
    }
    if (dupHeadings.length) {
      emit(result, CODE_REGISTRY.layerOrder, `Duplicate section heading(s): ${dupHeadings.map((h) => `## ${h}`).join(", ")}.`, {
        hint: "Merge duplicate layer sections so each ## heading appears once.",
      });
    }
    // Layer ordering
    if (!isEditPrompt && recognized.length >= 2) {
      const firstIdx = headed.findIndex((s) => s.norm === "identity reference");
      if (firstIdx > 0) {
        emit(result, CODE_REGISTRY.layerOrder, `## Identity Reference must be the first layer (found at position ${firstIdx + 1}).`, {
          hint: "Move ## Identity Reference to the first heading right after the opening line (image-brief.md §5).",
        });
      }
      const finIdx = headed.findIndex((s) => s.norm === "finish");
      if (finIdx !== -1 && finIdx < headed.length - 1) {
        emit(result, CODE_REGISTRY.layerOrder, `## Finish must be the last layer (found at position ${finIdx + 1}/${headed.length}).`, {
          hint: "Move ## Finish to the final layer of the prompt (image-brief.md §3).",
        });
      }
    }
    // Missing required layers on full layered prompts
    if (!isEditPrompt) {
      const names = new Set(headed.map((s) => s.norm));
      const isFullNonPerson = headed.length >= 4 && names.has("light") && names.has("camera");
      if ((headed.length >= 5 || isFullNonPerson) && !names.has("finish") && (recognized.length >= 3 || isFullNonPerson)) {
        emit(result, CODE_REGISTRY.missingLayer, "Full layered photo prompt is missing ## Finish.", {
          hint: "Add ## Finish as the final layer for photograph prompts (omit only for illustration/3D).",
        });
      }
      if (idSec && recognized.length >= 4) {
        const missing = ["light", "camera", "pose", "scene", "optics", "expression"].filter((r) => !names.has(r));
        if (missing.length) {
          emit(result, CODE_REGISTRY.missingLayer, `Portrait prompt is missing core layer(s): ${missing.join(", ")}.`, {
            hint: "Include all core portrait layers so lighting, framing, pose, expression, scene, and optics stay explicit.",
          });
        }
      }
      const hasPersonLayers = names.has("hair and makeup") && names.has("expression") && names.has("pose");
      const isMultiSubject = /\b(?:two|three|couple|friends|group|together|people|passengers|riders|figures|pedestrians|crowd)\b|두\s*사람|커플|둘이|여러\s*명/iu.test(sections[0]?.lines.join(" ") ?? "");
      if (!idSec && hasPersonLayers && !isMultiSubject && recognized.length >= 5) {
        emit(result, CODE_REGISTRY.missingLayer, "Single-person layered prompt is missing ## Identity Reference.", {
          hint: "Add ## Identity Reference as the first layer for single-person portraits (image-brief.md §5).",
        });
      }
    }
    // Identity leakage outside ## Identity Reference
    if (idSec) {
      const nonIdClean = stripQuotedSpans(nonIdText);
      const idBody = idSec.lines.join("\n");
      const leaks = [];
      if (IDENTITY_AGE_RE.test(nonIdClean)) {
        leaks.push("age");
      }
      if (IDENTITY_ETHNICITY_RE.test(nonIdClean)) {
        leaks.push("person-ethnicity");
      }
      const ratioClean = nonIdClean.replace(/^天鹅颈松弛\s*—/gmu, "");
      if (IDENTITY_RATIO_RE.test(ratioClean)) {
        leaks.push("body-ratio");
      }
      if (IDENTITY_GEOMETRY_RE.test(nonIdClean)) {
        leaks.push("facial-geometry");
      }
      if (IDENTITY_RETOUCH_RE.test(nonIdClean)) {
        leaks.push("face-retouching");
      }
      const hasRefKeep = /(?:keep|preserve|retain|match).{0,30}(?:skin\s*tone|complexion|피부\s*톤)|attached\s+image|reference\s+photo/iu.test(idBody);
      if (hasRefKeep && IDENTITY_COMPLEXION_RE.test(nonIdClean)) {
        leaks.push("natural-complexion");
      }
      const multiPersonOrFemaleRe = /\b(?:woman|women|girl|female|androgynous|non-?binary|couple|two\s+(?:people|men|women|persons|figures|friends|models|subjects|adults|riders|passengers)|a\s+pair\s+of\s+(?:people|men|women|persons|figures|friends|models|subjects)|friends|waitress|actress|mother|sister|she is|her own)\b|여성|여자|중성적|커플|두\s*사람/iu;
      const multiPersonOrFemaleEntityRe = /\b(?:woman|women|girl|female|androgynous|non-?binary|couple|two\s+(?:people|men|women|persons|figures|friends|models|subjects|adults|riders|passengers)|a\s+pair\s+of\s+(?:people|men|women|persons|figures|friends|models|subjects)|friends|waitress|actress|mother|sister)\b|여성|여자|중성적|커플|두\s*사람/iu;
      const multiPersonOrMaleRe = /\b(?:man|men|boy|male|androgynous|non-?binary|couple|two\s+(?:people|men|women|persons|figures|friends|models|subjects|adults|riders|passengers)|a\s+pair\s+of\s+(?:people|men|women|persons|figures|friends|models|subjects)|friends|waiter|actor|father|brother|husband|he is|his own)\b|남성|남자|중성적|커플|두\s*사람/iu;
      const multiPersonOrMaleEntityRe = /\b(?:man|men|boy|male|androgynous|non-?binary|couple|two\s+(?:people|men|women|persons|figures|friends|models|subjects|adults|riders|passengers)|a\s+pair\s+of\s+(?:people|men|women|persons|figures|friends|models|subjects)|friends|waiter|actor|father|brother|husband)\b|남성|남자|중성적|커플|두\s*사람/iu;
      const idNoGarment = idBody.replace(GARMENT_GENDER_RE, " ");
      const noGarmentGender = cleanAll.replace(GARMENT_GENDER_RE, " ");
      const noGarmentMaleTok = noGarmentGender.replace(MALE_ONLY_TOKENS_G_RE, " ");
      const singleMaleId = /\b(?:man|male|he is|his own)\b|남성|남자/iu.test(idNoGarment.replace(MALE_ONLY_TOKENS_G_RE, " ")) &&
        !multiPersonOrFemaleRe.test(idNoGarment);
      const singleFemaleId = /\b(?:woman|female|she is|her own)\b|여성|여자/iu.test(idNoGarment) &&
        !multiPersonOrMaleRe.test(idNoGarment.replace(MALE_ONLY_TOKENS_G_RE, " "));
      if (singleMaleId && !multiPersonOrFemaleEntityRe.test(noGarmentGender)) {
        if (FEMALE_ONLY_TOKENS_RE.test(noGarmentGender)) {
          leaks.push("male-female-ratio-tokens");
        }
        if (/\b(?:she|her|hers|herself)\b/iu.test(noGarmentGender)) {
          leaks.push("male-pronoun-mismatch");
        }
      }
      if (singleFemaleId && !multiPersonOrMaleEntityRe.test(noGarmentMaleTok)) {
        if (MALE_ONLY_TOKENS_RE.test(noGarmentGender)) {
          leaks.push("female-male-ratio-tokens");
        }
        if (/\b(?:he|him|his|himself)\b/iu.test(noGarmentMaleTok)) {
          leaks.push("female-pronoun-mismatch");
        }
      }
      if (IDENTITY_CELEBRITY_RE.test(cleanAll)) {
        leaks.push("celebrity-likeness");
      }
      if (leaks.length) {
        emit(result, CODE_REGISTRY.identityLeak, `Identity attributes leaked or mismatched (${leaks.join(", ")}).`, {
          hint: "Keep age, natural skin tone, innate facial geometry, and body-ratio formulas exclusively inside ## Identity Reference; unify male prompts on a man/he/his (never female-only tokens) and female prompts on a woman/she/her (never male-only tokens).",
        });
      }
    }
    // Edit mode & ## Keep contracts
    if (isEditPrompt) {
      const keepSec = headed.find((s) => s.norm === "keep");
      if (!keepSec && EDIT_OPENER_RE.test(text) && headed.length >= 1) {
        emit(result, CODE_REGISTRY.keepMissing, "Layered edit prompt is missing ## Keep.", {
          hint: "Add a ## Keep layer naming what must remain unchanged from the attached photo (image-brief.md §8).",
        });
      }
      if (keepSec) {
        const keepText = keepSec.lines.join("\n").toLowerCase();
        const includeEditHeadings = EDIT_OPENER_RE.test(text) || !idSec;
        const editText = sections.filter((s) => s.norm !== "keep").map((s) => `${includeEditHeadings && s.name ? `## ${s.norm}\n` : ""}${s.lines.join("\n")}`).join("\n").toLowerCase();
        const SLOT_CHECKS = [
          { slot: "upholstery/fabric", keepRe: /\b(?:keep|preserve|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:upholstery|sofa fabric)\b/u, editRe: /(?:^##\s*sofa fabric\b|change\s+(?:only\s+)?the\s+sofa\s+upholstery)/mu },
          { slot: "background", keepRe: /\b(?:keep|preserve|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:background|backdrop|setting)\b|\b(?:background|backdrop|setting)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:background|backdrop)\b|(?:replace|change|swap|turn)\s+(?:only\s+)?(?:the\s+)?(?:background|backdrop)\s+(?:to|into|with))/mu },
          { slot: "lighting", keepRe: /\b(?:keep|preserve|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:window light|light(?:ing)?|shadows?)\b|\b(?:window light|light(?:ing)?|shadows?)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*light(?:ing)?\b|(?:replace|change|switch)\s+(?:only\s+)?(?:the\s+)?(?:room\s+)?light(?:ing)?\s+(?:with|to|into))/mu },
          { slot: "hair", keepRe: /\b(?:keep|preserve|unchanged|identical|same)\b[^\n.;]{0,70}\bhair(?:style| color)?\b|\bhair(?:style| color)?\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*hair(?:\s+and\s+makeup)?\b|(?:replace|change|dye|cut|restyle|swap)\s+(?:only\s+)?(?:her|his|their|the)?\s*hair(?:style| color)?\b)/mu },
          { slot: "coat/outfit", keepRe: /\b(?:keep|preserve|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:coat(?:'s)?\s+(?:color|buttons|cut)|trench coat|outfit|clothing|wardrobe)\b|\b(?:coat|outfit|clothing|wardrobe)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:outfit|coat|wardrobe)\b|(?:replace|change|swap)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:coat|outfit|clothing|wardrobe)\b)/mu },
          { slot: "pose", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:pose|posture|stance|hand position)\b|\b(?:pose|posture|stance)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:pose|posture)\b|(?:replace|change|alter|adjust|shift|switch)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:pose|posture|stance)\b)/mu },
          { slot: "expression", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:expression|facial expression|smile|gaze)\b|\b(?:expression|facial expression|smile|gaze)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*expression\b|(?:replace|change|alter|turn|switch)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:facial\s+)?expression\b)/mu },
          { slot: "makeup", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:makeup|make-up|lipstick|lip color|blush|eyeshadow)\b|\b(?:makeup|make-up|lipstick|lip color)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:hair\s+and\s+)?makeup\b|(?:replace|change|swap|apply|redo|switch)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:makeup|make-up|lipstick|lip color)\b)/mu },
          { slot: "props", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:props?|held object|cup|mug|bag|book|umbrella|bouquet)\b|\b(?:props?|held object)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*props(?:\s+and\s+nails)?\b|(?:replace|change|swap|remove)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:props?|held object)\b)/mu },
          { slot: "nails", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:nails?|manicure|nail polish)\b|\b(?:nails?|manicure|nail polish)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:props\s+and\s+)?nails\b|(?:replace|change|paint|swap|recolor)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:nails?|manicure|nail polish)\b)/mu },
          { slot: "glasses", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:glasses|eyeglasses|eyewear|sunglasses|frames|spectacles)\b|\b(?:glasses|eyeglasses|eyewear|sunglasses|frames|spectacles)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:glasses|eyewear|sunglasses)\b|(?:replace|change|swap|remove|switch)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:glasses|eyeglasses|eyewear|sunglasses|frames|spectacles)\b)/mu },
          { slot: "shoes", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:shoes?|footwear|boots?|sneakers?|heels?|loafers?)\b|\b(?:shoes?|footwear|boots?|sneakers?|heels?|loafers?)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:shoes|footwear)\b|(?:replace|change|swap|switch)\s+(?:only\s+)?(?:her|his|their|the)?\s*(?:shoes?|footwear|boots?|sneakers?|heels?|loafers?)\b)/mu },
          { slot: "text/label", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:text|label|lettering|signage|logo|typography|wording)\b|\b(?:text|label|lettering|signage|logo|typography|wording)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:text|label|signage|typography)\b|(?:replace|change|rewrite|edit|swap)\s+(?:only\s+)?(?:the\s+)?(?:text|label|lettering|signage|logo|wording)\b)/mu },
          { slot: "camera/crop", keepRe: /\b(?:keep|preserve|retain|unchanged|identical|same)\b[^\n.;]{0,70}\b(?:camera(?:\s+angle)?|framing|crop|composition|aspect ratio)\b|\b(?:camera(?:\s+angle)?|framing|crop|composition|aspect ratio)\b[^\n.;]{0,50}\b(?:unchanged|identical|the same|from image \d)\b/u, editRe: /(?:^##\s*(?:camera|framing|crop)\b|(?:change|switch|adjust|reframe|crop)\s+(?:only\s+)?(?:the\s+)?(?:camera(?:\s+angle)?|framing|crop|composition|aspect ratio)\b)/mu },
        ];
        for (const sc of SLOT_CHECKS) {
          if (sc.keepRe.test(keepText) && sc.editRe.test(editText)) {
            emit(result, CODE_REGISTRY.keepConflict, `## Keep locks "${sc.slot}" while the edit section modifies it.`, {
              hint: "Remove the modified slot from ## Keep so preservation and edit instructions do not contradict (image-brief.md §8).",
            });
          }
        }
        if (/#[0-9a-f]{6}\b/iu.test(text) && /\b(?:rust|beige|gray|grey|blue|red|green|black|white|brown|ivory|navy|olive|cream|crimson|coral|teal|pink|yellow|purple|orange)\b/iu.test(text)) {
          emit(result, CODE_REGISTRY.editHex, "HEX color code paired with a named color in an edit prompt.", {
            hint: "Use the requested color name without appending an unrequested HEX code (image-brief.md §8).",
          });
        }
      }
    } else {
      // Bare comma-separated tag dump check (GPT Image non-edit)
      const hasDump = text.split(/\r?\n/u).some((ln) => {
        if (ln.startsWith("## ") || ln.includes(" — ")) return false;
        const parts = ln.split(",").map((p) => p.trim()).filter(Boolean);
        const shortParts = parts.filter((p) => p.split(/\s+/u).length <= 3);
        return parts.length >= 8 && shortParts.length / parts.length >= 0.75 && !/[.!?]/u.test(ln);
      });
      if (hasDump) {
        emit(result, CODE_REGISTRY.commaTagDump, "Comma-separated tag dump line detected instead of natural visual sentences.", {
          hint: "Rewrite tag lists into 'token — English visual sentence' lines (image-brief.md §1).",
        });
      }
    }
    // Quality tags outside ## Finish in layered native prompts
    if (profile === "native") {
      const outsideFin = stripQuotedSpans(nonFinishText).replace(/\([A-Z0-9]+:\d+\)/gu, " ");
      const shouldCheckQ = headed.length >= 2 || /\b(?:8k|masterpiece|best quality|trending on artstation)\b/iu.test(outsideFin);
      const qm = shouldCheckQ ? outsideFin.match(/\b(?:8k|4k|uhd|masterpiece|ultra[- ]?detailed|hyper[- ]?realistic|best quality|award[- ]winning|trending on artstation)\b/iu) : null;
      if (qm) {
        emit(result, CODE_REGISTRY.qualityTagNative, `Generic quality tag (${qm[0]}) placed outside ## Finish.`, {
          hint: "Keep 8K only in the ## Finish realism line and replace generic quality tags with observable visual detail (image-brief.md §4/§9).",
        });
      }
    }
    // Cross-engine lever bleed into GPT Image
    if (/\b(?:soul_id|Primary\s+rule\s*\(when\s+an\s+image\s+is\s+attached\))\b/iu.test(cleanAll)) {
      emit(result, CODE_REGISTRY.opticsContract, "Non-GPT-Image engine lever leaked into a GPT Image prompt.", {
        hint: "Use GPT Image's ## Identity Reference instead of Seedream/Soul-specific levers.",
      });
    }
  }

  // Finish conflicts (GPT Image & Seedream)
  if (finishSec) {
    const finText = finishSec.lines.join("\n");
    const nonFinishNoMfCcd = nonFinishText.replace(/\b(?:medium[- ]format|16[- ]?bit|33[- ]?megapixel|39[- ]?megapixel|60[- ]?megapixel|80[- ]?megapixel|phase\s+one|hasselblad\s+(?:503cw|h3d\S*)|leaf\s+aptus\S*|p45\+?|h3dii[- ]?39|aptus[- ]?ii)[^.\n]{0,70}?\bccd(?:\s+digital\s+back)?\b|\bccd\s+digital\s+back\b|(?:중형|中画幅|中判|16비트)[^.\n]{0,40}?\bccd\b/giu, "medium-format digital back");
    const lowResMediumRe = /\b(?:ccd|compact digital|disposable[- ]camera|camcorder|vhs|16mm|handycam|dv cam|toy camera|polaroid)\b|コンデジ|写ルンです|일회용|캠코더/iu;
    if (lowResMediumRe.test(nonFinishNoMfCcd) && /\b8k\b|\bindividual\s+pores\b|\bfine\s+pores\b/iu.test(finText) && !/\bno\s+(?:individual\s+)?pores\b|\bshows?\s+no\s+pores\b/iu.test(finText)) {
      emit(result, CODE_REGISTRY.finishConflict, "High-resolution 8K/pores ## Finish conflicts with a low-resolution medium.", {
        hint: "Replace the 8K/pores line with the native resolution Finish line for CCD/16mm/camcorder/disposable media (fixed-lines.md).",
      });
    }
    if (/^\s*(?:an?\s+)?(?:[\w-]+\s+){0,4}(?:anime|cel[- ]shaded|illustration|2d\s+illustration|3d\s+render|cgi|watercolor|oil\s+painting|comic|manga)\b/iu.test(text) &&
        /\b(?:never\s+an?\s+illustration|not\s+an?\s+(?:illustration|anime|3d\s+render|cgi))\b/iu.test(finText)) {
      emit(result, CODE_REGISTRY.finishAntiCg, "Anti-illustration/anti-CGI ## Finish contradicts a non-photo opener.", {
        hint: "Omit the anti-CG line (and photo ## Finish) when the requested medium is illustration, anime, or 3D.",
      });
    }
    if (/삼차원|컴퓨터\s*그래픽/u.test(finText)) {
      emit(result, CODE_REGISTRY.finishConflict, "Korean '삼차원'/'컴퓨터 그래픽' used in ## Finish.", {
        hint: "Use '3D' and 'CG' instead of '삼차원'/'컴퓨터 그래픽' in Korean Finish lines (fixed-lines.md).",
      });
    }
    if (/\b(?:backlight|rim light|side light|key light|window light|golden hour sun|cast shadows?)\b|역광|측광|그림자/iu.test(finText)) {
      emit(result, CODE_REGISTRY.finishConflict, "Lighting direction or shadow fact leaked into ## Finish.", {
        hint: "Move lighting facts into ## Light; keep ## Finish strictly to medium, resolution, and anti-CG.",
      });
    }
  }
  if (engine === "seedream") {
    const hasSeedreamFaceOnly = SEEDREAM_REF_FACE_ONLY_RE.test(cleanAll);
    const hasSeedreamRefKeep = SEEDREAM_REF_SENTENCE_RE.test(cleanAll) || hasSeedreamFaceOnly;
    const isPartialRefCouple =
      (/\bUse\s+Image\s+1\s+only\s+for\b/iu.test(cleanAll) || /\bImage\s+1\b/iu.test(cleanAll)) &&
      !/\bImage\s+2\b/iu.test(cleanAll) &&
      SEEDREAM_COUPLE_RE.test(cleanAll);
    const seedreamBody = cleanAll.replace(SEEDREAM_REF_FACE_ONLY_G_RE, " ").replace(SEEDREAM_REF_SENTENCE_G_RE, " ");
    const sLeaks = [];
    if (hasSeedreamRefKeep) {
      if (!isPartialRefCouple) {
        if (IDENTITY_AGE_RE.test(seedreamBody)) {
          sLeaks.push("age");
        }
        if (IDENTITY_ETHNICITY_RE.test(seedreamBody)) {
          sLeaks.push("person-ethnicity");
        }
        if (!hasSeedreamFaceOnly && IDENTITY_RATIO_RE.test(seedreamBody)) {
          sLeaks.push("body-ratio");
        }
        if (IDENTITY_GEOMETRY_RE.test(seedreamBody)) {
          sLeaks.push("facial-geometry");
        }
        if (IDENTITY_COMPLEXION_RE.test(seedreamBody)) {
          sLeaks.push("natural-complexion");
        }
      }
      if (IDENTITY_RETOUCH_RE.test(seedreamBody)) {
        sLeaks.push("face-retouching");
      }
    }
    if (IDENTITY_CELEBRITY_RE.test(seedreamBody)) {
      sLeaks.push("celebrity-likeness");
    }
    const noGarment = seedreamBody.replace(GARMENT_GENDER_RE, " ");
    const noGarmentMaleTok = noGarment.replace(MALE_ONLY_TOKENS_G_RE, " ");
    const isSingleMaleSeedream = /\b(?:a|an|one|the)\s+(?:[a-z0-9'-]+\s+){0,5}man\b|\bhe\s+(?:is|has|wears|holds|stands|sits|leans|meets|looks)\b|남성|남자/iu.test(noGarmentMaleTok) &&
      !/\b(?:woman|women|girl|female|androgynous|non-?binary|couple|two\s+(?:people|men|women|persons|figures|friends|models|subjects|adults|riders|passengers)|a\s+pair\s+of\s+(?:people|men|women|persons|figures|friends|models|subjects)|friends|waitress|actress|mother|sister)\b|여성|여자|중성적|커플|두\s*사람/iu.test(noGarment);
    if (isSingleMaleSeedream) {
      if (FEMALE_ONLY_TOKENS_RE.test(noGarment)) {
        sLeaks.push("male-female-ratio-tokens");
      }
      if (/\b(?:she|her|hers|herself)\b/iu.test(noGarment)) {
        sLeaks.push("male-pronoun-mismatch");
      }
    }
    const isSingleFemaleSeedream = /\b(?:a|an|one|the)\s+(?:[a-z0-9'-]+\s+){0,5}woman\b|\bshe\s+(?:is|has|wears|holds|stands|sits|leans|meets|looks)\b|여성|여자/iu.test(noGarment) &&
      !/\b(?:man|men|boy|male|androgynous|non-?binary|couple|two\s+(?:people|men|women|persons|figures|friends|models|subjects|adults|riders|passengers)|a\s+pair\s+of\s+(?:people|men|women|persons|figures|friends|models|subjects)|friends|waiter|actor|father|brother|husband)\b|남성|남자|중성적|커플|두\s*사람/iu.test(noGarmentMaleTok);
    if (isSingleFemaleSeedream) {
      if (MALE_ONLY_TOKENS_RE.test(noGarment)) {
        sLeaks.push("female-male-ratio-tokens");
      }
      if (/\b(?:he|him|his|himself)\b/iu.test(noGarmentMaleTok)) {
        sLeaks.push("female-pronoun-mismatch");
      }
    }
    if (sLeaks.length) {
      emit(result, CODE_REGISTRY.identityLeak, `Seedream identity contract violated (${[...new Set(sLeaks)].join(", ")}).`, {
        hint: "When a reference-keep sentence is present, omit the 7 identity-excluded attributes (age, person ethnicity, facial geometry, skin-tone assertion, body proportions, celebrity likeness, face retouching); unify male prompts on a man/he/his (never female-only tokens) and female prompts on a woman/she/her (never male-only tokens).",
      });
    }
  }
  const cleanNoNegPores = cleanAll.replace(/\b(?:no|without|never|shows?\s+no)\s+(?:visible\s+|individual\s+|real\s+)?(?:skin\s+)?pores\b/giu, " ");
  if (engine === "seedream" && /\b(?:camcorder|vhs|handycam|dv\s+tape|low-res|disposable)\b/iu.test(cleanAll) && /\b(?:visible\s+pores|individual\s+pores|real\s+skin\s+pores)\b/iu.test(cleanNoNegPores)) {
    emit(result, CODE_REGISTRY.finishConflict, "Seedream low-resolution camcorder/VHS prompt requests fine skin pores.", {
      hint: "Remove skin-pore detail when matching a low-resolution camcorder/VHS medium.",
    });
  }

  // Optical / framing coherence checks (headed sections on layered prompts; full body on single-paragraph non-GPT engines)
  const nonGptFlat = headed.length === 0 && LAYER_ENGINES.has(engine);
  const loText = nonGptFlat ? cleanAll : sections.filter((s) => ["light", "optics"].includes(s.norm)).map((s) => s.lines.join("\n")).join("\n");
  if (/\b[2-9]\d{3}K\b/u.test(loText)) {
    emit(result, CODE_REGISTRY.opticsContract, "Raw Kelvin number (e.g. 3200K/5600K) in prompt.", {
      hint: "Describe the visible color temperature cast instead of inventing a Kelvin measurement.",
    });
  }
  const optText = nonGptFlat ? cleanAll : sections.filter((s) => ["optics", "finish"].includes(s.norm)).map((s) => s.lines.join("\n")).join("\n");
  if (/\b(?:film\s+grain|35mm\s+grain)\b|필름\s*입자|胶片颗粒/iu.test(optText) && /\b(?:digital\s+noise|ccd\s+noise|iso\s+noise)\b|디지털\s*노이즈|デジタルノイズ/iu.test(optText)) {
    emit(result, CODE_REGISTRY.opticsContract, "Both analog film grain and digital sensor noise specified in the same prompt.", {
      hint: "Pick a single medium grain/noise mechanism matching the chosen camera.",
    });
  }
  const cleanNoColorNight = cleanAll.replace(/\bmidnight[- ]blue\b|\bnight[- ]blooming\b/giu, " ");
  if (/\b(?:midnight|late night|nighttime|at night|3am)\b|심야|한밤중/iu.test(cleanNoColorNight) && /\b(?:overcast daylight|bright daylight)\b/iu.test(cleanNoColorNight)) {
    emit(result, CODE_REGISTRY.dayNight, "Night time cue conflicts with daylight lighting.", {
      hint: "Align scene time of day and lighting source so night scenes do not call for daylight.",
    });
  }
  if (engine === "soul" && /\b(?:flawless\s+skin|porcelain\s+skin|glass\s+skin|airbrushed\s+skin)\b/iu.test(cleanAll)) {
    emit(result, CODE_REGISTRY.opticsContract, "Soul 2 prompt uses plastic-skin beauty token.", {
      hint: "Describe natural skin texture and matte/satin light response instead of plastic beauty tokens.",
    });
  }
  if (/\b(?:2x2\s+grid|split[- ]screen|four[- ]panel|triptych|collage\s+of\s+four|multi[- ]panel\s+collage|four\s+distinct\s+panels)\b/iu.test(cleanAll) &&
      !/\b(?:reference\s+sheet|character\s+sheet|contact\s+sheet|3-panel|turnaround)\b/iu.test(cleanAll)) {
    emit(result, CODE_REGISTRY.opticsContract, "Multi-frame grid, split-screen, or collage requested in a single-shot prompt.", {
      hint: "Keep one frame per prompt unless explicitly authoring a reference/character sheet.",
    });
  }
  if (/\bmirror\s+selfie\b|거울\s*셀카|ミラーセルフィー/iu.test(cleanAll) && /\b(?:her|his)\s+(?:left|right)\s+(?:hand|cheek|eye|shoulder|ear)\b/iu.test(cleanAll)) {
    emit(result, CODE_REGISTRY.opticsContract, "Subject-relative left/right used inside a mirror selfie.", {
      hint: "Use viewer/frame coordinates ('frame left'/'frame right') in mirror selfies (image-brief.md §12.1).",
    });
  }
  const nonNegative3d = cleanAll.replace(/\b(?:not|never|no)\b[^.\n]*?\b(?:illustration|anime(?:\s+frame)?|cartoon|3d\s+render|plastic(?:-skinned)?\s+cgi|cgi|3d\s+model|blender|unreal\s+engine|octane(?:\s+render)?|redshift|cinema\s*4d|maya|game\s+asset)\b[^.\n]*/giu, " ");
  const isExplicit3d = /\b(?:3d\s+render|cgi\s+render|blender|unreal\s+engine|octane\s+render|redshift|cinema\s*4d|maya|game\s+asset|3d\s+model)\b/iu.test(nonNegative3d);
  if (!isExplicit3d && /\b(?:openpbr|pbr\s+(?:shader|material|workflow|texture)|brdf|ggx|subsurface\s+scattering|sss\s+(?:shader|weight|radius)|ambient\s+occlusion|normal\s+map|bump\s+map|roughness\s*[:=]?\s*0?\.\d+|metallic\s*[:=]?\s*0?\.\d+|ior\s*[:=]?\s*1\.\d+|specular\s+lobe)\b/iu.test(cleanAll)) {
    emit(result, CODE_REGISTRY.opticsContract, "3D/OpenPBR shader jargon leaked into a still photography prompt.", {
      hint: "Translate shader parameters into visible photographic light response (specular ribbon, matte diffuse, edge fuzz, faint AR reflection) bound to the owning layer (editorial/photo-results.md §재질·마감).",
    });
  }
}

const VIDEO_ENGINES = new Set(["video", "seedance", "grok-video", "genjutsu", "gemini-omni", "veo"]);
const VIDEO_STILL_BLEED_CHECKS = [
  { label: "Ultra-realistic 8K", re: /\bUltra-realistic\s+8K\b/iu },
  { label: "8K photographic detail", re: /\b8K\s+photographic\s+detail\b/iu },
  { label: "real pores on the skin", re: /\breal\s+pores\s+on\s+the\s+skin\b/iu },
  { label: "still-photo ## Identity Reference / ## Finish heading", re: /^##\s+(?:Identity Reference|Finish)\b/imu },
  { label: "frozen pose", re: /\bfrozen\s+pose\b/iu },
];
const VIDEO_SILENCE_RE = /\b(?:completely\s+silent|no\s+audio|no\s+sound|without\s+(?:any\s+)?sound|no\s+dialogue(?:\s*(?:or|,|and)\s*(?:ambient\s+sound|music))?|mute|silent\s+clip)\b|무음|소리\s*없이|대사와\s*음악\s*없이|오디오\s*없음/iu;
const VIDEO_NEGATED_AUDIO_EN_RE = /\b(?:with\s+no|without|no)\s+(?:(?!(?:\b(?:but|however|yet|while|instead|except)\b|[.!?\n;]))[\s\S])*?(?:dialogue|ambient\s+sound|background\s+music|music|audio|sound\s+effects?|sound|narration|voiceover|sfx)\b(?:\s*(?:,|or|and|nor)\s*(?:ambient\s+sound|background\s+music|music|audio|sound\s+effects?|sound|narration|voiceover|sfx|dialogue)\b)*/giu;
const VIDEO_NEGATED_AUDIO_KO_RE = /(?:대사와\s*음악|배경\s*음악|배경음|효과음|내레이션|대사|음악|소리|오디오)(?:과|와|이나|나|,|\s)*(?:대사와\s*음악|배경\s*음악|배경음|효과음|내레이션|대사|음악|소리|오디오)?\s*(?:없이|없음)/giu;
const VIDEO_AFFIRMATIVE_AUDIO_RE = /\b(?:dialogue\s*:|(?:says|speaks|whispers|shouts)\s+["“]|voiceover\b|narration\b|upbeat\s+music\b|background\s+music\b|soundtrack\b|music\s+plays\b|bgm\b|sound\s+effects?\b|ambient\s+footsteps\b)\b|배경\s*음악|배경음|효과음|내레이션/giu;
const VIDEO_MALFORMED_IMAGE_TAG_RE = /<IMAGE_(?![0-9]+>)[^>]*>/gu;
const VIDEO_IMAGE_TAG_G_RE = /<IMAGE_(\d+)>/gu;
const VIDEO_REF_ONLY_RE = /\b(?:character\s+reference|style\s+reference|ref(?:erence)?\s+only|reference\s+image)\b/iu;
const VIDEO_FIRST_FRAME_RE = /\b(?:first\s+frame|starting\s+frame)\b/iu;
const VIDEO_CLAUSE_SPLIT_RE = /[,;]|\b(?:and|while|with|but)\b/giu;
const VIDEO_BEAT_MARKER_G_RE = /\b(?:Shot|Scene|Cut)\s*\d+\b|\b\d+(?:\.\d+)?s?\s*[-–~]\s*\d+(?:\.\d+)?s\b|\b\d+(?:\.\d+)?s\s*[-–~]\s*\d+(?:\.\d+)?s?\b/giu;
const VIDEO_TIMESTAMP_RANGE_G_RE = /\b\d+(?:\.\d+)?s?\s*[-–~]\s*\d+(?:\.\d+)?s?\b/giu;
const VIDEO_SHORT_CLIP_RE = /\b(?:[1-5])\s*(?:-|\s)?seconds?\b|(?<![-–~.\d])\b[1-5]s\b(?![-–~])|(?<![0-9.])[1-5]초/iu;

function lastClause(text) {
  const parts = text.split(VIDEO_CLAUSE_SPLIT_RE);
  return parts.at(-1) ?? "";
}

function firstClause(text) {
  return text.split(VIDEO_CLAUSE_SPLIT_RE)[0] ?? "";
}

function inspectVideo(result, text) {
  const stillBleedHits = VIDEO_STILL_BLEED_CHECKS.filter((item) => item.re.test(text)).map((item) => item.label);
  if (stillBleedHits.length) {
    emit(result, CODE_REGISTRY.videoStillBleed, `Still-photo boilerplate leaked into video prompt (${stillBleedHits.join(", ")}).`, {
      evidence: stillBleedHits,
      hint: "Remove still-photo-only boilerplate (8K pores, ## Identity Reference, ## Finish, frozen pose) and describe temporal motion instead.",
    });
  }

  if (VIDEO_SILENCE_RE.test(text)) {
    const remainingAudio = text
      .replace(VIDEO_NEGATED_AUDIO_EN_RE, " ")
      .replace(VIDEO_NEGATED_AUDIO_KO_RE, " ");
    const audioHits = snippets(VIDEO_AFFIRMATIVE_AUDIO_RE, remainingAudio);
    if (audioHits.length) {
      emit(result, CODE_REGISTRY.videoAudioConflict, `Silence cue conflicts with affirmative audio (${[...new Set(audioHits)].slice(0, 3).join(" | ")}).`, {
        evidence: [...new Set(audioHits)].slice(0, 3),
        hint: "Either remove the silence cue or remove the spoken dialogue, music, or sound effects so audio direction does not contradict itself.",
      });
    }
  }

  if (result.engine === "gemini-omni" || result.engine === "veo") {
    const foreignTags = snippets(/<(?:IMAGE|AUDIO)_\d+>|@(?:Image|Video|Audio)\s*\d+\b/giu, text);
    if (foreignTags.length) {
      emit(result, CODE_REGISTRY.videoSlotConflict, `Foreign reference slot syntax (${[...new Set(foreignTags)].join(" | ")}) used in ${result.engine} prompt.`, {
        evidence: [...new Set(foreignTags)],
        hint: "Describe attached reference roles in plain English prose (for example, 'the attached style-key image') instead of <IMAGE_N> or @Image N tags (gemini-omni.md).",
      });
    }
  } else if (result.engine === "seedance") {
    const grokTags = snippets(/<IMAGE_\d+>/gu, text);
    if (grokTags.length) {
      emit(result, CODE_REGISTRY.videoSlotConflict, `Grok <IMAGE_N> tag(s) used in Seedance prompt (${[...new Set(grokTags)].join(" | ")}).`, {
        evidence: [...new Set(grokTags)],
        hint: "Use Dreamina @Image N syntax or plain reference descriptions instead of Grok <IMAGE_N> tags in Seedance prompts.",
      });
    }
  } else {
    const malformed = snippets(VIDEO_MALFORMED_IMAGE_TAG_RE, text);
    if (malformed.length) {
      emit(result, CODE_REGISTRY.videoSlotConflict, `Malformed <IMAGE_...> slot tag (${[...new Set(malformed)].join(" | ")}).`, {
        evidence: [...new Set(malformed)],
        hint: "Use exact numbered tags (<IMAGE_0> for first frame, <IMAGE_1>+ for reference images).",
      });
    } else if (result.engine === "grok-video" || result.engine === "video") {
      let image0RefOnly = false;
      let laterFirstFrame = false;
      for (const sentence of text.split(/[.!?\n]+/u)) {
        const matches = [...sentence.matchAll(VIDEO_IMAGE_TAG_G_RE)];
        if (!matches.length) continue;
        for (let i = 0; i < matches.length; i += 1) {
          const match = matches[i];
          const num = Number(match[1]);
          const prevEnd = i === 0 ? 0 : matches[i - 1].index + matches[i - 1][0].length;
          const nextStart = i + 1 < matches.length ? matches[i + 1].index : sentence.length;
          const left = lastClause(sentence.slice(prevEnd, match.index));
          const right = firstClause(sentence.slice(match.index + match[0].length, nextStart));
          const localClause = `${left} ${match[0]} ${right}`;
          if (num === 0 && VIDEO_REF_ONLY_RE.test(localClause)) image0RefOnly = true;
          if (num >= 1 && VIDEO_FIRST_FRAME_RE.test(localClause)) laterFirstFrame = true;
        }
      }
      if (laterFirstFrame) {
        const detail = image0RefOnly
          ? "<IMAGE_0> is labeled as a reference-only image while <IMAGE_1>+ is claimed as the first/starting frame."
          : "<IMAGE_1>+ is labeled as the first/starting frame instead of <IMAGE_0>.";
        emit(result, CODE_REGISTRY.videoSlotConflict, detail, {
          hint: "In Grok Video 1.5, <IMAGE_0> is the first-frame image slot and <IMAGE_1>+ are reference images.",
        });
      }
    }
  }

  if (result.engine === "veo") {
    const quotedSpeech = snippets(/\b(?:says|speaks|whispers|shouts|asks|replies|mutters)\s*(?::\s*)?["“][^"”\n]{2,}["”]/giu, text);
    if (quotedSpeech.length) {
      emit(result, CODE_REGISTRY.veoDialogueQuotes, `Veo spoken dialogue wrapped in quotation marks (${[...new Set(quotedSpeech)].slice(0, 2).join(" | ")}).`, {
        evidence: [...new Set(quotedSpeech)].slice(0, 2),
        hint: "Use a colon without quotation marks for Veo 3.1 spoken dialogue (for example, She says: ...) to reduce burned-in caption artifacts (gemini-omni.md, surface-evidence.md §7).",
      });
    }
  }

  const durationText = text.replace(VIDEO_TIMESTAMP_RANGE_G_RE, " ");
  if (VIDEO_SHORT_CLIP_RE.test(durationText)) {
    const beats = new Set(
      [...text.matchAll(VIDEO_BEAT_MARKER_G_RE)].map((match) => match[0].toLowerCase().replace(/\s+/gu, " ").trim()),
    );
    if (beats.size >= 4) {
      emit(result, CODE_REGISTRY.videoBeatOverload, `Short clip (<=5s) packs ${beats.size} explicit shot/timestamp beats.`, {
        evidence: [...beats].slice(0, 6),
        hint: "Keep a <=5s clip to 1–3 clear sequential beats or extend clip duration.",
      });
    }
  }
}

const SANITIZE_QUALITY_SOUP_RE = /(?:^|,\s*|\.\s*)\b(?:masterpiece|best\s+quality|ultra[- ]detailed|award[- ]winning\s+photography|trending\s+on\s+artstation|unreal\s+engine(?:\s*\d+)?|octane\s+render)\b(?=\s*(?:[,.;]|$))/giu;
const SANITIZE_MJ_TAIL_FLAGS_RE = /\s+(?:--(?:ar\s+\d+[:：]\d+|v\s+\d+(?:\.\d+)?|raw|style\s+\S+|stylize\s+\d+|s\s+\d+|q\s+\d+(?:\.\d+)?|chaos\s+\d+)\b)+/giu;
const SANITIZE_STANDALONE_RATIO_TAIL_RE = /(?:^|\s+)(?:(?:aspect\s+ratio|ar|비율)\s*[:：=]\s*\d+\s*[:：]\s*\d+)\.?\s*$/imu;
const SANITIZE_WEIGHT_RE = /\(([^():\r\n]{1,60}):\s*\d+(?:\.\d+)?\)/gu;
const SANITIZE_QUOTED_SPAN_RE = /"[^"\r\n]*"|“[^”\r\n]*”|‘[^’\r\n]*’|「[^」\r\n]*」|『[^』\r\n]*』/gu;
const SANITIZE_PLACEHOLDER_RESTORE_RE = /\uE000Q(\d+)\uE001/gu;

export function sanitizePrompt(input, options = {}) {
  const profile = options.profile ?? "native";
  const surface = options.surface ?? "s3";
  const engine = options.engine ?? (profile === "assembled" && surface === "s2" ? "unknown" : "gpt-image");
  const applied = [];
  let text = String(input ?? "");

  if (text.startsWith("\uFEFF")) {
    text = text.slice(1);
    applied.push("strip_bom");
  }
  if (/\r/u.test(text) || /[ \t]+$/mu.test(text)) {
    text = text.replace(/\r\n?/gu, "\n").replace(/[ \t]+$/gmu, "");
    applied.push("normalize_line_endings");
  }
  const quotedSpans = [];
  text = text.replace(SANITIZE_QUOTED_SPAN_RE, (span) => {
    const token = `\uE000Q${quotedSpans.length}\uE001`;
    quotedSpans.push(span);
    return token;
  });
  if (COH_DECIMAL_RE.test(text)) {
    text = text.replace(/(\d)。(\d)/gu, "$1.$2");
    applied.push("fix_ideographic_decimal");
  }
  if (engine !== "midjourney" && SANITIZE_WEIGHT_RE.test(text)) {
    SANITIZE_WEIGHT_RE.lastIndex = 0;
    text = text.replace(SANITIZE_WEIGHT_RE, "$1");
    applied.push("strip_weighting_syntax");
  }
  if (engine !== "midjourney" && SANITIZE_MJ_TAIL_FLAGS_RE.test(text)) {
    SANITIZE_MJ_TAIL_FLAGS_RE.lastIndex = 0;
    text = text.replace(SANITIZE_MJ_TAIL_FLAGS_RE, "");
    applied.push("strip_midjourney_flags");
  }
  if (SANITIZE_QUALITY_SOUP_RE.test(text)) {
    SANITIZE_QUALITY_SOUP_RE.lastIndex = 0;
    text = text
      .replace(SANITIZE_QUALITY_SOUP_RE, "")
      .replace(/^[.,;\s]+/gmu, "")
      .replace(/,\s*,+/gu, ",")
      .replace(/[.,;]\s*\.(?=\s|$)/gu, ".")
      .replace(/\s+([,.;!?])/gu, "$1");
    applied.push("strip_quality_tag_soup");
  }
  if ((surface === "s2" || profile === "assembled" || engine === "seedream" || engine === "soul") && SANITIZE_STANDALONE_RATIO_TAIL_RE.test(text)) {
    text = text.replace(SANITIZE_STANDALONE_RATIO_TAIL_RE, "");
    applied.push("strip_standalone_ratio_tail");
  }
  if (engine === "seedream" || engine === "soul") {
    const hadHeadingsOrBreaks = /^##\s+/mu.test(text) || /\n/u.test(text.trim());
    if (hadHeadingsOrBreaks) {
      const lines = text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !/^##\s+/u.test(line))
        .map((line) => {
          const m = /^([^—\n]{1,64}?)\s+—\s+(.+)$/u.exec(line);
          if (!m) return /[.!?。]$/u.test(line) ? line : `${line}.`;
          const head = m[1].trim();
          const desc = m[2].trim();
          const merged = desc.toLowerCase().includes(head.toLowerCase()) ? desc : `${head}, ${desc.charAt(0).toLowerCase()}${desc.slice(1)}`;
          return /[.!?。]$/u.test(merged) ? merged : `${merged}.`;
        });
      text = lines.join(" ");
      applied.push("flatten_single_paragraph");
    }
  }
  const collapsed = text
    .replace(/[ \t]{2,}/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  if (collapsed !== text) {
    text = collapsed;
    applied.push("collapse_whitespace");
  }
  if (quotedSpans.length) {
    text = text.replace(SANITIZE_PLACEHOLDER_RESTORE_RE, (_, idx) => quotedSpans[Number(idx)]);
  }

  return {
    prompt: text,
    changed: applied.length > 0,
    applied_fixes: applied,
  };
}

export function checkText(input, options = {}) {
  const result = textResult(options);
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  measure(text, result, options);
  const views = copyViews(text);
  const { quotes } = views;
  const instruction = withoutFinishEightK(views.instruction);
  const structured = result.profile === "native" && structuredBody(text);
  if (isEmpty(text, quotes) && !structured) {
    emit(result, CODE_REGISTRY.empty, "The prompt has no depictable content or nonempty quoted copy.", {
      hint: "Provide non-empty visual content or quoted copy to render.",
    });
    return result;
  }
  if (VIDEO_ENGINES.has(result.engine)) {
    if (structured) {
      emit(result, CODE_REGISTRY.structured, "A structured request body is not a natural-language video prompt.", {
        hint: "Provide natural-language prompt text here, or use --manifest for JSONL rows.",
      });
      return result;
    }
    inspectCopy(result, quotes, instruction);
    inspectSyntax(result, instruction);
    inspectDocumentContracts(result, text, instruction);
    inspectVideo(result, text);
    return result;
  }
  const words = text.trim().split(/\s+/u).length;
  if (result.engine === "seedream" && words >= 600) {
    emit(result, CODE_REGISTRY.engineWords, `Seedream: ${words} words; the published guidance is under 600 English words (surfaces.md §0-1).`, {
      hint: "Trim secondary modifiers and second sentences per layer while keeping Optics, Light, and requested props (engine-levers.md §3).",
    });
  }
  // Seedream headings organize the prompt. Original-language names belong in its body.
  const mixBody = result.engine === "seedream" ? instruction.replace(/^##[^\S\r\n]+[^\r\n]+$/gmu, "") : instruction;
  if (options.sourceText !== undefined) inspectDropped(result, mixBody, options.sourceText);
  if (result.profile === "native" && result.engine !== "gpt-image") {
    // Other engines run inspectCoherence, inspectEngineMix, and engine-agnostic document contracts (syntax placeholders/weights, safety, copy-ban conflicts).
    inspectCoherence(result, text, instruction);
    inspectEngineMix(result, mixBody, options.sourceText);
    inspectDocumentContracts(result, text, instruction);
    return result;
  }
  if (result.profile === "assembled" && result.engine === "midjourney") {
    emit(result, CODE_REGISTRY.engineScope, `단어 수: ${words}. This checker does not judge Midjourney syntax; the length limits (channel, machine contract, engine writing cap) still apply. See surfaces.md §0-1.`, {
      hint: "Use --profile native --engine midjourney for Midjourney prose, or use --engine gpt-image for assembled checks.",
    });
    inspectCoherence(result, text, instruction);
    return result;
  }
  if (structured) {
    emit(result, CODE_REGISTRY.structured, "A structured request body is not a natural-language image prompt.", {
      hint: "Provide natural-language prompt text here, or use --manifest for JSONL rows or contracts/validate.py for S1 bundles.",
    });
    return result;
  }
  inspectCopy(result, quotes, instruction);
  inspectSyntax(result, instruction);
  inspectPhrasing(result, instruction);
  inspectNoise(result, instruction);
  inspectSkinRepeat(result, instruction);
  inspectCoherence(result, text, instruction);
  inspectDocumentContracts(result, text, instruction);
  if (result.engine === "gpt-image") inspectMix(result, instruction);
  if (result.profile === "assembled") inspectPortrait(result, instruction);
  return result;
}

export function checkManifest(input, options = {}) {
  const profile = options.profile ?? "native";
  const result = { ok: true, mode: "manifest", profile, scope: scope(), errors: [], warnings: [], rows: [], summary: { total: 0, passed: 0, failed: 0 } };
  const ids = new Set();
  const lines = input.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    const row = { line: index + 1, id: null, ok: true, length: null, errors: [], warnings: [], profile };
    result.rows.push(row);
    let record;
    try {
      record = JSON.parse(lines[index]);
    } catch {
      emit(row, CODE_REGISTRY.parse, `Invalid JSON on line ${row.line}.`);
      continue;
    }
    if (record === null || typeof record !== "object" || Array.isArray(record)) {
      emit(row, CODE_REGISTRY.notObject, `Line ${row.line} must contain an object.`);
      continue;
    }
    row.id = typeof record.id === "string" ? record.id.trim() : null;
    if (!row.id) emit(row, CODE_REGISTRY.missingField, `Line ${row.line} needs a nonblank string field: id.`);
    const field = Object.hasOwn(record, "prompt") ? "prompt" : "full_prompt";
    if (typeof record[field] !== "string" || !record[field].trim()) emit(row, CODE_REGISTRY.missingField, `Line ${row.line} needs a nonblank string field: ${field}.`);
    if (row.id) {
      if (ids.has(row.id)) emit(row, CODE_REGISTRY.duplicateId, `Duplicate id on line ${row.line}: ${row.id}`);
      ids.add(row.id);
    }
    if (!row.ok) continue;
    const checked = checkText(record[field], { ...options, manifest: true });
    Object.assign(row, { ok: checked.ok, length: checked.length, errors: checked.errors, warnings: checked.warnings });
    for (const name of checked.scope.unchecked) if (name === "layer_line_checks" || name === "lexicon_checks") noteUnchecked(result, name);
  }
  for (const row of result.rows) delete row.profile;
  if (!result.rows.length) emit(result, CODE_REGISTRY.manifestEmpty, "The manifest has no nonblank rows.");
  result.summary.total = result.rows.length;
  result.summary.passed = result.rows.filter((row) => row.ok).length;
  result.summary.failed = result.summary.total - result.summary.passed;
  result.ok = result.errors.length === 0 && result.summary.total > 0 && result.summary.failed === 0;
  return result;
}

async function fileText(path) {
  if (!(await stat(path)).isFile()) throw new Error("Input is not a regular file.");
  return readFile(path, "utf8");
}

export async function execute(args, stdinText) {
  const { options, errors } = parseFlags(args);
  if (errors.length) return { ...textResult(options), ok: false, errors };
  let input;
  try {
    if (options.manifest !== undefined || options.input !== undefined) {
      input = await fileText(options.manifest ?? options.input);
    } else if (stdinText !== undefined) {
      input = stdinText;
    } else {
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
      input = Buffer.concat(chunks).toString("utf8");
    }
  } catch (error) {
    const result = options.manifest !== undefined
      ? { ok: false, mode: "manifest", profile: options.profile, scope: scope(), errors: [], warnings: [], rows: [], summary: { total: 0, passed: 0, failed: 0 } }
      : textResult(options);
    emit(result, CODE_REGISTRY.unreadable, `Cannot read input: ${error.message}`, {
      hint: "Check that the input path exists and points to a regular readable file.",
    });
    return result;
  }
  if (options.source !== undefined) {
    try {
      options.sourceText = await fileText(options.source);
    } catch (error) {
      const result = textResult(options);
      emit(result, CODE_REGISTRY.unreadable, `Cannot read the source layer prompt: ${error.message}`, {
        hint: "Check that the --source path exists and points to a regular readable file.",
      });
      return result;
    }
  }
  if (options.sanitize) {
    const sanitized = sanitizePrompt(input, options);
    const result = checkText(sanitized.prompt, options);
    result.sanitized_prompt = sanitized.prompt;
    result.applied_fixes = sanitized.applied_fixes;
    return result;
  }
  return options.manifest !== undefined ? checkManifest(input, options) : checkText(input, options);
}

function codeSet(result, kind) {
  return new Set([...(result[kind] ?? []), ...(result.rows ?? []).flatMap((row) => row[kind])].map((item) => item.code));
}

function compare(result, expect) {
  const actualErrors = codeSet(result, "errors");
  const actualWarnings = codeSet(result, "warnings");
  const declaredErrors = new Set(expect.errors ?? []);
  const missingErrors = [...declaredErrors].filter((code) => !actualErrors.has(code));
  const extraErrors = [...actualErrors].filter((code) => !declaredErrors.has(code));
  const missingWarnings = (expect.warnings_include ?? []).filter((code) => !actualWarnings.has(code));
  const forbiddenWarnings = (expect.warnings_exclude ?? []).filter((code) => actualWarnings.has(code));
  const unchecked = result.scope?.unchecked ?? [];
  const missingUnchecked = (expect.unchecked_include ?? []).filter((name) => !unchecked.includes(name));
  const forbiddenUnchecked = (expect.unchecked_exclude ?? []).filter((name) => unchecked.includes(name));
  const ok = result.ok === expect.ok && [missingErrors, extraErrors, missingWarnings, forbiddenWarnings, missingUnchecked, forbiddenUnchecked].every((items) => items.length === 0);
  return { ok, missingErrors, extraErrors, missingWarnings, forbiddenWarnings, missingUnchecked, forbiddenUnchecked };
}

async function fixtureFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...await fixtureFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

export async function runHarness(casesPath = process.env.MPW_PROMPT_CHECK_CASES ?? defaultCases, writeLine = console.log) {
  let harnessFailed = false;
  const fail = (code, message) => {
    harnessFailed = true;
    writeLine(`${code}: ${message}`);
  };
  const first = CODE_REGISTRY.flag.code;
  const second = CODE_REGISTRY.empty.code;
  const fake = { ok: false, errors: [{ code: first }, { code: second }], warnings: [] };
  if (compare(fake, { ok: false, errors: [first] }).ok ||
      compare({ ...fake, errors: [{ code: first }] }, { ok: false, errors: [first, second] }).ok) {
    fail(HARNESS_CODES.selfCheck, "The error-set comparator accepted an extra or missing code.");
  }
  // The lexicon sets the layer-line checks read must not be empty, and a missing reference root must give null, which the result reports as unchecked (lexicon_checks).
  const mix = mixSources();
  const emptySets = !mix ? ["mixSources"] : Object.entries({ known: mix.known, rowsByToken: mix.rowsByToken, rowsByName: mix.rowsByName, phrases: mix.phrases, jpPhrases: mix.jpPhrases, KRCN: mix.photo.KRCN, JP: mix.photo.JP, finish: mix.finish, owners: mix.owners })
    .filter(([, set]) => (set.size ?? set.length) === 0).map(([name]) => name);
  if (emptySets.length) fail(HARNESS_CODES.selfCheck, `The mix sources read nothing for: ${emptySets.join(", ")}.`);
  if (readMixSources(resolve(dirname(modulePath), "no-such-reference-root")) !== null) fail(HARNESS_CODES.selfCheck, "A missing reference root must make the mix sources null.");
  let cases;
  try {
    cases = JSON.parse(await fileText(casesPath));
  } catch (error) {
    fail(HARNESS_CODES.selfCheck, `Cannot load cases: ${error.message}`);
    cases = [];
  }
  if (!Array.isArray(cases) || cases.length === 0) {
    fail(HARNESS_CODES.empty, "Cases must be a nonempty array.");
    cases = [];
  }
  const base = dirname(resolve(casesPath));
  const registered = new Set();
  const names = new Set();
  const expectedCodes = new Set();
  const planned = new Array(cases.length);
  const work = [];
  for (let i = 0; i < cases.length; i += 1) {
    const item = cases[i];
    if (!item || typeof item.case !== "string" || typeof item.input !== "string" ||
        !Array.isArray(item.args) || !item.args.every((arg) => typeof arg === "string") ||
        !item.expect || typeof item.expect.ok !== "boolean" ||
        ["errors", "warnings_include", "warnings_exclude", "unchecked_include", "unchecked_exclude"].some((key) => item.expect[key] !== undefined &&
          (!Array.isArray(item.expect[key]) || !item.expect[key].every((code) => typeof code === "string")))) {
      planned[i] = { valid: false };
      continue;
    }
    const dup = names.has(item.case);
    names.add(item.case);
    const input = resolve(base, item.input);
    registered.add(input);
    for (const code of [...(item.expect.errors ?? []), ...(item.expect.warnings_include ?? [])]) expectedCodes.add(code);
    // A --source file is named relative to the cases file, like the input.
    const args = item.args.map((arg, index) => (item.args[index - 1] === "--source" ? resolve(base, arg) : arg));
    const entry = { valid: true, dup, item, cmdArgs: [...args, input], result: null };
    planned[i] = entry;
    work.push(entry);
  }
  const concurrency = Math.min(16, Math.max(1, work.length));
  let cursor = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= work.length) return;
      work[idx].result = await execute(work[idx].cmdArgs);
    }
  }));
  let passed = 0;
  for (const entry of planned) {
    if (!entry.valid) {
      fail(HARNESS_CODES.selfCheck, "Invalid case record.");
      continue;
    }
    if (entry.dup) fail(HARNESS_CODES.selfCheck, `Duplicate case name: ${entry.item.case}`);
    const comparison = compare(entry.result, entry.item.expect);
    if (comparison.ok) {
      passed += 1;
      writeLine(`PASS ${entry.item.case}`);
    } else {
      writeLine(`FAIL ${entry.item.case}: ok actual=${entry.result.ok} expected=${entry.item.expect.ok}; missing errors=[${comparison.missingErrors}]; undeclared errors=[${comparison.extraErrors}]; missing warnings=[${comparison.missingWarnings}]; forbidden warnings=[${comparison.forbiddenWarnings}]; missing unchecked=[${comparison.missingUnchecked}]; forbidden unchecked=[${comparison.forbiddenUnchecked}]`);
    }
  }
  const directories = await Promise.all(["pass", "fail"].map(async (name) => {
    const directory = resolve(base, name);
    return { directory, files: await fixtureFiles(directory) };
  }));
  if (directories.some(({ files }) => files !== null)) {
    for (const { directory, files: found } of directories) {
      const files = found ?? [];
      for (const file of files) {
        if (!registered.has(file)) fail(HARNESS_CODES.unregistered, relative(base, file));
      }
      for (const file of registered) {
        const location = relative(directory, file);
        if (location && !location.startsWith(`..${sep}`) && location !== ".." && !isAbsolute(location) &&
            !location.split(sep).some((part) => part.startsWith(".")) && !files.includes(file)) {
          fail(HARNESS_CODES.unregistered, `Registered fixture does not exist: ${relative(base, file)}`);
        }
      }
    }
  }
  const uncovered = [...entriesByCode.keys()].filter((code) => !expectedCodes.has(code));
  if (uncovered.length) writeLine(`${HARNESS_CODES.uncovered}: ${uncovered.join(", ")}`);
  writeLine(`${passed}/${cases.length} cases passed`);
  return { ok: !harnessFailed && passed === cases.length, passed, total: cases.length, uncovered };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

export const USAGE = `usage: node scripts/check_prompt.mjs [<prompt-file> | --file <prompt-file>] [options]
  The prompt file is a positional argument or --file; with neither, the prompt is read from stdin.
  The result is JSON (ok, errors, warnings); the exit code is 1 when ok is false.
  --profile native|assembled     native (default) is a natural-language prompt; assembled is machine-assembled handoff text
  --surface s1|s2|s3             the execution surface
  --engine gpt-image|unknown|midjourney|higgsfield|seedream|nano-banana|soul|video|seedance|grok-video|genjutsu|gemini-omni|veo
  --channel unbounded|bounded    --channel-limit <bytes>  (UTF-8 bytes; default S3 channel: 10000; bounded: 2000)
  --source <layer-prompt-file>   with --engine seedream|midjourney|soul: the GPT Image layer prompt this flattened prompt was made from; its original-language names must survive (nano-banana: accepted, not read)
  --manifest <file>              check a JSON-lines manifest instead of one prompt
  --sanitize [--print-sanitized] apply mechanical meaning-preserving fixes first (or print the sanitized prompt text)
  --test                         run the built-in cases (used alone)
  --help                         this text`;

export async function runCli(args = process.argv.slice(2), io = process) {
  const writeOut = (line) => io.stdout.write(`${line}\n`);
  if (args.includes("--help") || args.includes("-h")) {
    writeOut(USAGE);
    return 0;
  }
  if (args.length === 1 && args[0] === "--test") {
    const result = await runHarness(undefined, writeOut);
    return result.ok ? 0 : 1;
  }
  const result = await execute(args);
  if (args.includes("--print-sanitized") && typeof result.sanitized_prompt === "string") {
    writeOut(result.sanitized_prompt);
  } else {
    writeOut(JSON.stringify(result, null, 2));
  }
  return result.ok ? 0 : 1;
}

if (isMainModule()) {
  process.exitCode = await runCli();
}
