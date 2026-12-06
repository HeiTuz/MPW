#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPlugin } from "./build_plugin.mjs";
import { checkInstallParity, resolveHosts } from "./check_install_parity.mjs";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-parity-test-"));
try {
  const emptyGemini = path.join(temp, "empty-gemini");
  fs.mkdirSync(emptyGemini, { recursive: true });
  assert.deepEqual(resolveHosts("all", emptyGemini), ["codex", "claude"]);
  assert.deepEqual(resolveHosts("antigravity", emptyGemini), ["antigravity"]);
  assert.deepEqual(resolveHosts("gpt", emptyGemini), ["codex"]);
  assert.throws(() => resolveHosts("unknown", emptyGemini), /unknown target/);

  const missing = checkInstallParity({ hosts: ["antigravity"], geminiHome: emptyGemini });
  assert.equal(missing.length, 1);
  assert.equal(missing[0].status, "not_installed");

  const geminiHome = path.join(temp, "gemini");
  const installed = path.join(geminiHome, "config", "plugins", "mpw");
  const built = buildPlugin(path.join(temp, "build"));
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  fs.cpSync(built, installed, { recursive: true });

  assert.deepEqual(resolveHosts("all", geminiHome), ["codex", "claude", "antigravity"]);

  const matched = checkInstallParity({ hosts: ["antigravity"], geminiHome });
  assert.equal(matched[0].status, "match");
  assert.deepEqual(matched[0].changed, []);

  fs.writeFileSync(path.join(installed, "skills", "mpw", "SKILL.md"), "drifted\n");
  const mismatched = checkInstallParity({ hosts: ["antigravity"], geminiHome });
  assert.equal(mismatched[0].status, "mismatch");
  assert.deepEqual(mismatched[0].changed, ["skills/mpw/SKILL.md"]);

  console.log("check_install_parity: Antigravity resolution and parity checks OK");
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
