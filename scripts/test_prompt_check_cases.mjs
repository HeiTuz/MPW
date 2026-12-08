import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CODE_REGISTRY, checkText, runHarness } from "./check_prompt.mjs";
import { readTargets } from "./read_refs.mjs";

const scripts = dirname(fileURLToPath(import.meta.url));
const fixtureRoot = resolve(scripts, "fixtures/prompt-checks");
const validator = resolve(scripts, "check_prompt.mjs");
const cases = JSON.parse(await readFile(resolve(fixtureRoot, "cases.json"), "utf8"));
const coverageExceptions = {};
const registryCodes = new Set(Object.values(CODE_REGISTRY).map((entry) => entry.code));
assert.equal(registryCodes.size, 81);
const validatorSource = await readFile(validator, "utf8");
for (const code of registryCodes) assert.equal(validatorSource.split(JSON.stringify(code)).length - 1, 1, code);
assert.ok(validatorSource.split("\n").includes('const BANNED_MJ_FLAGS = ["no", "ar", "p", "stylize", "v", "sref", "seed"];'));
const covered = new Set(cases.flatMap((item) => [...(item.expect.errors ?? []), ...(item.expect.warnings_include ?? [])]));
for (const code of covered) assert.ok(registryCodes.has(code), `Unregistered expected code: ${code}`);
for (const [code, reason] of Object.entries(coverageExceptions)) {
  assert.ok(reason.trim().length > 0);
  assert.ok(registryCodes.has(code));
  assert.ok(!covered.has(code), `Remove the obsolete coverage exception for ${code}`);
}
for (const code of registryCodes) assert.ok(covered.has(code) || Object.hasOwn(coverageExceptions, code), `Uncovered code: ${code}`);

function run(casesPath) {
  return new Promise((accept, reject) => {
    const env = { ...process.env };
    delete env.MPW_PROMPT_CHECK_CASES;
    if (casesPath) env.MPW_PROMPT_CHECK_CASES = casesPath;
    const child = execFile(process.execPath, [validator, "--test"], { env, timeout: 15000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && (!Number.isInteger(error.code) || error.killed || error.signal)) reject(error);
      else accept({ status: error?.code ?? 0, stdout, stderr });
    });
    child.stdin.end();
  });
}

async function runInProcess(casesPath) {
  const lines = [];
  const result = await runHarness(casesPath, (line) => lines.push(line));
  return { status: result.ok ? 0 : 1, stdout: `${lines.join("\n")}\n`, stderr: "" };
}

const DEFAULT_CONCURRENCY = process.env.MPW_TEST_RUNNER === "1" ? 2 : Math.max(8, Math.min(12, availableParallelism()));
async function runPool(items, concurrency = DEFAULT_CONCURRENCY) {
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

// Native web prompts keep requested ratios unless a setting actually carries
// them. Legacy AR suffixes and other profiles retain their existing warning.
const ratioWarning = (text, options = {}) => checkText(text, options).warnings.some(w => w.code === "syntax/ratio-token");
for (const suffix of ["Aspect ratio: 4:5", "비율: 4:5"]) {
  assert.equal(ratioWarning("A simple poster. " + suffix), false);
  assert.equal(ratioWarning("A simple poster. " + suffix, { surface: "s2" }), true);
  assert.equal(ratioWarning("A simple poster. " + suffix, { profile: "assembled" }), true);
}
assert.equal(ratioWarning("A simple poster. AR 4:5"), true);

// The shrink hint names a command that must run as printed, because the section is read only when a prompt overflows.
const overflow = checkText("가".repeat(3334));
const shrinkHint = [...overflow.errors, ...overflow.warnings].map((item) => item.hint ?? "").find((hint) => hint.includes("압축 낱말")) ?? "";
const shrinkTarget = /node scripts\/read_refs\.mjs "([^"]+)"/u.exec(shrinkHint)?.[1];
assert.ok(shrinkTarget, shrinkHint);
assert.equal(readTargets([shrinkTarget]).error, undefined, shrinkTarget);

// All 12 newly-hinted diagnostics and the explicit length layers emit non-empty actionable hints.
for (const [expectedCode, result] of [
  ["copy/render-guard-missing", checkText('Poster headline: "Open".')],
  ["copy/role-missing", checkText('"Open" and "Closed" are legible and appear once.')],
  ["phrasing/quality-tag", checkText("A lake, masterpiece.", { profile: "assembled" })],
  ["syntax/placeholder", checkText("A [SUBJECT] on a bench.")],
  ["syntax/section-sign", checkText("Follow §3 to draw a bench.")],
  ["syntax/weight", checkText("A (cat:1.2) on a bench.")],
  ["length/channel", checkText("a".repeat(2001), { channel: "bounded" })],
  ["length/contract", checkText("a".repeat(2001), { surface: "s1" })],
  ["length/engine", checkText("a".repeat(32001), { surface: "s2" })],
  ["length/engine-words", checkText("stone ".repeat(600), { engine: "seedream", channel: "unbounded" })],
  ["length/ungated", checkText("A stone bench.", { profile: "assembled", surface: "s2", engine: "higgsfield" })],
  ["input/empty", checkText("   ")],
  ["input/engine-scope", checkText("A stone bench.", { profile: "assembled", engine: "midjourney" })],
  ["input/structured-body", checkText('{"prompt":"A stone bench."}')],
]) {
  const item = [...result.errors, ...result.warnings].find((entry) => entry.code === expectedCode);
  assert.ok(item && typeof item.hint === "string" && item.hint.trim().length > 10, `Missing hint for ${expectedCode}`);
}

let scenarios = 0;
const temp = await mkdtemp(resolve(tmpdir(), "mpw-prompt-cases-"));
try {
  const failing = cases.find((item) => item.input.startsWith("fail/") && item.expect.errors?.length === 1 && item.expect.errors[0] === "syntax/placeholder");
  assert.ok(failing);
  const absoluteInput = resolve(fixtureRoot, failing.input);
  const actual = checkText(await readFile(absoluteInput, "utf8"));
  assert.equal(actual.ok, false);
  assert.deepEqual([...new Set(actual.errors.map((item) => item.code))], failing.expect.errors);
  const passingInput = resolve(fixtureRoot, "pass/input-rain-shelter.txt");

  let caseSeq = 0;
  const tasks = [];
  const enqueue = (fn) => { tasks.push(fn); };

  function inject(records, requiredTokens) {
    const dir = resolve(temp, `case-${caseSeq++}`);
    enqueue(async () => {
      await mkdir(dir, { recursive: true });
      const file = resolve(dir, "cases.json");
      await writeFile(file, JSON.stringify(records));
      const outcome = await runInProcess(file);
      assert.equal(outcome.status, 1, outcome.stdout + outcome.stderr);
      for (const token of requiredTokens) assert.ok(outcome.stdout.includes(token), `Missing diagnostic token ${token}`);
      scenarios += 1;
    });
  }

  enqueue(async () => {
    const normal = await run();
    assert.equal(normal.status, 0, normal.stdout + normal.stderr);
    scenarios += 1;
  });
  enqueue(async () => {
    const direct = await runHarness(resolve(fixtureRoot, "cases.json"), () => {});
    assert.equal(direct.ok, true);
    assert.deepEqual(new Set(direct.uncovered), new Set(Object.keys(coverageExceptions)));
    scenarios += 1;
  });

  // A declared but absent error must fail independently of the ok boolean.
  inject([{
    ...failing, input: absoluteInput,
    expect: { ok: false, errors: [...failing.expect.errors, "input/empty"] },
  }], ["input/empty"]);
  // Removing the real error from the expectation must expose the undeclared code.
  inject([{
    ...failing, input: absoluteInput, expect: { ok: false, errors: [] },
  }], failing.expect.errors);
  inject([], ["harness/empty-cases"]);
  inject({}, ["harness/empty-cases"]);
  inject([
    { ...failing, input: absoluteInput },
    { ...failing, input: absoluteInput },
  ], ["harness/self-check"]);

  inject([{
    case: "required warning absent", input: passingInput, args: [],
    expect: { ok: true, warnings_include: ["syntax/ratio-token"] },
  }], ["syntax/ratio-token"]);
  inject([{
    case: "forbidden warning present", input: resolve(fixtureRoot, "pass/syntax-dock-ratio.txt"), args: [],
    expect: { ok: true, warnings_exclude: ["syntax/ratio-token"] },
  }], ["syntax/ratio-token"]);

  enqueue(async () => {
    const dir = resolve(temp, `case-${caseSeq++}`);
    await mkdir(dir, { recursive: true });
    const file = resolve(dir, "cases.json");
    await writeFile(file, JSON.stringify([{
      case: "absent optional fixture directories", input: "pass/absent.txt", args: [],
      expect: { ok: false, errors: ["input/unreadable"] },
    }]));
    const noDirectories = await runInProcess(file);
    assert.equal(noDirectories.status, 0, noDirectories.stdout);
    scenarios += 1;
  });

  enqueue(async () => {
    const dir = resolve(temp, `case-${caseSeq++}`);
    const pass = resolve(dir, "pass");
    await mkdir(pass, { recursive: true });
    const file = resolve(dir, "cases.json");
    await writeFile(file, JSON.stringify([{
      case: "registered input", input: "pass/listed.txt", args: [], expect: { ok: true },
    }]));
    await Promise.all([
      writeFile(resolve(pass, "listed.txt"), "A stone bridge crosses a narrow stream."),
      writeFile(resolve(pass, "unlisted.txt"), "A wicker basket rests on a stool."),
      writeFile(resolve(pass, ".ignored.txt"), "A hidden fixture is not registered."),
    ]);
    const unregistered = await runInProcess(file);
    assert.equal(unregistered.status, 1, unregistered.stdout + unregistered.stderr);
    for (const token of ["harness/unregistered-fixture", "unlisted.txt"]) assert.ok(unregistered.stdout.includes(token), `Missing diagnostic token ${token}`);
    scenarios += 1;

    await rm(resolve(pass, "unlisted.txt"));
    const hiddenIgnored = await runInProcess(file);
    assert.equal(hiddenIgnored.status, 0, hiddenIgnored.stdout);
    scenarios += 1;

    await mkdir(resolve(pass, "nested"));
    await writeFile(resolve(pass, "nested/other.txt"), "A folded newspaper on a bench.");
    const nested = await runInProcess(file);
    assert.equal(nested.status, 1);
    assert.ok(nested.stdout.includes("harness/unregistered-fixture"));
    assert.ok(nested.stdout.includes("other.txt"));
    scenarios += 1;
  });

  await runPool(tasks);
} finally {
  await rm(temp, { recursive: true, force: true });
}
console.log(`Prompt case harness: ${scenarios} scenarios passed; ${covered.size} fixture codes and ${Object.keys(coverageExceptions).length} justified boundary/IO exceptions.`);
