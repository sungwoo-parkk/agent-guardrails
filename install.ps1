# Adds the guardrails to a project, or updates them.
#   ./install.ps1 -Project <path> [-Stack dotnet,web]
param([Parameter(Mandatory)][string]$Project, [ValidateSet('dotnet', 'web')][string[]]$Stack)
node "$PSScriptRoot/install.mjs" (Resolve-Path $Project).Path @Stack
exit $LASTEXITCODE
