#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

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
};

if (examples.length === 0) {
  console.error("FAIL: no examples/*.prompt.txt files found");
  process.exit(1);
}

for (const name of examples) {
  const file = path.join(examplesDir, name);
  const engine = ENGINE_BY_EXAMPLE[name] ?? "gpt-image";
  const result = spawnSync(process.execPath, [
    validator,
    "--profile", "native",
    "--engine", engine,
    "--surface", "s3",
  ], {
    cwd: root,
    encoding: "utf8",
    input: fs.readFileSync(file, "utf8"),
  });
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  if (result.status !== 0 || report?.ok !== true) {
    console.error(`FAIL ${name}`);
    process.stderr.write(result.stdout);
    process.stderr.write(result.stderr);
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
