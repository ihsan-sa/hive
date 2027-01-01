param([int]$Part, [string]$Line)
Copy-Item "$Line.ps1" cand.ps1 -Force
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
if ($Part -eq 1) {
Head 'install'
$cand = Get-Content -Raw -Encoding UTF8 cand.ps1
Set-Content -Encoding UTF8 "$env:RUNNER_TEMP\inst.ps1" $cand
& cmd.exe /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\inst.ps1`" > `"$env:RUNNER_TEMP\inst.txt`" 2>&1"
Get-Content "$env:RUNNER_TEMP\inst.txt" | Select-Object -Last 10 | ForEach-Object { "$_" -replace 'login#.*', 'login#...' } | Out-Host
}
if ($Part -eq 1) { $a = @(& cmd.exe /c "`"$env:LOCALAPPDATA\Hive\bin\hive.cmd`" web 2>nul")[0]
if (-not $a) { Write-Host 'RESULT no install'; exit 1 }
$script:base = "$a" -replace '/login.*', ''; Set-Content "$env:RUNNER_TEMP\base.txt" $script:base } else { $script:base = Get-Content "$env:RUNNER_TEMP\base.txt" }
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Hive.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); Write-Host "shortcut: $($s.TargetPath) $($s.Arguments)"
Write-Host "session $((Get-Process -Id $PID).SessionId), explorer: $(@(Get-Process explorer -ErrorAction SilentlyContinue).Count)"
if ($Part -eq 1) {
Watch-Hive '1 as installed' 45
& wsl.exe -d Hive -u root --exec test -f /etc/hive-keep; Write-Host "RESULT mark | /etc/hive-keep there: $($LASTEXITCODE -eq 0)"
Write-Host "RESULT release | $(& wsl.exe -d Hive -u root --exec sh -c 'cat /home/*/core/VERSION /home/*/hive/core/VERSION /home/*/VERSION 2>/dev/null | head -1')"
Head 'WSL shut down under it, as a WSL update does'
& wsl.exe --shutdown; Start-Sleep 3
Watch-Hive '2 after wsl --shutdown' 75
}
if ($Part -eq 2) {
Head 'the sign-in shortcut, opened by Explorer'
All-Off; & explorer.exe $lnk
Watch-Hive '3 sign-in shortcut by explorer' 75
& wsl.exe --shutdown; Start-Sleep 3
Watch-Hive '4 sign-in shortcut, then wsl --shutdown' 120
}
if ($Part -eq 3) {
Head 'the icon'
All-Off; & explorer.exe (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Hive.lnk')
Watch-Hive '5 the desktop icon' 60
Head 'the icon while the loop waits'
& wsl.exe --shutdown; Start-Sleep 3; & explorer.exe (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Hive.lnk')
Watch-Hive '6 icon clicked during the wait' 120
}
if ($Part -eq 4) {
Head 'script files refused by policy'
All-Off
New-Item -Force 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\PowerShell' | Out-Null
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\PowerShell' EnableScripts 0 -Type DWord
& explorer.exe $lnk
Watch-Hive '7 script files refused' 60
Remove-Item -Recurse 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\PowerShell'
}
if ($Part -eq 5) {
Head 'removed'
All-Off; & explorer.exe $lnk; Start-Sleep 20; Write-Host "up: $(Up)"
Set-Content "$env:RUNNER_TEMP\rm.ps1" (Get-Content -Raw -Encoding UTF8 rm.ps1)
$env:HIVE_KEEP = 'none'; & cmd.exe /c "echo delete| powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\rm.ps1`" 2>&1" | Select-Object -Last 4 | Out-Host
Start-Sleep 75
Write-Host "RESULT 8 removed | in WSL: $(& wsl.exe -l -q 2>$null) | keepers left: $((Keepers).Count) | folder there: $(Test-Path "$env:LOCALAPPDATA\Hive")"
Show-Keepers

}
exit 0
