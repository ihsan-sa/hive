#!/bin/bash
# On a GitHub Mac (macos-15-intel): an owner who installed before the keeper runs today's line over it. Do they get both repairs, and keep what they had?
#   bash mac-upgrade-test.sh   (old-mac.sh: get-mac.sh of public tag v2.3.339; get-mac.sh: curl -fsSL https://hivelab.ca/install-mac.sh)
# While it waits it never asks the hive command, which would start a stopped VM itself.
set -u
D="$HOME/.hive"; L="$D/lima-dist/bin/limactl"; export LIMA_HOME="$D/lima"; fails=0
say() { echo "$(date -u +%H:%M:%S) $*"; }
ok() { if [ "$1" = 0 ]; then say "ok    $2"; else say "FAIL  $2"; fails=$((fails + 1)); fi; }
line() { HIVE_VOICE=0 HIVE_MAC_TEST=1 HIVE_REPORT=0 HIVE_FROM_APP=1 perl -e 'alarm shift; exec @ARGV' 1080 sh "$1" > "$2" 2>&1 </dev/null; }
vm() { perl -e 'alarm shift; exec @ARGV' 90 "$L" shell --workdir / hive sudo sh -c "$1" </dev/null 2>/dev/null | tr -d '\r'; }
up() { curl -s -o /dev/null -m 5 "${URL}login"; }
wait_up() { t0=$(date +%s); while [ $(( $(date +%s) - t0 )) -lt "$1" ]; do up && { took=$(( $(date +%s) - t0 )); return 0; }; sleep 3; done; took=never; return 1; }
version() { "$D/bin/hive" version 2>&1 | head -n 1 | cut -c1-60; }
line old-mac.sh install.log || { say "first try failed: $(tail -n 2 install.log | tr '\n' ' ')"; pkill -f "$D/lima"; sleep 3; "$L" delete -f hive; line old-mac.sh install.log; }; rc=$?
ok $rc "the older install line (v2.3.339)"; [ $rc = 0 ] || { tail -n 30 install.log | grep -v 'login#'; exit 1; }
URL=$(sed -n 's|.*\(http://localhost:[0-9]*/\).*|\1|p' install.log | tail -n 1)
wait_up 120; ok $? "answers after the older install ($took s), Hive $(version)"
! launchctl print "gui/$(id -u)/hive.keep" >/dev/null 2>&1 && [ ! -e "$D/hive-keep" ]; ok $? "the older install has no keeper"
W="kept-$RANDOM$RANDOM"
echo "A chat from before the update, $W" | "$D/bin/hive" post --thread before-update > post.log 2>&1; say "post: $(tail -n 1 post.log | cut -c1-150)"
vm "sudo -u hive sh -c 'mkdir -p /home/hive/projects/mine && echo $W > /home/hive/projects/mine/notes.txt'; sync"
chat() { "$D/bin/hive" read --thread before-update 2>/dev/null | grep -q "$W"; }
file() { [ "$(vm 'cat /home/hive/projects/mine/notes.txt')" = "$W" ]; }
chat; ok $? "the chat is there before"; file; ok $? "the file is there before"
line get-mac.sh again.log; rc=$?; ok $rc "today's line over it"; [ $rc = 0 ] || tail -n 30 again.log | grep -v 'login#'
U2=$(sed -n 's|.*\(http://localhost:[0-9]*/\).*|\1|p' again.log | tail -n 1); [ "$U2" = "$URL" ]; ok $? "the same address as before"
wait_up 120; ok $? "answers after today's line ($took s), Hive $(version)"
launchctl print "gui/$(id -u)/hive.keep" >/dev/null 2>&1; ok $? "the launchd job hive.keep is loaded"
sleep 75   # the keeper needs one look at the live page before it can miss it
vm 'systemctl stop lima-guestagent; pkill -9 -f lima-guestagent'; sleep 6; ! up; ok $? "the page's link killed: no answer on the Mac"
wait_up 330; ok $? "the page came back by itself after $took s; keep.log: $(tail -n 1 "$D/keep.log" 2>/dev/null | cut -c1-160)"
pkill -9 -f com.apple.Virtualization.VirtualMachine; sleep 8; ! up; ok $? "the VM killed: no answer"
wait_up 300; ok $? "the Hive came back by itself after $took s more"
chat; ok $? "the chat is still there"; file; ok $? "the file is still there"
echo "--- keep.log"; cat "$D/keep.log" 2>/dev/null
say "done, $fails failed"; exit $fails
