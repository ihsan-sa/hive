# Install the Hive, or update it, on Windows 10 or 11. One line, in PowerShell:
#   irm https://hivelab.ca/install.ps1 | iex
# The Hive runs on Linux, so this makes a separate WSL 2 system called Hive. Agents work inside it as an ordinary user, so
# its Windows drives and Windows programs are switched off for its users. Root inside could turn them back on.
# Everything is inside one function, so a download cut short runs nothing, and "exit" would close your window: it returns instead.
function Install-Hive {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $env:WSL_UTF8 = '1'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $site = 'https://hivelab.ca'
  $distro = 'Hive'
  # Which Hive in the system: its Linux user. hive, or HIVE_USER=name for another one beside it (each has its own home, port and sign-in).
  $hu = if ($env:HIVE_USER) { "$env:HIVE_USER" } else { 'hive' }
  if ($hu -cnotmatch '^[a-z0-9_][a-z0-9_-]{0,31}$' -or $hu -eq 'root') { Write-Host "HIVE_USER must be a plain user name in small letters, other than root, not $hu"; return }
  # Its command on Windows: hive for the first, hive-NAME for the others.
  $cmdName = if ($hu -eq 'hive' -or $hu.StartsWith('hive-')) { $hu } else { "hive-$hu" }
  $base = Join-Path $env:LOCALAPPDATA 'Hive'
  $bin = Join-Path $base 'bin'
  New-Item -ItemType Directory -Force $base | Out-Null
  # What the commands print goes here, and shows only if one fails. The address never does: it's the key.
  # One log per Hive: two Hives installed at once both truncated and appended one shared log, and the second stopped on a locked file.
  $log = Join-Path $base $(if ($cmdName -eq 'hive') { 'install.log' } else { "install-$cmdName.log" })
  [IO.File]::WriteAllText($log, '')

  # Downloads $From to $To, going on from what is already there. curl's own --retry starts over, and the curl in Windows 10 doesn't retry a cut
  # download at all, so the tries are here: it gives up after 6 in a row that brought nothing, about 2 minutes. A line that sends nothing for 30 s counts as cut.
  function Get-Part([string]$To, [string]$From, [string]$Sum) {
    $size = { if (Test-Path $To) { (Get-Item $To).Length } else { 0 } }
    $waits = 2, 5, 15, 30, 60; $dry = 0
    $had = & $size
    if ($had -gt 0) {
      if ((Get-FileHash -Algorithm SHA256 $To).Hash.ToLower() -eq $Sum) { return $true }
      Say "  Carrying on from the last run, at $([math]::Floor($had / 1MB)) MB"
    }
    while ($true) {
      $http = "$(& curl.exe -fL --progress-bar --connect-timeout 20 --speed-limit 1 --speed-time 30 -C - -w '%{http_code}' -o $To $From)"
      $code = $LASTEXITCODE
      if ($code -eq 0) { return $true }
      $now = & $size
      # 33: the server can't send the rest of a file. 416: there is no rest, and the sum was wrong (a newer curl calls that done). Both start over.
      if ($now -gt 0 -and ($code -eq 33 -or $http -eq '416')) { Remove-Item $To; $now = 0; $dry++ }
      elseif ($now -gt $had) { $dry = 0 } else { $dry++ }
      $had = $now
      # 23: it can't write the file. 401 to 404: asking again won't change the answer.
      if ($code -eq 23 -or $http -match '^40[1-4]$' -or $dry -gt $waits.Count) { break }
      $wait = $waits[[math]::Max($dry - 1, 0)]
      Say "  The connection dropped at $([math]::Floor($had / 1MB)) MB. Carrying on in $wait s."
      Start-Sleep -Seconds $wait
    }
    $ui.code = $code
    if ($code -eq 23) { Say "The download couldn't be saved in $base. Check that the disk isn't full and run this again." }
    elseif ($had -gt 0) { Say "The download stopped at $([math]::Floor($had / 1MB)) MB. Check your connection and run this again: it carries on from there." }
    else { Say 'The download failed. Check your connection and run this again.' }
    return $false
  }

  # Runs a script as root in the Hive system. Base64, so neither Windows nor wsl.exe can mangle its quotes or line ends.
  function Invoke-InHive([string]$Script, [string]$User = 'root') {
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Script.Replace("`r", '')))
    return Quietly { & wsl.exe -d $distro -u $User -- sh -c "echo $b64 | base64 -d | sh" }
  }

  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' }

  # 1. WSL itself. Installing it needs an administrator and usually a restart.
  # Windows PowerShell turns a program's redirected stderr into an error under 'Stop', and old Windows has no wsl.exe at all.
  $wsl = $false
  try { $ErrorActionPreference = 'Continue'; & wsl.exe --status *> $null; $wsl = ($LASTEXITCODE -eq 0) } catch { } finally { $ErrorActionPreference = 'Stop' }
  # Can this PC hold the Hive's system? Asked before anything is downloaded or changed, and only when the system isn't there yet.
  # A check that can't run, or a value Windows doesn't give, stops nothing.
  $have = if ($wsl) { @(& wsl.exe -l -q) | ForEach-Object { ($_ -replace "`0", '').Trim() } } else { @() }
  $needUbuntu = $have -notcontains $distro
  if ($needUbuntu) {
    # With a hypervisor running, Windows says the firmware switch is off even when it's on, so both have to say no. Not on ARM.
    $off = $false
    if ($arch -eq 'amd64' -and $env:HIVE_SKIP_VIRT_CHECK -ne '1') {
      try {
        $fw = @(Get-CimInstance Win32_Processor -ErrorAction Stop | ForEach-Object { $_.VirtualizationFirmwareEnabled })
        $off = (Get-CimInstance Win32_ComputerSystem -ErrorAction Stop).HypervisorPresent -eq $false -and $fw.Count -and -not @($fw | Where-Object { $_ -ne $false }).Count
      } catch { }
    }
    if ($off) {
      Stage 'virtualization' 'virtualization is turned off'
      Say 'Virtualization is turned off on this PC, and the Hive needs it. Nothing was downloaded or changed.'
      Show-VirtHelp
      Say "If it's already on (Task Manager, Performance, CPU shows it), run this first: `$env:HIVE_SKIP_VIRT_CHECK = '1'"
      return
    }
    $needGB = if ("$env:HIVE_MIN_FREE_GB" -match '^\d{1,5}$') { [int]$env:HIVE_MIN_FREE_GB } else { 5 }  # a fresh install took 2.4 GB on Windows Server 2025 (2026-12-30); the rest is room for the first work
    $free = $null; $drive = [IO.Path]::GetPathRoot($base)
    try { $free = (New-Object IO.DriveInfo $drive).AvailableFreeSpace } catch { }
    if ($null -ne $free -and $free -lt $needGB * 1GB) {
      Stage 'disk' 'not enough free disk'
      Say "The Hive needs $needGB GB free on $drive and this PC has $([Math]::Floor($free / 1GB)) GB. Nothing was downloaded or changed. Free some space, then run this again."
      return
    }
  }
  if (-not $wsl) {
    Stage 'wsl-install' 'WSL did not install'
    Write-Host 'The Hive needs WSL 2, which Windows is about to install. Say yes to the prompt.'
    $manual = 'In an administrator PowerShell, run: wsl --install --no-distribution'
    try { $p = Start-Process wsl.exe -ArgumentList '--install', '--no-distribution' -Verb RunAs -Wait -PassThru }
    catch { Write-Host "WSL didn't install: $_"; Write-Host $manual; return }
    if ($p.ExitCode -ne 0) { $ui.code = $p.ExitCode; Write-Host "WSL didn't install (code $($p.ExitCode))."; Write-Host $manual; return }
    Stage $null; $ui.restart = $true
    Write-Host 'WSL is installed. Restart Windows, then run the same line again.'
    return
  }

  # The old Hive (v0.x), a program of its own under Programs. It's stopped and taken off first, or its hive would answer before this one.
  # Its folder is the backup: nothing is deleted from it. .hive\v2-import in it says how far this got: "pending", then "done".
  $oldDirs = @(foreach ($n in 'hive', 'hive-v0') {
    $d = Join-Path $env:LOCALAPPDATA "Programs\$n"
    $e = Join-Path $d "$n.exe"
    if ((Test-Path $e) -and ([Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($e)).Contains('hive-standalone-build'))) { $d }
  })
  $oldMark = Join-Path $base 'old-hive-root'
  $oldRoot = $null; $oldState = 'new'
  $oldFound = @()
  if (Test-Path $oldMark) { $oldFound += (Get-Content -Raw $oldMark).Trim() }
  $pointer = if ($env:APPDATA) { Join-Path $env:APPDATA 'hive\workspace' } else { '' }
  if ($pointer -and (Test-Path $pointer)) { $oldFound += (Get-Content -Raw $pointer).Trim() }
  $oldFound += (Join-Path $env:USERPROFILE 'hive')
  foreach ($r in $oldFound) {
    if (-not $r -or -not ((Test-Path (Join-Path $r '.hive\events.jsonl')) -or (Test-Path (Join-Path $r '.hive\config.json')))) { continue }
    $f = Join-Path $r '.hive\v2-import'
    $st = if (Test-Path $f) { (Get-Content -Raw $f).Trim() } else { 'new' }
    if ($st -eq 'done') { continue }
    $oldRoot = $r; $oldState = $st; break
  }
  if ($oldDirs.Count -or $oldRoot) {
    if ($oldState -eq 'pending') { Write-Host "Carrying on with the old Hive from the last run. Its folder is at $oldRoot." }
    else {
      Write-Host ''
      Write-Host 'Found an old Hive (v0.x):'
      foreach ($d in $oldDirs) { Write-Host "  program: $d" }
      if ($oldRoot) { Write-Host "  folder: $oldRoot" }
      Write-Host ''
      Write-Host "It will be stopped and removed first, so both don't run side by side. Agents in the middle of a turn may finish that turn."
      if ($oldRoot) {
        Write-Host 'Then these are copied into the new Hive: projects with their git history, the knowledge base, goals, and chats as pages to read.'
        Write-Host "They don't come: sign-ins, tokens and keys (you sign in again), past runs, task lists and schedules, and agents' checkouts."
        Write-Host "The old folder is your backup and stays where it is. Delete it when you're happy."
      }
      Write-Host ''
      if ($env:HIVE_ACCEPT -ne '1') {
        $answer = try { Read-Host 'Type yes to remove the old Hive and install the new one' } catch { '' }
        if ($answer -ne 'yes') { Stage $null; Write-Host 'Nothing changed. To accept with no question, set HIVE_ACCEPT=1'; return }
      }
    }
  }

  # 2. Our own Linux system, from Ubuntu's published image, checked against Ubuntu's published sums.
  $ui.total = 4 + [int][bool]$needUbuntu + [int][bool]$oldDirs.Count + [int][bool]$oldRoot
  if ($needUbuntu) {
    $name = "ubuntu-noble-wsl-$arch-wsl.rootfs.tar.gz"
    $url = "https://cloud-images.ubuntu.com/wsl/releases/24.04/current"
    $image = Join-Path $base $name
    Step 'Getting Ubuntu (about 350 MB)' -NoTick  # curl draws its own bar
    Stage 'ubuntu-download' 'the Ubuntu download failed'
    # The sums come first: the unfinished file is named after the one it must have, so a rerun carries on with it, and never with an older image's.
    $want = ''
    foreach ($wait in 2, 5, 15, 0) {
      $sums = @(& curl.exe -fsSL --connect-timeout 20 -m 60 "$url/SHA256SUMS"); $ui.code = $LASTEXITCODE
      if ($ui.code -eq 0) { break }
      Start-Sleep -Seconds $wait
    }
    if ($ui.code -ne 0) { Say "The download failed. Check your connection and run this again."; return }
    $want = "$(($sums | Where-Object { $_ -match ('^[0-9a-f]{64}\s.*' + [regex]::Escape($name) + '$') } | Select-Object -First 1) -replace '\s.*', '')".ToLower()
    if (-not $want) { Stage 'ubuntu-checksum' 'the Ubuntu checksum did not match'; Say "Ubuntu's list of checksums didn't come through, so nothing was downloaded. If this network has a sign-in page, sign in, then run this again."; return }
    $part = Join-Path $base "$name.$($want.Substring(0, 12)).part"
    Get-ChildItem $base -Filter 'ubuntu-noble-wsl-*' | Where-Object { $_.FullName -ne $part } | Remove-Item -Force -ErrorAction SilentlyContinue
    # A part kept from an earlier run may be damaged: then it goes, and the file is fetched whole, once.
    foreach ($kept in (Test-Path $part), $false) {
      if (-not (Get-Part $part "$url/$name" $want)) { return }
      $right = (Get-FileHash -Algorithm SHA256 $part).Hash.ToLower() -eq $want
      if ($right) { break }
      Remove-Item $part
      if (-not $kept) { break }
      Say "  What the last run left was damaged. Getting it all again."
    }
    if (-not $right) { Stage 'ubuntu-checksum' 'the Ubuntu checksum did not match'; Say "The download doesn't match Ubuntu's checksum, so it was deleted. Run this again."; return }
    Move-Item -Force $part $image
    Show-Line '  Unpacking it'
    Stage 'wsl-import' 'WSL could not create the system'
    $code = Quietly { & wsl.exe --import $distro (Join-Path $base 'system') $image --version 2 }
    Remove-Item -ErrorAction SilentlyContinue $image
    if ($code -ne 0) {
      $ui.code = $code
      # 0x80370102 (HCS_E_HYPERV_NOT_INSTALLED): Windows can't start any virtual machine.
      if ((Get-Content -Raw -ErrorAction SilentlyContinue $log) -match '0x80370102|HYPERV_NOT_INSTALLED') {
        Stage 'virtualization' 'WSL could not start a virtual machine'; $ui.code = $code
        Say "Windows can't start the Hive's system, because virtualization is off or a Windows feature it needs is."
        Show-VirtHelp
        Say 'If it is on already: press Start, type Windows features, open "Turn Windows features on or off", tick Virtual Machine Platform, press OK and restart.'
        Say "What Windows printed is in $log"
        return
      }
      Fail "WSL couldn't create the system (code $code). If you've just installed WSL, restart Windows and run this again. Otherwise try: wsl --update"; return
    }
  }

  # 3. Cut it off from Windows and turn systemd on. wsl.conf is read when the system starts, so restart it.
  $conf = @'
cat > /etc/wsl.conf <<'CONF'
[boot]
systemd=true
[automount]
enabled=false
mountFsTab=false
[interop]
enabled=false
appendWindowsPath=false
CONF
'@
  # Ubuntu's wsl-pro.service looks for the Windows-side Ubuntu Pro agent; with interop off it can't reach it and restarts every 2 s, so it is masked.
  # wsl.conf leaves other ways to the Windows side open to ordinary users: the GPU device, the desktop's sockets, and running .exe files. Root still has them. /mnt/wsl stays open: /etc/resolv.conf lives there, and closing it stops DNS.
  $block = @'
cat > /etc/udev/rules.d/99-hive.rules <<'CONF'
KERNEL=="dxg", MODE="0600"
CONF
cat > /etc/systemd/system/hive-no-windows.service <<'CONF'
[Unit]
Description=Keep the users of this system away from Windows
After=systemd-udev-trigger.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'chmod 600 /dev/dxg; chmod 700 /run/WSL /mnt/wslg; umount -l /tmp/.X11-unix; echo 0 > /proc/sys/fs/binfmt_misc/WSLInterop; true'
[Install]
WantedBy=multi-user.target
CONF
ln -sf /etc/systemd/system/hive-no-windows.service /etc/systemd/system/multi-user.target.wants/hive-no-windows.service
ln -sf /dev/null /etc/systemd/system/wsl-pro.service
'@
  Step 'Preparing the Hive system'
  Stage 'configure' 'configuring the Hive system failed'
  # A rerun that finds this already in place leaves the system up, so agents at work aren't killed.
  $set = (Invoke-InHive "grep -qx 'enabled=false' /etc/wsl.conf && grep -q '^\[interop\]' /etc/wsl.conf && test -d /run/systemd/system") -eq 0
  if (-not $set) {
    if ((Invoke-InHive ($conf + "`n" + $block)) -ne 0) { Fail "Couldn't configure the Hive system."; return }
    & wsl.exe --terminate $distro | Out-Null
  } elseif ((Invoke-InHive "test -e /etc/systemd/system/hive-no-windows.service") -ne 0) {
    # A Hive from before this block: put it in with no restart, since starting again after a terminate can fail until wsl --shutdown.
    if ((Invoke-InHive ($block + "`nudevadm control --reload; systemctl daemon-reload; systemctl start hive-no-windows")) -ne 0) { Fail "Couldn't configure the Hive system."; return }
  }
  $up = $false
  foreach ($i in 1..30) {
    & wsl.exe -d $distro -u root -- test -d /run/systemd/system | Out-Null
    if ($LASTEXITCODE -eq 0) { $up = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $up) { Say "The Hive system didn't start. Run: wsl --shutdown   then run this again. If it still fails, update WSL with: wsl --update"; return }

  if ($oldDirs.Count -or $oldRoot) {
    if ($oldRoot) {
      [IO.File]::WriteAllText($oldMark, $oldRoot)
      [IO.File]::WriteAllText((Join-Path $oldRoot '.hive\v2-import'), 'pending')
    }
    if ($oldDirs.Count) { Step 'Stopping the old Hive' }
    foreach ($d in $oldDirs) {
      foreach ($e in @(Get-ChildItem $d -Filter 'hive*.exe')) {
        $ErrorActionPreference = 'Continue'
        try { & $e.FullName uninstall *> $null } catch { } finally { $ErrorActionPreference = 'Stop' }
        Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $e.FullName } | Stop-Process -Force -ErrorAction SilentlyContinue
      }
      foreach ($i in 1..10) { try { Remove-Item -Recurse -Force $d; break } catch { Start-Sleep -Seconds 1 } }
      if (Test-Path $d) { Say "Couldn't remove $d, because something is still using it. Close it, restart Windows if you need to, and run this again."; return }
      # Off the Path, keeping its kind, so %VARS% in the other entries still expand.
      try {
        $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
        $raw = [string]$k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
        $keep = @($raw -split ';' | Where-Object { $_ -and ([Environment]::ExpandEnvironmentVariables($_).TrimEnd('\') -ne $d) })
        if ($keep.Count -ne @($raw -split ';' | Where-Object { $_ }).Count) { $k.SetValue('Path', ($keep -join ';'), $k.GetValueKind('Path')) }
        $k.Close()
      } catch { Note "Couldn't take $d off your PATH: $_" }
      $env:Path = (@($env:Path -split ';' | Where-Object { $_.TrimEnd('\') -ne $d }) -join ';')
    }
  }

  # 4. The Linux installer does the rest. It updates a Hive that's already there.
  $halfway = if ($oldDirs.Count -or $oldRoot) { " The old Hive is stopped$(if ($oldRoot) { ", and its folder is whole at $oldRoot" }). Running this again carries on." } else { '' }
  Step 'Setting up the Hive, Claude Code and Codex'
  Stage 'vm-install' 'the install inside the Hive system failed'
  # To a file first, because a failed curl piped into sh looks like success. HIVE_INSIDE keeps the Linux installer from printing an ending of its own.
  # HIVE_REPORT=1 (or 0) set in PowerShell says yes (or no) to sending a failure to the Hive's makers, as on Linux. If it stops on Windows or a Mac before Linux starts, only the step and the error go, with no log.
  $report = if ($env:HIVE_REPORT -in '0', '1') { "HIVE_REPORT=$($env:HIVE_REPORT) " } else { '' }
  # The desktop app's public key (signed from the start, step 2), for root in the Hive system to pin. It goes into a shell line, so only
  # a 65-byte key in base64url (letters, digits, - and _) is passed; anything else is dropped.
  # HIVE_SETUP_CHECKIN=1 (or 0): the app's first-screen box "Tell Hive's makers how far setup gets" (projects/hive-app/SETUP-STARTED.md).
  $checkin = if ($env:HIVE_SETUP_CHECKIN -in '0', '1') { "HIVE_SETUP_CHECKIN=$($env:HIVE_SETUP_CHECKIN) " } else { '' }
  $appKey = if ("$env:HIVE_APP_KEY" -cmatch '\A[A-Za-z0-9_-]{87}\z') { "HIVE_APP_KEY=$($env:HIVE_APP_KEY) " } else { '' }
  # GitHub answers 429 when it has had too many downloads from one address. The connection is fine then, so the last line says to wait. --retry-max-time: a server that says "come back in an hour" is not waited for. curl then stops with exit code 0 and no file (seen with 8.18), so -s looks for the file.
  $getIt = 'f=$(mktemp) && { code=$(curl -fsSL --retry 4 --retry-delay 10 --retry-max-time 300 -w "%{http_code}" ' + $site + '/install.sh -o "$f") && [ -s "$f" ] || { c=$?; [ "$code" != 429 ] || echo "hive: the download site is refusing downloads for now, because too many came at once. Wait a few minutes, then run the same line again"; rm -f "$f"; exit $c; }; } && ' + $report + $checkin + $appKey + 'HIVE_USER=' + $hu + ' HIVE_HOST=windows HIVE_INSIDE=1 sh "$f"; c=$?; rm -f "$f"; exit $c'
  $c = Invoke-InHive $getIt
  if ($c -eq 0) { Stage $null }
  if ($c -ne 0) { $ui.code = $c; Fail "The install inside the Hive system failed; the lines below say why. Fix that and run this again.$halfway"; return }

  # Bring its things across: to a file first, because the Hive system can't see Windows drives, and a pipe through PowerShell would corrupt it.
  if ($oldRoot) {
    Step "Bringing your old Hive's things across"
    $work = Join-Path $base 'old-hive-work'
    if (Test-Path $work) { Remove-Item -Recurse -Force $work }
    New-Item -ItemType Directory -Force $work | Out-Null
    $journal = Join-Path $oldRoot '.hive\events.jsonl'
    $lines = if (Test-Path $journal) { [IO.File]::ReadLines($journal) | Where-Object { $_.Contains('"kind":"project.') } } else { @() }
    [IO.File]::WriteAllLines((Join-Path $work 'projects.jsonl'), [string[]]@($lines))
    $items = @(foreach ($p in 'projects', '.hive/kb', '.hive/chats', '.hive/config.json') { if (Test-Path (Join-Path $oldRoot $p)) { $p } })
    $tar = Join-Path $env:windir 'System32\tar.exe'
    if (-not (Test-Path $tar)) { $tar = 'tar.exe' }
    $code = Quietly { & $tar -c -f (Join-Path $work 'old.tar') --exclude 'projects/*/.checkouts' -C $oldRoot @items -C $work projects.jsonl }
    if ($code -ne 0) { Fail "Couldn't read all of the old Hive's things.$halfway"; return }
    $s = '$HOME/.old-hive-incoming'
    if ((Invoke-InHive "chmod -R u+w $s 2>/dev/null; rm -rf $s; mkdir -p $s" $hu) -ne 0) { Fail "Couldn't get the new Hive ready for them.$halfway"; return }
    Push-Location $work
    try { $code = Quietly { & cmd.exe /c "wsl.exe -d $distro -u $hu --cd ~ -- tar x --no-same-owner -f - -C .old-hive-incoming < old.tar" } } finally { Pop-Location }
    if ($code -ne 0) { Fail "Couldn't copy the old Hive's things in.$halfway"; return }
    $back = $oldRoot.Replace("'", "'\''")
    # Its summary (counts and names, no values) is for reading, so it shows.
    $ui.show = $true
    $code = Invoke-InHive "cd && python3 -I core/import-old.py $s '$back'" $hu
    $ui.show = $false
    if ($code -ne 0) { Fail "Couldn't sort out the old Hive's things.$halfway"; return }
    [IO.File]::WriteAllText((Join-Path $oldRoot '.hive\v2-import'), 'done')
    Remove-Item -ErrorAction SilentlyContinue $oldMark
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $work
  }

  # 5. A hive command for Windows.
  Step 'Adding the hive command'
  New-Item -ItemType Directory -Force $bin | Out-Null
  $cmdFile = Join-Path $bin "$cmdName.cmd"
  # One command name can't serve two Hives (users work and hive-work would both make hive-work).
  if ((Test-Path $cmdFile) -and -not (Select-String -Quiet -SimpleMatch -Pattern " -u $hu " -Path $cmdFile)) { Fail "$cmdFile already opens another Hive, so I left it. Pick another HIVE_USER."; return }
  # hive ARGS runs in the Hive as its user; hive shell [NAME] is a terminal in a Hive's home as its user (this one's when no name is given).
  # The first " -u NAME " in the file is this command's Hive: remove.ps1 reads it, and the shell line's -u %u% never matches.
  # No quotes round %u%: wsl.exe keeps them as part of the name (getpwnam("hive-work") failed, User not found).
  $cmdText = (@(
    '@echo off', 'setlocal',
    'if /i "%~1"=="shell" goto shell',
    'wsl.exe -d {0} -u {1} --cd ~ -- bash -lc "hive %*"',
    'exit /b %errorlevel%',
    ':shell',
    'if not "%~3"=="" goto usage',
    'if "%~2"=="" (set "u={1}") else (set "u=%~2")',
    'if /i "%u%"=="root" goto usage',
    'if not "%u%"=="%u: =%" goto usage',
    'wsl.exe -d {0} -u %u% --cd ~',
    'exit /b %errorlevel%',
    ':usage',
    'echo usage: %~n0 shell [NAME], with NAME a Hive''s user name, not root 1>&2',
    'exit /b 2'
  ) -join "`r`n") -f $distro, $hu
  [IO.File]::WriteAllText($cmdFile, $cmdText + "`r`n", [Text.Encoding]::ASCII)
  try {
    $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
    $raw = [string]$k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if (($raw -split ';') -notcontains $bin) {
      $kind = if ($k.GetValueNames() -contains 'Path') { $k.GetValueKind('Path') } else { 'ExpandString' }
      $k.SetValue('Path', (($raw.TrimEnd(';'), $bin | Where-Object { $_ }) -join ';'), $kind)
      [Environment]::SetEnvironmentVariable('HIVE_PATH_CHANGED', $null, 'User')  # tells new windows the PATH changed
    }
    $k.Close()
    $env:Path = "$env:Path;$bin"
  } catch { Note "Couldn't add the hive command to your PATH: $_" }

  Step 'Starting the Hive'
  # 6. WSL stops a system with nothing attached, so a hidden process keeps it up from sign-in on.
  # As root, not as a Hive's user: one keep-alive serves every Hive in the system, and still works once any one Hive is removed.
  # That process ends when WSL itself stops (its own update, wsl --shutdown, Docker Desktop), and nothing brought the Hive back
  # before the next sign-in, so a loop starts it again a minute later. One loop per sign-in: a second one only
  # holds the system up once, for the icon clicked while the loop waits. The loop ends once the Hive is removed.
  $stay = 'wsl.exe -d ' + $distro + ' -u root --exec sleep infinity'
  # It also puts the Hive's notices on this screen, since the Hive has no way to Windows: every 15 minutes it looks whether the
  # starter has touched ~/.hive/desktop-notice (starter.py desktop_notice). It reads no words from the Hive, only that exit code,
  # shows the same fixed sentence, and at most one in 20 hours. With the desktop app open it stays quiet: the app shows its own.
  # And it looks every minute whether each Hive's page still answers on this PC. When WSL's port relay (wslrelay.exe) dies, WSL never
  # starts it again: the page stayed dead while the app inside was fine, and restarting only this Linux system didn't help (GitHub's Windows,
  # 2027-01-02). All of WSL has to stop. That cuts off running agents, and the Hive picks them up again. So it does it only after two misses in
  # a row, when the page does answer inside and 15 seconds later still not here (after a freeze or an update both answer), at most once in
  # 6 hours, and only for a page that has answered here since the last time: a PC where it never can is left alone. With another Linux system
  # running (Docker Desktop is one), or a list of them it can't read, it stops nothing, since that work isn't ours: it tells the owner.
  # No quotes of either kind in $due: Windows PowerShell drops them on the way to wsl.exe.
  $due = 's=/var/lib/hive-notice; find $s -mmin -1200 2>/dev/null | grep -q . && exit 1; for f in /home/*/.hive/desktop-notice; do test -f $f || continue; test -e $s && ! test $f -nt $s && continue; touch $s; exit 10; done; exit 1'
  $keepBody = @(
    "function L(`$m) { [IO.File]::AppendAllText('$base\keep-trace.txt', (Get-Date -Format 'HH:mm:ss.fff') + ' ' + `$PID + ' ' + `$m + [Environment]::NewLine) }",
    "L 'script begins'",
    "`$ErrorActionPreference = 'Stop'",
    "`$first = `$false; `$one = New-Object Threading.Mutex(`$true, 'Local\HiveKeep', [ref]`$first)",
    "L ('first: ' + `$first)",
    "if (-not `$first) { $stay; L ('stay ended ' + `$LASTEXITCODE); exit }",
    "`$ErrorActionPreference = 'Continue'; `$env:WSL_UTF8 = '1'",
    "function Show-Notice(`$head = 'Your Hive needs you', `$body = 'Its agents may have stopped, often because the Claude sign-in ended. Click the Hive icon on your Desktop.') {",
    "  try {",
    "    `$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
    "    `$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
    "    `$w = `$x.GetElementsByTagName('text')",
    "    `$null = `$w.Item(0).AppendChild(`$x.CreateTextNode(`$head))",
    "    `$null = `$w.Item(1).AppendChild(`$x.CreateTextNode(`$body))",
    "    `$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'",
    "    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier(`$app).Show([Windows.UI.Notifications.ToastNotification]::new(`$x))",
    "  } catch { }",
    "}",
    "`$seen = @{}; `$ports = @()",
    "while (`$true) {",
    "  `$up = Start-Process wsl.exe -ArgumentList '$($stay -replace '^wsl.exe ', '')' -NoNewWindow -PassThru; `$n = 0; `$miss = 0; `$again = `$false; L ('wsl started ' + `$up.Id)",
    "  while (`$up -and -not `$up.WaitForExit(60000)) {",
    "    if (`$n % 15 -eq 0) { `$ports = @(wsl.exe -d $distro -u root --exec cat /var/lib/hive/ports | ForEach-Object { if (`$_ -match '^\S+ (\d+)\s*`$') { `$Matches[1] } }) }",
    "    `$n++; `$dead = @()",
    "    foreach (`$p in `$ports) { curl.exe -s -m 5 --noproxy localhost -o NUL http://localhost:`$p/login; if (`$LASTEXITCODE -eq 0) { `$seen[`$p] = 1 } elseif (`$seen[`$p]) { `$dead += `$p } }",
    "    if (`$dead) { `$miss++ } else { `$miss = 0 }",
    "    if (`$miss -ge 2) {",
    "      foreach (`$p in `$dead) { wsl.exe -d $distro -u root --exec curl -s -m 5 -o /dev/null http://127.0.0.1:`$p/login; if (`$LASTEXITCODE -eq 0) { Start-Sleep 15; curl.exe -s -m 5 --noproxy localhost -o NUL http://localhost:`$p/login; if (`$LASTEXITCODE -ne 0) { `$again = `$true } } }",
    "      if (`$again) {",
    "        `$seen = @{}; `$miss = 0",
    "        `$run = @(wsl.exe -l --running -q | ForEach-Object { (`$_ -replace [char]0, '').Trim() } | Where-Object { `$_ }); `$last = `$PSCommandPath + '.restarted'",
    "        `$not = if (`$run -notcontains '$distro') { 'the list of running Linux systems could not be read' } elseif (`$run | Where-Object { `$_ -ne '$distro' }) { 'another Linux system is running' } elseif ((Test-Path -LiteralPath `$last) -and (Get-Item -LiteralPath `$last).LastWriteTime -gt (Get-Date).AddHours(-6)) { 'WSL was restarted for this less than 6 hours ago' }",
    "        `$did = if (`$not) { `$not + ', so nothing was restarted' } else { 'WSL was restarted' }",
    "        try { Add-Content -LiteralPath (`$PSCommandPath + '.log') ((Get-Date -Format s) + ' the page did not answer on this PC and did inside: ' + `$did); if (-not `$not) { Set-Content -LiteralPath `$last 1 -ErrorAction Stop } } catch { `$not = 'no mark' }",
    "        if (`$not) { `$again = `$false; Show-Notice 'Your Hive page lost its link to this PC' 'Your agents still run. Restart the PC to open the page again.' }",
    "        else { wsl.exe -d $distro -u root --exec sync; wsl.exe --shutdown | Out-Null; break }",
    "      }",
    "    }",
    "    if (`$n % 15 -or (Get-Process -Name Hive -ErrorAction SilentlyContinue)) { continue }",
    "    wsl.exe -d $distro -u root --exec sh -c '$due' | Out-Null",
    "    if (`$LASTEXITCODE -eq 10) { Show-Notice }",
    "  }",
    "  L ('wsl ended ' + `$up.ExitCode + ' script there: ' + (Test-Path -LiteralPath `$PSCommandPath))",
    "  if (-not (Test-Path -LiteralPath `$PSCommandPath)) { exit }",
    "  `$have = @(wsl.exe -l -q | ForEach-Object { (`$_ -replace [char]0, '').Trim() })",
    "  L ('list ' + `$LASTEXITCODE + ' [' + (`$have -join '|') + ']')",
    "  if (`$LASTEXITCODE -eq 0 -and `$have -notcontains '$distro') { exit }",
    "  if (-not `$again) { Start-Sleep 60 }",
    "}"
  )
  # A PC whose rules refuse script files keeps the plain process. No quotes in it: it goes into a shortcut and into a script.
  $keep = '--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -Command try { & $env:LOCALAPPDATA\Hive\bin\hive-keep.ps1 } catch { $_ | Out-File -Append $env:LOCALAPPDATA\Hive\keep-catch.txt; ' + $stay + ' }'
  try { Set-Content -Encoding ASCII (Join-Path $bin 'hive-keep.ps1') $keepBody } catch { $keep = '--headless ' + $stay }
  $conhost = Join-Path $env:windir 'System32\conhost.exe'
  # A shortcut is saved under a plain path and then copied into place: Windows' shortcut maker can't write to a path with
  # letters outside the PC's own code page, such as a user named Lukasz in Polish letters on an English Windows.
  function Save-Link([string]$Folder, [string]$Target, [string]$Arguments, [string]$Icon) {
    $to = [Environment]::GetFolderPath($Folder, 'Create')
    if (-not $to) { throw "Windows names no $Folder folder for this account" }
    $tmp = Join-Path $env:ProgramData ('hive-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory $tmp | Out-Null
    try {
      $s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $tmp 'Hive.lnk'))
      $s.TargetPath = $Target; $s.Arguments = $Arguments
      if ($Folder -ne 'Startup') { $s.WindowStyle = 7; $s.Description = 'Open the Hive' }
      if ($Icon) { $s.IconLocation = $Icon }
      $s.Save()
      Copy-Item -LiteralPath (Join-Path $tmp 'Hive.lnk') -Destination (Join-Path $to 'Hive.lnk') -Force
    } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  }
  # Running this line again brings a new loop, and the old one still runs with the script it read when it began: the new one would step aside for it
  # until the next sign-in. So the old one goes first. Only this sign-in's, and the system stays up in the seconds between.
  try {
    $here = (Get-Process -Id $PID).SessionId
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction Stop |
      Where-Object { $_.SessionId -eq $here -and $_.ProcessId -ne $PID -and $_.CommandLine -like '*\Hive\bin\hive-keep.ps1*' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; Wait-Process -Id $_.ProcessId -Timeout 20 -ErrorAction SilentlyContinue }   # gone before the new one asks for its name
  } catch { }
  try { Start-Process $conhost -ArgumentList $keep } catch { Note "Couldn't keep the Hive running in the background: $_. It runs while a hive window is open." }
  try { Save-Link 'Startup' $conhost $keep } catch { Note "Couldn't set the Hive to start when you sign in: $_. After a restart, run hive open in a window." }
  # The Hive asks the owner of an older install to run this line again (update.py keep_note). This mark says it has been.
  try { & wsl.exe -d $distro -u root --exec touch /etc/hive-keep 2>$null | Out-Null } catch { }

  # 6b. A Hive icon in the Start menu and on the Desktop: it wakes the Hive if stopped, waits, then opens the app.
  # The desktop app (HIVE_FROM_APP=1) has its own icons with the same name, so it skips these. They open the first Hive; another opens from the desktop app or its command.
  if ($env:HIVE_FROM_APP -ne '1' -and $hu -eq 'hive') { try {
    $ico = Join-Path $bin 'Hive.ico'
    # As text over the pipe: the Hive's system has no way to Windows' drives.
    try { [IO.File]::WriteAllBytes($ico, [Convert]::FromBase64String((& wsl.exe -d $distro -u $hu --cd ~ -- bash -lc 'base64 -w0 ~/modules/dash/web/icons/hive.ico' 2>$null | Select-Object -Last 1))) } catch { }
    $launch = Join-Path $bin 'hive-open.ps1'
    $body = @(
      "`$ErrorActionPreference = 'SilentlyContinue'",
      "`$app = Join-Path `$env:LOCALAPPDATA 'Programs\hive-app\Hive.exe'",
      "if (Test-Path `$app) { Start-Process `$app; exit }",
      "Start-Process '$conhost' -ArgumentList '$keep' -WindowStyle Hidden",
      "`$u = (& wsl.exe -d $distro -u $hu --cd ~ -- bash -lc 'hive open --print' | Select-Object -First 1)",
      "if (`$u -like 'http*') { Start-Process `$u } else { Write-Host 'The Hive did not start. Open a window and run: hive open'; Start-Sleep 8 }"
    )
    Set-Content -Encoding ASCII $launch $body
    $ps = Join-Path $env:windir 'System32\WindowsPowerShell\v1.0\powershell.exe'
    # The shortcut names the folder through LOCALAPPDATA, never spelled out: it would lose the same letters.
    $open = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "& (Join-Path $env:LOCALAPPDATA ''Hive\bin\hive-open.ps1'')"'
    $icon = if (Test-Path -LiteralPath $ico) { '%LOCALAPPDATA%\Hive\bin\Hive.ico' } else { '' }
    foreach ($folder in 'Programs', 'DesktopDirectory') { Save-Link $folder $ps $open $icon }
  } catch { Note "Couldn't add the Hive icon: $_. Run hive open in a window instead." } }

  # 7. Open the app.
  $address = (& wsl.exe -d $distro -u $hu --cd ~ -- bash -lc 'hive web 2>/dev/null' | Select-Object -First 1)
  End-Line
  Write-Host ''
  if ($oldRoot) {
    Write-Host "What came and what didn't: kb/old-hive/README.md in the new Hive."
    Write-Host "Your old folder is still at $oldRoot. Delete it when you're happy."
  }
  Write-Host 'The Hive is installed. This address is the key to it, so keep it to yourself:'
  if ($address) { Write-Host "  $address" } else { Write-Host "  (it didn't print just now: wait a minute, then run: hive web)" }
  if ($hu -eq 'hive') { Write-Host 'To open it again, click the Hive icon on your Desktop or in the Start menu.' }
  else { Write-Host "To open it again, add it in the Hive desktop app, or see its address with: $cmdName web" }
  Write-Host 'Code, issues and updates: https://github.com/ihsan-sa/hive (a star there helps others find it).'
  # Inside the Hive, Windows is switched off. The loop above says at most once in 20 hours that the Hive needs its owner; only the desktop app says what for, and shows a question too.
  if ($env:HIVE_FROM_APP -ne '1' -and -not (Test-Path (Join-Path $env:LOCALAPPDATA 'Programs\hive-app\Hive.exe'))) { Write-Host 'To hear when the Hive needs you (a question, a sign-in that stopped working), get the Hive desktop app: https://hivelab.ca/download/' }
  # The desktop app (HIVE_FROM_APP=1) shows the Hive in its own window, so no browser tab beside it.
  if ($env:HIVE_FROM_APP -ne '1' -and ($address -like 'http://localhost*' -or $address -like 'http://127.0.0.1*')) { try { Start-Process $address } catch { } }
}

# How it talks: numbered steps, a dot every 5 seconds while one runs, and the commands' own output in the log.
& {
  $ui = @{ n = 0; total = 0; open = $false; tick = $null; show = $false; held = @(); stage = $null; why = ''; code = 1; ended = $false; restart = $false }
  function Stop-Tick { if ($ui.tick) { try { $ui.tick.Stop(); $ui.tick.Dispose() } catch { }; $ui.tick = $null } }
  # In a runspace of its own, so it ticks while a program runs here. If Windows' policy refuses one, there are just no dots.
  function Start-Tick {
    try {
      $t = [powershell]::Create()
      [void]$t.AddScript('$i = 0; while ($true) { [Threading.Thread]::Sleep(500); if (++$i % 10 -eq 0) { [Console]::Write(".") } }')
      [void]$t.BeginInvoke()
      $ui.tick = $t
    } catch { }
  }
  function End-Line {
    Stop-Tick
    if ($ui.open) { [Console]::WriteLine(); $ui.open = $false }
    foreach ($h in $ui.held) { Write-Host $h }
    $ui.held = @()
  }
  function Show-Line([string]$Text) { End-Line; Write-Host "$Text " -NoNewline; $ui.open = $true; Start-Tick }
  function Step([string]$Text, [switch]$NoTick) {
    $ui.n++
    $t = "[$($ui.n)/$($ui.total)] $Text"
    if ($NoTick) { End-Line; Write-Host $t } else { Show-Line $t }
  }
  # Where an install that stops before Linux starts in the Hive system can be told to the Hive's makers, only with a yes: asked here, or HIVE_REPORT=1 where there's none (HIVE_REPORT=0 never asks). If it stops on Windows or a Mac before Linux starts, only the step and the error go, with no log.
  # It holds only the stage that stopped, a fixed label for it, the exit code, the version and the OS family and chip, and no log, names, folders or printed text: this script has no scrub, so it sends nothing it didn't write itself.
  # Ctrl-C, a refusal or an answer other than yes sends nothing. A stop inside the Hive system's own install is asked about by that install when it has a terminal, which this has not; so this asks, and sends the same fixed words.
  function Stage([string]$Name, [string]$Why) { $ui.stage = $Name; $ui.why = $Why; $ui.code = 1 }
  function Send-Stop {
    if (-not $ui.stage) { return }
    $url = if ($env:HIVE_SHARE_URL) { $env:HIVE_SHARE_URL } else { 'https://hive-reports.ihsan.cc/v1/report' }
    if ($url -notlike 'http*') { return }
    if ($env:HIVE_REPORT -eq '0') { return }
    if ($ui.stage -eq 'vm-install' -and $env:HIVE_REPORT -eq '1') { return }
    if ($env:HIVE_REPORT -ne '1') {
      if ([Console]::IsInputRedirected) { return }
      $a = try { Read-Host "Send this failure to the Hive's makers so they can fix it? It holds the installer version, the step that failed, a short error label, and the OS and chip type. No log, names or folders. Type y to send" } catch { '' }
      if ($a -notin 'y', 'yes') { return }
    }
    $code = if ("$($ui.code)" -match '^-?\d{1,10}$') { [int]$ui.code } else { 1 }
    $chip = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'aarch64' } else { 'x86_64' }
    $ref = 'i' + [guid]::NewGuid().ToString('N').Substring(0, 15)
    $body = @{ install = $ref; version = '0'; type = 'failure'; kind = 'install'; os = "windows/$chip"; message = "install stopped at $($ui.stage): $($ui.why) (exit $code)" } | ConvertTo-Json -Compress
    try { Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body -TimeoutSec 20 | Out-Null; Say "Sent, thank you. If you open an issue, this is its reference: $ref" }
    catch { Say 'Could not send it just now.' }
  }
  # A stop at one of these stages also asks the site once, as the Linux line does at its end: windows/failed-<stage>, or restart when WSL
  # was just installed and Windows has to restart, in the address and nothing else (no id, no log, no answer read), with no question.
  # HIVE_REPORT=0 sends nothing, nor does a run the desktop app started (it counts its own). The Linux line inside tells its own end.
  function Send-Step {
    $how = if ($ui.restart) { 'restart' } elseif ($ui.stage -and $ui.stage -ne 'vm-install') { "failed-$($ui.stage)" } else { return }
    $url = if ($env:HIVE_STEP_URL) { $env:HIVE_STEP_URL } else { 'https://hivelab.ca/install-step' }
    if ($url -notlike 'http*' -or $env:HIVE_REPORT -eq '0' -or $env:HIVE_FROM_APP -eq '1') { return }
    $ErrorActionPreference = 'Continue'
    & curl.exe -fsS -m 5 -o NUL "$url/windows/$how" *> $null
  }
  function Say([string]$Text) { End-Line; Write-Host $Text }
  # Microsoft's own way into the firmware menu (support.microsoft.com, "Enable virtualization on Windows").
  function Show-VirtHelp {
    Say 'To turn it on:'
    Say '  1. In Settings, open System > Recovery (Windows 10: Update & Security > Recovery) and press Restart now under Advanced startup.'
    Say '  2. Choose Troubleshoot > Advanced options > UEFI Firmware Settings > Restart.'
    Say '  3. In the menu that opens, turn on Intel Virtualization Technology (VT-x), or SVM Mode on an AMD PC. Save and exit.'
    Say '  4. Back in Windows, run this again.'
  }
  # Something to read in the middle of a step waits under that step's line, so the dots stay on one line.
  function Note([string]$Text) { if ($ui.open) { $ui.held += $Text } else { Write-Host $Text } }
  function Fail([string]$Text) {
    Say $Text
    $last = @(Get-Content -ErrorAction SilentlyContinue -Encoding UTF8 -Tail 15 $log)
    if ($last.Count) {
      Write-Host 'The last lines of what it printed:'
      foreach ($l in $last) { Write-Host "  $l" }
      Write-Host "All of it: $log"
    }
  }
  function Write-Log {
    process {
      $line = "$_"
      [IO.File]::AppendAllText($log, "$line`n")
      if ($line.StartsWith('NOTE: ')) { Note $line.Substring(6) } elseif ($ui.show) { Note $line }
    }
  }
  # Runs a command, its output going to the log, and gives back its exit code. Windows PowerShell turns a program's redirected stderr into an error under 'Stop'.
  function Quietly([scriptblock]$Run) {
    $ErrorActionPreference = 'Continue'
    & $Run 2>&1 | Write-Log
    return $LASTEXITCODE
  }
  # Windows' console reads programs' output in the old code page unless told otherwise, and programs inside Linux write UTF-8. Your window gets its own setting back after.
  $enc = $null
  try { $enc = [Console]::OutputEncoding; [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch { }
  try { Install-Hive; $ui.ended = $true }
  catch { if ($_.Exception -isnot [Management.Automation.PipelineStoppedException]) { $ui.ended = $true }; throw }
  finally {
    End-Line
    if ($ui.ended) { try { Send-Step } catch { }; try { Send-Stop } catch { } }
    if ($enc) { try { [Console]::OutputEncoding = $enc } catch { } }
  }
}
