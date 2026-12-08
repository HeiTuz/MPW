#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { main as runLiveEvalMain } from "./run_live_eval.mjs";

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
  const fake = path.join(temporary, "fake-runner.sh");
  const probe = path.join(temporary, "probe-runner.sh");
  const hang = path.join(temporary, "hang-runner.mjs");

  fs.writeFileSync(casesFile, validCasesText);
  fs.writeFileSync(reviewsFile, validReviewsText);
  fs.writeFileSync(fake, [
    "#!/bin/sh",
    'prompt=$(cat "$1")',
    'printf "%s\\n" "$prompt" >> "$MPW_FAKE_CALLS"',
    '[ "$prompt" = "FAIL" ] && exit 7',
    'if [ "$prompt" = "EXACT" ]; then printf "answer" > "$2"',
    'elif [ "$prompt" = "EMPTY" ]; then : > "$2"',
    'else printf "candidate" > "$2"; fi',
    "",
  ].join("\n"), { mode: 0o755 });
  fs.writeFileSync(probe, [
    "#!/bin/sh",
    'prompt=$(cat "$1")',
    '[ "$prompt" = "PEEK" ] && echo "cat scripts/fixtures/behavioral/cases.json"',
    'printf "%s" "$PWD" > "$2"',
    "",
  ].join("\n"), { mode: 0o755 });
  fs.writeFileSync(hang, [
    'import { spawn } from "node:child_process";',
    'spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit" });',
    "setTimeout(() => {}, 60000);",
  ].join("\n"));

  const runner = `/bin/sh ${fake} {prompt_file} {out_file}`;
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
    // Start the fractional timeout test first so it overlaps with the remaining fast cases.
    async () => {
      // A timeout stops the runner's whole process group, including a grandchild holding the output pipe.
      const out = path.join(temporary, "hang");
      const started = Date.now();
      const hung = await spawnAsync(
        [script, "--models", "test-model", "--cases", casesFile, "--ids", "exact", "--timeout", "0.15",
          "--out", out, "--runner-command", `${process.execPath} ${hang}`],
        { timeoutMs: 30000 },
      );
      assert.equal(hung.status, 3, hung.stderr + hung.stdout);
      assert.ok(Date.now() - started < 20000, "timeout did not release the process group");
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, "summary.json"), "utf8")).results[0].failures, [{ id: "exact", reason: "timeout after 0.15s" }]);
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
      assert.match(dry.stdout, /fake-runner\.sh/);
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
    // Option values that look like flags, empty runner templates, conflicting --runner/--runner-command, invalid --runner, and shared multi-model reviews are rejected.
    ...[
      ["--models", "--dry-run"],
      ["--models", "test-model", "--runner-command", ""],
      ["--models", "test-model", "--runner", "agy", "--runner-command", runner],
      ["--models", "test-model", "--runner", "chat", "--runner-command", runner],
      ["--models", "test-model", "--runner", "invalid"],
      ["--models", "a,b", "--reviews", reviewsFile, "--dry-run"],
      ["--models", "test-model", "--timeout", "0", "--dry-run"],
    ].map((argv, index) => async () => {
      if (index === 0) {
        const rejected = await spawnAsync([script, "--cases", casesFile, ...argv]);
        assert.equal(rejected.status, 2, JSON.stringify(argv) + rejected.stdout);
        assert.match(rejected.stderr, /run_live_eval:/);
      } else {
        await assert.rejects(
          () => runLiveEvalMain(["--cases", casesFile, ...argv], { log: () => {} }),
          /.+/,
        );
      }
    }),
    // --runner agy --dry-run prints live_eval_agy.mjs invocations without creating output artifacts.
    async () => {
      const preview = path.join(temporary, "agy-preview");
      const dry = await spawnAsync([
        script, "--models", "test-model", "--cases", casesFile, "--ids", "exact",
        "--out", preview, "--runner", "agy", "--timeout", "45", "--dry-run",
      ]);
      assert.equal(dry.status, 0, dry.stderr);
      assert.equal(dry.stdout.trim().split("\n").length, 1);
      assert.match(dry.stdout, /live_eval_agy\.mjs/);
      assert.match(dry.stdout, /45/);
      assert.equal(fs.existsSync(preview), false);
    },
    // Full --runner agy run with mock MPW_AGY_BIN collects response.txt, trace.json, and summary.json telemetry.
    async () => {
      const dir = path.join(temporary, "agy-mock-case");
      fs.mkdirSync(dir);
      const mockAgy = path.join(dir, "mock-agy");
      const agyCases = path.join(dir, "agy-cases.json");
      const agyOut = path.join(dir, "out");
      const argLog = path.join(dir, "agy-args.jsonl");
      const passArgLog = path.join(dir, "agy-pass-args.jsonl");
      const otherArgLog = path.join(dir, "agy-other-args.jsonl");
      fs.writeFileSync(
        mockAgy,
        [
          "#!/bin/sh",
          'first=1; line="["',
          'prev=""; prompt=""',
          'for a in "$@"; do',
          '  [ "$prev" = "-p" ] && prompt="$a"',
          '  prev="$a"',
          '  esc=$(printf "%s" "$a" | sed \'s/\\\\/\\\\\\\\/g; s/"/\\\\"/g\')',
          '  if [ "$first" = "1" ]; then line="${line}\\"${esc}\\""; first=0; else line="${line},\\"${esc}\\""; fi',
          "done",
          'printf "%s]\\n" "$line" >> "$MPW_TEST_AGY_ARGS"',
          'if [ "$prompt" = "CASE_FULL" ]; then',
          '  cat <<\'EOF\'',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"read_file","tool_info":{"parameters":{"Path":"/opt/plugins/mpw/skills/mpw/SKILL.md"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/read_refs.mjs --bundle image"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/read_refs.mjs --bundle seedream"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/find_tokens.mjs studio"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/read_look.mjs --outline"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/lower_prompt.mjs --engine seedream"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/check_prompt.mjs --engine seedream"}}}}',
          '{"event":"result","result":{"status":"SUCCESS","conversation_id":"conv-1","response":"answer","usage":{"input_tokens":120,"output_tokens":30,"total_tokens":150}}}',
          "EOF",
          'elif [ "$prompt" = "CASE_MIN" ]; then',
          '  cat <<\'EOF\'',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"read_file","tool_info":{"parameters":{"Path":"/Users/example/.agents/skills/mpw/SKILL.md"}}}}',
          '{"event":"step_update","step_update":{"step_type":"tool","state":"DONE","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"node scripts/check_prompt.mjs --engine gpt-image"}}}}',
          '{"event":"result","result":{"status":"SUCCESS","conversation_id":"conv-2","response":"answer","usage":{"input_tokens":80,"output_tokens":20,"total_tokens":100}}}',
          "EOF",
          'elif [ "$prompt" = "CASE_ERR" ]; then',
          '  printf "%s\\n" \'{"event":"result","result":{"status":"ERROR","conversation_id":"conv-3","response":""}}\'',
          '  printf "%s\\n" "error referencing fixtures/behavioral/cases.json" >&2',
          'elif [ "$prompt" = "CASE_BLANK" ]; then',
          '  cat <<\'EOF\'',
          '{"event":"result","result":{"status":"SUCCESS","conversation_id":"conv-4","response":"   \\n"}}',
          "EOF",
          "fi",
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      fs.writeFileSync(agyCases, JSON.stringify({ cases: [
        { id: "full", request: "CASE_FULL", expected: "answer", format: { kind: "plain" }, auto_pass: true },
        { id: "minimal", request: "CASE_MIN", expected: "answer", format: { kind: "plain" }, auto_pass: true },
        { id: "err", request: "CASE_ERR", expected: "answer", format: { kind: "plain" }, auto_pass: true },
      ] }));
      const passOut = path.join(dir, "out-pass");
      const agyRunnerScript = path.join(path.dirname(script), "live_eval_agy.mjs");
      const blankPrompt = path.join(dir, "blank-prompt.txt");
      const blankOut = path.join(dir, "blank-out.txt");
      const blankTrace = path.join(dir, "blank-trace.json");
      const missingTrace = path.join(dir, "missing-trace.json");
      fs.writeFileSync(blankPrompt, "CASE_BLANK");

      const [agyRun, passRun, blankRes, missingRes] = await Promise.all([
        spawnAsync(
          [script, "--models", "gemini-mock", "--cases", agyCases, "--out", agyOut, "--runner", "agy", "--concurrency", "3", "--timeout", "30"],
          { env: { ...process.env, MPW_AGY_BIN: mockAgy, MPW_TEST_AGY_ARGS: argLog } },
        ),
        spawnAsync(
          [script, "--models", "gemini-mock", "--cases", agyCases, "--ids", "full,minimal", "--out", passOut, "--runner", "agy"],
          { env: { ...process.env, MPW_AGY_BIN: mockAgy, MPW_TEST_AGY_ARGS: passArgLog } },
        ),
        spawnAsync(
          [agyRunnerScript, "gemini-mock", blankPrompt, blankOut, dir, "10"],
          { env: { ...process.env, MPW_AGY_BIN: mockAgy, MPW_TEST_AGY_ARGS: otherArgLog, MPW_EVAL_TRACE_FILE: blankTrace } },
        ),
        spawnAsync(
          [agyRunnerScript, "gemini-mock", blankPrompt, blankOut, dir, "10"],
          { env: { ...process.env, MPW_AGY_BIN: path.join(dir, "does-not-exist"), MPW_EVAL_TRACE_FILE: missingTrace } },
        ),
      ]);
      assert.equal(agyRun.status, 3, agyRun.stderr + agyRun.stdout);

      const recordedCalls = fs.readFileSync(argLog, "utf8").trim().split("\n").map((line) => JSON.parse(line));
      assert.equal(recordedCalls.length, 3);
      for (const argv of recordedCalls) {
        assert.equal(argv[0], "--model");
        assert.equal(argv[1], "gemini-mock");
        assert.ok(argv.includes("--dangerously-skip-permissions"));
        assert.equal(argv[argv.indexOf("--print-timeout") + 1], "30s");
        assert.equal(argv[argv.indexOf("--output-format") + 1], "stream-json");
      }

      const fullFolder = path.join(agyOut, "gemini-mock", "1-full");
      const errFolder = path.join(agyOut, "gemini-mock", "3-err");
      assert.equal(fs.readFileSync(path.join(fullFolder, "response.txt"), "utf8"), "answer");
      assert.equal(fs.existsSync(path.join(errFolder, "response.txt")), false);

      const errStderr = fs.readFileSync(path.join(errFolder, "stderr.log"), "utf8");
      assert.equal(/fixtures\/behavioral|skill_behavior_cases|semantic_checks|reviews-selected\.json/.test(errStderr), false);

      const fullTrace = JSON.parse(fs.readFileSync(path.join(fullFolder, "trace.json"), "utf8"));
      assert.equal(fullTrace.status, "SUCCESS");
      assert.equal(fullTrace.conversation_id, "conv-1");
      assert.equal(fullTrace.read_skill, true);
      assert.equal(fullTrace.read_refs_calls, 2);
      assert.equal(fullTrace.find_tokens_calls, 1);
      assert.equal(fullTrace.read_look_calls, 1);
      assert.equal(fullTrace.check_prompt_calls, 1);
      assert.equal(fullTrace.lower_prompt_calls, 1);
      assert.deepEqual(fullTrace.helpers_called, ["read_refs", "find_tokens", "read_look", "check_prompt", "lower_prompt"]);
      assert.deepEqual(fullTrace.usage, { input_tokens: 120, output_tokens: 30, total_tokens: 150 });
      assert.equal(fullTrace.read_paths.length, 1);
      assert.equal(fullTrace.commands.length, 6);
      assert.equal(typeof fullTrace.duration_ms, "number");

      const summary = JSON.parse(fs.readFileSync(path.join(agyOut, "summary.json"), "utf8"));
      assert.equal(summary.runner, "agy");
      assert.equal(summary.writer_isolation, "agy-installed-skill");
      assert.equal(summary.results[0].counts.passed, 2);
      assert.equal(summary.results[0].counts.not_run, 1);
      assert.deepEqual(summary.results[0].failures, [{ id: "err", reason: "runner exited 1" }]);

      const telemetry = summary.results[0].telemetry;
      assert.equal(telemetry.traced_cases, 3);
      assert.equal(telemetry.read_skill_count, 2);
      assert.equal(telemetry.read_skill_rate, 0.6667);
      assert.equal(telemetry.check_prompt_cases, 2);
      assert.equal(telemetry.check_prompt_rate, 0.6667);
      assert.equal(telemetry.total_check_prompt_calls, 2);
      assert.equal(telemetry.total_read_refs_calls, 2);
      assert.equal(telemetry.avg_read_refs_calls, 0.6667);
      assert.equal(telemetry.total_input_tokens, 200);
      assert.equal(telemetry.total_tokens, 250);
      assert.ok(telemetry.avg_duration_ms >= 0);

      // Verify exact 1.0 rates on a clean 2-case passing run.
      assert.equal(passRun.status, 0, passRun.stderr + passRun.stdout);
      const passSummary = JSON.parse(fs.readFileSync(path.join(passOut, "summary.json"), "utf8"));
      assert.equal(passSummary.results[0].telemetry.read_skill_rate, 1);
      assert.equal(passSummary.results[0].telemetry.check_prompt_rate, 1);
      assert.equal(passSummary.results[0].telemetry.avg_read_refs_calls, 1);
      assert.equal(passSummary.results[0].telemetry.total_input_tokens, 200);
      assert.equal(passSummary.results[0].telemetry.total_tokens, 250);

      // Verify blank response and missing MPW_AGY_BIN fail cleanly and still write trace.json.
      assert.notEqual(blankRes.status, 0);
      assert.equal(fs.existsSync(blankOut), false);
      assert.equal(JSON.parse(fs.readFileSync(blankTrace, "utf8")).status, "SUCCESS");

      assert.notEqual(missingRes.status, 0);
      assert.ok(JSON.parse(fs.readFileSync(missingTrace, "utf8")).error);
    },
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
      const probed = await spawnAsync([script, "--models", "test-model", "--cases", probeCases, "--out", probeOut, "--runner-command", `/bin/sh ${probe} {prompt_file} {out_file}`]);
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
      const flushRunner = path.join(dir, "flush-runner.sh");
      const flushCases = path.join(dir, "flush-cases.json");
      const flushOut = path.join(dir, "out");
      const x4096 = "x".repeat(4096);
      const y2048 = "y".repeat(2048);
      fs.writeFileSync(flushRunner, [
        "#!/bin/sh",
        'id=$(cat "$1")',
        `printf 'STDOUT:%s:${x4096}\\n' "$id"`,
        `printf 'STDERR:%s:${y2048}\\n' "$id" >&2`,
        'case "$id" in TAINT-*) echo "scripts/fixtures/behavioral/cases.json" ;; esac',
        'printf "answer" > "$2"',
        "",
      ].join("\n"), { mode: 0o755 });
      const jobCount = 24;
      const items = Array.from({ length: jobCount }, (_, idx) => ({
        id: `c${idx}`,
        request: idx % 4 === 0 ? `TAINT-${idx}` : `CLEAN-${idx}`,
        expected: "answer",
        format: { kind: "plain" },
        auto_pass: true,
      }));
      fs.writeFileSync(flushCases, JSON.stringify({ cases: items }));
      const flushStatus = await runLiveEvalMain([
        "--models", "test-model", "--cases", flushCases, "--out", flushOut,
        "--concurrency", "16", "--runner-command", `/bin/sh ${flushRunner} {prompt_file} {out_file}`,
      ], { log: () => {} });
      assert.equal(flushStatus, 3);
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
