// Usage: check-text.mjs message <file> | staged | all
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { bannedText = [] } = JSON.parse(readFileSync(new URL("../guardrails.json", import.meta.url), "utf8"));
const AGENT_CREDIT = /^co-authored-by:.*(claude|anthropic|codex|openai|copilot|cursor|gemini|grok)/im;
const SECRET = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\bGOCSPX-[\w-]{20,}|\bAIza[\w-]{35}|\bAKIA[A-Z0-9]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}/;

const git = (...args) => execFileSync("git", args, { maxBuffer: 1 << 28 });
const paths = (...args) => git(...args, "-z").toString("utf8").split("\0").filter(Boolean);
const problems = [];

const reportSecret = where =>
  problems.push(`${where}: looks like a secret. Move it out of the repository, and replace it if it was real.`);

function checkLine(text, where) {
  // guardrails.json has to name the banned text.
  for (const { text: banned, fix } of bannedText) if (text.includes(banned) && !where.startsWith("guardrails.json:")) problems.push(`${where}: "${banned}" is not allowed. ${fix}`);
  if (SECRET.test(text)) reportSecret(where);
}

function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return bytes.toString("utf8");
}

function checkFile(path, bytes) {
  decode(bytes).split("\n").forEach((text, i) => checkLine(text, `${path}:${i + 1}`));
  if (bytes.includes(0) || bytes[0] >= 0xfe) {
    // Binary data, or UTF-16 whatever its byte order mark says: a NUL is either half a character or a separator.
    const raw = bytes.toString("latin1");
    if (SECRET.test(raw.replaceAll("\0", "")) || SECRET.test(raw.replaceAll("\0", "\n"))) reportSecret(path);
  }
}

const [mode, file] = process.argv.slice(2);
if (mode === "message") {
  const message = readFileSync(file, "utf8");
  message.split("\n").forEach((text, i) => checkLine(text, `commit message line ${i + 1}`));
  if (AGENT_CREDIT.test(message)) problems.push("commit message: remove the agent co-author line.");
} else if (mode === "staged") {
  for (const path of paths("diff", "--cached", "--name-only", "--no-renames", "--diff-filter=d")) checkFile(path, git("show", `:${path}`));
} else if (mode === "all") {
  for (const path of paths("ls-files", "--cached", "--others", "--exclude-standard")) {
    let bytes;
    try {
      bytes = readFileSync(path);
    } catch (error) {
      if (error.code === "ENOENT") continue; // Deleted but not yet committed.
      throw error;
    }
    checkFile(path, bytes);
  }
} else {
  throw new Error(`Unknown mode: ${mode}`);
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
