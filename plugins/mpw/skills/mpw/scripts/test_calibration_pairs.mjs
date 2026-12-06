#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkText } from "./check_prompt.mjs";
import {
  DEFAULT_PAIRS_PATH,
  buildCalibrationPairs,
  computeSingleVariableDiff,
  formatCalibrationJsonl,
} from "./build_calibration_pairs.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builderPath = path.join(root, "scripts", "build_calibration_pairs.mjs");

const EXPECTED_IDS = [
  "seedream-identity-clause-hybrid-vs-en",
  "seedream-mix-density-20-vs-10",
  "seedream-ending-ban-on-vs-off",
  "gpt-finish-3lines-vs-1line",
  "gpt-finish-8k-vs-no8k",
  "grok-i2v-delta-vs-full-restatement",
];

const resA = buildCalibrationPairs({ pairsPath: DEFAULT_PAIRS_PATH });
const resB = buildCalibrationPairs({ pairsPath: DEFAULT_PAIRS_PATH });

assert.equal(resA.ok, true, `calibration build failed: ${resA.problems.join("; ")}`);
assert.deepEqual(resA.problems, []);
assert.equal(resA.count, 6);
assert.deepEqual(
  resA.pairs.map((p) => p.id),
  EXPECTED_IDS,
);

for (const pair of resA.pairs) {
  assert.ok(pair.control.text.trim().length > 0, `${pair.id} control non-empty`);
  assert.ok(pair.treatment.text.trim().length > 0, `${pair.id} treatment non-empty`);
  assert.notEqual(pair.control.text, pair.treatment.text, `${pair.id} distinct arms`);
  assert.ok(pair.diff.prefix_chars + pair.diff.suffix_chars > 0, `${pair.id} shared baseline`);
  assert.ok(pair.diff.shared_ratio >= 0.45, `${pair.id} single-variable shared_ratio=${pair.diff.shared_ratio}`);

  // Reconstruct arms from prefix + span + suffix to prove exact single-span diff
  const prefix = pair.control.text.slice(0, pair.diff.prefix_chars);
  const suffix = pair.diff.suffix_chars > 0 ? pair.control.text.slice(-pair.diff.suffix_chars) : "";
  assert.equal(prefix + pair.diff.control_span + suffix, pair.control.text, `${pair.id} control span reconstruction`);
  assert.equal(prefix + pair.diff.treatment_span + suffix, pair.treatment.text, `${pair.id} treatment span reconstruction`);

  for (const armName of ["control", "treatment"]) {
    const arm = pair[armName];
    assert.ok(arm.bytes > 0 && arm.codepoints > 0 && arm.words > 0, `${pair.id} ${armName} metrics`);
    assert.equal(arm.validation.ok, true, `${pair.id} ${armName} validation.ok`);
    assert.deepEqual(arm.validation.errors, [], `${pair.id} ${armName} zero errors`);

    const direct = checkText(arm.text, { engine: pair.engine, surface: "s3" });
    assert.equal(direct.ok, true);
    assert.deepEqual(direct.errors, []);
  }

  if (pair.id === "seedream-mix-density-20-vs-10") {
    assert.deepEqual(pair.control.validation.warnings, []);
    assert.deepEqual(pair.treatment.validation.warnings, ["mix/thin"]);
  } else {
    assert.deepEqual(pair.control.validation.warnings, [], `${pair.id} control zero warnings`);
    assert.deepEqual(pair.treatment.validation.warnings, [], `${pair.id} treatment zero warnings`);
  }
}

// Deterministic JSONL output (in-process + CLI --out)
const jsonlA = formatCalibrationJsonl(resA.pairs);
const jsonlB = formatCalibrationJsonl(resB.pairs);
assert.equal(jsonlA, jsonlB, "JSONL output must be deterministic");
const lines = jsonlA.trimEnd().split("\n");
assert.equal(lines.length, 6);
for (const line of lines) {
  const parsed = JSON.parse(line);
  assert.ok(parsed.id && parsed.control && parsed.treatment && parsed.diff);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-cal-test-"));
try {
  const outJsonl = path.join(tmpDir, "pairs.jsonl");
  const cliRun = spawnSync(process.execPath, [builderPath, "--out", outJsonl], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(cliRun.status, 0, cliRun.stderr);
  assert.match(cliRun.stdout, /Calibration pairs: 6 \(ok=true\)/u);
  assert.equal(fs.readFileSync(outJsonl, "utf8"), jsonlA);

  // Negative check: unrelated texts fail single-variable baseline check
  const badPairsPath = path.join(tmpDir, "bad-pairs.json");
  fs.writeFileSync(
    badPairsPath,
    JSON.stringify([
      {
        id: "bad-unrelated",
        lever_ref: "engine-levers.md §5",
        variable: "unrelated",
        engine: "gpt-image",
        control: "A studio headshot of a woman in blue knitwear.",
        treatment: "Nighttime neon street scene with an umbrella and rain.",
      },
    ]),
  );
  const badRes = buildCalibrationPairs({ pairsPath: badPairsPath });
  assert.equal(badRes.ok, false);
  assert.ok(badRes.problems.some((p) => /single-variable baseline/u.test(p)));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

const d = computeSingleVariableDiff("abcXYZdef", "abc12def");
assert.equal(d.control_span, "XYZ");
assert.equal(d.treatment_span, "12");

// Validate Seedream 5.5 503CW P45 + physical material & lighting blind A/B pairs
const p45PairsPath = path.join(root, "scripts", "fixtures", "calibration", "p45-material-pairs.json");
const resP45 = buildCalibrationPairs({ pairsPath: p45PairsPath });
assert.equal(resP45.ok, true, `p45 calibration build failed: ${resP45.problems.join("; ")}`);
assert.deepEqual(resP45.problems, []);
assert.equal(resP45.count, 5);
assert.deepEqual(
  resP45.pairs.map((p) => p.id),
  [
    "seedream-503cw-p45-ccd-vs-standard-digital",
    "seedream-openpbr-eyewear-coat-ar-vs-plain",
    "seedream-openpbr-wool-fuzz-vs-flat-knit",
    "seedream-studio-negative-fill-stripbox-vs-flat-softbox",
    "seedream-product-metal-ceramic-stone-ccd",
  ],
);
for (const pair of resP45.pairs) {
  assert.ok(pair.diff.prefix_chars + pair.diff.suffix_chars > 0, `${pair.id} shared baseline`);
  assert.ok(pair.diff.shared_ratio >= 0.45, `${pair.id} single-variable shared_ratio=${pair.diff.shared_ratio}`);
  const prefix = pair.control.text.slice(0, pair.diff.prefix_chars);
  const suffix = pair.diff.suffix_chars > 0 ? pair.control.text.slice(-pair.diff.suffix_chars) : "";
  assert.equal(prefix + pair.diff.control_span + suffix, pair.control.text, `${pair.id} control span reconstruction`);
  assert.equal(prefix + pair.diff.treatment_span + suffix, pair.treatment.text, `${pair.id} treatment span reconstruction`);
  for (const armName of ["control", "treatment"]) {
    const arm = pair[armName];
    assert.equal(arm.validation.ok, true, `${pair.id} ${armName} validation.ok`);
    assert.deepEqual(arm.validation.errors, [], `${pair.id} ${armName} zero errors`);
    assert.deepEqual(arm.validation.warnings, [], `${pair.id} ${armName} zero warnings`);
  }
}

console.log("calibration_pairs PASS: 6 core + 5 P45/material/lighting single-variable A/B pairs validated.");
