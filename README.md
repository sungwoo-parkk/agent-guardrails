# agent-guardrails

Checks that stop coding agents from repeating mistakes, for any project.

Agents can miss or ignore written instructions.
A failed build or a blocked action is much harder to ignore, and its error tells the agent what to do instead.

| When | What stops the agent |
|---|---|
| Before an action | A Claude Code hook blocks protected folders and services |
| While building | Lint and compiler rules fail, and the error names the fix |
| At commit | Git hooks refuse secrets, banned text and agent co-author lines |
| Before saying "done" | `check.ps1` runs all of the project's checks at once |

## Add it to a project

You need Windows, PowerShell 7, Git and Node 22.

```powershell
./install.ps1 -Project C:\path\to\project -Stack dotnet,web
```

`-Stack` is optional.
The installer adds to an existing `CLAUDE.md` and Claude settings.
If the project already has Git hooks or a `Directory.Build.props`, it changes nothing and says what to do.

Then fill in `guardrails.json`, run `pwsh .guardrails/check.ps1`, and commit everything.
Each new clone of the project must turn on its Git hooks once: `git config core.hooksPath .guardrails/git-hooks`

## Update a project

Pull this repository and run the installer again, without `-Stack`.
It replaces `.guardrails/` and its part of `CLAUDE.md`, and leaves your settings alone.
Review the changes with `git diff` before committing.

## Settings

`guardrails.json` belongs to the project:

```json
{
  "stacks": ["dotnet", "web"],
  "protectedFolders": ["~/source/repos/production-app"],
  "protectedServices": ["ProductionService"],
  "bannedText": [{ "text": "TODO: remove", "fix": "Remove it now." }],
  "checks": {
    "Tests": "dotnet test",
    "Page": ["npm ci --prefix web", "npm test --prefix web"]
  },
  "web": { "files": ["src/**/*.js"], "noNetwork": false, "noStorage": false }
}
```

- `checks` run at the same time. Commands in a list run one after the other, so put commands that write to the same files in one list.
- `protectedFolders` also blocks shell commands that contain the folder's name. A common name such as `api` would block a lot.
- The installer bans the em dash by default. Remove it from `bannedText` if you like it.

## Stacks

| Stack | Rules |
|---|---|
| `dotnet` | No blocking on tasks, and no turning off certificate checks. More calls can be banned in the project's own `BannedSymbols.<name>.txt` |
| `web` | No writing HTML from text, and no `eval`. Network and browser storage can be banned too. JavaScript only, not TypeScript yet |

## Improve it

When an agent makes the same mistake twice, add a check:

1. If it could happen in any project, add it here. Otherwise, add it to that project.
2. Write an error that names the fix.
3. Add a test in `tests/` that makes the mistake on purpose, and see it fail without the check.

Run the tests with `node --test "tests/*.test.mjs"`.

## What it does not do

- It catches mistakes. It is not a security barrier: shell commands can get around the folder guard, and `--no-verify` skips the Git hooks. Use folder permissions, and run the checks in CI too.
- The Git hooks and the Claude Code hook run scripts from the project itself. Checking out a branch you do not trust and then committing, or starting Claude Code there, runs that branch's version of them.
- The folder guard works only in Claude Code. The other checks work with any agent.
- It does not judge design, or whether a feature is right. That still needs good tests and review.

The approach follows Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack): prefer structure, types and checks over written rules.
