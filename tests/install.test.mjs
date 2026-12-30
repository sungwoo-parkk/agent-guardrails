import assert from "node:assert/strict";
import test from "node:test";
import { configure, get, install, newProject, put, run } from "./project.mjs";

test("installing keeps what the project has, and updating changes only shared files", () => {
  const project = newProject("existing", {
    "CLAUDE.md": "# Mine\n",
    ".claude/settings.json": JSON.stringify({ model: "opus", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [] }] } })
  });
  assert.equal(install(project, "web").status, 0);
  configure(project, { protectedServices: ["Mine"] });
  run("git", ["add", "-A"], project);
  assert.equal(run("git", ["commit", "-q", "-m", "test: a"], project).status, 0);
  const again = install(project);
  assert.equal(again.status, 0, again.output);
  assert.equal(run("git", ["status", "--porcelain"], project).output, "");

  assert.match(get(project, "CLAUDE.md"), /^# Mine\n/);
  const settings = JSON.parse(get(project, ".claude/settings.json"));
  assert.equal(settings.model, "opus");
  assert.equal(settings.hooks.PreToolUse.length, 2);

  put(project, ".guardrails/check.ps1", "changed");
  assert.equal(install(project).status, 1);
  assert.equal(get(project, ".guardrails/check.ps1"), "changed");
});

test("installing stops before changing anything when it would replace the project's own setup", () => {
  const hooks = newProject("hooks", { ".git/hooks/pre-commit": "#!/bin/sh\n" });
  const props = newProject("props", { "Directory.Build.props": "<Project />" });
  for (const [project, ...stacks] of [[hooks], [props, "dotnet"]]) {
    assert.equal(install(project, ...stacks).status, 1);
    assert.throws(() => get(project, "guardrails.json"));
  }
});

test("installing warns about each Directory.Build.props that hides the C# rules", () => {
  const project = newProject("nested", {
    ".gitignore": "ignored/\n",
    "server/Directory.Build.props": "<Project />",
    "ignored/Directory.Build.props": "<Project />",
    "linked/Directory.Build.props": '<Project>\n  <Import Project="$(MSBuildThisFileDirectory)../Directory.Build.props" />\n</Project>'
  });
  const first = install(project, "dotnet");
  assert.equal(first.status, 0, first.output);
  assert.match(first.output, /WARNING.*server\/Directory\.Build\.props/);
  assert.match(first.output, /GetPathOfFileAbove/);
  assert.doesNotMatch(first.output, /(linked|ignored)\/Directory/);

  const line = first.output.match(/<Import .*\/>/)[0];
  put(project, "server/Directory.Build.props", `<Project>\n  ${line}\n</Project>`);
  assert.doesNotMatch(install(project).output, /WARNING/);
});
