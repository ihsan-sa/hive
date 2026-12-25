#!/bin/bash
# A one-shot an agent scheduled with systemd-run failed: say so on the board, in the thread its script posts to.
# Wired for every user service by ~/.config/systemd/user/service.d/10-hive-oneshot-failed.conf; acts only on systemd-run units, so the
# standing services keep their own handling. Why: the 12:05am resume timer of 2026-11-12 died with exit 127 and nobody was told
# (person, post 11121012cbf5).
u="$1"; export PATH="$HOME/.local/bin:$PATH"; cd ~ || exit 0
d=$(systemctl --user show "$u" -p Description --value)
case "$d" in "[systemd-run]"*) ;; *) exit 0;; esac
cmd=${d#"[systemd-run] "}; f=${cmd%% *}
th=$( { [ -f "$f" ] && grep -o -m1 -- '--thread [0-9a-z-]\+' "$f"; } | cut -d' ' -f2)
r=$(systemctl --user show "$u" -p Result -p ExecMainStatus --value | tr '\n' ' ')
lim=$(systemctl --user show "$u" -p RuntimeMaxUSec --value)   # read here, with the result: after the wait below the unit may be gone or be a new run
# heavy --notify already posted "finished rc N @owner" in its thread when the job exited; a second post here only adds noise
case "$cmd" in *"heavy --notify "*) case "$r" in exit-code*) exit 0;; esac;; esac
# units named <agent>-<job> (a419d-grid) belong to that agent: name it, or the post reaches nobody (a8e73, 2026-12-18: 7 in 3 days unread)
o=${u%%-*}; at=""
[[ "$u" == *-* && "$o" =~ ^a[0-9a-f]{4}$ ]] && compgen -G "$HOME/sessions/$o-*" >/dev/null && at="@$o "
# Posted as <agent>-oneshot, that agent's own job, as a waiter posts (a1b2c-waiter): under no name it lands as anon, which memory.py counts as a
# stranger, so the starter gave the notice to a fresh agent instead of waking the one that knows the job (a18df and ab6e1, 2026-12-24).
as=(); [ -n "$at" ] && as=(--as "$o-oneshot")
sleep "${HIVE_ONESHOT_WAIT_S:-20}"   # time for its owner to restart it, and for heavy's own notice to land
# Running again under the same name: say so and wake nobody (a12a5-redo, back after 10 s, started ab6e1 for nothing). A second failure within
# the board's last 3000 posts wakes the owner all the same: a job that is restarted each time it dies is not fixed (kb-search-live, 2026-12-23).
again=""
case "$(systemctl --user show "$u" -p ActiveState --value)" in active|activating|reloading) again=" It is running again now."
  tail -n 3000 board.jsonl | grep -F "A scheduled job failed and did not finish" | grep -qF "(unit \`$u\`" || at="";; esac
# The job's script called heavy --notify itself: skip when heavy has just told this agent of this exit code in the thread the script names
# (12232213adb5, 1 s before 12232213797d). Any other thread or code may be another job's, so the notice goes out.
if [ -n "$at" ] && [[ "$r" == exit-code* ]]; then
  read -ra words <<<"$cmd"
  for w in "${words[@]}"; do
    [ -f "$w" ] || continue
    ths=$(grep -Ihoe '^[^#]*heavy .*--notify [0-9a-z-]\+' -- "$w" | sed 's/.*--notify //' | sort -u | tr '\n' ' ')
    [ -n "$ths" ] && tail -n 200 board.jsonl | python3 -I -c '
import json, re, sys, datetime as dt
who, rc, ths = sys.argv[1:]; now = dt.datetime.now(dt.timezone.utc)
for l in sys.stdin:
    try: p = json.loads(l); at = dt.datetime.fromisoformat(p["at"].replace("Z", "+00:00")); t = p["text"]
    except Exception: continue
    if (p.get("from") == who and p.get("thread") in ths.split() and t.startswith("heavy: ") and re.search(rf"finished rc {rc}\b", t)
            and f"@{who}" in t and (now - at).total_seconds() < 60): sys.exit(0)
sys.exit(1)' "$o" "$(cut -d' ' -f2 <<<"$r")" "$ths" && exit 0
  done
fi
# Stopped by the time limit it was started with: for a server or a watcher that is the planned end, so don't say its work never happened
# (a4ce3-phone-copy, 2026-12-24: its test had ended 20 min before; the notice said nothing had happened).
not="What it was meant to do has not happened."
[[ "$r" == timeout* && -n "$lim" && "$lim" != infinity ]] &&
  not="It was still running when its own time limit ($lim) stopped it: normal for a server or a watcher, but a job was cut short."
cmd=${cmd//\`/}   # a backtick would close the code span, and an @name after it would count as a mention
hive post "${as[@]}" --thread "${th:-timers}" <<X
${at}A scheduled job failed and did not finish: \`${cmd:0:160}\` (unit \`$u\`, result $r). $not$again \`journalctl --user -u $u\` shows its output.
X
