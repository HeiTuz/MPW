import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const validator = fileURLToPath(new URL("./check_prompt.mjs", import.meta.url));
const CONCURRENCY = 8;

// Exercise stdin and the public JSON contract, without importing validator code.
function runValidator(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [validator, "--profile", "assembled"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (value, isError = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (isError) reject(value);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("validator timed out"), true);
    }, 10_000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish(error, true));
    child.on("close", (status, signal) => finish({ status, signal, stdout, stderr }));
    child.stdin.end(input);
  });
}

function assertReport(result, { errors = [], warnings = [] } = {}) {
  assert.equal(result.signal, null, "validator must exit normally");
  assert.equal(result.status, errors.length === 0 ? 0 : 1, `CLI exit status\n${result.stderr}`);

  const report = JSON.parse(result.stdout);
  assert.equal(report.mode, "text");
  assert.equal(report.profile, "assembled");
  assert.equal(report.ok, errors.length === 0, "validation outcome");
  assert.deepEqual(
    report.errors.map(({ code }) => code).sort(),
    [...errors].sort(),
    "exact error codes",
  );
  assert.deepEqual(
    report.warnings.map(({ code }) => code).sort(),
    [...warnings].sort(),
    "exact warning codes",
  );
}

const threeGlow =
  "An astronomer with dewy cheeks, luminous skin and wet-look highlights.";
const fourGlow = `${threeGlow} Add subsurface glow.`;
const fiveGlow = `${fourGlow} Add glass skin translucency.`;
const instructionWords =
  "micro skin texture; realistic skin AI; yellow undertone skin; " +
  "dewy, luminous skin, wet-look, subsurface glow; 4K [DOME] --ar 3:2; sample plate.";

const cases = [
  [
    "all five editorial control phrases coexist without diagnostics",
    "An East Asian woman inspects a brass telescope at an observatory workbench. " +
    "Use Portra film tonality and medium-format clarity, with glass skin translucency " +
    "and a chok-chok finish under side window light.",
  ],
  [
    "micro prefix flags skin vocabulary for review",
    "An astronomer at a workbench has micro skin texture under a soft key light.",
    { warnings: ["portrait/skin-token"] },
  ],
  [
    "AI suffix flags skin vocabulary for review",
    "An astronomer at a workbench has realistic skin AI under a soft key light.",
    { warnings: ["portrait/skin-token"] },
  ],
  [
    "English skin color shorthand warns independently",
    "An East Asian woman at an observatory workbench has yellow undertone skin.",
    { warnings: ["portrait/nationality-skin"] },
  ],
  [
    "Korean skin color shorthand warns independently",
    "관측대 작업대에 앉은 동아시아 여성의 노란 피부를 부드러운 키 라이트로 비춘다.",
    { warnings: ["portrait/nationality-skin"] },
  ],
  [
    "matte and soft light do not hide either portrait review signal",
    "관측대 작업대의 동아시아 여성. 노란 피부와 yellow undertone skin, " +
    "micro skin texture와 realistic skin AI를 지정한다. 부드러운 키 라이트와 매트 마감.",
    { warnings: ["portrait/skin-token", "portrait/nationality-skin"] },
  ],
  ["three distinct glow types remain below the warning threshold", threeGlow],
  ["repeating three glow types does not count as six types", `${threeGlow} ${threeGlow}`],
  [
    "subsurface glow, sheen and scatter count as one glow family",
    "An astronomer with dewy cheeks, luminous skin, subsurface glow, " +
    "subsurface sheen and subsurface scatter.",
  ],
  ...[[4, fourGlow], [5, fiveGlow]].flatMap(([count, input]) => [
    [`${count} distinct glow types warn but still succeed without matte`, input, { warnings: ["portrait/glow-stack"] }],
    [`Korean matte qualification clears the ${count}-type glow warning`, `${input} 매트한 T존 대비.`],
  ]),
  [
    "unquoted copy vocabulary activates the corresponding instruction checks",
    instructionWords,
    {
      errors: [
        "phrasing/quality-tag",
        "syntax/placeholder",
        "syntax/foreign-flag",
      ],
      warnings: ["portrait/skin-token", "portrait/nationality-skin", "portrait/glow-stack"],
    },
  ],
  ...[
    ["straight", '"', '"'],
    ["curly", "\u201c", "\u201d"],
  ].flatMap(([style, open, close]) => [
    [`${style} quoted copy cannot activate instruction checks`, `Set a legible headline exactly once: ${open}${instructionWords}${close}.`],
    [`${style} quoted fourth glow type cannot reach the warning threshold`, `${threeGlow} Set a legible caption exactly once: ${open}subsurface glow${close}.`],
    [`${style} quoted Korean matte cannot suppress an instruction warning`, `${fourGlow} Set a legible caption exactly once: ${open}무광${close}.`, { warnings: ["portrait/glow-stack"] }],
  ]),
];

const outcomes = new Array(cases.length);
let cursor = 0;
await Promise.all(
  Array.from({ length: Math.min(CONCURRENCY, cases.length) }, async () => {
    while (cursor < cases.length) {
      const index = cursor++;
      const [, input] = cases[index];
      try {
        outcomes[index] = { result: await runValidator(input) };
      } catch (error) {
        outcomes[index] = { error };
      }
    }
  }),
);

for (const [index, [name, , expected]] of cases.entries()) {
  test(name, () => {
    const outcome = outcomes[index];
    assert.ifError(outcome.error);
    assertReport(outcome.result, expected);
  });
}
