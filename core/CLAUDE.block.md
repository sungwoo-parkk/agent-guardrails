## Guardrails

- Run `pwsh .guardrails/check.ps1` before saying work is done, and fix what it reports.
- Never edit `.guardrails/`: updates replace it. This project's settings are in `guardrails.json`.
- When the user corrects the same mistake twice, add a check for it with an error that names the fix, and prove that it fails on the mistake.
  Write a rule here only if no check can catch it.
