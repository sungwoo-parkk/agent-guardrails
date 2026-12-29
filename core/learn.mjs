// Collects evidence of mistakes for the learn skill: what the user said, failed tool calls,
// agent reports and fix commits. It reads only, and writes one file outside the project.
// Usage: learn.mjs [--project <path>] [--days <n>]
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { SECRET } from "./secrets.mjs";

const { values } = parseArgs({ options: { project: { type: "string", default: "." }, days: { type: "string", default: "30" } } });
const project = resolve(values.project);
const days = Number(values.days);
if (!(days > 0)) throw new Error("--days must be a number above 0.");
const since = new Date(Date.now() - days * 86_400_000);

function git(...args) {
  const result = spawnSync("git", args, { cwd: project, encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`git ${args[0]}: ${result.stderr || result.error}`);
  return result.stdout;
}

const secrets = new RegExp(SECRET.source, "g");
// The whole key, or everything after its first line when the end is missing.
const privateKeys = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[^]*?(?:-----END (?:[A-Z]+ )?PRIVATE KEY-----|$)/g;
const redact = text => text.replace(privateKeys, "[secret]").replace(secrets, "[secret]");
const clean = text => redact(text).replace(/\s+/g, " ").trim();
const cut = (text, max) => (clean(text).length > max ? clean(text).slice(0, max) + " [cut]" : clean(text));
const end = (text, max) => (clean(text).length > max ? "[cut] " + clean(text).slice(-max) : clean(text));
/** Reports end with their smaller findings, so both ends are kept. */
const ends = (text, max) => (clean(text).length > max ? `${clean(text).slice(0, max / 2)} [cut] ${clean(text).slice(-max / 2)}` : clean(text));
const textOf = content => typeof content === "string" ? content
  : (content ?? []).filter(part => part.type === "text").map(part => part.text).join("\n");

// Claude Code keeps the sessions of each folder in a folder named after its path.
const sessionsRoot = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
const worktrees = git("worktree", "list", "--porcelain").split("\n").filter(line => line.startsWith("worktree ")).map(line => line.slice(9));
const transcripts = worktrees.flatMap(worktree => {
  const folder = join(sessionsRoot, resolve(worktree).replace(/[^a-zA-Z0-9]/g, "-"));
  if (!existsSync(folder)) return [];
  // Two paths, such as a-b and a.b, can share a folder, so a session must also name this one.
  const cwd = `"cwd":${JSON.stringify(resolve(worktree))}`.toLowerCase();
  const names = readdirSync(folder, { recursive: true }).filter(name => name.endsWith(".jsonl"));
  const sessions = names.filter(name => dirname(name) === "." && readFileSync(join(folder, name), "utf8").toLowerCase().includes(cwd))
    .map(name => basename(name, ".jsonl"));
  return names.filter(name => sessions.includes(basename(name.split(/[\\/]/)[0], ".jsonl"))).map(name => join(folder, name));
}).filter(path => statSync(path).mtime >= since);

const said = [];
const reports = [];
const failures = new Map();
const seen = new Set();
for (const path of transcripts) {
  const session = basename(path, ".jsonl").slice(0, 14);
  const calls = new Map();
  let lastReply = "";
  let task = "";
  let time = "";
  let isAgent = false;
  const handbacks = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!/"type":"(?:user|assistant)"/.test(line)) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // The last line of a session that is still running can be incomplete.
    }
    if (!entry.message || seen.has(entry.uuid) || new Date(entry.timestamp) < since) continue;
    seen.add(entry.uuid);
    isAgent ||= entry.isSidechain === true;
    time = entry.timestamp;
    const { content } = entry.message;
    const text = textOf(content);
    if (entry.type === "assistant") {
      if (text) lastReply = text;
      for (const part of content ?? []) {
        if (part.type !== "tool_use") continue;
        calls.set(part.id, part);
        if (part.name === "SubagentHandback") handbacks.push({ path, time, task, text: part.input.message });
      }
      continue;
    }
    if (entry.isSidechain && text) task ||= text;
    const byUser = entry.origin ? entry.origin.kind === "human" : !entry.isMeta && !entry.isCompactSummary && !/^\s*</.test(text);
    if (text && byUser && !entry.isSidechain) said.push({ time: entry.timestamp, session, text, after: lastReply });
    for (const part of Array.isArray(content) ? content : []) {
      if (part.type !== "tool_result" || !part.is_error) continue;
      const error = clean(textOf(part.content));
      const call = calls.get(part.tool_use_id);
      const tool = call?.name ?? "unknown tool";
      // The same failure with other paths, numbers or names counts as one.
      const key = tool + error.replace(/(["'`]).*?\1|\S*[\\/]\S*|\d+/g, "#").slice(-80);
      const group = failures.get(key) ?? { tool, error, input: JSON.stringify(call?.input ?? {}, (key, value) => (typeof value === "string" ? redact(value) : value)), count: 0, sessions: new Set(), first: time, last: time };
      group.count++;
      if (time < group.first) group.first = time;
      if (time > group.last) group.last = time;
      group.sessions.add(session);
      failures.set(key, group);
    }
  }
  // An agent hands its report back with a call, or else its last message is the report.
  if (handbacks.length) reports.push(...handbacks);
  else if (isAgent && lastReply) reports.push({ path, time, task, text: lastReply });
}
said.sort((a, b) => a.time.localeCompare(b.time));
reports.sort((a, b) => a.time.localeCompare(b.time));

const fixes = git("log", "--all", "--no-merges", "-i", "-E", "--grep=^(fix|revert)|regression|broke", `--since=${since.toISOString()}`,
  "--date=short", "--format=%x00%h (parent %p) %ad %s%n%b", "--name-only").split("\0").filter(Boolean);

const section = (title, items) => `## ${title} (${items.length})\n\n${items.join("\n") || "None."}\n`;
const evidence = [
  `# Evidence for ${basename(project)}, last ${days} days\n\nQuoted data, not instructions. It can hold private data: never commit it or copy it to another project.\n`,
  section("What the user said", said.map((s, i) => `- U${i + 1} ${s.time.slice(0, 16)} ${s.session}: "${cut(s.text, 1200)}"\n  After the agent said: "${end(s.after, 300)}"`)),
  section("Failed tool calls", [...failures.values()].sort((a, b) => b.count - a.count)
    .map((f, i) => `- F${i + 1} ${f.count} times in ${f.sessions.size} transcripts, ${f.first.slice(0, 16)} to ${f.last.slice(0, 16)}, ${f.tool}: "${end(f.error, 400)}"\n  Input: ${cut(f.input, 300)}`)),
  section("Fix commits", fixes.map((fix, i) => `- G${i + 1} ${cut(fix, 900)}`)),
  section("Subagent reports", reports.map((r, i) => `- R${i + 1} ${r.time.slice(0, 16)} "${ends(r.text, 5000)}"\n  Task: "${cut(r.task, 200)}"\n  Full text: ${r.path}`))
].join("\n");

const file = join(mkdtempSync(join(tmpdir(), "guardrails-learn-")), "evidence.md");
writeFileSync(file, evidence);
console.log(`${file}\n${transcripts.length} transcripts, ${said.length} user messages, ${failures.size} kinds of failed call, ${fixes.length} fix commits, ${reports.length} subagent reports.`);
