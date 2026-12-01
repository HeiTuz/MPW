#!/usr/bin/env node
import assert from "node:assert/strict";
import { parseArgs, ghReleaseCreateArgs } from "./release_plugin.mjs";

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
console.log("release_plugin: arg parsing and gh release args OK");
