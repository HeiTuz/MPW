#!/usr/bin/env node
// Print only the requested Markdown sections so one call can load several
// reference sections instead of whole files.
//
//   node scripts/read_refs.mjs references/image/surfaces.md#0 references/image/surface-contracts.md#3.2
//   node scripts/read_refs.mjs "references/templates/common.md#기준 원문과 누적 수정"
//   node scripts/read_refs.mjs --toc references/image/lanes.md
//   node scripts/read_refs.mjs --bundle gpt-image-portrait references/image/from-image.md#1
//   node scripts/read_refs.mjs --bundles
//   node scripts/read_refs.mjs --bundle gpt-image-portrait --part 1/5
//
// A section runs from its heading to the next heading of the same or higher
// level. "#A,B" reads several sections, "#A~B" reads from A through the end of B,
// and a path without "#" prints the whole file. Repeated/overlapping requests
// emit each source line once, in first-request order, with source line ranges
// on any remaining fragments. Relative paths resolve against
// the skill root first, then the current directory.
//
// "--bundle <name>" expands to the ready-made target list below, so the common
// starting sets in SKILL.md need no hand-copied, shell-quoted arguments. Extra
// targets after a bundle are read in order. "--bundles" lists every bundle with
// its targets and current character count. BUNDLES is the only definition of
// these sets; SKILL.md refers to them by name.
//
// "--part n/m" prints only the n-th of m pieces of the output, cut at section
// boundaries (a long section may be cut between its subsections, and the cut
// piece gets its own "==>" line with its line range) so the pieces have about
// the same size. The first line says
// "part n of m, next: <command>" (with two or more parts left, it says the rest are independent calls for the same message),
// so a long bundle can be read in pieces when one tool output cannot hold it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 고정 몫 파일에서 기본으로 읽는 범위: 머리말~입력 용도별(맨 끝 '한국어 문안'은 프롬프트 언어가 한국어일 때만 따로 읽는다).
const FIXED_LINES = "references/image/fixed-lines.md#고정 몫: 층마다 늘 붙는 줄~입력 용도별로 붙는 것";
// 새 인물 이미지(gpt-image-portrait)는 추출·비인물 대조 표인 '입력 용도별로 붙는 것'을 빼고 Finish까지 읽는다.
const FIXED_LINES_PORTRAIT = "references/image/fixed-lines.md#고정 몫: 층마다 늘 붙는 줄~Finish";
// 사람이 주인공이 아닌 새 이미지(gpt-image-new)는 Identity Reference·Hair and makeup·인물용 Light(face-light·catchlight)·Camera(인물 프레이밍·얼굴 원근) 고정 몫을 뺀다.
const FIXED_LINES_NON_PORTRAIT = "references/image/fixed-lines.md#고정 몫: 층마다 늘 붙는 줄~절차,Optics,Finish~입력 용도별로 붙는 것";
// 사진 추출은 Camera 절(프레이밍·렌즈 고정 줄)을 뺀다. 추출은 '입력 용도별' 표대로 사진의 비율·잘린 자리·렌즈를 쓴다.
const FIXED_LINES_EXTRACT = "references/image/fixed-lines.md#고정 몫: 층마다 늘 붙는 줄~Optics,Finish~입력 용도별로 붙는 것";
// 층별 토큰 사전 색인에서 사용법, 그 1항이 가리키는 층별 파일 표만 읽는다(문화권 룩 묶음 소절은 뺀다). 대표 토큰 표는 파일에 남아 있고 셸이 없을 때 직접 읽는다.
const LEXICON_INDEX = "references/image/layer-lexicon.md#사용법~층별 파일";

export const BUNDLES = {
  // 대상 미정·GPT Image 새 이미지(사람이 주인공이 아닐 때). 4-매크로 압축 계약(bundle-compact.md) + surfaces.md §0으로 1파트에 담는다. 도해·슬라이드·UI·만화·로고는 -structured.
  "gpt-image-new": ["references/image/surfaces.md#0", "references/image/bundle-compact.md#0~3,5"],
  "gpt-image-new-structured": ["references/image/surfaces.md#0", "references/image/bundle-compact.md#0~3,5", "references/image/surface-contracts.md#3.4"],
  // 대상 미정·GPT Image 인물·셀피·패션 화보 새 이미지. 4-매크로 압축 계약 + 인물 압축 본보기(1파트).
  "gpt-image-portrait": ["references/image/surfaces.md#0", "references/image/bundle-compact.md#0~4"],
  // 대상 미정·GPT Image 원본 편집(image-brief §1·§2.1·§6~§9 + 편집 패턴 §3.3). 참조 사진의 역할·관찰이 필요하면 from-image.md#1을 덧붙인다.
  "gpt-image-edit": ["references/image/surfaces.md#0", "references/image/image-brief.md#1,2.1,6,7,8,9", "references/image/surface-contracts.md#3.3"],
  "gpt-image-edit-structured": ["references/image/surfaces.md#0", "references/image/bundle-compact.md#0,2", "references/image/image-brief.md#7,8", "references/image/surface-contracts.md#3.3,3.4"],
  // 대상 미정·GPT Image로 사진(첨부 이미지)을 보고 그 사진을 다시 만들 프롬프트를 쓸 때. 4-매크로 압축 계약 + §12 추출 정본.
  "gpt-image-extract": ["references/image/surfaces.md#0", "references/image/bundle-compact.md#0~3", "references/image/image-brief.md#12"],
  // 영상 생성.
  video: ["references/image/surfaces.md#0", "references/image/lanes.md#영상 공통 규칙,이미지 슬롯 기본값", "references/image/model-routing.md#6"],
  // 영상 I2V·첫 프레임·모션 변환 (1파트).
  "video-i2v": [
    "references/image/surfaces.md#0",
    "references/image/lanes.md#영상 공통 규칙,이미지 슬롯 기본값",
    "references/image/from-image.md#1.2",
    "references/image/video-prompt-workflow.md#참조 준비와 클립별 입력 순서,참조 역할을 나누는 예,시작 이미지와 움직임을 나누는 예",
  ],
  // 묶음 밖의 판단: 읽기 지도 표를 읽고 그 행의 절만 이어 읽는다.
  map: ["references/reading-map.md"],
  // 이미지·영상 프롬프트의 엔진 간 변환. §6 색인이 가리키는 엔진 어댑터 절을 덧붙인다.
  "image-prompt-conversion": ["references/image/prompt-conversion.md", "references/image/bundle-compact.md#6", "references/image/model-routing.md#6"],
  // 다른 엔진(Seedream·Nano Banana·Midjourney·Soul)을 지정한 새 이미지. 4-매크로 압축 계약 + 타 엔진 로어링 표(1파트).
  "image-other-engine": ["references/image/surfaces.md#0", "references/image/bundle-compact.md#0~4,6"],
  // Seedream 인물·다중 참조 새 이미지 (1파트).
  "seedream-portrait": [
    "references/image/surfaces.md#0",
    "references/image/bundle-compact.md#1~3,6",
    "references/image/seedream-5-pro.md#인물 생성,인물 참조 배정,다중 이미지 권한",
    "references/image/seedream-5-5.md#생성·참조 이미지",
  ],
  // Nano Banana 인물·참조 새 이미지 (1파트).
  "nano-banana-portrait": [
    "references/image/surfaces.md#0",
    "references/image/bundle-compact.md#1~3,6",
    "references/image/nano-banana.md",
  ],
};

export function parseHeadings(text) {
  const lines = text.split("\n");
  const headings = [];
  let fence = null;
  lines.forEach((line, index) => {
    // Parse CRLF like LF without rewriting the returned source lines/body.
    line = line.replace(/\r$/, "");
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence !== null) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] &&
          fenceMatch[1].length >= fence.length && /^[ \t]*$/.test(fenceMatch[2])) fence = null;
      return;
    }
    if (fenceMatch && !(fenceMatch[1][0] === "`" && fenceMatch[2].includes("`"))) {
      fence = fenceMatch[1];
      return;
    }
    const match = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (match) headings.push({ level: match[1].length, title: match[2], line: index });
  });
  return { lines, headings };
}

// Keys match case-insensitively; hyphens and spaces are interchangeable so an
// anchor-style "역할·권한-라우팅" still finds "역할·권한 라우팅". Numbered keys
// ("0-1", "3.2") are matched on the raw title before this normalization.
function normalize(value) {
  return value.replace(/^§/, "").replace(/`/g, "").trim().toLowerCase().replace(/[-\s]+/g, " ");
}

function rawKey(value) {
  return value.replace(/^§/, "").replace(/`/g, "").trim().toLowerCase();
}

// "3" matches "3. S3 — ..." but not "3.1 ..."; "0" does not match "0-1. ...".
function numberedKeyMatches(title, key) {
  if (!/^[0-9]/.test(key)) return false;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}(?:\\.(?![0-9])|\\s|$)`).test(title);
}

export function findHeading(headings, rawKeyInput) {
  const numbered = rawKey(rawKeyInput);
  if (/^[0-9]+(?:[.-][0-9]+)*$/.test(numbered)) {
    return headings.findIndex((heading) => numberedKeyMatches(rawKey(heading.title), numbered));
  }
  const key = normalize(rawKeyInput);
  if (!key) return -1;
  const titles = headings.map((heading) => normalize(heading.title));
  const tests = [
    (title) => title === key,
    (title) => title.startsWith(key),
    (title) => title.includes(key),
  ];
  for (const test of tests) {
    const index = titles.findIndex(test);
    if (index !== -1) return index;
  }
  return -1;
}

function sectionEnd(headings, index, lineCount) {
  const { level } = headings[index];
  const next = headings.slice(index + 1).find((heading) => heading.level <= level);
  return next ? next.line : lineCount;
}

function sectionRange({ lines, headings }, spec) {
  const [startKey, endKey] = spec.split("~");
  const startIndex = findHeading(headings, startKey);
  if (startIndex === -1) return { error: `section not found: §${startKey.trim()}` };
  let endIndex = startIndex;
  if (endKey !== undefined) {
    endIndex = findHeading(headings, endKey);
    if (endIndex === -1) return { error: `section not found: §${endKey.trim()}` };
    if (endIndex < startIndex) return { error: `range ends before it starts: §${spec}` };
  }
  const from = headings[startIndex].line;
  const to = sectionEnd(headings, endIndex, lines.length);
  return { from: from + 1, to };
}

export function extractSection(text, spec) {
  const parsed = parseHeadings(text);
  const section = sectionRange(parsed, spec);
  if (section.error) return section;
  return { ...section, body: parsed.lines.slice(section.from - 1, section.to).join("\n").replace(/\s+$/, "") };
}

function resolvePath(file) {
  if (path.isAbsolute(file)) return file;
  const fromSkill = path.join(skillRoot, file);
  return fs.existsSync(fromSkill) ? fromSkill : file;
}

function tableOfContents(text) {
  const { lines, headings } = parseHeadings(text);
  return headings
    .map((heading, index) => {
      const size = sectionEnd(headings, index, lines.length) - heading.line;
      return `${"  ".repeat(heading.level - 1)}${heading.title}  (L${heading.line + 1}, ${size} lines)`;
    })
    .join("\n");
}

// Expand "--bundle <name>" / "--bundle=<name>" in place, keeping other targets in order.
export function expandBundles(argv) {
  const targets = [];
  const unknown = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    let name = null;
    if (arg === "--bundle") {
      index += 1;
      name = argv[index] ?? "";
    } else if (arg.startsWith("--bundle=")) {
      name = arg.slice("--bundle=".length);
    }
    if (name === null) {
      targets.push(arg);
      continue;
    }
    if (Object.hasOwn(BUNDLES, name)) targets.push(...BUNDLES[name]);
    else unknown.push(name);
  }
  return { targets, unknown };
}

const readSource = (file) => fs.readFileSync(resolvePath(file), "utf8");

// One stream powers both the fail-fast API and the CLI's continue-on-error
// behavior. Cache parsing and source coverage for this call only. With the
// filesystem reader, aliases/symlinks share coverage; injected readers retain
// their own filename namespace.
function* targetChunks(targets, read, toc = false) {
  const sources = new Map();
  for (const target of targets) {
    const hash = target.indexOf("#");
    const file = hash === -1 ? target : target.slice(0, hash);
    const specs = hash === -1 ? [] : target.slice(hash + 1).split(",").filter((spec) => spec.trim());
    let source;
    try {
      const key = read === readSource ? fs.realpathSync(resolvePath(file)) : file;
      if (!sources.has(key)) {
        try {
          const text = read(file);
          const parsed = parseHeadings(text);
          sources.set(key, { text, ...parsed, seen: new Uint8Array(parsed.lines.length) });
        } catch {
          sources.set(key, { error: `cannot read ${file}` });
        }
      }
      source = sources.get(key);
    } catch {
      source = { error: `cannot read ${file}` };
    }
    if (source.error) {
      yield { error: source.error };
      continue;
    }
    if (toc) {
      if (!source.tocPrinted) {
        const chunk = `==> ${file} (toc)\n${tableOfContents(source.text)}\n`;
        const lines = chunk.split("\n");
        yield { chunk, lines, from: 0, to: lines.length, cuts: [] };
      }
      source.tocPrinted = true;
      continue;
    }
    for (const spec of specs.length ? specs : [null]) {
      const section = spec === null ? { from: 1, to: source.lines.length } : sectionRange(source, spec);
      if (section.error) {
        yield { error: `${file}: ${section.error}`, toc: tableOfContents(source.text) };
        continue;
      }
      // Subtract earlier selections rather than merging/reordering requests.
      // A child requested before its parent therefore keeps its original place.
      let line = section.from - 1;
      while (line < section.to) {
        if (source.seen[line]) { line += 1; continue; }
        const start = line;
        while (line < section.to && !source.seen[line]) source.seen[line++] = 1;
        const body = source.lines.slice(start, line).join("\n").replace(/\s+$/, "");
        const fullFile = spec === null && start === 0 && line === source.lines.length;
        const label = spec === null ? "" : ` §${spec.trim()}`;
        const range = fullFile ? "" : ` (L${start + 1}-${line})`;
        const cuts = source.headings.map((heading) => heading.line).filter((at) => at > start && at < line);
        yield { chunk: `==> ${file}${label}${range}\n${body}\n`, file, label, from: start, to: line, lines: source.lines, cuts };
      }
    }
  }
}

// Read targets with shared source/coverage caches; return text or the first error.
export function readTargets(targets, read = readSource) {
  const chunks = [];
  for (const result of targetChunks(targets, read)) {
    if (result.error) return { error: result.error };
    chunks.push(result.chunk);
  }
  return { text: chunks.join("\n") };
}

// One tool output holds about 24,000 bytes on the hosts tried (a 31 KB part was cut and saved to a file; a Korean character is 3 bytes), so --bundles says how many --part pieces a bundle needs.
export const PART_LIMIT_BYTES = 24000;
// Parts are planned 5% under the limit so a part near it is not cut by the host.
export const PART_TARGET_BYTES = Math.floor(PART_LIMIT_BYTES * 0.95);

export function partsNeeded(results, limit = PART_TARGET_BYTES) {
  const pieces = results.reduce((count, result) => count + result.cuts.length + 1, 0);
  for (let m = 1; m <= pieces; m += 1) {
    if (cutParts(results, m).every((part) => Buffer.byteLength(part.join("\n")) <= limit)) return m;
  }
  return Math.max(pieces, 1);
}

// For --part a chunk may be cut at the headings inside it, so one long section (image-brief §12) does not fill a part alone.
// Pieces of one chunk that land in the same part are joined back, so a cut adds a "==>" line only where a part ends.
export function cutParts(results, m) {
  const pieces = results.flatMap((result) => {
    const edges = [result.from, ...result.cuts, result.to];
    return edges.slice(1).map((to, index) => ({ result, from: edges[index], to }));
  });
  const owner = partitionChunks(pieces.map(({ result, from, to }) => result.lines.slice(from, to).join("\n")), m);
  const parts = Array.from({ length: m }, () => []);
  pieces.forEach((piece, index) => {
    const part = parts[owner[index]];
    const last = part.at(-1);
    if (last && last.result === piece.result) last.to = piece.to;
    else part.push({ ...piece });
  });
  return parts.map((part) => part.map(({ result, from, to }) => {
    if (from === result.from && to === result.to) return result.chunk;
    const body = result.lines.slice(from, to).join("\n").replace(/\s+$/, "");
    return `==> ${result.file}${result.label} (L${from + 1}-${to})\n${body}\n`;
  }));
}

function listBundles() {
  return Object.entries(BUNDLES)
    .map(([name, targets]) => {
      const chunks = [];
      let error = null;
      for (const result of targetChunks(targets, readSource)) {
        if (result.error) error = result.error;
        else chunks.push(result);
      }
      const text = chunks.map((result) => result.chunk).join("\n");
      const parts = partsNeeded(chunks);
      const size = error ? `error: ${error}` : `${[...text].length} chars, ${Buffer.byteLength(text)} bytes${parts > 1 ? `, read in ${parts} parts: --part 1/${parts} to ${parts}/${parts}, one call each, all in the same message` : ""}`;
      return `${name}  (${size})\n${targets.map((target) => `  ${target}`).join("\n")}`;
    })
    .join("\n");
}

// "--part n/m" (or "--part=n/m") leaves argv and is returned apart from the other arguments.
export function parsePart(argv) {
  const rest = [];
  let part = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    let value;
    if (arg === "--part") {
      index += 1;
      value = argv[index] ?? "";
    } else if (arg.startsWith("--part=")) {
      value = arg.slice("--part=".length);
    } else {
      rest.push(arg);
      continue;
    }
    const match = /^(\d+)\/(\d+)$/.exec(value);
    if (!match || Number(match[1]) < 1 || Number(match[1]) > Number(match[2])) {
      return { error: `bad --part ${JSON.stringify(value)} (use n/m with 1 <= n <= m, for example 1/3)` };
    }
    part = { n: Number(match[1]), m: Number(match[2]) };
  }
  return { rest, part };
}

// Give each chunk to the part that holds the middle of it, so the parts stay in order and about equal in size.
// Sizes are bytes, the unit of the part limit (a Korean character is 3 bytes, a Latin one 1).
export function partitionChunks(chunks, m) {
  const sizes = chunks.map((chunk) => Buffer.byteLength(chunk));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let before = 0;
  return chunks.map((_, index) => {
    const middle = before + sizes[index] / 2;
    before += sizes[index];
    return total === 0 ? 0 : Math.min(m - 1, Math.floor((middle * m) / total));
  });
}

const shellQuote = (arg) => (/^[\w@%+=:,./#~-]+$/.test(arg) ? arg : `"${arg.replace(/(["\\$`])/g, "\\$1")}"`);

function main(rawArgv) {
  const parsed = parsePart(rawArgv);
  if (parsed.error) {
    console.error(`read_refs: ${parsed.error}`);
    return 2;
  }
  const argv = parsed.rest;
  if (argv.includes("--bundles")) {
    console.log(listBundles());
    return 0;
  }
  const toc = argv.includes("--toc");
  const { targets, unknown } = expandBundles(argv.filter((arg) => arg !== "--toc"));
  if (unknown.length) {
    console.error(`read_refs: unknown bundle: ${unknown.join(", ")} (available: ${Object.keys(BUNDLES).join(", ")})`);
    return 2;
  }
  if (targets.length === 0) {
    console.error("usage: read_refs.mjs [--toc] [--bundle <name>] [--part n/m] <file>[#section[,section|~section]] ...  |  --bundles");
    return 2;
  }
  let failed = 0;
  const results = [...targetChunks(targets, readSource, toc)];
  for (const result of results.filter((item) => item.error)) {
    console.error(`read_refs: ${result.error}`);
    if (result.toc) console.error(result.toc);
    failed += 1;
  }
  const found = results.filter((item) => !item.error);
  if (!parsed.part) {
    for (const item of found) console.log(item.chunk);
    return failed ? 1 : 0;
  }
  const { n, m } = parsed.part;
  const mine = cutParts(found, m)[n - 1];
  const rest = m - n > 1 ? ` (${n + 1}/${m} to ${m}/${m} are independent, one call each in the same message)` : "";
  const next = n < m ? `next: node scripts/read_refs.mjs ${[...argv, "--part", `${n + 1}/${m}`].map(shellQuote).join(" ")}${rest}` : "last part";
  console.log(`part ${n} of ${m}, ${next}${mine.length ? "" : " (no section falls in this part)"}\n`);
  for (const chunk of mine) console.log(chunk);
  return failed ? 1 : 0;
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
  // exitCode, not process.exit(): exit() drops stdout still queued on a pipe (cut at 64 KiB when the reader is slow).
  process.exitCode = main(process.argv.slice(2));
}
