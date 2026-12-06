#!/usr/bin/env node
import assert from "node:assert/strict";
import { parseArgs, ghReleaseCreateArgs, validateReleasePreconditions } from "./release_plugin.mjs";

assert.deepEqual(parseArgs([]), { push: false, notesFile: undefined });
assert.deepEqual(parseArgs(["--push", "--notes-file", "n.md"]), { push: true, notesFile: "n.md" });
assert.deepEqual(parseArgs(["--notes-file", "n.md"]), { push: false, notesFile: "n.md" });
assert.throws(() => parseArgs(["--notes-file"]), /needs a path/);
assert.throws(() => parseArgs(["--notes-file", "--push"]), /needs a path/);
assert.throws(() => parseArgs(["--bogus"]), /unknown flag: --bogus/);

const withNotes = ghReleaseCreateArgs("4.5.3", "n.md");
assert.deepEqual(withNotes, ["release", "create", "v4.5.3", "--verify-tag", "--title", "MPW 4.5.3", "--notes-file", "n.md", "--latest"]);
const generated = ghReleaseCreateArgs("4.5.3");
assert.ok(generated.includes("--generate-notes") && !generated.includes("--notes-file"));

const okBase = {
  workingTreeDirty: false,
  head: "abc1234",
  sourceTag: "v5.2.0",
  sourceTagCommit: "abc1234",
  distTag: "mpw-plugin-v5.2.0",
  distTagExists: false,
  lintExitCode: 0,
  push: false,
  originAheadCount: 0,
};
assert.doesNotThrow(() => validateReleasePreconditions(okBase));
assert.doesNotThrow(() => validateReleasePreconditions({ ...okBase, push: true }));
assert.doesNotThrow(() => validateReleasePreconditions({ ...okBase, push: false, originAheadCount: 2 }));
assert.throws(() => validateReleasePreconditions({ ...okBase, workingTreeDirty: true }), /working tree is not clean/);
assert.throws(() => validateReleasePreconditions({ ...okBase, sourceTagCommit: "def5678" }), /HEAD must be tagged/);
assert.throws(() => validateReleasePreconditions({ ...okBase, distTagExists: true }), /already exists/);
assert.throws(() => validateReleasePreconditions({ ...okBase, lintExitCode: 1 }), /lint\.py failed/);
assert.throws(() => validateReleasePreconditions({ ...okBase, push: true, originAheadCount: 2 }), /behind or diverged from origin\/main/);
console.log("release_plugin: arg parsing, preconditions, and gh release args OK");
