# bash inside.sh USER account|root|one-line
U=$1; how=$2; fail=0
ok() { echo "RESULT ok   $how: $1"; }; bad() { echo "RESULT FAIL $how: $1"; fail=1; }
as() { su - "$U" -c "export XDG_RUNTIME_DIR=/run/user/\$(id -u); $1"; }
E="HIVE_PLAIN=1 HIVE_CODEX=0 HIVE_VOICE=0 HIVE_ACCEPT=1 HIVE_RETRY_WAIT=1"
if [ "$how" = account ]; then
  H=$(getent passwd "$U" | cut -d: -f6); cp -r /tmp/hive "$H/core"; chown -R "$U:" "$H/core"
  as "$E ~/core/install.sh" > /tmp/out 2>&1; rc=$?
elif [ "$how" = one-line ]; then
  # What the website serves, piped to sh by someone with sudo. Only the address it clones from is local.
  cp -r /tmp/hive /tmp/repo; chown -R bob: /tmp/repo
  su - bob -c "cat /tmp/repo/get.sh | env $E HIVE_REPORT=0 HIVE_REPO=/tmp/repo HIVE_USER=$U sh" > /tmp/out 2>&1; rc=$?
else
  env $E bash /tmp/hive/install.sh "$U" > /tmp/out 2>&1; rc=$?
fi
[ $rc = 0 ] && ok "install.sh finished" || bad "install.sh stopped with $rc"
tail -n 30 /tmp/out | cut -c1-300 | sed 's#http://localhost[^ ]*#(address)#; s#http://127[^ ]*#(address)#; s/^/     | /'
id "$U" >/dev/null 2>&1 || { bad "no user $U"; exit 1; }
H=$(getent passwd "$U" | cut -d: -f6); sleep 8
for s in hive-starter hive-dash; do st=$(as "systemctl --user is-active $s" 2>&1); [ "$st" = active ] && ok "$s active" || { bad "$s: $st"; as "journalctl --user -u $s -n 15 --no-pager" 2>&1 | cut -c1-300; }; done
echo "RESULT --   $(as 'grep -h ^ExecStart= ~/.config/systemd/user/hive-starter.service; cat ~/.config/systemd/user/hive-starter.service.d/local.conf | grep PATH' 2>&1 | tr '\n' ' ')"
as 'grep -l "/usr/bin/python3" ~/.config/systemd/user/hive-*.service' >/dev/null 2>&1 && bad "a service names /usr/bin/python3" || ok "no service names /usr/bin/python3"
for t in update progress asks outcomes remind; do as "systemctl --user is-active hive-$t.timer" >/dev/null 2>&1 && ok "$t timer active" || bad "$t timer"; done
for t in remind progress asks outcomes; do
  as "systemctl --user start hive-$t.service" >/tmp/o 2>&1 && ok "$t service runs" || { bad "$t service"; as "journalctl --user -u hive-$t -n 12 --no-pager" 2>&1 | cut -c1-300; }; done
c=$(as '~/.local/bin/hive sandbox check --json' 2>&1); printf '%s' "$c" | grep -q '"works": true' && ok "sandbox works" || bad "sandbox: $(printf '%s' "$c" | cut -c1-400)"
WP=$(python3 -c "import json;print(json.load(open('$H/.hive/web.json'))['port'])" 2>/dev/null)
c1=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WP/api/board"); [ "$c1" = 401 ] && ok "app answers, and refuses without its key" || bad "app: $c1"
as '~/.local/bin/hive post --thread vmprobe "@new run the probes"' >/dev/null 2>&1 && ok post || bad post
for i in $(seq 40); do P=$(find "$H" -name probe.txt 2>/dev/null | head -1); [ -n "$P" ] && grep -q '^done' "$P" && break; sleep 3; done
if [ -n "${P:-}" ]; then ok "an agent started"; sed 's/^/RESULT --   probe: /' "$P"
  for w in "yes projects_write" "yes python3" "yes git" "no etc_write" "no mount"; do grep -q "^$w\$" "$P" && ok "agent: $w" || bad "agent: wanted $w"; done
else bad "no agent started"; as 'tail -n 8 ~/log.jsonl' 2>&1 | cut -c1-500; as 'journalctl --user -u hive-starter -n 25 --no-pager' 2>&1 | cut -c1-300; fi
exit $fail
