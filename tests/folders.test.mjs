import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { base, configure, install, newProject, put, run } from "./project.mjs";

test("the folder guard blocks protected folders and services, and nothing else", () => {
  const project = newProject("guarded");
  assert.equal(install(project).status, 0);
  mkdirSync(join(base, "live-app"));
  mkdirSync(join(base, "other"));
  symlinkSync(join(base, "live-app"), join(base, "link"), "junction");
  configure(project, { protectedFolders: ["../live-app", "~/no-such-guarded-folder"], protectedServices: ["LiveService"] });
  const guard = (tool_name, tool_input, cwd = project) =>
    run(process.execPath, [".guardrails/guard-folders.mjs"], project, JSON.stringify({ tool_name, tool_input, cwd })).status;

  assert.equal(guard("Read", { file_path: join(base, "live-app", "new", "x.txt") }), 2);
  assert.equal(guard("Read", { file_path: join(base, "link", "x.txt") }), 2);
  assert.equal(guard("Edit", { file_path: "~/no-such-guarded-folder/x" }), 2);
  assert.equal(guard("Bash", { command: "cat ../live-app/x" }), 2);
  assert.equal(guard("Bash", { command: "ls" }, join(base, "live-app")), 2);
  assert.equal(guard("PowerShell", { command: "Stop-Service liveservice" }), 2);
  assert.equal(guard("Grep", { pattern: "x", path: base }), 2);
  assert.equal(guard("Grep", { pattern: "x" }, homedir()), 2);
  assert.equal(guard("Glob", { pattern: "../**/*.py" }), 2);
  assert.equal(guard("Glob", { pattern: "{../live-app,src}/**" }), 2);
  assert.equal(guard("Glob", { pattern: "*/../../live-app/**" }), 2);
  if (process.platform === "win32") {
    assert.equal(guard("Read", { file_path: base.replace(/^(\w):/, "/$1").replaceAll("\\", "/") + "/live-app/x" }), 2);
  }

  assert.equal(guard("Read", { file_path: join(base, "live-app-copy", "x.txt") }), 0);
  assert.equal(guard("Bash", { command: "ls ../live-app-copy" }), 0);
  assert.equal(guard("Bash", { command: "git clone https://github.com/someone/live-app.git" }), 0);
  assert.equal(guard("Grep", { pattern: "live-app", path: join(base, "other") }), 0);
  assert.equal(guard("Glob", { pattern: "src/**/*.{cs,js}" }), 0);

  configure(project, { protectedFolders: ["../link"] });
  assert.equal(guard("Bash", { command: "cat ../link/x" }), 2);
  assert.equal(guard("Bash", { command: "cat ../live-app/x" }), 2);

  assert.equal(run(process.execPath, [".guardrails/guard-folders.mjs"], project, "not JSON").status, 2);
  put(project, "guardrails.json", "{");
  assert.equal(guard("Read", { file_path: "a" }), 2);
});
