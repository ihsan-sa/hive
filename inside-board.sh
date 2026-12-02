#!/usr/bin/env bash
# Runs as root on a clean machine, weekly (board.yml): a person's install of the released Hive, then the board path a
# new account takes: `hive module add pcb-flow`, `pcb-flow tools`, `pcb-flow check`, and a tiny board (pcb-flow's own
# boards/hwde-led-test) carried to gerbers and a DFM check. Throwaway, no logins, public log.
set -u
SITE="${HIVE_SITE:?}"; fail=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
note() { echo "--   $1"; }
as() { su - hive -c "$1"; }
. /etc/os-release; note "$PRETTY_NAME, kernel $(uname -r), $(nproc) cpus, $(free -m | awk '/Mem:/{print $2}') MB"

if curl -fsSL "$SITE/install.sh" > /tmp/get.sh && HIVE_ACCEPT=1 sh < /tmp/get.sh > /tmp/install.out 2>&1; then ok "install from the site"; else bad "install from the site"; fi
tail -n 8 /tmp/install.out | sed -E 's/#[A-Za-z0-9_-]{20,}/#SECRET/'
id hive >/dev/null 2>&1 || { echo "FAIL no hive user"; echo FAILED; exit 1; }
# The release the install runs: its update.json once it has checked, else its core checkout's tag.
v=$(as 'python3 -c "import json,os; print(json.load(open(os.path.expanduser(\"~/.h2/update.json\"))).get(\"tag\") or \"\")" 2>/dev/null; git -C ~/core describe --tags --always 2>/dev/null' | grep -m1 .)
note "Hive ${v:-unknown}$(curl -fsS https://api.github.com/repos/ihsan-sa/hive/releases/latest 2>/dev/null | grep -o '"tag_name": *"[^"]*"' | sed 's/.*"\(v[^"]*\)"/ (latest release \1)/')"

PF='$HOME/modules/pcb-flow/bin/pcb-flow'
as 'hive module add pcb-flow' > /tmp/add.out 2>&1 && ok "hive module add pcb-flow" || { bad "hive module add pcb-flow"; tail -n 20 /tmp/add.out; echo FAILED; exit 1; }
note "pcb-flow $(as 'git -C ~/modules/pcb-flow log -1 --format="%h %cs"' 2>&1)"
s=$(date +%s)
as "$PF tools" > /tmp/tools.out 2>&1 && ok "pcb-flow tools ($(( $(date +%s) - s )) s)" || { bad "pcb-flow tools"; tail -n 30 /tmp/tools.out; }
grep -E '^(ok|have|got|fetched|FAIL|missing)|kicad|freerouting' /tmp/tools.out | cut -c1-160 | head -n 20 | sed 's/^/--   tools: /'
as "$PF check > /tmp/check.json" 2>/tmp/check.err; c=$?
tail -n 3 /tmp/check.err | cut -c1-200 | sed 's/^/--   check: /'
[ "$c" = 0 ] && ok "pcb-flow check" || { bad "pcb-flow check: exit $c"; tail -n 30 /tmp/check.err; }

# The tiny board: two layers, an LED and its resistor. Gerbers, then the DFM check on them.
as 'rm -rf ~/projects/led && mkdir -p ~/projects && cp -r ~/modules/pcb-flow/boards/hwde-led-test ~/projects/led'
P='$HOME/projects/led/kicad/hwde-led-test.kicad_pcb'
as "cd ~/projects/led && $PF fab_export --pcb $P --out-dir fab --allow-stale --out fab.json" > /tmp/fab.out 2>&1 && ok "gerbers" || { bad "gerbers"; tail -n 20 /tmp/fab.out; }
as "cd ~/projects/led && $PF dfm_check --pcb $P --fab-dir fab --offline --out dfm.json" > /tmp/dfm.out 2>&1; c=$?
HH=$(getent passwd hive | cut -d: -f6)
z=$(stat -c %s "$HH/projects/led/fab/hwde-led-test_gerbers.zip" 2>/dev/null || echo 0)
r=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("status"), len(d.get("violations") or []))' "$HH/projects/led/dfm.json" 2>/dev/null)
if [ "$c" = 0 ] && [ "$z" -gt 1000 ] && [ "${r%% *}" = pass ]; then ok "board hwde-led-test: gerbers $z bytes, dfm ${r%% *}, ${r##* } violations"
else bad "board hwde-led-test: dfm exit $c, gerbers $z bytes, dfm ${r:-no report}"; tail -n 20 /tmp/dfm.out; fi
[ "$fail" = 0 ] && echo "PASS" || echo "FAILED"
exit $fail
