# The Windows line's checks before it downloads (core/dist/get.ps1, copied here as precheck-get.ps1 with the site filled in):
# what Windows really says about virtualization, a stop on a short disk, a stop with virtualization off (the two answers made up,
# everything else real), then a real install with its disk use, and a rerun the checks must not stop. On an ARM runner WSL 2
# can't start, so there it reads the words for that. Windows PowerShell on a throwaway machine only.
$ErrorActionPreference = 'Continue'; $ProgressPreference = 'SilentlyContinue'
$env:HIVE_REPORT = '0'; $env:HIVE_STEP_URL = 'off'
$ps = "$env:windir\System32\WindowsPowerShell\v1.0\powershell.exe"
$get = Join-Path $PSScriptRoot 'precheck-get.ps1'; $base = "$env:LOCALAPPDATA\Hive"
$w = Join-Path $env:RUNNER_TEMP 'pre'; New-Item -ItemType Directory -Force $w | Out-Null
$arm = $env:PROCESSOR_ARCHITECTURE -eq 'ARM64'; $script:bad = 0
function Say($t) { Write-Host "pre: $t" }
function Check($Name, $Ok) { if ($Ok) { Say "ok $Name" } else { $script:bad++; Say "FAILED $Name" } }
function Free { (New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($base))).AvailableFreeSpace }
function Run($Name, $Before, $Ms) {
  $o = "$w\$Name.txt"; [IO.File]::WriteAllText("$w\in", '')
  $p = Start-Process $ps -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "`"$Before; Invoke-Expression ([IO.File]::ReadAllText('$get'))`"" -RedirectStandardOutput $o -RedirectStandardError "$o.err" -RedirectStandardInput "$w\in" -PassThru -NoNewWindow
  $null = $p.Handle; $t = Get-Date; $low = Free
  while (-not $p.WaitForExit(500)) { $f = Free; if ($f -lt $low) { $low = $f }; if (((Get-Date) - $t).TotalMilliseconds -gt $Ms) { & taskkill.exe /T /F /PID $p.Id | Out-Null; Say "$Name stopped at the time limit"; break } }
  $script:low = $low
  $text = (Get-Content $o, "$o.err" -ErrorAction SilentlyContinue | Where-Object { $_.Trim() -and $_ -notmatch '^[#=O\s-]*(\d+\.\d%)?\s*$' }) -join "`n"
  Say "== $Name, $([int]((Get-Date) - $t).TotalSeconds) s"; Write-Host ($text -replace 'login#\S+', 'login#...')
  $text
}
Say "$((Get-CimInstance Win32_OperatingSystem).Caption) $env:PROCESSOR_ARCHITECTURE, PowerShell $($PSVersionTable.PSVersion)"
Say "HypervisorPresent: $((Get-CimInstance Win32_ComputerSystem).HypervisorPresent); VirtualizationFirmwareEnabled: $((Get-CimInstance Win32_Processor | ForEach-Object { "[$($_.VirtualizationFirmwareEnabled)]" }) -join ' ')"
$image = "$base\ubuntu-noble-wsl-*"
$t = Run 'short-disk' '$env:HIVE_MIN_FREE_GB = 99999' 60000
Check 'short disk stops, nothing downloaded' ($t -match 'needs 99999 GB free on' -and -not (Test-Path $image) -and $t -notmatch 'Getting Ubuntu')
if (-not $arm) {
  $t = Run 'virt-off' 'function global:Get-CimInstance { param($ClassName, $ErrorAction) [pscustomobject]@{ HypervisorPresent = $false; VirtualizationFirmwareEnabled = $false } }' 60000
  Check 'virtualization off stops, nothing downloaded' ($t -match 'Virtualization is turned off on this PC' -and -not (Test-Path $image) -and $t -notmatch 'Getting Ubuntu')
}
$free0 = Free
$t = Run 'install' '' 420000
# The first run may only put WSL in and ask for a restart.
if ($t -match 'WSL is installed\. Restart') { $free0 = Free; $t = Run 'install-again' '' 420000 }
Say "disk: used at the most $([math]::Round(($free0 - $script:low) / 1GB, 2)) GB, at the end $([math]::Round(($free0 - (Free)) / 1GB, 2)) GB"
Get-ChildItem $base -Recurse -Filter '*.vhdx' -ErrorAction SilentlyContinue | ForEach-Object { Say "  $($_.Name) $([math]::Round($_.Length / 1GB, 2)) GB" }
if ($arm) {
  Check 'WSL 2 cannot start: names virtualization and the feature' ($t -match "can't start the Hive's system" -and $t -match 'Virtual Machine Platform' -and $t -match 'SVM Mode')
  if ($t -notmatch "can't start the Hive's system") { Get-Content "$base\install.log" -Tail 20 }
} else {
  Check 'installs to the end' ($t -match 'The Hive is installed')
  $t = Run 'rerun' '$env:HIVE_MIN_FREE_GB = 99999' 200000
  Check 'a rerun is not stopped by the checks' ($t -match 'The Hive is installed|up to date' -and $t -notmatch 'GB free on')
}
Say "end, $script:bad failed"; exit $script:bad
