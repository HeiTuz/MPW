#!/usr/bin/env node
// Publish the current MPW build on the dist branch and tag it mpw-plugin-v<version>.
//
//   node scripts/release_plugin.mjs            commit + tag locally
//   node scripts/release_plugin.mjs --push     also push the dist branch and the tag to origin,
//                                              then create the GitHub Release for v<version> (Latest)
//   --notes-file <path>                        Release notes (with --push); default is gh --generate-notes
//
// Preconditions: clean working tree and HEAD tagged v<version> (the canonical release commit).
// Without a GitHub Release, consumers that follow Releases never auto-update (4.5.2 shipped that way).
// After pushing, bump the marketplace pin in github.com/HeiTuz/heituz-plugins:
//   node scripts/bump.mjs mpw mpw-plugin-v<version>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPlugin, validatePlugin } from "./build_plugin.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_BRANCH = "dist";

function git(args, { cwd = root, allowFail = false } = {}) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0 && !allowFail) throw new Error("git " + args.join(" ") + " failed: " + (result.stderr || result.stdout));
  return result;
}

function gh(args) {
  return spawnSync("gh", args, { cwd: root, encoding: "utf8" });
}

export function parseArgs(argv) {
  const i = argv.indexOf("--notes-file");
  const notesFile = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && (!notesFile || notesFile.startsWith("--"))) throw new Error("--notes-file needs a path");
  const unknown = argv.filter((arg, j) => arg !== "--push" && j !== i && !(i >= 0 && j === i + 1));
  if (unknown.length) throw new Error("unknown flag: " + unknown.join(" "));
  return { push: argv.includes("--push"), notesFile };
}

export function ghReleaseCreateArgs(version, notesFile) {
  return ["release", "create", "v" + version, "--verify-tag", "--title", "MPW " + version, ...(notesFile ? ["--notes-file", notesFile] : ["--generate-notes"]), "--latest"];
}

function createRelease(version, notesFile, distTag) {
  const tag = "v" + version;
  if (gh(["release", "view", tag]).status === 0) {
    console.log("GitHub Release " + tag + " already exists; skipping");
    return;
  }
  const args = ghReleaseCreateArgs(version, notesFile);
  const created = gh(args);
  if (created.status !== 0) {
    const manual = "gh " + args.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg)).join(" ");
    throw new Error("dist branch and " + distTag + " are pushed, but GitHub Release " + tag + " was NOT created ("
      + (created.error?.message || created.stderr.trim() || "gh exit " + created.status) + ").\nCreate it by hand: " + manual);
  }
  console.log("created GitHub Release " + tag);
}

export function validateReleasePreconditions({
  workingTreeDirty,
  head,
  sourceTag,
  sourceTagCommit,
  distTag,
  distTagExists,
  lintExitCode = 0,
  push = false,
  originAheadCount = 0,
}) {
  if (workingTreeDirty) throw new Error("working tree is not clean");
  if (!sourceTagCommit || sourceTagCommit !== head) throw new Error("HEAD must be tagged " + sourceTag);
  if (distTagExists) throw new Error(distTag + " already exists");
  if (lintExitCode !== 0) throw new Error("lint.py failed — fix lint errors and pass npm test before releasing");
  if (push && originAheadCount > 0) throw new Error("HEAD is behind or diverged from origin/main — sync main before releasing");
}

function main(argv = process.argv.slice(2)) {
  const { push, notesFile: rawNotes } = parseArgs(argv);
  const notesFile = rawNotes && path.resolve(rawNotes);
  if (push && notesFile && !fs.existsSync(notesFile)) throw new Error("notes file not found: " + notesFile);
  const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  const sourceTag = "v" + version;
  const distTag = "mpw-plugin-v" + version;
  const workingTreeDirty = Boolean(git(["status", "--porcelain"]).stdout.trim());
  const head = git(["rev-parse", "HEAD"]).stdout.trim();
  const tagged = git(["rev-parse", sourceTag + "^{commit}"], { allowFail: true });
  const sourceTagCommit = tagged.status === 0 ? tagged.stdout.trim() : null;
  const distTagExists = git(["rev-parse", "-q", "--verify", "refs/tags/" + distTag], { allowFail: true }).status === 0;
  const lintRun = spawnSync("python3", [path.join("scripts", "lint.py")], { cwd: root, encoding: "utf8" });
  let originAheadCount = 0;
  if (push) {
    git(["fetch", "origin", "main", DIST_BRANCH], { allowFail: true });
    const count = git(["rev-list", "--count", "HEAD..origin/main"], { allowFail: true });
    if (count.status === 0) originAheadCount = Number(count.stdout.trim()) || 0;
  }
  validateReleasePreconditions({
    workingTreeDirty,
    head,
    sourceTag,
    sourceTagCommit,
    distTag,
    distTagExists,
    lintExitCode: lintRun.status ?? 1,
    push,
    originAheadCount,
  });

  const worktree = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-dist-"));
  const hasLocal = git(["rev-parse", "-q", "--verify", "refs/heads/" + DIST_BRANCH], { allowFail: true }).status === 0;
  const hasRemote = git(["rev-parse", "-q", "--verify", "refs/remotes/origin/" + DIST_BRANCH], { allowFail: true }).status === 0;
  try {
    if (hasLocal) git(["worktree", "add", worktree, DIST_BRANCH]);
    else if (hasRemote) git(["worktree", "add", "-b", DIST_BRANCH, worktree, "origin/" + DIST_BRANCH]);
    else {
      git(["worktree", "add", "--detach", worktree, head]);
      git(["checkout", "--orphan", DIST_BRANCH], { cwd: worktree });
      git(["rm", "-rfq", "."], { cwd: worktree });
    }
    for (const entry of fs.readdirSync(worktree)) {
      if (entry !== ".git") fs.rmSync(path.join(worktree, entry), { recursive: true, force: true });
    }
    const pluginDir = buildPlugin(worktree);
    const { files, problems } = validatePlugin(pluginDir);
    if (problems.length) throw new Error("plugin validation failed:\n  " + problems.join("\n  "));
    fs.writeFileSync(path.join(worktree, "README.md"), [
      "# MPW plugin distribution",
      "",
      "Generated by scripts/build_plugin.mjs from HeiTuz/MPW " + sourceTag + " (" + head + "). Do not edit this branch.",
      "",
      "Install through the HeiTuz marketplace: https://github.com/HeiTuz/heituz-plugins",
      "",
    ].join("\n"));
    git(["add", "-A"], { cwd: worktree });
    git(["commit", "-qm", "Release MPW plugin " + version + " from " + sourceTag + " (" + head.slice(0, 7) + ")"], { cwd: worktree });
    git(["tag", "-a", distTag, "-m", "MPW plugin " + version + " built from " + head], { cwd: worktree });
    const distHead = git(["rev-parse", "HEAD"], { cwd: worktree }).stdout.trim();
    if (push) {
      git(["push", "origin", DIST_BRANCH], { cwd: worktree });
      git(["push", "origin", "refs/tags/" + distTag], { cwd: worktree });
    }
    console.log(JSON.stringify({ version, source_commit: head, dist_commit: distHead, dist_tag: distTag, files, pushed: push }, null, 2));
    if (push) createRelease(version, notesFile, distTag);
  } finally {
    git(["worktree", "remove", "--force", worktree], { allowFail: true });
    fs.rmSync(worktree, { recursive: true, force: true });
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  try {
    main();
  } catch (error) {
    console.error("release_plugin: " + (error.message || error));
    process.exitCode = 1;
  }
}
