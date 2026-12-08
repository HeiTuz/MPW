#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(root, ".github", "workflows", "grokbot-release-webhook.yml");

if (!fs.existsSync(workflowPath)) {
  console.log("test_release_webhook_workflow: skipped (packaged plugin payload without .github/).");
  process.exit(0);
}

const yaml = fs.readFileSync(workflowPath, "utf8");
const runMatch = /\n        run: \|\n([\s\S]+)$/u.exec(yaml);
assert.ok(runMatch, "workflow contains run: | script block");
const scriptBody = runMatch[1]
  .split("\n")
  .map((line) => (line.startsWith("          ") ? line.slice(10) : line))
  .join("\n");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpw-webhook-wf-"));
const binDir = path.join(tmpDir, "bin");
fs.mkdirSync(binDir, { recursive: true });

function writeBin(name, content) {
  const target = path.join(binDir, name);
  fs.writeFileSync(target, content, { mode: 0o755 });
}

writeBin(
  "timeout",
  `#!/bin/sh
if [ "$1" = "-k" ]; then shift 3; else shift 1; fi
exec "$@"
`,
);

writeBin(
  "gh",
  `#!/bin/sh
echo "gh $*" >> "$TEST_LOG_DIR/gh.log"
if [ "$1" = "api" ] && [ "$2" = "-X" ] && [ "$3" = "POST" ]; then
  echo "MARKED" >> "$TEST_LOG_DIR/marked.log"
  exit 0
fi
printf '[]'
exit 0
`,
);

writeBin(
  "curl",
  `#!/bin/sh
printf '%s' "\${FAKE_HTTP_CODE:-200}"
exit "\${FAKE_CURL_RC:-0}"
`,
);

writeBin(
  "jq",
  `#!/bin/sh
if [ "$1" = "-n" ]; then
  printf '%s' '{"event":"release.published"}'
  exit 0
fi
input=$(cat)
case "$input" in
  ""|"["*) printf '0' ;;
  *) printf 'none' ;;
esac
exit 0
`,
);

const scriptFile = path.join(tmpDir, "notify.sh");
fs.writeFileSync(scriptFile, scriptBody, { mode: 0o755 });

function runScenario(envOverrides = {}) {
  const logDir = fs.mkdtempSync(path.join(tmpDir, "run-"));
  const summaryFile = path.join(logDir, "summary.md");
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [scriptFile], {
      cwd: tmpDir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
        TEST_LOG_DIR: logDir,
        GITHUB_STEP_SUMMARY: summaryFile,
        GITHUB_REPOSITORY: "HeiTuz/MPW",
        EVENT_NAME: "release",
        TAG: "v5.2.5",
        RELEASE_URL: "https://github.com/HeiTuz/MPW/releases/tag/v5.2.5",
        CURRENT_RUN_ID: "1001",
        STATUS_SHA: "deadbeef",
        WEBHOOK_URL: "https://example.invalid/webhook",
        WEBHOOK_AUTH: "Bearer test-secret",
        WEBHOOK_STRICT: "0",
        ...envOverrides,
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({
        status,
        stdout,
        stderr,
        marked: fs.existsSync(path.join(logDir, "marked.log")),
        summary: fs.existsSync(summaryFile) ? fs.readFileSync(summaryFile, "utf8") : "",
      });
    });
  });
}

try {
  const [missingSoft, missingStrict, auth401, auth403Strict, ok200] = await Promise.all([
    runScenario({ WEBHOOK_URL: "", WEBHOOK_AUTH: "" }),
    runScenario({ WEBHOOK_URL: "", WEBHOOK_AUTH: "", WEBHOOK_STRICT: "1" }),
    runScenario({ FAKE_HTTP_CODE: "401" }),
    runScenario({ FAKE_HTTP_CODE: "403", WEBHOOK_STRICT: "1" }),
    runScenario({ FAKE_HTTP_CODE: "200" }),
  ]);

  // 1. Missing secrets: soft warning + exit 0 by default
  assert.equal(missingSoft.status, 0, missingSoft.stderr);
  assert.match(missingSoft.stdout, /::warning::.*not configured/u);
  assert.equal(missingSoft.marked, false);
  assert.match(missingSoft.summary, /skipped \(missing secrets/u);

  // 2. Missing secrets with WEBHOOK_STRICT=1: error + exit 1
  assert.equal(missingStrict.status, 1);
  assert.match(missingStrict.stdout, /::error::.*not configured/u);

  // 3. External 401/403 response: soft warning + exit 0 + commit status NOT marked
  assert.equal(auth401.status, 0, auth401.stderr);
  assert.match(auth401.stdout, /::warning::.*http_code=401/u);
  assert.equal(auth401.marked, false, "401 must not mark commit status as notified");
  assert.match(auth401.summary, /`401`/u);

  // 4. External 403 with WEBHOOK_STRICT=1: error + exit 1
  assert.equal(auth403Strict.status, 1);
  assert.match(auth403Strict.stdout, /::error::.*http_code=403/u);
  assert.equal(auth403Strict.marked, false);

  // 5. HTTP 200 delivery: exit 0 + commit status marked
  assert.equal(ok200.status, 0, ok200.stderr);
  assert.match(ok200.stdout, /Webhook sent for v5\.2\.5 \(http_code=200\)/u);
  assert.equal(ok200.marked, true, "200 must mark commit status as notified");
  assert.match(ok200.summary, /`200` \(delivered\)/u);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log("test_release_webhook_workflow PASS: missing-secret, 401/403 isolation, strict mode, and 200 status marking verified.");
