#!/bin/bash
# sudo test/sleep.sh OLD-TAG NEW-TAG [quick] : does a Hive check in soon after its computer wakes from sleep? On a throwaway machine with KVM.
# One Ubuntu VM, one user per release, each with that release's own hive-report timer, service and report.py. A stand-in receiver in the VM
# writes down each check-in, and the VM's network is cut, so nothing can reach the real one.
#   1. both timers run from boot until each has checked in (the old one waits 30 to 40 min after boot)
#   2. the VM suspends with an alarm set for a day later; this machine's clock is put on a day for some seconds, so the VM's hardware clock
#      says a day has gone by. A sleep that long by the clock, in a few seconds.
#   3. it stays awake 21 min: who checked in, and how long after waking
# quick: the first check-ins are sent by hand and step 3 lasts 4 min; it only tries out the sleep.
set -u
old=$1 new=$2 quick=${3:-} W=$(mktemp -d); DAY=86400
first=2700 after=1260; [ -z "$quick" ] || { first=60; after=240; }
fail() { echo "FAILED $*"; tail -c 2500 "$W/serial.log" 2>/dev/null; exit 1; }
[ -e /dev/kvm ] || fail "no /dev/kvm on this machine"
I=https://cloud-images.ubuntu.com/noble/current; curl -fsS --retry 3 -o "$W/noble-server-cloudimg-amd64.img" $I/noble-server-cloudimg-amd64.img || fail "image"
(cd "$W" && curl -fsS $I/SHA256SUMS | grep ' \*\?noble-server-cloudimg-amd64.img$' | sha256sum -c --quiet) || fail "image checksum"
qemu-img resize -q "$W/noble-server-cloudimg-amd64.img" 12G
ssh-keygen -q -t ed25519 -N '' -f "$W/key"
printf '#cloud-config\ndisable_root: false\nusers:\n  - name: root\n    ssh_authorized_keys: ["%s"]\n' "$(cat "$W/key.pub")" > "$W/user"
echo 'instance-id: sleep1' > "$W/meta"; cloud-localds "$W/seed.img" "$W/user" "$W/meta" || fail "seed"
for t in "$old" "$new"; do mkdir -p "$W/in/$t"; for f in report.py hive-report.service hive-report.timer; do
  curl -fsS --retry 3 -o "$W/in/$t/$f" "https://raw.githubusercontent.com/ihsan-sa/hive/$t/modules/report/$f" || fail "fetch $t $f"; done; done
cat > "$W/in/recv.py" <<'P'
import http.server, json, time
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(s):
        b = json.loads(s.rfile.read(int(s.headers["Content-Length"])))
        with open("/root/got.log", "a") as f: f.write("%d %s %s\n" % (time.time(), s.path[1:], b.get("type")))
        s.send_response(200); s.end_headers()
    def log_message(s, *a): pass
http.server.HTTPServer(("127.0.0.1", 8099), H).serve_forever()
P
qemu-system-x86_64 -enable-kvm -cpu host -smp 2 -m 3G -drive "file=$W/noble-server-cloudimg-amd64.img,if=virtio" -drive "file=$W/seed.img,if=virtio,format=raw" \
  -rtc base=utc,clock=host -nic user,model=virtio,restrict=on,hostfwd=tcp:127.0.0.1:2222-:22 -display none -serial "file:$W/serial.log" \
  -qmp "unix:$W/qmp,server=on,wait=off" -daemonize -pidfile "$W/pid" || fail "vm start"
trap 'kill "$(cat "$W/pid")" 2>/dev/null' EXIT
O="-i $W/key -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=5"
vm() { ssh $O -p 2222 root@127.0.0.1 "$1"; }
qmp() { python3 - "$W/qmp" "$1" <<'P'
import json, socket, sys
s = socket.socket(socket.AF_UNIX); s.settimeout(10); s.connect(sys.argv[1]); f = s.makefile("rw"); f.readline()
for c in ("qmp_capabilities", sys.argv[2]):
    f.write(json.dumps({"execute": c}) + "\n"); f.flush()
    while True:
        r = json.loads(f.readline())
        if "return" in r or "error" in r: break
print(r.get("return", r).get("status", "ok") if isinstance(r.get("return", r), dict) else r)
P
}
# until_ SECONDS CMD: by the uptime, since this machine's clock is moved on purpose
up_() { cut -d. -f1 /proc/uptime; }
until_() { local end=$(($(up_) + $1)); shift; while :; do "$@" && return 0; [ "$(up_)" -lt "$end" ] || return 1; sleep 1; done; }
until_ 240 vm true </dev/null 2>/dev/null || fail "the VM never answered"
vm 'cloud-init status --wait >/dev/null; systemctl disable -q --now systemd-timesyncd unattended-upgrades apt-daily.timer apt-daily-upgrade.timer 2>/dev/null; true' </dev/null
tar -C "$W/in" -c . | vm 'mkdir -p /root/in && tar -x -C /root/in' || fail "copy"
vm "bash -s $old $new" <<'V' || fail "setup in the VM"
set -e
systemd-run -q --unit=recv /usr/bin/python3 /root/in/recv.py
for t in "$1" "$2"; do u=u${t##*.}; useradd -m -s /bin/bash $u; h=/home/$u
  install -d -o $u -g $u $h/modules $h/modules/report $h/.hive $h/.config $h/.config/systemd $h/.config/systemd/user $h/.config/systemd/user/timers.target.wants
  install -o $u -g $u -m 644 /root/in/$t/* $h/modules/report/
  echo "{\"setup_done\": true, \"share_url\": \"http://127.0.0.1:8099/$u\"}" > $h/settings.json; echo "{\"tag\": \"$t\"}" > $h/.hive/update.json
  for f in hive-report.service hive-report.timer; do ln -s $h/modules/report/$f $h/.config/systemd/user/$f; done
  ln -s $h/modules/report/hive-report.timer $h/.config/systemd/user/timers.target.wants/
  chown -R $u:$u $h; loginctl enable-linger $u; done
V
a=u${old##*.} b=u${new##*.}
timers() { for u in $a $b; do vm "systemctl --user -M $u@ show hive-report.timer -p ActiveState -p NextElapseUSecRealtime -p NextElapseUSecMonotonic | tr '\n' ' '; systemctl --user -M $u@ show hive-report.service -p Result -p ExecMainStartTimestamp | tr '\n' ' '" </dev/null; echo "($u)"; done; }
[ -z "$quick" ] || for u in $a $b; do vm "systemctl --user -M $u@ start hive-report.service" </dev/null; done
both() { vm "grep -q '$a heartbeat' /root/got.log && grep -q '$b heartbeat' /root/got.log" </dev/null 2>/dev/null; }
until_ $first both || { timers; vm 'cat /root/got.log' </dev/null; fail "not both checked in before the sleep"; }
echo "awake $(vm 'cut -d. -f1 /proc/uptime' </dev/null) s since boot; both have checked in:"; vm 'cat /root/got.log' </dev/null; timers
[ -n "$quick" ] || sleep 60
t0=$(vm 'date +%s' </dev/null); n0=$(vm 'wc -l < /root/got.log' </dev/null)
vm "grep -q deep /sys/power/mem_sleep && echo deep > /sys/power/mem_sleep; cat /sys/power/mem_sleep; rtcwake -m no -s $((DAY - 60)) >/dev/null && systemd-run -q --on-active=2 systemctl suspend" </dev/null || fail "suspend command"
asleep() { [ "$(qmp query-status)" = suspended ]; }
until_ 60 asleep || fail "never suspended: $(qmp query-status)"
echo "suspended; the hardware clock goes on a day"
timedatectl set-ntp false 2>/dev/null; systemctl stop chrony systemd-timesyncd 2>/dev/null
date -s "@$(($(date +%s) + DAY))" >/dev/null
how="by its own alarm"; until_ 15 eval '! asleep' || { how="by a wake-up from outside, the alarm did not ring"; qmp system_wakeup; until_ 15 eval '! asleep'; }
sleep 3; date -s "@$(($(date +%s) - DAY))" >/dev/null
until_ 60 vm true </dev/null 2>/dev/null || fail "no answer after waking"
t1=$(vm 'date +%s' </dev/null); slept=$((t1 - t0))
wake=$(vm "journalctl -b -o short-unix --no-pager | grep -i 'suspend exit' | tail -1 | cut -d. -f1" </dev/null)
echo "woke $how; by its clock $slept s went by; kernel: suspend exit at $wake; $(vm 'journalctl -b --no-pager | grep -c "suspend entry"' </dev/null) suspend"
[ "$slept" -gt 21600 ] && [ -n "$wake" ] || fail "the VM's clock did not go on more than 6 hours"
timers; sleep $((after - 20))
timers; echo "all check-ins:"; vm 'cat /root/got.log' </dev/null
awake=$(($(vm 'date +%s' </dev/null) - wake)); echo "awake $awake s since waking"
[ "$awake" -lt $((after + 300)) ] || fail "the clock moved again"
for u in $a $b; do s=$(vm "tail -n +$((n0 + 1)) /root/got.log | grep -m1 '$u heartbeat' | cut -d' ' -f1" </dev/null)
  [ -n "$s" ] && [ $((s - wake)) -le 1200 ] && echo "RESULT $u: checked in $((s - wake)) s after waking" || echo "RESULT $u: no check-in within 20 min of waking (watched $awake s)"; done
