#!/bin/bash
# On a GitHub Mac (macos-15-intel, the one kind that can run a VM): does the Hive come back when its VM stops?
#   bash mac-keep-test.sh new|nosync|old [notice]   (new: get-mac.sh beside this file, which can be a copy of the public line; nosync: the same without its last sync, to see what a kill right after the install loses; old: the public install line; notice: also see the keeper's window come up, with a picture in shots/)
# It never asks the hive command while it waits, because every hive command starts a stopped VM itself.
set -u
KIND=$1; D="$HOME/.hive"; L="$D/lima-dist/bin/limactl"; export LIMA_HOME="$D/lima"; fails=0
say() { echo "$(date -u +%H:%M:%S) $*"; }
ok() { if [ "$1" = 0 ]; then say "ok    $2"; else say "FAIL  $2"; fails=$((fails + 1)); why; fi; }
# What the Mac and the VM say at a failure. The uninstall at the end removes these logs.
why() {
  [ -d "$LIMA_HOME/hive" ] || return 0
  echo "  state $(state); load $(uptime | sed 's/.*averages*: //'); disk held by $(lsof -t -- "$LIMA_HOME/hive/disk" 2>/dev/null | tr '\n' ' ')"
  ps -axo pid,etime,time,command | grep -E 'limactl|com.apple.Virtualization.VirtualMachine' | grep -v grep | cut -c1-120
  for f in "$D/keep.log" "$D/vm.log" "$LIMA_HOME/hive/ha.stderr.log" "$LIMA_HOME"/hive/serial*.log; do [ -s "$f" ] && { echo "  == ${f##*/}"; tail -n 12 "$f" | cut -c1-220; }; done
  [ -n "$(lsof -t -- "$LIMA_HOME/hive/disk" 2>/dev/null)" ] && inside
}
in_vm() { perl -e 'alarm shift; exec @ARGV' 400 "$L" shell --workdir / hive sudo sh -c "$1" </dev/null 2>&1 | grep -v 'LIMA_CIDATA'; }
# The voice calls' background setup: running, ended (it left an exit code), stopped (neither) or none (never begun).
voice() { in_vm 'cd /home/hive/.hive; p=$(cat voice-setup.pid 2>/dev/null); if [ -e voice-setup.rc ]; then echo ended; elif [ -n "$p" ] && grep -qs voice-setup /proc/$p/cmdline; then echo running; elif [ -e voice-setup.pid ] || [ -e /home/hive/.h2-voice-added ]; then echo stopped; else echo none; fi' | tail -n 1; }
# The Mac's command link: Lima's ssh port, who listens on it, the shared ssh connection, and what Lima's network says it forwards.
EP() { echo "$LIMA_HOME/hive/default_ep.sock"; }
sshport() { awk '$1 == "Port" { print $2; exit }' "$LIMA_HOME/hive/ssh.config"; }
link() {
  P=$(sshport); echo "  port $P, listening: $(lsof -nP -iTCP:"$P" -sTCP:LISTEN 2>/dev/null | awk 'NR > 1 { print $1 "/" $2 }' | tr '\n' ' ')"
  echo "  ssh shared connection: $(ssh -F "$LIMA_HOME/hive/ssh.config" -O check lima-hive 2>&1 | head -n 1)"
  echo "  forwards: $(curl -s -m 5 --unix-socket "$(EP)" http://lima/services/forwarder/all 2>&1 | cut -c1-400)"
  echo "  page: $(up && echo answers || echo silent); open files of the host agent: $(lsof -p "$(cat "$LIMA_HOME/hive/ha.pid" 2>/dev/null)" 2>/dev/null | wc -l | tr -d ' ')"
  echo "  host agent's words on it:"; grep -iE 'ssh|usernet|expose|accept|forwarder|"level":"(error|warn|fatal)|panic|state change' "$LIMA_HOME/hive/ha.stderr.log" | grep -v 'login#' | tail -n 25 | cut -c1-300
}
relink() {
  P=$(sshport)
  for w in unexpose expose; do curl -s -m 5 --unix-socket "$(EP)" -d "{\"local\":\"127.0.0.1:$P\",\"remote\":\"192.168.5.15:22\",\"protocol\":\"tcp\"}" "http://lima/services/forwarder/$w"; echo "  $w: $?"; done
}
# The VM is up and the Hive isn't: what the web app's service says.
inside() {
  echo "  == in the VM"
  in_vm 'uptime; cd /home/hive; ls -laL .config/systemd/user .config/systemd/user/default.target.wants | grep -v "^d"; ls -la modules/dash/hive-dash.service modules/dash/dash.py; wc -c modules/dash/dash.py; X="sudo -u hive env XDG_RUNTIME_DIR=/run/user/$(id -u hive) systemctl --user"; $X --no-pager -l status hive-dash | grep -v "login#" | head -n 25; echo "-- failed"; $X --failed --no-legend; echo "-- journal"; journalctl -b --no-pager | grep -i "hive-dash\|empty\|ext4\|recover" | grep -v "login#" | tail -n 15' | cut -c1-220
}
# The Hive's files in the VM, as "size kind path". A download still under way (*.part, and the voice calls' Python folders while their setup runs) is left out. A kill right after the install may lose the ones Linux hadn't written out.
files() { in_vm 'find /home/hive/core /home/hive/modules /home/hive/.config /home/hive/.local -xdev \( -type f -o -type l \) ! -path "*/__pycache__/*" ! -path "*/.git/*" ! -path "*.part" ! -path "*.part/*" '"$VENV"' -printf "%s %y %p\n"' | grep '^[0-9]'; }
lost() { # before, after: files that had something in them and are now gone or empty
  awk 'NR == FNR { s[$3] = $1; next } $1 > 0 && (!($3 in s) || s[$3] == 0) { print "    lost: " $3 " (" $1 ($3 in s ? " bytes, now 0)" : " bytes, now gone)") }' "$2" "$1"
}
if [ "$KIND" = new ]; then F=get-mac.sh; elif [ "$KIND" = nosync ]; then F=nosync.sh; grep -v "timeout 60 sync" get-mac.sh > "$F"; else F=public.sh; curl -fsSL https://hivelab.ca/install-mac.sh -o "$F"; fi
line() { HIVE_MAC_TEST=1 HIVE_REPORT=0 HIVE_FROM_APP=1 perl -e 'alarm shift; exec @ARGV' 1080 sh "$F"; }
line > install.log 2>&1 || { say "first try failed: $(tail -n 2 install.log | tr '\n' ' ')"; pkill -f "$D/lima"; sleep 3; "$L" delete -f hive; line > install.log 2>&1; }; rc=$?
grep -E "starts when you log in" install.log; ok $rc "the install line"; [ $rc = 0 ] || { tail -n 30 install.log; tail -n 20 "$LIMA_HOME/hive/ha.stderr.log"; exit 1; }
URL=$(sed -n 's|.*\(http://localhost:[0-9]*/\).*|\1|p' install.log | tail -n 1)
up() { curl -s -o /dev/null -m 5 "${URL}login"; }
state() { "$L" list hive --format '{{.Status}}' 2>/dev/null; }
wait_up() { t0=$(date +%s); while [ $(( $(date +%s) - t0 )) -lt "$1" ]; do up && { took=$(( $(date +%s) - t0 )); return 0; }; sleep 3; done; took=never; return 1; }
# Stays off for $1 seconds: no answer at any look.
stays_off() { t0=$(date +%s); while [ $(( $(date +%s) - t0 )) -lt "$1" ]; do ! up || return 1; sleep 10; done; [ "$(state)" != Running ]; }
wait_up 120; ok $? "answers after the install ($took s)"
agents() { launchctl print "gui/$(id -u)/$1" 2>/dev/null | grep -E 'state =|runs =|last exit' | tr -s '\t\n' ' '; }
kill_lima() { pkill -9 -f "limactl.*hostagent"; }
kill_vm() { pkill -9 -f com.apple.Virtualization.VirtualMachine; }
say "processes: $(pgrep -lf 'limactl.*hostagent|com.apple.Virtualization.VirtualMachine' | cut -c1-90 | tr '\n' ';')"
if [ "$KIND" = old ]; then
  kill_lima; sleep 10; ! up; ok $? "Lima killed: no answer, state $(state)"
  stays_off 300; ok $? "the public installer's Hive is still off after 5 minutes, state $(state)"
  say "done, $fails failed"; exit $fails
fi
plutil -lint "$HOME"/Library/LaunchAgents/hive.*.plist; ok $? "both plists valid"
say "keeper: $(agents hive.keep)"
"$L" shell --workdir / hive test -e /etc/hive-keep; ok $? "the mark in the VM"
if [ "${2:-}" = notice ]; then
  mkdir -p shots; ! pgrep -x osascript >/dev/null; ok $? "no window before the Hive asks"
  "$L" shell --workdir / hive sudo -u hive touch /home/hive/.hive/desktop-notice </dev/null; rm -f "$D/notice.asked"; t0=$(date +%s)
  while ! pgrep -x osascript >/dev/null && [ $(( $(date +%s) - t0 )) -lt 200 ]; do sleep 2; done
  pgrep -x osascript >/dev/null; ok $? "the keeper's window is up $(( $(date +%s) - t0 )) s after the Hive in the real VM asked"
  sleep 4; screencapture -x shots/notice.png; pkill -x osascript
fi
say "release inside: $(in_vm 'grep -o "\"[a-z_]*\": \"v[0-9][0-9.]*\"" /home/hive/.hive/update.json | sort -u | head -n 4; echo "voice-file fix: $(grep -c "def whole" /home/hive/modules/phone/phone.py)"' | tr '\n' ' ')"
VENV=; [ "$(voice)" = ended ] || VENV='! -path "*/modules/phone/.venv*" ! -path "*/modules/voice/.venv*"'
say "voice setup before the kill: $(voice)"
files > before.txt; say "files before the kill: $(wc -l < before.txt)"
for how in kill_lima kill_vm; do
  k0=$(date +%s); $how; sleep 8; ! up; ok $? "$how: no answer, state $(state)"
  wait_up 300; rc=$?; ok $rc "$how: answers again by itself $(( $(date +%s) - k0 )) s after the kill; tries $(cat "$D/keep.tries" 2>/dev/null)"
  [ $rc = 0 ] || { wait_up 300; say "      with 5 more minutes: $took"; }
  [ "$how" = kill_lima ] || continue
  files > after.txt; lost before.txt after.txt > lost.txt; n=$(wc -l < lost.txt | tr -d ' ')
  [ "$n" = 0 ] && [ -s after.txt ]; ok $? "$n of $(wc -l < before.txt) files lost by the kill ($(wc -l < after.txt) there now)"; head -n 25 lost.txt
  [ "$KIND" != nosync ] || { say "done, nosync, $fails failed"; exit 0; }
done
say "keeper: $(agents hive.keep)"; grep starting "$D/keep.log"
# The kills cut off the voice calls' setup. The Hive takes it up again itself, once; two setups at once break each other up to v2.3.342, so this only starts one when none runs.
say "voice setup after the kills: $(voice)"; in_vm 'cd /home/hive/.hive; ls -l voice*' | cut -c1-160
own=yes; [ "$(voice)" != stopped ] || { own=no; in_vm 'sudo -u hive sh -c "cd; export PATH=\$HOME/.local/bin:\$PATH XDG_RUNTIME_DIR=/run/user/$(id -u hive); rm -f .hive/voice-setup.rc; nohup setsid sh -c \"echo \\\$\\\$ >.hive/voice-setup.pid; phone setup; echo \\\$? >.hive/voice-setup.rc\" >.hive/voice-setup.log 2>&1 </dev/null &"'; sleep 5; }
# "Can't reach the VM" is not "the setup stopped": run 53333587009 took one for the other on all three Macs. The command link (ssh) was refused there while the page's link lived.
t0=$(date +%s); gone=0; lastlink=0
while [ $(( $(date +%s) - t0 )) -lt 1500 ]; do
  v=$(voice)
  case "$v" in
    running) ;;
    ended | stopped | none) break ;;
    *) gone=$((gone + 1)); [ "$gone" != 1 ] || { say "the command link is gone after $(( $(date +%s) - t0 )) s: $v"; link; }
       [ "$gone" != 4 ] || { say "still gone after a minute; asking Lima's network to open the port again"; relink; say "then: $(voice)"; link; }
       [ "$gone" -lt 9 ] || break ;;
  esac
  [ $(( $(date +%s) - lastlink )) -lt 120 ] || { lastlink=$(date +%s); say "  link: $(link | grep -E '^  (ssh|port)' | tr '\n' ' ')"; }
  sleep 20
done
[ "$gone" = 0 ]; ok $? "the Mac's command link into the VM held (looks without an answer: $gone)"
in_vm 'grep -qx 0 /home/hive/.hive/voice-setup.rc && ls /home/hive/modules/phone/models/voices-v1.0.bin >/dev/null && echo fine' | grep -q fine; rc=$?
ok $rc "the voice setup ends well after the kills ($(( $(date +%s) - t0 )) s; started by the Hive itself: $own)"; [ $rc = 0 ] || in_vm 'tail -n 15 /home/hive/.hive/voice-setup.log; ls -l /home/hive/modules/phone/models' | cut -c1-220
n=$(in_vm 'find /home/hive/modules/phone/models -type f -size 0 ! -name "*.lock" ! -name "*.incomplete" | wc -l' | tail -n 1 | tr -d ' '); [ "$n" = 0 ]; ok $? "empty voice files after it: $n"
"$D/bin/hive" vm stop >/dev/null 2>&1; ok $? "hive vm stop"
stays_off 300; ok $? "after hive vm stop it stays off for 5 minutes, state $(state)"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/hive.vm.plist"; wait_up 300; ok $? "the login job starts it ($took s), also after that stop"
[ ! -e "$D/vm-off" ]; ok $? "and takes the stop mark off"
kill_lima; sleep 8; wait_up 300; ok $? "a VM the login job started comes back too ($took s)"
{ sleep 5; echo delete; sleep 5; } | HIVE_KEEP=none script -q /dev/null sh remove-mac.sh | tail -n 3
sleep 150; ! launchctl print "gui/$(id -u)/hive.keep" >/dev/null 2>&1 && ! pgrep -f "$D/lima" >/dev/null && [ ! -e "$D" ] && ! ls "$HOME"/Library/LaunchAgents/hive.* >/dev/null 2>&1; ok $? "uninstall: no job, no VM and no folder, 2.5 minutes later"
say "done, $fails failed"; exit $fails
