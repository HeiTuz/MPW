// The evaluator holds the cases. A writer receives one request and can call only these MPW readers.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const helpers = ["read_refs", "read_look", "find_tokens", "draw_portrait_options", "check_prompt"];
const helperDeps = ["body_spec"];
const permission = process.allowedNodeEnvironmentFlags.has("--permission") ? "--permission" : "--experimental-permission";

export function stageWriterSkill(source, dest) {
  if (!process.allowedNodeEnvironmentFlags.has(permission)) throw new Error("isolated live evaluation requires Node with filesystem permissions");
  const hash = crypto.createHash("sha256");
  const copy = (from, to) => {
    const stat = fs.lstatSync(from);
    if (stat.isSymbolicLink()) throw new Error("symlink in writer skill");
    if (stat.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from).sort()) copy(path.join(from, name), path.join(to, name));
    } else if (stat.isFile()) {
      const bytes = fs.readFileSync(from);
      hash.update(JSON.stringify([path.relative(dest, to), bytes.length])).update(bytes);
      fs.writeFileSync(to, bytes);
    } else throw new Error("unexpected writer skill file");
  };
  fs.mkdirSync(path.join(dest, "scripts"), { recursive: true });
  copy(path.join(source, "SKILL.md"), path.join(dest, "SKILL.md"));
  copy(path.join(source, "references"), path.join(dest, "references"));
  for (const [directory, suffix] of [["examples", ".prompt.txt"], ["contracts/v1", ".schema.json"]]) {
    const target = path.join(dest, directory);
    fs.mkdirSync(target, { recursive: true });
    for (const name of fs.readdirSync(path.join(source, directory)).sort().filter(name => name.endsWith(suffix))) {
      copy(path.join(source, directory, name), path.join(target, name));
    }
  }
  for (const name of [...helpers, ...helperDeps]) copy(path.join(source, "scripts", name + ".mjs"), path.join(dest, "scripts", name + ".mjs"));
  return hash.digest("hex");
}

const READ_HELPERS = new Set(["read_refs", "read_look", "find_tokens", "draw_portrait_options"]);

function summarizeCheckPromptOutput(rawStdout, exitCode) {
  try {
    const parsed = JSON.parse(rawStdout);
    if (parsed && typeof parsed.ok === "boolean") {
      return {
        ok: parsed.ok,
        exit_code: exitCode ?? null,
        error_codes: Array.isArray(parsed.errors) ? parsed.errors.map(e => e.code).filter(Boolean) : [],
        warning_codes: Array.isArray(parsed.warnings) ? parsed.warnings.map(w => w.code).filter(Boolean) : [],
      };
    }
  } catch { /* non-JSON output */ }
  return null;
}

export function runWriterToolDetailed(skill, input) {
  const startedAt = Date.now();
  const helper = typeof input?.helper === "string" ? input.helper : null;
  const args = Array.isArray(input?.args) ? input.args : null;
  if (!input || !helpers.includes(input.helper) || !Array.isArray(input.args) ||
      input.args.some(arg => typeof arg !== "string") || typeof (input.stdin ?? "") !== "string") {
    const output = "Invalid MPW helper or arguments";
    return { output, helper, args, exitCode: null, error: "invalid_input", outputBytes: Buffer.byteLength(output), truncated: false, durationMs: Date.now() - startedAt, checkPrompt: null };
  }
  const dir = fs.realpathSync(skill);
  // An optional source prompt is model-authored data, private to this one invocation.
  if (input.source !== undefined && (input.helper !== "check_prompt" || typeof input.source !== "string")) {
    const output = "Invalid source prompt";
    return { output, helper, args, exitCode: null, error: "invalid_source", outputBytes: Buffer.byteLength(output), truncated: false, durationMs: Date.now() - startedAt, checkPrompt: null };
  }
  const scratch = input.source === undefined ? null : fs.mkdtempSync(path.join(os.tmpdir(), "mpw-writer-source-"));
  try {
    const source = scratch && path.join(scratch, "source.txt");
    if (source) fs.writeFileSync(source, input.source);
    const result = spawnSync(process.execPath, [permission, "--allow-fs-read=" + dir,
      ...(source ? ["--allow-fs-read=" + source] : []), path.join(dir, "scripts", input.helper + ".mjs"),
      ...input.args, ...(source ? ["--source", source] : [])], {
      cwd: dir, env: {}, input: input.stdin ?? "", encoding: "utf8", timeout: 20000, maxBuffer: 4 * 1024 * 1024,
    });
    const durationMs = Date.now() - startedAt;
    if (result.error) {
      const output = "MPW helper failed";
      return { output, helper, args, exitCode: result.status ?? null, error: result.error.code ?? result.error.message, outputBytes: Buffer.byteLength(output), truncated: false, durationMs, checkPrompt: null };
    }
    const rawOutput = result.stdout + result.stderr;
    const rawBytes = Buffer.byteLength(rawOutput);
    const checkPrompt = input.helper === "check_prompt" ? summarizeCheckPromptOutput(result.stdout, result.status) : null;
    if (rawBytes > 128000) {
      const output = "Output exceeds tool capacity. Read the required section or a bundle part.";
      return { output, helper, args, exitCode: result.status ?? null, error: "output_exceeds_capacity", outputBytes: rawBytes, truncated: true, durationMs, checkPrompt };
    }
    return { output: rawOutput, helper, args, exitCode: result.status ?? null, error: null, outputBytes: rawBytes, truncated: false, durationMs, checkPrompt };
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export function runWriterTool(skill, input) {
  return runWriterToolDetailed(skill, input).output;
}

const tool = { type: "function", function: {
  name: "mpw", description: "Run a packaged MPW helper. Pass arguments as an array without node, script name or shell syntax. For check_prompt, supply the candidate as stdin and optionally the source layer prompt as source.",
  parameters: { type: "object", properties: { helper: { type: "string", enum: helpers }, args: { type: "array", items: { type: "string" } }, stdin: { type: "string" }, source: { type: "string" } }, required: ["helper", "args"], additionalProperties: false },
} };

async function complete(endpoint, headers, body) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(endpoint, { method: "POST", headers, redirect: "error", body });
    if (response.ok) return response.json();
    await response.body?.cancel();
    if (attempt >= 2 || ![429, 502, 503, 504].includes(response.status)) throw new Error("writer HTTP " + response.status);
    const delay = Number(response.headers.get("Retry-After")) || 2 ** attempt;
    console.error("writer retry:", response.status);
    await new Promise(resolve => setTimeout(resolve, Math.min(30, Math.max(1, delay)) * 1000));
  }
}

async function writeResponse(model, skill, promptFile, responseFile) {
  const base = new URL(process.env.MPW_EVAL_BASE_URL ?? "http://127.0.0.1:10100/v1/");
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))) throw new Error("evaluation endpoint must use HTTPS or loopback HTTP");
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const traceFile = process.env.MPW_EVAL_TRACE_FILE || null;
  const startedAt = Date.now();
  const helperCounts = Object.fromEntries(helpers.map(name => [name, 0]));
  const toolTrace = [];
  const checkPromptInvocations = [];
  let resolvedModel = model;
  let llmTurns = 0;
  let readTurns = 0;
  let readRefsCalls = 0;
  let readRefsBytes = 0;
  let totalToolBytes = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let succeeded = false;
  let errorMessage = null;

  const messages = [
    { role: "system", content: fs.readFileSync(path.join(skill, "SKILL.md"), "utf8") + "\n현재 셸 명령은 mpw 도구로 실행한다. helper에는 스크립트 이름만, args에는 해당 인자만 넣는다. 최종 답변은 사용자가 요청한 형식으로 전달한다." },
    { role: "user", content: fs.readFileSync(promptFile, "utf8") },
  ];
  const headers = { "Content-Type": "application/json" };
  if (process.env.MPW_EVAL_API_KEY) headers.Authorization = "Bearer " + process.env.MPW_EVAL_API_KEY;
  try {
    for (let turn = 0; turn < 64; turn++) {
      const result = await complete(new URL("chat/completions", base), headers,
        JSON.stringify({ model, messages, tools: [tool], stream: false }));
      llmTurns += 1;
      if (!turn) {
        resolvedModel = result.model ?? model;
        console.error("writer model:", resolvedModel);
      }
      if (result.usage) {
        if (typeof result.usage.prompt_tokens === "number") promptTokens += result.usage.prompt_tokens;
        if (typeof result.usage.completion_tokens === "number") completionTokens += result.usage.completion_tokens;
        if (typeof result.usage.total_tokens === "number") totalTokens += result.usage.total_tokens;
      }
      const reply = result.choices?.[0];
      if (!reply || reply.finish_reason === "length") throw new Error("incomplete writer response");
      const message = reply.message;
      if (!message?.tool_calls?.length) {
        if (typeof message?.content !== "string" || !message.content.trim()) throw new Error("empty writer response");
        fs.writeFileSync(responseFile, message.content);
        succeeded = true;
        return;
      }
      messages.push(message);
      let turnHasRead = false;
      for (const call of message.tool_calls) {
        let value = "Unknown tool or invalid JSON";
        const toolName = call.function?.name ?? null;
        if (toolName === "mpw") {
          let args;
          try { args = JSON.parse(call.function.arguments); } catch { /* return validation error to writer */ }
          if (args) {
            const detail = runWriterToolDetailed(skill, args);
            value = detail.output;
            const validHelper = helpers.includes(args.helper);
            console.error("writer tool:", validHelper ? args.helper : "unavailable");
            if (validHelper) helperCounts[args.helper] += 1;
            if (READ_HELPERS.has(args.helper)) turnHasRead = true;
            if (args.helper === "read_refs") {
              readRefsCalls += 1;
              readRefsBytes += detail.outputBytes;
            }
            totalToolBytes += detail.outputBytes;
            const entry = {
              turn,
              tool_name: toolName,
              helper: detail.helper,
              args: detail.args,
              exit_code: detail.exitCode,
              output_bytes: detail.outputBytes,
              truncated: detail.truncated,
              duration_ms: detail.durationMs,
              error: detail.error,
              check_prompt: detail.checkPrompt,
            };
            toolTrace.push(entry);
            if (args.helper === "check_prompt") {
              checkPromptInvocations.push({
                turn,
                args: detail.args,
                exit_code: detail.exitCode,
                ok: detail.checkPrompt?.ok ?? null,
                error_codes: detail.checkPrompt?.error_codes ?? [],
                warning_codes: detail.checkPrompt?.warning_codes ?? [],
                error: detail.error,
              });
            }
          } else {
            toolTrace.push({ turn, tool_name: toolName, helper: null, args: null, exit_code: null, output_bytes: 0, truncated: false, duration_ms: 0, error: "invalid_json", check_prompt: null });
          }
        } else {
          toolTrace.push({ turn, tool_name: toolName, helper: null, args: null, exit_code: null, output_bytes: 0, truncated: false, duration_ms: 0, error: "unknown_tool", check_prompt: null });
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: value });
      }
      if (turnHasRead) readTurns += 1;
    }
    throw new Error("writer exhausted tool turns");
  } catch (err) {
    errorMessage = err?.message ?? String(err);
    throw err;
  } finally {
    if (traceFile) {
      const lastCheck = checkPromptInvocations.at(-1) ?? null;
      const trace = {
        model: resolvedModel,
        requested_model: model,
        ok: succeeded,
        error: errorMessage,
        wall_ms: Date.now() - startedAt,
        llm_turns: llmTurns,
        read_turns: readTurns,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: totalTokens,
        helper_counts: helperCounts,
        read_refs_calls: readRefsCalls,
        read_refs_bytes: readRefsBytes,
        total_tool_bytes: totalToolBytes,
        check_prompt_calls: checkPromptInvocations.length,
        check_prompt_invocations: checkPromptInvocations,
        check_prompt_last_ok: lastCheck?.ok ?? null,
        check_prompt_last_warnings: lastCheck?.warning_codes ?? [],
        tool_trace: toolTrace,
      };
      fs.mkdirSync(path.dirname(traceFile), { recursive: true });
      fs.writeFileSync(traceFile, `${JSON.stringify(trace, null, 2)}\n`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeResponse(...process.argv.slice(2)).catch(err => { console.error(err.message); process.exitCode = 1; });
}
