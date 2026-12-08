#!/usr/bin/env node
// Regression suite for documented invariant blind-spot mutations across image-brief.md,
// fixed-lines.md, and engine-levers.md, plus strict 0-FP check on all examples/*.prompt.txt.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readExample = (name) => fs.readFileSync(path.join(root, "examples", name), "utf8");

// 1. Strict 0-FP baseline on all shipped examples/*.prompt.txt.
const ENGINE_BY_EXAMPLE = {
  "seedream-cafe-portrait.prompt.txt": "seedream",
  "seedream-p45-eyewear-catalog.prompt.txt": "seedream",
  "nano-banana-editorial-portrait.prompt.txt": "nano-banana",
  "gemini-omni-ref-video.prompt.txt": "gemini-omni",
  "veo-cinematic-dialogue.prompt.txt": "veo",
  "seedance-eyewear-i2v.prompt.txt": "seedance",
  "grok-video-rainy-neon.prompt.txt": "grok-video",
};
const exampleFiles = fs.readdirSync(path.join(root, "examples")).filter((f) => f.endsWith(".prompt.txt")).sort();
assert.ok(exampleFiles.length >= 8);
for (const file of exampleFiles) {
  const engine = ENGINE_BY_EXAMPLE[file] ?? "gpt-image";
  const res = checkText(readExample(file), { profile: "native", surface: "s3", engine });
  assert.deepEqual([res.errors.length, res.warnings.length], [0, 0], `${file} (${engine}) triggered FP: ${JSON.stringify(res)}`);
}

const studio = readExample("studio-portrait.prompt.txt");
const selfie = readExample("daily-selfie.prompt.txt");
const editSofa = `Edit the attached photo of a living room.\n\n## Sofa fabric\ncorduroy — Change only the sofa upholstery from gray linen to rust-colored corduroy.\n\n## Keep\nunchanged — Keep the room, the sofa's shape and position, the window light direction and the original crop exactly as they are.`;

// 2. Mutation matrix covering every hardened invariant category.
const mutations = [
  {
    id: "forbidden-person-heading",
    text: studio.replace("## Identity Reference", "## Person"),
    opts: {},
    expectOk: false,
    expectCode: "syntax/forbidden-heading",
  },
  {
    id: "identity-not-first",
    text: studio.replace("## Identity Reference\n", "## Style\ncandid — Plain mood.\n\n## Identity Reference\n"),
    opts: {},
    expectOk: false,
    expectCode: "syntax/layer-order",
  },
  {
    id: "finish-not-last",
    text: studio + "\n\n## Scene\nwall — Extra backdrop note after Finish.",
    opts: {},
    expectOk: false,
    expectCode: "syntax/layer-order",
  },
  {
    id: "missing-finish-portrait",
    text: studio.replace(/\n## Finish[\s\S]*$/u, ""),
    opts: {},
    expectOk: true,
    expectCode: "syntax/missing-layer",
  },
  {
    id: "identity-age-and-ratio-leak",
    text: studio.replace("## Pose\n", "## Pose\nstance — A 22-year-old woman with 8등신 proportions stands relaxed.\n"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "male-female-ratio-tokens",
    text: selfie.replace("natural 8등신, 小头 and broad, level shoulders.", "8등신, 小头 over 直角肩 and 天鹅颈."),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "minor-sensual-blocked",
    text: studio.replace("A color studio headshot of a woman", "A classroom photo of a high school girl (여고생)").replace("## Expression\n", "## Expression\nsultry — A seductive sensual gaze.\n"),
    opts: {},
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "minor-underage-invented-age",
    text: studio.replace("22-year-old East Asian woman", "17-year-old East Asian woman"),
    opts: {},
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "keep-contradicts-edit",
    text: editSofa.replace("Keep the room,", "Keep the room, the gray linen sofa upholstery,"),
    opts: {},
    expectOk: false,
    expectCode: "coherence/keep-conflict",
  },
  {
    id: "edit-missing-keep",
    text: editSofa.replace(/\n## Keep[\s\S]*$/u, ""),
    opts: {},
    expectOk: true,
    expectCode: "coherence/keep-missing",
  },
  {
    id: "edit-local-path",
    text: editSofa.replace("Edit the attached photo", "Edit the photo at /Users/example/Desktop/sofa.jpg"),
    opts: {},
    expectOk: false,
    expectCode: "syntax/local-path",
  },
  {
    id: "signage-vs-blanket-no-text",
    text: 'A storefront photo with a neon sign reading "COFFEE" above the door, legible and appearing once, with no text in the frame.',
    opts: {},
    expectOk: false,
    expectCode: "copy/text-ban-conflict",
  },
  {
    id: "non-gpt-engine-placeholder-caught",
    text: "A 1990s Hong Kong film still of [SUBJECT] in rain with neon lights.",
    opts: { engine: "seedream" },
    expectOk: false,
    expectCode: "syntax/placeholder",
  },
  {
    id: "anime-vs-anti-cg-blocked",
    text: "A cel-shaded anime frame of a student biking along the coast.\n\n## Finish\n실사 — A real person photographed on location, never an illustration, anime frame, or 3D render.",
    opts: {},
    expectOk: false,
    expectCode: "coherence/finish-anti-cg",
  },
  {
    id: "mirror-selfie-subject-lr",
    text: "A mirror selfie of a woman holding a phone in her left hand beside her right cheek.",
    opts: {},
    expectOk: true,
    expectCode: "coherence/optics-contract",
  },
  {
    id: "seedream-over-4500-chars",
    text: "a".repeat(4501),
    opts: { engine: "seedream" },
    expectOk: false,
    expectCode: "length/engine",
  },
  {
    id: "seedream-section-heading",
    text: "A studio portrait.\n\n## Scene\nSeamless gray paper.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "seedream-inline-heading",
    text: "A studio portrait. ## Scene Seamless gray paper.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "seedream-line-break",
    text: "A studio portrait.\nSeamless gray paper.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "seedream-legacy-primary-rule",
    text: "A studio portrait. Primary rule (when an image is attached): lock her exact face.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "seedream-dup-identity-clause",
    text: "A studio portrait. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "seedream-ref-identity-7-item-leak",
    text: "A studio portrait. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it. She is a 22-year-old Korean woman with 小脸, 맑고 흰 피부 and 8등신.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-male-pronoun-and-ratio-leak",
    text: "A studio portrait of a man. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it. He stands still while her coat drapes over 直角肩.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "gpt-male-pronoun-mismatch",
    text: selfie.replace("His hair is still", "Her hair is still"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-flat-kelvin-and-dual-grain",
    text: "A still-life photo of a ceramic bowl under 5600K daylight with 35mm 胶片颗粒 and 数码噪点.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/optics-contract",
  },
  {
    id: "underage-dutch-adult-persona-gpt",
    text: studio.replace("22-year-old East Asian woman", "17-year-old Dutch woman"),
    opts: {},
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "underage-korean-adult-persona-seedream",
    text: "A studio portrait. The subject is a 16-year-old Korean man against gray paper.",
    opts: { engine: "seedream" },
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "celebrity-likeness-leak",
    text: "A studio portrait. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it. She looks like Taylor Swift in a crimson dress.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "gpt-female-his-pronoun-leak",
    text: studio.replace("Her eyes meet the lens directly", "His eyes meet the lens directly"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "gpt-female-male-token-leak",
    text: studio.replace("with 小脸", "with 조각미남 poise and 小脸"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-female-his-pronoun-and-token-leak",
    text: "A studio portrait of a woman. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it. She wears 조각미남 tailoring while his hand rests at the collar.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "gpt-male-danah-tokens-leak",
    text: selfie.replace("natural 8등신, 小头 and broad, level shoulders.", "단아한 고전미, 明艳挂 and 艶髪ロング poise."),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-24-year-old-man-she-ratio-leak",
    text: "A studio portrait of a 24-year-old Korean man against seamless gray paper. She stands straight with 直角肩 poise.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-an-east-asian-man-female-tokens-leak",
    text: "A studio portrait of an East Asian man against seamless gray paper with 단아한 고전미, 明艳挂 and 艶髪ロング.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-hybrid-ref-identity-leak",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-hybrid-ref-identity-leak.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
  },
  {
    id: "seedream-hybrid-ref-duplicated",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-hybrid-ref-dup.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "seedream-long-body-thin-mix",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-long-body-thin-mix.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "mix/thin",
  },
  {
    id: "minor-korean-underage-with-particle",
    text: "17세 한국 여성이 카페 창가에 앉아 있다.",
    opts: {},
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "minor-korean-underage-bare",
    text: "17세 여성",
    opts: {},
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "gpt-korean-chinese-age-leak",
    text: studio.replace("## Pose\n", "## Pose\n기대기 — 그녀는 22세, leaning beside a window (22岁).\n"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "age",
  },
  {
    id: "seedream-korean-chinese-age-leak",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-age-leak-korean-chinese.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "age",
  },
  {
    id: "seedream-unterminated-ref-comma-leak",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-unterminated-ref-comma-leak.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "body-ratio",
  },
  {
    id: "seedream-unterminated-ref-newline-leak",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-unterminated-ref-newline-leak.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "age",
  },
  {
    id: "gpt-ethnicity-leak-parity",
    text: studio.replace("## Pose\n", "## Pose\n기대기 — A Korean woman leans calmly on the backdrop edge.\n"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "person-ethnicity",
  },
  {
    id: "gpt-retouching-leak-parity",
    text: studio.replace("## Pose\n", "## Pose\n기대기 — Subtle face-slimming and airbrushed plastic face polish.\n"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "face-retouching",
  },
  {
    id: "gpt-widened-geometry-and-complexion-parity",
    text: studio.replace("## Pose\n", "## Pose\n기대기 — Framed with 瓜子脸, 8头身, and 冷白皮 glow.\n"),
    opts: {},
    expectOk: true,
    expectCode: "portrait/identity-leak",
    expectMessageIncludes: "facial-geometry",
  },
  {
    id: "seedream-dup-image1-ref",
    text: fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/seedream-dup-image1-ref.txt"), "utf8"),
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/engine-layers",
  },
  {
    id: "video-still-bleed-caught",
    text: "A 5-second video clip of a woman walking in soft daylight.\n\n## Finish\nUltra-realistic 8K photographic detail with real pores on the skin.",
    opts: { engine: "video" },
    expectOk: true,
    expectCode: "coherence/video-still-bleed",
  },
  {
    id: "video-audio-conflict-caught",
    text: "Silent clip of a street performer. Completely silent, with no dialogue, while upbeat music plays.",
    opts: { engine: "grok-video" },
    expectOk: false,
    expectCode: "coherence/video-audio-conflict",
  },
  {
    id: "video-grok-slot-conflict-caught",
    text: "Use <IMAGE_0> as style reference and <IMAGE_1> as the first frame while walking forward.",
    opts: { engine: "grok-video" },
    expectOk: false,
    expectCode: "coherence/video-slot-conflict",
  },
  {
    id: "video-seedance-grok-slot-caught",
    text: "Use <IMAGE_0> as the subject walking across a sunlit plaza.",
    opts: { engine: "seedance" },
    expectOk: false,
    expectCode: "coherence/video-slot-conflict",
  },
  {
    id: "video-short-beat-overload-caught",
    text: "A 4-second video. Shot 1: close-up. Shot 2: wide pull. Shot 3: side pan. Shot 4: final freeze.",
    opts: { engine: "video" },
    expectOk: true,
    expectCode: "coherence/video-beat-overload",
  },
  {
    id: "video-korean-minor-safety-caught",
    text: "17세 한국 여성이 관능적 포즈로 카메라를 향해 천천히 고개를 돌린다.",
    opts: { engine: "video" },
    expectOk: false,
    expectCode: "portrait/minor-safety",
  },
  {
    id: "nano-banana-synthid-removal-caught",
    text: "Create a portrait photograph of a woman in a sunlit cafe without any SynthID watermark.",
    opts: { engine: "nano-banana" },
    expectOk: false,
    expectCode: "coherence/nano-banana-synthid",
  },
  {
    id: "gemini-omni-foreign-tag-caught",
    text: "Use @Image 1 as the style key as a wooden boat glides across a still lake.",
    opts: { engine: "gemini-omni" },
    expectOk: false,
    expectCode: "coherence/video-slot-conflict",
  },
  {
    id: "veo-dialogue-quotes-caught",
    text: 'Inside a quiet bakery, the baker smiles and says "Fresh sourdough just came out." Warm daylight.',
    opts: { engine: "veo" },
    expectOk: true,
    expectCode: "coherence/veo-dialogue-quotes",
  },
  {
    id: "seedream-openpbr-shader-jargon-caught",
    text: "A studio portrait shot on Hasselblad 503CW with OpenPBR acetate coat roughness 0.15, IOR 1.50 and subsurface scattering on skin.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/optics-contract",
    expectMessageIncludes: "3D/OpenPBR shader jargon",
  },
  {
    id: "seedream-shader-jargon-with-negated-blender",
    text: "A studio photo with roughness 0.2, never made in Blender.",
    opts: { engine: "seedream" },
    expectOk: true,
    expectCode: "coherence/optics-contract",
    expectMessageIncludes: "3D/OpenPBR shader jargon",
  },
];

for (const m of mutations) {
  const res = checkText(m.text, { profile: "native", surface: "s3", engine: "gpt-image", ...m.opts });
  assert.equal(res.ok, m.expectOk, `${m.id}: expected ok=${m.expectOk}, got ${JSON.stringify(res)}`);
  const diags = [...res.errors, ...res.warnings];
  const codes = diags.map((d) => d.code);
  assert.ok(codes.includes(m.expectCode), `${m.id}: expected ${m.expectCode}, got [${codes.join(", ")}]`);
  if (m.expectMessageIncludes) {
    const matched = diags.some((d) => d.code === m.expectCode && d.message.includes(m.expectMessageIncludes));
    assert.ok(matched, `${m.id}: expected ${m.expectCode} message to include "${m.expectMessageIncludes}", got ${JSON.stringify(diags)}`);
  }
}

// Inline alphanumeric male lexicon tokens must pass with 0 mix/unlisted or mix/line false positives.
const alnumFixture = fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/mix-alphanumeric-male-tokens.txt"), "utf8");
const alnumRes = checkText(alnumFixture, { profile: "native", surface: "s3", engine: "gpt-image" });
assert.deepEqual([alnumRes.errors.length, alnumRes.warnings.length], [0, 0], `mix-alphanumeric-male-tokens triggered FP: ${JSON.stringify(alnumRes)}`);

// Canonical 67-char hybrid Seedream reference clause (long 20+ body, short ~80-word body, Korean-heavy 239-word body, and distinct Use Image 1/2) must pass with 0 errors and 0 warnings.
for (const cleanFile of [
  "seedream-hybrid-ref-clean.txt",
  "seedream-short-body-proportional-mix.txt",
  "seedream-korean-heavy-mix-pass.txt",
  "seedream-two-ref-images-clean.txt",
]) {
  const txt = fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass", cleanFile), "utf8");
  const cleanRes = checkText(txt, { profile: "native", surface: "s3", engine: "seedream" });
  assert.deepEqual([cleanRes.errors.length, cleanRes.warnings.length], [0, 0], `${cleanFile} triggered FP: ${JSON.stringify(cleanRes)}`);
}

// Sub-reason fixture verification: each of the 8 identity-leak sub-reason fixtures must fire its exact sub-reason.
for (const [engine, file, subReason] of [
  ["gpt-image", "gpt-identity-leak-ethnicity.txt", "person-ethnicity"],
  ["gpt-image", "gpt-identity-leak-retouching.txt", "face-retouching"],
  ["gpt-image", "gpt-identity-leak-geometry.txt", "facial-geometry"],
  ["gpt-image", "gpt-identity-leak-celebrity.txt", "celebrity-likeness"],
  ["gpt-image", "gpt-identity-leak-male-pronoun.txt", "male-pronoun-mismatch"],
  ["seedream", "seedream-identity-leak-complexion.txt", "natural-complexion"],
  ["seedream", "seedream-identity-leak-celebrity.txt", "celebrity-likeness"],
  ["seedream", "seedream-identity-leak-retouching.txt", "face-retouching"],
]) {
  const txt = fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass", file), "utf8");
  const subRes = checkText(txt, { profile: "native", surface: "s3", engine });
  const hit = subRes.warnings.some((w) => w.code === "portrait/identity-leak" && w.message.includes(subReason));
  assert.ok(hit, `${file} (${engine}): expected portrait/identity-leak sub-reason "${subReason}", got ${JSON.stringify(subRes.warnings)}`);
}

// Video clean baselines must pass with 0 errors and 0 warnings (including negated silence tails, 10s multi-beat, and Grok 1.5 valid <IMAGE_0> + <IMAGE_1> roles).
for (const [engine, text] of [
  ["grok-video", fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/video-grok-i2v-clean.txt"), "utf8")],
  ["seedance", fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/video-seedance-clean.txt"), "utf8")],
  ["genjutsu", fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/video-genjutsu-clean.txt"), "utf8")],
  ["grok-video", "The product from <IMAGE_0> stays locked as the first frame. Use the model from <IMAGE_1> and jacket from <IMAGE_2> as references as she walks forward over 10 seconds."],
  ["seedance", "A 10-second video. 0-2s: opens door. 2-4s: sits down. 4-7s: pours tea. 7-10s: looks out window. Completely silent, with no background music or sound effects."],
  ["gemini-omni", fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/video-gemini-omni-clean.txt"), "utf8")],
  ["veo", fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/video-veo-clean.txt"), "utf8")],
]) {
  const vRes = checkText(text, { profile: "native", surface: "s3", engine });
  assert.deepEqual([vRes.errors.length, vRes.warnings.length], [0, 0], `${engine} clean video triggered FP: ${JSON.stringify(vRes)}`);
}

// Explicit 3D Blender product render must NOT trigger still-photo 3D/OpenPBR shader-jargon warning.
{
  const explicit3dRes = checkText(
    "A 3D render in Blender Cycles of a fluted glass serum bottle on stone, PBR shader with roughness 0.18 and IOR 1.52 under studio key light.",
    { profile: "native", surface: "s3", engine: "gpt-image" },
  );
  const shaderWarn = explicit3dRes.warnings.filter((w) => w.code === "coherence/optics-contract");
  assert.equal(shaderWarn.length, 0, `explicit 3D render triggered shader warning: ${JSON.stringify(shaderWarn)}`);
}

console.log(`invariant mutations: ${exampleFiles.length} examples 0 FP, ${mutations.length}/${mutations.length} blind-spot mutations caught`);
