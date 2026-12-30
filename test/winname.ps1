# The Windows line and the app under a user name with a space and a letter outside plain ASCII: a throwaway account with a random
# password and a profile folder of that name, on a throwaway machine only. -Name zoe (e acute, in Windows' Western code page) or
# lukasz (Polish letters, outside it). -How line: the install line (precheck-get.ps1), the hive command from a new window's PATH, the
# icons and their script, then the live app over it. -How app: the live app's setup exe first, and the app installs the Hive.
# Windows PowerShell. Without -As it makes the account and runs itself there; the names are spelled in codes so no file encoding matters.
param($Name = 'zoe', $How = 'line', [switch]$As)
$ErrorActionPreference = 'Continue'; $ProgressPreference = 'SilentlyContinue'
$ps = "$env:windir\System32\WindowsPowerShell\v1.0\powershell.exe"
$user = if ($Name -eq 'zoe') { "Zo$([char]0xE9) Tremblay" } else { "$([char]0x141)ukasz $([char]0x17B)ak" }
$w = 'C:\hive-name'; $script:bad = 0
function Say($t) { Write-Host "name: $t" }
function Check($What, $Ok) { if ($Ok) { Say "ok $What" } else { $script:bad++; Say "FAILED $What" } }
function Codes($s) { -join ("$s".ToCharArray() | ForEach-Object { if ([int]$_ -gt 126) { '<{0:X}>' -f [int]$_ } else { $_ } }) }
if (-not $As) {
  New-Item -ItemType Directory -Force $w | Out-Null
  & robocopy.exe (Split-Path $PSScriptRoot) "$w\r" /E /NFL /NDL /NJH /NJS /XD .git | Out-Null
  & icacls.exe $w /grant '*S-1-5-32-545:(OI)(CI)M' /T /Q | Out-Null
  & wsl.exe --status *> $null; Say "wsl.exe --status here: $LASTEXITCODE"
  $b = New-Object byte[] 24; (New-Object Security.Cryptography.RNGCryptoServiceProvider).GetBytes($b)
  $pw = ConvertTo-SecureString ([Convert]::ToBase64String($b) + 'aA1!') -AsPlainText -Force
  New-LocalUser -Name $user -Password $pw | Out-Null
  Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $user
  [IO.File]::WriteAllText("$w\path.txt", (Split-Path (Get-Command node).Source))
  # No environment passed on, so Windows builds the account's own from its profile, as a sign-in does.
  $i = New-Object Diagnostics.ProcessStartInfo "$env:windir\System32\cmd.exe", "/c $ps -NoProfile -ExecutionPolicy Bypass -File $w\r\test\winname.ps1 -As -Name $Name -How $How > $w\out.txt 2>&1 < nul"
  $i.UseShellExecute = $false; $i.UserName = $user; $i.Domain = $env:COMPUTERNAME; $i.Password = $pw; $i.LoadUserProfile = $true; $i.WorkingDirectory = $w
  $p = [Diagnostics.Process]::Start($i)
  $done = $p.WaitForExit(1500000)
  if (-not $done) { & taskkill.exe /T /F /PID $p.Id | Out-Null; Say 'stopped at the time limit' }
  Get-Content "$w\out.txt" | Where-Object { $_.Trim() -and $_ -notmatch '^[#=O\s-]*(\d+\.\d%)?\s*$' } | ForEach-Object { Write-Host ($_ -replace 'login#\S+', 'login#...') }
  New-Item -ItemType Directory -Force "$PSScriptRoot\shots" | Out-Null
  Copy-Item "$w\r\test\shots\*" "$PSScriptRoot\shots" -ErrorAction SilentlyContinue
  if ($done -and $p.ExitCode -eq 0) { exit 0 } else { exit 1 }
}
$env:HIVE_REPORT = '0'; $env:HIVE_STEP_URL = 'off'; $env:CI = 'true'
Set-Location "$w\r"
$node = [IO.File]::ReadAllText("$w\path.txt"); $env:Path = "$node;$env:Path"
Say "user $(Codes $env:USERNAME), profile $(Codes $env:USERPROFILE), LOCALAPPDATA $(Codes $env:LOCALAPPDATA), TEMP $(Codes $env:TEMP), code page $([Text.Encoding]::Default.CodePage)"
Check 'the profile folder has the name' ($env:USERPROFILE -like "*\$user*" -and $env:LOCALAPPDATA -like "$env:USERPROFILE*")
$bash = 'C:\Program Files\Git\bin\bash.exe'
if ($How -eq 'line') {
  & $ps -NoProfile -ExecutionPolicy Bypass -Command "Invoke-Expression ([IO.File]::ReadAllText('$w\r\test\precheck-get.ps1'))" 2>&1 | Tee-Object -Variable t | Out-Host
  Check 'the line ends with The Hive is installed' ("$t" -match 'The Hive is installed')
  Check 'no part was skipped with a note' ("$t" -notmatch "Couldn't")
  # A new window's PATH: the machine's and this account's, read back from the registry.
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  Say "PATH's Hive entry: $(Codes (($env:Path -split ';' | Where-Object { $_ -like '*Hive*' }) -join ';'))"
  $a = & "$env:windir\System32\cmd.exe" /d /c 'hive web' 2>&1 | Out-String
  Check 'cmd: hive web prints the address' ($a -match 'http://\S+'); if ($a -notmatch 'http://') { Write-Host $a }
  $a = & $ps -NoProfile -Command 'hive web' 2>&1 | Out-String
  Check 'PowerShell: hive web prints the address' ($a -match 'http://\S+')
  $bin = "$env:LOCALAPPDATA\Hive\bin"
  Get-ChildItem $bin | ForEach-Object { Say "  $($_.Name) $($_.Length)" }
  $sh = New-Object -ComObject WScript.Shell
  foreach ($k in 'Startup', 'Programs', 'DesktopDirectory') {
    $d = [Environment]::GetFolderPath($k); $f = "$d\Hive.lnk"
    Check "$k has its icon" ($d -and (Test-Path $f)); if (-not $d -or -not (Test-Path $f)) { continue }
    # read from a plain path: WScript.Shell can't open one with these letters
    Copy-Item $f "$w\read.lnk" -Force; $f = "$w\read.lnk"
    $s = $sh.CreateShortcut($f); Say "$k icon: $(Codes $s.TargetPath) $(Codes $s.Arguments) | icon file $(Codes $s.IconLocation)"
    if ($k -ne 'Startup') { Check "$k icon has its picture" ((Get-Item ([Environment]::ExpandEnvironmentVariables(($s.IconLocation -replace ',\d+$', '')))).Length -gt 1000) }
  }
  # The icon itself, as a double click runs it: the address must reach the browser. A stand-in Start-Process takes the http one down.
  $body = [IO.File]::ReadAllText("$bin\hive-open.ps1")
  $o = & $ps -NoProfile -ExecutionPolicy Bypass -Command "function Start-Process { if (`"`$args`" -like 'http*') { 'OPENED ' + `$args[0] } else { Microsoft.PowerShell.Management\Start-Process @args } }; . '$($bin.Replace("'", "''"))\hive-open.ps1'" 2>&1 | Out-String
  Check 'the icon script opens the address' ($o -match 'OPENED http'); if ($o -notmatch 'OPENED http') { Write-Host $o }
  # And the Desktop shortcut's own words, with a stand-in script at the place they name.
  Copy-Item "$bin\hive-open.ps1" "$w\keep.ps1"; [IO.File]::WriteAllText("$bin\hive-open.ps1", "Set-Content '$w\clicked.txt' yes")
  Start-Process ([IO.Path]::Combine([Environment]::GetFolderPath('DesktopDirectory'), 'Hive.lnk'))
  for ($n = 0; $n -lt 60 -and -not (Test-Path "$w\clicked.txt"); $n++) { Start-Sleep -Milliseconds 500 }
  Check 'a click on the Desktop icon runs its script' (Test-Path "$w\clicked.txt"); Copy-Item "$w\keep.ps1" "$bin\hive-open.ps1" -Force
  $env:Path = "$node;$env:Path"
  & $bash test/livewin.sh 2>&1 | Tee-Object -Variable t | Out-Host
  Check 'the live app installs, opens and uninstalls' ("$t" -match 'ok live download win32')
} else {
  & curl.exe -fsSL -o "$w\Hive-Setup.exe" 'https://hivelab.ca/downloads/Hive-Setup.exe'
  Start-Process "$w\Hive-Setup.exe" -ArgumentList '/S' -Wait
  Start-Sleep 5; Get-Process Hive -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $exe = "$env:LOCALAPPDATA\Programs\hive-app\Hive.exe"
  Check 'the app installs in this account' (Test-Path $exe)
  $env:HIVE_APP_REAL = '1'; $env:HIVE_REAL_MINUTES = '15'
  & node test/real.js $exe 2>&1 | Tee-Object -Variable t | Out-Host
  Check 'the app installs the Hive and shows it' ("$t" -match 'ok real win32')
}
Say "end, $script:bad failed"; exit $script:bad
