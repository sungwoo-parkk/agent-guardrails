// Claude Code PreToolUse hook. Exit code 2 blocks the call and shows the message to the agent.
// Shell commands can only be matched as text, so it catches mistakes, not a determined bypass:
// folder permissions are the real barrier.
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

function block(message) {
  console.error("Blocked: " + message);
  process.exit(2);
}

// Any other exit code lets the call through, so a crash must block too.
process.on("uncaughtException", error => block("the folder guard failed. Tell the user. " + error.stack));

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { protectedFolders = [], protectedServices = [] } = JSON.parse(readFileSync(join(root, "guardrails.json"), "utf8"));
const { tool_name: tool, tool_input: input = {}, cwd = process.cwd() } = JSON.parse(readFileSync(0, "utf8"));

/** Reads ~ and, on Windows, /c/ the way the tools do. */
function expand(path) {
  const full = path.replace(/^~(?=$|[\\/])/, () => homedir());
  return process.platform === "win32" ? full.replace(/^\/([a-z])(?=$|\/)/i, "$1:/") : full;
}

/** The path with links followed, also when its last parts do not exist yet. */
function real(path) {
  try {
    return realpathSync.native(path);
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    return dirname(path) === path ? path : join(real(dirname(path)), basename(path));
  }
}

const withSep = path => path.replace(/[\\/]*$/, "") + sep;
const isInside = (path, folder) => withSep(path).toLowerCase().startsWith(withSep(folder).toLowerCase());
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isSearch = tool === "Glob" || tool === "Grep";
const path = input.file_path ?? input.notebook_path ?? input.path ?? (isSearch ? cwd : undefined);
// A Glob pattern can hold the folder itself, as in ../**/*.py.
const globStart = tool === "Glob" ? (input.pattern ?? "").split(/[*?[{]/)[0] : "";
const globFolder = globStart.replace(/[^\\/]*$/, "");
// After its first wildcard, a pattern can still jump elsewhere, as in {../a,src}/** or */../../a.
const globJumps = tool === "Glob" && /\.\.|[{,](?:~|[\\/]|[a-z]:)/i.test((input.pattern ?? "").slice(globStart.length));
const target = path === undefined ? undefined : real(resolve(expand(cwd), expand(path), expand(globFolder)));
const command = input.command ?? "";

if (globJumps && protectedFolders.length) block("this pattern leaves its folder after a wildcard. Search each folder separately.");
for (const entry of protectedFolders) {
  const named = resolve(root, expand(entry));
  const folder = real(named);
  const stop = `${entry} is protected. Work somewhere else, or ask the user.`;
  if (isInside(real(resolve(expand(cwd))), folder) || (target && isInside(target, folder))) block(stop);
  if (isSearch && isInside(folder, target)) block(`this search would include ${entry}, which is protected. Search a smaller folder.`);
  // The folder's name in a command, except in a web or git address, or as part of a longer name.
  // A link has two names: its own, and that of the folder it leads to.
  const names = [named, folder].map(path => escape(basename(path))).join("|");
  const name = new RegExp(`(?<!(?:https?://|git@)\\S*)(?<![\\w-])(?:${names})(?![\\w-]|\\.git\\b)`, "i");
  if (name.test(command)) block(stop);
}
for (const service of protectedServices) {
  if (command.toLowerCase().includes(service.toLowerCase())) block(`the service ${service} is protected. Ask the user.`);
}
