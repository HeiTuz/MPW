#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_PAIRS_PATH = path.join(root, "scripts", "fixtures", "calibration", "pairs.json");

function countWords(text) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

export function computeSingleVariableDiff(control, treatment) {
  const minLen = Math.min(control.length, treatment.length);
  let prefixLen = 0;
  while (prefixLen < minLen && control.charCodeAt(prefixLen) === treatment.charCodeAt(prefixLen)) {
    prefixLen += 1;
  }
  if (
    prefixLen > 0 &&
    prefixLen < minLen &&
    control.charCodeAt(prefixLen - 1) >= 0xd800 &&
    control.charCodeAt(prefixLen - 1) <= 0xdbff
  ) {
    prefixLen -= 1;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    control.charCodeAt(control.length - 1 - suffixLen) ===
      treatment.charCodeAt(treatment.length - 1 - suffixLen)
  ) {
    suffixLen += 1;
  }
  if (
    suffixLen > 0 &&
    suffixLen < maxSuffix &&
    control.charCodeAt(control.length - suffixLen) >= 0xdc00 &&
    control.charCodeAt(control.length - suffixLen) <= 0xdfff
  ) {
    suffixLen -= 1;
  }

  const controlSpan = control.slice(prefixLen, control.length - suffixLen);
  const treatmentSpan = treatment.slice(prefixLen, treatment.length - suffixLen);
  const maxLen = Math.max(control.length, treatment.length, 1);
  const sharedRatio = (prefixLen + suffixLen) / maxLen;

  return {
    prefix_chars: prefixLen,
    suffix_chars: suffixLen,
    shared_ratio: Number(sharedRatio.toFixed(4)),
    control_span: controlSpan,
    treatment_span: treatmentSpan,
  };
}

function summarizeCheck(text, checkResult) {
  return {
    text,
    bytes: checkResult.length?.bytes ?? Buffer.byteLength(text, "utf8"),
    codepoints: checkResult.length?.codepoints ?? [...text].length,
    words: countWords(text),
    validation: {
      ok: checkResult.ok,
      errors: checkResult.errors.map((item) => item.code),
      warnings: checkResult.warnings.map((item) => item.code),
    },
  };
}

export function buildCalibrationPairs({ pairsPath = DEFAULT_PAIRS_PATH, surface = "s3" } = {}) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(pairsPath), "utf8"));
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Calibration pairs must be a non-empty array.");
  }

  const seenIds = new Set();
  const records = [];
  const problems = [];

  for (let i = 0; i < raw.length; i += 1) {
    const pair = raw[i];
    if (!pair || typeof pair !== "object" || Array.isArray(pair)) {
      problems.push(`pair[${i}]: must be an object`);
      continue;
    }
    for (const field of ["id", "lever_ref", "variable", "engine", "control", "treatment"]) {
      if (typeof pair[field] !== "string" || !pair[field].trim()) {
        problems.push(`${pair.id ?? `pair[${i}]`}: missing or empty field "${field}"`);
      }
    }
    if (seenIds.has(pair.id)) {
      problems.push(`${pair.id}: duplicate pair id`);
    }
    seenIds.add(pair.id);
    if (pair.control === pair.treatment) {
      problems.push(`${pair.id}: control and treatment must differ`);
    }

    const diff = computeSingleVariableDiff(pair.control, pair.treatment);
    if (diff.prefix_chars + diff.suffix_chars === 0 || diff.shared_ratio < 0.45) {
      problems.push(
        `${pair.id}: control and treatment do not share a single-variable baseline (shared_ratio=${diff.shared_ratio})`,
      );
    }

    const controlCheck = checkText(pair.control, { engine: pair.engine, surface });
    const treatmentCheck = checkText(pair.treatment, { engine: pair.engine, surface });
    if (!controlCheck.ok || controlCheck.errors.length > 0) {
      problems.push(
        `${pair.id} (control): checkText errors [${controlCheck.errors.map((e) => e.code).join(", ")}]`,
      );
    }
    if (!treatmentCheck.ok || treatmentCheck.errors.length > 0) {
      problems.push(
        `${pair.id} (treatment): checkText errors [${treatmentCheck.errors.map((e) => e.code).join(", ")}]`,
      );
    }

    records.push({
      id: pair.id,
      lever_ref: pair.lever_ref,
      variable: pair.variable,
      engine: pair.engine,
      surface,
      diff,
      control: summarizeCheck(pair.control, controlCheck),
      treatment: summarizeCheck(pair.treatment, treatmentCheck),
    });
  }

  return {
    ok: problems.length === 0,
    count: records.length,
    problems,
    pairs: records,
  };
}

export function formatCalibrationJsonl(records) {
  return records.map((record) => JSON.stringify(record)).join("\n") + (records.length ? "\n" : "");
}

export function formatCalibrationSummary(result) {
  const lines = [`Calibration pairs: ${result.count} (ok=${result.ok})`];
  for (const pair of result.pairs) {
    lines.push(
      `- ${pair.id} [${pair.engine}] var=${pair.variable} shared=${pair.diff.shared_ratio} ` +
        `ctrl=(${pair.control.words}w/${pair.control.bytes}B err=${pair.control.validation.errors.length} warn=${pair.control.validation.warnings.length}) ` +
        `trt=(${pair.treatment.words}w/${pair.treatment.bytes}B err=${pair.treatment.validation.errors.length} warn=${pair.treatment.validation.warnings.length})`,
    );
  }
  if (result.problems.length) {
    lines.push("Problems:");
    for (const problem of result.problems) lines.push(`  * ${problem}`);
  }
  return lines.join("\n");
}

export const USAGE = `usage: node scripts/build_calibration_pairs.mjs [--pairs <path>] [--out <path>] [--jsonl | --json] [--help]
  Validates A/B lever calibration pairs against check_prompt.mjs and single-variable diff invariants.
  --pairs <path>   path to pairs.json (default: scripts/fixtures/calibration/pairs.json)
  --out <path>     write deterministic JSONL (or JSON if .json) manifest to path
  --jsonl          print JSONL manifest to stdout
  --json           print full JSON report to stdout
  --help, -h       show this help`;

function parseCliArgs(argv) {
  const opts = { pairs: DEFAULT_PAIRS_PATH, out: null, json: false, jsonl: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      continue;
    }
    if (arg === "--json") {
      opts.json = true;
      continue;
    }
    if (arg === "--jsonl") {
      opts.jsonl = true;
      continue;
    }
    if (arg === "--pairs" || arg.startsWith("--pairs=")) {
      const val = arg.startsWith("--pairs=") ? arg.slice(8) : argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --pairs");
      opts.pairs = path.resolve(val);
      continue;
    }
    if (arg === "--out" || arg.startsWith("--out=")) {
      const val = arg.startsWith("--out=") ? arg.slice(6) : argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --out");
      opts.out = path.resolve(val);
      continue;
    }
    throw new Error(`Unknown option: ${arg}`);
  }
  if (opts.json && opts.jsonl) {
    throw new Error("--json and --jsonl cannot be combined");
  }
  return opts;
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
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(USAGE);
      process.exit(0);
    }
    const result = buildCalibrationPairs({ pairsPath: opts.pairs });
    if (opts.out) {
      fs.mkdirSync(path.dirname(opts.out), { recursive: true });
      const payload = opts.out.endsWith(".json")
        ? JSON.stringify(result, null, 2) + "\n"
        : formatCalibrationJsonl(result.pairs);
      fs.writeFileSync(opts.out, payload, "utf8");
    }
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (opts.jsonl) {
      process.stdout.write(formatCalibrationJsonl(result.pairs));
    } else {
      console.log(formatCalibrationSummary(result));
    }
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(`build_calibration_pairs: ${error.message}`);
    process.exitCode = 1;
  }
}
