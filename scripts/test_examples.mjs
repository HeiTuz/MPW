#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { execute } from "./check_prompt.mjs";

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

const readmePath = path.join(examplesDir, "README.md");
const readmeText = fs.readFileSync(readmePath, "utf8");
const listedInReadme = new Set(
  Array.from(readmeText.matchAll(/\b([a-z0-9][a-z0-9._-]*\.prompt\.txt)\b/g), (match) => match[1]),
);
const onDisk = new Set(examples);
const missingFromReadme = examples.filter((name) => !listedInReadme.has(name));
const missingOnDisk = [...listedInReadme].filter((name) => !onDisk.has(name)).sort();
if (missingFromReadme.length || missingOnDisk.length) {
  if (missingFromReadme.length) {
    console.error(`FAIL examples/README.md missing on-disk examples: ${missingFromReadme.join(", ")}`);
  }
  if (missingOnDisk.length) {
    console.error(`FAIL examples/README.md references missing files: ${missingOnDisk.join(", ")}`);
  }
  process.exit(1);
}

function checkExampleCliSmoke(name) {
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

async function checkExampleInProcess(name) {
  const file = path.join(examplesDir, name);
  const engine = ENGINE_BY_EXAMPLE[name] ?? "gpt-image";
  const body = fs.readFileSync(file, "utf8");
  const report = await execute(["--profile", "native", "--engine", engine, "--surface", "s3"], body);
  return { name, status: report.ok ? 0 : 1, report, stdout: JSON.stringify(report, null, 2), stderr: "" };
}

const [cliSmoke, outcomes] = await Promise.all([
  checkExampleCliSmoke(examples[0]),
  Promise.all(examples.map((name) => checkExampleInProcess(name))),
]);

let smokeReport = null;
try {
  smokeReport = JSON.parse(cliSmoke.stdout);
} catch {
  smokeReport = null;
}
if (cliSmoke.status !== 0 || smokeReport?.ok !== true) {
  console.error(`FAIL CLI smoke ${cliSmoke.name}`);
  process.stderr.write(cliSmoke.stdout);
  process.stderr.write(cliSmoke.stderr);
  process.exit(1);
}

for (const { name, status, report, stdout, stderr } of outcomes) {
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
