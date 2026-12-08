#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptsDir = path.join(root, "scripts");

function listed(prefix, suffix) {
  return fs.readdirSync(scriptsDir).filter((name) => name.startsWith(prefix) && name.endsWith(suffix)).sort();
}

// lint runs as a step so its failure is accumulated instead of short-circuiting the suite.
const steps = [{ name: "lint.py", command: "python3", args: [path.join("scripts", "lint.py")] }];
for (const name of listed("test_", ".py")) {
  steps.push({ name, command: "python3", args: [path.join("scripts", name)] });
}
for (const name of listed("test_", ".mjs")) {
  steps.push({ name, command: process.execPath, args: [path.join("scripts", name)] });
}
steps.push({
  name: "check_prompt.mjs --test",
  command: process.execPath,
  args: [path.join("scripts", "check_prompt.mjs"), "--test"],
});

const cpuCount = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
const requestedJobs = Number(process.env.MPW_TEST_JOBS);
const jobs = Math.max(
  1,
  Number.isFinite(requestedJobs) && requestedJobs > 0 ? Math.floor(requestedJobs) : Math.min(cpuCount, 10),
);
const childEnv = { PYTHONDONTWRITEBYTECODE: "1", MPW_TEST_RUNNER: "1", ...process.env };

function runStep(step) {
  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;
    let child;
    const finish = (failed) => {
      if (settled) return;
      settled = true;
      resolve({ failed, chunks });
    };
    try {
      child = spawn(step.command, step.args, {
        cwd: root,
        env: childEnv,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      chunks.push({ stream: "stderr", data: `${error.message}\n` });
      finish(true);
      return;
    }
    child.stdout.on("data", (data) => chunks.push({ stream: "stdout", data }));
    child.stderr.on("data", (data) => chunks.push({ stream: "stderr", data }));
    child.on("error", (error) => {
      chunks.push({ stream: "stderr", data: `${error.message}\n` });
      child.stdout.destroy();
      child.stderr.destroy();
      finish(true);
    });
    child.on("close", (code) => {
      finish((code ?? 1) !== 0);
    });
  });
}

// This suite covers the supported MPW tree. Historical external diagnostics
// live in tools/legacy and are intentionally outside scripts/ discovery.
console.log("Supported MPW suite (legacy external integrations excluded)");
const STEP_PRIORITY = [
  "test_draw_face_spec.mjs",
  "test_read_look.mjs",
  "test_distribution_boundary.mjs",
  "test_export_grok_bot.mjs",
  "test_find_tokens.mjs",
  "test_installer_privacy.mjs",
  "test_mpw_cli.mjs",
  "test_run_live_eval.mjs",
  "test_prompt_check_cases.mjs",
  "test_lower_prompt.mjs",
  "test_compile_image_variations.py",
  "test_compile_garden_recipe.py",
  "test_check_install_parity.mjs",
  "test_examples.mjs",
  "test_release_webhook_workflow.mjs",
  "lint.py",
  "check_prompt.mjs --test",
  "test_surface_length_contract.mjs",
  "test_run_tests.mjs",
  "test_live_eval_writer.mjs",
  "test_contracts.py",
  "test_behavioral_responses.py",
  "test_compile_apparel_handoff.py",
  "test_output_professionalism.py",
];
const priorityRank = new Map(STEP_PRIORITY.map((name, rank) => [name, rank]));
const dispatchOrder = steps
  .map((_, index) => index)
  .sort((a, b) => {
    const ra = priorityRank.get(steps[a].name) ?? STEP_PRIORITY.length;
    const rb = priorityRank.get(steps[b].name) ?? STEP_PRIORITY.length;
    return ra - rb || a - b;
  });
const failed = [];
const results = new Array(steps.length);
let nextDispatch = 0;
let nextFlush = 0;

function flushReady() {
  while (nextFlush < steps.length && results[nextFlush] !== undefined) {
    const step = steps[nextFlush];
    const result = results[nextFlush];
    results[nextFlush] = null;
    process.stdout.write(`--- ${step.name}\n`);
    for (const { stream, data } of result.chunks) {
      process[stream].write(data);
    }
    if (result.failed) failed.push(step.name);
    nextFlush += 1;
  }
}

async function worker() {
  while (true) {
    const pos = nextDispatch;
    nextDispatch += 1;
    if (pos >= dispatchOrder.length) return;
    const index = dispatchOrder[pos];
    results[index] = await runStep(steps[index]);
    flushReady();
  }
}

const workerCount = Math.min(jobs, steps.length);
await Promise.all(Array.from({ length: workerCount }, () => worker()));

console.log(failed.length ? "FAIL" : "PASS");
console.log(`summary failed=${failed.length}${failed.length ? ` (${failed.join(", ")})` : ""}`);
process.exitCode = failed.length ? 1 : 0;
