# Smart App Control on: does the PowerShell install line still work, and which files does Windows block?
# Turns it on the way Microsoft's test page does (registry, then a refresh). If the runner's Windows doesn't take that without a
# restart, puts Windows' own example of the same policy in force instead. Then runs the live line and Hive-Setup.exe in new
# processes, and prints Windows' own log of what was blocked. Windows PowerShell, as administrator, on a throwaway machine only.
param($Site = 'https://hivelab.ca')
$ErrorActionPreference = 'Continue'; $ProgressPreference = 'SilentlyContinue'
$ps = "$env:windir\System32\WindowsPowerShell\v1.0\powershell.exe"
$w = Join-Path $env:RUNNER_TEMP 'sac'; New-Item -ItemType Directory -Force $w | Out-Null
$env:HIVE_REPORT = '0'; $env:HIVE_STEP_URL = 'off'
function Say($t) { Write-Host "sac: $t" }
function Policies { & citool.exe -lp -json | Out-String | ConvertFrom-Json | ForEach-Object Policies | Where-Object { $_.IsEnforced } | ForEach-Object { $_.FriendlyName } }
# A new process, its output, a time limit. The line's own sign-in address stays out of the log.
function Try-It($Name, $Command, $Ms = 90000) {
  $o = Join-Path $w "$Name.txt"
  [IO.File]::WriteAllText("$w\$Name.in", '')
  try { $p = Start-Process $ps -ArgumentList '-NoProfile', '-Command', "`"$Command`"" -RedirectStandardOutput $o -RedirectStandardError "$o.err" -RedirectStandardInput "$w\$Name.in" -PassThru -NoNewWindow }
  catch { Say "$Name : could not start: $_"; return }
  $null = $p.Handle
  if (-not $p.WaitForExit($Ms)) { & taskkill.exe /T /F /PID $p.Id | Out-Null; Say "$Name : still running after $($Ms / 1000) s, stopped" } else { Say "$Name : exit $($p.ExitCode)" }
  Get-Content $o, "$o.err" -ErrorAction SilentlyContinue | Where-Object { $_.Trim() -and $_ -notmatch '^[#=O\s-]*(\d+\.\d%)?\s*$' } | Select-Object -First 40 | ForEach-Object { Write-Host "    $($_ -replace 'login#\S+', 'login#...')" }
}
function Round($Tag) {
  Say "== $Tag"
  Try-It "$Tag-language" '$ExecutionContext.SessionState.LanguageMode'
  if ($Tag -eq 'on') {
    # Twice: the first run may only put WSL in and ask for a restart.
    Try-It 'on-line' "irm $Site/install.ps1 | iex" 200000
    Try-It 'on-line-again' "irm $Site/install.ps1 | iex" 200000
    # What the line leaves to be run later: the hive command and the script behind the Desktop icon. A machine where WSL 2 can't
    # start never gets them, so a script and a command file made here the same way stand in.
    $bin = "$env:LOCALAPPDATA\Hive\bin"
    if (Test-Path "$bin\hive.cmd") { Try-It 'on-hive-cmd' "& '$bin\hive.cmd' version" } else { Say 'on: no hive.cmd here (the install did not finish)' }
    if (Test-Path "$bin\hive-open.ps1") { Try-It 'on-icon-script' "powershell.exe -NoProfile -ExecutionPolicy Bypass -File '$bin\hive-open.ps1'; 'ended ' + `$LASTEXITCODE" }
    [IO.File]::WriteAllText("$w\a.ps1", '[IO.Path]::GetTempPath() | Out-Null; "own .ps1 ran, " + $ExecutionContext.SessionState.LanguageMode')
    [IO.File]::WriteAllText("$w\b.cmd", "@echo own .cmd ran`r`n")
    Try-It 'on-own-files' "powershell.exe -NoProfile -ExecutionPolicy Bypass -File '$w\a.ps1'; & '$w\b.cmd'"
  }
  Try-It "$Tag-shortcut" "try { New-Object -ComObject WScript.Shell | Out-Null; 'shortcut maker: allowed' } catch { 'shortcut maker: ' + `$_ }"
  Try-It "$Tag-wsl" 'wsl.exe --status; ''wsl.exe ended '' + $LASTEXITCODE'
  try { $p = Start-Process $setup -ArgumentList '/S' -PassThru; Start-Sleep 15; Say "$Tag-Hive-Setup.exe : started (running or ended by itself: $($p.HasExited))"; & taskkill.exe /T /F /PID $p.Id 2>$null | Out-Null }
  catch { Say "$Tag-Hive-Setup.exe : $($_.Exception.Message)" }
}
$cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
Say "$((Get-CimInstance Win32_OperatingSystem).Caption) build $($cv.CurrentBuild).$($cv.UBR) $env:PROCESSOR_ARCHITECTURE"
$ci = 'HKLM:\SYSTEM\CurrentControlSet\Control\CI'
Say "state before (0 off, 1 on, 2 evaluation): $((Get-ItemProperty "$ci\Policy" -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState)"
Say "policies in force before: $((Policies) -join ', ')"
$setup = "$w\Hive-Setup.exe"
& curl.exe -fsSL -o $setup "$Site/downloads/Hive-Setup.exe"
Say "Hive-Setup.exe signature: $((Get-AuthenticodeSignature $setup).Status), $((Get-Item $setup).Length) bytes"
Round 'off'
$t0 = Get-Date
& reg.exe add 'HKLM\SYSTEM\CurrentControlSet\Control\CI\Policy' /v VerifiedAndReputablePolicyState /t REG_DWORD /d 1 /f
& reg.exe add 'HKLM\SYSTEM\CurrentControlSet\Control\CI\Protected' /v VerifiedAndReputablePolicyStateMinValueSeen /t REG_DWORD /d 1 /f
& citool.exe -r -json; Start-Sleep 5
Say "policies in force after the registry switch: $((Policies) -join ', ')"
$how = 'Smart App Control itself'
if (-not ((Policies) -contains 'VerifiedAndReputableDesktop')) {
  $how = "Windows' example of its policy"
  $x = "$env:windir\schemas\CodeIntegrity\ExamplePolicies\SmartAppControl.xml"
  if (-not (Test-Path $x)) { Say "no $x here"; Get-ChildItem (Split-Path $x) | ForEach-Object { Say "  $($_.Name)" }; exit 1 }
  Copy-Item $x "$w\p.xml"; & attrib.exe -R "$w\p.xml"
  [xml]$d = Get-Content "$w\p.xml"
  Say "example policy options: $(($d.SiPolicy.Rules.Rule | ForEach-Object { $_.Option }) -join '; ')"
  # The example applies only when the switch above says so; without that condition it is in force on any Windows.
  $c = @($d.SiPolicy.Rules.Rule | Where-Object { $_.Option -match 'Conditional Windows Lockdown|Audit Mode' })
  foreach ($r in $c) { [void]$r.ParentNode.RemoveChild($r) }; $d.Save("$w\p.xml")
  Set-CIPolicyIdInfo -FilePath "$w\p.xml" -PolicyName 'SacExample' -ResetPolicyID | Out-Null
  ConvertFrom-CIPolicy "$w\p.xml" "$w\p.cip" | Out-Null
  & appidtel.exe start; & citool.exe --update-policy "$w\p.cip" -json; Start-Sleep 10
  Say "policies in force after the example: $((Policies) -join ', ')"
}
Say "on by: $how"
Round 'on'
# Windows writes its log late. Hive-Setup.exe was blocked last, so once that is in the log everything before it is too.
$seen = $false
foreach ($i in 1..45) {
  $all = @(Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-CodeIntegrity/Operational'; StartTime = $t0 } -ErrorAction SilentlyContinue)
  if ($all | Where-Object { $_.ToXml() -match 'Hive-Setup\.exe' }) { $seen = $true; break }; Start-Sleep 2
}
Say "the log has the Hive-Setup.exe block: $seen"
Say "log entries by number: $(($all | Group-Object Id | ForEach-Object { "$($_.Name) x$($_.Count)" }) -join ', ')"
Say '== what Windows logged as blocked or limited'
Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-CodeIntegrity/Operational'; StartTime = $t0 } -ErrorAction SilentlyContinue |
  Where-Object { $_.Id -in 3033, 3034, 3076, 3077 -or $_.ToXml() -match 'Hive' } | ForEach-Object {
    $e = @{}; ([xml]$_.ToXml()).Event.EventData.Data | ForEach-Object { $e[$_.Name] = $_.'#text' }
    "$($_.Id) $($e['File Name']) <- $($e['Process Name']) [$($e['PolicyName'])]" } | Group-Object | ForEach-Object { Say "$($_.Count)x $($_.Name)" }
Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-AppLocker/MSI and Script'; StartTime = $t0 } -ErrorAction SilentlyContinue |
  ForEach-Object { "$($_.Id) $(($_.Message -split "`n")[0])" } | Group-Object | Select-Object -First 25 | ForEach-Object { Say "$($_.Count)x $($_.Name)" }
Say "on by: $how"
Say 'end'
