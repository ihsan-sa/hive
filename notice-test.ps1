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
Head 'the notice'
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
function Toasts { try { $h = @([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($app)); "$($h.Count) " + (($h | ForEach-Object { $_.Content.InnerText }) -join ' / ') } catch { "history: $_" } }
# the candidate's own starter says it, as the Hive's user, so the file is the one it would leave
Get-Content starter-cand.b64 | & wsl.exe -d Hive -u root --exec sh -c 'tr -d \\r | base64 -di > /home/hive/core/starter_cand.py; chown hive: /home/hive/core/starter_cand.py; wc -c /home/hive/core/starter_cand.py' | Out-Host
function Starter-Says { & wsl.exe -d Hive -u hive --exec sh -c 'cd ~/core && python3 -c \"import starter_cand as s, time; print(s.host_family()); s.desktop_notice(str(1)); time.sleep(4)\"; ls -l ~/.hive/desktop-notice; tail -n 1 ~/log.jsonl' 2>&1 | Out-Host }
function Touch-It { & wsl.exe -d Hive -u root --exec sh -c 'for d in /home/*/.hive; do touch $d/desktop-notice; ls -l $d/desktop-notice; done' | Out-Host }
Get-Service 'Wpn*' | ForEach-Object { Write-Host "   $($_.Name) $($_.Status)" }
try { Write-Host "toasts allowed here: $([Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Setting)" } catch { Write-Host "setting: $_" }
$keep = (Get-ChildItem -Recurse "$env:LOCALAPPDATA\Hive" -Filter hive-keep.ps1 | Select-Object -First 1).FullName
Write-Host "RESULT loop file | $keep | 15 minutes in it: $(([regex]::Matches((Get-Content -Raw $keep), '900000')).Count)"
# what it shows, by itself and without its try/catch, so that a failure is printed
All-Off
(Get-Content -Raw -Encoding UTF8 $keep) -replace '900000', '15000' | Set-Content -Encoding UTF8 $keep
& explorer.exe $lnk; Start-Sleep 45
Write-Host "RESULT 2 nothing asked | toasts: $(Toasts)"
Starter-Says; Start-Sleep 40
Write-Host "RESULT 3 the Hive asks | toasts: $(Toasts) | seen mark: $(& wsl.exe -d Hive -u root --exec ls -l /var/lib/hive-notice)"
Touch-It; Start-Sleep 40
Write-Host "RESULT 4 asks again the same day | toasts: $(Toasts)"
& wsl.exe -d Hive -u root --exec touch -d '21 hours ago' /var/lib/hive-notice; Start-Sleep 40
Write-Host "RESULT 5 still asking 21 hours later | toasts: $(Toasts)"
& wsl.exe -d Hive -u root --exec sh -c 'rm -f /home/*/.hive/desktop-notice; touch -d 1970-01-02 /var/lib/hive-notice'; [Windows.UI.Notifications.ToastNotificationManager]::History.Clear($app); Start-Sleep 40
Write-Host "RESULT 6 signed in again | toasts: $(Toasts)"
Watch-Hive '7 the Hive after all that' 20
& wsl.exe --shutdown; Start-Sleep 3
Watch-Hive '7b and after wsl --shutdown' 120
Head 'removed'
All-Off; & explorer.exe $lnk; Start-Sleep 20; Write-Host "up: $(Up)"
Set-Content "$env:RUNNER_TEMP\rm.ps1" (Get-Content -Raw -Encoding UTF8 rm.ps1)
$env:HIVE_KEEP = 'none'; & cmd.exe /c "echo delete| powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\rm.ps1`" 2>&1" | Select-Object -Last 4 | Out-Host
Start-Sleep 75
Write-Host "RESULT 8 removed | in WSL: $(& wsl.exe -l -q 2>$null) | keepers left: $((Keepers).Count) | folder there: $(Test-Path "$env:LOCALAPPDATA\Hive")"
Show-Keepers
exit 0
