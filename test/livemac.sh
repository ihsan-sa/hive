#!/bin/bash
# test/livemac.sh [FILE] [SITE] : on a Mac runner, the public link a Mac person clicks, end to end. FILE is
# Hive-mac-arm64.zip (the default) or Hive-mac-x64.zip. The download page must offer /downloads/FILE; that link (the
# site's redirect to the app's release) is fetched as a browser does into ~/Downloads, gets the quarantine mark a browser gives a download (curl sets none), must match the
# site's SHA256SUMS and hold the version /app-version.json names, and then gets what test/macdl.js does to a download:
# unpacked with the mark, moved into /Applications, the README's Open Anyway, opened from there, the update notice,
# and /Applications/Hive.app removed. Opened, it must show its setup screen (the Apple silicon runner, where no Hive can
# run), or with HIVE_LIVE_EXPECT=hive (the Intel runner after test/real.js) go straight to the Hive.
# These two fetches reach GitHub; test/downloads.sh counts them as ours from the job's step name.
# Prints `ok live download darwin app-vVERSION ...`, or FAILED.
set -u
F=${1:-Hive-mac-arm64.zip}; SITE=${2:-https://hivelab.ca}; EXPECT=${HIVE_LIVE_EXPECT:-setup}
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
D="$HOME/Downloads"; mkdir -p "$D"; W=$(mktemp -d)
fail() { echo "FAILED live download darwin: $*"; exit 1; }
# The Mac's own name lookup, in words: twice (runs 46279314130, 46279541871) the Intel runner could not resolve the site
# after test/real.js, so say what the resolver holds and whether other names resolve, and wait up to 2 min for it.
host=${SITE#*://}; host=${host%%/*}
dns() { echo "nameservers $(scutil --dns 2>/dev/null | awk '/nameserver\[/ {print $3}' | sort -u | tr '\n' ' ')"; for h in "$host" github.com; do echo "  $h: $(dscacheutil -q host -a name "$h" 2>/dev/null | awk '/ip_address/ {print $2}' | head -n 2 | tr '\n' ' ')"; done; }
for i in 1 2 3 4 5; do
  V=$(curl -fsS "$SITE/app-version.json" | sed -n 's/.*"version" *: *"\([0-9.]*\)".*/\1/p')
  [ -n "$V" ] && break
  echo "no version from $SITE (try $i); the Mac's name lookup: $(dns)"; [ $i = 5 ] || sleep 25
done
[ -n "$V" ] || fail "no version in $SITE/app-version.json"
[ $i = 1 ] || echo "the site answered on try $i"
curl -fsSL -A "$UA" "$SITE/download" | grep -q "href=\"/downloads/$F\"" || fail "$SITE/download has no $F link"
curl -fsSL -A "$UA" -o "$D/$F" "$SITE/downloads/$F" || fail "the download failed"
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;$(uuidgen)" "$D/$F"
mark=$(xattr -p com.apple.quarantine "$D/$F") || fail "the quarantine mark did not stick"
curl -fsSL -A "$UA" -o "$W/SHA256SUMS" "$SITE/downloads/SHA256SUMS" || fail "no SHA256SUMS"
want=$(awk -v f="$F" '$2==f || $2=="*"f {print $1}' "$W/SHA256SUMS")
got=$(shasum -a 256 < "$D/$F" | cut -d' ' -f1)
[ -n "$want" ] && [ "$got" = "$want" ] || fail "sum $got, SHA256SUMS says '$want'"
ditto -x -k "$D/$F" "$W/x" || fail "the zip does not unpack"
inside=$(plutil -extract CFBundleShortVersionString raw "$W/x/Hive.app/Contents/Info.plist") || fail "no Hive.app/Contents/Info.plist in the zip"
[ "$inside" = "$V" ] || fail "the zip holds $inside, /app-version.json says $V"
size=$(wc -c < "$D/$F" | tr -d ' ')
[ -f test/shots/macdl.png ] && mv test/shots/macdl.png "$W/macdl.png"
# Where the Hive should answer, the Hive's VM in words before and (on a failure) after the open, with Lima's last lines.
LH="$HOME/.hive/lima"; LC="$HOME/.hive/lima-dist/bin/limactl"
vm() { [ -x "$LC" ] && LIMA_HOME="$LH" "$LC" list hive --format '{{.Status}}' 2>&1 || echo "no limactl at $LC"; }
[ "$EXPECT" = hive ] && echo "the Hive's VM before the open: $(vm)"
HIVE_DL_EXPECT=$([ "$EXPECT" = hive ] || echo setup) node test/macdl.js "$D/$F" > "$W/out" 2>&1; rc=$?; cat "$W/out"
[ -f test/shots/macdl.png ] && mv test/shots/macdl.png test/shots/livemac.png; [ -f "$W/macdl.png" ] && mv "$W/macdl.png" test/shots/macdl.png
if [ $rc != 0 ] && [ "$EXPECT" = hive ]; then
  echo "the Hive's VM after the open: $(vm)"
  for f in "$LH/hive/ha.stderr.log" "$LH/hive/serial.log" "$LH/hive/serialv.log"; do [ -f "$f" ] && { echo "--- last of $f"; tail -n 25 "$f"; }; done
  # When ssh refuses, is it Lima's vz vsock forwarder for ssh (lima-vm/lima#5864, also seen on macos-15-intel)?
  # Its lines in the whole log, the VM's ssh port, and what listens there.
  [ -f "$LH/hive/ha.stderr.log" ] && { echo "--- ssh, vsock and forwarder lines in ha.stderr.log"; grep -i -E 'vsock|forwarder|ssh|accept' "$LH/hive/ha.stderr.log" | grep -v -E 'Time sync|Not forwarding UDP' | tail -n 30; }
  p=$([ -x "$LC" ] && LIMA_HOME="$LH" "$LC" list hive --format '{{.SSHLocalPort}}' 2>/dev/null | tail -n 1)
  echo "--- the VM's ssh port: ${p:-unknown}; listening there:"; [ -n "$p" ] && { lsof -nP -iTCP:"$p" -sTCP:LISTEN 2>&1 || echo "(nothing)"; }
  # On Intel, ssh goes through the hostagent's in-process gvisor forwarder (127.0.0.1:port -> the guest's 22; the vsock try
  # fails as 24.04's systemd is older than 256), which Lima 2.2.1 closes only when the VM stops. Is it the same hostagent,
  # still alive, and what TCP does it hold; its errors and warnings over the whole log; the last lines that aren't UDP noise.
  echo "--- hostagent processes:"; pgrep -fl 'limactl.*hostagent' || echo "(none)"
  for h in $(pgrep -f 'limactl.*hostagent'); do echo "--- TCP held by hostagent $h:"; lsof -nP -a -p "$h" -iTCP 2>&1 | head -n 20; done
  [ -f "$LH/hive/ha.pid" ] && echo "ha.pid: $(cat "$LH/hive/ha.pid")"
  [ -f "$LH/hive/ha.stderr.log" ] && { echo "--- errors and warnings in ha.stderr.log"; grep -E '"level":"(error|warning|fatal|panic)"' "$LH/hive/ha.stderr.log" | grep -v LIMA_CIDATA | tail -n 20
    echo "--- last lines of ha.stderr.log that aren't UDP or time sync"; grep -v -E 'udp|UDP|Time sync' "$LH/hive/ha.stderr.log" | tail -n 25; }
  # Run 46270513677: the same hostagent still held its ssh and 8077 sockets, both CLOSED (not LISTEN), as were its older
  # outbound ones: the sockets went from under it, Lima never closed them. The live app may predate the app's own way back
  # (064c54d: on that refusal, `hive vm stop` once, then ask again); does that way bring the Hive back from this state?
  HC="$HOME/.hive/bin/hive"
  if [ -x "$HC" ] && grep -q 'Connection refused' "$W/out"; then
    lim() { perl -e 'alarm shift; exec @ARGV' "$@"; }   # macOS has no timeout(1); a wedged hostagent must not hang the step
    echo "--- the app's way back: hive vm stop, then hive web"; lim 180 "$HC" vm stop 2>&1 | tail -n 3; echo "(stop ended ${PIPESTATUS[0]})"; out=$(lim 300 "$HC" web 2>&1 | tr -d '\r')
    # hive web prints http://localhost:8077/login#KEY (run 46273860302): match it as lib.isLocal does, and keep the key out of the log
    echo "$out" | tail -n 3 | sed 's/#.*/#(key)/'; echo "after the restart: VM $(vm), ssh port $(LIMA_HOME="$LH" "$LC" list hive --format '{{.SSHLocalPort}}' 2>/dev/null | tail -n 1), $(echo "$out" | grep -q -E 'http://(127\.0\.0\.1|localhost):8077' && echo 'the Hive answers again' || echo 'still no Hive')"
  fi
fi
[ $rc = 0 ] && grep -q '^ok mac download launch' "$W/out" || fail "test/macdl.js on the live file ended $rc (above)"
[ -e /Applications/Hive.app ] && fail "/Applications/Hive.app is still there after the test"
echo "ok live download darwin app-v$V: $size bytes from $SITE/downloads/$F, quarantine mark ${mark%%;*}, sum matches, holds $V, opened from /Applications to $([ "$EXPECT" = hive ] && echo the Hive || echo its setup screen), removed"
