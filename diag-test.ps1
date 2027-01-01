# Does a Hive on Windows stay up, and come back? The live install line on a throwaway runner, no logins.
$env:WSL_UTF8 = '1'; $env:HIVE_ACCEPT = '1'; $env:HIVE_REPORT = '0'
$ErrorActionPreference = 'Continue'
$conhost = "$env:windir\System32\conhost.exe"
function Head($t) { Write-Host ''; Write-Host "=== $t" }
function Up { [bool](@(& wsl.exe -l --running -q 2>$null | ForEach-Object { ($_ -replace "`0", '').Trim() }) -contains 'Hive') }
function Keepers { @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'sleep infinity|hive-keep' }) }
function Show-Keepers { foreach ($p in Keepers) { $a = (Get-Process -Id $p.ParentProcessId -ErrorAction SilentlyContinue).Name; Write-Host "   $($p.Name) under ${a}: $($p.CommandLine)" } }
function Watch-Hive($name, $secs) {
  $s = ''; $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $secs) { $s += $(if (Up) { '#' } else { '.' }); Start-Sleep 5 }
  $code = & curl.exe -s -m 10 -o NUL -w '%{http_code}' "$script:base/login"
  Write-Host "RESULT $name | every 5 s, # is up: $s | app answers: $code | keepers: $((Keepers).Count)"
  Show-Keepers
}
function All-Off {
  Keepers | Where-Object { $_.Name -ne 'wsl.exe' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-Process wsl -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  & wsl.exe --shutdown; Start-Sleep 8
  Write-Host "off: up=$(Up) keepers=$((Keepers).Count)"
}
Head 'install'
$cand = Get-Content -Raw -Encoding UTF8 cand.ps1
Set-Content -Encoding UTF8 "$env:RUNNER_TEMP\inst.ps1" $cand
& cmd.exe /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\inst.ps1`" > `"$env:RUNNER_TEMP\inst.txt`" 2>&1"
Get-Content "$env:RUNNER_TEMP\inst.txt" | Select-Object -Last 10 | ForEach-Object { "$_" -replace 'login#.*', 'login#...' } | Out-Host
$a = @(& cmd.exe /c "`"$env:LOCALAPPDATA\Hive\bin\hive.cmd`" web 2>nul")[0]
if (-not $a) { Write-Host 'RESULT no install'; exit 1 }
$script:base = "$a" -replace '/login.*', ''
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Hive.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); Write-Host "shortcut: $($s.TargetPath) $($s.Arguments)"
Write-Host "session $((Get-Process -Id $PID).SessionId), explorer: $(@(Get-Process explorer -ErrorAction SilentlyContinue).Count)"
Watch-Hive '1 as installed' 45
& wsl.exe -d Hive -u root --exec test -f /etc/hive-keep; Write-Host "RESULT mark | /etc/hive-keep there: $($LASTEXITCODE -eq 0)"
Write-Host "RESULT release | $(& wsl.exe -d Hive -u root --exec sh -c 'cat /home/*/core/VERSION /home/*/hive/core/VERSION /home/*/VERSION 2>/dev/null | head -1')"
Head 'what Windows sees in there'
function Ask($name, $sh) { Write-Host "RESULT $name | $((& wsl.exe -d Hive -u root --exec sh -c $sh 2>&1 | Out-String).Trim() -replace '\r?\n', ' ; ')" }
Ask 'passwd' 'getent passwd | tail -3'
Ask 'home' 'ls -la /home'
Ask 'echo glob' 'echo /home/*'
Ask 'echo glob h2' 'echo /home/*/.h2'
Ask 'by name' 'ls -lad /home/hive /home/hive/.h2'
Ask 'flags' 'echo $-; readlink /proc/$$/exe; pwd; id'
Ask 'cd first' 'cd /home; echo *; echo */.h2'
Ask 'quoted for loop' 'for d in $(ls /home); do ls -lad /home/$d/.h2; done'
Ask 'from passwd' 'for d in $(getent passwd | cut -d: -f6); do test -d $d/.h2 && echo $d; done'
Ask 'mounts' 'grep home /proc/self/mountinfo'
Ask 'args' 'cat /proc/$$/cmdline | tr \\0 @'
exit 0
