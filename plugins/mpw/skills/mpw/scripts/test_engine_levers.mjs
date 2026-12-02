#!/usr/bin/env node
// Structure and wiring only: table shape, evidence grades, reader bundles, the engine checks
// of check_prompt.mjs, and the worked example. The wording of cells is not pinned and no
// image output is judged.
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";
import { BUNDLES, readTargets } from "./read_refs.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const doc = read("references/image/engine-levers.md");

const section = (number) => {
  const start = doc.search(new RegExp(`^## ${number}\\. `, "mu"));
  assert.ok(start >= 0, `section ${number}`);
  const rest = doc.slice(start + 3);
  const next = rest.search(/^## /mu);
  return next < 0 ? rest : rest.slice(0, next);
};
const cells = (body) => body.split("\n").filter((line) => line.startsWith("|") && !/^\|[-| ]+\|$/u.test(line)).slice(1)
  .map((line) => line.replace(/^\| /u, "").replace(/ \|$/u, "").split(" | "));

// §3 arrangement table: six columns, the six engine rows.
const layout = section(3);
const layoutRows = cells(layout);
assert.ok(layoutRows.length >= 7, `layout rows ${layoutRows.length}`);
for (const row of layoutRows) assert.equal(row.length, 6, `layout row: ${row[0]}`);
for (const name of ["GPT Image 웹", "Seedream ModelArk", "Nano Banana", "Midjourney", "Soul 2"]) {
  assert.ok(layoutRows.some((row) => row[0].startsWith(name)), `layout row ${name}`);
}

// §5 effect table: six columns, every cell carries an evidence grade or says there is none.
const grades = /`\[(?:실측|공식|문서|미검증)\]`/u;
const effects = cells(section(5).split(/^### /mu)[0]);
assert.ok(effects.length >= 13, `effect rows ${effects.length}`);
for (const row of effects) {
  assert.equal(row.length, 6, `effect row: ${row[0]}`);
  for (const cell of row.slice(1)) assert.ok(grades.test(cell) || /^없음$/u.test(cell), `cell without a grade in "${row[0]}": ${cell.slice(0, 50)}`);
}
for (const name of ["매체 고정", "얼굴 고정", "몸 비율", "필름·입자", "애니·CG 방지", "글자·로고·워터마크", "화면비", "언어"]) {
  assert.ok(effects.some((row) => row[0] === name), `effect ${name}`);
}
// §5.1: the Chinese cells of the 豆包·即梦 row, two columns, each carrying an evidence grade.
const chinese = cells(section(5).split(/^### /mu)[1] ?? "");
assert.ok(chinese.length >= 8, `Chinese cells ${chinese.length}`);
for (const row of chinese) {
  assert.equal(row.length, 2, `5.1 row: ${row[0]}`);
  assert.ok(grades.test(row[1]) && /\p{sc=Han}/u.test(row[1]), `5.1 cell without a grade or Chinese text: ${row[0]}`);
}
assert.ok(chinese.some((row) => row[0] === "언어"), "5.1 language cell");
// Soul: the anti-CG cell says not to write it, which check_prompt.mjs enforces below.
assert.match(effects.find((row) => row[0] === "애니·CG 방지")[5], /\*\*쓰지 않는다\.\*\*/u);

// Grades are defined once, and the two dated claims carry stamps.
for (const grade of ["실측", "공식", "문서", "미검증"]) assert.match(section(2), new RegExp(`\\[${grade}\\]`, "u"));
assert.doesNotMatch(doc, /\[Iris\]/u, "no [Iris] grade tag remains");
assert.match(doc, /\(2026-07 실측\)/u);
assert.match(doc, /\(2026-08-02 확인\)/u);

// Reader bundles carry the compact multi-engine lowering contract (bundle-compact.md §6); deep §8 examples stay on-demand.
for (const name of ["image-prompt-conversion", "image-other-engine"]) {
  assert.ok(BUNDLES[name]?.some((target) => target.startsWith("references/image/bundle-compact.md")), `${name} bundle carries compact lowering contract`);
}
for (const name of ["image-other-engine", "image-prompt-conversion"]) {
  const result = spawnSync(process.execPath, ["scripts/read_refs.mjs", "--bundle", name], { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes("타 엔진 로어링 계약"), `${name} output`);
  assert.doesNotMatch(result.stdout, /^## 8\. |^### 8\.\d/mu, `${name} carries no section 8`);
  for (const eng of ["Seedream", "Nano Banana", "Soul 2", "Midjourney"]) {
    assert.ok(result.stdout.includes(eng), `${name} covers ${eng}`);
  }
}
const pointer = section(4).slice(0, section(4).indexOf("2. **장치 붙이기.**"));
for (const target of ["#8.N", "#8.1,8.5"]) assert.ok(pointer.includes(target), `section 4 names ${target}`);
for (const target of ["8.1", "8.2", "8.3", "8.4", "8.1,8.5"]) {
  const run = spawnSync(process.execPath, ["scripts/read_refs.mjs", `references/image/engine-levers.md#${target}`], { cwd: root, encoding: "utf8" });
  assert.equal(run.status, 0, `#${target}: ${run.stderr}`);
  assert.ok(run.stdout.includes("```text"), `#${target} prints an example block`);
}
assert.ok(readTargets(BUNDLES["image-other-engine"]).text.includes("고정 몫 표"), "other-engine bundle includes compact fixed-lines contract");

// The worked examples: each form passes its own engine's checks cleanly; the Seedream text is
// under the word guidance; the same Seedream text moved to Soul trips the two cells that say
// not to write a ban tail and a film brand.
const blocks = [...doc.matchAll(/```text\n([\s\S]*?)```/gu)].map((match) => match[1].trim());
const engines = ["seedream", "nano-banana", "midjourney", "soul", "seedream"];
assert.equal(blocks.length, engines.length, "one example per engine");
blocks.forEach((block, index) => {
  const result = checkText(block, { engine: engines[index] });
  assert.deepEqual([...result.errors, ...result.warnings].map((item) => item.code), [], `example under ${engines[index]}`);
});
// §4 step 3 runs `--source`: every example, flattened from the image-brief §10.1 Hong Kong layer prompt, keeps its original-language names (Seedream all, Midjourney and Soul one or more per layer).
const brief = fs.readFileSync(new URL("../references/image/image-brief.md", import.meta.url), "utf8");
const layerPrompt = /```text\n([\s\S]*?)```/u.exec(brief.slice(brief.indexOf("인물, 참조 없이 필름 룩과 중국어 토큰")))[1];
blocks.forEach((block, index) => {
  const dropped = checkText(block, { engine: engines[index], sourceText: layerPrompt }).warnings.filter((item) => item.code === "mix/dropped");
  assert.deepEqual(dropped.map((item) => item.message), [], `example ${index + 1} under ${engines[index]} with --source`);
});
assert.ok(blocks[0].split(/\s+/u).length < 600, "seedream example under 600 words");
assert.ok([...blocks[0]].length <= 4500, "seedream example <= 4500 codepoints");
assert.doesNotMatch(blocks[0], /^## |\r?\n/mu, "seedream English example is a single paragraph with no ## headings");
assert.equal(blocks[0].split("Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it.").length - 1, 1, "seedream English example carries compressed identity sentence once");
assert.match(blocks[0], /^A 1990s Hong Kong film still shot on tungsten cinema negative\. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it\./u);
assert.match(blocks[2], / --ar 3:4 .*--no /u, "midjourney example keeps its flags");
assert.ok(/^\p{sc=Han}/u.test(blocks[4]), "豆包·即梦 example opens with a Chinese medium sentence");
assert.doesNotMatch(blocks[4], /^## |\r?\n/mu, "seedream Chinese example is a single paragraph with no ## headings");
const soul = new Set([...checkText(blocks[0], { engine: "soul" }).warnings].map((item) => item.code));
assert.ok(soul.has("coherence/engine-ban") && soul.has("coherence/engine-brand"), "seedream text under soul");

// Engine checks, one positive and one negative each.
const codes = (text, options) => {
  const result = checkText(text, options);
  return new Set([...result.errors, ...result.warnings].map((item) => item.code));
};
const layered = "A photograph of a woman.\n\n## Scene\nwindow — A tall window.\n\n## Light\nsoft — Soft light.";
assert.ok(codes(layered, { engine: "seedream" }).has("coherence/engine-layers"));
assert.ok(codes(layered, { engine: "midjourney" }).has("coherence/engine-layers"));
assert.ok(!codes(layered, { engine: "gpt-image" }).has("coherence/engine-layers"));
assert.ok(!codes("A photograph of a woman.\n\n## Scene\nwindow — A tall window.", { engine: "soul" }).has("coherence/engine-layers"), "one heading is not a layer prompt");
assert.ok(codes("## Scene\nwindow — soft light through glass.\n\n## Camera\nportrait lens — gentle compression.", { engine: "seedream" }).has("coherence/engine-layers"));
const emDashSections = "## Scene\nPhotograph her in a 한옥 courtyard — timber posts and stone steps.\n\n## Camera\nShot at eye level — keep her face in focus.";
assert.ok(codes(emDashSections, { engine: "seedream" }).has("coherence/engine-layers"), "seedream flags ## sections even with em-dash prose");
for (const people of ["two women", "two men", "a person", "two people", "Korean girls", "two Korean models", "two students"]) {
  assert.ok(codes(`Photograph ${people} in a Seoul alley.`, { engine: "seedream" }).has("mix/thin"), people);
}
const naturalSections = "A chest-up documentary photograph.\n\n## Identity Reference\nTake only the woman's facial structure from Image 1.\n\n## Scene\nBehind her is a 한옥 courtyard with timber posts.";
const mediumHeading = "## Medium\nA chest-up documentary photograph.";
assert.ok(codes(mediumHeading, { engine: "seedream" }).has("coherence/engine-layers"), "seedream flags a leading Medium heading even when it is the only heading");
assert.ok(codes(`\n## Medium\n${naturalSections}`, { engine: "seedream" }).has("coherence/engine-layers"), "seedream flags the heading before otherwise valid sections");
assert.ok(codes(naturalSections, { engine: "seedream" }).has("coherence/engine-layers"), "seedream flags natural-language ## sections");
assert.ok(codes("The lights are low — dusk has fallen.\nHer pose is relaxed — she is seated.", { engine: "seedream" }).has("coherence/engine-layers"), "seedream flags line breaks");
const singlePara = "A chest-up documentary photograph. Keep the attached reference person's own face, skin tone, age and body build; take no outfit, hair, background, pose or light from it. Behind her is a 한옥 courtyard with timber posts — dusk has fallen.";
assert.ok(!codes(singlePara, { engine: "seedream" }).has("coherence/engine-layers"), "seedream allows a single prose paragraph");
assert.ok(!checkText(singlePara, { engine: "seedream" }).scope.unchecked.includes("layer_line_checks"));
const sourceText = "A courtyard.\n\n## Scene\n한옥 — A tiled 한옥 courtyard.";
assert.ok(!codes(singlePara, { engine: "seedream", sourceText }).has("mix/dropped"));
assert.ok(codes(singlePara.replace("a 한옥 courtyard", "a courtyard"), { engine: "seedream", sourceText }).has("mix/dropped"));
assert.ok(codes(naturalSections, { engine: "nano-banana" }).has("coherence/engine-layers"), "other engines still flag layer headings");
assert.ok(codes("A photo of a cat. --ar 3:4", { engine: "soul" }).has("coherence/engine-flag"));
assert.ok(codes("A photo of a cat. AR 3:4", { engine: "nano-banana" }).has("coherence/engine-flag"));
assert.ok(!codes("A photo of a cat. --ar 3:4", { engine: "midjourney" }).has("coherence/engine-flag"));
assert.ok(codes("A photo of a cat, never an illustration.", { engine: "nano-banana" }).has("coherence/engine-ban"));
assert.ok(codes("A photo of a cat, never an illustration.", { engine: "midjourney" }).has("coherence/engine-ban"));
assert.ok(!codes("A photo of a cat. --no illustration, anime, cgi", { engine: "midjourney" }).has("coherence/engine-ban"));
assert.ok(!codes("A photo of a cat, not an illustration.", { engine: "seedream" }).has("coherence/engine-ban"));
assert.ok(codes("Shot on Kodak Portra 400.", { engine: "soul" }).has("coherence/engine-brand"));
assert.ok(!codes("Shot on Kodak Portra 400.", { engine: "nano-banana" }).has("coherence/engine-brand"));

// The Finish `8K` exception: the first 8K inside "## Finish" is allowed in an assembled prompt, any other is not.
const finish = (body, extra = "") => `A real photograph of a cat.${extra}\n\n## Finish\n${body}`;
assert.ok(!codes(finish("超写实 — Ultra-realistic 8K photographic detail."), { profile: "assembled" }).has("phrasing/quality-tag"));
assert.ok(!codes(finish("超写实 — Ultra-realistic 8K photographic detail."), { profile: "assembled" }).has("phrasing/noise-trigger"));
assert.ok(codes(finish("超写实 — Ultra-realistic 8K photographic detail.", " An 8K shot."), { profile: "assembled" }).has("phrasing/quality-tag"));
assert.ok(codes(finish("实拍 — 8K. 超写实 — Ultra-realistic 8K detail."), { profile: "assembled" }).has("phrasing/quality-tag"));
assert.ok(!codes(finish("photorealistic — Ultra-realistic 8K photographic detail."), { profile: "assembled" }).has("phrasing/quality-tag"), "the Finish 8K exception does not depend on the realism token");
assert.ok(!codes(finish("극사실 — Ultra-realistic 8K photographic detail."), { profile: "assembled" }).has("phrasing/quality-tag"));
assert.ok(codes("An 8K photograph of a cat.", { profile: "assembled" }).has("phrasing/quality-tag"));
// The Korean Finish layer (`## 마무리`) carries the same one-time exception.
assert.ok(!codes("A real photograph of a cat.\n\n## 마무리\n극사실 — 8K 극사실적인 사진 디테일: 고양이 털의 실제 결.", { profile: "assembled" }).has("phrasing/quality-tag"));
assert.ok(codes("An 8K photograph of a cat.\n\n## 마무리\n극사실 — 8K 극사실적인 사진 디테일.", { profile: "assembled" }).has("phrasing/quality-tag"));

console.log("Engine levers PASS: table shape, grades, bundles, example, engine checks and the Finish 8K exception. No generation tested.");
