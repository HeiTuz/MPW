#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const KNOWN_HELPERS = [
  "read_refs",
  "find_tokens",
  "read_look",
  "draw_face_spec",
  "draw_portrait_options",
  "check_prompt",
  "lower_prompt",
];

const GRADING_SUBSTRING_RE = /fixtures\/behavioral|skill_behavior_cases|semantic_checks|reviews-selected\.json/g;

export function parseAgyStreamJson(stdout, durationMs) {
  const lines = (stdout || "").split(/\r?\n/).filter((line) => line.trim().startsWith("{"));
  let resultEvent = null;
  const readPaths = [];
  const commands = [];
  const toolNames = new Set();

  for (const line of lines) {
    let eventObj;
    try {
      eventObj = JSON.parse(line);
    } catch {
      continue;
    }
    if (eventObj.event === "step_update" && eventObj.step_update?.step_type === "tool" && eventObj.step_update?.state === "DONE") {
      if (typeof eventObj.step_update.tool_name === "string" && eventObj.step_update.tool_name) {
        toolNames.add(eventObj.step_update.tool_name);
      }
      const params = eventObj.step_update.tool_info?.parameters || {};
      if (typeof params.Path === "string") readPaths.push(params.Path);
      if (typeof params.CommandLine === "string") commands.push(params.CommandLine);
    } else if (eventObj.event === "result" && eventObj.result) {
      resultEvent = eventObj.result;
    }
  }

  const normalizedText = [...readPaths, ...commands].join("\n").replaceAll("\\", "/");
  const readSkill = /skills\/mpw\/SKILL\.md|\/mpw\/SKILL\.md/.test(normalizedText);

  const helperCalls = {};
  for (const helper of KNOWN_HELPERS) {
    const pattern = new RegExp(`\\b${helper}\\.mjs\\b`);
    helperCalls[helper] = commands.filter((cmd) => pattern.test(cmd)).length;
  }
  const helpersCalled = KNOWN_HELPERS.filter((helper) => helperCalls[helper] > 0);

  return {
    trace: {
      duration_ms: durationMs,
      status: resultEvent?.status ?? null,
      conversation_id: resultEvent?.conversation_id ?? null,
      read_skill: readSkill,
      read_refs_calls: helperCalls.read_refs,
      find_tokens_calls: helperCalls.find_tokens,
      read_look_calls: helperCalls.read_look,
      draw_face_spec_calls: helperCalls.draw_face_spec,
      draw_portrait_options_calls: helperCalls.draw_portrait_options,
      check_prompt_calls: helperCalls.check_prompt,
      lower_prompt_calls: helperCalls.lower_prompt,
      helpers_called: helpersCalled,
      tool_names: [...toolNames],
      usage: resultEvent?.usage ?? null,
      commands,
      read_paths: readPaths,
    },
    responseText: typeof resultEvent?.response === "string" ? resultEvent.response : "",
  };
}

function parseCliArgs(argv) {
  const [model, promptFile, outFile, cwd, timeoutArg] = argv;
  if (!model || !promptFile || !outFile || !cwd) {
    throw new Error("usage: live_eval_agy.mjs <model> <prompt_file> <out_file> <cwd> [timeout_seconds]");
  }
  const timeoutSeconds = timeoutArg === undefined ? 300 : Number(timeoutArg);
  if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1) {
    throw new Error("timeout_seconds must be a positive integer");
  }
  return { model, promptFile, outFile, cwd, timeoutSeconds };
}

function runAgy(argv) {
  const { model, promptFile, outFile, cwd, timeoutSeconds } = parseCliArgs(argv);
  const prompt = fs.readFileSync(promptFile, "utf8");
  const bin = process.env.MPW_AGY_BIN || "agy";
  const traceFile = process.env.MPW_EVAL_TRACE_FILE || null;

  const startedAt = Date.now();
  const res = spawnSync(
    bin,
    [
      "--model",
      model,
      "--dangerously-skip-permissions",
      "--print-timeout",
      `${timeoutSeconds}s`,
      "--output-format",
      "stream-json",
      "-p",
      prompt,
    ],
    {
      cwd,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: (timeoutSeconds + 5) * 1000,
      killSignal: "SIGKILL",
    },
  );
  const durationMs = Date.now() - startedAt;

  const { trace, responseText } = parseAgyStreamJson(res.stdout, durationMs);
  trace.model = model;
  trace.exit_code = res.status ?? null;
  trace.signal = res.signal ?? null;
  trace.error = res.error?.message ?? null;

  if (traceFile) {
    fs.mkdirSync(path.dirname(traceFile), { recursive: true });
    fs.writeFileSync(traceFile, `${JSON.stringify(trace, null, 2)}\n`);
  }

  // Never emit grading substrings, raw prompts, or tool commands to stdout/stderr.
  console.error(
    `live_eval_agy status=${trace.status ?? "null"} duration_ms=${durationMs} read_skill=${trace.read_skill} helpers=${trace.helpers_called.join(",") || "none"}`,
  );

  const timedOut = res.error?.code === "ETIMEDOUT" || Boolean(res.signal);
  if (res.error || timedOut || res.status !== 0 || trace.status !== "SUCCESS" || !responseText.trim()) {
    if (res.stderr) {
      console.error(res.stderr.slice(0, 1000).replace(GRADING_SUBSTRING_RE, "[redacted]"));
    }
    return res.status && res.status !== 0 ? res.status : 1;
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, responseText);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = runAgy(process.argv.slice(2));
  } catch (error) {
    console.error(`live_eval_agy: ${String(error?.message ?? error).replace(GRADING_SUBSTRING_RE, "[redacted]")}`);
    process.exitCode = 2;
  }
}
