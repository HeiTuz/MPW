#!/usr/bin/env node
// .npmignore 삭제됨 — npm pack 검사가 대체 방어선
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { installPayload, installToDestination, main as installMain } from "./install.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "heituzmpw-installer-privacy-"));

function runAsync(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function hasExcludedPath(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name;
    if (name.startsWith(".") || ["docs-internal", "__pycache__"].includes(name) || name.endsWith(".pyc")) return true;
    if (entry.isDirectory() && hasExcludedPath(path.join(dir, name))) return true;
  }
  return false;
}

try {
  // Start npm pack --dry-run concurrently with installer checks.
  const packPromise = runAsync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
    env: { ...process.env, npm_config_cache: path.join(temp, "npm-cache") },
  });

  // Local installs must omit the same backup artifacts as the published package.
  const fixture = path.join(temp, "source");
  fs.mkdirSync(path.join(fixture, "references"), { recursive: true });
  fs.mkdirSync(path.join(fixture, "agents", "plugin"), { recursive: true });
  fs.writeFileSync(path.join(fixture, "SKILL.md"), "---\nname: mpw\n---\ncanonical entry\n");
  fs.writeFileSync(path.join(fixture, "agents", "plugin", "SKILL.md"), "---\nname: mpw\n---\nhost entry\n");
  fs.writeFileSync(path.join(fixture, "agents", "plugin", "SKILL.md.bak"), "private old entry\n");
  const excluded = ["draft.md.bak", "draft.md.bak-20260905", "draft.md.bak.old", "draft.md.orig", "draft.md.rej", "draft.md.save", "draft.md~", "old.bak/private.md"];
  for (const relative of excluded) {
    const filename = path.join(fixture, "references", relative);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, "private old draft\n");
  }
  fs.writeFileSync(path.join(fixture, "references", "backup-guide.md"), "public guidance\n");
  const fixtureDest = path.join(temp, "fixture-installed");
  installPayload({ sourceRoot: fixture, destination: fixtureDest });
  assert.equal(fs.readFileSync(path.join(fixtureDest, "SKILL.md"), "utf8"), "---\nname: mpw\n---\nhost entry\n");
  for (const relative of excluded) {
    assert.equal(fs.existsSync(path.join(fixtureDest, "references", relative)), false, `installer leaked ${relative}`);
  }
  assert.equal(fs.existsSync(path.join(fixtureDest, "references", "backup-guide.md")), true, "installer omitted a normal document");

  // --force는 MPW 설치본만 교체한다
  const foreign = path.join(temp, "foreign");
  fs.mkdirSync(foreign);
  fs.writeFileSync(path.join(foreign, "notes.txt"), "keep me\n");
  const forwardedDest = path.join(temp, "forwarded");

  // Verify real CLI entrypoint (-- argument forwarding + non-zero exit on foreign directory) concurrently.
  const [forwardedCli, refused] = await Promise.all([
    runAsync(process.execPath, ["scripts/install.mjs", "--", "--dest", forwardedDest, "--force", "--quiet"]),
    runAsync(process.execPath, ["scripts/install.mjs", "--dest", foreign, "--force", "--quiet"]),
  ]);
  assert.equal(forwardedCli.status, 0, `install.mjs -- failed: ${forwardedCli.stderr || forwardedCli.stdout}`);
  assert.equal(fs.existsSync(path.join(forwardedDest, "SKILL.md")), true, "forwarded -- arguments did not install");
  assert.equal(hasExcludedPath(forwardedDest), false, "installer copied excluded local state");
  assert.equal(fs.existsSync(path.join(forwardedDest, "agents")), false, "installer leaked distribution overlays");

  assert.notEqual(refused.status, 0, "--force replaced a non-MPW folder");
  assert.match(refused.stderr, /not an MPW install/);
  assert.equal(fs.readFileSync(path.join(foreign, "notes.txt"), "utf8"), "keep me\n");

  fs.writeFileSync(path.join(foreign, "SKILL.md"), "---\nname: other\n---\n");
  await assert.rejects(
    () => installMain(["--dest", foreign, "--force", "--quiet"]),
    /not an MPW install/,
    "--force replaced another skill",
  );
  assert.equal(fs.existsSync(path.join(foreign, "notes.txt")), true);

  fs.writeFileSync(path.join(fixtureDest, "stale.txt"), "old\n");
  installToDestination(fixtureDest, { sourceRoot: fixture, force: true });
  assert.equal(fs.existsSync(path.join(fixtureDest, "stale.txt")), false, "marked MPW install was not replaced");
  assert.equal(fs.existsSync(path.join(fixtureDest, "SKILL.md")), true);

  const packRes = await packPromise;
  assert.equal(packRes.status, 0, `npm pack failed: ${packRes.stderr || packRes.stdout}`);
  const packed = JSON.parse(packRes.stdout);
  const manifest = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
  assert.ok(manifest && Array.isArray(manifest.files), "npm pack --json returned no package manifest");
  const names = manifest.files.map((file) => file.path);
  const packageFiles = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).files;
  assert.equal(packageFiles.includes("agents/**"), true, "npm files allowlist omits agent overlays");
  if (fs.existsSync(path.join(root, "agents"))) {
    assert.equal(names.some((name) => name.startsWith("agents/")), true, "npm package omits agent overlays");
  }
  assert.equal(names.some((name) => /(^|\/)\.[^/]+|(^|\/)(?:docs-internal|__pycache__)(?:\/|$)|\.pyc$/u.test(name)), false,
    "npm package includes excluded local state");

  const allowedHomeUsers = new Set(["example", "person", "operator", "user", "help"]);
  const homeUser = /(?:Users|home)\/([A-Za-z0-9_.-]+)/g;
  const textSuffix = /\.(?:md|mjs|js|py|json|txt)$/;
  const seenUsers = new Set();
  for (const relative of names) {
    if (!textSuffix.test(relative)) continue;
    const source = path.join(root, relative);
    if (!fs.existsSync(source)) continue;
    const body = fs.readFileSync(source, "utf8");
    for (const match of body.matchAll(homeUser)) {
      seenUsers.add(match[1]);
      assert.equal(
        allowedHomeUsers.has(match[1]),
        true,
        `packaged ${relative} leaks home path user ${match[1]}`,
      );
    }
  }
  for (const allowed of allowedHomeUsers) {
    assert.equal(seenUsers.has(allowed), true, `home-user allowlist entry is stale: ${allowed}`);
  }
  console.log("installer/package privacy allowlist: OK");
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
