# Runs one part in a process of its own and gives up on it after a few minutes, so that a hang leaves something to read.
param([int]$Part, [string]$Line)
$o = "$env:RUNNER_TEMP\part$Part.txt"
$p = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File part-test.ps1 -Part $Part -Line $Line" -PassThru -WindowStyle Hidden -RedirectStandardOutput $o -RedirectStandardError "$o.err"
$null = $p.Handle
if ($p.WaitForExit(420000)) { Get-Content $o; Get-Content "$o.err" | Select-Object -First 20; exit 0 }
Write-Host "RESULT part $Part HUNG after 7 min"
Get-Content $o
Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'wsl|powershell|conhost|vmmem|vmwp|cmd|curl' } | ForEach-Object { Write-Host "   $($_.ProcessId) < $($_.ParentProcessId) $($_.CreationDate) $($_.Name) $($_.CommandLine)" }
exit 1
