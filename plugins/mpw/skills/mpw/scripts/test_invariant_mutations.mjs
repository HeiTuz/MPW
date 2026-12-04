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
const exampleFiles = fs.readdirSync(path.join(root, "examples")).filter((f) => f.endsWith(".prompt.txt")).sort();
assert.ok(exampleFiles.length >= 6);
for (const file of exampleFiles) {
  const res = checkText(readExample(file), { profile: "native", surface: "s3", engine: "gpt-image" });
  assert.deepEqual([res.errors.length, res.warnings.length], [0, 0], `${file} triggered FP: ${JSON.stringify(res)}`);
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
];

for (const m of mutations) {
  const res = checkText(m.text, { profile: "native", surface: "s3", engine: "gpt-image", ...m.opts });
  assert.equal(res.ok, m.expectOk, `${m.id}: expected ok=${m.expectOk}, got ${JSON.stringify(res)}`);
  const codes = [...res.errors, ...res.warnings].map((d) => d.code);
  assert.ok(codes.includes(m.expectCode), `${m.id}: expected ${m.expectCode}, got [${codes.join(", ")}]`);
}

// Inline alphanumeric male lexicon tokens must pass with 0 mix/unlisted or mix/line false positives.
const alnumFixture = fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass/mix-alphanumeric-male-tokens.txt"), "utf8");
const alnumRes = checkText(alnumFixture, { profile: "native", surface: "s3", engine: "gpt-image" });
assert.deepEqual([alnumRes.errors.length, alnumRes.warnings.length], [0, 0], `mix-alphanumeric-male-tokens triggered FP: ${JSON.stringify(alnumRes)}`);

// Canonical 67-char hybrid Seedream reference clause (long 20+ body and short ~80-word proportional body) must pass with 0 errors and 0 warnings.
for (const cleanFile of ["seedream-hybrid-ref-clean.txt", "seedream-short-body-proportional-mix.txt"]) {
  const txt = fs.readFileSync(path.join(root, "scripts/fixtures/prompt-checks/pass", cleanFile), "utf8");
  const cleanRes = checkText(txt, { profile: "native", surface: "s3", engine: "seedream" });
  assert.deepEqual([cleanRes.errors.length, cleanRes.warnings.length], [0, 0], `${cleanFile} triggered FP: ${JSON.stringify(cleanRes)}`);
}

console.log(`invariant mutations: ${exampleFiles.length} examples 0 FP, ${mutations.length}/${mutations.length} blind-spot mutations caught`);
