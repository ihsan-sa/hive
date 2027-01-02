param([string]$Get = 'trace', [int]$Gap = 0)
$env:WSL_UTF8 = '1'; $env:HIVE_ACCEPT = '1'; $ErrorActionPreference = 'Continue'
$raw = 'https://raw.githubusercontent.com/ihsan-sa/hive/train-candidate'
$text = if ($Get -eq 'fixed') { Get-Content -Raw ./get.ps1 } else { irm "$raw/get.ps1" }
$c = ($text -replace "\`$site = '[^']*'", "`$site = '$raw'").Replace("'/install.sh -o", "'/get.sh -o").Replace('HIVE_INSIDE=1 sh', 'HIVE_BRANCH=train-candidate HIVE_INSIDE=1 sh')
function Up { [bool](@(& wsl.exe -l --running -q 2>$null | ForEach-Object { ($_ -replace "`0", '').Trim() }) -contains 'Hive') }
function Procs { @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'sleep infinity|hive-keep' }) | ForEach-Object { "$($_.ProcessId)<$($_.ParentProcessId) $($_.Name) $($_.CommandLine.Substring(0, [math]::Min(60, $_.CommandLine.Length)))" } }
foreach ($i in 1, 2) { if ($i -eq 2) { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:windir\System32" }; "== run $i $(Get-Date -Format HH:mm:ss.fff)"; $c | iex 6>&1 | Where-Object { "$_" -notmatch 'login#' } | Out-Host; if ($i -eq 1) { Start-Sleep 20; Procs } }
if ($Gap) { Start-Sleep $Gap }
"== $(Get-Date -Format HH:mm:ss.fff) at the shutdown"
& wsl.exe --shutdown
"== $(Get-Date -Format HH:mm:ss.fff) shutdown returned"
Procs
$came = $false; $t = Get-Date
foreach ($i in 1..26) { Start-Sleep 5; $u = Up; $n = @(Procs); "$(Get-Date -Format HH:mm:ss) up $u procs $($n.Count)"; if ($u -and ((Get-Date) - $t).TotalSeconds -gt 30) { $came = $true; break } }
Procs
foreach ($f in 'keep-trace.txt', 'keep-catch.txt') { "== $f"; Get-Content "$env:LOCALAPPDATA\Hive\$f" -ErrorAction SilentlyContinue }
if ($came) { 'CAME BACK'; exit 0 } else { 'STAYED DOWN'; exit 1 }
