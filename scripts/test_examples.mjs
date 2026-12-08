#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const examplesDir = path.join(root, "examples");
const validator = path.join(root, "scripts", "check_prompt.mjs");
const examples = fs.readdirSync(examplesDir)
  .filter((name) => name.endsWith(".prompt.txt"))
  .sort();

const ENGINE_BY_EXAMPLE = {
  "seedream-cafe-portrait.prompt.txt": "seedream",
  "seedream-p45-eyewear-catalog.prompt.txt": "seedream",
  "nano-banana-editorial-portrait.prompt.txt": "nano-banana",
  "gemini-omni-ref-video.prompt.txt": "gemini-omni",
  "veo-cinematic-dialogue.prompt.txt": "veo",
  "seedance-eyewear-i2v.prompt.txt": "seedance",
  "grok-video-rainy-neon.prompt.txt": "grok-video",
};

if (examples.length === 0) {
  console.error("FAIL: no examples/*.prompt.txt files found");
  process.exit(1);
}

function checkExample(name) {
  const file = path.join(examplesDir, name);
  const engine = ENGINE_BY_EXAMPLE[name] ?? "gpt-image";
  const body = fs.readFileSync(file, "utf8");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [
      validator,
      "--profile", "native",
      "--engine", engine,
      "--surface", "s3",
    ], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
    const outChunks = [];
    const errChunks = [];
    child.stdout.on("data", (chunk) => outChunks.push(chunk));
    child.stderr.on("data", (chunk) => errChunks.push(chunk));
    child.on("close", (status) => {
      resolve({
        name,
        status,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: Buffer.concat(errChunks).toString("utf8"),
      });
    });
    child.stdin.end(body);
  });
}

const concurrency = process.env.MPW_TEST_RUNNER === "1" ? Math.min(2, examples.length) : examples.length;
const outcomes = new Array(examples.length);
let nextIdx = 0;
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (nextIdx < examples.length) {
    const idx = nextIdx++;
    outcomes[idx] = await checkExample(examples[idx]);
  }
}));
for (const { name, status, stdout, stderr } of outcomes) {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    report = null;
  }
  if (status !== 0 || report?.ok !== true) {
    console.error(`FAIL ${name}`);
    process.stderr.write(stdout);
    process.stderr.write(stderr);
    process.exit(1);
  }
  // Structure only: no mix/* or token/slot-name warning (image-brief.md §2, §4).
  const blocked = report.warnings.filter((warning) => (
    warning.code.startsWith("mix/") || warning.code === "token/slot-name"
  ));
  if (blocked.length) {
    console.error(`FAIL ${name}: ${blocked.map((warning) => `${warning.code} ${warning.message}`).join(" / ")}`);
    process.exit(1);
  }
  console.log(`PASS ${name}`);
}
