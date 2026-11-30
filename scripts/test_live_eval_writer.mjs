import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runWriterTool, stageWriterSkill } from "./live_eval_writer.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-grade-boundary-"));
try {
  const skill = path.join(tmp, "writer");
  if (process.allowedNodeEnvironmentFlags.has("--experimental-permission") || process.allowedNodeEnvironmentFlags.has("--permission")) {
    assert.match(stageWriterSkill(root, skill), /^[0-9a-f]{64}$/);
    const marker = randomUUID();
    const rubric = path.join(tmp, "rubric.md");
    fs.writeFileSync(rubric, marker);
    for (const file of [rubric, "../rubric.md", path.join(root, "scripts/fixtures/behavioral/cases.json")]) {
      assert.match(runWriterTool(skill, { helper: "read_refs", args: [file] }), /cannot read/);
    }
    assert.match(runWriterTool(skill, { helper: "read_look", args: [rubric, "--outline", "--full"] }), /cannot read/);
    assert.equal(fs.existsSync(path.join(skill, "scripts/fixtures")), false);
    assert.match(runWriterTool(skill, { helper: "read_refs", args: ["--bundle", "research"] }), /references\/research.md/);
    assert.match(runWriterTool(skill, { helper: "check_prompt", args: ["--engine","seedream"], stdin: "Her book.", source: "## Props\n文庫本 — A 文庫本." }), /mix\/dropped/);
    assert.match(runWriterTool(skill, { helper: "shell", args: [] }), /Invalid/);
    // Observe exactly what the model endpoint receives when it asks for the hidden rubric.
    const requests = [];
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      const call = JSON.parse(body);
      requests.push(call);
      const message = requests.length === 1
        ? { role: "assistant", content: null, tool_calls: [{ id: "probe", type: "function", function: {
          name: "mpw", arguments: JSON.stringify({ helper: "read_refs", args: [rubric] }),
        } }] }
        : { role: "assistant", content: "done" };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ model: "fixture", choices: [{ message, finish_reason: requests.length === 1 ? "tool_calls" : "stop" }] }));
    });
    const promptFile = path.join(tmp, "prompt.txt");
    const responseFile = path.join(tmp, "response.txt");
    fs.writeFileSync(promptFile, "writer request");
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    try {
      const traceFile = path.join(tmp, "trace.json");
      await promisify(execFile)(process.execPath, [path.join(root, "scripts/live_eval_writer.mjs"), "fixture", skill, promptFile, responseFile],
        { env: { MPW_EVAL_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, MPW_EVAL_TRACE_FILE: traceFile } });
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[0].messages.map(m => m.role), ["system", "user"]);
      assert.equal(requests[0].messages[1].content, "writer request");
      assert.deepEqual(requests[0].tools.map(t => t.function.name), ["mpw"]);
      assert.match(requests[1].messages.at(-1).content, /cannot read/);
      assert.ok(!JSON.stringify(requests).includes(marker));
      assert.equal(fs.readFileSync(responseFile, "utf8"), "done");
      const trace = JSON.parse(fs.readFileSync(traceFile, "utf8"));
      assert.equal(trace.ok, true);
      assert.equal(trace.llm_turns, 2);
      assert.equal(trace.read_turns, 1);
      assert.equal(trace.read_refs_calls, 1);
      assert.ok(trace.read_refs_bytes > 0);
      assert.equal(trace.check_prompt_calls, 0);
      assert.equal(trace.tool_trace.length, 1);
      assert.equal(trace.tool_trace[0].helper, "read_refs");
    } finally { await new Promise(resolve => server.close(resolve)); }
  } else {
    assert.throws(() => stageWriterSkill(root, skill), /permissions/);
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log("Writer isolation: staged references and bounded helper access checked");
