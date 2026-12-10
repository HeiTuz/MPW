#!/usr/bin/env node
// 4-axis parametric body-type specification for MPW (adult-only archetypes + custom axis overrides + minor-safe suppression).
//
//   node scripts/body_spec.mjs --list
//   node scripts/body_spec.mjs --gender female --body soft-curvy --json
//   node scripts/body_spec.mjs --gender male --height tall --frame broad --volume muscular --ratio v-taper --json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SEEDREAM_REF_FACE_ONLY =
  "Keep 参考人物の顔・肤色・年龄 as-is (原貌、无美颜); take no 体型・服装・髪型・背景・姿势・光 from it.";

export const BODY_AXES = Object.freeze({
  height: Object.freeze(["petite", "average", "tall", "runway"]),
  frame: Object.freeze(["delicate", "balanced", "structured", "broad"]),
  volume: Object.freeze([
    "slender",
    "lean-toned",
    "athletic",
    "soft-curvy",
    "glamour-curvy",
    "muscular",
    "full-figured",
  ]),
  ratio: Object.freeze(["balanced", "long-legged", "hourglass", "v-taper", "compact-balanced"]),
});

export const BODY_ARCHETYPES = Object.freeze([
  // Female (7)
  Object.freeze({
    id: "default",
    gender: "female",
    aliases: Object.freeze(["model-slender", "standard", "모델슬림"]),
    axes: Object.freeze({ height: "tall", frame: "delicate", volume: "slender", ratio: "long-legged" }),
    identityClause: "In either case, 8등신, 小头, 直角肩, 天鹅颈.",
    seedreamBodyClause: "She has tall 8등신 proportions, 小头, 直角肩, 天鹅颈, and a スレンダー骨格 slender frame.",
    soulPhrase: "statuesque proportions",
    midjourneyPhrase: "tall slender figure, small head",
    outfitFitLine:
      "어깨선 자연 낙차 — Garment seams sit evenly along the shoulders with 落ち感フィット and a clean vertical drape.",
    cameraFullBodyNote:
      "Eye-level to slight hip-height 50-85mm framing preserves long vertical proportions without wide-angle stretch.",
  }),
  Object.freeze({
    id: "petite-balanced",
    gender: "female",
    aliases: Object.freeze(["petite", "쁘띠", "쁘띠균형"]),
    axes: Object.freeze({ height: "petite", frame: "delicate", volume: "slender", ratio: "compact-balanced" }),
    identityClause:
      "In either case, petite balanced frame, 쁘띠 균형 체형, 娇小匀称, 小柄バランス, natural proportional limbs.",
    seedreamBodyClause:
      "She has a petite balanced frame, 쁘띠 균형 체형, 娇小匀称, 小柄バランス, with neat proportional limbs.",
    soulPhrase: "petite balanced frame",
    midjourneyPhrase: "petite balanced proportions",
    outfitFitLine:
      "어깨선 자연 낙차 — Tailored shoulder seams rest neatly on her narrow frame with 落ち感フィット and crisp hems.",
    cameraFullBodyNote:
      "Shoot at waist-to-chest height on a 50-85mm lens; avoid high-angle downward tilt that compresses stature.",
  }),
  Object.freeze({
    id: "lean-toned",
    gender: "female",
    aliases: Object.freeze(["slim-toned", "editorial-lean", "슬림탄탄"]),
    axes: Object.freeze({ height: "tall", frame: "balanced", volume: "lean-toned", ratio: "long-legged" }),
    identityClause:
      "In either case, lean editorial frame, 슬림 모델 체격, 精瘦身材, スレンダー骨格, long toned limbs and level shoulders.",
    seedreamBodyClause:
      "She has a lean editorial frame, 슬림 모델 체격, 精瘦身材, スレンダー骨格, with long toned lines.",
    soulPhrase: "lean editorial frame",
    midjourneyPhrase: "lean toned figure, long lines",
    outfitFitLine:
      "어깨선 자연 낙차 — Fabric skims cleanly from the shoulders with 垂坠贴合 and structured vertical seams.",
    cameraFullBodyNote:
      "Full-length 50-85mm framing at hip level reads clean posture and unexaggerated limb length.",
  }),
  Object.freeze({
    id: "athletic-fit",
    gender: "female",
    aliases: Object.freeze(["athletic", "toned-fit", "애슬레틱"]),
    axes: Object.freeze({ height: "average", frame: "structured", volume: "athletic", ratio: "balanced" }),
    identityClause:
      "In either case, athletic toned build, 탄탄 애슬레틱, 健美线条, 引き締まった体格, defined shoulders and firm posture.",
    seedreamBodyClause:
      "She has an athletic toned build, 탄탄 애슬레틱, 健美线条, 引き締まった体格, with defined shoulders.",
    soulPhrase: "athletic toned build",
    midjourneyPhrase: "athletic toned build, defined shoulders",
    outfitFitLine:
      "허리 다트 밀착 — Tailored darts follow the torso cleanly with 肩线落肩 balance and crisp fabric structure.",
    cameraFullBodyNote:
      "Three-quarter stance at chest-to-hip height on 50-85mm reads shoulder definition naturally.",
  }),
  Object.freeze({
    id: "soft-curvy",
    gender: "female",
    aliases: Object.freeze(["curvy", "soft-hourglass", "소프트볼륨"]),
    axes: Object.freeze({ height: "average", frame: "balanced", volume: "soft-curvy", ratio: "hourglass" }),
    identityClause:
      "In either case, soft hourglass curves, 볼륨 체형, 沙漏身材, グラマー体型, defined natural waist and balanced hip line.",
    seedreamBodyClause:
      "She has soft hourglass curves, 볼륨 체형, 沙漏身材, グラマー体型, with a natural waist and balanced hips.",
    soulPhrase: "soft hourglass curves",
    midjourneyPhrase: "soft hourglass curves, balanced waist",
    outfitFitLine:
      "골반 라인 드레이프 — The garment follows the waist and hips with 腰臀贴合, 收腰剪裁, and smooth fluid fall.",
    cameraFullBodyNote:
      "Slight three-quarter turn with a 50-85mm lens at chest height keeps waist-to-hip lines natural.",
  }),
  Object.freeze({
    id: "glamour-curvy",
    gender: "female",
    aliases: Object.freeze(["glamour", "slim-glamour", "슬림글래머"]),
    axes: Object.freeze({ height: "tall", frame: "balanced", volume: "glamour-curvy", ratio: "hourglass" }),
    identityClause:
      "In either case, slender waist with full curves, 슬림 글래머, 沙漏身材, グラマー体型, long legs and sculpted silhouette.",
    seedreamBodyClause:
      "She has a slender waist with full curves, 슬림 글래머, 沙漏身材, グラマー体型, and long proportions.",
    soulPhrase: "slender waist with sculpted hourglass curves",
    midjourneyPhrase: "slender waist, sculpted hourglass figure",
    outfitFitLine:
      "가슴선 자연 텐션 — Fitted tailoring shapes the bust and waist with 收腰剪裁 and ウエスト絞り without pulling.",
    cameraFullBodyNote:
      "Eye-level to slight low chest height on 50-85mm with a three-quarter body turn keeps contour honest.",
  }),
  Object.freeze({
    id: "full-figured",
    gender: "female",
    aliases: Object.freeze(["full-curvy", "plus-curvy", "풍만"]),
    axes: Object.freeze({ height: "average", frame: "broad", volume: "full-figured", ratio: "hourglass" }),
    identityClause:
      "In either case, full-figured silhouette, 풍만한 곡선 체형, 微胖丰腴, グラマー体型, soft natural shoulders and generous curves.",
    seedreamBodyClause:
      "She has a full-figured silhouette, 풍만한 곡선 체형, 微胖丰腴, グラマー体型, with soft generous curves.",
    soulPhrase: "full-figured silhouette",
    midjourneyPhrase: "full-figured curvy silhouette",
    outfitFitLine:
      "골반 라인 드레이프 — Softly structured fabric drapes over the bust and hips with 垂坠贴合 and ウエスト絞り ease.",
    cameraFullBodyNote:
      "Use 50-85mm at eye-to-chest height; avoid wide-angle close distortion near frame edges.",
  }),

  // Male (5)
  Object.freeze({
    id: "default",
    gender: "male",
    aliases: Object.freeze(["lean-broad", "standard", "기본체격"]),
    axes: Object.freeze({ height: "tall", frame: "structured", volume: "lean-toned", ratio: "balanced" }),
    identityClause: "In either case, 8등신, 小头, level shoulders.",
    seedreamBodyClause: "He has tall 8등신 proportions, 小头, level shoulders, and a 精瘦身材 lean structured build.",
    soulPhrase: "tall lean structured build",
    midjourneyPhrase: "tall lean build, level shoulders",
    outfitFitLine:
      "어깨선 자연 낙차 — Structured tailoring rests evenly across the shoulders with 肩なじみ and straight trouser lines.",
    cameraFullBodyNote:
      "Eye-level to hip-height 50-85mm framing preserves upright shoulder-to-hem vertical balance.",
  }),
  Object.freeze({
    id: "slim-editorial",
    gender: "male",
    aliases: Object.freeze(["slim", "runway-slim", "슬림모델"]),
    axes: Object.freeze({ height: "runway", frame: "delicate", volume: "slender", ratio: "long-legged" }),
    identityClause:
      "In either case, lean editorial frame, 슬림 모델 체격, 精瘦身材, スレンダー骨格, narrow shoulders and long slender limbs.",
    seedreamBodyClause:
      "He has a lean editorial frame, 슬림 모델 체격, 精瘦身材, スレンダー骨格, with long slender proportions.",
    soulPhrase: "lean editorial frame",
    midjourneyPhrase: "tall slim editorial frame",
    outfitFitLine:
      "어깨선 자연 낙차 — Tailoring hangs with relaxed 肩线落肩 drape and 落ち感フィット along his narrow frame.",
    cameraFullBodyNote:
      "Full-body 50-85mm framing from mid-torso height emphasizes long, unhurried editorial lines.",
  }),
  Object.freeze({
    id: "athletic-v",
    gender: "male",
    aliases: Object.freeze(["v-taper", "athletic", "역삼각"]),
    axes: Object.freeze({ height: "tall", frame: "broad", volume: "athletic", ratio: "v-taper" }),
    identityClause:
      "In either case, athletic V-taper, 역삼각 상체, 倒三角身材, 逆三角形体格, broad shoulders tapering to a trim waist.",
    seedreamBodyClause:
      "He has an athletic V-taper, 역삼각 상체, 倒三角身材, 逆三角形体格, with broad shoulders and trim waist.",
    soulPhrase: "broad athletic V-taper",
    midjourneyPhrase: "athletic V-taper build",
    outfitFitLine:
      "가슴선 자연 텐션 — Broad chest and shoulder seams taper cleanly with 收腰剪裁 and crisp 肩なじみ structure.",
    cameraFullBodyNote:
      "Chest-height 50-85mm framing with slight three-quarter turn shows shoulder-to-waist taper cleanly.",
  }),
  Object.freeze({
    id: "broad-muscular",
    gender: "male",
    aliases: Object.freeze(["muscular", "broad", "건장"]),
    axes: Object.freeze({ height: "tall", frame: "broad", volume: "muscular", ratio: "v-taper" }),
    identityClause:
      "In either case, broad muscular build, 건장한 체격, 宽肩厚背, 引き締まった体格, thick upper back and strong arms.",
    seedreamBodyClause:
      "He has a broad muscular build, 건장한 체격, 宽肩厚背, 引き締まった体格, with strong shoulders and chest.",
    soulPhrase: "broad muscular build",
    midjourneyPhrase: "broad muscular build, strong shoulders",
    outfitFitLine:
      "가슴선 자연 텐션 — Structured fabric drapes naturally over the chest and arms with 肩なじみ and clean vertical fall.",
    cameraFullBodyNote:
      "Use 50-85mm at chest height with comfortable working distance to avoid wide-angle exaggeration.",
  }),
  Object.freeze({
    id: "compact-solid",
    gender: "male",
    aliases: Object.freeze(["compact", "solid", "탄탄컴팩트"]),
    axes: Object.freeze({ height: "average", frame: "structured", volume: "athletic", ratio: "compact-balanced" }),
    identityClause:
      "In either case, compact solid athletic build, 탄탄 애슬레틱, 健美线条, 引き締まった体格, sturdy balanced proportions.",
    seedreamBodyClause:
      "He has a compact solid athletic build, 탄탄 애슬레틱, 健美线条, 引き締まった体格, with balanced proportions.",
    soulPhrase: "compact solid athletic build",
    midjourneyPhrase: "compact solid athletic build",
    outfitFitLine:
      "어깨선 자연 낙차 — Neat shoulder seams sit squarely on his frame with 垂坠贴合 and tailored hem length.",
    cameraFullBodyNote:
      "Shoot at chest-to-waist height with a 50-85mm lens; avoid high-angle downward tilt.",
  }),
]);

export const MINOR_SAFE_SPEC = Object.freeze({
  id: "minor-neutral",
  minor: true,
  isDefault: false,
  axes: Object.freeze({ height: "average", frame: "balanced", volume: "slender", ratio: "balanced" }),
  identityClause: "In either case, natural age-appropriate build with balanced everyday proportions.",
  seedreamBodyClause: "Natural age-appropriate build with balanced everyday proportions.",
  soulPhrase: "natural age-appropriate build",
  midjourneyPhrase: "natural age-appropriate build",
  outfitFitLine: null,
  cameraFullBodyNote: "Eye-level natural 50mm framing with honest proportions.",
});

const HEIGHT_DESC = {
  petite: { en: "petite", kr: "쁘띠 균형 체형", cn: "娇小匀称", jp: "小柄バランス" },
  average: { en: "average-height", kr: null, cn: null, jp: null },
  tall: { en: "tall", kr: "8등신", cn: "小头", jp: null },
  runway: { en: "runway-tall", kr: "슬림 모델 체격", cn: "精瘦身材", jp: "スレンダー骨格" },
};

const FRAME_DESC = {
  delicate: { en: "delicate frame", jp: "スレンダー骨格" },
  balanced: { en: "balanced frame", jp: null },
  structured: { en: "structured shoulders", jp: null },
  broad: { en: "broad shoulders", cn: "宽肩厚背" },
};

const VOLUME_DESC = {
  slender: { en: "slender build", kr: "슬림 모델 체격", cn: "精瘦身材", jp: "スレンダー骨格" },
  "lean-toned": { en: "lean toned build", kr: "슬림 모델 체격", cn: "精瘦身材", jp: "スレンダー骨格" },
  athletic: { en: "athletic toned build", kr: "탄탄 애슬레틱", cn: "健美线条", jp: "引き締まった体格" },
  "soft-curvy": { en: "soft curvy build", kr: "볼륨 체형", cn: "沙漏身材", jp: "グラマー体型" },
  "glamour-curvy": { en: "sculpted curvy build", kr: "슬림 글래머", cn: "沙漏身材", jp: "グラマー体型" },
  muscular: { en: "broad muscular build", kr: "건장한 체격", cn: "宽肩厚背", jp: "引き締まった体格" },
  "full-figured": { en: "full-figured silhouette", kr: "풍만한 곡선 체형", cn: "微胖丰腴", jp: "グラマー体型" },
};

const RATIO_DESC = {
  balanced: { en: "balanced proportions", kr: null, cn: null, jp: null },
  "long-legged": { en: "long-legged proportions", kr: null, cn: null, jp: null },
  hourglass: { en: "soft hourglass curves", kr: "볼륨 체형", cn: "沙漏身材", jp: "グラマー体型" },
  "v-taper": { en: "athletic V-taper", kr: "역삼각 상체", cn: "倒三角身材", jp: "逆三角形体格" },
  "compact-balanced": { en: "petite balanced proportions", kr: "쁘띠 균형 체형", cn: "娇小匀称", jp: "小柄バランス" },
};

function pickCustomOutfitFitLine(axes, gender) {
  if (axes.volume === "glamour-curvy") {
    return "가슴선 자연 텐션 — Fitted tailoring shapes the bust and waist with 收腰剪裁 and ウエスト絞り without pulling.";
  }
  if (axes.volume === "soft-curvy" || axes.volume === "full-figured" || axes.ratio === "hourglass") {
    return "골반 라인 드레이프 — The garment follows the waist and hips with 腰臀贴合, 收腰剪裁, and smooth fluid fall.";
  }
  if (axes.volume === "muscular" || axes.ratio === "v-taper") {
    return "가슴선 자연 텐션 — Structured fabric drapes cleanly across the chest and shoulders with 收腰剪裁 and 肩なじみ.";
  }
  if (axes.volume === "athletic") {
    return "허리 다트 밀착 — Tailored darts follow the torso cleanly with 肩线落肩 balance and crisp fabric structure.";
  }
  if (axes.frame === "delicate") {
    return `어깨선 자연 낙차 — Tailored shoulder seams rest neatly on ${gender === "male" ? "his" : "her"} narrow frame with 落ち感フィット and crisp hems.`;
  }
  return "어깨선 자연 낙차 — Garment seams sit evenly along the shoulders with 垂坠贴合 and clean vertical drape.";
}

function synthesizeCustomSpec(base, axes, gender) {
  const h = HEIGHT_DESC[axes.height];
  const f = FRAME_DESC[axes.frame];
  const v = VOLUME_DESC[axes.volume];
  const r = RATIO_DESC[axes.ratio];

  const kr = (axes.ratio === "v-taper" ? r.kr : null) ?? (axes.height === "petite" ? h.kr : null) ?? v.kr ?? h.kr;
  const cn =
    (axes.ratio === "v-taper" ? r.cn : null) ??
    (axes.height === "petite" ? h.cn : null) ??
    v.cn ??
    (gender === "male" && axes.frame === "broad" ? f.cn : null) ??
    h.cn;
  const jp =
    (axes.ratio === "v-taper" ? r.jp : null) ??
    (axes.height === "petite" ? h.jp : null) ??
    v.jp ??
    f.jp ??
    h.jp;

  const nativeTokens = [...new Set([kr, cn, jp].filter(Boolean))];
  const enLead = [h.en !== "average-height" ? h.en : null, v.en].filter(Boolean).join(" ");
  const enTail = r.en !== "balanced proportions" ? r.en : f.en;
  const subj = gender === "male" ? "He" : "She";
  const article = /^[aeiou]/iu.test(enLead) ? "an" : "a";

  const identityClause = `In either case, ${enLead}, ${nativeTokens.join(", ")}, ${enTail}.`;
  const seedreamBodyClause = `${subj} has ${article} ${enLead}, ${nativeTokens.join(", ")}, with ${enTail}.`;
  const soulPhrase = `${enLead}, ${enTail}`;
  const midjourneyPhrase = `${enLead}, ${enTail}`;
  const outfitFitLine = pickCustomOutfitFitLine(axes, gender);
  const cameraFullBodyNote =
    axes.height === "petite" || axes.ratio === "compact-balanced"
      ? "Shoot at waist-to-chest height with a 50-85mm lens; avoid high-angle downward tilt."
      : base.cameraFullBodyNote;

  return {
    id: `${base.id}+custom`,
    gender,
    minor: false,
    isDefault: false,
    aliases: [],
    axes: Object.freeze({ ...axes }),
    identityClause,
    seedreamBodyClause,
    soulPhrase,
    midjourneyPhrase,
    outfitFitLine,
    cameraFullBodyNote,
  };
}

export function resolveBodySpec({
  gender = "female",
  body = "default",
  height = null,
  frame = null,
  volume = null,
  ratio = null,
  minor = false,
} = {}) {
  const normGender = String(gender ?? "female").trim().toLowerCase();
  if (normGender !== "female" && normGender !== "male") {
    throw new Error(`Invalid gender "${gender}". Expected "female" or "male".`);
  }

  if (minor === true) {
    return {
      ...MINOR_SAFE_SPEC,
      gender: normGender,
      aliases: [],
    };
  }

  const rawBody = body === null || body === undefined || String(body).trim() === "" ? "default" : String(body).trim().toLowerCase();
  const genderArchetypes = BODY_ARCHETYPES.filter((a) => a.gender === normGender);
  const base = genderArchetypes.find(
    (a) => a.id === rawBody || a.aliases.some((al) => al.toLowerCase() === rawBody),
  );
  if (!base) {
    const validIds = genderArchetypes.map((a) => a.id).join(", ");
    throw new Error(`Unknown body archetype "${body}" for gender "${normGender}". Valid ids: ${validIds}.`);
  }

  const overrides = { height, frame, volume, ratio };
  let hasOverride = false;
  const mergedAxes = { ...base.axes };
  for (const axis of ["height", "frame", "volume", "ratio"]) {
    const val = overrides[axis];
    if (val === null || val === undefined || String(val).trim() === "") continue;
    const normVal = String(val).trim().toLowerCase();
    if (!BODY_AXES[axis].includes(normVal)) {
      throw new Error(`Invalid ${axis} "${val}". Expected one of: ${BODY_AXES[axis].join(", ")}.`);
    }
    mergedAxes[axis] = normVal;
    if (normVal !== base.axes[axis]) hasOverride = true;
  }

  if (!hasOverride) {
    return {
      ...base,
      minor: false,
      isDefault: base.id === "default",
    };
  }

  return synthesizeCustomSpec(base, mergedAxes, normGender);
}

// Map an existing ## Identity Reference paragraph back to concise Soul/Midjourney body phrases.
const IDENTITY_BODY_MATCHERS = [
  { re: /슬림\s*글래머/u, gender: "female", id: "glamour-curvy" },
  { re: /풍만한\s*곡선\s*체형|微胖丰腴|full-figured/iu, gender: "female", id: "full-figured" },
  { re: /볼륨\s*체형|沙漏身材|soft\s+hourglass\s+curves/iu, gender: "female", id: "soft-curvy" },
  { re: /쁘띠\s*균형\s*체형|娇小匀称|小柄バランス|petite\s+balanced/iu, gender: "female", id: "petite-balanced" },
  { re: /역삼각\s*상체|倒三角身材|逆三角形体格|athletic\s+v-taper/iu, gender: "male", id: "athletic-v" },
  { re: /건장한\s*체격|宽肩厚背|broad\s+muscular/iu, gender: "male", id: "broad-muscular" },
  { re: /탄탄\s*애슬레틱|健美线条|引き締まった体格|athletic\s+toned|compact\s+solid/iu, gender: null, id: "athletic" },
  { re: /슬림\s*모델\s*체격|精瘦身材|スレンダー骨格|lean\s+editorial/iu, gender: null, id: "lean" },
  { re: /8등신|小头|直角肩|天鹅颈|level\s+shoulders/iu, gender: null, id: "default" },
];

export function extractBodyPhrasesFromIdentity(identityText, gender = "female", bodySpec = null) {
  if (bodySpec) {
    return {
      soulPhrase: bodySpec.soulPhrase ?? null,
      midjourneyPhrase: bodySpec.midjourneyPhrase ?? null,
    };
  }
  const text = String(identityText ?? "").trim();
  if (!text) return { soulPhrase: null, midjourneyPhrase: null };

  if (/age-appropriate\s+build/iu.test(text)) {
    return {
      soulPhrase: MINOR_SAFE_SPEC.soulPhrase,
      midjourneyPhrase: MINOR_SAFE_SPEC.midjourneyPhrase,
    };
  }

  const normGender = gender === "male" ? "male" : "female";
  for (const m of IDENTITY_BODY_MATCHERS) {
    if (!m.re.test(text)) continue;
    let targetId = m.id;
    let targetGender = m.gender ?? normGender;
    if (targetId === "athletic") {
      targetId = normGender === "male" ? "compact-solid" : "athletic-fit";
    } else if (targetId === "lean") {
      targetId = normGender === "male" ? "slim-editorial" : "lean-toned";
    }
    const found = BODY_ARCHETYPES.find((a) => a.gender === targetGender && a.id === targetId);
    if (found) {
      return { soulPhrase: found.soulPhrase, midjourneyPhrase: found.midjourneyPhrase };
    }
  }

  return { soulPhrase: null, midjourneyPhrase: null };
}

const USAGE = `usage:
  node scripts/body_spec.mjs --list [--gender female|male] [--json]
  node scripts/body_spec.mjs [--gender female|male] [--body <id>] [--height <v>] [--frame <v>] [--volume <v>] [--ratio <v>] [--minor] [--json]`;

function valueOf(argv, flag) {
  const i = argv.indexOf(flag);
  if (i !== -1) return argv[i + 1] ?? "";
  const eq = argv.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : null;
}

export function runCli(rawArgv = process.argv.slice(2)) {
  const argv = Array.isArray(rawArgv) ? rawArgv : [];
  if (argv.includes("--help") || argv.includes("-h")) {
    return { status: 0, stdout: `${USAGE}\n`, stderr: "" };
  }
  const asJson = argv.includes("--json");
  const genderFilter = valueOf(argv, "--gender");

  if (argv.includes("--list")) {
    const list = genderFilter
      ? BODY_ARCHETYPES.filter((a) => a.gender === genderFilter.toLowerCase())
      : BODY_ARCHETYPES;
    if (asJson) {
      return { status: 0, stdout: `${JSON.stringify({ axes: BODY_AXES, archetypes: list }, null, 2)}\n`, stderr: "" };
    }
    const lines = list.map(
      (a) =>
        `- [${a.gender}] ${a.id} (aliases: ${a.aliases.join(", ")}) — ${a.axes.height}/${a.axes.frame}/${a.axes.volume}/${a.axes.ratio} | ${a.soulPhrase}`,
    );
    return { status: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
  }

  try {
    const spec = resolveBodySpec({
      gender: genderFilter ?? "female",
      body: valueOf(argv, "--body") ?? "default",
      height: valueOf(argv, "--height"),
      frame: valueOf(argv, "--frame"),
      volume: valueOf(argv, "--volume"),
      ratio: valueOf(argv, "--ratio"),
      minor: argv.includes("--minor"),
    });
    if (asJson) {
      return { status: 0, stdout: `${JSON.stringify(spec, null, 2)}\n`, stderr: "" };
    }
    const summary = [
      `id: ${spec.id} (${spec.gender}${spec.minor ? ", minor-safe" : ""})`,
      `axes: height=${spec.axes.height}, frame=${spec.axes.frame}, volume=${spec.axes.volume}, ratio=${spec.axes.ratio}`,
      `identityClause: ${spec.identityClause}`,
      `seedreamBodyClause: ${spec.seedreamBodyClause}`,
      `soulPhrase: ${spec.soulPhrase}`,
      `midjourneyPhrase: ${spec.midjourneyPhrase}`,
      `outfitFitLine: ${spec.outfitFitLine ?? "(none)"}`,
      `cameraFullBodyNote: ${spec.cameraFullBodyNote}`,
    ].join("\n");
    return { status: 0, stdout: `${summary}\n`, stderr: "" };
  } catch (err) {
    return { status: 1, stdout: "", stderr: `body_spec: ${err.message}\n` };
  }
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
  const { status, stdout, stderr } = runCli(process.argv.slice(2));
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exitCode = status;
}
