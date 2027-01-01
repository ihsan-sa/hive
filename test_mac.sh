#!/usr/bin/env bash
# The Mac install and uninstall lines, with stubs: no VM, no network, nothing outside a throwaway folder. Runs on Linux and on a Mac.
# Real runs: test_mac_vm.sh (the VM side, under KVM) and mac-check.sh (a real Mac).
set -u
D="$(cd "$(dirname "$0")" && pwd)"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; cd "$T" || exit 1
fail=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }
yes_if() { if "${@:2}"; then ok "$1"; else bad "$1"; fi; }

B="$T/bin"; mkdir -p "$B"
# A Mac has no timeout or setsid, and its script takes other flags. Perl, which it has, stands in for the first two.
command -v timeout >/dev/null 2>&1 || { mkdir -p "$T/gnu"; printf '#!/bin/sh\nexec perl -e %s "$@"\n' "'alarm shift; exec @ARGV or exit 127'" > "$T/gnu/timeout"; }
command -v setsid >/dev/null 2>&1 || { mkdir -p "$T/gnu"; printf '#!/bin/sh\nexec perl -MPOSIX -e %s "$@"\n' "'shift if \$ARGV[0] eq \"-w\"; my \$p = fork; if (!\$p) { POSIX::setsid(); exec @ARGV or exit 127 } waitpid \$p, 0; exit(\$? >> 8)'" > "$T/gnu/setsid"; }
[ ! -d "$T/gnu" ] || { chmod +x "$T/gnu"/*; PATH="$PATH:$T/gnu"; }
# pty CMD: run it at a terminal. typed CMD WORD...: type these at it. The word comes after a pause and the pipe stays open: a word typed before the terminal is ready can be lost, and BSD script passes the end of the pipe on as an end of input.
if script -qec true /dev/null >/dev/null 2>&1; then pty() { script -qec "$1" /dev/null; }; else pty() { script -q /dev/null sh -c "$1"; }; fi
typed() { { sleep 1; printf '%s\n' "${@:2}"; sleep 1; } 2>/dev/null | env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" timeout 60 bash -c "$(declare -f pty); pty '$1'" 2>&1; }
stub() { printf '#!/bin/sh\n%s\n' "$2" > "$B/$1"; chmod +x "$B/$1"; }
stub uname 'case "${1:-}" in -m) echo "${FAKE_M:-arm64}" ;; *) echo "${FAKE_UNAME:-Darwin}" ;; esac'
stub id 'case "${1:-}" in -u) echo "${FAKE_UID:-501}" ;; *) /usr/bin/id "$@" ;; esac'
stub sw_vers 'echo "${FAKE_MACOS:-14.5}"'
stub sysctl 'case "$2" in hw.optional.arm64) [ "${FAKE_ARM:-1}" = none ] && { echo "unknown oid" >&2; exit 1; }; echo "${FAKE_ARM:-1}" ;; hw.memsize) echo "${FAKE_MEM:-17179869184}" ;; hw.ncpu) echo "${FAKE_CPU:-8}" ;; esac'
stub df 'printf "Filesystem 1024-blocks Used Available\n/dev/x 999 1 %s\n" "${FAKE_FREE_KB:-104857600}"'
stub shasum 'f=$3; [ -n "${FAKE_BADSUM:-}" ] && { echo "0000  $f"; exit 0; }; cat "$f.sum" | sed "s|\$|  $f|"'
stub open 'echo "open $*" >> "$TLOG"'
stub launchctl 'echo "launchctl $*" >> "$TLOG"'
stub sleep 'exit 0'
stub sips 'while [ $# -gt 0 ]; do [ "$1" = --out ] && : > "$2"; shift; done'
stub iconutil 'while [ $# -gt 0 ]; do [ "$1" = -o ] && : > "$2"; shift; done'
# These must never run: on a Mac without Apple's tools, python3 and git open an install dialog.
for n in python3 python git brew make cc; do stub "$n" 'echo "FORBIDDEN '"$n"' $*" >> "$TLOG"; exit 1'; done

# curl: a download writes a tarball holding a fake limactl and notes its URL. The site's check of the address answers unless told not to.
mkdir -p "$T/tar/bin"; cat > "$T/tar/bin/limactl" <<'L'
#!/bin/sh
echo "limactl LIMA_HOME=$LIMA_HOME $*" >> "$TLOG"
case "$*" in "start "*) [ ! -e "$TLOG.hang" ] || { rm -f "$TLOG.hang"; : > "$TLOG.running"; echo 77 > "$TLOG.holder"; exec /bin/sleep 60; } ;; esac
case "$1" in
  create) n=; for a in "$@"; do case "$a" in --name=*) n=${a#--name=} ;; esac; y=$a; done; mkdir -p "$LIMA_HOME/$n"; cp "$y" "$TLOG.yaml" ;;
  list) [ -e "$TLOG.running" ] && echo Running || echo Stopped ;;
  start)
    if [ -n "${FAKE_START_FAILS:-}" ]; then
      printf '%s\n' '{"level":"info","msg":"Starting the VM"}' '{"level":"fatal","msg":"Error Domain=VZErrorDomain Code=2 Description=\"Invalid virtual machine configuration. Virtualization is not available on this hardware.\" UserInfo={\n    NSLocalizedFailure = \"Invalid virtual machine configuration.\";\n}","time":"t"}' > "$LIMA_HOME/hive/ha.stderr.log"
      echo 'level=fatal msg="exiting, status={Running:false}"' >&2; exit 1
    fi
    : > "$TLOG.running" ;;
  delete) rm -f "$TLOG.running"; rm -rf "${LIMA_HOME:?}/hive" ;;
  stop) rm -f "$TLOG.running"; : > "$TLOG.stopped" ;;
  shell)
    for a in "$@"; do printf 'arg[%s]\n' "$a" >> "$TLOG.args"; done
    # FAKE_SSH_DOWN: Running, but ssh refuses until the VM is stopped and started again (Intel CI).
    [ -z "${FAKE_SSH_DOWN:-}" ] || [ -e "$TLOG.stopped" ] || { echo 'ssh: connect to host 127.0.0.1 port 49753: Connection refused' >&2; exit 255; }
    case "$*" in *" hive web"*) [ -n "${FAKE_NOADDR:-}" ] || printf 'http://%s/login#sekret\r\n' "${FAKE_ADDR:-localhost:8077}" ;; esac
    [ -z "${FAKE_INSTALL_FAILS:-}" ] || case "$*" in *install.sh*) exit 1 ;; esac
    # The uninstall asks which Hives the VM holds, and may delete one.
    case "$*" in *h2-installed*) printf '%s\r\n' ${FAKE_HIVES-hive} ;; esac
    # root's pins file in the VM, read for the Hive id (signed from the start, step 2).
    case "$*" in *pins.json*) [ -z "${FAKE_HID:-}" ] || printf '{"hive": "%s", "keys": {}}\r\n' "$FAKE_HID" ;; esac
    # The keeper's look for a notice: run its rule on a fake VM's folders.
    case "$*" in *desktop-notice*) [ ! -e "$TLOG.mute" ] || exec /bin/sleep 90; for a in "$@"; do s=$a; done; printf '%s' "$s" | sed "s|/home/|$TLOG.nv/home/|g; s|/var/lib|$TLOG.nv|g" | sh ;; esac
    # The keeper's look at the page: which ports there are, which answer in the VM, and the two repairs. TLOG.fix names the repair that works.
    case "$*" in *"cat /var/lib/hive/ports"*) printf 'hive 8077\r\nhive-work 8078\r\nbad 22\r\n' ;; *"restart lima-guestagent"*) grep -qx agent "$TLOG.fix" 2>/dev/null && rm -f "$TLOG.shut" ;;
      *"restart hive-dash"*) grep -qx app "$TLOG.fix" 2>/dev/null && rm -f "$TLOG.shut" ;; *"curl -s -o /dev/null -m 5 http"*) [ -e "$TLOG.vmshut" ] || echo 8077 ;; esac
    case "$*" in *userdel*) [ -z "${FAKE_DEL_FAILS:-}" ] || exit 1 ;; esac
    # The copy out at uninstall: run its script in a fake VM home.
    case "$*" in *"tar -cf"*) [ -z "${FAKE_COPY_FAILS:-}" ] || exit 1; for a in "$@"; do s=$a; done; mkdir -p "$TLOG.vm"; (cd "$TLOG.vm" && HOME="$TLOG.vm" bash -c "$s") ;; esac
    ;;
esac
L
chmod +x "$T/tar/bin/limactl"; tar -czf "$T/lima.tgz" -C "$T/tar" bin
stub curl 'echo "curl $*" >> "$TLOG"
o=; prev=; for a in "$@"; do [ "$prev" = -o ] && o=$a; prev=$a; done
case "$*" in *mac-pin*) [ -n "${FAKE_PIN:-}" ] || exit 22; printf "%s\n" "$FAKE_PIN"; exit 0 ;; esac
[ -z "${FAKE_BUSY:-}" ] || case "$*" in *github.com*) printf 429; exit 22 ;; esac
case "$*" in *github.com*) [ -z "${FAKE_NONET:-}" ] || exit 22; cp "'"$T"'/lima.tgz" "$o"; cp "'"$T"'/sum" "$o.sum"; exit 0 ;; esac
case "$*" in *127.0.0.1:8077/login*) [ ! -e "$TLOG.shut" ] || exit 7 ;; esac
[ -z "${FAKE_NOANSWER:-}" ] || exit 7
exit 0'
# The hash the fake download should match: the one pinned for the chosen arch. shasum echoes it, unless FAKE_BADSUM.
pinned() { sed -n "s/^LIMA_SHA_$1=//p" "$D/get-mac.sh"; }

fresh() { H="$T/home$RANDOM$RANDOM"; mkdir -p "$H"; : > "$T/mark"; rm -f "$T/mark.args" "$T/mark.running" "$T/mark.yaml"; pinned "${1:-ARM64}" > "$T/sum"; }
run() { env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" HIVE_MAC_TEST=1 "$@" sh < "$D/get-mac.sh"; }
mark_has() { grep -q -- "$1" "$T/mark"; }
mark_lacks() { ! grep -q -- "$1" "$T/mark"; }

# Refusals: each stops before anything happens.
refuses() { # name, what the message must say, env...
  local name=$1 want=$2; shift 2; fresh
  local out; out=$(run env "$@" 2>&1); local rc=$?
  if [ "$rc" != 0 ] && echo "$out" | grep -q "$want" && mark_lacks '^limactl'; then ok "$name"; else bad "$name"; echo "$out"; fi
}
fresh; out=$(env -u HIVE_MAC_TEST TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" setsid -w sh "$D/get-mac.sh" </dev/null 2>&1); rc=$?
yes_if "a test build, no terminal: stops, says it isn't tested, and gives the line" eval '[ "$rc" != 0 ] && grep -q "haven.t tested it on one ourselves" <<<"$out" && grep -q "HIVE_MAC_TEST=1 sh" <<<"$out" && [ ! -e "$H/.hive" ] && mark_lacks "^limactl"'
# The same at a terminal: asked once, and a yes carries on to a whole install.
asked() { fresh; out=$(unset HIVE_MAC_TEST; export HIVE_REPORT=0 "${@:2}"; typed "cat $D/get-mac.sh | sh" "$1"); rc=$?; }
asked yes; yes_if "a test build, yes at the terminal: asks and installs" eval '[ "$rc" = 0 ] && grep -q "Type yes to install it" <<<"$out" && grep -q "The Hive is running in its own Linux VM" <<<"$out" && mark_has "^limactl"'
for a in no ""; do asked "$a"; yes_if "a test build, answer '$a': stops with nothing changed" eval '[ "$rc" != 0 ] && grep -q "nothing changed" <<<"$out" && [ ! -e "$H/.hive" ] && mark_lacks "^limactl"'; done
asked yes FAKE_MACOS=12.7.1; yes_if "a Mac too old: turned away without the question" eval '[ "$rc" != 0 ] && grep -q "macOS 13" <<<"$out" && ! grep -q "Type yes" <<<"$out"'
refuses "Linux: points to the Linux line" 'install.sh' FAKE_UNAME=Linux
refuses "root: refuses" 'not with sudo' FAKE_UID=0
refuses "macOS 12: refuses and says 13" 'macOS 13' FAKE_MACOS=12.7.1
refuses "strange macOS version: refuses" 'version' FAKE_MACOS=abc
refuses "too little disk: says so" '15 GB' FAKE_FREE_KB=1048576

fresh; out=$(head -c 1500 "$D/get-mac.sh" | env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" sh 2>&1); yes_if "cut short: runs nothing" test ! -s "$T/mark" -a ! -e "$H/.hive"

# Which Lima.
fresh ARM64; run env FAKE_M=x86_64 >/dev/null 2>&1; yes_if "Apple silicon under Rosetta gets the arm64 Lima" mark_has 'Darwin-arm64.tar.gz'
fresh X86_64; run env FAKE_ARM=none FAKE_M=x86_64 >/dev/null 2>&1; yes_if "Intel gets the x86_64 Lima" mark_has 'Darwin-x86_64.tar.gz'
fresh X86_64; run env FAKE_ARM=0 FAKE_M=x86_64 >/dev/null 2>&1; yes_if "Intel, where the setting exists and is 0" mark_has 'Darwin-x86_64.tar.gz'
fresh; out=$(run env FAKE_BADSUM=1 2>&1); rc=$?
if [ "$rc" != 0 ] && echo "$out" | grep -q checksum && [ ! -e "$H/.hive/lima-dist" ] && mark_lacks '^limactl' && [ -z "$(find "$H/.hive" -name "get.*")" ]; then ok "bad checksum: not used, nothing left"; else bad "bad checksum"; echo "$out"; fi
fresh; out=$(run env FAKE_NONET=1 2>&1); rc=$?; if [ "$rc" != 0 ] && echo "$out" | grep -q connection && [ -z "$(find "$H/.hive" -name "get.*")" ]; then ok "no network: says so, nothing left"; else bad "no network"; echo "$out"; fi
W="is refusing downloads for now, because too many came at once. Wait a few minutes, then run the same line again$"
fresh; out=$(run env FAKE_BUSY=1 2>&1); rc=$?; if [ "$rc" != 0 ] && echo "$out" | grep -q "^hive: GitHub $W" && ! echo "$out" | grep -q connection && [ -z "$(find "$H/.hive" -name "get.*")" ]; then ok "too many downloads: says to wait, nothing left"; else bad "429 Lima"; echo "$out"; fi
# The line the VM runs, as get-mac.sh sends it, with the real curl and a server that answers 429 and says to come back in an hour.
fresh; run env >/dev/null 2>&1; sed -n 's/^arg\[\(.*install\.sh.*\)\]$/\1/p' "$T/mark.args" | head -n 1 > "$T/vmline"; sed -n 's/^arg\[\(CROWDED=.*\)\]$/\1/p' "$T/mark.args" | head -n 1 > "$T/vmsays"
python3 -I - "$T/bport" <<'P' & BUSY=$!
import http.server, socketserver, sys  # not HTTPServer: it looks up this machine's name first, which takes seconds on a Mac
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(429); s.send_header("Retry-After", "3600"); s.send_header("Content-Length", "0"); s.end_headers()
    def log_message(s, *a): pass
srv = socketserver.TCPServer(("127.0.0.1", 0), H); open(sys.argv[1], "w").write(str(srv.server_address[1])); srv.serve_forever()
P
for _ in $(seq 150); do [ -s "$T/bport" ] && break; sleep 0.1; done
mkdir -p "$T/vmtmp"; out=$(TMPDIR="$T/vmtmp" SITE="http://127.0.0.1:$(cat "$T/bport")" timeout 60 env "$(cat "$T/vmsays")" sh -c "$(cat "$T/vmline")" 2>&1); rc=$?; kill $BUSY
if [ "$rc" != 0 ] && [ "$rc" != 124 ] && echo "$out" | grep -q "^hive: the download site $W" && [ -z "$(ls -A "$T/vmtmp")" ]; then ok "too many downloads in the VM: says to wait, nothing left, no hour's wait"; else bad "429 in the VM"; echo "rc=$rc $out"; cat "$T/vmline"; fi

# A first install.
fresh; out=$(run env 2>&1); rc=$?
if [ "$rc" = 0 ]; then ok "first install succeeds"; else bad "first install: $rc"; echo "$out"; fi
Y="$T/mark.yaml"
yes_if "uses its own Lima home" mark_has "LIMA_HOME=$H/.hive/lima "
yes_if "VM: Apple's framework" grep -q '^vmType: vz$' "$Y"
yes_if "VM: no folder of the Mac" grep -q '^mounts: \[\]$' "$Y"
yes_if "VM: no SSH keys or agent from the Mac" grep -q 'loadDotSSHPubKeys: false, forwardAgent: false' "$Y"
yes_if "VM: only the app's ports, then nothing" grep -q 'guestPortRange: \[8077, 8176\]' "$Y"
yes_if "VM: everything else is ignored" grep -q 'ignore: true' "$Y"
yes_if "VM: blocks the way to the Mac's localhost" grep -q 'ip daddr 192.168.5.0/24 reject' "$Y"
yes_if "VM: half of 16 GB" grep -q 'memory: "8GiB"' "$Y"
yes_if "runs the normal install as root in the VM" grep -q 'arg\[sudo\]' "$T/mark.args"
yes_if "the install comes from the site" grep -q 'install.sh' "$T/mark.args"
yes_if "opens the Mac's browser at the address" mark_has 'open http://localhost:8077/login#sekret'
yes_if "checks the address without its secret" mark_has 'curl.*localhost:8077/login$'
yes_if "prints the address" grep -q 'http://localhost:8077/login#sekret' <<<"$out"
yes_if "never runs python, git, brew or a compiler" mark_lacks FORBIDDEN
yes_if "no pin on the site: the VM installs the newest" grep -qx 'arg\[HIVE_TAG=\]' "$T/mark.args"
# The Mac pin: while the newest release failed its Mac test, the site's mac-pin names the last one that passed, and the VM installs that.
pin_case() { # name, what arg[HIVE_TAG=...] must be, env...
  local name=$1 want=$2; shift 2; fresh; local o; o=$(run env "$@" 2>&1)
  if grep -qx "arg\[HIVE_TAG=$want\]" "$T/mark.args"; then ok "$name"; else bad "$name"; grep HIVE_TAG "$T/mark.args"; echo "$o" | tail -5; fi; }
pin_case "the site's pin: the VM installs that release" v2.3.11 FAKE_PIN=v2.3.11
pin_case "a pin that isn't a version is ignored" "" 'FAKE_PIN=v2.3.11;reboot'
pin_case "a branch install ignores the pin" "" FAKE_PIN=v2.3.11 HIVE_BRANCH=v2
pin_case "HIVE_TAG on the Mac wins over the site's pin" v2.3.9 FAKE_PIN=v2.3.11 HIVE_TAG=v2.3.9
# Signed from the start, step 2: the app's key goes to root in the VM as it is, anything else as nothing; the Hive id in root's pins
# file is printed as its own line for the app (lib.js hiveIdFrom), and nothing when there's none.
K=$(head -c 86 /dev/zero | tr '\0' A)B; HID=0123456789abcdef0123456789abcdef
pin_case "install pins app key: no key from the app, none passed" "" ; yes_if "install pins app key: no key, an empty one" grep -qx 'arg\[HIVE_APP_KEY=\]' "$T/mark.args"
fresh; o=$(run env HIVE_APP_KEY="$K" FAKE_HID=$HID 2>&1)
yes_if "install pins app key: the app's key reaches root in the VM" grep -qx "arg\[HIVE_APP_KEY=$K\]" "$T/mark.args"
yes_if "install pins app key: the Hive id is its own line" grep -qx "Hive id: $HID" <<<"$o"
kb=0; for k in "${K%?}" "${K%?};" "$K$K" "$K
$K"; do fresh; run env HIVE_APP_KEY="$k" >/dev/null 2>&1; grep -qx 'arg\[HIVE_APP_KEY=\]' "$T/mark.args" || { kb=1; echo "passed: $k"; }; done
yes_if "install pins app key: a key of the wrong length, with other characters or on two lines is dropped" test $kb = 0
fresh; o=$(run env FAKE_HID='0123;x' 2>&1); yes_if "install pins app key: no id in the pins file, no id line" eval '! grep -q "Hive id" <<<"$o"'
yes_if "no sudo on the Mac itself" test ! -e "$B/sudo"
yes_if "the command is there" test -x "$H/.hive/bin/hive"
A="$H/Applications/Hive.app"
yes_if "the Hive app is made in ~/Applications" test -x "$A/Contents/MacOS/Hive"
yes_if "the app runs hive open" grep -qF "exec \"$H/.hive/bin/hive\" open" "$A/Contents/MacOS/Hive"
yes_if "the app names itself Hive, with an icon file" sh -c "grep -q '<string>Hive</string>' '$A/Contents/Info.plist' && grep -q CFBundleIconFile '$A/Contents/Info.plist'"
yes_if "the app has its icon" test -e "$A/Contents/Resources/Hive.icns"
yes_if "it tells the person where the app is" grep -q 'Hive app in your Applications' <<<"$out"
yes_if "PATH in zsh's file" grep -qF '.hive/bin' "$H/.zprofile"
yes_if "PATH in bash's file" grep -qF '.hive/bin' "$H/.bash_profile"
P="$H/Library/LaunchAgents/hive.vm.plist"
yes_if "starts at login" grep -q 'RunAtLoad' "$P"
yes_if "login start runs the keeper's login word" sh -c "grep -A1 '<string>$H/.hive/hive-keep</string>' '$P' | grep -q '<string>login</string>'"
KP="$H/Library/LaunchAgents/hive.keep.plist"
yes_if "the keeper looks every 2 minutes, and not at login, when the login job starts the VM" sh -c "grep -q '<key>StartInterval</key><integer>120</integer>' '$KP' && ! grep -q 'RunAtLoad\|>login<' '$KP'"
yes_if "the VM outlives the job that started it" sh -c "grep -q AbandonProcessGroup '$P' && grep -q AbandonProcessGroup '$KP'"
yes_if "the keeper runs from the install on, not from the next login" mark_has "launchctl bootstrap gui/501 $KP"
yes_if "the install leaves the mark in the VM that says so" grep -qx 'arg\[/etc/hive-keep\]' "$T/mark.args"
yes_if "the install ends by writing the VM's files to its disk" grep -qx 'arg\[sync\]' "$T/mark.args"
yes_if "login start isn't slowed as a background job" grep -q '<string>Standard</string>' "$P"
if command -v plutil >/dev/null 2>&1; then yes_if "plists are valid" plutil -lint "$P" "$KP"; fi
if command -v python3 >/dev/null 2>&1; then yes_if "plists parse" python3 -I -c 'import plistlib,sys; [plistlib.load(open(f,"rb")) for f in sys.argv[1:]]' "$P" "$KP"; fi

# The same line again: updates, doesn't remake.
: > "$T/mark"; out=$(run env 2>&1); rc=$?
yes_if "again: succeeds" test "$rc" = 0
yes_if "again: same VM" mark_lacks ' create '
yes_if "again: no new Lima" mark_lacks 'github.com'
yes_if "again: runs the install in the VM, which updates" grep -q 'install.sh' "$T/mark.args"
yes_if "again: PATH added once" test "$(grep -cF '.hive/bin' "$H/.zprofile")" = 1
: > "$T/mark"; rm -f "$H/.hive/lima-dist/.version"; run env >/dev/null 2>&1; yes_if "a new pinned Lima is fetched on the next run" mark_has 'github.com'

# A second Hive beside the first: HIVE_USER=hive-work makes another user in the same VM, with its own command; the first is left as it was.
fresh; : > "$T/mark"; run env >/dev/null 2>&1; A="$H/Applications/Hive.app"
yes_if "the first Hive's command names its user" grep -qx 'HU=hive' "$H/.hive/bin/hive"
yes_if "the first install passes its user into the VM" grep -qx 'arg\[HIVE_USER=hive\]' "$T/mark.args"
: > "$T/mark"; rm -f "$T/mark.args"; out=$(run env HIVE_USER=hive-work 2>&1); rc=$?
yes_if "second Hive: succeeds" test "$rc" = 0
yes_if "second Hive: same VM" mark_lacks ' create '
yes_if "second Hive: its user goes into the VM's install" grep -qx 'arg\[HIVE_USER=hive-work\]' "$T/mark.args"
yes_if "second Hive: its own command" grep -qx 'HU=hive-work' "$H/.hive/bin/hive-work"
yes_if "second Hive: the first's command unchanged" grep -qx 'HU=hive' "$H/.hive/bin/hive"
yes_if "second Hive: the Hive app still opens the first" grep -qF "exec \"$H/.hive/bin/hive\" open" "$A/Contents/MacOS/Hive"
yes_if "second Hive: says how to open it" grep -q 'hive-work open' <<<"$out"
rm -f "$T/mark.args"; env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" "$H/.hive/bin/hive-work" web >/dev/null 2>&1
yes_if "second Hive: its command runs as its user in the VM" sh -c "grep -A1 -x 'arg\[-u\]' '$T/mark.args' | grep -qx 'arg\[hive-work\]'"
out=$(run env HIVE_USER=work 2>&1); rc=$?
yes_if "a user whose command is taken: stops, and leaves it" sh -c "[ $rc != 0 ] && grep -qx 'HU=hive-work' '$H/.hive/bin/hive-work'"
yes_if "  and says why" grep -q 'already opens another Hive' <<<"$out"
yes_if "no fixed hive user left in the Mac installer" sh -c "! grep -n -- '-u hive\b' '$D/get-mac.sh'"
refuses "HIVE_USER=root: refuses" 'HIVE_USER must' HIVE_USER=root
refuses "HIVE_USER with capitals: refuses" 'HIVE_USER must' HIVE_USER=Work
# A Mac's sh lets [a-z] match capitals too, and this Linux one doesn't, so the letters are written out.
yes_if "  on a Mac as well" sh -c "! grep -n '\[!a-z' '$D/get-mac.sh' '$D/remove-mac.sh'"

# The address, and failures after the VM is up.
fresh; run env HIVE_FROM_APP=1 >/dev/null 2>&1; yes_if "from the desktop app: no browser tab beside its window" mark_lacks '^open'
fresh; run env FAKE_ADDR=example.com >/dev/null 2>&1; yes_if "doesn't open an address that isn't on this Mac" mark_lacks '^open'
fresh; out=$(run env FAKE_NOANSWER=1 2>&1); if mark_lacks '^open' && grep -q 'using its port' <<<"$out"; then ok "address doesn't answer: says so"; else bad "address doesn't answer"; echo "$out"; fi
fresh; out=$(run env FAKE_NOADDR=1 2>&1); rc=$?; if [ "$rc" != 0 ] && grep -q 'no address' <<<"$out"; then ok "no address: says so"; else bad "no address"; echo "$out"; fi
fresh; out=$(run env FAKE_INSTALL_FAILS=1 2>&1); rc=$?; if [ "$rc" != 0 ] && grep -q 'install in the VM failed' <<<"$out"; then ok "install fails in the VM: says so"; else bad "install fails"; echo "$out"; fi

# Limits on the VM's size.
fresh; run env FAKE_MEM=4294967296 FAKE_CPU=2 >/dev/null 2>&1; yes_if "small Mac: 4 GB" grep -q 'memory: "4GiB"' "$T/mark.yaml"; yes_if "small Mac: 2 CPUs" grep -q 'cpus: 2$' "$T/mark.yaml"
fresh; run env FAKE_MEM=137438953472 FAKE_CPU=32 >/dev/null 2>&1; yes_if "big Mac: 8 GB" grep -q 'memory: "8GiB"' "$T/mark.yaml"; yes_if "big Mac: 8 CPUs" grep -q 'cpus: 8$' "$T/mark.yaml"

# Someone's own shell files.
fresh; printf 'mine\n' > "$H/.profile"; run env >/dev/null 2>&1
yes_if "a .profile isn't hidden behind a new .bash_profile" test ! -e "$H/.bash_profile"
yes_if "a .profile gets the PATH line" grep -qF '.hive/bin' "$H/.profile"
yes_if "and keeps what was there" grep -qx mine "$H/.profile"

# The command.
fresh; run env >/dev/null 2>&1; : > "$T/mark"; rm -f "$T/mark.args"
hv() { env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" "$H/.hive/bin/hive" "$@"; }
hv ask "two words" '$(boom)' >/dev/null
yes_if "hive: runs in the VM as the hive user" grep -q 'arg\[hive\]' "$T/mark.args"
yes_if "hive: a spaced word stays one word" grep -qF 'arg[two words]' "$T/mark.args"
yes_if "hive: nothing is expanded on the Mac" grep -qF 'arg[$(boom)]' "$T/mark.args"
yes_if "hive: the VM's login shell gets no word to expand" grep -qF 'sudo -u "$HU" -H bash -lc' "$H/.hive/bin/hive"
yes_if "mac-check: the report never gets the path of the home folder" sh -c "! grep -E 'say \\"[^\\"\\$]*\\\$(R|HOME)' '$D/mac-check.sh'"
yes_if "mac-check: a check keeps its label" sh -c 'eval "$(grep -E "^(say|pass|bad|check)\(\)" "$0")"; R=/dev/null; fails=0; f() { n=5; }; check "my label" f | grep -q "ok    my label"' "$D/mac-check.sh"
# The app wakes a stopped Hive and waits for it to answer, then opens the address.
: > "$T/mark"; env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" "$H/Applications/Hive.app/Contents/MacOS/Hive" >/dev/null 2>&1; yes_if "the app opens the Hive" mark_has 'open http://localhost:8077/login#sekret'
# With the Hive desktop app installed, the icon hands over to it; without, it opens the Hive as above.
mkdir -p "$T/deskapp/Hive.app"; : > "$T/mark"; env TLOG="$T/mark" HIVE_DESKTOP_APP="$T/deskapp/Hive.app" HOME="$H" PATH="$B:$PATH" "$H/Applications/Hive.app/Contents/MacOS/Hive" >/dev/null 2>&1
yes_if "the icon opens the desktop app when it is installed" mark_has "open $T/deskapp/Hive.app"
yes_if "...and then does not open the Hive's address itself" mark_lacks 'open http://localhost:8077'
yes_if "hive open waits for the app to answer first" sh -c "grep -q 'curl -s -o /dev/null --max-time 2' '$H/.hive/bin/hive'"
printf '#!/bin/sh\necho mine\n' > "$T/other"; mkdir -p "$T/ho/Applications/Hive.app/Contents/MacOS"; cp "$T/other" "$T/ho/Applications/Hive.app/Contents/MacOS/Hive"
H0="$H"; H="$T/ho"; run env >/dev/null 2>&1; yes_if "a Hive.app that isn't ours is left alone" grep -qx 'echo mine' "$H/Applications/Hive.app/Contents/MacOS/Hive"; H="$H0"
rm -f "$T/mark.running"; : > "$T/mark"; hv web >/dev/null 2>&1; yes_if "hive: starts a stopped VM first" mark_has ' start '
: > "$T/mark"; hv open >/dev/null 2>&1; yes_if "hive open: the Mac's browser" mark_has 'open http://localhost:8077/login#sekret'
: > "$T/mark"; out=$(hv open --print 2>/dev/null); if [ "$out" = 'http://localhost:8077/login#sekret' ] && mark_lacks '^open'; then ok "hive open --print: says the address, opens no browser"; else bad "hive open --print: $out"; fi
# The VM shows Running while its ssh refuses: hive web and hive open restart it once, then go on.
rm -f "$T/mark.stopped"; : > "$T/mark.running"; : > "$T/mark"; out=$(hv web 2>&1 </dev/null; echo "rc=$?")
if mark_lacks ' stop ' && grep -q 'login#sekret' <<<"$out"; then ok "hive web: ssh fine, no restart"; else bad "hive web: $out"; fi
rm -f "$T/mark.stopped"; : > "$T/mark.running"; : > "$T/mark"; out=$(FAKE_SSH_DOWN=1 hv web 2>&1; echo "rc=$?")
if mark_has ' stop hive' && mark_has ' start ' && grep -q 'login#sekret' <<<"$out" && grep -q 'rc=0' <<<"$out" && grep -q 'Restarting' <<<"$out"; then ok "hive web: ssh refused, restarts the VM once and gives the address"; else bad "hive web ssh refused: $out"; fi
rm -f "$T/mark.stopped"; : > "$T/mark.running"; : > "$T/mark"; out=$(FAKE_SSH_DOWN=1 hv open --print 2>/dev/null)
if [ "$out" = 'http://localhost:8077/login#sekret' ]; then ok "hive open --print: ssh refused, restarts and says the address"; else bad "hive open --print ssh refused: $out"; fi
rm -f "$T/mark.stopped"; : > "$T/mark.running"; : > "$T/mark"; out=$(FAKE_SSH_DOWN=1 hv ask hi 2>&1; echo "rc=$?")
if mark_lacks ' stop ' && grep -q 'rc=255' <<<"$out"; then ok "other commands: no restart (only web and open)"; else bad "other commands ssh refused: $out"; fi
rm -f "$T/mark.stopped"
# The keeper: starts a VM that stopped, leaves one its owner stopped, and slows down for one that won't stay up.
kp() { : > "$T/mark"; env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" "$H/.hive/hive-keep" "$@" >/dev/null 2>&1; }
V="$H/.hive"; : > "$T/mark.running"; kp; yes_if "keeper: VM up, nothing done" eval 'mark_lacks " start " && [ ! -e "$V/keep.tries" ]'
rm -f "$T/mark.running"; kp; yes_if "keeper: the VM stopped, started again with its own Lima" eval 'mark_has "LIMA_HOME=$V/lima start --tty=false hive" && [ "$(cat "$V/keep.tries")" = 1 ] && grep -q "starting it, try 1" "$V/keep.log"'
kp; yes_if "keeper: up again, left alone" mark_lacks ' start '
hv vm stop >/dev/null 2>&1; kp; yes_if "keeper: stopped with hive vm stop, stays off" eval 'mark_lacks " start " && [ -e "$V/vm-off" ]'
hv web >/dev/null 2>&1; yes_if "using the Hive takes the stop mark off" test ! -e "$V/vm-off"
rm -f "$T/mark.running"; kp; yes_if "  and the keeper looks after it again" mark_has ' start '
hv vm stop >/dev/null 2>&1; run env >/dev/null 2>&1; yes_if "the install line takes the stop mark off too" test ! -e "$V/vm-off"
hv vm stop >/dev/null 2>&1; kp login; yes_if "login starts it, also after hive vm stop" eval 'mark_has "start --tty=false --foreground hive" && [ ! -e "$V/vm-off" ]'
# A restart under way (stopped at the first look, up at the second): the sleep between them brings it up.
rm -f "$T/mark.running"; stub sleep ': > "$TLOG.running"'; kp; yes_if "keeper: a restart under way is left alone" mark_lacks ' start '; stub sleep 'exit 0'
rm -f "$T/mark.running"; echo 5 > "$V/keep.tries"; kp; yes_if "keeper: after 5 tries it waits" mark_lacks ' start '
touch -t 202601010000 "$V/keep.tries"; kp; yes_if "  and tries again an hour later" eval 'mark_has " start " && [ "$(cat "$V/keep.tries")" = 6 ]'
: > "$T/mark.running"; kp; yes_if "  the tries stand while it has only just come up" test -e "$V/keep.tries"
touch -t 202601010000 "$V/keep.tries"; kp; yes_if "  and are forgotten once it has stayed up" test ! -e "$V/keep.tries"
# The VM's own process died: Lima still says Running, and nothing has the disk open. The fake lsof finds the script, and the disk's holder from a file.
stub lsof 'case "$*" in *" -p "*) [ -e "$TLOG.nolsof" ] || echo 1 ;; *hive/disk*) cat "$TLOG.holder" 2>/dev/null ;; esac'
: > "$T/mark.running"; mkdir -p "$V/lima/hive"; : > "$V/lima/hive/disk"; echo 77 > "$T/mark.holder"; kp; yes_if "keeper: the disk is in use, left alone" mark_lacks ' st[ao][a-z]* .*hive'
rm -f "$T/mark.holder"; : > "$T/mark.nolsof"; kp; yes_if "keeper: lsof can't look, left alone" mark_lacks ' st[ao][a-z]* .*hive'; rm -f "$T/mark.nolsof"
stub sleep 'echo 77 > "$TLOG.holder"'; kp; yes_if "keeper: a VM just being started is left alone" mark_lacks ' st[ao][a-z]* .*hive'; stub sleep 'exit 0'; rm -f "$T/mark.holder"
kp; yes_if "keeper: the VM's process died, stopped for good and started" eval 'grep -n "stop -f hive\|start --tty=false hive" "$T/mark" | head -1 | grep -q "stop -f" && mark_has " start --tty=false hive"'
# The VM dies while the keeper's own start still waits for it: the disk is open at the first look and not at the second.
rm -f "$T/mark.running" "$V/keep.tries"; : > "$T/mark.hang"; stub sleep '[ ! -e "$TLOG.holder" ] || { [ ! -e "$TLOG.once" ] || rm "$TLOG.holder"; : > "$TLOG.once"; }'; t0=$SECONDS; kp
yes_if "keeper: the VM died during the keeper's own start, started again" eval '[ "$(grep -c " start --tty=false hive" "$T/mark")" = 2 ] && mark_has "stop -f hive" && [ "$(cat "$V/keep.tries")" = 2 ] && [ $((SECONDS - t0)) -lt 30 ]'; stub sleep 'exit 0'; rm -f "$T/mark.once" "$T/mark.holder"
# The VM is fine and the page doesn't answer on the Mac (Lima's forward died in a sleep). ka: one more look, half an hour later.
ka() { [ ! -e "$V/keep.reach" ] || touch -t "$(date -d '-31 min' +%Y%m%d%H%M 2>/dev/null || date -v-31M +%Y%m%d%H%M)" "$V/keep.reach"; kp; }
ag='restart lima-guestagent'; ap='restart hive-dash'; : > "$T/mark.running"; echo 77 > "$T/mark.holder"; rm -f "$V/keep.log" "$V/keep.ports"
kp; yes_if "page: it answers, nothing repaired" eval 'mark_lacks "$ag" && [ "$(tr "\n" " " < "$V/keep.ports")" = "8077 8078 " ] && mark_has "127.0.0.1:8078/login"'
: > "$T/mark.shut"; echo agent > "$T/mark.fix"; kp; yes_if "page: dead here and fine in the VM, the guest agent's restart repairs it" eval 'mark_has "$ag" && mark_lacks "$ap" && grep -q "fixed by restarting Lima.s guest agent" "$V/keep.log" && [ ! -e "$V/keep.reach" ]'
: > "$T/mark.shut"; echo app > "$T/mark.fix"; kp; yes_if "  or else the app's restart, in that Hive only" eval 'mark_has "$ap.* _ 8077$" && grep -q "fixed by restarting the app" "$V/keep.log"'
: > "$T/mark.shut"; : > "$T/mark.vmshut"; kp; yes_if "page: dead in the VM too, left to the VM" eval 'mark_lacks "$ag" && [ ! -e "$V/keep.reach" ]'; rm -f "$T/mark.vmshut"
echo none > "$T/mark.fix"; kp; yes_if "page: no repair helps, said so, and the VM is never restarted" eval 'mark_has "$ap" && mark_lacks " st[ao][a-z]* .*hive$" && tail -n 1 "$V/keep.log" | grep -q "not fixed"'
kp; yes_if "  not tried again at once" mark_lacks "$ag"
ka; ka; yes_if "  tried again half an hour later" eval 'mark_has "$ag" && [ "$(cat "$V/keep.reach")" = 3 ]'
ka; yes_if "  and after 3 tries once a day" mark_lacks "$ag"
rm -f "$T/mark.shut" "$T/mark.fix"; kp; yes_if "  the tries are forgotten once it answers" test ! -e "$V/keep.reach"; rm -f "$T/mark.holder"
mv "$V/lima-dist" "$V/x"; rm -f "$T/mark.running" "$V/keep.tries"; kp; yes_if "keeper: no Lima here, nothing done" eval '[ ! -e "$V/keep.tries" ]'; mv "$V/x" "$V/lima-dist"
# The notice on the Mac's screen. nt: 16 minutes later, one more look.
stub osascript 'echo "osascript $*" >> "$TLOG"; cat "$TLOG.answer" 2>/dev/null'; stub pgrep '[ -e "$TLOG.app" ]'
N="$T/mark.nv"; F="$N/home/hive/.h2/desktop-notice"; mkdir -p "${F%/*}"; : > "$T/mark.running"; echo 77 > "$T/mark.holder"; K="$V/notice.asked"
nt() { [ ! -e "$K" ] || touch -t 202601010000 "$K"; kp; /bin/sleep 0.5; }
shown() { mark_has 'osascript .*Your Hive needs you'; }; quiet() { mark_lacks osascript; }; looked() { mark_has desktop-notice; }
rm -f "$K"; nt; yes_if "notice: nothing asked, nothing shown" eval 'looked && quiet'
touch "$F"; kp; yes_if "  it looks only every 15 minutes" eval '! looked && quiet'
: > "$T/mark.app"; nt; yes_if "  quiet while the desktop app is open" eval '! looked && quiet'; rm -f "$T/mark.app"
echo 'button returned:Later, gave up:false' > "$T/mark.answer"
nt; yes_if "notice: shown when the Hive asks" eval 'shown && mark_lacks "^open " && grep -q "notice on the screen, osascript 0" "$V/keep.log"'
touch -t 203001010000 "$F"; nt; yes_if "  not twice in 20 hours" eval 'looked && quiet'
touch -t 202601010000 "$N/hive-notice"; touch -t 202512310000 "$F"; nt; yes_if "  not again for what it was shown for" eval 'looked && quiet'
touch "$F"; echo 'button returned:Open the Hive, gave up:false' > "$T/mark.answer"; nt; yes_if "  a day later again, and its button opens the Hive" eval 'shown && mark_has "^open .*Applications/Hive.app"'
rm -f "$N/hive-notice"; : > "$V/vm-off"; nt; yes_if "  no look at a VM its owner stopped" eval '! looked && quiet'; rm -f "$V/vm-off"
: > "$T/mark.mute"; t0=$SECONDS; nt; yes_if "  a VM that doesn't answer is given 30 seconds" eval 'looked && quiet && [ $((SECONDS - t0)) -lt 45 ]'; rm -f "$T/mark.mute"
rm -rf "$N" "$T/mark.holder" "$T/mark.answer"; rm -f "$B/pgrep"
# hive shell [NAME]: that Hive's login shell in the VM, through sudo -iu from the VM's own user; this command's Hive with no name.
rm -f "$T/mark.args"; hv shell hive-work >/dev/null 2>&1
yes_if "hive shell NAME: runs in the VM, for that Hive" sh -c "tail -1 '$T/mark.args' | grep -qx 'arg\[hive-work\]'"
yes_if "  as the VM's own user (no -u, so not as a Hive's user), which may sudo" sh -c "! grep -qx 'arg\[-u\]' '$T/mark.args'"
rm -f "$T/mark.args"; hv shell >/dev/null 2>&1; yes_if "hive shell: this command's own Hive" sh -c "tail -1 '$T/mark.args' | grep -qx 'arg\[hive\]'"
run env HIVE_USER=hive-work >/dev/null 2>&1; rm -f "$T/mark.args"; env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" "$H/.hive/bin/hive-work" shell >/dev/null 2>&1
yes_if "  and hive-work shell is hive-work's" sh -c "tail -1 '$T/mark.args' | grep -qx 'arg\[hive-work\]'"
# Run the script it hands the VM with a fake id and sudo: the user's login shell for a Hive, a refusal for a system user or a name not there.
vs=$(grep -A1 -x 'arg\[-c\]' "$T/mark.args" | tail -1 | sed 's/^arg\[//; s/\]$//')
mkdir -p "$T/vmbin"; printf '#!/bin/sh\ncase "$2" in hive-work) echo 1001;; daemon) echo 1;; nobody) echo 65534;; *) exit 1;; esac\n' > "$T/vmbin/id"; printf '#!/bin/sh\necho "sudo $*"\n' > "$T/vmbin/sudo"; chmod +x "$T/vmbin/id" "$T/vmbin/sudo"
yes_if "  in the VM: that Hive's login shell" sh -c "[ \"\$(PATH='$T/vmbin':\$PATH sh -c '$vs' _ hive-work)\" = 'sudo -iu hive-work' ]"
yes_if "  in the VM: a system user is refused" sh -c "! PATH='$T/vmbin':\$PATH sh -c '$vs' _ daemon 2>&1 | grep -q sudo && PATH='$T/vmbin':\$PATH sh -c '$vs' _ daemon 2>&1 | grep -q 'system user'"
yes_if "  in the VM: nobody is refused too" sh -c "! PATH='$T/vmbin':\$PATH sh -c '$vs' _ nobody 2>&1 | grep -q sudo && PATH='$T/vmbin':\$PATH sh -c '$vs' _ nobody 2>&1 | grep -q 'system user'"
yes_if "  in the VM: a Hive not there is refused" sh -c "PATH='$T/vmbin':\$PATH sh -c '$vs' _ nobody-here 2>&1 | grep -q 'no Hive called nobody-here'"
r=""; for a in root 'a;b' Work -x "$(printf 'ok\n;b')" "$(printf '%033d' 0)"; do : > "$T/mark"; hv shell "$a" >/dev/null 2>&1; [ $? = 2 ] && mark_lacks ' shell ' || r="$r $a"; done
: > "$T/mark"; hv shell a b >/dev/null 2>&1; [ $? = 2 ] && mark_lacks ' shell ' || r="$r two"
[ -z "$r" ] && ok "hive shell: refuses root, a bad name (one over two lines, one too long) and two names, before the VM" || bad "hive shell took:$r"

# Uninstall. It reads the word from a terminal, so give it one.
rm_it() { typed "sh $D/remove-mac.sh" "$@"; }

fresh; out=$(env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" sh "$D/remove-mac.sh" 2>&1); rc=$?
if [ "$rc" != 0 ] && grep -q 'nothing changed' <<<"$out"; then ok "uninstall with no Hive here: nothing changed"; else bad "uninstall with no Hive"; echo "$out"; fi
out=$(env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" FAKE_UNAME=Linux sh "$D/remove-mac.sh" 2>&1); [ $? != 0 ] && grep -q 'uninstall.sh' <<<"$out" && ok "uninstall on Linux: points to the Linux line" || bad "uninstall on Linux"

fresh; printf 'mine\n' > "$H/.zprofile"; run env >/dev/null 2>&1; mkdir -p "$H/.lima/own" "$H/Documents"; echo keep > "$H/Documents/f"; : > "$T/mark"
if out=$(rm_it '' '' '' no); [ -d "$H/.hive" ] && mark_lacks ' delete ' && grep -q 'nothing changed' <<<"$out"; then ok "uninstall: any other word changes nothing"; else bad "uninstall: other word"; echo "$out"; fi
rm -rf "$T/mark.vm"; mkdir -p "$T/mark.vm/projects/one" "$T/mark.vm/kb" "$T/mark.vm/core"; echo work > "$T/mark.vm/projects/one/f"; echo note > "$T/mark.vm/kb/n.md"; echo '{}' > "$T/mark.vm/board.jsonl"
if out=$(export FAKE_COPY_FAILS=1; rm_it '' '' '' delete); [ -d "$H/.hive" ] && mark_lacks ' delete ' && grep -q 'nothing was deleted' <<<"$out"; then ok "uninstall: the copy out fails: nothing deleted"; else bad "uninstall: copy fails"; echo "$out"; fi
rm -rf "$H"/hive-kept-*
out=$(rm_it '' y '' delete); rc=$?
K="$H/hive-kept-$(date +%Y%m%d)"
yes_if "uninstall: keeps projects and board by default, out of the VM" test "$(cat "$K/projects/one/f" 2>/dev/null)" = work -a -e "$K/board.jsonl"
yes_if "uninstall: y deletes the notes; the Hive's own code isn't kept" test ! -e "$K/kb" -a ! -e "$K/core" -a ! -e "$K/.copy.tar"
yes_if "uninstall: says where they are" grep -q "Kept in $K: projects and board" <<<"$out"
yes_if "uninstall: copies out with no login shell, so the Hive's profile can't print into the kept copy" bash -c "grep -qFe '-H bash -c ' '$D/remove-mac.sh' && ! grep -qF 'bash -lc' '$D/remove-mac.sh'"
yes_if "uninstall: copies before the VM goes" sh -c "grep -n 'shell\\|delete --force' '$T/mark' | tail -2 | head -1 | grep -q shell"
grep -q 'gone from this Mac' <<<"$out" || { bad "uninstall: says it's done"; echo "$out"; }
yes_if "uninstall: deletes the VM" mark_has "limactl LIMA_HOME=$H/.hive/lima delete --force hive"
yes_if "uninstall: stops the login start" mark_has 'launchctl bootout gui/501/hive.vm'
yes_if "uninstall: the Hive app gone" test ! -e "$H/Applications/Hive.app"
yes_if "uninstall: login start gone" test ! -e "$H/Library/LaunchAgents/hive.vm.plist"
yes_if "uninstall: the keeper stops before the VM is deleted, and is gone" eval '[ ! -e "$H/Library/LaunchAgents/hive.keep.plist" ] && grep "bootout gui/501/hive.keep\|delete --force" "$T/mark" | head -n 1 | grep -q bootout'
yes_if "uninstall: its folder gone" test ! -e "$H/.hive"
if grep -qF '.hive/bin' "$H/.zprofile" "$H/.bash_profile"; then bad "uninstall: PATH line left"; else ok "uninstall: PATH lines gone"; fi
yes_if "uninstall: the rest of the shell file stays" grep -qx mine "$H/.zprofile"
yes_if "uninstall: your own Lima stays" test -d "$H/.lima/own"
yes_if "uninstall: your files stay" test -e "$H/Documents/f"

# One Hive of several: only it goes, as its own user; the VM, the others and their commands stay. Its last Hive takes the VM.
two() { fresh; run env >/dev/null 2>&1; run env HIVE_USER=hive-work >/dev/null 2>&1; : > "$T/mark"; rm -f "$T/mark.args"; rm -rf "$T/mark.vm"; mkdir -p "$T/mark.vm/projects/one"; echo work > "$T/mark.vm/projects/one/f"; }
deleted_user() { grep -A2 'userdel -r' "$T/mark.args" | tail -1 | grep -qx "arg\[$1\]"; }
two; out=$(export HIVE_USER=hive-work FAKE_HIVES='hive hive-work'; rm_it '' y '' delete); K="$H/hive-kept-$(date +%Y%m%d)"
yes_if "uninstall one of two: says the VM holds 2 Hives, before the word" sh -c 'echo "$0" | grep -n "holds 2 Hives: hive, hive-work\|Type delete" | head -1 | grep -q holds' "$out"
yes_if "uninstall one of two: copies out as that Hive's user" sh -c "grep -A1 -x 'arg\[-u\]' '$T/mark.args' | grep -qx 'arg\[hive-work\]'"
yes_if "uninstall one of two: what stays is kept" test "$(cat "$K/projects/one/f" 2>/dev/null)" = work
yes_if "uninstall one of two: deletes only that user in the VM" deleted_user hive-work
yes_if "uninstall one of two: the VM stays" mark_lacks 'delete --force'
yes_if "uninstall one of two: its command goes, the other's stays" test ! -e "$H/.hive/bin/hive-work" -a -x "$H/.hive/bin/hive"
yes_if "uninstall one of two: the app, login start and PATH stay" sh -c "[ -x '$H/Applications/Hive.app/Contents/MacOS/Hive' ] && [ -e '$H/Library/LaunchAgents/hive.vm.plist' ] && grep -qF .hive/bin '$H/.zprofile'"
yes_if "uninstall one of two: says what stays" grep -q 'The VM stays, with hive\.' <<<"$out"
two; out=$(export HIVE_KEEP=none FAKE_HIVES='hive hive-work'; rm_it delete)
yes_if "uninstall hive of two: it and its app go; hive-work and the VM stay" eval '[ ! -e "$H/.hive/bin/hive" ] && [ ! -e "$H/Applications/Hive.app" ] && [ -x "$H/.hive/bin/hive-work" ] && mark_lacks "delete --force" && deleted_user hive'
two; rm -f "$H/.hive/bin/hive"; out=$(export HIVE_USER=hive-work HIVE_KEEP=none FAKE_HIVES='hive-work'; rm_it delete)
yes_if "uninstall the last Hive: says 1, and the VM goes" eval 'grep -q "holds 1 Hive: hive-work" <<<"$out" && mark_has "delete --force hive" && test ! -e "$H/.hive"'
two; out=$(export HIVE_USER=hive-work HIVE_KEEP=none FAKE_HIVES=''; rm_it delete)
yes_if "uninstall: the VM names no Hive: counts the commands made here" eval 'grep -q "holds 2 Hives: hive, hive-work" <<<"$out" && deleted_user hive-work && mark_lacks "delete --force"'
two; out=$(export HIVE_USER=hive-x HIVE_KEEP=none FAKE_HIVES='hive hive-work'; rm_it delete)
yes_if "uninstall a Hive the VM doesn't hold: nothing changes" eval 'grep -q "no Hive hive-x" <<<"$out" && test -x "$H/.hive/bin/hive-work" -a -x "$H/.hive/bin/hive" && ! grep -q userdel "$T/mark.args" && mark_lacks "delete --force"'
two; out=$(export HIVE_USER=hive-work HIVE_KEEP=none FAKE_HIVES='hive hive-work' FAKE_DEL_FAILS=1; rm_it delete)
yes_if "uninstall: the user won't go: says so, its command stays" eval 'grep -q "couldn.t delete the Hive hive-work" <<<"$out" && test -x "$H/.hive/bin/hive-work"'
two; out=$(env TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" HIVE_USER=Work sh "$D/remove-mac.sh" 2>&1)
yes_if "uninstall: a bad HIVE_USER stops before anything" eval 'grep -q "HIVE_USER must" <<<"$out" && mark_lacks "shell"'
yes_if "no fixed hive user left in the Mac uninstaller" sh -c "! grep -n -- '-u hive\b' '$D/remove-mac.sh'"

# A stop before Linux starts: reported only on a yes, with fixed words and no log.
posts() { grep -c -- "-d .*\"kind\":\"install\"" "$T/mark"; }
U=http://reports.test/r
fresh; run env HIVE_SHARE_URL=$U FAKE_FREE_KB=1048576 setsid </dev/null >/dev/null 2>&1; yes_if "stop, no terminal, no HIVE_REPORT: sends nothing" test "$(posts)" = 0
fresh; run env HIVE_SHARE_URL=$U FAKE_FREE_KB=1048576 HIVE_REPORT=1 >/dev/null 2>&1; yes_if "stop with HIVE_REPORT=1: sends once" test "$(posts)" = 1
yes_if "report: kind install, os mac/chip, the step, an exit code" mark_has '"kind":"install","os":"mac/arm64","message":"install stopped at disk: not enough free disk (exit 1)"'
yes_if "report: no log key, no install id of the Hive" bash -c "! grep -q '\"log\"' '$T/mark' && grep -q '\"install\":\"i[0-9a-f]\\{16\\}\"' '$T/mark'"
fresh; run env HIVE_SHARE_URL=$U FAKE_FREE_KB=1048576 HIVE_REPORT=0 >/dev/null 2>&1; yes_if "HIVE_REPORT=0: sends nothing" test "$(posts)" = 0
# The mark is split so the copy on a site, whose address is filled in, passes too.
fresh; run env HIVE_SHARE_URL="<THIS""-REPORTS>" FAKE_FREE_KB=1048576 HIVE_REPORT=1 >/dev/null 2>&1; yes_if "address not filled in: sends nothing" test "$(posts)" = 0
for r in 'FAKE_UNAME=Linux' 'FAKE_UID=0' 'FAKE_MACOS=abc'; do
  fresh; run env HIVE_SHARE_URL=$U HIVE_REPORT=1 $r >/dev/null 2>&1; yes_if "refusal ($r): offers and sends nothing" test "$(posts)" = 0
done
fresh; env -u HIVE_MAC_TEST TLOG="$T/mark" HOME="$H" PATH="$B:$PATH" HIVE_SHARE_URL=$U HIVE_REPORT=1 setsid -w sh "$D/get-mac.sh" </dev/null >/dev/null 2>&1; yes_if "refusal (test build, no terminal): offers and sends nothing" test "$(posts)" = 0
fresh; run env HIVE_SHARE_URL=$U FAKE_INSTALL_FAILS=1 HIVE_REPORT=1 >/dev/null 2>&1; yes_if "VM install fails with HIVE_REPORT=1: this wrapper sends nothing (the install sends its own)" test "$(posts)" = 0
fresh; run env HIVE_SHARE_URL=$U FAKE_INSTALL_FAILS=1 >/dev/null 2>&1; yes_if "VM install fails, no terminal: sends nothing" test "$(posts)" = 0
# A stop also asks the site once, mac/failed-<stage> in the address and nothing else, with no question; HIVE_REPORT=0, a run the app
# started or no web address send nothing; a stop inside the VM's install and a success leave it to that install.
SU=http://site.test/install-step
steps() { grep -c -- "curl .*install-step/mac/" "$T/mark"; }
fresh; run env HIVE_STEP_URL=$SU FAKE_FREE_KB=1048576 setsid </dev/null >/dev/null 2>&1; yes_if "step ping: disk stop, no terminal: failed-disk once, no report" test "$(steps)" = 1 -a "$(posts)" = 0 -a "$(grep -c "curl .*$SU/mac/failed-disk" "$T/mark")" = 1
fresh; run env HIVE_STEP_URL=$SU FAKE_NOADDR=1 >/dev/null 2>&1; yes_if "step ping: no web address: failed-web-address once" test "$(steps)" = 1 -a "$(grep -c "curl .*$SU/mac/failed-web-address" "$T/mark")" = 1
for e in HIVE_REPORT=0 HIVE_FROM_APP=1 HIVE_STEP_URL=file:///x; do
  fresh; run env HIVE_STEP_URL=$SU FAKE_FREE_KB=1048576 $e >/dev/null 2>&1; yes_if "step ping: $e: none" test "$(steps)" = 0
done
fresh; run env HIVE_STEP_URL=$SU FAKE_INSTALL_FAILS=1 >/dev/null 2>&1; yes_if "step ping: the VM's install fails: none from this wrapper" test "$(steps)" = 0
fresh; run env HIVE_STEP_URL=$SU >/dev/null 2>&1; yes_if "step ping: success: none from this wrapper" test "$(steps)" = 0
for ans in y n ''; do
  fresh; (export HIVE_MAC_TEST=1 HIVE_SHARE_URL=$U FAKE_FREE_KB=1048576; typed "sh $D/get-mac.sh" "$ans") > "$T/tty.out"
  want=0; [ "$ans" = y ] && want=1
  yes_if "terminal answer '$ans': $want report(s), one question" test "$(posts)" = "$want" -a "$(grep -c 'Send this failure' "$T/tty.out")" = 1
done
# The VM won't start: the person sees Lima's own reason from its log, not only where the log is.
fresh; out=$(run env FAKE_START_FAILS=1 2>&1); rc=$?
if [ "$rc" != 0 ] && grep -q "Lima says: .*Virtualization is not available on this hardware" <<<"$out" && grep -q "ha.stderr.log" <<<"$out" && ! grep -q "Lima says: Starting" <<<"$out" && ! grep -q '"level"' <<<"$out" && ! grep -q UserInfo <<<"$out"; then ok "VM won't start: prints Lima's reason from its log"; else bad "VM won't start: Lima's reason"; echo "$out" | tail -5; fi
fresh; run env >/dev/null 2>&1; yes_if "HIVE_HOST=mac goes into the VM's install" grep -q 'HIVE_HOST=mac' "$T/mark.args"

# The syntax Macs run, and lint where it's installed.
yes_if "mac-check: the wake step reports tries, and the why-dump goes to the report" sh -c 'grep -q "tries" "$0" && grep -q "why_no_answer()" "$0" && grep -q "say \"      in the VM" "$0"' "$D/mac-check.sh"
yes_if "mac-check: answers_soon counts tries" sh -c 'eval "$(grep -E "^answers_soon\(\)" "$0")"; n=0; answers() { n=$((n+1)); [ $n -ge 3 ]; }; sleep() { :; }; answers_soon && [ "$tries" = 3 ]' "$D/mac-check.sh"
yes_if "mac-check: a hung install is cut off and retried once" sh -c 'eval "$(grep -E "^  try_line\(\)" "$0")"; the_line() { sleep 20; }; HIVE_CHECK_LINE_SECS=1; ! try_line 2>/dev/null; the_line() { true; }; try_line' "$D/mac-check.sh"
yes_if "mac-check: the forced fault runs only with AUTO and FAULT, after the pause, before the app check" sh -c 'grep -n "break_forward ||" "$0" | grep -q "AUTO.*FAULT" && [ "$(grep -n "break_forward ||" "$0" | cut -d: -f1)" -lt "$(grep -n "answers_soon 30; then pass" "$0" | cut -d: -f1)" ]' "$D/mac-check.sh"
yes_if "mac-check: says in one line when virtualization is not available" sh -c 'eval "$(sed -n "/^no_virtualization()/,/^}/p" "$0")"; say() { printf "%s\n" "$*"; }; d=$(mktemp -d); mkdir -p "$d/hive"; LIMA_HOME=$d; echo "fatal: Virtualization is not available on this machine" > "$d/hive/ha.stderr.log"; no_virtualization | grep -q "Virtualization is not available" && { echo other > "$d/hive/ha.stderr.log"; ! no_virtualization; }; r=$?; rm -rf "$d"; exit $r' "$D/mac-check.sh"
for f in get-mac.sh remove-mac.sh mac-check.sh; do yes_if "$f parses" sh -n "$D/$f"; done
if command -v shellcheck >/dev/null 2>&1; then yes_if "shellcheck" shellcheck -S warning -s sh "$D/get-mac.sh" "$D/remove-mac.sh" "$D/mac-check.sh"; fi
exit "$fail"
