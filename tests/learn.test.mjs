import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { base, get, install, newProject, put, run, SECRET } from "./project.mjs";

test("learn.mjs collects what the user said, failures, reports and fixes, and changes nothing", () => {
  const project = newProject("learning");
  assert.equal(install(project).status, 0);
  assert.match(get(project, ".claude/skills/learn/SKILL.md"), /^---\nname: learn\n/);
  run("git", ["add", "-A"], project);
  assert.equal(run("git", ["commit", "-q", "-m", "fix: stop losing drafts"], project).status, 0);

  // In two parts, so that the check for secrets accepts this file.
  const pem = (edge, kind = "") => `-----${edge} ${kind}PRIVATE` + " KEY-----";
  const timestamp = new Date().toISOString();
  let id = 0;
  const entry = (type, content, extra) => JSON.stringify({ type, uuid: String(id++), timestamp, cwd: project, message: { content }, ...extra });
  const human = { origin: { kind: "human" } };
  const failure = n => [
    entry("assistant", [{ type: "tool_use", id: `t${n}`, name: "Bash", input: { command: `build ${n}` } }]),
    entry("user", [{ type: "tool_result", tool_use_id: `t${n}`, is_error: true, content: `Exit code 1 C:/tmp/${n} is locked` }])
  ];
  const sessions = "projects/" + project.replace(/[^a-zA-Z0-9]/g, "-");
  put(base, `config/${sessions}/main.jsonl`, [
    entry("assistant", [{ type: "text", text: "I used a popup." }]),
    entry("user", `No popups, I said so before. ${SECRET}`, human),
    entry("user", "FROM A HOOK", { isMeta: true }),
    entry("user", "FROM A TASK", { origin: { kind: "task-notification" } }),
    entry("user", "TOO OLD", { ...human, timestamp: "2020-01-01T00:00:00Z" }),
    entry("assistant", [{ type: "tool_use", id: "k", name: "Write", input: { content: `${pem("BEGIN")}\nKEYBODY\n${pem("END")}\n${SECRET}` } }]),
    entry("user", [{ type: "tool_result", tool_use_id: "k", is_error: true, content: `${pem("BEGIN", "RSA ")}\nKEYBODY` }]),
    ...failure(1), ...failure(2),
    '{"type":"user","mess'
  ].join("\n"));
  put(base, `config/${sessions}/main/subagents/a.jsonl`, [
    entry("user", "THE AGENT'S TASK", { isSidechain: true }),
    entry("assistant", [{ type: "tool_use", id: "h", name: "SubagentHandback", input: { message: "Found a lost draft." } }], { isSidechain: true })
  ].join("\n"));

  put(base, `config/${sessions}/other.jsonl`, entry("user", "FROM A PROJECT WITH A SIMILAR NAME", { ...human, cwd: project + "-x" }));

  const learn = (...args) => spawnSync(process.execPath, [".guardrails/learn.mjs", ...args],
    { cwd: project, encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: join(base, "config"), TEMP: base, TMPDIR: base } });
  const result = learn();
  assert.equal(result.status, 0, result.stderr);
  const evidence = readFileSync(result.stdout.split("\n")[0].trim(), "utf8");
  assert.match(evidence, /said \(1\)\n\n- U1 [^]*No popups, I said so before\. \[secret\]"\n.*I used a popup\./);
  assert.match(evidence, /F1 2 times in 1 transcripts, \d{4}\S+ to \S+, Bash: .*is locked/);
  assert.match(evidence, /Fix commits \(1\)[^]*stop losing drafts/);
  assert.match(evidence, /reports \(1\)[^]*Found a lost draft\."\n  Task: "THE AGENT'S TASK"\n  Full text: .*a\.jsonl/);
  assert.doesNotMatch(evidence, /FROM A|TOO OLD|AKIA|KEYBODY/);
  assert.equal(run("git", ["status", "--porcelain"], project).output, "");
  assert.equal(learn("--days", "x").status, 1);
});
