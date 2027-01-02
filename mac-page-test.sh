#!/bin/bash
# On a GitHub Mac that can run a VM (macos-15-intel): does the Hive's page come back by itself when Lima's forward of its port has died?
#   bash mac-page-test.sh new|old   (new: get-mac.sh beside this file; old: the same with the keeper's look at the page taken out)
# First pauses of the VM, as in a sleep, which kill the forward now and then; then the forward killed on purpose.
# Only launchd runs the keeper here, and the test never asks the hive command, which could start things itself.
set -u
KIND=$1; D="$HOME/.hive"; L="$D/lima-dist/bin/limactl"; export LIMA_HOME="$D/lima"; fails=0
say() { echo "$(date -u +%H:%M:%S) $*"; }
ok() { if [ "$1" = 0 ]; then say "ok    $2"; else say "FAIL  $2"; fails=$((fails + 1)); fi; }
if [ "$KIND" = old ]; then sed 's/rm -f "$T"; reach; notice; exit 0; }/rm -f "$T"; notice; exit 0; }/' get-mac.sh > page.sh; ! cmp -s get-mac.sh page.sh || { say "FAIL  the old kind is the same script"; exit 1; }; else cp get-mac.sh page.sh; fi
# The source names the site only as a placeholder; the public file has it filled in.
sed -i '' 's|<THIS-SITE>|https://hivelab.ca|g' page.sh remove-mac.sh; ! grep -q 'THIS-SITE' page.sh || { say 'FAIL  the site is not filled in'; exit 1; }
line() { HIVE_VOICE=0 HIVE_MAC_TEST=1 HIVE_REPORT=0 HIVE_FROM_APP=1 perl -e 'alarm shift; exec @ARGV' 1080 sh page.sh; }
line > install.log 2>&1 || { say "first try failed: $(tail -n 2 install.log | tr '\n' ' ')"; pkill -f "$D/lima"; sleep 3; "$L" delete -f hive; line > install.log 2>&1; }; rc=$?
ok $rc "the install line"; [ $rc = 0 ] || { tail -n 30 install.log | grep -v 'login#'; exit 1; }
URL=$(sed -n 's|.*\(http://localhost:[0-9]*/\).*|\1|p' install.log | tail -n 1)
up() { curl -s -o /dev/null -m 5 "${URL}login"; }
wait_up() { t0=$(date +%s); while [ $(( $(date +%s) - t0 )) -lt "$1" ]; do up && { took=$(( $(date +%s) - t0 )); return 0; }; sleep 3; done; took=never; return 1; }
vm() { perl -e 'alarm shift; exec @ARGV' 60 "$L" shell --workdir / hive sudo sh -c "$1" </dev/null 2>/dev/null | tr -d '\r'; }
boot() { vm 'cat /proc/sys/kernel/random/boot_id'; }
starter() { vm 'sudo -u hive env XDG_RUNTIME_DIR=/run/user/$(id -u hive) systemctl --user show -p MainPID --value hive-starter'; }
last() { tail -n 1 "$D/keep.log" 2>/dev/null | cut -c1-200; }
wait_up 120; ok $? "answers after the install ($took s)"; b=$(boot); st=$(starter); say "boot $b, starter $st, ports $(cat "$D/keep.ports" 2>/dev/null | tr '\n' ' ')"
died=0
for i in 1 2 3 4 5; do
  pkill -STOP -f com.apple.Virtualization.VirtualMachine; sleep 90; pkill -CONT -f com.apple.Virtualization.VirtualMachine
  if wait_up 15; then say "pause $i: answered after $took s"; continue; fi
  died=$((died + 1)); in=$(vm "curl -s -o /dev/null -m 5 -w '%{http_code}' ${URL}login"); say "pause $i: the page is dead on the Mac, and says $in in the VM"
  wait_up 300; rc=$?; say "      answers after: $took s more; keep.log: $(last)"
  if [ "$KIND" = new ]; then ok $rc "pause $i: the page came back by itself"; elif [ $rc != 0 ]; then say "      without the repair it stays dead for 5 minutes"; "$L" shell --workdir / hive sudo systemctl restart lima-guestagent </dev/null; wait_up 60; say "      the guest agent's restart by hand: $took s"; fi
done
say "pauses that killed the page: $died of 5"
vm 'systemctl stop lima-guestagent; pkill -9 -f lima-guestagent'; sleep 6; ! up; ok $? "the forward killed on purpose: no answer on the Mac"
say "in the VM it says $(vm "curl -s -o /dev/null -m 5 -w '%{http_code}' ${URL}login")"
wait_up 330; rc=$?
if [ "$KIND" = new ]; then ok $rc "the page came back by itself after $took s; keep.log: $(last)"; else [ $rc != 0 ]; ok $? "without the repair it stays dead for 5.5 minutes"; fi
[ "$(boot)" = "$b" ] && [ "$(starter)" = "$st" ]; ok $? "the VM and the agents' starter ran on all the while"
echo "--- keep.log"; cat "$D/keep.log" 2>/dev/null
{ sleep 5; echo delete; sleep 5; } | HIVE_KEEP=none script -q /dev/null sh remove-mac.sh | tail -n 2
say "done, $fails failed"; exit $fails
