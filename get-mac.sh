#!/bin/sh
# Install the Hive on a Mac. One line:
#   curl -fsSL https://hivelab.ca/install-mac.sh | sh
# The Hive needs Linux with systemd, so this makes a small Linux VM (Lima, on Apple's Virtualization framework) and runs the normal
# Linux install inside it, as the Windows line does in WSL. The VM can't see your files: no folder of the Mac is shared with it.
# Run it again to update. Everything lives in ~/.hive. It uses only what every Mac has: no sudo, Homebrew, Python, or Apple's developer
# tools. Don't call git or python3 here: on a Mac without the tools they open Apple's install dialog.
# Everything is inside main, so a download cut short runs nothing.
set -eu

LIMA_VERSION=2.2.1
LIMA_SHA_ARM64=9e9eacce88f37e185c346bad73aa6136f738d8cdf8c3bb23cd42b071824bc66e
LIMA_SHA_X86_64=6b776e4bc41f358e6ee01fefcc78e2eb26f11635a0fcff632234af77a566c6c4
VM=hive
AGENT=hive.vm
KEEPER=hive.keep
MARK='# added by the Hive installer'
# Until a real Mac has passed mac-check.sh. Then this goes to yes, and nobody is asked, here or from get.sh, which runs this script on a Mac.
TESTED=no

die() { echo "hive: $*" >&2; exit 1; }

# An install that stops before Linux starts in the VM, or after it when the Hive gives no address, can be told to the Hive's makers, only with a yes: asked on the terminal, or HIVE_REPORT=1 where there's none (HIVE_REPORT=0 never asks). If it stops on Windows or a Mac before Linux starts, only the step and the error go, with no log.
# It holds only the stage that stopped, a fixed label for it, the exit code, the version and the OS family and chip, and no log, names, folders or printed text: this script keeps no log and has no scrub, so it sends nothing it didn't write itself.
# A stop inside the VM's own install is asked about by that install when it has a terminal, which the VM has not; then this asks, and sends the same fixed words. Wrong OS, an unknown option, sudo and the test-build gate are refusals, not failures: they offer nothing.
REPORT_URL="${HIVE_SHARE_URL:-https://hive-reports.ihsan.cc/v1/report}"
STOP=""; WHY=""
# Why the VM didn't start, in Lima's own words: the last error or fatal lines of its log (JSON or key=value), at most two, cut short.
# limactl itself says only "exiting, status=..."; the cause, such as "Virtualization is not available on this hardware", is in this file.
vm_why() {
  [ -r "$1" ] || return 0
  w=$(grep -E '"level":"(error|fatal)"|level=(error|fatal)' "$1" 2>/dev/null | grep -v 'exiting, status=' | tail -n 2)
  [ -n "$w" ] || w=$(grep -v '^[[:space:]]*$' "$1" 2>/dev/null | tail -n 1)
  [ -z "$w" ] || printf '%s\n' "$w" | sed -E -e 's/.*"msg":"(([^"\\]|\\.)*)".*/\1/' -e 's/.*msg="(([^"\\]|\\.)*)".*/\1/' -e 's/ UserInfo=\{.*//' -e 's/\\"/"/g' \
    | cut -c 1-300 | sed 's/^/hive: Lima says: /' >&2
}
stage() { STOP=$1; WHY=$2; }
stop_report() {
  rc=$1
  case "$REPORT_URL" in http*) ;; *) return 0 ;; esac
  [ "${HIVE_REPORT:-}" != 0 ] || return 0
  # The VM's install was told to send (HIVE_REPORT=1) and sends its own.
  [ "$STOP" != vm-install ] || [ "${HIVE_REPORT:-}" != 1 ] || return 0
  if [ "${HIVE_REPORT:-}" != 1 ]; then
    ( : </dev/tty ) 2>/dev/null || return 0
    printf "Send this failure to the Hive's makers so they can fix it? It holds the installer version, the step that failed, a short error label, and the OS and chip type. No log, names or folders. Type y to send: " >/dev/tty
    read -r a </dev/tty || a=""
    case "$a" in y | Y | yes | Yes) ;; *) return 0 ;; esac
  fi
  case "$rc" in "" | *[!0-9]*) rc=1 ;; esac
  chip=$(uname -m 2>/dev/null | tr -cd 'a-z0-9_' | cut -c1-16); [ -n "$chip" ] || chip=unknown
  ref="i$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
  if curl -fsS -m 20 -H 'Content-Type: application/json' -d "{\"install\":\"$ref\",\"version\":\"0\",\"type\":\"failure\",\"kind\":\"install\",\"os\":\"mac/$chip\",\"message\":\"install stopped at $STOP: $WHY (exit $rc)\"}" "$REPORT_URL" >/dev/null 2>&1
  then echo "Sent, thank you. If you open an issue, this is its reference: $ref"
  else echo "Could not send it just now."; fi
}
# A stop at one of these stages also asks the site once, as the Linux line does at its end: mac/failed-<stage> in the address and nothing
# else (no id, no log, no answer read), with no question. HIVE_REPORT=0 sends nothing, nor does a run the desktop app started (it counts its
# own). A stop inside the VM's install is told by that install. After web-address the VM's install has already told done, so that run shows twice.
STEP_URL="${HIVE_STEP_URL:-https://hivelab.ca/install-step}"
step_ping() {
  case "$STEP_URL" in http*) ;; *) return 0 ;; esac
  [ "${HIVE_REPORT:-}" != 0 ] && [ "${HIVE_FROM_APP:-}" != 1 ] && [ "$STOP" != vm-install ] || return 0
  curl -fsS -m 5 -o /dev/null "$STEP_URL/mac/failed-$STOP" </dev/null >/dev/null 2>&1 || true
}
on_exit() { rc=$?; trap - EXIT INT TERM HUP; [ -z "$STOP" ] || [ "$rc" = 0 ] || [ "$rc" -ge 128 ] || { step_ping; stop_report "$rc" || true; }; exit "$rc"; }
trap on_exit EXIT
trap 'exit 130' INT TERM HUP

# The VM. No mounts and no SSH keys from the Mac. Only the app's own ports reach the Mac, and only on its loopback.
# Provision runs at every boot. It stops ordinary users inside reaching Lima's addresses, since 192.168.5.2 is the Mac's own localhost.
# Replies stay open, because Lima's own connection comes in through that address; DNS stays open too, and root is left alone for Lima's agent.
vm_yaml() {
  cat <<Y
minimumLimaVersion: 2.0.0
base:
- template:_images/ubuntu-24.04
vmType: ${HIVE_VMTYPE:-vz}
cpus: $1
memory: "$2GiB"
disk: "60GiB"
mounts: []
# Lima's own DNS server panics ("recvfrom: socket is not connected", dns.go:379) and takes the host agent down, which hung the install on the Mac rig five runs in a row. The VM uses the Mac's network DNS instead.
hostResolver: {enabled: false}
containerd: {system: false, user: false}
ssh: {loadDotSSHPubKeys: false, forwardAgent: false, forwardX11: false}
portForwards:
- guestIP: 127.0.0.1
  guestPortRange: [8077, 8176]
  hostIP: 127.0.0.1
- guestIP: 0.0.0.0
  guestIPMustBeZero: false
  guestPortRange: [1, 65535]
  proto: any
  ignore: true
provision:
- mode: system
  script: |
    #!/bin/sh
    # Lima 2.2.1 on Ubuntu 24.04: ending the first login at boot can leave logind spinning. Logins then take
    # minutes and linger is lost, so the install's own linger fails too (lima-vm/lima#5730, reported on Apple silicon).
    # logind ignores SIGTERM in that state, and sessions survive the kill.
    if ! timeout 5 loginctl list-sessions >/dev/null 2>&1; then
      systemctl kill --signal=SIGKILL systemd-logind.service || true
      systemctl start systemd-logind || true
    fi
    loginctl enable-linger "\${LIMA_CIDATA_USER}" || true
- mode: system
  script: |
    #!/bin/bash
    set -eu
    command -v nft >/dev/null || { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nftables; }
    nft -f - <<'N'
    table inet hive_mac
    delete table inet hive_mac
    table inet hive_mac {
      chain out {
        type filter hook output priority 0; policy accept;
        oifname "lo" accept
        ct state established,related accept
        meta skuid 0 accept
        ip daddr 192.168.5.0/24 th dport 53 accept
        ip daddr 192.168.5.0/24 reject
      }
    }
    N
    # Ubuntu 24.04 stops a normal user making a user namespace unless a profile allows it, and the sandbox around agents is made of them. This re-allows them for bubblewrap, with no capabilities for what runs inside. The same bytes as get.sh.
    if command -v apparmor_parser >/dev/null; then
      cat > /etc/apparmor.d/bwrap <<'A'
    # installed by the Hive
    abi <abi/4.0>,
    include <tunables/global>
    profile bwrap /usr/bin/bwrap flags=(attach_disconnected,mediate_deleted) {
      allow capability,
      allow file rwlkm /{**,},
      allow network,
      allow unix,
      allow ptrace,
      allow signal,
      allow mqueue,
      allow io_uring,
      allow userns,
      allow mount,
      allow umount,
      allow pivot_root,
      allow dbus,
      allow pix /** -> &bwrap//&unpriv_bwrap,
    }
    profile unpriv_bwrap flags=(attach_disconnected,mediate_deleted) {
      allow file rwlkm /{**,},
      allow network,
      allow unix,
      allow ptrace,
      allow signal,
      allow mqueue,
      allow io_uring,
      allow userns,
      allow mount,
      allow umount,
      allow pivot_root,
      allow dbus,
      allow pix /** -> &unpriv_bwrap,
      audit deny capability,
    }
    A
      apparmor_parser -r /etc/apparmor.d/bwrap || echo "couldn't load the bubblewrap profile: the sandbox check will say so" >&2
    fi
Y
}

# The command on the Mac: hive anything runs in the VM, starting it first if it's stopped.
wrapper() {
  printf '#!/bin/sh\n# The Hive runs in a Linux VM; this passes commands to it. Made by the Mac installer.\nHU=%s\n' "$U"
  cat <<'W'
set -eu
export LIMA_HOME="$HOME/.hive/lima"
L="$HOME/.hive/lima-dist/bin/limactl"
# vm-off: the owner stopped the VM, so hive-keep leaves it alone. Starting it, by any command, takes the mark off.
up() { rm -f "$HOME/.hive/vm-off"; [ "$("$L" list hive --format '{{.Status}}' 2>/dev/null)" = Running ] || "$L" start --tty=false hive >&2; }
# Not sudo -i: it leaves each $ for the VM's login shell to expand, so a word like "costs $5" would change on the way.
# shellcheck disable=SC2016  # these expand in the VM
in_vm() { "$L" shell --workdir / hive sudo -u "$HU" -H bash -lc 'cd; export XDG_RUNTIME_DIR=/run/user/$(id -u); exec "$@"' _ "$@"; }
# The VM can show Running while its ssh refuses (seen on Intel Macs in CI); one restart brings ssh back.
web() { rc=0; out=$(in_vm hive web 2>&1) || rc=$?
  if [ "$rc" != 0 ] && printf '%s' "$out" | grep -q 'ssh: connect to host .*Connection refused'; then
    echo "The Hive's VM isn't answering. Restarting it..." >&2
    "$L" stop hive >/dev/null 2>&1 || true; up; rc=0; out=$(in_vm hive web 2>&1) || rc=$?
  fi
  printf '%s\n' "$out"; return "$rc"; }
address() { web 2>/dev/null | tr -d '\r' | sed -n 's/.*\(http:[^ ]*\).*/\1/p' | head -n 1; }
case "${1:-}" in
  vm)
    case "${2:-}" in
      start) up ;;
      stop) : > "$HOME/.hive/vm-off"; "$L" stop hive ;;
      status) "$L" list hive --format '{{.Status}}' ;;
      *) echo "hive vm start, stop or status: the Linux VM the Hive runs in. After a stop it stays off until you log in again or use the Hive." ;;
    esac
    ;;
  shell)
    # hive shell [NAME]: a terminal in a Hive's home as its user; this command's own Hive when no name is given.
    u=${2:-$HU}
    case $u in ''|-*|*[!abcdefghijklmnopqrstuvwxyz0123456789_-]*) u=root ;; esac
    if [ $# -gt 2 ] || [ "$u" = root ] || [ ${#u} -gt 32 ]; then
      echo "usage: ${0##*/} shell [NAME], with NAME a Hive's user name (not root)" >&2; exit 2
    fi
    up
    # The VM's own user may sudo (a Hive's user may not); sudo -iu gives that Hive's login shell, in its home.
    # shellcheck disable=SC2016  # these expand in the VM
    exec "$L" shell --workdir / hive sh -c 'n=$(id -u "$1" 2>/dev/null) || { echo "There is no Hive called $1 here." >&2; exit 1; }; [ "$n" -ge 1000 ] && [ "$n" != 65534 ] || { echo "$1 is a system user, not a Hive." >&2; exit 1; }; exec sudo -iu "$1"' _ "$u"
    ;;
  open)
    up; a=$(address)
    case "$a" in http://localhost*|http://127.0.0.1*) ;; *) echo "hive: no address yet. Try: hive web" >&2; exit 1 ;; esac
    # The VM can be up a while before the app answers, so wait for it rather than open a page that says it can't connect.
    base=$(printf '%s' "$a" | sed 's|^\(http://[^/]*\)/.*|\1/|'); n=0
    until curl -s -o /dev/null --max-time 2 "$base" || [ "$n" -ge 45 ]; do n=$((n + 1)); sleep 2; done
    # --print: only say the address (the desktop app shows it in its own window), as hive open --print does on Linux and Windows.
    if [ "${2:-}" = --print ]; then printf '%s\n' "$a"; else open "$a"; fi
    ;;
  web) up; if [ $# = 1 ]; then web; else in_vm hive "$@"; fi ;;
  *) up; in_vm hive "$@" ;;
esac
W
}

# A Hive icon in ~/Applications that runs hive open, so nobody needs Terminal to come back. Made here, on this Mac, so Gatekeeper has nothing to quarantine.
# The icon is taken from the VM and made into an .icns with the Mac's own sips and iconutil; if either fails, the app just has the plain icon.
make_app() {
  A="$HOME/Applications/Hive.app"
  # The icon opens the first Hive; another one opens from the desktop app or its own command.
  [ "$U" = hive ] || return 0
  [ ! -e "$A" ] || grep -qs 'made by the Hive install' "$A/Contents/MacOS/Hive" || { echo "$A is something else, so I left it."; return 0; }
  rm -rf "$A"; mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources" || return 0
  printf '#!/bin/sh\n# made by the Hive install\n# The Hive desktop app, if it is installed, is the one way in; this icon just hands over to it.\na=${HIVE_DESKTOP_APP:-/Applications/Hive.app}\n[ -d "$a" ] && exec open "$a"\nexec "%s/bin/hive" open\n' "$D" > "$A/Contents/MacOS/Hive"; chmod +x "$A/Contents/MacOS/Hive"
  cat > "$A/Contents/Info.plist" <<'PL'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Hive</string>
  <key>CFBundleDisplayName</key><string>Hive</string>
  <key>CFBundleIdentifier</key><string>local.hive.launcher</string>
  <key>CFBundleExecutable</key><string>Hive</string>
  <key>CFBundleIconFile</key><string>Hive</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PL
  t=$(mktemp -d) && "$L" shell --workdir / "$VM" sudo -u "$U" -H bash -lc 'cat ~/modules/dash/web/icons/hive-1024.png' </dev/null > "$t/h.png" 2>/dev/null \
    && mkdir "$t/Hive.iconset" && for z in 16 32 64 128 256 512; do
      sips -z "$z" "$z" "$t/h.png" --out "$t/Hive.iconset/icon_${z}x${z}.png" >/dev/null 2>&1 || break
      sips -z $((z * 2)) $((z * 2)) "$t/h.png" --out "$t/Hive.iconset/icon_${z}x${z}@2x.png" >/dev/null 2>&1 || break
    done && iconutil -c icns "$t/Hive.iconset" -o "$A/Contents/Resources/Hive.icns" >/dev/null 2>&1 || true
  rm -rf "${t:-}"
  echo "There's now a Hive app in your Applications folder (in your home folder). Open it, or drag it to the Dock."
}

# What launchd runs. "login": start the VM. Without a word, every 2 minutes: start it again if it has stopped (a crash, or something killed it), as the loop does on Windows.
# It leaves the VM alone after hive vm stop (vm-off), and looks twice, 20 seconds apart, so it never cuts into a restart by the install or hive web.
# It also repairs the page's way from the Mac into the VM, and puts a notice on the Mac's screen when the Hive needs its owner.
keeper() {
  printf '#!/bin/sh\n# Starts the Hive VM at login, and again when it stops. Made by the Mac installer.\n'
  cat <<'K'
D="$HOME/.hive"; L="$D/lima-dist/bin/limactl"; T="$D/keep.tries"
export LIMA_HOME="$D/lima"
[ "${1:-}" != login ] || { rm -f "$D/vm-off"; exec "$L" start --tty=false --foreground hive; }
[ -x "$L" ] || exit 0
# Lima still says Running when only the VM's own process has died. That process keeps the disk open, so a disk nobody has open is a dead VM.
# lsof also prints nothing when it can't look, so it first has to find this script.
dead() {
  set --; for f in "$LIMA_HOME/hive/disk" "$LIMA_HOME/hive/diffdisk"; do [ ! -f "$f" ] || set -- "$@" "$f"; done
  [ $# -gt 0 ] && [ -n "$(lsof -t -p $$ 2>/dev/null)" ] && [ -z "$(lsof -t -- "$@" 2>/dev/null)" ]
}
# An empty answer is no VM at all (an install or uninstall under way), so that is left alone.
down() { [ ! -e "$D/vm-off" ] || return 1; s=$("$L" list hive --format '{{.Status}}' 2>/dev/null); case "$s" in Stopped | Broken) ;; Running) dead ;; *) return 1 ;; esac; }
# Run a script in the VM as root, its output in a file. seconds, file, script, its words.
# A Mac has no timeout command. A VM that doesn't answer must not hold up the restart below.
# A VM that dies during the looks here is a stopped one: begin again, or the repair's own waits keep it off for minutes more (4.5 minutes on a Mac runner).
ask_vm() {
  end=$(($(date +%s) + $1)); o=$2; shift 2
  "$L" shell --workdir / hive sudo sh -c "$@" </dev/null > "$o" 2>/dev/null &
  p=$!
  while kill -0 "$p" 2>/dev/null; do
    ! dead || { { pkill -P "$p"; kill "$p"; } 2>/dev/null; exec "$0"; }
    [ "$(date +%s)" -lt "$end" ] || { pkill -P "$p"; kill "$p"; } 2>/dev/null; sleep 1
  done
  [ ! -f "$o" ] || { tr -d '\r' < "$o" > "$o.t"; mv "$o.t" "$o"; }
}
# After the Mac slept, Lima's forward of the Hive's port can be dead while the app in the VM is fine (4 of 9 pauses on a Mac runner), and it stays dead.
# So when a Hive's page doesn't answer here but does in the VM: restart Lima's guest agent, which makes Lima forward again, then that Hive's app.
# It never restarts the VM, which would cut off the agents' work. A try that didn't help is made again after half an hour, and after 3 tries once a day.
shut() { q=""; for i in "$@"; do curl -s -o /dev/null -m 5 "http://127.0.0.1:$i/login" || q="$q $i"; done; [ -n "$q" ]; }
open_soon() { j=0; while shut "$@"; do j=$((j + 1)); [ "$j" -lt "$tries" ] || return 1; ! dead || exec "$0"; sleep 2; done; }
reach() {
  P="$D/keep.ports"; R="$D/keep.reach"
  [ "${s:-}" = Running ] || return 0
  if [ -z "$(find "$P" -mmin -60 -size +0 2>/dev/null)" ]; then
    ask_vm 30 "$P" 'cat /var/lib/hive/ports'
    awk 'NF == 2 && $2 ~ /^[0-9]+$/ && $2 >= 8077 && $2 <= 8176 { print $2 }' "$P" > "$P.t"; mv "$P.t" "$P"
  fi
  # shellcheck disable=SC2046  # one word a port
  shut $(cat "$P") || { rm -f "$R"; return 0; }
  n=$(cat "$R" 2>/dev/null); case "$n" in "" | *[!0-9]*) n=0 ;; esac
  m=30; [ "$n" -lt 3 ] || m=1440
  [ -z "$(find "$R" -mmin -$m 2>/dev/null)" ] || return 0
  # Right after a wake or a restart the page may only be late.
  tries=10
  # shellcheck disable=SC2086
  ! open_soon $q || return 0
  # shellcheck disable=SC2086
  ask_vm 60 "$D/keep.asked" 'for i; do curl -s -o /dev/null -m 5 http://127.0.0.1:$i/login && echo $i; done' _ $q
  w=$(grep -xE '[0-9]+' "$D/keep.asked" | tr '\n' ' '); rm -f "$D/keep.asked"
  [ -n "$w" ] || return 0
  echo $((n + 1)) > "$R"; how="restarting Lima's guest agent"
  ask_vm 60 /dev/null 'systemctl restart lima-guestagent'
  # shellcheck disable=SC2086
  if ! open_soon $w; then
    how="restarting the app"
    # shellcheck disable=SC2086
    ask_vm 60 /dev/null 'for i; do u=$(awk -v p=$i "\$2 == p { print \$1 }" /var/lib/hive/ports); [ -n "$u" ] && sudo -u "$u" XDG_RUNTIME_DIR=/run/user/$(id -u "$u") systemctl --user restart hive-dash; done' _ $w
    tries=15
    # shellcheck disable=SC2086
    open_soon $w || how=""
  fi
  echo "$(date '+%Y-%m-%d %H:%M:%S') the page didn't answer on this Mac and did in the VM; ${how:+fixed by }${how:-not fixed}" >> "$D/keep.log"
  [ -z "$how" ] || rm -f "$R"
}
# The Hive has no way to this screen, so this asks it every 15 minutes whether it needs its owner (starter.py desktop_notice touches ~/.hive/desktop-notice).
# It reads no words from the Hive, only "due", shows the same fixed sentence, and at most one in 20 hours. With the desktop app open it stays quiet: that shows its own.
# A dialog, because macOS drops a script's "display notification" without a word until someone allows it (seen on macOS 15). It doesn't take the keyboard.
notice() {
  a="$D/notice.asked"
  [ "${s:-}" = Running ] && [ -z "$(find "$a" -mmin -15 2>/dev/null)" ] || return 0
  : > "$a"
  ! pgrep -x Hive >/dev/null 2>&1 || return 0
  ask_vm 30 "$a" 's=/var/lib/hive-notice; find $s -mmin -1200 2>/dev/null | grep -q . && exit; for f in /home/*/.hive/desktop-notice; do test -f $f || continue; test -e $s && ! test $f -nt $s && continue; touch $s; echo due; exit; done'
  grep -qx due "$a" || return 0
  # It stays up for 8 hours, so it runs on after this script.
  ( r=$(osascript -e 'display dialog "Your Hive needs you. Its agents may have stopped, often because the Claude sign-in ended." with title "Hive" buttons {"Later", "Open the Hive"} default button 2 giving up after 28800' 2>&1); c=$?
    echo "$(date '+%Y-%m-%d %H:%M:%S') notice on the screen, osascript $c: $r" >> "$D/keep.log"
    case "$r" in *"returned:Open the Hive"*) ;; *) exit 0 ;; esac
    [ ! -d "$HOME/Applications/Hive.app" ] || exec open "$HOME/Applications/Hive.app"
    for b in "$D"/bin/hive*; do exec "$b" open; done ) </dev/null >/dev/null 2>&1 &
}
# Tries are forgotten once it has stayed up for half an hour.
down || { [ -z "$(find "$T" -mmin +30 2>/dev/null)" ] || rm -f "$T"; reach; notice; exit 0; }
sleep 20
down || exit 0
n=$(cat "$T" 2>/dev/null); case "$n" in "" | *[!0-9]*) n=0 ;; esac
# A VM that won't stay up: after 5 tries, one an hour.
[ "$n" -lt 5 ] || [ -z "$(find "$T" -mmin -60 2>/dev/null)" ] || exit 0
echo $((n + 1)) > "$T"
[ "$n" -gt 0 ] || : > "$D/keep.log"
echo "$(date '+%Y-%m-%d %H:%M:%S') the VM had stopped; starting it, try $((n + 1))" >> "$D/keep.log"
[ "$s" != Running ] || "$L" stop -f hive </dev/null >> "$D/keep.log" 2>&1
# The start waits up to 10 minutes for the VM. If the VM dies meanwhile (its disk was open and no longer is), begin again.
"$L" start --tty=false hive </dev/null >> "$D/keep.log" 2>&1 &
p=$!; seen=""
while kill -0 "$p" 2>/dev/null; do
  sleep 10
  if ! dead; then seen=1; elif [ -n "$seen" ] && kill -0 "$p" 2>/dev/null; then kill "$p" 2>/dev/null; wait "$p" 2>/dev/null; exec "$0"; fi
done
K
}

# launchd reads a plist at the next login; main also loads the keeper's right away. Not "Background": that would slow the agents.
# AbandonProcessGroup: launchd would otherwise end the VM's processes when the job that started them ends.
agent_plist() { # label, what starts it, hive-keep's word if any
  cat <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$1</string>
  <key>ProgramArguments</key>
  <array>
    <string>$D/hive-keep</string>${3:+
    <string>$3</string>}
  </array>
  $2
  <key>AbandonProcessGroup</key><true/>
  <key>ProcessType</key><string>Standard</string>
  <key>StandardOutPath</key><string>$D/vm.log</string>
  <key>StandardErrorPath</key><string>$D/vm.log</string>
</dict>
</plist>
P
}

add_to_path() {
  line="export PATH=\"\$HOME/.hive/bin:\$PATH\" $MARK"
  files="$HOME/.zprofile"
  # bash reads the first of these it finds, so a new .bash_profile would hide someone's .profile.
  if [ -e "$HOME/.bash_profile" ] || [ ! -e "$HOME/.profile" ]; then files="$files $HOME/.bash_profile"; else files="$files $HOME/.profile"; fi
  for f in $files; do
    grep -qF "$MARK" "$f" 2>/dev/null || printf '%s\n' "$line" >> "$f"
  done
}

# GitHub answers 429 when it has had too many downloads from one address. The connection is fine then, so checking it is the wrong advice.
CROWDED="is refusing downloads for now, because too many came at once. Wait a few minutes, then run the same line again"
get_lima() {
  # Not uname -m: under Rosetta an Apple silicon Mac says x86_64.
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then arch=arm64 sha=$LIMA_SHA_ARM64; else arch=x86_64 sha=$LIMA_SHA_X86_64; fi
  [ "$(cat "$D/lima-dist/.version" 2>/dev/null || true)" != "$LIMA_VERSION-$arch" ] || return 0
  echo "Getting Lima $LIMA_VERSION, which runs the VM..."
  t=$(mktemp -d "$D/get.XXXXXX")
  # --retry-max-time: a server that says "come back in an hour" is not waited for. curl then stops with exit code 0 and no file (seen with 8.18), so -s looks for the file.
  code=$(curl -fsSL --retry 4 --retry-delay 10 --retry-max-time 600 -w '%{http_code}' -o "$t/lima.tgz" "https://github.com/lima-vm/lima/releases/download/v$LIMA_VERSION/lima-$LIMA_VERSION-Darwin-$arch.tar.gz") && [ -s "$t/lima.tgz" ] \
    || { rm -rf "$t"; stage lima-download "Lima download failed"; [ "$code" != 429 ] || die "GitHub $CROWDED"; die "couldn't download Lima. Check your connection and run this again"; }
  [ "$(shasum -a 256 "$t/lima.tgz" | cut -d' ' -f1)" = "$sha" ] || { rm -rf "$t"; stage lima-checksum "Lima checksum mismatch"; die "the Lima download doesn't match its checksum, so I won't use it"; }
  mkdir "$t/x"; tar -xzf "$t/lima.tgz" -C "$t/x"
  echo "$LIMA_VERSION-$arch" > "$t/x/.version"
  # A running VM keeps its own copy in memory; the new one takes over at its next start.
  rm -rf "$D/lima-dist"; mv "$t/x" "$D/lima-dist"; rm -rf "$t"
}

# The Mac version isn't tested on a Mac of ours yet, so its owner says yes to that first: here at a terminal, or with HIVE_MAC_TEST=1.
test_build() {
  why="the Mac version is a test build. People have run it on their own Macs, but we haven't tested it on one ourselves, so it may not work."
  ( : </dev/tty ) 2>/dev/null || die "$why There's no terminal to ask you on, and nothing changed. To install it anyway:
  curl -fsSL https://hivelab.ca/install-mac.sh | HIVE_MAC_TEST=1 sh"
  printf 'hive: %s\nIt goes in a Linux VM of its own, in ~/.hive, and the VM cannot see your files.\nType yes to install it: ' "$why" >/dev/tty
  read -r a </dev/tty || a=""
  case "$a" in y | Y | yes | Yes | YES) ;; *) die "nothing changed" ;; esac
}

main() {
  [ "${1:-}" != --print-yaml ] || { vm_yaml 4 4; exit 0; }
  [ $# = 0 ] || die "unknown option $1"
  [ "$(uname -s)" = Darwin ] || die "this is the Mac installer. On Linux: curl -fsSL https://hivelab.ca/install.sh | sh"
  [ "$(id -u)" != 0 ] || die "run this as yourself, not with sudo. It doesn't need sudo"
  major=$(sw_vers -productVersion | cut -d. -f1)
  case "$major" in "" | *[!0-9]*) die "couldn't read this Mac's macOS version" ;; esac
  [ "$major" -ge 13 ] || { stage macos-old "macOS older than 13"; die "this needs macOS 13 (Ventura) or newer, for Apple's Virtualization framework. This Mac has $(sw_vers -productVersion)"; }
  # Asked last of the refusals, so nobody says yes and is then turned away. HIVE_MAC_TEST=1 is a yes given beforehand (the desktop app, scripts).
  [ "$TESTED" = yes ] || [ -n "${HIVE_MAC_TEST:-}" ] || test_build

  # Which Hive in the VM: its Linux user. hive, or HIVE_USER=name for another one beside it (each has its own home, port and sign-in).
  U="${HIVE_USER:-hive}"
  case "$U" in "" | -* | root | *[!abcdefghijklmnopqrstuvwxyz0123456789_-]*) die "HIVE_USER must be a plain user name in small letters, other than root, not $U" ;; esac
  # Its command on the Mac: hive for the first, hive-NAME for the others.
  case "$U" in hive | hive-*) CMD=$U ;; *) CMD=hive-$U ;; esac
  SITE="${HIVE_SITE:-https://hivelab.ca}"
  D="$HOME/.hive"
  mkdir -p "$D/bin"
  : > "$D/.hive-mac"
  export LIMA_HOME="$D/lima"
  L="$D/lima-dist/bin/limactl"
  stage lima "getting Lima failed"
  get_lima

  if [ ! -d "$LIMA_HOME/$VM" ]; then
    free_gb=$(( $(df -k "$HOME" | awk 'NR==2 {print $4}') / 1048576 ))
    [ "$free_gb" -ge 15 ] || { stage disk "not enough free disk"; die "this needs about 15 GB free on your disk, and there's $free_gb GB"; }
    # Half the Mac, within limits: 4 to 8 GB, 2 to 8 CPUs.
    mem=$(( $(sysctl -n hw.memsize) / 2147483648 )); [ "$mem" -ge 4 ] || mem=4; [ "$mem" -le 8 ] || mem=8
    cpus=$(( $(sysctl -n hw.ncpu) / 2 )); [ "$cpus" -ge 2 ] || cpus=2; [ "$cpus" -le 8 ] || cpus=8
    vm_yaml "$cpus" "$mem" > "$D/vm.yaml"
    echo "Making the Linux VM: $cpus CPUs, up to $mem GB of memory. The first time downloads about 600 MB..."
    stage vm-create "creating the VM failed"
    "$L" create --tty=false --name="$VM" "$D/vm.yaml"
  fi
  stage vm-start "starting the VM failed"
  rm -f "$D/vm-off"
  tries=1
  until [ "$("$L" list "$VM" --format '{{.Status}}' 2>/dev/null)" = Running ] || "$L" start --tty=false "$VM"; do
    # Lima makes this log once Ubuntu's image is down, just before the VM boots. No log: the download was cut off (GitHub's Mac, 2027-01-02).
    if [ ! -e "$LIMA_HOME/$VM/ha.stderr.log" ]; then
      [ "$tries" -lt 3 ] || { stage vm-download "the VM's download failed"; die "couldn't get the Linux VM ready: Lima's reason is above. If it says a download failed, check your connection and run this line again"; }
      tries=$((tries + 1)); echo "The Linux VM's download didn't finish. Trying again ($tries of 3)..."; sleep 10; continue
    fi
    vm_why "$LIMA_HOME/$VM/ha.stderr.log"; die "the VM didn't start. Its log is in $LIMA_HOME/$VM/ha.stderr.log"
  done

  # The normal Linux install, as root in the VM. Run again, it updates.
  stage vm-install "the install in the VM failed"
  echo "Installing the Hive in the VM. This can sit quiet for several minutes, so please leave it running..."
  # A VM made before its provisioning recovered logind, or one whose logind spun later: a rerun has to fix this itself
  # or it fails the same way, with "Failed to connect to bus" after the linger note (lima-vm/lima#5730).
  "$L" shell --workdir / "$VM" sudo sh -c 'timeout 5 loginctl list-sessions >/dev/null 2>&1 || { systemctl kill --signal=SIGKILL systemd-logind.service; systemctl start systemd-logind; }' </dev/null || true
  # shellcheck disable=SC2016  # these expand in the VM
  # While the newest release failed its Mac test, the site's mac-pin names the last release that passed it, and the VM installs that one.
  PIN="${HIVE_TAG:-}"; [ -n "$PIN" ] || [ -n "${HIVE_BRANCH:-}" ] || PIN=$(curl -fsS -m 15 "$SITE/mac-pin" 2>/dev/null | head -n 1 || true)
  printf %s "$PIN" | grep -Eqx 'v2\.[0-9]+\.[0-9]+' || PIN=""
  [ -z "$PIN" ] || echo "The newest release hasn't passed its Mac test yet, so this installs $PIN, the last one that did. Its auto-update moves it to the newest, and steps back if that fails to install."
  # The desktop app's public key (signed from the start, step 2), for root in the VM to pin; anything but a 65-byte key in base64url is dropped.
  KEY=${HIVE_APP_KEY:-}; [ ${#KEY} = 87 ] || KEY=""; case $KEY in *[!A-Za-z0-9_-]*) KEY="" ;; esac
  "$L" shell --workdir / "$VM" sudo env HIVE_USER="$U" HIVE_INSIDE=1 HIVE_HOST=mac HIVE_REPORT="${HIVE_REPORT:-}" HIVE_SETUP_CHECKIN="${HIVE_SETUP_CHECKIN:-}" HIVE_BRANCH="${HIVE_BRANCH:-}" HIVE_TAG="$PIN" HIVE_VOICE="${HIVE_VOICE:-}" HIVE_APP_KEY="$KEY" SITE="$SITE" CROWDED="$CROWDED" sh -c \
    '[ -n "$HIVE_BRANCH" ] || unset HIVE_BRANCH; f=$(mktemp); code=$(curl -fsSL --retry 4 --retry-delay 10 --retry-max-time 300 -w "%{http_code}" -o "$f" "$SITE/install.sh") && [ -s "$f" ] || { c=$?; rm -f "$f"; [ "$code" != 429 ] || echo "hive: the download site $CROWDED" >&2; exit "$c"; }; sh "$f"' </dev/null \
    || die "the install in the VM failed. Run this line again to retry"
  # The Hive id root keeps in the VM's pins file, as its own line for the app to keep.
  HID=$("$L" shell --workdir / "$VM" cat "/var/lib/hive-word/$U/pins.json" </dev/null 2>/dev/null | grep -oE '"hive": "[a-f0-9]{32}"' | head -n 1 | cut -d'"' -f4 || true)
  [ -z "$HID" ] || echo "Hive id: $HID"

  STOP=""
  # One command name can't serve two Hives (users work and hive-work would both make hive-work).
  [ ! -e "$D/bin/$CMD" ] || grep -qx "HU=$U" "$D/bin/$CMD" || ! grep -q '^HU=' "$D/bin/$CMD" || die "$D/bin/$CMD already opens another Hive, so I left it. Pick another HIVE_USER"
  wrapper > "$D/bin/$CMD"; chmod +x "$D/bin/$CMD"
  add_to_path
  mkdir -p "$HOME/Library/LaunchAgents"
  keeper > "$D/hive-keep"; chmod +x "$D/hive-keep"
  agent_plist "$AGENT" '<key>RunAtLoad</key><true/>' login > "$HOME/Library/LaunchAgents/$AGENT.plist"
  agent_plist "$KEEPER" '<key>StartInterval</key><integer>120</integer>' > "$HOME/Library/LaunchAgents/$KEEPER.plist"
  # Over ssh there may be no desktop session to load it into; then the next login does.
  launchctl bootout "gui/$(id -u)/$KEEPER" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/$KEEPER.plist" 2>/dev/null || true
  # The Hive asks the owner of an older install to run this line again (update.py keep_note). This mark says it has been.
  "$L" shell --workdir / "$VM" sudo touch /etc/hive-keep </dev/null 2>/dev/null || true
  # Linux keeps new files in memory for up to half a minute. A VM that dies before they are on its disk could come back without part of the Hive.
  "$L" shell --workdir / "$VM" sudo timeout 60 sync </dev/null 2>/dev/null || true
  make_app

  # The web app can still be starting right after the install (the rig hit "no address" here), so ask again for a minute.
  # A stop from here on is past the install, so it has a label of its own. It goes only from a terminal run with a yes: an install
  # the app runs has HIVE_REPORT=0, and the app's own /app-install/<how> ping (hive-app main.js installEnded) covers that case.
  stage web-address "the Hive installed but gave no address"
  address=""; n=0
  while [ -z "$address" ] && [ "$n" -lt 20 ]; do
    out=$("$D/bin/$CMD" web 2>&1 | tr -d '\r' || true)
    address=$(printf '%s\n' "$out" | sed -n 's/.*\(http:[^ ]*\).*/\1/p' | head -n 1)
    [ -n "$address" ] || { n=$((n + 1)); sleep 3; }
    # The VM's ssh can stay down after a heavy install ("Connection refused", rig run 42885823260). A restart of the
    # VM brings sshd back, and the install is on its disk, so do that once, after 30 s of it.
    if [ -z "$address" ] && [ "$n" -eq 10 ] && printf '%s' "$out" | grep -q 'Connection refused'; then
      echo "The VM isn't answering. Restarting it..." >&2
      "$L" stop "$VM" >/dev/null 2>&1 || true
      "$L" start --tty=false "$VM" >&2 || true
    fi
  done
  [ -n "$address" ] || echo "hive web said: $out" >&2
  [ -n "$address" ] || die "the Hive installed, but it gave no address. Try, in a new Terminal window: $CMD web"
  STOP=""
  echo
  echo "The Hive is running in its own Linux VM, which can't see your files."
  echo "It starts when you log in, and again by itself if it stops. To stop it yourself: $CMD vm stop. It pauses while this Mac sleeps, and carries on when it wakes."
  echo "Open it at: $address"
  if [ "$U" = hive ]; then echo "To open it again, click Hive in your Applications folder, or in a new Terminal window: hive open"
  else echo "To open it again, add it in the Hive desktop app, or in a new Terminal window: $CMD open"; fi
  echo "Code, issues and updates: https://github.com/ihsan-sa/hive (a star there helps others find it)."
  case "$address" in
    http://localhost*|http://127.0.0.1*)
      # Lima forwards the port a moment after the app listens. If it never does, something on the Mac holds that port.
      n=0; while [ "$n" -lt 30 ] && ! curl -fsS -o /dev/null -m 2 "${address%%#*}" 2>/dev/null; do n=$((n + 1)); sleep 2; done
      # The desktop app (HIVE_FROM_APP=1) shows the Hive in its own window, so no browser tab beside it.
      if [ "$n" -lt 30 ]; then [ "${HIVE_FROM_APP:-}" = 1 ] || open "$address" || true
      else echo "That address doesn't answer on this Mac yet. If it stays that way, another program may be using its port."; fi
      ;;
  esac
}

main "$@"
