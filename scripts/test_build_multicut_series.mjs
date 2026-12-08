#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildMulticutSeries } from "./build_multicut_series.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = path.join(root, "scripts", "build_multicut_series.mjs");
const checkScriptPath = path.join(root, "scripts", "check_prompt.mjs");

// 1. Single colorway across all 5 supported engines
for (const engine of ["gpt-image", "seedream", "nano-banana", "flux", "midjourney"]) {
  const res = buildMulticutSeries({
    engine,
    product: "beveled square acetate eyeglasses",
    construction: "6mm thick square front rim, keyhole bridge, five-barrel brushed steel hinges, straight temples, and no external logos",
    materials: "hand-polished clear-coat acetate over deep pigment, anti-reflective optical glass lenses, brushed stainless-steel hinge hardware",
    colorways: ["polished black"],
    cuts: ["front", "three-quarter", "detail:five-barrel brushed steel hinge and beveled acetate brow bar", "context"],
    staging: engine === "seedream" ? "neutral-studio" : "white",
    contactShadow: true,
  });

  assert.equal(res.ok, true, `${engine}: manifest ok (${JSON.stringify(res.manifest_validation)})`);
  assert.equal(res.count, 4);
  assert.equal(res.manifest_validation.summary.total, 4);
  assert.equal(res.manifest_validation.summary.failed, 0);
  for (const row of res.manifest_validation.rows) {
    assert.deepEqual(row.errors, [], `${engine} ${row.id} errors`);
    assert.deepEqual(row.warnings, [], `${engine} ${row.id} warnings`);
  }
  assert.match(res.rows[0].prompt, /do not compose a collage,\s*multi-panel grid/iu);
  assert.match(res.rows[0].prompt, /ignoring any other colors that appear in the reference set/iu);
  assert.match(res.rows[2].prompt, /PDP scale/iu);
  assert.doesNotMatch(res.rows[0].prompt, /NOT_RUN|qc_checks|delivery_label/iu, "execution handoff stays out of prompt text");
  assert.equal(res.rows[2].execution_handoff.separate_image, true);
}

// 2. Multi-colorway distribution + construction lock excluding color
const multi = buildMulticutSeries({
  engine: "gpt-image",
  product: "structured full-grain leather crossbody bag",
  construction: "rectangular gusseted body, magnetic flap closure, twin saddle-stitched edge seams, brushed brass buckle, and detachable strap",
  colorways: ["espresso brown", "matte black", "warm cognac"],
  coverAllColors: true,
  count: 4,
});
assert.equal(multi.ok, true);
assert.equal(multi.count, 4);
assert.deepEqual(
  multi.rows.map((r) => r.colorway),
  ["espresso brown", "matte black", "warm cognac", "espresso brown"],
);
assert.match(multi.rows[0].prompt, /excluding color/iu);

// 3. Conflict rules: colorway coverage vs count, and HEX colorway rejection
assert.throws(
  () =>
    buildMulticutSeries({
      product: "leather cardholder",
      construction: "four card slots and center pocket",
      colorways: ["black", "tan", "olive"],
      coverAllColors: true,
      count: 2,
    }),
  /Colorway coverage conflict/u,
);

assert.throws(
  () =>
    buildMulticutSeries({
      product: "ceramic mug",
      construction: "cylindrical body with D-handle",
      colorways: ["stone white #F5F5F0"],
    }),
  /HEX code/u,
);

// 4. CLI output verified directly against check_prompt.mjs --manifest
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-multicut-"));
const manifestFile = path.join(tmpDir, "series.jsonl");
try {
  const cli = spawnSync(
    process.execPath,
    [
      scriptPath,
      "--product",
      "glazed stoneware pour-over dripper",
      "--construction",
      "conical 60-degree ribbed interior walls, wide circular base flange, and single ergonomic side loop handle",
      "--colorways",
      "matteoat,stone white",
      "--cover-all-colors",
      "--cuts",
      "front,three-quarter,detail:interior spiral ribs and vitrified glaze rim",
      "--out",
      manifestFile,
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.ok(fs.existsSync(manifestFile));

  const checkCli = spawnSync(
    process.execPath,
    [checkScriptPath, "--manifest", manifestFile, "--engine", "gpt-image"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(checkCli.status, 0, checkCli.stdout + checkCli.stderr);
  const checkedJson = JSON.parse(checkCli.stdout);
  assert.equal(checkedJson.ok, true);
  assert.equal(checkedJson.summary.total, 3);
  assert.equal(checkedJson.summary.passed, 3);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

const helpCli = spawnSync(process.execPath, [scriptPath, "--help"], { cwd: root, encoding: "utf8" });
assert.equal(helpCli.status, 0);
assert.match(helpCli.stdout, /--product/u);

console.log("test_build_multicut_series PASS: 5 engines, multi-colorway locks, PDP detail rules, conflict guards, and manifest CLI verified.");
