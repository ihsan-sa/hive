# Sourced by run-vm.sh (MODE=own) on the host: the Hive inside an ordinary account, over real SSH logins and logouts,
# with linger on and off, and the report timer firing by itself. No sudo for that account, no logins, public log.
set +e; fail=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }; note() { echo "--   $1"; }
SITE="${HIVE_SITE:-https://hive.ihsan.cc}"
P=("${S[@]/tester@127.0.0.1/person@127.0.0.1}")
R() { "${S[@]}" 'sudo bash -s' <<<"$1"; }            # as root, from the admin's login
L() { "${P[@]}" 'bash -s' <<<"$1"; }                 # one login of the person's: it ends when this returns
R '. /etc/os-release; echo "--   $PRETTY_NAME"; export DEBIAN_FRONTEND=noninteractive; apt-get update -qq; apt-get install -y -qq git curl python3 bubblewrap >/dev/null'
R 'useradd -m -s /bin/bash person; install -d -m 700 -o person -g person ~person/.ssh; install -m 600 -o person -g person ~tester/.ssh/authorized_keys ~person/.ssh/'
U=$(R 'id -u person')

# What is true with nobody logged in as the person, 40s after the last logout (logind waits 10s before stopping a user manager).
away() { sleep 40; R "pgrep -u person -f 'sshd' >/dev/null && echo 'still logged in'; systemctl is-active user@$U"; }
# Is the Hive up, asked from inside a fresh login.
in_session() { L 'for i in $(seq 20); do [ "$(systemctl --user is-active hive-starter)" = active ] && [ "$(systemctl --user is-active hive-dash)" = active ] && break; sleep 1; done; echo "$(systemctl --user is-active hive-starter) $(systemctl --user is-active hive-dash) $(systemctl --user is-enabled hive-report.timer)"'; }
up() { R "pgrep -u person -af 'starter\.py' >/dev/null && pgrep -u person -af 'dash\.py' >/dev/null"; }

out=$(L "curl -fsSL --retry 5 --retry-delay 5 -o get-hive.sh '$SITE/install.sh' && HIVE_ACCEPT=1 HIVE_BRANCH='${HIVE_BRANCH:-}' sh -s -- --this-account <get-hive.sh 2>&1; echo \"exit \$?\"")
echo "$out" | tail -n 30 | sed -E 's/#[A-Za-z0-9_-]{20,}/#SECRET/'
grep -q '^exit 0$' <<<"$out" && ok "own-account install, no sudo" || { bad "own-account install"; L 'tail -n 40 ~/.hive-install.log' | sed -E 's/#[A-Za-z0-9_-]{20,}/#SECRET/'; exit 1; }
s=$(in_session); [ "$s" = "active active enabled" ] && ok "starter, app and report timer up after install" || bad "after install: $s"
linger=$(R 'loginctl show-user person -p Linger --value 2>/dev/null')
note "linger after the install: ${linger:-unknown}"
if [ "$linger" != yes ]; then
  grep -q 'stops when .* logs out' <<<"$out" && ok "install said the Hive stops at logout" || bad "linger is off and the install didn't say"
  R 'loginctl enable-linger person'
fi

# Linger on. The timer is armed to fire after this login has ended.
arm() { L "d=~/.config/systemd/user/hive-report.timer.d; mkdir -p \$d; printf '[Timer]\nOnActiveSec=$1\nAccuracySec=1s\nRandomizedDelaySec=0\n' > \$d/test.conf; systemctl --user daemon-reload; systemctl --user restart hive-report.timer"; }
fired() { R "journalctl _UID=$U --since '$1' --no-pager -o cat | grep -E \"$2\""; }
t=$(R 'date "+%F %T"'); arm 20s
a=$(away); [ "$a" = active ] && ok "linger on: logged out, user manager still running" || bad "linger on, logged out: $a"
up && ok "linger on: logged out, starter and app still running" || bad "linger on: Hive stopped at logout"
fired "$t" "nothing read or sent" && ok "report timer fired while logged out (fresh install: sends nothing)" || { bad "report timer did not fire"; R "journalctl _UID=$U --since '$t' --no-pager | tail -n 20"; }
s=$(in_session); [ "$s" = "active active enabled" ] && ok "linger on: back in, still up" || bad "linger on, back in: $s"

# The same timer with something to send, to a collector on this machine and nowhere else.
R 'cat > /root/sink.py <<PY
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(s):
        b = s.rfile.read(int(s.headers["Content-Length"])); open("/root/sink.log", "ab").write(b + b"\n")
        s.send_response(200); s.end_headers()
http.server.HTTPServer(("127.0.0.1", 9999), H).serve_forever()
PY
systemd-run --unit=sink python3 /root/sink.py >/dev/null 2>&1; sleep 2'
L 'python3 - <<PY
import json, os
f = os.path.expanduser("~/hive/settings.json"); c = json.load(open(f))
c.update(share_url="http://127.0.0.1:9999/", setup_done=True); c["share"]["failures"] = True
json.dump(c, open(f, "w"))
PY'
t=$(R 'date "+%F %T"'); arm 20s; away >/dev/null
fired "$t" "sent [1-9][0-9]*, refused 0" && ok "report timer sent a report while logged out" || { bad "report timer send"; R "journalctl _UID=$U --since '$t' --no-pager | tail -n 20"; }
R 'grep -q heartbeat /root/sink.log' && ok "the collector got the check-in" || bad "nothing arrived at the collector"

# Linger off: the Hive runs while the person is logged in and stops when they log out.
R 'loginctl disable-linger person'
a=$(away); [ "$a" != active ] && ok "linger off: logged out, user manager stopped ($a)" || bad "linger off: user manager still $a"
up && bad "linger off: Hive still running after logout" || ok "linger off: nothing of the Hive left running"
s=$(in_session); [ "$s" = "active active enabled" ] && ok "linger off: a login starts it" || bad "linger off, login: $s"
a=$(away); [ "$a" != active ] && ! up && ok "linger off: the next logout stops it again" || bad "linger off, second logout: $a"
s=$(in_session); [ "$s" = "active active enabled" ] && ok "linger off: and it comes back again" || bad "linger off, second login: $s"
[ "$fail" = 0 ] && echo "PASS" || echo "FAILED"
exit $fail
