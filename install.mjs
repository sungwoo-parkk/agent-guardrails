import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const here = import.meta.dirname;
const [projectArg, ...newStacks] = process.argv.slice(2);
const project = resolve(projectArg);
const shared = join(project, ".guardrails");
const read = path => (existsSync(path) ? readFileSync(path, "utf8") : undefined);
const git = (...args) => spawnSync("git", args, { cwd: project, encoding: "utf8" }).stdout.trim();

const configFile = join(project, "guardrails.json");
const settingsFile = join(project, ".claude/settings.json");
const claudeFile = join(project, "CLAUDE.md");
const skillFile = join(project, ".claude/skills/learn/SKILL.md");
const propsFile = join(project, "Directory.Build.props");
const IMPORT = '<Import Project="$(MSBuildThisFileDirectory).guardrails/dotnet/guardrails.props" />';
const IMPORT_ABOVE = `<Import Project="$([MSBuild]::GetPathOfFileAbove('Directory.Build.props', '$(MSBuildThisFileDirectory)../'))" />`;
const HOOKS = ".guardrails/git-hooks";

// Look for every problem before changing anything.
const problems = [];
if (!existsSync(join(project, ".git"))) {
  console.error(`Nothing was changed: ${project} is not the top folder of a git repository. Run "git init" there first.`);
  process.exit(1);
}
const config = JSON.parse(read(configFile) ?? "null") ?? {
  stacks: [],
  protectedFolders: [],
  protectedServices: [],
  bannedText: [{ text: "\u2014", fix: "Use a plain dash." }],
  checks: {}
};
const settings = JSON.parse(read(settingsFile) ?? "{}");
if (newStacks.length) config.stacks = newStacks;
if (config.stacks.includes("web")) config.web ??= { files: ["src/**/*.js"], noNetwork: false, noStorage: false };

const hooksPath = git("config", "core.hooksPath");
const hooksFolder = resolve(project, git("rev-parse", "--git-path", "hooks"));
if (hooksPath && hooksPath !== HOOKS) problems.push(`Git already uses hooks from ${hooksPath}. Combine them by hand.`);
if (!hooksPath && existsSync(hooksFolder) && readdirSync(hooksFolder).some(name => !name.endsWith(".sample"))) {
  problems.push(`${hooksFolder} already has hooks, which would stop running. Combine them by hand.`);
}
const props = read(propsFile);
if (config.stacks.includes("dotnet") && props !== undefined && !props.includes(".guardrails/dotnet/guardrails.props")) {
  problems.push(`Directory.Build.props already exists. Add this line inside <Project>, then run this again:\n  ${IMPORT}`);
}
if (git("status", "--porcelain", "--", ".guardrails").split("\n").some(line => line && !line.startsWith("??"))) {
  problems.push(".guardrails has changes that are not committed, and an update would replace them. Commit or undo them first.");
}
if (read(skillFile) !== undefined && !read(skillFile).includes(".guardrails/learn.mjs")) {
  problems.push(".claude/skills/learn already holds another skill. Rename it first.");
}
if (problems.length) {
  console.error("Nothing was changed.\n- " + problems.join("\n- "));
  process.exit(1);
}

// Installed packages are kept, because only the files next to them change.
const packages = join(shared, "web/node_modules");
const kept = join(project, ".guardrails-node_modules");
if (existsSync(packages)) renameSync(packages, kept);
rmSync(shared, { recursive: true, force: true });
const copy = (from, to) => cpSync(join(here, from), to, { recursive: true, filter: path => !["node_modules", "CLAUDE.block.md", "skills"].includes(basename(path)) });
copy("core", shared);
for (const stack of config.stacks) copy(`stacks/${stack}`, join(shared, stack));
if (existsSync(kept)) config.stacks.includes("web") ? renameSync(kept, packages) : rmSync(kept, { recursive: true });

const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
if (read(configFile) === undefined || newStacks.length) write(configFile, config);
if (config.stacks.includes("dotnet") && props === undefined) writeFileSync(propsFile, `<Project>\n  ${IMPORT}\n</Project>\n`);

mkdirSync(dirname(skillFile), { recursive: true });
cpSync(join(here, "core/skills/learn/SKILL.md"), skillFile);

if (!JSON.stringify(settings).includes("guard-folders.mjs")) {
  settings.hooks ??= {};
  (settings.hooks.PreToolUse ??= []).push({
    matcher: "Bash|PowerShell|Monitor|Read|Edit|Write|NotebookEdit|Glob|Grep",
    hooks: [{ type: "command", command: 'node "$CLAUDE_PROJECT_DIR/.guardrails/guard-folders.mjs"' }]
  });
  write(settingsFile, settings);
}

const START = "<!-- agent-guardrails: updates replace this part -->";
const END = "<!-- /agent-guardrails -->";
const block = `${START}\n${readFileSync(join(here, "core/CLAUDE.block.md"), "utf8")}${END}`;
const claude = read(claudeFile);
const [start, end] = claude === undefined ? [-1, -1] : [claude.indexOf(START), claude.indexOf(END)];
writeFileSync(claudeFile,
  claude === undefined ? block + "\n"
    : start >= 0 && end > start ? claude.slice(0, start) + block + claude.slice(end + END.length)
      : claude.trimEnd() + "\n\n" + block + "\n");

execFileSync("git", ["config", "core.hooksPath", HOOKS], { cwd: project });

// MSBuild reads only the nearest Directory.Build.props, so one in a subfolder hides the C# rules unless it imports the one above.
if (config.stacks.includes("dotnet")) {
  const found = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ":(icase,glob)*/**/Directory.Build.props").split("\0");
  const hiding = found.filter(path => path && existsSync(join(project, path)) && !/<Import\b[^>]*(Directory\.Build|guardrails)\.props/i.test(read(join(project, path))));
  if (hiding.length) {
    console.warn(`WARNING: the C# rules do nothing in the folders of ${hiding.join(", ")}. Add this line inside <Project> in each:\n  ${IMPORT_ABOVE}`);
  }
}
console.log(`Guardrails are in ${project}.\nNext: list this project's build and test commands under "checks" in guardrails.json, run "pwsh .guardrails/check.ps1", and commit.`);
