// Makes new projects in a temporary folder and installs the guardrails into them.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";

const repo = join(import.meta.dirname, "..");
export const base = realpathSync.native(mkdtempSync(join(tmpdir(), "guardrails-")));
after(() => rmSync(base, { recursive: true, maxRetries: 5, retryDelay: 500 }));

export const run = (command, args, cwd, input) => {
  const result = spawnSync(command, args, { cwd, input, encoding: "utf8" });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
};
export const install = (project, ...stacks) =>
  run("pwsh", ["-NoProfile", "-Command", `& '${join(repo, "install.ps1")}' -Project '${project}' ${stacks.length ? "-Stack " + stacks : ""}; exit $LASTEXITCODE`], repo);
export function newProject(name, files = {}) {
  const project = join(base, name);
  mkdirSync(project);
  run("git", ["init", "-q"], project);
  run("git", ["config", "user.name", "Test"], project);
  run("git", ["config", "user.email", "test@example.com"], project);
  for (const [path, content] of Object.entries(files)) put(project, path, content);
  return project;
}
export function put(project, path, content) {
  mkdirSync(dirname(join(project, path)), { recursive: true });
  writeFileSync(join(project, path), content);
}
export const get = (project, path) => readFileSync(join(project, path), "utf8");
export function configure(project, changes) {
  put(project, "guardrails.json", JSON.stringify({ ...JSON.parse(get(project, "guardrails.json")), ...changes }));
}
export const SECRET = "AKIA" + "A".repeat(16);
