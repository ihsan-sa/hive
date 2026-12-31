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
Set-Content -Encoding UTF8 "$env:RUNNER_TEMP\inst.ps1" (irm https://hivelab.ca/install.ps1)
& cmd.exe /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\inst.ps1`" > `"$env:RUNNER_TEMP\inst.txt`" 2>&1"
Get-Content "$env:RUNNER_TEMP\inst.txt" | Select-Object -Last 10 | ForEach-Object { "$_" -replace 'login#.*', 'login#...' } | Out-Host
$a = @(& cmd.exe /c "`"$env:LOCALAPPDATA\Hive\bin\hive.cmd`" web 2>nul")[0]
$script:base = "$a" -replace '/login.*', ''
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Hive.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); Write-Host "shortcut: $($s.TargetPath) $($s.Arguments)"
Write-Host "session $((Get-Process -Id $PID).SessionId), explorer: $(@(Get-Process explorer -ErrorAction SilentlyContinue).Count)"
Watch-Hive '1 as installed' 45
Head 'WSL shut down under it, as a WSL update does'
& wsl.exe --shutdown; Start-Sleep 3
Watch-Hive '2 after wsl --shutdown' 75
Head 'the sign-in shortcut, opened by Explorer'
All-Off; & explorer.exe $lnk
Watch-Hive '3 sign-in shortcut by explorer' 75
Head 'the same command from a parent with no console'
All-Off; $r = Invoke-CimMethod Win32_Process Create -Arguments @{ CommandLine = "$conhost $($s.Arguments)" }; Write-Host "create: $($r.ReturnValue)"
Watch-Hive '4 same command, no console' 75
Head 'candidate: a loop'
$keepf = "$env:LOCALAPPDATA\Hive\bin\hive-keep.ps1"
@'
$new = $false; $m = New-Object Threading.Mutex($true, 'Local\HiveKeep', [ref]$new); if (-not $new) { exit }
$env:WSL_UTF8 = '1'
while ($true) {
  & "$env:windir\System32\wsl.exe" -d Hive -u root --exec sleep infinity
  $have = @(& "$env:windir\System32\wsl.exe" -l -q | ForEach-Object { ($_ -replace "`0", '').Trim() })
  if ($LASTEXITCODE -eq 0 -and $have -notcontains 'Hive') { exit }
  Start-Sleep 20
}
'@ | Set-Content -Encoding ASCII $keepf
$ps = "$env:windir\System32\WindowsPowerShell\v1.0\powershell.exe"
$new = "$env:RUNNER_TEMP\HiveNew.lnk"; $n = (New-Object -ComObject WScript.Shell).CreateShortcut($new)
$n.TargetPath = $conhost; $n.Arguments = "--headless $ps -NoProfile -ExecutionPolicy Bypass -File `"$keepf`""; $n.Save()
All-Off; & explorer.exe $new
Watch-Hive '5 loop by explorer' 60
& explorer.exe $new; Start-Sleep 8
Write-Host "RESULT 6 opened twice | loops: $(@(Keepers | Where-Object { $_.Name -eq 'powershell.exe' }).Count)"
& wsl.exe --shutdown; Start-Sleep 3
Watch-Hive '7 loop after wsl --shutdown' 90
& wsl.exe --unregister Hive | Out-Null; Start-Sleep 30
Write-Host "RESULT 8 removed | loops left: $(@(Keepers | Where-Object { $_.Name -eq 'powershell.exe' }).Count)"
exit 0
