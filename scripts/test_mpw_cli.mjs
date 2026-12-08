#!/usr/bin/env node
// mpw update: runs each installed host's refresh + update commands, skips hosts without the plugin,
// and fails when a host command fails. Host CLIs are fakes on PATH that log their arguments.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "mpw.mjs");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-cli-"));

// Share read-only fake executables so macOS validates them once while every scenario stays isolated in its own HOME/CODEX_HOME.
const sharedBin = path.join(temporary, "bin");
fs.mkdirSync(sharedBin);
const writeFake = (name, body) => fs.writeFileSync(
  path.join(sharedBin, name),
  `#!/bin/sh\necho "${name} $*" >> "$HOME/calls.log"\n${body}\nexit 0\n`,
  { mode: 0o755 },
);
writeFake("codex", '[ "$1 $2" = "plugin add" ] && mkdir -p "$CODEX_HOME/plugins/cache/heituz/mpw/3.3.0"');
writeFake("claude", '[ "${MPW_TEST_CLAUDE_FAIL:-0}" = "1" ] && [ "$2" = update ] && [ "$1" = plugin ] && exit 1');

function setup({ claudeInstalled = true, claudeFails = false } = {}) {
  const home = fs.mkdtempSync(path.join(temporary, "home-"));
  const log = path.join(home, "calls.log");
  const codexCache = path.join(home, ".codex", "plugins", "cache", "heituz", "mpw");
  fs.mkdirSync(path.join(codexCache, "3.2.2"), { recursive: true });
  if (claudeInstalled) {
    const installPath = path.join(home, ".claude", "plugins", "cache", "heituz", "mpw", "3.2.2");
    fs.mkdirSync(installPath, { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ plugins: { "mpw@heituz": [{ scope: "user", installPath }] } }));
  }
  return {
    home,
    log,
    env: {
      ...process.env,
      HOME: home,
      CODEX_HOME: path.join(home, ".codex"),
      PATH: sharedBin + path.delimiter + process.env.PATH,
      MPW_TEST_CLAUDE_FAIL: claudeFails ? "1" : "0",
    },
  };
}

function run(context, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: context.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => {
      const calls = fs.existsSync(context.log)
        ? fs.readFileSync(context.log, "utf8").trim().split("\n").filter((line) => line && !line.endsWith("--version"))
        : [];
      resolve({ status, stdout, stderr, calls });
    });
  });
}

try {
  await Promise.all([
    (async () => {
      const context = setup();
      const result = await run(context, ["update"]);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.calls, [
        "codex plugin marketplace upgrade heituz",
        "codex plugin add mpw@heituz",
        "claude plugin marketplace update heituz",
        "claude plugin update mpw@heituz",
      ]);
      assert.match(result.stdout, /Codex: 3\.2\.2 -> 3\.3\.0/u);
      assert.match(result.stdout, /Claude Code: 이미 최신 3\.2\.2/u);
    })(),
    (async () => {
      const context = setup();
      const result = await run(context, ["update", "--codex", "--dry-run"]);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.calls, [], "dry run must not call host update commands");
      assert.match(result.stdout, /\$ codex plugin add mpw@heituz/u);
      assert.doesNotMatch(result.stdout, /claude plugin/u);
    })(),
    (async () => {
      const context = setup({ claudeInstalled: false });
      const result = await run(context, ["update"]);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(!result.calls.some((line) => line.startsWith("claude plugin")), "uninstalled host must be skipped");
      assert.match(result.stdout, /Claude Code: mpw@heituz가 설치돼 있지 않아 건너뜁니다/u);
    })(),
    (async () => {
      const context = setup({ claudeFails: true });
      const result = await run(context, ["update"]);
      assert.equal(result.status, 1, "a failed host update must exit 1");
      assert.match(result.stderr, /실패: claude plugin update mpw@heituz/u);
    })(),
    (async () => {
      const result = await run(setup(), ["update", "--bogus"]);
      assert.equal(result.status, 2);
    })(),
    (async () => {
      const ctx = setup();
      const searchRes = await run(ctx, ["search", "503CW P45 화보", "--limit", "2"]);
      assert.equal(searchRes.status, 0, searchRes.stderr);
      assert.match(searchRes.stdout, /studio-medium-format-ccd/u);

      const lookRes = await run(ctx, ["look", "studio-medium-format-ccd", "--compile", "--engine", "seedream", "--json"]);
      assert.equal(lookRes.status, 0, lookRes.stderr);
      assert.equal(JSON.parse(lookRes.stdout).validation.ok, true);

      const refsRes = await run(ctx, ["refs", "--list"]);
      assert.equal(refsRes.status, 0, refsRes.stderr);
      assert.match(refsRes.stdout, /seedream-extract/u);

      const checkRes = await run(ctx, ["check", "examples/seedream-p45-eyewear-catalog.prompt.txt", "--engine", "seedream"]);
      assert.equal(checkRes.status, 0, checkRes.stderr);
      assert.equal(JSON.parse(checkRes.stdout).ok, true);

      const lowerRes = await run(ctx, ["lower", "examples/studio-portrait.prompt.txt", "--engine", "midjourney", "--json"]);
      assert.equal(lowerRes.status, 0, lowerRes.stderr);
      assert.equal(JSON.parse(lowerRes.stdout).validation.ok, true);

      const faceRes = await run(ctx, ["face", "--seed", "mpw-cli-test", "--format", "json"]);
      assert.equal(faceRes.status, 0, faceRes.stderr);
      const faceData = JSON.parse(faceRes.stdout);
      assert.ok(Array.isArray(faceData) ? faceData.length >= 1 : Boolean(faceData));

      const i2vRes = await run(ctx, ["i2v", "examples/seedream-p45-eyewear-catalog.prompt.txt", "--engine", "seedance", "--json"]);
      assert.equal(i2vRes.status, 0, i2vRes.stderr);
      assert.equal(JSON.parse(i2vRes.stdout).validation.ok, true);

      const multicutRes = await run(ctx, [
        "multicut",
        "--product",
        "square acetate eyeglasses",
        "--construction",
        "6mm black frame, keyhole bridge, five-barrel steel hinges",
        "--cuts",
        "front,detail",
        "--json",
      ]);
      assert.equal(multicutRes.status, 0, multicutRes.stderr);
      assert.equal(JSON.parse(multicutRes.stdout).ok, true);

      const helpSub = await run(ctx, ["help", "lower"]);
      assert.equal(helpSub.status, 0, helpSub.stderr);
      assert.match(helpSub.stdout, /--engine seedream\|soul/u);
    })(),
  ]);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
console.log("mpw update runs installed hosts, skips missing installs, and reports failures");
