// The evaluator holds the cases. A writer receives one request and can call only these MPW readers.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const helpers = ["read_refs", "read_look", "find_tokens", "draw_portrait_options", "check_prompt"];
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
  for (const name of helpers) copy(path.join(source, "scripts", name + ".mjs"), path.join(dest, "scripts", name + ".mjs"));
  return hash.digest("hex");
}

export function runWriterTool(skill, input) {
  if (!input || !helpers.includes(input.helper) || !Array.isArray(input.args) ||
      input.args.some(arg => typeof arg !== "string") || typeof (input.stdin ?? "") !== "string") return "Invalid MPW helper or arguments";
  const dir = fs.realpathSync(skill);
  // An optional source prompt is model-authored data, private to this one invocation.
  if (input.source !== undefined && (input.helper !== "check_prompt" || typeof input.source !== "string")) return "Invalid source prompt";
  const scratch = input.source === undefined ? null : fs.mkdtempSync(path.join(os.tmpdir(), "mpw-writer-source-"));
  try {
    const source = scratch && path.join(scratch, "source.txt");
    if (source) fs.writeFileSync(source, input.source);
    const result = spawnSync(process.execPath, [permission, "--allow-fs-read=" + dir,
      ...(source ? ["--allow-fs-read=" + source] : []), path.join(dir, "scripts", input.helper + ".mjs"),
      ...input.args, ...(source ? ["--source", source] : [])], {
      cwd: dir, env: {}, input: input.stdin ?? "", encoding: "utf8", timeout: 20000, maxBuffer: 4 * 1024 * 1024,
    });
    if (result.error) return "MPW helper failed";
    const output = result.stdout + result.stderr;
    if (Buffer.byteLength(output) > 128000) return "Output exceeds tool capacity. Read the required section or a bundle part.";
    return output;
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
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
  const messages = [
    { role: "system", content: fs.readFileSync(path.join(skill, "SKILL.md"), "utf8") + "\n현재 셸 명령은 mpw 도구로 실행한다. helper에는 스크립트 이름만, args에는 해당 인자만 넣는다. 최종 답변은 사용자가 요청한 형식으로 전달한다." },
    { role: "user", content: fs.readFileSync(promptFile, "utf8") },
  ];
  const headers = { "Content-Type": "application/json" };
  if (process.env.MPW_EVAL_API_KEY) headers.Authorization = "Bearer " + process.env.MPW_EVAL_API_KEY;
  for (let turn = 0; turn < 64; turn++) {
    const result = await complete(new URL("chat/completions", base), headers,
      JSON.stringify({ model, messages, tools: [tool], stream: false }));
    if (!turn) console.error("writer model:", result.model ?? model);
    const reply = result.choices?.[0];
    if (!reply || reply.finish_reason === "length") throw new Error("incomplete writer response");
    const message = reply.message;
    if (!message?.tool_calls?.length) {
      if (typeof message?.content !== "string" || !message.content.trim()) throw new Error("empty writer response");
      fs.writeFileSync(responseFile, message.content);
      return;
    }
    messages.push(message);
    for (const call of message.tool_calls) {
      let value = "Unknown tool or invalid JSON";
      if (call.function?.name === "mpw") {
        let args;
        try { args = JSON.parse(call.function.arguments); } catch { /* return validation error to writer */ }
        if (args) {
          value = runWriterTool(skill, args);
          console.error("writer tool:", helpers.includes(args.helper) ? args.helper : "unavailable");
        }
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: value });
    }
  }
  throw new Error("writer exhausted tool turns");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeResponse(...process.argv.slice(2)).catch(err => { console.error(err.message); process.exitCode = 1; });
}
