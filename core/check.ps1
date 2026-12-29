# Runs every check of this project at the same time. The project's own checks are in guardrails.json.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$config = Get-Content "$root/guardrails.json" -Raw | ConvertFrom-Json -AsHashtable
$checks = [ordered]@{ 'Text' = @('node .guardrails/check-text.mjs all') }
if ($config.stacks -contains 'web') {
    $files = ($config.web.files | ForEach-Object { "'$_'" }) -join ' '
    $checks['Web lint'] = @(
        'if (-not (Test-Path .guardrails/web/node_modules)) { npm ci --prefix .guardrails/web --no-fund --no-audit }'
        "node .guardrails/web/node_modules/eslint/bin/eslint.js -c .guardrails/web/eslint.config.js --max-warnings 0 $files"
    )
}
foreach ($name in $config.checks.Keys) { $checks[$name] = @($config.checks[$name]) }

$jobs = foreach ($name in $checks.Keys) {
    Start-ThreadJob -Name $name -ArgumentList $root, $checks[$name] -ScriptBlock {
        param($root, $commands)
        Set-Location $root
        foreach ($command in $commands) {
            $output = pwsh -NoProfile -NonInteractive -Command $command 2>&1 | Out-String
            if ($LASTEXITCODE -ne 0) { return [pscustomobject]@{ Ok = $false; Output = "> $command`n$($output.Trim())" } }
        }
        [pscustomobject]@{ Ok = $true }
    }
}

$failed = $false
foreach ($job in $jobs) {
    $result = Receive-Job $job -Wait -ErrorAction Continue
    if ($result.Ok) { "PASS  $($job.Name)" }
    else {
        $failed = $true
        "FAIL  $($job.Name)"
        $result.Output
    }
}
if (-not $config.checks.Count) { 'NOTE  guardrails.json lists no checks, so nothing was built or tested.' }
exit [int]$failed
