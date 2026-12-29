import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { install, newProject, run, SECRET } from "./project.mjs";

test("git refuses banned text, secrets in any encoding, and agent credit", () => {
  const project = newProject("commits");
  assert.equal(install(project).status, 0);
  const commit = (content, message = "test: a") => {
    writeFileSync(join(project, "a file.txt"), content);
    run("git", ["add", "-A"], project);
    return run("git", ["commit", "-q", "-m", message], project).status;
  };
  assert.notEqual(commit("a \u2014 b"), 0);
  assert.notEqual(commit("++ " + SECRET), 0);
  assert.notEqual(commit(Buffer.from("\ufeff" + SECRET, "utf16le")), 0);
  assert.notEqual(commit(Buffer.from(SECRET, "utf16le")), 0);
  assert.notEqual(commit(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(SECRET)])), 0);
  assert.notEqual(commit("x\0" + SECRET + "\0x"), 0);
  assert.notEqual(commit("ok", "test: a \u2014 b"), 0);
  assert.notEqual(commit("ok", "test: a\n\nCo-Authored-By: Claude <noreply@anthropic.com>"), 0);
  assert.equal(commit("ok", "test: a - b\n\nCo-authored-by: Ana <ana@example.com>"), 0);
});
