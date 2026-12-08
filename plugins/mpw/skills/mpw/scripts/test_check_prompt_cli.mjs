#!/usr/bin/env node
// check_prompt.mjs takes the prompt file as a positional argument or as --file, and prints its usage on --help.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkText, parseFlags, runCli, sanitizePrompt } from "./check_prompt.mjs";

const checker = path.join(path.dirname(fileURLToPath(import.meta.url)), "check_prompt.mjs");
const run = (...args) => spawnSync(process.execPath, [checker, ...args], { encoding: "utf8" });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-check-cli-"));
try {
  const file = path.join(dir, "prompt.txt");
  fs.writeFileSync(file, "A natural-light photograph of a woman sitting on a park bench in the afternoon.\n");

  // --help: usage on stdout, exit 0, and it names the file argument, --file and the main options.
  const help = run("--help");
  assert.equal(help.status, 0, help.stderr);
  for (const word of ["usage: node scripts/check_prompt.mjs", "--file", "--profile", "--engine", "--manifest", "stdin"]) assert.ok(help.stdout.includes(word), `--help mentions ${word}`);
  assert.ok(help.stdout.split("\n").length <= 20, "usage fits one screen");
  assert.equal(run("-h").stdout, help.stdout);

  // --file <path> reads the same input as the positional path and gives the same result.
  const positional = run(file);
  const viaFile = run("--file", file);
  assert.equal(viaFile.status, positional.status, viaFile.stderr);
  assert.equal(viaFile.stdout, positional.stdout);
  assert.equal(JSON.parse(viaFile.stdout).mode, "text");
  assert.ok(!/input\/flag/.test(viaFile.stdout), "--file is not an unknown option");

  // One input only: both spellings together, or --file with no value, are flag errors; a missing file is unreadable, not a crash.
  assert.match(run(file, "--file", file).stdout, /input\/flag/);
  assert.ok(parseFlags(["--file"]).errors.length > 0);
  assert.deepEqual(parseFlags(["--file", file, "--profile", "assembled"]).errors, []);
  assert.equal(parseFlags(["--file", file]).options.input, file);
  assert.match(run("--file", path.join(dir, "missing.txt")).stdout, /input\/unreadable/);

  // --sanitize and --print-sanitized perform meaning-preserving mechanical cleanup without affecting non-sanitized runs.
  const dirty = "\uFEFFmasterpiece, best quality, A studio photograph of a ceramic cup shot at f/1。4 with (warm studio light:1.3)  --ar 3:4 --v 6\r\nAspect ratio: 3:4.\r\n";
  const cleaned = sanitizePrompt(dirty, { engine: "gpt-image", surface: "s2" });
  assert.equal(cleaned.changed, true);
  assert.ok(cleaned.applied_fixes.includes("strip_bom"));
  assert.ok(cleaned.applied_fixes.includes("fix_ideographic_decimal"));
  assert.ok(cleaned.applied_fixes.includes("strip_weighting_syntax"));
  assert.ok(cleaned.applied_fixes.includes("strip_midjourney_flags"));
  assert.ok(cleaned.applied_fixes.includes("strip_quality_tag_soup"));
  assert.ok(cleaned.applied_fixes.includes("strip_standalone_ratio_tail"));
  assert.match(cleaned.prompt, /f\/1\.4/u);
  assert.doesNotMatch(cleaned.prompt, /masterpiece|--ar|\(warm|Aspect ratio/iu);

  const dirtyFile = path.join(dir, "dirty-seedream.txt");
  fs.writeFileSync(
    dirtyFile,
    "A natural daylight portrait photograph of a ceramic mug on a wooden table.\n## Light\n창가 빛 — Soft window daylight wraps across the glazed rim at f/2。8.\n## Optics\n선예도 — Crisp natural focus across the ceramic handle --ar 4:5\n",
  );
  const sanJsonRun = run("--file", dirtyFile, "--engine", "seedream", "--sanitize");
  assert.equal(sanJsonRun.status, 0, sanJsonRun.stdout + sanJsonRun.stderr);
  const sanJson = JSON.parse(sanJsonRun.stdout);
  assert.equal(sanJson.ok, true);
  assert.ok(sanJson.applied_fixes.includes("flatten_single_paragraph"));
  assert.ok(!sanJson.sanitized_prompt.includes("\n"), "Seedream sanitized prompt is a single paragraph");
  assert.match(sanJson.sanitized_prompt, /f\/2\.8/u);

  const printSanRun = run("--file", dirtyFile, "--engine", "seedream", "--print-sanitized");
  assert.equal(printSanRun.status, 0, printSanRun.stderr);
  assert.equal(printSanRun.stdout.trim(), sanJson.sanitized_prompt);
  assert.ok(parseFlags(["--sanitize", "--manifest", file]).errors.length > 0);

  // Quoted spans ("...", “...”, ‘...’, 「...」, 『...』) are masked verbatim during sanitizePrompt (AGENTS.md Hardline #2).
  for (const quoted of [
    '"3。5"',
    '"(Best Quality: 1.5)"',
    '"--ar 16:9 --v 6"',
    '"Hello   World"',
    '“3。5”',
    '‘(Best Quality: 1.5)’',
    '「--ar 16:9 --v 6」',
    '『Hello   World』',
  ]) {
    const cleanWithQuote = `A storefront sign reads ${quoted} in crisp white lettering that is legible and appears once.`;
    const untouched = sanitizePrompt(cleanWithQuote, { engine: "gpt-image", surface: "s2" });
    assert.equal(untouched.prompt, cleanWithQuote, `quote-only prompt altered ${quoted}`);
    assert.equal(untouched.changed, false, `quote-only prompt reported changed on ${quoted}`);
    assert.deepEqual(untouched.applied_fixes, []);

    const mixedDirty = `masterpiece, A storefront sign reads ${quoted} shot at f/2。8  with (soft light:1.4) --ar 4:5 --v 6`;
    const mixedClean = sanitizePrompt(mixedDirty, { engine: "gpt-image", surface: "s2" });
    assert.equal(mixedClean.changed, true);
    assert.ok(mixedClean.prompt.includes(quoted), `quoted span ${quoted} was mutated inside dirty prompt: ${mixedClean.prompt}`);
    assert.match(mixedClean.prompt, /f\/2\.8/u);
    assert.doesNotMatch(mixedClean.prompt.replace(quoted, ""), /masterpiece|\(soft light:1\.4\)|--ar 4:5/iu);
  }

  // COH_MM_RE camera-format nouns (35mm SLR / DSLR / rangefinder / compact / TLR / half-frame) do not trigger false-positive coherence/focal with an 85mm lens.
  for (const bodyFormat of ["35mm SLR", "35mm DSLR", "35mm rangefinder", "35mm compact", "35mm half-frame", "35mm single-lens reflex"]) {
    const res = checkText(`A street portrait shot on a ${bodyFormat} with an 85mm lens in afternoon shade.`);
    assert.equal(
      res.warnings.some((w) => w.code === "coherence/focal"),
      false,
      `${bodyFormat} + 85mm lens must not emit coherence/focal`,
    );
  }
  const realFocalConflict = checkText("A street portrait shot with a 35mm lens and an 85mm lens in afternoon shade.");
  assert.equal(realFocalConflict.warnings.some((w) => w.code === "coherence/focal"), true);

  // In-process runCli returns numeric exit code 0 / 1 without calling process.exit().
  let captured = "";
  const io = { stdout: { write: (chunk) => { captured += chunk; } } };
  const okCode = await runCli(["--file", file], io);
  assert.equal(okCode, 0);
  assert.equal(JSON.parse(captured).ok, true);
  captured = "";
  const errCode = await runCli(["--unknown-flag"], io);
  assert.equal(errCode, 1);
  assert.match(captured, /input\/flag/);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log("check_prompt: --help prints the usage; --file reads the same input as the positional file");
