param([string]$Fault, [string]$Line, [string]$Other = 'no', [string]$Over = 'no')
# Does the page on the PC come back by itself when WSL's port relay dies, or after WSL was frozen for 150 s? No logins.
# Needs live.ps1 (curl -fsSL https://hivelab.ca/install.ps1) or new.ps1 (core/dist/get.ps1 with <THIS-SITE>, <THIS-REPORTS> and ~/.h2 filled in) beside it, and workflow.yml as .github/workflows/windows.yml on a branch called test-win-page of ihsan-sa/hive.
$env:WSL_UTF8 = '1'; $env:HIVE_ACCEPT = '1'; $env:HIVE_REPORT = '0'
$ErrorActionPreference = 'Continue'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class Hcs {
  [DllImport("computecore.dll", CharSet = CharSet.Unicode)] static extern int HcsOpenComputeSystem(string id, uint access, out IntPtr sys);
  [DllImport("computecore.dll")] static extern IntPtr HcsCreateOperation(IntPtr ctx, IntPtr cb);
  [DllImport("computecore.dll", CharSet = CharSet.Unicode)] static extern int HcsPauseComputeSystem(IntPtr sys, IntPtr op, string options);
  [DllImport("computecore.dll", CharSet = CharSet.Unicode)] static extern int HcsResumeComputeSystem(IntPtr sys, IntPtr op, string options);
  [DllImport("computecore.dll")] static extern int HcsWaitForOperationResult(IntPtr op, uint ms, out IntPtr doc);
  public static string Do(string id, bool pause) {
    IntPtr s, d; int a = HcsOpenComputeSystem(id, 0x10000000, out s);
    if (a != 0) return "open 0x" + a.ToString("x8");
    IntPtr op = HcsCreateOperation(IntPtr.Zero, IntPtr.Zero);
    int b = pause ? HcsPauseComputeSystem(s, op, null) : HcsResumeComputeSystem(s, op, null);
    int c = HcsWaitForOperationResult(op, 30000, out d);
    return "call 0x" + b.ToString("x8") + " result 0x" + c.ToString("x8");
  }
}
'@
function Relays { @(Get-CimInstance Win32_Process -Filter "Name='wslrelay.exe'") }
function Code { "$(& curl.exe -s -m 4 -o NUL -w '%{http_code}' "$script:base/login")" }
function Show-State($t) {
  Write-Host "   [$t] relays: $(@(Relays | ForEach-Object { $_.ProcessId }) -join ',') | port $script:port held by: $(@(Get-NetTCPConnection -LocalPort $script:port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Name + ' ' + $_.LocalAddress }) -join ', ')"
}
function In-Wsl { $j = Start-Job { param($p) $env:WSL_UTF8 = '1'; & wsl.exe -d Hive -u root --exec curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$p/login" } -ArgumentList $script:port
  if (Wait-Job $j -Timeout 20) { "$(Receive-Job $j)" } else { 'no answer in 20 s' }; Remove-Job $j -Force }
# Every 5 s until it answers 200 three times in a row, at most $secs. Says the seconds from the start to the first of the three.
function Back($name, $secs) {
  $t = Get-Date; $s = ''; $ok = 0; $first = $null
  while (((Get-Date) - $t).TotalSeconds -lt $secs) {
    $at = [int]((Get-Date) - $t).TotalSeconds
    if ((Code) -eq '200') { $s += '#'; $ok++; if ($ok -eq 1) { $first = $at } } else { $s += '.'; $ok = 0; $first = $null }
    if ($ok -ge 3) { break }
    Start-Sleep 5
  }
  $back = $ok -ge 3
  Write-Host "RESULT $name | $(if ($back) { "back after $first s" } else { "STILL DEAD after $secs s" }) | $s"
  return $back
}
# -Over yes: an owner's older Hive first (before.ps1, an older install line), its keep loop running, then the line under test over it.
if ($Over -eq 'yes') {
  Set-Content -Encoding UTF8 "$env:RUNNER_TEMP\before.ps1" (Get-Content -Raw -Encoding UTF8 'before.ps1')
  & cmd.exe /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\before.ps1`" > `"$env:RUNNER_TEMP\before.txt`" 2>&1"; Start-Sleep 70
  Write-Host "RESULT older Hive in | its loop knows the page repair: $(Select-String -Quiet 'did not answer on this PC' "$env:LOCALAPPDATA\Hive\bin\hive-keep.ps1")"
}
Set-Content -Encoding UTF8 "$env:RUNNER_TEMP\inst.ps1" (Get-Content -Raw -Encoding UTF8 "$Line.ps1")
& cmd.exe /c "powershell -NoProfile -ExecutionPolicy Bypass -File `"$env:RUNNER_TEMP\inst.ps1`" > `"$env:RUNNER_TEMP\inst.txt`" 2>&1"
Get-Content "$env:RUNNER_TEMP\inst.txt" | Select-Object -Last 6 | ForEach-Object { "$_" -replace 'login#.*', 'login#...' } | Out-Host
$a = @(& cmd.exe /c "`"$env:LOCALAPPDATA\Hive\bin\hive.cmd`" web 2>nul")[0]
if (-not $a) { Write-Host 'RESULT no install'; exit 1 }
$base = "$a" -replace '/login.*', ''; $port = ([uri]$base).Port; Write-Host "page at $base"
& wsl.exe --version | Select-Object -First 2 | Out-Host
if (-not (Back 'before' 60)) { Write-Host 'RESULT the page never answered before the fault'; exit 1 }
function Probe($w, $arg) { $c = 'echo IyBXaGF0IGEgcmVzdGFydGVkIExpbnV4IGxvb2tzIGxpa2UgdG8gdGhlIHN0YXJ0ZXI6IHRoZSBzYW1lIGJvb3QgaWQ/IHdhcyBhIHNlcnZpY2UgdG9sZCB0byBzdG9wLCBvciBqdXN0IGdvbmU/CmVjaG8gImJvb3QgaWQgJChjYXQgL3Byb2Mvc3lzL2tlcm5lbC9yYW5kb20vYm9vdF9pZCkgfCBwaWQgMSBiZWdhbiBhdCAkKGN1dCAtZCcgJyAtZjIyIC9wcm9jLzEvc3RhdCkgfCB0b2xkIHRvIHN0b3A6ICQoY2F0IC92YXIvdG1wL2dvdC10ZXJtIDI+L2Rldi9udWxsIHx8IGVjaG8gbm8pIgpybSAtZiAvdmFyL3RtcC9nb3QtdGVybQpbICIkMSIgIT0gc3RhcnQgXSB8fCBzeXN0ZW1kLXJ1biAtLXF1aWV0IC0tdW5pdCBwcm9iZS10ZXJtIHNoIC1jICd0cmFwICJkYXRlICslVCA+IC92YXIvdG1wL2dvdC10ZXJtOyBzeW5jOyBleGl0IDAiIFRFUk07IHdoaWxlIDo7IGRvIHNsZWVwIDE7IGRvbmUnCg== | base64 -d > /var/tmp/probe.sh; sh /var/tmp/probe.sh ' + $arg; Write-Host "RESULT $w | $(& wsl.exe -d Hive -u root --exec sh -c $c)" }
Show-State 'before'
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'hive-keep' } | ForEach-Object { Write-Host "RESULT keep loop | pid $($_.ProcessId) since $($_.CreationDate.ToString('HH:mm:ss')), script written $((Get-Item "$env:LOCALAPPDATA\Hive\bin\hive-keep.ps1").LastWriteTime.ToString('HH:mm:ss'))" }
Probe 'system before' 'start'
if ($Other -eq 'yes') {
  # A second Linux system of the owner's, at work: as Docker Desktop's would be.
  & curl.exe -fsSL -o "$env:RUNNER_TEMP\alpine.tar.gz" https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/alpine-minirootfs-3.22.0-x86_64.tar.gz
  & wsl.exe --import Other "$env:RUNNER_TEMP\other" "$env:RUNNER_TEMP\alpine.tar.gz" | Out-Host
  $null = Start-Process wsl.exe -ArgumentList '-d Other --exec sleep 7777' -WindowStyle Hidden -PassThru; Start-Sleep 5
}
Start-Sleep 70
if ($Fault -eq 'relay') {
  $r = @(Relays); if (-not $r.Count) { Write-Host 'RESULT no wslrelay.exe to kill'; exit 1 }
  $r | ForEach-Object { Write-Host "   killing $($_.ProcessId): $($_.CommandLine)"; Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep 2; Write-Host "RESULT just after the kill | page: $(Code)"
} else {
  $ids = @(& hcsdiag.exe list | ForEach-Object { if ($_ -match '([0-9a-fA-F-]{36})') { $Matches[1] } } | Select-Object -Unique)
  & hcsdiag.exe list | Out-Host
  foreach ($i in $ids) { Write-Host "   pause ${i}: $([Hcs]::Do($i, $true))" }
  $t = Get-Date; $during = Code; Write-Host "RESULT while frozen | page: $during"
  $left = 150 - ((Get-Date) - $t).TotalSeconds; if ($left -gt 0) { Start-Sleep -Seconds $left }
  Write-Host "RESULT at 150 s | page: $(Code)"
  foreach ($i in $ids) { Write-Host "   resume ${i}: $([Hcs]::Do($i, $false))" }
  if ($during -eq '200') { Write-Host 'RESULT the freeze did not take, so this says nothing'; exit 1 }
}
$back = Back "after $Fault" 330
if ($Fault -eq 'pause') { Start-Sleep 180; Write-Host "RESULT 3 minutes after the freeze | the loop restarted or told: $(Test-Path "$env:LOCALAPPDATA\Hive\bin\hive-keep.ps1.log") | page: $(Code)" }
Show-State 'after'
Probe 'system after' 'start'
Get-Content "$env:LOCALAPPDATA\Hive\bin\hive-keep.ps1.log" -ErrorAction SilentlyContinue | Out-Host
$env:WSL_UTF8 = '1'; Write-Host "RESULT running now | $(@(& wsl.exe -l --running -q) -join ', ')"
if ($Other -eq 'yes') { Write-Host "RESULT the other system's job | $(& wsl.exe -d Other --exec sh -c 'pgrep -f [7]777 >/dev/null && echo still going || echo gone')" }
Write-Host "RESULT inside WSL | page: $(In-Wsl)"
if (-not $back) {
  # What would repair it? The mildest first.
  & wsl.exe -d Hive -u root --exec true; $null = Back 'repair 1: a new command in WSL' 20; Show-State 'repair 1'
  & wsl.exe --terminate Hive; if (-not (Back 'repair 2: that Linux stopped, the keep loop starts it' 120)) { Show-State 'repair 2'
    & wsl.exe --shutdown; $null = Back 'repair 3: all of WSL stopped, the keep loop starts it' 150 }
  Show-State 'end'
}
exit 0
