#!/bin/sh
# test/fedora.sh RPM [FEDORA-VERSION] : a full install on Fedora, from the .rpm to a running Hive (cleandeb.sh stops at the
# app's first screen). Boots a Fedora container with systemd as PID 1, installs the .rpm with dnf, then as a plain user
# WITHOUT passwordless sudo, as a person's Fedora account is: test/real.js (the app runs the site's real installer in this
# account and must end in the Hive's web app) and test/deb.js (the menu entry's command opens the app at the Hive).
# The test's own node is kept off the PATH, so it can't stand in for something the Hive should have brought.
# Not a Fedora desktop: no SELinux enforcing, GNOME or Wayland (Xvfb stands in). Runs with podman.
# Build the image outside heavy first (see crostini.sh): FEDORA_BUILD_ONLY=1 sh test/fedora.sh RPM; then heavy --quick timeout 285
# sh test/fedora.sh RPM (under 5 min on 2026-12-22; heavy timeout 3000 when the machine is slow).
# build.yml's linux-fedora job runs it on every push, so each weekly re-proof does.
set -u
case "${DBUS_SESSION_BUS_ADDRESS:-}" in *h2-heavy-no-bus) export DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u)/bus";; esac
rpm=$(readlink -f "${1:?usage: test/fedora.sh PATH.rpm [45]}"); rel=${2:-45}; src=$(cd "$(dirname "$0")/.." && pwd)
name=hive-fedora-$$; img=localhost/hive-fedora:$rel
ctx=$(mktemp -d); cd /
cat > "$ctx/Containerfile" <<IN
FROM registry.fedoraproject.org/fedora:$rel
RUN dnf install -y -q systemd dbus-daemon sudo xorg-x11-server-Xvfb xorg-x11-xauth procps-ng iproute xz tar bubblewrap >/dev/null \\
 && mkdir -p /opt/testnode && curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ -C /opt/testnode --strip-components=1 \\
 && useradd -m -s /bin/bash -G wheel person
CMD ["/sbin/init"]
IN
podman image exists "$img" && built=1 || built=; [ -n "$built" ] || for w in 0 15 30; do sleep $w; podman build -q --network=host -t "$img" "$ctx" >/dev/null && { built=1; break; }; done
[ -n "$built" ] || { echo "FAILED image build"; rm -rf "$ctx"; exit 1; }
[ -n "${FEDORA_BUILD_ONLY:-}" ] && { rm -rf "$ctx"; echo "image $img built"; exit 0; }
trap 'podman rm -f "$name" >/dev/null 2>&1; rm -rf "$ctx"' EXIT
podman run -d --name "$name" --systemd=always --network=host -v "$src:/src:ro" -v "$rpm:/tmp/app.rpm:ro" "$img" >/dev/null || { echo "FAILED container start"; exit 1; }
ct() { podman exec "$name" "$@"; }
for _ in $(seq 30); do ct systemctl is-system-running 2>/dev/null | grep -qE 'running|degraded' && break; sleep 1; done
ct dnf install -y /tmp/app.rpm > "$ctx/dnf.log" 2>&1 || { echo "FAILED dnf install: $(tail -3 "$ctx/dnf.log" | tr '\n' ' ')"; exit 1; }
ct sh -c '. /etc/os-release; echo "$PRETTY_NAME, $(rpm -q hive-app)"'
uid=$(ct id -u person)
# A person at the desktop has a login session; linger gives this account the same user manager without one.
ct loginctl enable-linger person
for _ in $(seq 30); do ct test -S /run/user/$uid/bus && break; sleep 1; done
as() { podman exec -u person -w /home/person -e XDG_RUNTIME_DIR=/run/user/$uid -e DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$uid/bus -e HOME=/home/person -e NODE_PATH=/src/node_modules $extra "$name" "$@"; }; extra=
as sudo -n true 2>/dev/null && { echo "FAILED setup: the account has passwordless sudo"; exit 1; }
state='echo "hive in this account: $(cd ~/hive/core 2>/dev/null && git describe --tags 2>/dev/null || echo none)"; echo "user units running: $(systemctl --user list-units --state=running --no-legend "h*" | awk "{print \$1}" | tr "\n" " ")"; echo "failed units: $(systemctl --user --failed --no-legend | wc -l)"; bash -lc "command -v hive || echo no hive command in a login shell"'
extra="-e HIVE_APP_REAL=1 -e HIVE_REPORT=0 -e HIVE_REAL_MINUTES=${HIVE_REAL_MINUTES:-40}"
if as xvfb-run -a -s "-screen 0 1280x1024x24" /opt/testnode/bin/node /src/test/real.js /opt/Hive/hive-app; then extra=; as sh -c "$state"; echo "ok fedora $rel real install: the app installed the Hive in a plain account and ended at its web app"
else echo "FAILED fedora $rel real install"; extra=; as sh -c "$state; journalctl --user --no-pager -n 40 2>/dev/null; systemctl --user --failed --no-pager"; exit 1; fi
if as xvfb-run -a -s "-screen 0 1280x1024x24" /opt/testnode/bin/node /src/test/deb.js; then echo "ok fedora $rel menu entry: opens the app at the Hive, signed in"
else echo "FAILED fedora $rel menu entry"; exit 1; fi
