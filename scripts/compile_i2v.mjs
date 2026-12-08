#!/usr/bin/env node
// Deterministically bridge a still-image prompt (Seedream single-paragraph or GPT Image layered)
// into a validated Image-to-Video (I2V) motion prompt without still-photo boilerplate bleed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";
import { loadLayer, search } from "./find_tokens.mjs";

const SUPPORTED_VIDEO_ENGINES = new Set(["seedance", "grok-video", "gemini-omni", "veo", "video"]);

const STILL_BLEED_PATTERNS = [
  /Keep\s+参考人物の顔[^.?!。]*[.?!。]\s*/giu,
  /\bIf an attached image is provided,[\s\S]*?(?:shoulders|天鹅颈)\.\s*/giu,
  /\bUltra-realistic(?:\s+8K)?\s+photographic\s+detail[^.?!。]*[.?!。]\s*/giu,
  /\bThis is a real (?:person|photograph)[^.?!。]*[.?!。]\s*/giu,
  /\bA real (?:person|photograph)[^.?!。]*never an illustration[^.?!。]*[.?!。]\s*/giu,
  /\bThe whole frame reads as[^.?!。]*[.?!。]\s*/giu,
  /\bThe frame holds the (?:native )?resolution of[^.?!。]*[.?!。]\s*/giu,
  /\bfrozen\s+pose\b/giu,
  /\b8K\b/giu,
  /\breal\s+(?:skin\s+)?pores(?:\s+on\s+the\s+skin)?\b/giu,
];

const CJK_INLINE_GLOSS_RE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu;

function stripNativeGlossesToCleanEnglish(text) {
  return text
    .replace(/\b(?:For|In|With)\s+[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}][^,]{0,30},\s*/gu, "")
    .replace(CJK_INLINE_GLOSS_RE, " ")
    .replace(/\s*\(\s*[、,·\s]*\)\s*/gu, " ")
    .replace(/\s{2,}/gu, " ")
    .replace(/\s+([,.;:!?])/gu, "$1")
    .replace(/([,.;])\s*,/gu, "$1")
    .trim();
}

function extractSceneSummaryFromStill(stillPrompt) {
  const cleaned = stillPrompt.replace(/^\uFEFF/u, "").replace(/\r\n/gu, "\n");
  let working = cleaned;

  // If layered GPT-Image prompt, drop Identity Reference and Finish sections and take Scene + Light + Subject summary.
  if (/^##\s+/mu.test(working)) {
    const lines = working.split("\n");
    const kept = [];
    let skipSection = false;
    let currentSec = "opener";
    for (const rawLine of lines) {
      const hm = /^##\s+(.+?)\s*$/u.exec(rawLine);
      if (hm) {
        currentSec = hm[1].trim().toLowerCase();
        skipSection = currentSec === "identity reference" || currentSec === "finish" || currentSec === "optics";
        continue;
      }
      if (skipSection || !rawLine.trim()) continue;
      if (["opener", "scene", "light"].includes(currentSec)) {
        const rhs = rawLine.includes(" — ") ? rawLine.split(" — ").slice(1).join(" — ") : rawLine;
        kept.push(rhs.trim());
      }
    }
    working = kept.slice(0, 3).join(" ");
  } else {
    for (const re of STILL_BLEED_PATTERNS) working = working.replace(re, " ");
    const sentences = working
      .split(/(?<=[.?!])\s+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    // Keep opener/scene/light context (up to 2 non-boilerplate sentences), dropping static lens/still closer sentences.
    const picked = sentences
      .filter((s) => !/^(?:Shot on|A studio fashion|A 35mm|A photograph|An editorial)\b/iu.test(s))
      .slice(0, 2);
    working = (picked.length ? picked : sentences.slice(0, 1)).join(" ");
  }

  for (const re of STILL_BLEED_PATTERNS) working = working.replace(re, " ");
  let summary = stripNativeGlossesToCleanEnglish(working);
  summary = summary
    .replace(/\b(?:photograph|snapshot|still\s+life\s+photograph|portrait\s+photograph)\b/giu, "scene")
    .replace(/\s{2,}/gu, " ")
    .trim();
  if (!summary) return "Holding the visual environment and lighting from the opening frame,";
  return summary.endsWith(".") ? summary : `${summary}.`;
}

function resolveVideoLexiconCue(queryOrProse, layerSlug, fallbackToken) {
  if (queryOrProse && queryOrProse.trim()) {
    const q = queryOrProse.trim();
    const hits = search({ terms: [q], layers: [layerSlug], mode: "video" })[0]?.matches ?? [];
    if (hits.length > 0 && (hits[0].score >= 80 || q.length <= 24)) {
      return { token: hits[0].token, looks: hits[0].looks };
    }
    const clean = q.endsWith(".") ? q : `${q}.`;
    return { token: null, looks: clean };
  }
  const layer = loadLayer(layerSlug);
  const row = layer.rows.find((r) => r.token === fallbackToken) ?? layer.rows[0];
  return { token: row.token, looks: row.looks };
}

function inferDefaultsFromContext(stillPrompt) {
  const lower = stillPrompt.toLowerCase();
  if (/rain|비|雨|umbrella|우산|傘|shinjuku|neon|네온/u.test(lower)) {
    return {
      camera: "전면 후진 트래킹",
      subject: "유리창 빗방울 흐름",
      audio: "젖은 돌길 발소리",
    };
  }
  if (/studio|스튜디오|eyeglass|acetate|眼镜|안경|lookbook|catalog/u.test(lower)) {
    return {
      camera: "매크로 슬라이드",
      subject: "고개 돌리기",
      audio: "고요한 실내음",
    };
  }
  if (/cafe|café|카페|coffee|tea|차|茶|珈琲|창가|window/u.test(lower)) {
    return {
      camera: "달리 인",
      subject: "찻잔 들기",
      audio: "에스프레소 스팀과 잔 소리",
    };
  }
  return {
    camera: "달리 인",
    subject: "호흡 미세 움직임",
    audio: "고요한 실내음",
  };
}

function buildEngineOpener(engine, duration) {
  if (engine === "seedance") {
    return `Using @Image 1 as the starting frame, keep the subject identity, wardrobe, and lighting continuity locked across a continuous ${duration}-second motion clip.`;
  }
  if (engine === "grok-video" || engine === "video") {
    return `Starting from <IMAGE_0> as the first frame across a continuous ${duration}-second motion clip, maintain exact subject, garment, and lighting continuity.`;
  }
  if (engine === "gemini-omni") {
    return `Continuous ${duration}-second motion clip anchored to the attached opening-frame image for subject identity, wardrobe, and spatial layout.`;
  }
  // veo
  return `A ${duration}-second 24fps cinema motion clip continuing seamlessly from the opening frame with consistent lighting and spatial layout.`;
}

function normalizeVeoDialogue(dialogue) {
  if (!dialogue || !dialogue.trim()) return "";
  let d = dialogue.trim();
  // Strip outer or spoken quotation marks so Veo 3.1 colon syntax never triggers coherence/veo-dialogue-quotes.
  d = d.replace(/^((?:He|She|The\s+\w+)\s+(?:says|speaks|whispers|asks|replies)\s*:\s*)["“](.+)["”]$/iu, "$1$2");
  d = d.replace(/["“”]/gu, "");
  if (!/\b(?:says|speaks|whispers|asks|replies)\s*:/iu.test(d)) {
    d = `She says: ${d}`;
  }
  return d.endsWith(".") ? d : `${d}.`;
}

export function compileI2v(stillPrompt, options = {}) {
  if (typeof stillPrompt !== "string" || !stillPrompt.trim()) {
    throw new Error("stillPrompt must be a non-empty string.");
  }
  const engine = (options.engine ?? "seedance").toLowerCase();
  if (!SUPPORTED_VIDEO_ENGINES.has(engine)) {
    throw new Error(`Unsupported video engine "${engine}". Expected one of: ${[...SUPPORTED_VIDEO_ENGINES].join(", ")}.`);
  }
  const duration = Number(options.duration ?? 6);
  if (!Number.isFinite(duration) || duration < 1 || duration > 30) {
    throw new Error("--duration must be a number between 1 and 30 seconds.");
  }

  const inferred = inferDefaultsFromContext(stillPrompt);
  const camCue = resolveVideoLexiconCue(options.cameraMotion, "camera-motion", inferred.camera);
  const subjCue = resolveVideoLexiconCue(options.subjectMotion, "subject-motion", inferred.subject);
  const audCue = resolveVideoLexiconCue(options.audioCue, "audio-cue", inferred.audio);

  const isSilent = /\b(?:complete silence|silent|no audio|no sound|mute)\b|무음|静音/iu.test(
    `${options.audioCue ?? ""} ${audCue.token ?? ""} ${audCue.looks}`,
  );
  if (isSilent && options.dialogue) {
    throw new Error("Cannot combine a silent audio cue with spoken --dialogue (coherence/video-audio-conflict).");
  }

  const opener = buildEngineOpener(engine, duration);
  const contextSentence = extractSceneSummaryFromStill(stillPrompt);

  const mid = Math.max(1, Math.round(duration / 2));
  const motionPart =
    duration <= 5
      ? `In a single smooth movement, ${subjCue.looks.charAt(0).toLowerCase() + subjCue.looks.slice(1)} Meanwhile, ${camCue.looks.charAt(0).toLowerCase() + camCue.looks.slice(1)}`
      : `From 0s-${mid}s, ${subjCue.looks.charAt(0).toLowerCase() + subjCue.looks.slice(1)} From ${mid}s-${duration}s, ${camCue.looks.charAt(0).toLowerCase() + camCue.looks.slice(1)}`;

  const dialogueSentence =
    options.dialogue && !isSilent
      ? engine === "veo"
        ? normalizeVeoDialogue(options.dialogue)
        : `Spoken dialogue: "${options.dialogue.trim().replace(/^["“]|["”]$/gu, "")}".`
      : "";

  const audioSentence = isSilent
    ? "Complete silence throughout the clip, with no spoken dialogue, no sound effects, and no background music."
    : audCue.looks;

  const prompt = [opener, contextSentence, motionPart, dialogueSentence, audioSentence]
    .filter(Boolean)
    .join(" ")
    .replace(/\s{2,}/gu, " ")
    .trim();

  const validation = checkText(prompt, { engine, surface: "s3" });
  return {
    prompt,
    engine,
    duration,
    selected: {
      camera_motion: camCue.token,
      subject_motion: subjCue.token,
      audio_cue: audCue.token,
    },
    validation,
  };
}

export const USAGE = `usage: node scripts/compile_i2v.mjs [--engine seedance|grok-video|gemini-omni|veo|video] [--duration <sec>] [--camera-motion <query|text>] [--subject-motion <query|text>] [--audio <query|text>] [--dialogue <line>] [--json] [still-prompt-file]
  Bridge a still-image prompt (Seedream or layered GPT Image) into a validated I2V motion prompt.
  Reads stdin when no positional file path is given.`;

function parseArgs(argv) {
  const opts = {
    engine: "seedance",
    duration: 6,
    cameraMotion: null,
    subjectMotion: null,
    audioCue: null,
    dialogue: null,
    json: false,
    help: false,
    file: null,
  };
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
    const takes = {
      "--engine": "engine",
      "--duration": "duration",
      "--camera-motion": "cameraMotion",
      "--subject-motion": "subjectMotion",
      "--motion": "subjectMotion",
      "--audio": "audioCue",
      "--audio-cue": "audioCue",
      "--dialogue": "dialogue",
    };
    const eqIdx = arg.indexOf("=");
    const flag = eqIdx > 0 ? arg.slice(0, eqIdx) : arg;
    if (Object.hasOwn(takes, flag)) {
      const val = eqIdx > 0 ? arg.slice(eqIdx + 1) : argv[++i];
      if (val === undefined || val === "") throw new Error(`Missing value for ${flag}`);
      opts[takes[flag]] = flag === "--duration" ? Number(val) : val;
      continue;
    }
    if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    if (opts.file !== null) throw new Error("Only one positional file argument is accepted.");
    opts.file = arg;
  }
  return opts;
}

export function runCli(argv, stdinText = "") {
  try {
    const opts = parseArgs(argv);
    if (opts.help) return { status: 0, stdout: `${USAGE}\n`, stderr: "" };
    const input = opts.file ? fs.readFileSync(path.resolve(opts.file), "utf8") : stdinText;
    const res = compileI2v(input, opts);
    const stdout = opts.json ? `${JSON.stringify(res, null, 2)}\n` : `${res.prompt}\n`;
    return { status: res.validation.ok ? 0 : 1, stdout, stderr: "" };
  } catch (err) {
    return { status: 2, stdout: "", stderr: `compile_i2v: ${err.message}\n` };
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
  const needsStdin = !argv.includes("--help") && !argv.includes("-h") && !argv.some((a, i) => !a.startsWith("-") && !["--engine", "--duration", "--camera-motion", "--subject-motion", "--audio", "--audio-cue", "--dialogue"].includes(argv[i - 1]));
  const stdinText = needsStdin ? await readStdin() : "";
  const { status, stdout, stderr } = runCli(argv, stdinText);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = status;
}
