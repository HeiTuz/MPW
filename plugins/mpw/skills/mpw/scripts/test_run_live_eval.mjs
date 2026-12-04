#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "run_live_eval.mjs");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-live-eval-test-"));
const CONCURRENCY = 8;

function spawnAsync(args, { env = process.env, timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer = null;
    const finish = (value, isError = false) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (isError) reject(value);
      else resolve(value);
    };
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(new Error(`test subprocess timed out after ${timeoutMs}ms`), true);
      }, timeoutMs);
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish(error, true));
    child.on("close", (status, signal) => finish({ status, signal, stdout, stderr }));
  });
}

async function runPool(tasks, concurrency) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      while (cursor < tasks.length) {
        const task = tasks[cursor++];
        await task();
      }
    }),
  );
}

try {
  const validCasesText = JSON.stringify({ cases: [
    { id: "exact", request: "EXACT", context: "", expected: "answer", format: { kind: "plain" } },
    { id: "semantic", request: "SEMANTIC", context: "원문:\n a  b\r\n끝", semantic_checks: ["review needed"], format: { kind: "plain" } },
    { id: "missing", request: "EMPTY", format: { kind: "plain" } },
    { id: "failed", request: "FAIL", format: { kind: "plain" } },
  ] });
  const validReviewsText = JSON.stringify([{ id: "exact", verdict: "pass", reason: "exact response inspected" }]);
  const casesFile = path.join(temporary, "cases.json");
  const reviewsFile = path.join(temporary, "reviews.json");
  const fake = path.join(temporary, "fake-runner.mjs");
  const probe = path.join(temporary, "probe-runner.mjs");
  const hang = path.join(temporary, "hang-runner.mjs");

  fs.writeFileSync(casesFile, validCasesText);
  fs.writeFileSync(reviewsFile, validReviewsText);
  fs.writeFileSync(fake, [
    'import fs from "node:fs";',
    'const [promptFile, outFile] = process.argv.slice(2);',
    'const prompt = fs.readFileSync(promptFile, "utf8");',
    'fs.appendFileSync(process.env.MPW_FAKE_CALLS, `${prompt}\\n`);',
    'if (prompt === "FAIL") process.exit(7);',
    'fs.writeFileSync(outFile, prompt === "EXACT" ? "answer" : prompt === "EMPTY" ? "" : "candidate");',
  ].join("\n"));
  fs.writeFileSync(probe, [
    'import fs from "node:fs";',
    'const [promptFile, outFile] = process.argv.slice(2);',
    'if (fs.readFileSync(promptFile, "utf8") === "PEEK") console.log("cat scripts/fixtures/behavioral/cases.json");',
    'fs.writeFileSync(outFile, process.cwd());',
  ].join("\n"));
  fs.writeFileSync(hang, [
    'import { spawn } from "node:child_process";',
    'spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit" });',
    "setTimeout(() => {}, 60000);",
  ].join("\n"));

  const runner = `${process.execPath} ${fake} {prompt_file} {out_file}`;
  const runCase = (extra, out, { casesPath = casesFile, reviewsPath = reviewsFile, callsPath, timeoutMs } = {}) =>
    spawnAsync(
      [script, "--models", "test-model", "--cases", casesPath,
        "--out", out, "--runner-command", runner, "--reviews", reviewsPath, ...extra],
      { env: callsPath ? { ...process.env, MPW_FAKE_CALLS: callsPath } : process.env, timeoutMs },
    );

  // Invalid checker inputs must never launch the model, even if --ids would
  // later filter out an invalid review. Reuse the real Python schema.
  const invalidInputs = [
    { cases: [{ id: "exact", request: "EXACT", formt: { kind: "plain" } }] },
    { cases: [{ id: "exact", request: "EXACT", format: { kind: "code_blocks", count: "1" } }] },
    { reviews: [{ id: "exact", verdict: "maybe", reason: "checked" }] },
    { reviews: [{ id: "exact", verdict: "pass", reason: "" }] },
    { reviews: [{ id: "exact", verdict: "pass", reason: "checked" }, { id: "exact", verdict: "pass", reason: "duplicate" }] },
    { reviews: [{ id: "semantic", verdict: "invalid", reason: "not selected" }] },
    ...[null, false, 0, [], ["source"], { source: "Important original text" }].map((context) => ({
      // Even an unselected malformed context must fail before any runner launch.
      cases: [{ id: "exact", request: "EXACT" }, { id: "semantic", request: "SEMANTIC", context }],
    })),
  ];

  const tasks = [
    // Start the 1s timeout test first so it overlaps with the remaining fast cases.
    async () => {
      // A timeout stops the runner's whole process group, including a grandchild holding the output pipe.
      const out = path.join(temporary, "hang");
      const started = Date.now();
      const hung = await spawnAsync(
        [script, "--models", "test-model", "--cases", casesFile, "--ids", "exact", "--timeout", "1",
          "--out", out, "--runner-command", `${process.execPath} ${hang}`],
        { timeoutMs: 30000 },
      );
      assert.equal(hung.status, 3, hung.stderr + hung.stdout);
      assert.ok(Date.now() - started < 20000, "timeout did not release the process group");
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, "summary.json"), "utf8")).results[0].failures, [{ id: "exact", reason: "timeout after 1s" }]);
    },
    ...invalidInputs.map((invalid, index) => async () => {
      const dir = path.join(temporary, `invalid-case-${index}`);
      fs.mkdirSync(dir);
      const caseCases = path.join(dir, "cases.json");
      const caseReviews = path.join(dir, "reviews.json");
      const caseCalls = path.join(dir, "calls.txt");
      const out = path.join(dir, "out");
      fs.writeFileSync(caseCases, invalid.cases ? JSON.stringify(invalid.cases) : validCasesText);
      fs.writeFileSync(caseReviews, invalid.reviews ? JSON.stringify(invalid.reviews) : validReviewsText);
      const rejected = await runCase(["--ids", "exact"], out, { casesPath: caseCases, reviewsPath: caseReviews, callsPath: caseCalls });
      assert.equal(rejected.status, 2, rejected.stderr + rejected.stdout);
      assert.match(rejected.stderr, /input error:/);
      assert.equal(fs.existsSync(caseCalls), false, "invalid input launched the runner");
      assert.equal(fs.existsSync(out), false, "invalid input created output artifacts");
    }),
    async () => {
      const dir = path.join(temporary, "complete-case");
      fs.mkdirSync(dir);
      const complete = path.join(dir, "complete");
      const first = await runCase(["--ids", "exact,semantic"], complete, { callsPath: path.join(dir, "calls.txt") });
      assert.equal(first.status, 3, first.stderr + first.stdout);
      assert.equal(fs.readFileSync(path.join(complete, "test-model", "1-exact", "prompt.txt"), "utf8"), "EXACT");
      assert.equal(fs.readFileSync(path.join(complete, "test-model", "2-semantic", "prompt.txt"), "utf8"),
        "SEMANTIC\n\n원문:\n a  b\r\n끝");
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(complete, "responses-test-model.json"), "utf8")).map((item) => item.id), ["exact", "semantic"]);
      const firstReport = JSON.parse(fs.readFileSync(path.join(complete, "check-test-model.json"), "utf8"));
      assert.deepEqual(firstReport.results.map((item) => item.status), ["passed", "needs_review"]);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(complete, "summary.json"), "utf8")).selected_ids, ["exact", "semantic"]);
    },
    async () => {
      const dir = path.join(temporary, "passed-case");
      fs.mkdirSync(dir);
      const passed = await runCase(["--ids", "exact"], path.join(dir, "passed"), { callsPath: path.join(dir, "calls.txt") });
      assert.equal(passed.status, 0, passed.stderr + passed.stdout);
    },
    async () => {
      const dir = path.join(temporary, "incomplete-case");
      fs.mkdirSync(dir);
      const incomplete = path.join(dir, "incomplete");
      const second = await runCase([], incomplete, { callsPath: path.join(dir, "calls.txt") });
      assert.equal(second.status, 3, second.stderr + second.stdout);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(incomplete, "responses-test-model.json"), "utf8")).map((item) => item.id), ["exact", "semantic"]);
      const report = JSON.parse(fs.readFileSync(path.join(incomplete, "check-test-model.json"), "utf8"));
      assert.deepEqual(report.results.map((item) => item.status), ["passed", "needs_review", "not_run", "not_run"]);
      const summary = JSON.parse(fs.readFileSync(path.join(incomplete, "summary.json"), "utf8"));
      assert.deepEqual(summary.results[0].failures, [{ id: "missing", reason: "empty response" }, { id: "failed", reason: "runner exited 7" }]);
      assert.equal(fs.existsSync(path.join(incomplete, "test-model", "4-failed", "stderr.log")), true);
    },
    async () => {
      const dir = path.join(temporary, "dry-case");
      fs.mkdirSync(dir);
      const dryCalls = path.join(dir, "calls.txt");
      const before = "EXACT\n";
      fs.writeFileSync(dryCalls, before);
      const preview = path.join(dir, "preview");
      const dry = await runCase(["--ids", "exact", "--dry-run"], preview, { callsPath: dryCalls });
      assert.equal(dry.status, 0, dry.stderr);
      assert.equal(dry.stdout.trim().split("\n").length, 1);
      assert.match(dry.stdout, /fake-runner\.mjs/);
      assert.equal(fs.existsSync(preview), false);
      assert.equal(fs.readFileSync(dryCalls, "utf8"), before);
    },
    async () => {
      const launchOut = path.join(temporary, "launch-error");
      const launch = await spawnAsync([script, "--models", "test-model", "--cases", casesFile,
        "--ids", "exact", "--out", launchOut,
        "--runner-command", `${path.join(temporary, "missing-runner")} {out_file}`]);
      assert.equal(launch.status, 2, launch.stderr + launch.stdout);
      const launchSummary = JSON.parse(fs.readFileSync(path.join(launchOut, "summary.json"), "utf8"));
      assert.equal(launchSummary.results[0].counts.not_run, 1);
      assert.equal(launchSummary.launch_errors.length, 1);
    },
    // Option values that look like flags, empty runner templates and shared multi-model reviews are rejected.
    ...[["--models", "--dry-run"], ["--models", "test-model", "--runner-command", ""], ["--models", "a,b", "--reviews", reviewsFile, "--dry-run"]].map((argv) => async () => {
      const rejected = await spawnAsync([script, "--cases", casesFile, ...argv]);
      assert.equal(rejected.status, 2, JSON.stringify(argv) + rejected.stdout);
      assert.match(rejected.stderr, /run_live_eval:/);
    }),
    // A review file covering more cases than --ids selects is narrowed; an id outside the case set is refused.
    async () => {
      const dir = path.join(temporary, "narrowed-case");
      fs.mkdirSync(dir);
      const wideReviews = path.join(dir, "wide-reviews.json");
      fs.writeFileSync(wideReviews, JSON.stringify([{ id: "exact", verdict: "pass", reason: "checked" }, { id: "semantic", verdict: "pass", reason: "checked" }]));
      const narrowed = await runCase(["--ids", "exact"], path.join(dir, "narrowed"), { reviewsPath: wideReviews, callsPath: path.join(dir, "calls.txt") });
      assert.equal(narrowed.status, 0, narrowed.stderr + narrowed.stdout);
    },
    async () => {
      const dir = path.join(temporary, "stray-case");
      fs.mkdirSync(dir);
      const strayReviews = path.join(dir, "stray-reviews.json");
      fs.writeFileSync(strayReviews, JSON.stringify([{ id: "nope", verdict: "pass", reason: "checked" }]));
      const stray = await runCase(["--ids", "exact"], path.join(dir, "stray"), { reviewsPath: strayReviews, callsPath: path.join(dir, "calls.txt") });
      assert.equal(stray.status, 2, stray.stderr + stray.stdout);
    },
    // The model runs outside the result directory, and a log that touches criteria files is flagged.
    async () => {
      const dir = path.join(temporary, "probe-case");
      fs.mkdirSync(dir);
      const probeCases = path.join(dir, "probe-cases.json");
      fs.writeFileSync(probeCases, JSON.stringify({ cases: [{ id: "where", request: "WHERE", format: { kind: "plain" } }, { id: "peek", request: "PEEK", format: { kind: "plain" } }] }));
      const probeOut = path.join(dir, "probe");
      const probed = await spawnAsync([script, "--models", "test-model", "--cases", probeCases, "--out", probeOut, "--runner-command", `${process.execPath} ${probe} {prompt_file} {out_file}`]);
      assert.equal(probed.status, 3, probed.stderr + probed.stdout);
      const probeResponses = JSON.parse(fs.readFileSync(path.join(probeOut, "responses-test-model.json"), "utf8"));
      assert.deepEqual(probeResponses.map((item) => item.id), ["where"], "a contaminated custom response cannot be scored");
      for (const item of probeResponses) {
        assert.equal(item.response.startsWith(fs.realpathSync(probeOut)), false, item.response);
        assert.match(item.response, /mpw-live-eval-work-/);
        assert.equal(fs.existsSync(item.response), false, "model working directories are removed after the run");
      }
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(probeOut, "summary.json"), "utf8")).results[0].criteria_access_suspected, ["peek"]);
    },
    // Auto-pass cases pass without --reviews, and prompt_check failures surface in summary.json.
    async () => {
      const dir = path.join(temporary, "autopass-case");
      fs.mkdirSync(dir);
      const autoCases = path.join(dir, "auto-cases.json");
      fs.writeFileSync(autoCases, JSON.stringify({ cases: [
        { id: "exact", request: "EXACT", expected: "answer", format: { kind: "plain" }, auto_pass: true },
      ] }));
      const autoOut = path.join(dir, "out");
      const autoRun = await spawnAsync(
        [script, "--models", "test-model", "--cases", autoCases, "--out", autoOut, "--runner-command", runner],
        { env: { ...process.env, MPW_FAKE_CALLS: path.join(dir, "calls.txt") } },
      );
      assert.equal(autoRun.status, 0, autoRun.stderr + autoRun.stdout);
      const summary = JSON.parse(fs.readFileSync(path.join(autoOut, "summary.json"), "utf8"));
      assert.equal(summary.results[0].counts.passed, 1);
      assert.equal(summary.results[0].counts.needs_review, 0);
    },
    // High-concurrency stdout/stderr flush check: 24 parallel jobs writing logs never read empty files.
    async () => {
      const dir = path.join(temporary, "flush-race-case");
      fs.mkdirSync(dir);
      const flushRunner = path.join(dir, "flush-runner.mjs");
      const flushCases = path.join(dir, "flush-cases.json");
      const flushOut = path.join(dir, "out");
      fs.writeFileSync(flushRunner, [
        'import fs from "node:fs";',
        'const [promptFile, outFile] = process.argv.slice(2);',
        'const id = fs.readFileSync(promptFile, "utf8");',
        'process.stdout.write(`STDOUT:${id}:` + "x".repeat(4096) + "\\n");',
        'process.stderr.write(`STDERR:${id}:` + "y".repeat(2048) + "\\n");',
        'if (id.startsWith("TAINT-")) console.log("scripts/fixtures/behavioral/cases.json");',
        'fs.writeFileSync(outFile, "answer");',
      ].join("\n"));
      const jobCount = 24;
      const items = Array.from({ length: jobCount }, (_, idx) => ({
        id: `c${idx}`,
        request: idx % 4 === 0 ? `TAINT-${idx}` : `CLEAN-${idx}`,
        expected: "answer",
        format: { kind: "plain" },
        auto_pass: true,
      }));
      fs.writeFileSync(flushCases, JSON.stringify({ cases: items }));
      const flushRun = await spawnAsync([
        script, "--models", "test-model", "--cases", flushCases, "--out", flushOut,
        "--concurrency", "16", "--runner-command", `${process.execPath} ${flushRunner} {prompt_file} {out_file}`,
      ]);
      assert.equal(flushRun.status, 3, flushRun.stderr + flushRun.stdout);
      const summary = JSON.parse(fs.readFileSync(path.join(flushOut, "summary.json"), "utf8"));
      const expectedTainted = items.filter((item) => item.request.startsWith("TAINT-")).map((item) => item.id);
      assert.deepEqual(summary.results[0].criteria_access_suspected, expectedTainted);
      for (let idx = 0; idx < jobCount; idx += 1) {
        const folder = path.join(flushOut, "test-model", `${idx + 1}-c${idx}`);
        const outLog = fs.readFileSync(path.join(folder, "stdout.log"), "utf8");
        const errLog = fs.readFileSync(path.join(folder, "stderr.log"), "utf8");
        assert.match(outLog, new RegExp(`STDOUT:${items[idx].request}:x{4096}`));
        assert.match(errLog, new RegExp(`STDERR:${items[idx].request}:y{2048}`));
      }
    },
  ];

  await runPool(tasks, CONCURRENCY);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
console.log("live eval: collection, not_run, filtering, dry-run, option guards, review scoping, criteria isolation and timeouts ok");
