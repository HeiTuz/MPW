#!/usr/bin/env node
// Deterministically bridge a still-image prompt (Seedream single-paragraph or GPT Image layered)
// into a validated Image-to-Video (I2V) motion prompt without still-photo boilerplate bleed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";
import { loadAll, loadLayer, search } from "./find_tokens.mjs";

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

const CJK_CHAR_CLASS = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Hangul}\\u30fc\\u30fb〜";
const CJK_INLINE_GLOSS_RE = new RegExp(`[${CJK_CHAR_CLASS}]+(?:\\s+[${CJK_CHAR_CLASS}]+)*`, "gu");
const CJK_LEAD_PHRASE_RE = new RegExp(`\\b(?:For|In|With)\\s+[${CJK_CHAR_CLASS}][^,]{0,30},\\s*`, "gu");
const PERSON_DETECT_RE =
  /\b(?:wom[ae]n|m[ae]n|persons?|people|girls?|boys?|models?|she|he|her|his|students?|child|children)\b|인물|여성|남성|여자|남자/iu;
const RAIN_CUE_RE =
  /\brain(?:y|ing|drops?|fall|storm|streaked|slicked)?\b|(?<!\p{sc=Hangul})비(?:가|를|에|와|\s*오는)?(?!\p{sc=Hangul})|雨|\bumbrella\b|우산|傘|\bshinjuku\b|\bneon\b|네온/iu;

function hasPersonSubject(stillPrompt) {
  const withoutAntiCg = stillPrompt.replace(/\b(?:never|not)\s+an?\s+illustration[^.?!。\n]*/giu, " ");
  return PERSON_DETECT_RE.test(withoutAntiCg);
}

function durationArticle(duration, capitalized = false) {
  const isAn = /^(?:8|11|18)(?:$|\.)/u.test(String(duration).trim());
  if (capitalized) return isAn ? "An" : "A";
  return isAn ? "an" : "a";
}

const CURATED_I2V_GLOSS_ENTRIES = [
  ["성수동 노출콘크리트 카페", "Seongsu raw-concrete cafe"],
  ["니트 울 잔털 퍼즈", "fine wool surface fuzz"],
  ["광택 아세테이트 코트", "polished acetate clear coat"],
  ["무반사 광학 렌즈 투과", "anti-reflective optical lenses"],
  ["흰 무지 배경지", "seamless paper backdrop"],
  ["무지 배경지", "seamless backdrop"],
  ["점막 아이라인", "tightline"],
  ["은은한 광택", "subtle sheen"],
  ["눈높이 촬영", "eye level"],
  ["표정이 담담하다", "keeping a calm expression"],
  ["입꼬리가 살짝 올라간다", "the mouth corners lift slightly"],
  ["입꼬리가 살짝 올라가고", "the mouth corners lift slightly"],
  ["눈꺼풀이 나른하다", "heavy relaxed eyelids"],
  ["레이어드 컷", "layered cut"],
  ["네거티브 필", "negative fill"],
  ["바스트 샷", "bust shot"],
  ["턱 괴기", "chin-resting"],
  ["落地窗柔光", "soft floor-to-ceiling window light"],
  ["精纺高领羊绒衫", "fine-gauge merino wool turtleneck knit"],
  ["黑框方框眼镜", "black square eyeglasses"],
  ["标准至中长焦", "standard-to-short-telephoto"],
  ["窓格眼神光", "window-pane catchlight"],
  ["窗格眼神光", "window-pane catchlight"],
  ["やわらかい影", "soft shadows"],
  ["背景のボケ", "background bokeh"],
  ["シースルーバング", "see-through bangs"],
  ["パンフォーカス", "deep focus"],
  ["バストアップ", "waist-up"],
  ["カーディガン", "cardigan"],
  ["카디건", "cardigan"],
  ["가디건", "cardigan"],
  ["소프트박스", "softbox"],
  ["스트립박스", "stripbox"],
  ["로우번", "low bun"],
  ["맨손톱", "bare natural nails"],
  ["네일", "manicured nails"],
  ["꾸안꾸", "effortlessly understated"],
  ["반측면", "three-quarter"],
  ["아아", "iced black coffee"],
  ["桜色チーク", "soft sakura blush"],
  ["素肌感", "bare-skin"],
  ["豆沙唇", "rose-beige lip"],
  ["野生毛流感", "natural brushed brows"],
  ["胶片颗粒", "fine film grain"],
  ["自然透视", "natural perspective"],
  ["空気感", "air"],
  ["物思い", "pensive"],
  ["眼神光", "catchlight"],
  ["内眼线", "tightline"],
  ["卧蚕", "soft under-eye fullness"],
  ["西日", "late-afternoon"],
  ["高光", "highlights"],
  ["暗部", "shadows"],
  ["虚化", "background blur"],
  ["哑光", "matte"],
  ["大景深", "deep depth of field"],
  ["透け感", "sheer translucency"],
  ["余白", "negative space"],
  ["여백", "negative space"],
  ["윤기", "natural sheen"],
  ["질감", "texture"],
  ["실루엣", "silhouette"],
  ["선예도", "sharpness"],
  ["계조", "tonal gradation"],
  ["분위기", "atmosphere"],
  ["극사실", "ultra-realistic"],
  ["실사", "real"],
];

let cachedI2vGlossEntries = null;
function getI2vGlossEntries() {
  if (cachedI2vGlossEntries) return cachedI2vGlossEntries;
  const map = new Map();
  for (const [k, v] of CURATED_I2V_GLOSS_ENTRIES) {
    map.set(k, v);
  }
  const cjkRe = new RegExp(`[${CJK_CHAR_CLASS}]`, "u");
  for (const layer of loadAll()) {
    for (const row of layer.rows) {
      const enAlias = row.aliases.find(
        (a) => /^[A-Za-z][A-Za-z0-9\s-]{2,40}$/u.test(a.trim()) && !cjkRe.test(a),
      );
      if (!enAlias) continue;
      for (const name of [row.token, ...row.aliases]) {
        const trimmed = name.trim();
        if (trimmed.length >= 2 && cjkRe.test(trimmed) && !map.has(trimmed)) {
          map.set(trimmed, enAlias.trim().toLowerCase());
        }
      }
    }
  }
  cachedI2vGlossEntries = [...map.entries()].sort((a, b) => b[0].length - a[0].length);
  return cachedI2vGlossEntries;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripNativeGlossesToCleanEnglish(text) {
  let out = text.replace(CJK_LEAD_PHRASE_RE, "");
  for (const [token, gloss] of getI2vGlossEntries()) {
    if (!out.includes(token)) continue;
    out = out.replace(new RegExp(escapeRegExp(token), "gu"), ` ${gloss} `);
  }
  out = out
    .replace(CJK_INLINE_GLOSS_RE, " ")
    .replace(/\s*\(\s*[、,·\u30fb\u30fc\s-]*\)\s*/gu, " ")
    .replace(/\s{2,}/gu, " ");

  let prev;
  do {
    prev = out;
    out = out
      .replace(/\b([A-Za-z-]+(?:\s+[A-Za-z-]+){0,6})\s+\1\b/giu, "$1")
      .replace(/\ba\s+soft\s+shadows\b/giu, "soft shadows")
      .replace(/\bwindow-pane catchlight\s+catchlight\b/giu, "window-pane catchlight")
      .replace(/\banti-reflective optical lenses\s+clear optical glass\b/giu, "anti-reflective optical glass lenses")
      .replace(/\b(soft|clear|smooth|quiet|calm|clean|matte|fine|natural)\s+\1\b/giu, "$1")
      .replace(/\b(?:in|on|at|with|as|of|to|from|into|inside|under|for|by)\s+(?:(?:a|an|the|soft|subtle|quiet|calm|clean|clear|smooth|humid|gradual)\s+)?(?=[,.;!?]|$)/giu, "")
      .replace(/\b(?:in|on|at|with|as|of|to|from)\s*(?=[,.;!?]|$)/giu, "")
      .replace(/\b(?:in|on|at|with|as|of|to|from)\s+(?=\b(?:and|or|but)\b)/giu, "")
      .replace(/\b(?:a|an|the)\s*(?=[,.;!?]|$)/giu, "")
      .replace(/\s+([,.;:!?])/gu, "$1")
      .replace(/[,;:]+\s*([.!?])/gu, "$1")
      .replace(/([,;])\s*[,;]+/gu, "$1")
      .replace(/([.!?])(?:\s*[.!?])+/gu, "$1")
      .replace(/^[,;:\s]+/u, "")
      .replace(/\s{2,}/gu, " ");
  } while (out !== prev);

  return out.trim();
}

function extractSceneSummaryFromStill(stillPrompt) {
  const cleaned = stillPrompt.replace(/^\uFEFF/u, "").replace(/\r\n/gu, "\n");
  let working = cleaned;

  // If layered GPT-Image prompt, drop Identity Reference / Finish / Optics / Camera and preserve opener + subject/wardrobe/object + scene + light.
  if (/^##\s+/mu.test(working)) {
    const lines = working.split("\n");
    const openerParts = [];
    const primarySubjectParts = [];
    const secondarySubjectParts = [];
    const sceneParts = [];
    const lightParts = [];
    const seenSections = new Set();
    let skipSection = false;
    let currentSec = "opener";
    const skipSet = new Set(["identity reference", "finish", "optics", "camera", "keep", "attachments", "layout", "text"]);
    const secondarySubjectSecSet = new Set(["pose", "expression", "hair and makeup", "style", "legwear"]);
    const sceneSecRe = /\b(?:scene|background|setting|environment|surface|table|tabletop|floor|ground|backdrop|street|room|interior|exterior|window)\b/iu;
    const lightSecRe = /\blight(?:ing)?\b/iu;
    for (const rawLine of lines) {
      const hm = /^##\s+(.+?)\s*$/u.exec(rawLine);
      if (hm) {
        currentSec = hm[1].trim().toLowerCase();
        skipSection = skipSet.has(currentSec);
        continue;
      }
      if (skipSection || !rawLine.trim()) continue;
      const rhs = (rawLine.includes(" — ") ? rawLine.split(" — ").slice(1).join(" — ") : rawLine).trim();
      if (!rhs) continue;
      if (currentSec === "opener") {
        openerParts.push(rhs);
        continue;
      }
      if (seenSections.has(currentSec)) continue;
      seenSections.add(currentSec);
      if (lightSecRe.test(currentSec)) {
        if (lightParts.length < 1) lightParts.push(rhs);
      } else if (sceneSecRe.test(currentSec)) {
        if (sceneParts.length < 2) sceneParts.push(rhs);
      } else if (secondarySubjectSecSet.has(currentSec)) {
        secondarySubjectParts.push(rhs);
      } else {
        primarySubjectParts.push(rhs);
      }
    }
    const subjectParts = [
      ...primarySubjectParts.slice(0, 3),
      ...secondarySubjectParts.slice(0, Math.max(0, 2 - primarySubjectParts.length)),
    ];
    working = [...openerParts.slice(0, 1), ...subjectParts, ...sceneParts, ...lightParts].join(" ");
  } else {
    for (const re of STILL_BLEED_PATTERNS) working = working.replace(re, " ");
    const sentences = working
      .split(/(?<=[.?!])\s+/u)
      .map((s) => s.trim())
      .filter((s) => s && !/^Shot on\b/iu.test(s));
    const nonGeneric = sentences.filter(
      (s, idx) =>
        !(
          idx === 0 &&
          /^An?\s+(?:[\w-]+\s+){0,8}(?:photograph|snapshot|still|portrait)\.?$/iu.test(s) &&
          sentences.length > 1
        ),
    );
    const pool = nonGeneric.length ? nonGeneric : sentences;
    const chosen = [];
    if (pool[0]) chosen.push(pool[0]);
    const wardrobeOrProp = pool.find(
      (s) =>
        !chosen.includes(s) &&
        /\b(?:wears|coat|jacket|blazer|trench|dress|shirt|knit|turtleneck|sweater|trousers|eyeglasses|glasses|sunglasses|watch|cup|teacup|mug|umbrella|handbag|bag|book)\b/iu.test(
          s,
        ),
    );
    if (wardrobeOrProp) chosen.push(wardrobeOrProp);
    const lightSent = pool.find(
      (s) =>
        !chosen.includes(s) &&
        (/(?:\b(?:softbox|stripbox|sunlight|daylight|window\s+light|afternoon\s+sun|neon|lamplight|key\s+light|flash|strobe)\b|西日|落地窗柔光|侧光|逆光|柔光|斜陽|자연광|소프트박스|스트립박스|역광|측광|사광|네거티브\s*필|やわらかい影|眼神光)/iu.test(s)),
    );
    if (lightSent && chosen.length < 3) chosen.push(lightSent);
    if (chosen.length < 2 && pool[1] && !chosen.includes(pool[1])) chosen.push(pool[1]);
    working = chosen.join(" ");
  }

  for (const re of STILL_BLEED_PATTERNS) working = working.replace(re, " ");
  let summary = stripNativeGlossesToCleanEnglish(working);
  summary = summary
    .replace(/\bstill[- ]life\s+photograph\b/giu, "still-life scene")
    .replace(/\bportrait\s+photograph\b/giu, "portrait scene")
    .replace(/\b(?:photograph|snapshot)\b/giu, "scene")
    .replace(/\s{2,}/gu, " ")
    .trim();
  if (!summary) return "Holding the visual environment and lighting from the opening frame.";
  return /[.?!]$/u.test(summary) ? summary : `${summary}.`;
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

function inferDefaultsFromContext(stillPrompt, hasPerson) {
  const probe = stillPrompt.replace(/\b(?:no|without|zero)\s+[^.,;\n]*?\bneon\b/giu, " ");

  if (!hasPerson) {
    if (/\b(?:tea|teacup|cup|mug|coffee|espresso|bowl|kettle|pour)\b|차|茶|찻잔|珈琲|다도/iu.test(probe)) {
      return {
        camera: "呼吸感微推",
        subject: "茶烟袅袅",
        audio: "고요한 실내음",
      };
    }
    if (RAIN_CUE_RE.test(probe)) {
      return {
        camera: "카메라 고정",
        subject: "유리창 빗방울 흐름",
        audio: "细雨敲窗",
      };
    }
    if (/\b(?:watch|eyeglass|eyeglasses|glasses|acetate|bottle|perfume)\b|眼镜|안경|시계|향수/iu.test(probe)) {
      return {
        camera: "呼吸感微推",
        subject: "Product Turntable Spin",
        audio: "고요한 실내음",
      };
    }
    return {
      camera: "呼吸感微推",
      subject: "Dust Motes Drifting",
      audio: "고요한 실내음",
    };
  }

  if (RAIN_CUE_RE.test(probe)) {
    return {
      camera: "전면 후진 트래킹",
      subject: "유리창 빗방울 흐름",
      audio: "젖은 돌길 발소리",
    };
  }
  if (/\b(?:eyeglass|eyeglasses|glasses|acetate|watch)\b|眼镜|안경|시계/iu.test(probe)) {
    return {
      camera: "매크로 슬라이드",
      subject: "고개 돌리기",
      audio: "고요한 실내음",
    };
  }
  if (/\b(?:studio|headshot|backdrop|lookbook|catalog)\b|스튜디오|배경지/iu.test(probe)) {
    return {
      camera: "달리 인",
      subject: "시선 이동",
      audio: "고요한 실내음",
    };
  }
  if (/\b(?:cafe|café|coffee|tea|window)\b|카페|차|茶|珈琲|창가/iu.test(probe)) {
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

function buildEngineOpener(engine, duration, hasPerson) {
  const art = durationArticle(duration, false);
  const Art = durationArticle(duration, true);
  if (engine === "seedance") {
    return hasPerson
      ? `Using @Image 1 as the starting frame, keep the subject identity, wardrobe, and lighting continuity locked across ${art} ${duration}-second continuous motion clip.`
      : `Using @Image 1 as the starting frame, keep the object geometry, surface materials, and lighting continuity locked across ${art} ${duration}-second continuous motion clip.`;
  }
  if (engine === "grok-video" || engine === "video") {
    return hasPerson
      ? `Starting from <IMAGE_0> as the first frame across ${art} ${duration}-second continuous motion clip, maintain exact subject, garment, and lighting continuity.`
      : `Starting from <IMAGE_0> as the first frame across ${art} ${duration}-second continuous motion clip, maintain exact object placement, surface texture, and lighting continuity.`;
  }
  if (engine === "gemini-omni") {
    return hasPerson
      ? `${Art} ${duration}-second continuous motion clip anchored to the attached opening-frame image for subject identity, wardrobe, and spatial layout.`
      : `${Art} ${duration}-second continuous motion clip anchored to the attached opening-frame image for object geometry, tabletop placement, and lighting layout.`;
  }
  // veo
  return hasPerson
    ? `${Art} ${duration}-second 24fps cinema motion clip continuing seamlessly from the opening frame with consistent subject appearance, lighting, and spatial layout.`
    : `${Art} ${duration}-second 24fps cinema motion clip continuing seamlessly from the opening frame with consistent object texture, lighting, and spatial layout.`;
}

function buildEngineMotionBeats(engine, duration, subjLooks, camLooks) {
  const subjLower = subjLooks.charAt(0).toLowerCase() + subjLooks.slice(1);
  const camLower = camLooks.charAt(0).toLowerCase() + camLooks.slice(1);
  if (duration <= 5) {
    return `In a single smooth movement, ${subjLower} Meanwhile, ${camLower}`;
  }
  const mid = Math.max(1, Math.round(duration / 2));
  if (engine === "seedance") {
    return `Over the first half (0s-${mid}s), ${subjLower} Over the second half (${mid}s-${duration}s), ${camLower}`;
  }
  if (engine === "veo") {
    return `At 0s-${mid}s, ${camLower} At ${mid}s-${duration}s, ${subjLower}`;
  }
  if (engine === "gemini-omni") {
    return `First, ${subjLower} As the movement settles, ${camLower}`;
  }
  return `From 0s-${mid}s, ${subjLower} From ${mid}s-${duration}s, ${camLower}`;
}

function normalizeVeoDialogue(dialogue) {
  if (!dialogue || !dialogue.trim()) return "";
  let d = dialogue.trim();
  // Strip outer or spoken quotation marks so Veo 3.1 colon syntax never triggers coherence/veo-dialogue-quotes.
  d = d.replace(/^['‘](.+)['’]$/u, "$1");
  d = d.replace(/^((?:He|She|The\s+\w+)\s+(?:says|speaks|whispers|asks|replies)\s*:\s*)["“']?(.+?)["”']?$/iu, "$1$2");
  d = d.replace(/["“”]/gu, "").trim();
  d = d.replace(/[.?!]+$/u, "").trim();
  if (!/\b(?:says|speaks|whispers|asks|replies)\s*:/iu.test(d)) {
    d = `She says: ${d}`;
  }
  return `${d}.`;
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

  const hasPerson = hasPersonSubject(stillPrompt);
  const inferred = inferDefaultsFromContext(stillPrompt, hasPerson);
  const camCue = resolveVideoLexiconCue(options.cameraMotion, "camera-motion", inferred.camera);
  const subjCue = resolveVideoLexiconCue(options.subjectMotion, "subject-motion", inferred.subject);
  const audCue = resolveVideoLexiconCue(options.audioCue, "audio-cue", inferred.audio);

  const isSilent = /\b(?:complete silence|silent|no audio|no sound|mute)\b|무음|静音/iu.test(
    `${options.audioCue ?? ""} ${audCue.token ?? ""} ${audCue.looks}`,
  );
  if (isSilent && options.dialogue) {
    throw new Error("Cannot combine a silent audio cue with spoken --dialogue (coherence/video-audio-conflict).");
  }

  const opener = buildEngineOpener(engine, duration, hasPerson);
  const contextSentence = extractSceneSummaryFromStill(stillPrompt);
  const motionPart = buildEngineMotionBeats(engine, duration, subjCue.looks, camCue.looks);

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

function resolveInputFile(fileArg) {
  const direct = path.resolve(fileArg);
  if (fs.existsSync(direct)) return direct;
  const fromRoot = path.join(skillRoot, fileArg);
  if (fs.existsSync(fromRoot)) return fromRoot;
  return direct;
}

export function runCli(argv = process.argv.slice(2), stdinText) {
  try {
    const opts = parseArgs(Array.isArray(argv) ? argv : []);
    if (opts.help) return { status: 0, stdout: `${USAGE}\n`, stderr: "" };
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
