#!/bin/bash
# On a GitHub Mac (macos-15-intel, the one kind that can run a VM): does the Hive come back when its VM stops?
#   bash mac-keep-test.sh new|old   (new: get-mac.sh beside this file; old: the public install line)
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
# The VM is up and the Hive isn't: what the VM says, then whether restarting its login service (lima-vm/lima#5730) brings the Hive back.
in_vm() { perl -e 'alarm shift; exec @ARGV' 400 "$L" shell --workdir / hive sudo sh -c "$1" </dev/null 2>&1 | cut -c1-220; }
inside() {
  t1=$(date +%s); in_vm true; echo "  == in the VM (a login took $(( $(date +%s) - t1 )) s)"
  in_vm 'uptime; top -bn1 | head -n 14 | tail -n 9; timeout 5 loginctl list-sessions; echo "logind answers: $?"; ls /var/lib/systemd/linger; id -u hive; systemctl is-active systemd-logind "user@$(id -u hive)"; systemctl --failed --no-legend; systemctl list-jobs --no-legend | head; curl -s -o /dev/null -m 5 -w "dash inside: %{http_code}\n" http://127.0.0.1:8077/login; journalctl -b --no-pager -u systemd-logind -u "user@$(id -u hive)" | tail -n 15; echo "-- dash"; journalctl -b --no-pager _SYSTEMD_USER_UNIT=hive-dash.service | grep -v "login#" | tail -n 8'
  in_vm 'systemctl kill --signal=SIGKILL systemd-logind.service; systemctl start systemd-logind; sleep 2; timeout 5 loginctl list-sessions; echo "logind answers after its restart: $?"; loginctl enable-linger hive; echo "linger: $?"'
  wait_up 90; say "  after the login service's restart the Hive answers: $took s"
}
if [ "$KIND" = new ]; then F=get-mac.sh; else F=public.sh; curl -fsSL https://hivelab.ca/install-mac.sh -o "$F"; fi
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
for how in kill_lima kill_vm; do
  $how; sleep 8; ! up; ok $? "$how: no answer, state $(state)"
  wait_up 300; ok $? "$how: answers again by itself after $took s more; tries $(cat "$D/keep.tries" 2>/dev/null)"
done
say "keeper: $(agents hive.keep)"; grep starting "$D/keep.log"
"$D/bin/hive" vm stop >/dev/null 2>&1; ok $? "hive vm stop"
stays_off 300; ok $? "after hive vm stop it stays off for 5 minutes, state $(state)"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/hive.vm.plist"; wait_up 300; ok $? "the login job starts it ($took s), also after that stop"
[ ! -e "$D/vm-off" ]; ok $? "and takes the stop mark off"
kill_lima; sleep 8; wait_up 300; ok $? "a VM the login job started comes back too ($took s)"
{ sleep 5; echo delete; sleep 5; } | HIVE_KEEP=none script -q /dev/null sh remove-mac.sh | tail -n 3
sleep 150; ! launchctl print "gui/$(id -u)/hive.keep" >/dev/null 2>&1 && ! pgrep -f "$D/lima" >/dev/null && [ ! -e "$D" ] && ! ls "$HOME"/Library/LaunchAgents/hive.* >/dev/null 2>&1; ok $? "uninstall: no job, no VM and no folder, 2.5 minutes later"
say "done, $fails failed"; exit $fails
