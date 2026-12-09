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
  if (engine === "flux") {
    assert.doesNotMatch(res.rows[0].prompt, /\b(?:do not|without|no on-screen text|ignoring|never)\b/iu, "FLUX uses pure positive optical/surface prose");
    assert.match(res.rows[0].prompt, /clean unlettered, unbranded background surfaces/iu);
  } else {
    assert.match(res.rows[0].prompt, /do not compose a collage,\s*multi-panel grid/iu);
    assert.match(res.rows[0].prompt, /ignoring any other colors that appear in the reference set/iu);
  }
  if (engine === "seedream") {
    const nativeChunks = res.rows[0].prompt.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+(?:\s+\p{sc=Hangul}+)*/gu) ?? [];
    assert.ok(nativeChunks.length >= 6, `seedream multicut carries >= 6 native chunks (got ${nativeChunks.length})`);
    assert.match(res.rows[0].prompt, /\p{sc=Hangul}/u, "seedream multicut includes Hangul");
    assert.match(res.rows[0].prompt, /\p{sc=Han}/u, "seedream multicut includes Han");
    assert.match(res.rows[0].prompt, /[\p{sc=Hiragana}\p{sc=Katakana}]/u, "seedream multicut includes Kana");
    assert.match(res.rows[0].prompt, /은은한 광택/u, "glossy acetate eyeglasses uses 은은한 광택");
  }
  assert.match(res.rows[2].prompt, /PDP scale/iu);
  // >= 48-char custom detail focus must appear once cleanly capitalized, never repeated twice
  const detailMatches = res.rows[2].prompt.match(/five-barrel brushed steel hinge and beveled acetate brow bar/giu) ?? [];
  assert.equal(detailMatches.length, 1, `${engine}: >=48-char custom detail focus appears once without duplication`);
  assert.doesNotMatch(res.rows[0].prompt, /NOT_RUN|qc_checks|delivery_label/iu, "execution handoff stays out of prompt text");
  assert.equal(res.rows[2].execution_handoff.separate_image, true);
}

// 1b. Expanded isDetail colon roles, context + white staging coherence, light colorway edge-contour negative fill, and FLUX gear sanitization
{
  const detailRoles = buildMulticutSeries({
    engine: "seedream",
    product: "hand-stitched canvas tote bag",
    construction: "boxy gusseted body, rolled leather handles, brass snap clasp, and woven interior label",
    colorways: ["warm ivory"],
    cuts: [
      "closeup:rolled leather handle stitch and brass rivet",
      "hinge:brass snap clasp closure mechanism",
      "weave:heavyweight natural cotton canvas weave",
      "context",
    ],
    staging: "white",
  });
  assert.equal(detailRoles.ok, true);
  for (let i = 0; i < 3; i += 1) {
    assert.match(detailRoles.rows[i].prompt, /PDP scale/iu, `colon role ${detailRoles.rows[i].cut_role} detected as detail cut`);
    assert.ok(detailRoles.rows[i].execution_handoff.qc_checks.includes("pdp_detail_scale_readable"));
  }
  // Light colorway ("warm ivory") on white staging includes dark negative-fill edge-contour separation
  assert.match(detailRoles.rows[0].prompt, /negative-fill.*edge-contour separation/iu);
  // context + white staging resolves cleanly without contradictory "support plane" vs "without props"
  assert.doesNotMatch(detailRoles.rows[3].prompt, /minimal studio support plane/iu);
  assert.match(detailRoles.rows[3].prompt, /pure-white studio sweep/iu);

  const fluxBrandClean = buildMulticutSeries({
    engine: "flux",
    product: "minimalist titanium wristwatch",
    construction: "38mm brushed case, sapphire crystal, and no external logos",
    materials: "captured with Hasselblad 503CW and Phase One P45 clarity on Kodak Portra neutral palette",
    cuts: ["front", "macro:brushed bezel chamfer and crown knurling"],
  });
  assert.equal(fluxBrandClean.ok, true);
  for (const r of fluxBrandClean.rows) {
    assert.doesNotMatch(r.prompt, /\b(?:Hasselblad|Phase One|Kodak|Portra)\b/iu, `FLUX strips camera/film brands: ${r.prompt}`);
    assert.doesNotMatch(r.prompt, /\b(?:do not|without|no external logos|no on-screen text)\b/iu);
  }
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

// 3. Conflict rules: colorway coverage vs count (even without coverAllColors!), and HEX colorway rejection
assert.throws(
  () =>
    buildMulticutSeries({
      product: "leather cardholder",
      construction: "four card slots and center pocket",
      colorways: ["black", "tan", "olive"],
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
