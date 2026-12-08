#!/usr/bin/env node
// mpw — terminal helper for the installed mpw@heituz plugin.
//
//   mpw update [--codex] [--claude] [--dry-run]   refresh the heituz marketplace and update mpw@heituz
//   mpw version                                   show the installed mpw@heituz version per host
//
// Only hosts whose CLI is on PATH and that already have mpw@heituz installed are touched.
// Exit codes: 0 ok (including nothing to update), 1 a host update failed, 2 bad arguments.
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_PLUGIN_ID = "mpw@heituz";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, "..");

let installHelpersPromise = null;
function loadInstallHelpers() {
  installHelpersPromise ??= Promise.all([
    import("./check_install_parity.mjs"),
    import("./build_plugin.mjs"),
  ]).then(([parity, plugin]) => {
    const { codexPluginRoot, claudePluginRoot, antigravityPluginRoot, MARKETPLACE } = parity;
    const { PLUGIN_NAME } = plugin;
    const pluginId = PLUGIN_NAME + "@" + MARKETPLACE;
    const hosts = {
      codex: {
        label: "Codex",
        bin: "codex",
        root: () => codexPluginRoot(process.env.CODEX_HOME || path.join(os.homedir(), ".codex")),
        steps: [["plugin", "marketplace", "upgrade", MARKETPLACE], ["plugin", "add", pluginId]],
        install: "codex plugin marketplace add HeiTuz/heituz-plugins && codex plugin add " + pluginId,
        apply: "새 Codex 세션부터 적용됩니다.",
      },
      claude: {
        label: "Claude Code",
        bin: "claude",
        root: () => claudePluginRoot(path.join(os.homedir(), ".claude")),
        steps: [["plugin", "marketplace", "update", MARKETPLACE], ["plugin", "update", pluginId]],
        install: "claude plugin marketplace add HeiTuz/heituz-plugins && claude plugin install " + pluginId,
        apply: "Claude Code를 재시작하면 적용됩니다.",
      },
    };
    return { antigravityPluginRoot, pluginId, hosts };
  });
  return installHelpersPromise;
}

export const SUBCOMMANDS = Object.freeze({
  search: "find_tokens.mjs",
  look: "read_look.mjs",
  refs: "read_refs.mjs",
  check: "check_prompt.mjs",
  lower: "lower_prompt.mjs",
  face: "draw_face_spec.mjs",
  i2v: "compile_i2v.mjs",
  multicut: "build_multicut_series.mjs",
});

const USAGE = `Usage:
  mpw search (<query> | --q <query>) [--mode still|video|all] [--layers ...] [--json]
  mpw look (<slug> [--outline|--facts|--branch <B>|--compile] | --list)
  mpw refs (<bundle> | <path#section>...)
  mpw check [<prompt-file>] [--engine <slug>] [--surface s1|s2|s3] [--sanitize]
  mpw lower [<layer-file>] [--engine seedream|soul|nano-banana|midjourney|flux] [--patch <layer>=<line>]
  mpw face [--seed <value>] [--lock k=v,...] [--engine seedream|gpt-image] [--format json|summary|prompt|both]
  mpw i2v [<still-file>] [--engine seedance|grok-video|gemini-omni|veo|video] [--camera-motion <text>] [--subject-motion <text>]
  mpw multicut --product <text> --construction <text> [options]
  mpw update [--codex] [--claude] [--dry-run]
  mpw version
  mpw help [<subcommand>]

update   heituz 마켓플레이스를 새로 고치고 설치된 ${DEFAULT_PLUGIN_ID}를 최신 버전으로 갱신합니다.
         호스트를 지정하지 않으면 설치된 Codex·Claude Code를 모두 갱신합니다.
--dry-run 실행할 명령만 보여 줍니다.`;

function fail(message) {
  console.error("mpw: " + message);
  console.error(USAGE);
  return 2;
}

function hasCli(bin) {
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  return !probe.error && probe.status === 0;
}

function installedVersion(hosts, host) {
  const root = hosts[host].root();
  return root ? path.basename(root) : null;
}

async function version() {
  const { antigravityPluginRoot, hosts } = await loadInstallHelpers();
  for (const [name, host] of Object.entries(hosts)) {
    console.log(host.label + ": " + (installedVersion(hosts, name) || "설치 안 됨"));
  }
  const agyRoot = antigravityPluginRoot(path.join(os.homedir(), ".gemini"));
  if (agyRoot) {
    try {
      const agyVer = JSON.parse(fs.readFileSync(path.join(agyRoot, "plugin.json"), "utf8")).version;
      console.log("Antigravity: " + (agyVer || "설치됨"));
    } catch {
      console.log("Antigravity: 읽기 실패");
    }
  }
  return 0;
}

async function update(flags) {
  const { pluginId, hosts } = await loadInstallHelpers();
  const selected = Object.keys(hosts).filter((name) => flags.has("--" + name));
  const targets = selected.length ? selected : Object.keys(hosts);
  const dryRun = flags.has("--dry-run");
  let failed = false;
  let updated = 0;
  for (const name of targets) {
    const host = hosts[name];
    if (!hasCli(host.bin)) {
      console.log(host.label + ": " + host.bin + " CLI가 없어 건너뜁니다.");
      continue;
    }
    const before = installedVersion(hosts, name);
    if (!before) {
      console.log(host.label + ": " + pluginId + "가 설치돼 있지 않아 건너뜁니다. 설치: " + host.install);
      continue;
    }
    console.log(host.label + ": " + before + (dryRun ? " 갱신 예정" : " 갱신 중"));
    let ok = true;
    for (const args of host.steps) {
      console.log("  $ " + [host.bin, ...args].join(" "));
      if (dryRun) continue;
      const result = spawnSync(host.bin, args, { stdio: "inherit" });
      if (result.error || result.status !== 0) {
        console.error("  실패: " + [host.bin, ...args].join(" ") + " (exit " + (result.error ? result.error.code : result.status) + ")");
        ok = false;
        break;
      }
    }
    if (!ok) {
      failed = true;
      continue;
    }
    if (dryRun) continue;
    updated += 1;
    const after = installedVersion(hosts, name) || "확인 불가";
    console.log(host.label + ": " + (after === before ? "이미 최신 " + after : before + " -> " + after) + ". " + host.apply);
  }
  if (!dryRun && !updated && !failed) console.log("갱신할 설치본이 없습니다.");
  return failed ? 1 : 0;
}

const LOWER_VALUE_FLAGS = new Set(["--engine", "--ref", "--patch"]);
const I2V_VALUE_FLAGS = new Set([
  "--engine",
  "--duration",
  "--camera-motion",
  "--subject-motion",
  "--motion",
  "--audio",
  "--audio-cue",
  "--dialogue",
]);

function hasPositionalArg(argv, valueFlags) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (valueFlags.has(arg)) {
      i += 1;
      continue;
    }
    if (!arg.startsWith("-")) return true;
  }
  return false;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

let savedCwd = null;
let cwdDepth = 0;
function enterRepoRoot() {
  if (cwdDepth === 0) {
    const cur = process.cwd();
    if (cur !== repoRoot) {
      savedCwd = cur;
      process.chdir(repoRoot);
    } else {
      savedCwd = null;
    }
  }
  cwdDepth += 1;
}

function leaveRepoRoot() {
  cwdDepth -= 1;
  if (cwdDepth === 0 && savedCwd !== null) {
    const restore = savedCwd;
    savedCwd = null;
    try {
      process.chdir(restore);
    } catch {
      // Directory may have been removed by caller; leave repoRoot active.
    }
  }
}

let cliRunSeq = 0;
let cliRunQueue = Promise.resolve();
function runMainModuleInProcess(targetPath, forwarded) {
  const run = async () => {
    const prevArgv = process.argv;
    const prevExitCode = process.exitCode;
    const prevExit = process.exit;
    const exitSentinel = Symbol("mpw_cli_exit");
    let capturedCode = undefined;
    process.argv = [prevArgv[0] ?? process.execPath, targetPath, ...forwarded];
    process.exitCode = 0;
    process.exit = (code = 0) => {
      capturedCode = typeof code === "number" ? code : Number(code) || 0;
      const err = new Error("mpw_cli_exit");
      err[exitSentinel] = true;
      throw err;
    };
    try {
      await import(`${pathToFileURL(targetPath).href}?mpw_cli=${++cliRunSeq}`);
      return capturedCode ?? (typeof process.exitCode === "number" ? process.exitCode : 0);
    } catch (error) {
      if (error && error[exitSentinel]) return capturedCode ?? 0;
      console.error(`mpw: ${error?.message ?? error}`);
      return 1;
    } finally {
      process.exit = prevExit;
      process.argv = prevArgv;
      process.exitCode = prevExitCode;
    }
  };
  const next = cliRunQueue.then(run, run);
  cliRunQueue = next.then(() => undefined, () => undefined);
  return next;
}

async function delegateSubcommand(command, rest) {
  const scriptName = SUBCOMMANDS[command];
  let forwarded = [...rest];
  if (command === "face" && forwarded.includes("--json") && !forwarded.includes("--format")) {
    forwarded = forwarded.flatMap((arg) => (arg === "--json" ? ["--format", "json"] : [arg]));
  }
  if (command === "search" && forwarded.length > 0 && !forwarded[0].startsWith("-") && !forwarded.includes("--q")) {
    forwarded = ["--q", forwarded[0], ...forwarded.slice(1)];
  }
  if (command === "refs") {
    forwarded = forwarded.map((arg) => (arg === "--list" ? "--bundles" : arg));
    if (
      forwarded.length > 0 &&
      !forwarded[0].startsWith("-") &&
      !forwarded.includes("--bundle") &&
      !forwarded[0].includes("/") &&
      !forwarded[0].includes(".md") &&
      !forwarded[0].includes("#")
    ) {
      forwarded = ["--bundle", forwarded[0], ...forwarded.slice(1)];
    }
  }

  const targetPath = path.join(scriptsDir, scriptName);
  enterRepoRoot();
  try {
    const mod = await import(pathToFileURL(targetPath).href);
    if (typeof mod.runCli === "function") {
      let stdinText = undefined;
      if (!forwarded.includes("--help") && !forwarded.includes("-h")) {
        if (
          command === "lower" &&
          !hasPositionalArg(forwarded, LOWER_VALUE_FLAGS) &&
          forwarded.some((a) => a === "--engine" || a.startsWith("--engine=") || a === "--patch" || a.startsWith("--patch="))
        ) {
          stdinText = await readStdin();
        } else if (command === "i2v" && !hasPositionalArg(forwarded, I2V_VALUE_FLAGS)) {
          stdinText = await readStdin();
        }
      }
      const out = stdinText !== undefined ? await mod.runCli(forwarded, stdinText) : await mod.runCli(forwarded);
      if (typeof out === "number") return out;
      if (out && typeof out === "object") {
        if (out.stdout) process.stdout.write(out.stdout);
        if (out.stderr) process.stderr.write(out.stderr);
        if (typeof out.status === "number") return out.status;
        if (typeof out.ok === "boolean") return out.ok ? 0 : 1;
      }
      return 0;
    }
    if (typeof mod.main === "function") {
      const code = await mod.main(forwarded);
      return typeof code === "number" ? code : 0;
    }
    if (command === "check" && typeof mod.execute === "function") {
      if (forwarded.includes("--help") || forwarded.includes("-h")) {
        console.log(mod.USAGE);
        return 0;
      }
      if (forwarded.length === 1 && forwarded[0] === "--test") {
        const r = await mod.runHarness();
        return r.ok ? 0 : 1;
      }
      const r = await mod.execute(forwarded);
      if (forwarded.includes("--print-sanitized") && typeof r.sanitized_prompt === "string") {
        console.log(r.sanitized_prompt);
      } else {
        console.log(JSON.stringify(r, null, 2));
      }
      return r.ok ? 0 : 1;
    }
    return await runMainModuleInProcess(targetPath, forwarded);
  } catch (error) {
    console.error(`mpw ${command}: ${error?.message ?? error}`);
    return 1;
  } finally {
    leaveRepoRoot();
  }
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === "-h" || command === "--help") {
    console.log(USAGE);
    return command ? 0 : 2;
  }
  if (command === "help") {
    const target = rest[0];
    if (target && Object.hasOwn(SUBCOMMANDS, target)) {
      return await delegateSubcommand(target, ["--help"]);
    }
    console.log(USAGE);
    return 0;
  }
  if (Object.hasOwn(SUBCOMMANDS, command)) {
    return await delegateSubcommand(command, rest);
  }
  const known = new Set(["--codex", "--claude", "--dry-run"]);
  const unknown = rest.find((flag) => !known.has(flag));
  if (command === "update") {
    if (unknown) return fail("unknown flag: " + unknown);
    return await update(new Set(rest));
  }
  if (command === "version") {
    if (rest.length) return fail("unknown flag: " + rest[0]);
    return await version();
  }
  return fail("unknown command: " + command);
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) process.exitCode = await main();
