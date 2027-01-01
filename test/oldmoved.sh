#!/bin/sh
# test/oldmoved.sh DEB OUT-DIR : Linux .deb with an old Hive (v0.x) in the person's own account, in test/debplain.sh's Ubuntu 24.04
# container: test/oldhive.sh makes the stand-in, apt installs the .deb, test/oldmoved.js presses Install and Accept in the app.
# sudo asks for a password there, as a person's does. Build the image first: DEBPLAIN_BUILD_ONLY=1 sh test/debplain.sh DEB
set -u
case "${DBUS_SESSION_BUS_ADDRESS:-}" in *h2-heavy-no-bus) export DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u)/bus";; esac
deb=$(readlink -f "${1:?usage: test/oldmoved.sh PATH.deb OUT-DIR}"); out=$(readlink -f "${2:?}"); src=$(cd "$(dirname "$0")/.." && pwd); cd /
n=hive-oldmoved-$$; trap 'podman rm -f $n >/dev/null 2>&1' EXIT; fail() { echo "FAILED $*"; exit 1; }
podman run -d --name $n --systemd=always --network=host -v "$src:/src:ro" -v "$deb:/tmp/app.deb:ro" -v "$out:/out" localhost/hive-debplain:ubuntu-24.04 >/dev/null || fail "container start"
ct() { podman exec $n "$@"; }
for _ in $(seq 30); do ct systemctl is-system-running 2>/dev/null | grep -qE 'running|degraded' && break; sleep 1; done
uid=$(ct id -u person); ct loginctl enable-linger person; ct chmod 777 /out
for _ in $(seq 30); do ct test -S /run/user/$uid/bus && break; sleep 1; done
ct sh -c "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y /tmp/app.deb git" > "$out/old-apt.log" 2>&1 || fail "apt: $(tail -3 "$out/old-apt.log")"
as() { podman exec -u person -w /home/person -e USER=person -e HOME=/home/person -e XDG_RUNTIME_DIR=/run/user/$uid -e DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$uid/bus -e NODE_PATH=/src/node_modules -e HIVE_APP_REAL=1 -e HIVE_REPORT=0 $n "$@"; }
# A person's home has files of their own in it, which the new Hive's agents must not get.
as sh -c 'mkdir -p ~/Documents ~/.ssh && echo mine > ~/Documents/letter.txt'
echo "the .deb is in: hive-app $(ct sh -c 'dpkg-query -W -f "\${Version}" hive-app 2>/dev/null || dpkg-query -W -f "\${Version}" hive')"
as sh /src/test/oldhive.sh || fail "stand-in"
as xvfb-run -a -s "-screen 0 1280x1024x24" /opt/testnode/bin/node /src/test/oldmoved.js /opt/Hive/hive-app /out; rc=$?
as sh -c 'echo "the old command was called with: $(cat ~/old-hive-called 2>/dev/null || echo nothing)"; echo "user units: $(systemctl --user list-units --state=running --no-legend "h*" | awk "{print \$1}" | tr "\n" " ")"; echo "home: $(ls ~ | tr "\n" " ")"; echo "their own file: $(cat ~/Documents/letter.txt)"'
exit $rc
