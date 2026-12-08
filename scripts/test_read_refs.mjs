#!/usr/bin/env node
// read_refs.mjs must cut sections at the right headings, and every
// "[file](references/...) §section" pointer in SKILL.md must resolve, so the
// section-scoped reading path stays usable when headings are renamed.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BUNDLES, PART_LIMIT_BYTES, cutParts, expandBundles, extractSection, parseHeadings, parsePart, partitionChunks, readTargets } from "./read_refs.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRefsScript = path.join(root, "scripts", "read_refs.mjs");
const CONCURRENCY = Math.min(12, Math.max(8, typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length));

async function runPool(items, concurrency = CONCURRENCY) {
  const errors = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      try {
        await items[idx]();
      } catch (err) {
        errors[idx] = err;
      }
    }
  }));
  for (const err of errors) if (err) throw err;
}

function runCli(args, file = readRefsScript, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { stdio: ["ignore", "pipe", "pipe"], ...opts });
    const out = [];
    const err = [];
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => err.push(chunk));
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({
        status,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
  });
}

const cliTasks = [];
const enqueueCli = (fn) => { cliTasks.push(fn); };

const sample = [
  "# Title",
  "## 3. Parent",
  "parent body",
  "### 3.1 First child",
  "one",
  "~~~",
  "## 9. heading inside a fence",
  "~~~",
  "### 3.2 Second child",
  "two",
  "## 0-1. Other",
  "other",
  "## Named section",
  "named",
].join("\n");

assert.equal(extractSection(sample, "3").body.split("\n").at(-1), "two", "§3 covers its children");
assert.equal(extractSection(sample, "3.1").body, "### 3.1 First child\none\n~~~\n## 9. heading inside a fence\n~~~");
assert.equal(extractSection(sample, "3.2").body, "### 3.2 Second child\ntwo");
assert.ok(extractSection(sample, "0").error, "§0 must not match 0-1");
assert.equal(extractSection(sample, "0-1").body, "## 0-1. Other\nother");
assert.equal(extractSection(sample, "Named section").body, "## Named section\nnamed");
assert.equal(extractSection(sample, "3.2~0-1").body, "### 3.2 Second child\ntwo\n## 0-1. Other\nother");
assert.ok(extractSection(sample, "9").error, "headings inside fences are ignored");
assert.equal(extractSection(sample, "Named-section").body, "## Named section\nnamed", "hyphens match spaces in titled keys");

// Nested fence examples must stay opaque, including a shorter or annotated
// apparent closer. CommonMark allows a longer same-marker closing fence.
for (const marker of ["`", "~"]) {
  const fenced = ["## Real", marker.repeat(4) + "markdown", marker.repeat(3),
    "## Fake", marker.repeat(4) + "not-a-closer", "## Also fake",
    marker.repeat(5), "## Next", "end"].join("\n");
  assert.deepEqual(parseHeadings(fenced).headings.map(h => h.title), ["Real", "Next"]);
  assert.equal(extractSection(fenced, "Real").body, fenced.split("\n").slice(0, 7).join("\n"));
  assert.ok(extractSection(fenced, "Fake").error);
  const crlf = fenced.replace(/\n/g, "\r\n");
  assert.deepEqual(parseHeadings(crlf).headings.map(h => h.title), ["Real", "Next"]);
  assert.equal(extractSection(crlf, "Real").body, crlf.split("\n").slice(0, 7).join("\n").trimEnd());
  assert.ok(extractSection(crlf, "Fake").error);
}

// Overlap is deduplicated by source line, not text value, and requests keep
// their first-occurrence order. The repeated fence lines must both survive.
function expectedCoverage(targets, read) {
  const seen = new Set();
  const ordered = [];
  for (const target of targets) {
    const [file, raw] = target.split("#");
    const text = read(file);
    const specs = (raw ?? "").split(",").filter((spec) => spec.trim());
    for (const spec of specs.length ? specs : [null]) {
      const section = spec === null ? { from: 1, to: text.split("\n").length } : extractSection(text, spec);
      assert.equal(section.error, undefined);
      for (let line = section.from; line <= section.to; line += 1) {
        const key = `${file}:${line}`;
        if (!seen.has(key)) { seen.add(key); ordered.push(key); }
      }
    }
  }
  return ordered;
}

function actualCoverage(output, read) {
  const covered = [];
  const chunks = [...output.matchAll(/^==> (.+)\n([\s\S]*?)(?=^==> |$(?![\s\S]))/gm)];
  for (const [, header, body] of chunks) {
    const match = header.match(/^(.*?)(?: §.*?)?(?: \(L(\d+)-(\d+)\))?$/);
    const [, file, from, to] = match;
    const lines = read(file).split("\n");
    const start = from ? Number(from) : 1;
    const end = to ? Number(to) : lines.length;
    assert.equal(body.trimEnd(), lines.slice(start - 1, end).join("\n").trimEnd(), "fragment matches its source range");
    for (let line = start; line <= end; line += 1) covered.push(`${file}:${line}`);
  }
  return covered;
}

const sampleRead = () => sample;
for (const targets of [
  ["sample#3,3.1,3.2", "sample#3"],
  ["sample#3.1", "sample#3"],
  ["sample#3.2~0-1", "sample#3~Named section"],
  ["sample#3.1", "sample", "sample#Named section"],
  ["sample", "sample#3", "sample"],
  ["sample#Named section", "other#3", "sample#3.1", "sample#3"],
]) {
  const reads = [];
  const result = readTargets(targets, (file) => { reads.push(file); return sample; });
  assert.equal(result.error, undefined);
  assert.deepEqual(actualCoverage(result.text, sampleRead), expectedCoverage(targets, sampleRead));
  assert.equal(reads.length, new Set(targets.map((target) => target.split("#")[0])).size, "read each source only once per call");
}
assert.deepEqual(readTargets(["sample#missing"], sampleRead), { error: "sample: section not found: §missing" });
assert.deepEqual(readTargets(["sample"], () => { throw new Error("missing"); }), { error: "cannot read sample" });
assert.ok(readTargets(["sample#Named section~3"], sampleRead).error);
assert.equal(readTargets(["sample#3"], sampleRead).text, readTargets(["sample#3", "sample#3"], sampleRead).text);

// Real repeated/overlapping bundles: identical requested line coverage with
// fewer emitted bytes and exactly one read per distinct source.
const diskRead = (file) => fs.readFileSync(path.join(root, file), "utf8");
for (const names of [["gpt-image-portrait", "gpt-image-portrait"], ["gpt-image-new", "gpt-image-edit-structured"]]) {
  const targets = expandBundles(names.map((name) => `--bundle=${name}`)).targets;
  let reads = 0;
  const result = readTargets(targets, (file) => { reads += 1; return diskRead(file); });
  const separate = targets.map((target) => readTargets([target], diskRead).text).join("\n");
  assert.deepEqual(actualCoverage(result.text, diskRead), expectedCoverage(targets, diskRead));
  assert.ok(Buffer.byteLength(result.text) < Buffer.byteLength(separate), "overlapping bundles emit fewer bytes");
  assert.equal(reads, new Set(targets.map((target) => target.split("#")[0])).size);
  assert.ok(reads < targets.length, "overlapping bundles read fewer files");
  enqueueCli(async () => {
    const cliResult = await runCli(names.map((name) => `--bundle=${name}`));
    assert.equal(cliResult.status, 0, cliResult.stderr);
    assert.equal(cliResult.stdout, result.text + "\n", "CLI and API share exact deduplication");
  });
}

enqueueCli(async () => {
  const cli = await runCli([
    "references/image/surfaces.md#0",
    "references/image/surface-contracts.md#3.2,3.3",
  ], readRefsScript, { cwd: "/" });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.stdout.match(/^==> .*$/gm).map((line) => line.split(" (L")[0]), [
    "==> references/image/surfaces.md §0",
    "==> references/image/surface-contracts.md §3.2",
    "==> references/image/surface-contracts.md §3.3",
  ]);
});
enqueueCli(async () => {
  const missing = await runCli(["references/image/surfaces.md#no-such-section"]);
  assert.equal(missing.status, 1);
});

// Installs can sit behind symlinks (macOS /tmp, linked skill dirs); the CLI
// must still run instead of exiting 0 with no output.
enqueueCli(async () => {
  const linkDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-read-refs-"));
  const linkPath = path.join(linkDir, "read_refs.mjs");
  try {
    fs.symlinkSync(readRefsScript, linkPath);
    const viaLink = await runCli(["references/image/surfaces.md#0"], linkPath);
    assert.equal(viaLink.status, 0, viaLink.stderr);
    assert.match(viaLink.stdout, /^==> references\/image\/surfaces\.md §0/m, "symlinked CLI printed nothing");
  } finally {
    fs.rmSync(linkDir, { recursive: true, force: true });
  }
});

// Alias paths share the real source; TOC ignores selectors and remains usable.
const sourcePath = "references/image/surfaces.md";
const aliasResult = readTargets([`${sourcePath}#0`, `${path.join(root, sourcePath)}#0`]);
assert.equal(aliasResult.text, readTargets([`${sourcePath}#0`]).text);
enqueueCli(async () => {
  const tocResult = await runCli(["--toc", `${sourcePath}#missing`, `${sourcePath}#0`]);
  assert.equal(tocResult.status, 0, tocResult.stderr);
  assert.equal((tocResult.stdout.match(/\(toc\)/g) ?? []).length, 1);
  assert.match(tocResult.stdout, /\(L\d+, \d+ lines\)/);
});
enqueueCli(async () => {
  const mixedErrors = await runCli([`${sourcePath}#missing,0`, "no-such-file.md", `${sourcePath}#0`]);
  assert.equal(mixedErrors.status, 1);
  assert.match(mixedErrors.stderr, /section not found/);
  assert.match(mixedErrors.stderr, /cannot read/);
  assert.equal(mixedErrors.stdout, readTargets([`${sourcePath}#0`]).text + "\n", "CLI continues after errors without repeating valid content");
});
enqueueCli(async () => {
  const noArgs = await runCli([]);
  assert.equal(noArgs.status, 2);
});

// SKILL.md and reading-map.md pointers: the text after "§" must start with a
// heading's number (e.g. "3.2", "0-1") or its full title.
function headingKeys(file) {
  const { headings } = parseHeadings(fs.readFileSync(file, "utf8"));
  return headings.map((heading) => {
    const title = heading.title.replace(/`/g, "").trim();
    const number = title.match(/^([0-9]+(?:[.-][0-9]+)*)/);
    return { title: title.toLowerCase(), number: number ? number[1] : null };
  });
}

function pointerResolves(keys, candidate) {
  const text = candidate.toLowerCase();
  return keys.some(({ title, number }) => {
    if (number && text.startsWith(number)) {
      const rest = text.slice(number.length);
      return !/^(?:[0-9]|[.-][0-9])/.test(rest);
    }
    return text.startsWith(title);
  });
}

const failures = [];
let checked = 0;
for (const file of ["SKILL.md", "references/reading-map.md"]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const base = path.dirname(path.join(root, file));
  for (const line of text.split("\n")) {
    const links = [...line.matchAll(/\]\(([^)#\s]+\.md)\)/g)];
    links.forEach((link, index) => {
      const start = link.index + link[0].length;
      const end = index + 1 < links.length ? links[index + 1].index : line.length;
      const tail = line.slice(start, end);
      const target = path.resolve(base, link[1]);
      if (!fs.existsSync(target)) {
        failures.push(file + " -> " + link[1] + " (missing)");
        return;
      }
      const keys = headingKeys(target);
      for (const match of tail.matchAll(/§/g)) {
        const candidate = tail.slice(match.index + 1);
        checked += 1;
        if (!pointerResolves(keys, candidate)) failures.push(file + ": " + link[1] + " §" + candidate.slice(0, 40));
      }
    });
  }
}
assert.ok(checked >= 15, "expected section pointers in SKILL.md and reading-map.md, found " + checked);
assert.deepEqual(failures, [], "unresolved section pointers");
const skill = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");

// Named bundles: BUNDLES is the only definition. Every bundle must resolve, every
// bundle name in SKILL.md tables must exist, and every bundle must be named in
// SKILL.md so dead bundles do not accumulate. Extra read_refs arguments written
// in table rows must still resolve.
function shellWords(text) {
  return [...text.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]);
}
for (const [name, targets] of Object.entries(BUNDLES)) {
  assert.match(name, /^[a-z0-9-]+$/, "bundle names stay shell-safe: " + name);
  const result = readTargets(targets);
  assert.equal(result.error, undefined, "bundle " + name + " does not resolve: " + result.error);
  assert.ok(result.text.length > 100, "bundle " + name + " is empty");
  const originalChunks = targets.flatMap((target) => {
    const [file, raw] = target.split("#");
    const text = diskRead(file);
    if (!raw) return [`==> ${file}\n${text.trimEnd()}\n`];
    return raw.split(",").map((spec) => {
      const section = extractSection(text, spec);
      return `==> ${file} §${spec.trim()} (L${section.from}-${section.to})\n${section.body}\n`;
    });
  });
  assert.equal(result.text, originalChunks.join("\n"), "standalone bundle output remains unchanged: " + name);
}
assert.deepEqual(expandBundles(["--bundle", "video", "a.md#1", "--bundle=gpt-image-new"]).targets, [
  ...BUNDLES.video,
  "a.md#1",
  ...BUNDLES["gpt-image-new"],
]);
assert.deepEqual(expandBundles(["--bundle", "nope"]).unknown, ["nope"]);

const bundleFailures = [];
// reading-map.md rows carry copy-ready read_refs arguments; they must resolve too.
for (const line of fs.readFileSync(path.join(root, "references", "reading-map.md"), "utf8").split("\n")) {
  if (!line.startsWith("|")) continue;
  for (const code of line.matchAll(/`([^`]*references\/[^`]*)`/g)) {
    for (const word of shellWords(code[1])) {
      if (word.startsWith("--")) continue;
      const [file, specs] = word.split("#");
      const full = path.join(root, file);
      if (!fs.existsSync(full)) { bundleFailures.push("reading-map: " + word); continue; }
      for (const spec of (specs ?? "").split(",").filter(Boolean)) {
        if (extractSection(fs.readFileSync(full, "utf8"), spec).error) bundleFailures.push("reading-map: " + word);
      }
    }
  }
}
const namedInSkill = new Set();
let bundleTable = false;
for (const line of skill.split("\n")) {
  if (!line.startsWith("|")) continue;
  if (line.includes("--bundle")) bundleTable = true;
  else if (line.startsWith("|---")) continue;
  else if (!line.includes("`")) bundleTable = false;
  if (bundleTable) {
    for (const code of line.matchAll(/`([a-z0-9-]+)`/g)) {
      if (!Object.hasOwn(BUNDLES, code[1])) bundleFailures.push("unknown bundle name " + code[1]);
      else namedInSkill.add(code[1]);
    }
  }
  for (const code of line.matchAll(/`([^`]*references\/[^`]*)`/g)) {
    for (const word of shellWords(code[1])) {
      const [file, specs] = word.split("#");
      const full = path.join(root, file);
      if (!fs.existsSync(full)) {
        bundleFailures.push(word);
        continue;
      }
      for (const spec of (specs ?? "").split(",").filter(Boolean)) {
        if (extractSection(fs.readFileSync(full, "utf8"), spec).error) bundleFailures.push(word);
      }
    }
  }
}
assert.deepEqual(bundleFailures, [], "unresolved read_refs bundles or arguments in SKILL.md");
assert.deepEqual([...namedInSkill].sort(), Object.keys(BUNDLES).sort(), "SKILL.md must name every bundle exactly");

enqueueCli(async () => {
  const viaBundle = await runCli(["--bundle", "gpt-image-edit", "references/image/from-image.md#1"]);
  assert.equal(viaBundle.status, 0, viaBundle.stderr);
  assert.deepEqual(viaBundle.stdout.match(/^==> .*$/gm).map((line) => line.split(" (L")[0]), [
    "==> references/image/surfaces.md §0",
    "==> references/image/image-brief.md §1",
    "==> references/image/image-brief.md §2.1",
    "==> references/image/image-brief.md §6",
    "==> references/image/image-brief.md §7",
    "==> references/image/image-brief.md §8",
    "==> references/image/image-brief.md §9",
    "==> references/image/surface-contracts.md §3.3",
    "==> references/image/from-image.md §1",
  ]);
});
enqueueCli(async () => {
  const unknownBundle = await runCli(["--bundle", "nope"]);
  assert.equal(unknownBundle.status, 2);
  assert.match(unknownBundle.stderr, /unknown bundle: nope/);
});
// --part n/m: the parts together are the whole output, cut at section boundaries, in order, about equal in size, each with a first line that names the next command.
assert.deepEqual(parsePart(["--bundle", "x", "--part", "2/3"]), { rest: ["--bundle", "x"], part: { n: 2, m: 3 } });
assert.deepEqual(parsePart(["--part=1/4", "a.md"]), { rest: ["a.md"], part: { n: 1, m: 4 } });
for (const bad of ["0/3", "4/3", "x", "1/", "2"]) assert.ok(parsePart(["--part", bad]).error, `--part ${bad} is refused`);
assert.deepEqual(partitionChunks(["aaaa", "bb", "cccc", "dd", "eeee", "ff"], 3), [0, 0, 1, 1, 2, 2], "chunks go to the part holding their middle");
assert.deepEqual(partitionChunks(["one chunk"], 3), [1], "a single chunk lands in the middle part");
{
  // A long chunk may be cut at a heading inside it; the cut piece gets its own "==>" line, and pieces in one part join back.
  const lines = ["# A", "one", "## B", "two"];
  const result = { chunk: "==> a.md §A\n# A\none\n## B\ntwo\n", file: "a.md", label: " §A", from: 0, to: 4, lines, cuts: [2] };
  assert.deepEqual(cutParts([result], 1), [[result.chunk]], "one part keeps the chunk whole");
  assert.deepEqual(cutParts([result], 2), [["==> a.md §A (L1-2)\n# A\none\n"], ["==> a.md §A (L3-4)\n## B\ntwo\n"]], "two parts cut at the inner heading");
}
{
  let wholeOut;
  const partOuts = new Array(3);
  enqueueCli(async () => { wholeOut = await runCli(["--bundle", "gpt-image-portrait"]); });
  for (let n = 1; n <= 3; n += 1) {
    enqueueCli(async () => { partOuts[n - 1] = await runCli(["--bundle", "gpt-image-portrait", "--part", `${n}/3`]); });
  }
  enqueueCli(async () => {
    assert.equal((await runCli(["--bundle", "gpt-image-portrait", "--part", "4/3"])).status, 2, "n above m exits 2");
  });
  enqueueCli(async () => {
    const small = await runCli(["--bundle", "map", "--part", "3/3"]);
    assert.equal(small.status, 0, small.stderr);
    assert.match(small.stdout, /^part 3 of 3, last part/);
  });

  // 90 bytes of Hangul then three 30-byte Latin chunks: by bytes the Hangul chunk fills part 1 alone (by characters it would take a Latin chunk with it).
  assert.deepEqual(partitionChunks(["가".repeat(30), "a".repeat(30), "a".repeat(30), "a".repeat(30)], 2), [0, 1, 1, 1], "chunks are balanced by bytes");

  const listing = await runCli(["--bundles"]);
  assert.equal(listing.status, 0, listing.stderr);
  for (const name of Object.keys(BUNDLES)) assert.match(listing.stdout, new RegExp("^" + name + "  \\(\\d+ chars, \\d+ bytes(?:, read in \\d+ parts: --part 1/\\d+ to \\d+/\\d+[^)]*)?\\)$", "m"));
  // The photo-extraction bundle (the main use) stays within five 24,000-byte parts.
  assert.ok(Number(listing.stdout.match(/^gpt-image-extract .*read in (\d+) parts/m)?.[1] ?? 1) <= 5, "gpt-image-extract reads in at most 5 parts");
  assert.equal(listing.stdout.match(/^seedream-extract .*read in (\d+) parts/m), null, "seedream-extract fits in a single part");
  // Every bundle read in the parts --bundles names keeps each part at least 5% under the byte limit (the limit is bytes, so parts are balanced by bytes).
  for (const name of Object.keys(BUNDLES)) {
    const m = Number(new RegExp(`^${name}  \\(.*read in (\\d+) parts`, "m").exec(listing.stdout)?.[1] ?? 1);
    for (let n = 1; n <= m; n += 1) {
      enqueueCli(async () => {
        const out = m === 1 ? await runCli(["--bundle", name]) : await runCli(["--bundle", name, "--part", `${n}/${m}`]);
        assert.equal(out.status, 0, out.stderr);
        const bytes = Buffer.byteLength(out.stdout);
        assert.ok(bytes <= 0.95 * PART_LIMIT_BYTES, `${name} part ${n}/${m} is ${bytes} bytes, over 95% of ${PART_LIMIT_BYTES}`);
      });
    }
  }

  // Per-bundle total UTF-8 byte ceiling regression gate covering every named bundle in BUNDLES.
  const BUNDLE_BYTE_CEILINGS = {
    "gpt-image-new": 16000,
    "gpt-image-new-structured": 18000,
    "gpt-image-portrait": 18000,
    "gpt-image-edit": 21400,
    "gpt-image-edit-structured": 18000,
    "seedream-extract": 22800,
    "gpt-image-extract": 48000,
    video: 22000,
    "video-i2v": 22800,
    map: 4000,
    "image-prompt-conversion": 18000,
    "image-other-engine": 20000,
    "seedream-new": 18000,
    "seedream-portrait": 24000,
    "seedream-edit": 14000,
    "nano-banana-portrait": 22000,
  };
  assert.deepEqual(Object.keys(BUNDLE_BYTE_CEILINGS).sort(), Object.keys(BUNDLES).sort(), "BUNDLE_BYTE_CEILINGS covers every bundle");
  for (const [name, ceiling] of Object.entries(BUNDLE_BYTE_CEILINGS)) {
    const totalBytes = Buffer.byteLength(readTargets(BUNDLES[name]).text);
    assert.ok(totalBytes <= ceiling, `bundle ${name} grew to ${totalBytes} bytes (ceiling ${ceiling})`);
  }

  await runPool(cliTasks);

  assert.equal(wholeOut.status, 0, wholeOut.stderr);
  // Parts may cut a section between its subsections, so compare the body lines and check that every piece starts at a heading.
  const bodyLines = (text) => text.split("\n").filter((line) => line.trim() && !line.startsWith("==> "));
  const gathered = [];
  const sizes = [];
  for (let n = 1; n <= 3; n += 1) {
    const out = partOuts[n - 1];
    assert.equal(out.status, 0, out.stderr);
    const [first, ...body] = out.stdout.split("\n\n");
    assert.match(first, n < 3 ? new RegExp(`^part ${n} of 3, next: node scripts/read_refs\\.mjs --bundle gpt-image-portrait --part ${n + 1}/3(?: \\(.*\\))?$`) : /^part 3 of 3, last part$/, `part ${n} first line`);
    assert.equal(first.includes(" ("), n === 1, `part ${n} first line names the rest only while two or more parts are left`);
    const text = body.join("\n\n");
    const pieces = text.split(/(?=^==> )/m).filter(Boolean);
    for (const piece of pieces) assert.match(piece.split("\n")[1] ?? "", /^#{1,6} /, `part ${n} piece starts at a heading: ${piece.split("\n")[0]}`);
    gathered.push(...bodyLines(text));
    sizes.push(Buffer.byteLength(text));
  }
  assert.deepEqual(gathered, bodyLines(wholeOut.stdout), "the three parts hold every line once, in order");
  // Parts are cut by bytes: measured max share 0.3414 (30625/29560/29517 bytes); the old 0.45 was 1.216x its code-point share 0.3699, so 0.3414 * 1.216 = 0.4153, rounded up to 0.42.
  assert.ok(Math.max(...sizes) < 0.42 * sizes.reduce((a, b) => a + b, 0), `parts are about equal (bytes): ${sizes}`);
}
console.log("read_refs: section extraction ok; " + checked + " section pointers and " + Object.keys(BUNDLES).length + " named bundles resolve");
