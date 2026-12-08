#!/usr/bin/env node
// Verify the real npm archive -> plugin -> contract/compiler consumer boundary.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPlugin, listFiles, validatePlugin } from "./build_plugin.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-distribution-boundary-"));
const env = { PYTHONDONTWRITEBYTECODE: "1", ...process.env, npm_config_cache: path.join(temporary, "npm-cache") };
for (const name of [
  "IMAGE_REFERENCE_ADAPTER_ROOT", "DESIGN_REFERENCE_ADAPTER_ROOT",
  "HIGGSFIELD_BRIDGE_ROOT", "PROMPT_KNOWLEDGE_ADAPTER_ROOT",
  "MASTER_PROMPT_CONTRACT_ROOT", "MASTER_PROMPT_COMPILER_ROOT",
  "MPW_ALLOW_MISSING_EXTERNAL_INTEGRATION",
]) delete env[name];

function runAsync(command, args, cwd = root) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (value, isError = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (isError) reject(value);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`${command} ${args.join(" ")} timed out\n${stdout}\n${stderr}`), true);
    }, 120000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish(error, true));
    child.on("close", (status, signal) => {
      try {
        assert.equal(signal, null, `${command} ${args.join(" ")} killed by ${signal}\n${stdout}\n${stderr}`);
        assert.equal(status, 0, `${command} ${args.join(" ")}\n${stdout}\n${stderr}`);
        finish(stdout);
      } catch (error) {
        finish(error, true);
      }
    });
  });
}

function assertNoLegacy(files, label) {
  assert.equal(files.some((name) => name.startsWith("tools/") || name.includes("test_adapter_master_integration.py")),
    false, `${label} ships unsupported legacy diagnostics`);
}

try {
  const packed = JSON.parse(await runAsync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temporary]));
  const manifest = Array.isArray(packed) ? packed[0] : Object.values(packed)[0]; // npm 12 keys the object by package name
  assertNoLegacy(manifest.files.map((file) => file.path), "npm archive");
  await runAsync("tar", ["-xzf", path.join(temporary, manifest.filename), "-C", temporary]);
  const packedRoot = path.join(temporary, "package");
  const plugin = buildPlugin(path.join(temporary, "build"), { sourceRoot: packedRoot });
  const validation = validatePlugin(plugin, { sourceRoot: packedRoot });
  assert.deepEqual(validation.problems, [], validation.problems.join("\n"));
  const payload = path.join(plugin, "skills/mpw");
  assertNoLegacy(listFiles(payload), "plugin payload");

  // Preserve every canonical contract byte, not just a selected fixture/schema.
  const contractFiles = ["manifest.json", ...Object.keys(JSON.parse(fs.readFileSync(path.join(root, "contracts/manifest.json"), "utf8")).files)];
  for (const relative of contractFiles) {
    const expected = fs.readFileSync(path.join(root, "contracts", relative));
    assert.deepEqual(fs.readFileSync(path.join(payload, "contracts", relative)), expected, `changed or omitted contract ${relative}`);
  }

  // Verify byte-equality of every core compiler and validator in the distributed tree,
  // plus run real Python and Node consumer smoke checks inside the unpacked tmpdir payload.
  const compilers = fs.readdirSync(path.join(root, "scripts")).filter((name) => /^compile_.*\.py$/u.test(name)).sort();
  assert.ok(compilers.length > 0, "no core compilers discovered");
  for (const relative of [
    "contracts/validate.py",
    "scripts/check_prompt.mjs",
    "scripts/find_tokens.mjs",
    ...compilers.map((name) => path.join("scripts", name)),
  ]) {
    assert.deepEqual(fs.readFileSync(path.join(payload, relative)), fs.readFileSync(path.join(root, relative)), `changed or omitted ${relative}`);
  }
  const [gardenOut, checkOut] = await Promise.all([
    runAsync("python3", ["scripts/compile_garden_recipe.py", "contracts/v1/fixtures/garden-recipe.image.valid.json"], payload),
    runAsync(process.execPath, ["scripts/check_prompt.mjs", "examples/teacup-still-life.prompt.txt", "--engine", "gpt-image"], payload),
  ]);
  assert.ok(JSON.parse(gardenOut).handoff?.prompt_blocks?.length > 0, "unpacked compiler smoke returned empty prompt_blocks");
  assert.equal(JSON.parse(checkOut).ok, true, "unpacked validator smoke failed");
  console.log(`distribution boundary: npm/plugin exclude legacy tools; ${contractFiles.length} contract files, ${compilers.length} compilers byte-verified, and unpacked smoke checks OK`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
