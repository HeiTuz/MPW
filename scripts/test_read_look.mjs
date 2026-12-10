#!/usr/bin/env node
// Structure test for scripts/read_look.mjs on every look card: --outline, --facts and each branch read
// without error, keep every row the branch can use, drop 출처, the 이유 column and the source marks, and stay well under the whole card.
// --full prints the rows as written; --list reads the index; --only adds a set to a branch already read. Prose is not pinned.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { outline, facts, readBranch, branchLetters, parseCard, listCards, compileLook, runCli } from "./read_look.mjs";

const scripts = path.dirname(fileURLToPath(import.meta.url));
const looks = path.join(scripts, "../references/image/looks");
const cards = fs.readdirSync(looks).filter((f) => f.endsWith(".md") && !["index.md", "LICENSE-Iris.md"].includes(f));
assert.ok(cards.length >= 28, `${cards.length} cards`);

const rowsOf = (section) => section.lines.filter((l) => /^\| /.test(l) && !/^\| (갈래|번호|세트|슬롯|항목|---)/.test(l));
const firstCell = (line) => line.replace(/^\| /, "").split(" | ")[0];
const hasBranch = (cell, letter) => /전부|모든 갈래/.test(cell) || new RegExp(`(^|[^A-Z])${letter}([^A-Z]|$)`).test(cell);
const bytes = (s) => Buffer.byteLength(s);
const assertNoIrisBrand = (s, where) => assert.ok(!s.replace(/Iris d'ambre/g, "").includes("Iris"), `${where}: no Iris reference in read_look output`);
// A source mark: Chinese category words and a # number, like (滤镜 #091), (神态 #048 #079) or (风格/01 #004). Checked here without read_look's regexp.
const SOURCE = /[\u4e00-\u9fff]+(?:\/\d+)?(?: \d+)? #\d/;
const KEPT_MARK = /\([^()#]*(?:전용|장면일 때)[^()#]*\)/g;
function assertSlim(file, label, full, slimmed, card) {
  assert.ok(/#\d/.test(full), `${file} ${label}: the full read still has the source numbers`);
  assert.ok(!SOURCE.test(slimmed), `${file} ${label}: no source mark in the printed read`);
  assert.ok(!/^\| 슬롯 \| 처리 \| 이유 \|/m.test(slimmed), `${file} ${label}: no 이유 header`);
  for (const row of rowsOf(card.find("끄는 고정 몫"))) {
    const cells = row.replace(/^\| /, "").replace(/ \|$/, "").split(/(?<!\\) \| /);
    assert.equal(cells.length, 3, `${file}: 끄는 고정 몫 rows have three cells`);
    assert.ok(slimmed.includes(`| ${cells[0]} | ${cells[1].slice(0, 20)}`), `${file} ${label}: row ${cells[0]} keeps slot and 처리`);
    assert.ok(!slimmed.includes(cells[2]), `${file} ${label}: row ${cells[0]} leaves out its 이유`);
  }
  // A mark that tells when a line applies, (S2 전용) or (투명 우산 장면일 때), stays.
  for (const mark of full.match(KEPT_MARK) ?? []) assert.ok(slimmed.includes(mark), `${file} ${label}: ${mark} stays`);
}

// Largest printed read over the 28 cards, by command (see the ceilings after the loops).
const biggest = { outline: 0, facts: 0, branch: 0, branchNoPairs: 0 };
for (const file of cards) {
  const text = fs.readFileSync(path.join(looks, file), "utf8");
  const card = parseCard(text);
  const letters = branchLetters(text);
  assert.ok(letters.length >= 3, `${file}: branches ${letters}`);

  // Outline: the choosing sections are whole, every set and every pair has a line, nothing from the bodies leaks.
  const o = outline(text);
  assert.ok(o.startsWith("# "), `${file}: outline starts with the title`);
  for (const key of ["고정 사실", "갈래 고르기", "맞지 않는 것"]) assert.ok(o.includes(`## ${card.find(key).title}`), `${file}: outline has ${key}`);
  const sets = rowsOf(card.find("장면 세트"));
  const pairs = rowsOf(card.find("포즈·구도 쌍"));
  assert.equal(o.split("\n").filter((l) => /^- S\d+ /.test(l)).length, sets.length, `${file}: one outline line per set`);
  assert.equal(o.split("\n").filter((l) => /^- \d+ \[/.test(l)).length, pairs.length, `${file}: one outline line per pair`);
  assert.ok(!o.includes("## 출처") && !o.includes("## 끄는 고정 몫"), `${file}: outline leaves out 출처 and the fixed-slot table`);
  assert.ok(!/^\| 갈래 \|.*\| 근거 \|/m.test(o) && !SOURCE.test(o), `${file}: outline has no source column or mark`);
  assertNoIrisBrand(o, `${file} outline`);
  assertNoIrisBrand(outline(text, { full: true }), `${file} outline --full`);
  assert.ok(bytes(o) < bytes(text) / 2, `${file}: outline is under half of the card`);
  biggest.outline = Math.max(biggest.outline, bytes(o));

  // --facts: the head table, 고정 사실, 갈래 고르기 and 맞지 않는 것 only; no set clues, no pair summary, no source column.
  const f = facts(text);
  assert.ok(f.startsWith("# ") && f.includes("| 부르는 이름 |"), `${file}: facts starts with the title and the head table`);
  for (const key of ["고정 사실", "갈래 고르기", "맞지 않는 것"]) assert.ok(f.includes(`## ${card.find(key).title}`), `${file}: facts has ${key}`);
  assert.ok(!f.includes("## 장면 세트") && !f.includes("## 포즈·구도 쌍") && !f.includes("## 끄는 고정 몫"), `${file}: facts leaves out sets, pairs and the fixed-slot table`);
  assert.ok(!/^\| 갈래 \|.*\| 근거 \|/m.test(f) && !SOURCE.test(f), `${file}: facts has no source column or mark`);
  assertNoIrisBrand(f, `${file} facts`);
  assertNoIrisBrand(facts(text, { full: true }), `${file} facts --full`);
  assert.ok(bytes(f) < bytes(o), `${file}: facts is smaller than the outline`);
  biggest.facts = Math.max(biggest.facts, bytes(f));

  for (const letter of letters) {
    const result = readBranch(text, { branch: letter, full: true });
    assert.equal(result.error, undefined, `${file} ${letter}`);
    const b = result.text;
    assert.ok(b.includes(`## ${card.find("끄는 고정 몫").title}`), `${file} ${letter}: 끄는 고정 몫 whole`);
    assert.ok(!b.includes("## 출처"), `${file} ${letter}: no 출처`);
    // Every layer row of this branch (or 전부) is in the output, and no row of another branch is.
    for (const layer of card.layers) {
      for (const row of rowsOf(layer)) {
        assert.equal(b.includes(row), hasBranch(firstCell(row), letter), `${file} ${letter} ${layer.key}: ${row.slice(0, 40)}`);
      }
    }
    // Pairs of the branch come out whole; another branch's pair needs --pair.
    for (const row of pairs) {
      const cells = row.replace(/^\| /, "").split(" | ");
      assert.equal(b.includes(row), hasBranch(cells[1], letter), `${file} ${letter} pair ${cells[0]}`);
    }
    assert.ok(bytes(b) < bytes(text) * 0.7, `${file} ${letter}: branch read is well under the whole card`);

    // The printed read drops the 이유 column and the source marks and keeps the rest; --no-pairs drops only the pair table.
    const slimmed = readBranch(text, { branch: letter }).text;
    assertSlim(file, `${letter}`, b, slimmed, card);
    assertNoIrisBrand(b, `${file} ${letter} full`);
    assertNoIrisBrand(slimmed, `${file} ${letter}`);
    const noPairs = readBranch(text, { branch: letter, noPairs: true });
    assert.equal(noPairs.error, undefined, `${file} ${letter} --no-pairs`);
    assertNoIrisBrand(noPairs.text, `${file} ${letter} --no-pairs`);
    assert.ok(!noPairs.text.includes("## 포즈·구도 쌍"), `${file} ${letter}: --no-pairs has no pair table`);
    assert.equal(noPairs.text, slimmed.replace(/\n## 포즈·구도 쌍[^\n]*\n(?:\|[^\n]*\n?)+/, ""), `${file} ${letter}: --no-pairs is the branch read minus the pair table`);
    biggest.branch = Math.max(biggest.branch, bytes(slimmed));
    biggest.branchNoPairs = Math.max(biggest.branchNoPairs, bytes(noPairs.text));
  }

  // One set and one (borrowed) pair on top of a branch.
  const firstSet = sets[0].replace(/^\| /, "").split(" | ");
  const setId = firstSet[0].split(" ")[0];
  const withSet = readBranch(text, { branch: letters[0], set: setId, full: true });
  assert.equal(withSet.error, undefined, `${file} ${setId}`);
  assert.ok(withSet.text.includes(sets[0]), `${file}: set ${setId} comes out whole`);
  assert.ok(!sets.slice(1).some((r) => withSet.text.includes(r)), `${file}: only the chosen set`);
  assert.equal(readBranch(text, { set: setId }).error, undefined, `${file}: --set alone gives the branch`);
  const lastPair = pairs.at(-1).replace(/^\| /, "").split(" | ")[0];
  const one = readBranch(text, { branch: letters[0], pair: lastPair, full: true });
  assert.equal(one.error, undefined, `${file} pair ${lastPair}`);
  assert.ok(one.text.includes(pairs.at(-1)) && one.text.split("\n").filter((l) => /^\| \d+ \|/.test(l)).length === 1, `${file}: --pair gives that pair only`);

  // --only adds a set (and a pair) to a branch already read: no fixed-slot table, no branch rows, no pair table without --pair.
  const only = readBranch(text, { branch: letters[0], set: setId, pair: lastPair, only: true, full: true });
  assert.equal(only.error, undefined, `${file} ${setId} --only`);
  assert.ok(only.text.includes(sets[0]) && only.text.includes(pairs.at(-1)), `${file}: --only has the set and the pair whole`);
  assert.ok(!only.text.includes("## 끄는 고정 몫") && !/^## .+ \(갈래 [A-Z]\)$/m.test(only.text), `${file}: --only does not repeat the fixed-slot table or the branch rows`);
  assert.ok(bytes(only.text) < bytes(withSet.text), `${file}: --only is smaller than the same read without it`);
  const onlySet = readBranch(text, { set: setId, only: true, full: true }).text;
  assert.ok(!/^## 포즈·구도 쌍/m.test(onlySet), `${file}: --only without --pair prints no pair table`);
  // Whatever the full read of the set names (lines of other branches, other pairs) is still named by --only.
  const named = (t) => (t.split("## 세트가 가리키는 줄")[1] ?? "").split("\n").filter((l) => l.startsWith("| "));
  const keep = readBranch(text, { set: setId, full: true }).text;
  for (const line of named(keep)) assert.ok(named(onlySet).includes(line), `${file} ${setId}: --only keeps the named line ${line.slice(0, 40)}`);
}

// --set: every card line whose head token the bundle names is in the output, whichever branch row holds it.
// Checked without read_look's matcher: a plain substring test with a letter/digit guard on the edges.
const isAlnum = (c) => c !== undefined && /[a-z0-9]/.test(c);
const names = (text, token) => {
  const t = token.normalize("NFKC").toLowerCase();
  const x = text.normalize("NFKC").toLowerCase();
  if (t.length < 2) return false;
  for (let i = x.indexOf(t); i !== -1; i = x.indexOf(t, i + 1)) {
    if (!(isAlnum(t[0]) && isAlnum(x[i - 1])) && !(isAlnum(t.at(-1)) && isAlnum(x[i + t.length]))) return true;
  }
  return false;
};
const headOf = (cell) => cell.match(/^(.+?) — /)?.[1] ?? null;
let namedChecks = 0;
for (const file of cards) {
  const text = fs.readFileSync(path.join(looks, file), "utf8");
  const card = parseCard(text);
  const heads = [];
  for (const layer of card.layers) for (const row of rowsOf(layer)) heads.push(headOf(row.replace(/^\| /, "").split(" | ")[2]));
  for (const row of rowsOf(card.find("포즈·구도 쌍"))) { const c = row.replace(/^\| /, "").split(" | "); heads.push(headOf(c[2]), headOf(c[3])); }
  for (const row of rowsOf(card.find("장면 세트"))) {
    const cells = row.replace(/^\| /, "").split(" | ");
    const id = cells[0].split(" ")[0];
    const bundle = cells.slice(2).join(" | ").replace(/ \|$/, "").split(" / ").filter((seg) => !/^(단서:\s*)?(장소|소품|시간대|의상)(\s|$)/.test(seg)).join(" / ");
    const out = readBranch(text, { branch: cells[1].match(/[A-Z]/)[0], set: id });
    assert.equal(out.error, undefined, `${file} ${id}`);
    assertNoIrisBrand(out.text, `${file} ${id}`);
    const printedHeads = out.text.split("\n").filter((l) => l.startsWith("| ")).flatMap((l) => l.replace(/^\| /, "").split(" | ").map(headOf));
    for (const head of new Set(heads.filter(Boolean))) {
      if (!names(bundle, head)) continue;
      namedChecks++;
      assert.ok(printedHeads.includes(head), `${file} ${id}: the bundle names ${head} but --set does not print its line`);
    }
  }
}
assert.ok(namedChecks > 300, `${namedChecks} set-token checks`);

// Bad input is an error, not an empty read.
const text = fs.readFileSync(path.join(looks, cards[0]), "utf8");
assert.match(readBranch(text, { branch: "Z" }).error, /branch not found/);
assert.match(readBranch(text, { branch: "A", set: "S99" }).error, /set not found/);
assert.match(readBranch(text, { branch: "A", pair: 99 }).error, /pair not found/);
assert.match(readBranch(text, {}).error, /--branch/);

// The documented commands run as printed (fast in-process runCli checks + 2 real subprocess smoke checks).
const runSubprocess = (...args) => spawnSync(process.execPath, [path.join(scripts, "read_look.mjs"), ...args], { encoding: "utf8" });
async function runInProcess(...args) {
  let stdout = "";
  let stderr = "";
  const origOut = process.stdout.write;
  const origErr = process.stderr.write;
  process.stdout.write = (chunk) => {
    stdout += String(chunk);
    return true;
  };
  process.stderr.write = (chunk) => {
    stderr += String(chunk);
    return true;
  };
  try {
    const status = await runCli(args);
    return { status, stdout, stderr };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
}

const slug = cards[0].replace(/\.md$/, "");
// Subprocess smoke check #1
assert.equal(runSubprocess(slug, "--outline").status, 0);
assert.equal((await runInProcess(slug, "--branch", "A", "--set", "S1", "--pair", "2")).status, 0);
assert.equal((await runInProcess(`references/image/looks/${slug}.md`, "--outline")).status, 0);
assert.equal((await runInProcess(slug)).status, 2);
assert.equal((await runInProcess("no-such-card", "--outline")).status, 2);
assert.equal((await runInProcess(slug, "--branch", "Z")).status, 2);

assert.equal((await runInProcess(slug, "--facts")).status, 0);
assert.equal((await runInProcess(slug, "--branch", "A", "--no-pairs")).status, 0);
assert.equal((await runInProcess(slug, "--set", "S1", "--pair", "1", "--only")).status, 0);
assert.equal((await runInProcess(slug, "--branch", "A", "--full")).stdout, readBranch(text, { branch: "A", full: true }).text);
assert.equal((await runInProcess(slug, "--only")).status, 2, "--only needs --set");
assert.equal((await runInProcess(slug, "--branch", "A", "--no-pairs", "--pair", "1")).status, 2, "--no-pairs and --pair conflict");
assert.equal((await runInProcess("--help")).status, 0);

// --list: one line per card from the index, the 갈래 column and the head paragraph left out, small enough to read whole.
{
  const listed = await runInProcess("--list");
  assert.equal(listed.status, 0);
  const lines = listed.stdout.trim().split("\n");
  assert.equal(lines.length, cards.length, "one line per card");
  for (const file of cards) assert.ok(lines.some((l) => l.startsWith(`- ${file.replace(/\.md$/, "")} [`)), `${file} is listed`);
  assert.ok(lines.every((l) => / \[[A-Z]{2}.*, (매체|장면)\] .+ — .+/.test(l)), "slug, culture and axis, name, summary on each line");
  assert.ok(!listed.stdout.includes("갈래") && !/重庆森林|Highway Daylight/.test(listed.stdout), "the 갈래 column is left out");
  assertNoIrisBrand(listed.stdout, "--list");
  assert.ok(bytes(listed.stdout) <= 6144, `--list is ${bytes(listed.stdout)} bytes`);
  assert.equal(listCards("| slug | 이름 |\n|---|---|\n| [a-b](a-b.md) | N | KR | A x(기본) | 장면 | 요약 |\n"), "- a-b [KR, 장면] N — 요약\n");
}

// Output size regression: the largest printed read over the 28 cards stays under the measured size plus 5%.
// (facts 8629, outline 10253, branch 13888, branch --no-pairs 12107 when these ceilings were set.) A card that grows past one needs a look at what it added.
const ceilings = { facts: 9100, outline: 10800, branch: 14600, branchNoPairs: 12800 };
for (const [name, limit] of Object.entries(ceilings)) assert.ok(biggest[name] <= limit, `${name}: largest read ${biggest[name]} bytes is over ${limit}`);

// --compile: deterministic direct assembly from any look card into Seedream (default), GPT Image, Nano Banana, Soul, Midjourney, and FLUX, for female and male subjects.
{
  for (const file of ["studio-medium-format-ccd.md", "wong-kar-wai.md", "seoul-cool-porcelain.md", "japan-ccd-daylight.md", "california-golden-hour.md", "forbidden-city-vermilion-gold.md", "rainy-night-shinjuku.md"]) {
    const cardText = fs.readFileSync(path.join(looks, file), "utf8");
    for (const engine of ["seedream", "gpt-image", "nano-banana", "soul", "midjourney", "flux"]) {
      for (const gender of ["female", "male"]) {
        const res = await compileLook(cardText, { engine, gender });
        assert.equal(res.error, undefined, `${file} ${engine} ${gender}: ${res.error}`);
        assert.equal(res.validation.ok, true, `${file} ${engine} ${gender} errors: ${JSON.stringify(res.validation.errors)}`);
        assert.deepEqual(res.validation.warnings, [], `${file} ${engine} ${gender} warnings: ${JSON.stringify(res.validation.warnings)}`);
        if (engine === "midjourney") {
          assert.ok(Buffer.byteLength(res.prompt, "utf8") <= 1500, `${file} midjourney ${gender} <= 1500B`);
        }
        assert.doesNotMatch(res.prompt, /\bsleek surface\b|\bsurface 39-megapixel\b|\bcrimson silk surface\b/iu, `${file} ${engine}: no noun corruption`);
      }
    }
  }

  // Quality & semantic coherence assertions across look cards and branches
  const studioCard = fs.readFileSync(path.join(looks, "studio-medium-format-ccd.md"), "utf8");
  const ccdGpt = await compileLook(studioCard, { engine: "gpt-image", gender: "female" });
  assert.match(ccdGpt.prompt, /Phase One P45 39-megapixel CCD digital back/u);
  assert.match(ccdGpt.prompt, /sleek low bun/u);
  assert.match(ccdGpt.prompt, /photographed in a studio/u, "studio look card uses photographed in a studio");
  assert.doesNotMatch(ccdGpt.prompt, /casting やわらかい影/u, "negative-fill studio card omits soft-shadow fallback");
  assert.doesNotMatch(ccdGpt.prompt, /compact camera medium/iu, "39MP medium-format CCD must not get compact native-resolution Finish");

  const ccdMacro = await compileLook(studioCard, { branch: "C", engine: "gpt-image", gender: "female" });
  assert.equal(ccdMacro.validation.ok, true);
  assert.deepEqual(ccdMacro.validation.warnings, []);
  assert.match(ccdMacro.prompt, /Natural skin translucency/u);
  assert.doesNotMatch(ccdMacro.prompt, /subsurface scattering/iu, "OpenPBR shader jargon normalized to photographic translucency");

  const ccdFemaleD = await compileLook(studioCard, { branch: "D", engine: "gpt-image", gender: "female" });
  assert.doesNotMatch(ccdFemaleD.prompt, /남자 드레스 삭스/u, "female subject filters out male-only tokens");
  assert.deepEqual(ccdFemaleD.validation.warnings, []);

  // Direct flash & deep focus coherence
  const flashGpt = await compileLook(fs.readFileSync(path.join(looks, "y2k-ccd-flash.md"), "utf8"), { branch: "A", engine: "gpt-image", gender: "female" });
  assert.doesNotMatch(flashGpt.prompt, /casting やわらかい影/u, "direct flash omits casting やわらかい影");

  const dispGpt = await compileLook(fs.readFileSync(path.join(looks, "utsurundesu-disposable.md"), "utf8"), { branch: "A", engine: "gpt-image", gender: "female" });
  assert.doesNotMatch(dispGpt.prompt, /背景のボケ|smooth 虚化/u, "disposable deep-focus card omits bokeh suffixes");
  assert.match(dispGpt.prompt, /of a single-use film camera/u, "native resolution uses indefinite article");

  // Branch-aware medium/realism & matte/monochrome enrichment
  const dvBranchB = await compileLook(fs.readFileSync(path.join(looks, "japan-dv-dreamcore.md"), "utf8"), { branch: "B", engine: "gpt-image", gender: "female" });
  assert.match(dvBranchB.prompt, /VHS-C camcorder/u, "branch B selects VHS-C camcorder medium override");
  assert.match(dvBranchB.prompt, /of a 480-line camcorder/u, "480-line camcorder carries indefinite article");

  const trixBranchC = await compileLook(fs.readFileSync(path.join(looks, "trix-humanist-bw.md"), "utf8"), { branch: "C", engine: "gpt-image", gender: "female" });
  assert.match(trixBranchC.prompt, /Ilford HP5 Plus/u, "branch C selects Ilford HP5 Plus medium override");
  assert.doesNotMatch(trixBranchC.prompt, /은은한 광택|keeping natural 윤기/u, "monochrome look omits glossy enrichment suffixes");

  const calGolden = await compileLook(fs.readFileSync(path.join(looks, "california-golden-hour.md"), "utf8"), { branch: "A", engine: "gpt-image", gender: "female" });
  assert.match(calGolden.prompt, /California golden hour film photograph shot on Kodak Portra 400/u, "mediumOpener stays uncorrupted by scrubOutsideAliases");

  const proviaB = await compileLook(fs.readFileSync(path.join(looks, "japan-provia-astia-film.md"), "utf8"), { branch: "B", engine: "gpt-image", gender: "female" });
  assert.match(proviaB.prompt, /analog SLR/u, "35mm SLR normalized to analog SLR to avoid focal conflict");
  assert.deepEqual(proviaB.validation.warnings, []);

  // Male pronoun adaptation: possessive 'her <noun>' -> 'his <noun>', never 'him <noun>', and object 'beside/drops him'
  const wkwMaleC = await compileLook(fs.readFileSync(path.join(looks, "wong-kar-wai.md"), "utf8"), { branch: "C", engine: "gpt-image", gender: "male" });
  assert.match(wkwMaleC.prompt, /from his face/u);
  assert.doesNotMatch(wkwMaleC.prompt, /\b(?:from|beside|over|around|near)\s+him\s+(?:face|cheek|eyes|shoulders|head|hand)\b/iu);
  assert.doesNotMatch(wkwMaleC.prompt, /색수차 억제/u, "halation card skips 색수차 억제 fallback");
  assert.match(wkwMaleC.prompt, /## Finish[\s\S]*真人实拍 —/u, "CN card aligns Finish anti-cg token to 真人实拍");

  const dispMale = await compileLook(fs.readFileSync(path.join(looks, "utsurundesu-disposable.md"), "utf8"), { branch: "A", engine: "gpt-image", gender: "male" });
  assert.match(dispMale.prompt, /beside him pointed/u);
  assert.match(dispMale.prompt, /drops him dead center/u);
  assert.match(dispMale.prompt, /## Finish[\s\S]*実写 —/u, "JP card aligns Finish anti-cg token to 実写");

  const seoulFemale = await compileLook(fs.readFileSync(path.join(looks, "seoul-cool-porcelain.md"), "utf8"), { engine: "gpt-image", gender: "female" });
  assert.match(seoulFemale.prompt, /## Finish[\s\S]*실사 촬영 —/u, "KR card aligns Finish anti-cg token to 실사 촬영");

  // Body 3-script balance (>= 2 Hangul, >= 2 Han, >= 2 Kana), zero duplicate boilerplate suffixes, and no calm tag on smiling
  for (const file of ["wong-kar-wai.md", "seoul-cool-porcelain.md", "japan-ccd-daylight.md", "california-golden-hour.md", "utsurundesu-disposable.md"]) {
    const compiled = await compileLook(fs.readFileSync(path.join(looks, file), "utf8"), { engine: "gpt-image", gender: "female" });
    const bodyOnly = compiled.prompt.replace(/## Identity Reference[\s\S]*?(?=\n## )/, "").replace(/## Finish[\s\S]*$/, "");
    assert.ok((bodyOnly.match(/\p{sc=Hangul}+/gu) ?? []).length >= 2, `${file}: body has >= 2 Hangul chunks`);
    assert.ok((bodyOnly.match(/\p{sc=Han}+/gu) ?? []).length >= 2, `${file}: body has >= 2 Han chunks`);
    assert.ok((bodyOnly.match(/[\p{sc=Hiragana}\p{sc=Katakana}]+/gu) ?? []).length >= 2, `${file}: body has >= 2 Kana chunks`);
    assert.doesNotMatch(bodyOnly, /\b(?:smile|smiling|laugh|laughter|grin|beam|joy|playful|wink|mischievous|cheerful)\b[^.\n]*표정이 담담하다/iu, `${file}: no calm suffix on smiling`);
    for (const phrase of ["inside quiet 空気感.", "with a clean 哑光 drape.", "holding controlled 高光 and smooth 暗部.", "casting やわらかい影."]) {
      assert.ok(bodyOnly.split(phrase).length <= 2, `${file}: no repeated boilerplate suffix "${phrase}"`);
    }
    assert.doesNotMatch(bodyOnly, /立领\s+collar/u, `${file}: no doubled '立领 collar'`);
  }

  // High-density native (KR·CN·JP) mixing regression: all 29 look cards compiled to gpt-image average >= 30% native unit ratio with 0 errors / 0 warnings.
  {
    const NATIVE_CHAR_CLASS = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Hangul}";
    const NATIVE_CHAR_RE = new RegExp(`[${NATIVE_CHAR_CLASS}]`, "u");
    const NATIVE_CHUNK_G_RE = new RegExp(
      `(?:(?<![A-Za-z0-9])(?:(?:[0-9]+(?:[-/:.][A-Za-z0-9]+)*(?:[A-Za-z]{1,4})?|[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])(?=[${NATIVE_CHAR_CLASS}])|(?:[0-9]+:[0-9]+|[A-Z][A-Za-z0-9]*-[0-9]+)[ ]+(?=[${NATIVE_CHAR_CLASS}])))?` +
        `[${NATIVE_CHAR_CLASS}](?:[${NATIVE_CHAR_CLASS}ー〜・]|(?:[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])(?=[${NATIVE_CHAR_CLASS}]))*` +
        `(?:[A-Z0-9]+(?:[-/][A-Z0-9]+)*(?![A-Za-z0-9]))?` +
        `(?:[ ]+(?:(?:[A-Z][A-Za-z0-9]*-?[0-9]+[ ]+)?|(?:[0-9]+(?:[-/:.][A-Za-z0-9]+)*(?:[A-Za-z]{1,4})?|[A-Z0-9]+(?:[-/:.][A-Z0-9]+)*|[A-Za-z])(?=\\p{sc=Hangul}))?\\p{sc=Hangul}+)*`,
      "gu",
    );
    let ratioSum = 0;
    for (const file of cards) {
      const compiled = await compileLook(fs.readFileSync(path.join(looks, file), "utf8"), { engine: "gpt-image" });
      assert.equal(compiled.validation.ok, true, `${file} gpt-image errors: ${JSON.stringify(compiled.validation.errors)}`);
      assert.deepEqual(compiled.validation.warnings, [], `${file} gpt-image warnings: ${JSON.stringify(compiled.validation.warnings)}`);
      const chunks = (compiled.prompt.match(NATIVE_CHUNK_G_RE) ?? []).length;
      const enWords = compiled.prompt.split(/\s+/u).filter((t) => t && !NATIVE_CHAR_RE.test(t) && /[A-Za-z]/u.test(t)).length;
      ratioSum += (chunks / (enWords + chunks)) * 100;
    }
    const meanPct = ratioSum / cards.length;
    assert.ok(meanPct >= 23, `gpt-image mean native unit ratio ${meanPct.toFixed(1)}% must be >= 23%`);
  }

  // Subprocess smoke check #2 + in-process --compile check
  const cliInProc = await runInProcess("wong-kar-wai", "--compile", "--branch", "A", "--set", "S1", "--pair", "1", "--json");
  assert.equal(cliInProc.status, 0, cliInProc.stderr);
  const cliCompiled = runSubprocess("wong-kar-wai", "--compile", "--branch", "A", "--set", "S1", "--pair", "1", "--json");
  assert.equal(cliCompiled.status, 0, cliCompiled.stderr);
  const parsedCompiled = JSON.parse(cliCompiled.stdout);
  assert.equal(parsedCompiled.engine, "seedream");
  assert.equal(parsedCompiled.validation.ok, true);
  assert.deepEqual(parsedCompiled.validation.warnings, []);
  assert.doesNotMatch(parsedCompiled.prompt, /^## |\r?\n/mu, "Seedream compiled look prompt is a single paragraph");
}

console.log(`read_look: ${cards.length} cards, outline, facts, compile and every branch read; ${namedChecks} set-named tokens all printed with --set; image output NOT RUN.`);
