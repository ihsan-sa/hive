#!/usr/bin/env bash
# Runs as root on a clean machine: several Hives side by side (step 7 of hive-app DESIGN-many-hives.md).
# A first Hive, two more installed at once, a rerun that changes nothing, hive-admin, a project moved with its history,
# hive shell into another Hive, and removing the first while the others keep answering. Stub Claude, no logins, public log.
set -u
fail=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fail=1; }; note() { echo "--   $1"; }
. /etc/os-release; note "$PRETTY_NAME, kernel $(uname -r)"
RAW="${INSTALL_URL%/get.sh}"
cat > /usr/local/bin/claude <<'STUB'
#!/bin/bash
case "${1:-}" in auth) echo '{"loggedIn": false}'; exit 0;; --version) echo 0; exit 0;; esac
echo '{"type":"result","is_error":false,"session_id":"x"}'
STUB
chmod +x /usr/local/bin/claude
[ -n "${HIVE_BRANCH:-}" ] && export HIVE_BRANCH || unset HIVE_BRANCH
# Signed from the start, step 2: every line is handed a desktop app's public key, as the app does (a fixed test key, P-256, base64url), and root pins it.
APPKEY=BASlZ311WhYgeAMyrLztSKYQtedNxg8FqVeWqQrpwMz6Ic6lOwFp6yIxrWtZ6Smk1rBAuiTR9eB-764e9K27Zx4
get() { curl -fsSL --retry 5 --retry-delay 10 "$INSTALL_URL" | HIVE_ACCEPT=1 HIVE_USER="$1" HIVE_APP_KEY=$APPKEY sh > "/tmp/install-$1.out" 2>&1; }
home() { getent passwd "$1" | cut -d: -f6; }
port() { python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['port'])" "$(home "$1")/.hive/web.json" 2>/dev/null; }
as() { su - "$1" -c "$2"; }
up() {  # user: both services active and the app answering on its port (401 without the secret)
  local u=$1 id st c; id=$(id -u "$u")
  for s in hive-starter hive-dash; do st=$(as "$u" "XDG_RUNTIME_DIR=/run/user/$id systemctl --user is-active $s" 2>/dev/null); [ "$st" = active ] || { echo "$u $s: $st"; return 1; }; done
  for i in $(seq 20); do c=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$(port "$u")/api/board"); [ "$c" = 401 ] && return 0; sleep 3; done
  echo "$u app on $(port "$u"): $c"; return 1
}
pinned() {  # user: the Hive id the line said, and the app's key, as the Hive's user reads them with its own signed.py from root's pins it can't change
  local u=$1 W=/var/lib/hive-word/$1 hid got fp
  hid=$(sed -n 's/^.*Hive id: \([a-f0-9]\{32\}\).*$/\1/p' "/tmp/install-$u.out" | head -n 1)
  got=$(as "$u" "cd ~/core && python3 -I -c 'import sys; sys.path.insert(0, \".\"); import signed; h, k = signed.hive_pins(); print(h, *[f for f, v in k.items() if v.get(\"device\") == \"app\" and not v.get(\"revoked\")])'" 2>&1)
  fp=$(python3 -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import signed; print(signed.fingerprint(sys.argv[2]))' "$W" "$APPKEY" 2>&1)
  if [ -n "$hid" ] && [ "$got" = "$hid $fp" ] && [ "$(stat -c %U "$W/signed.py")" = root ] && ! as "$u" "touch $W/pins.json $W/signed.py $W/x" 2>/dev/null; then
    eval "HID_$(echo "$u" | tr -c 'a-z0-9\n' _)=$hid"; return 0; fi
  note "$u: id said: ${hid:-none}; the Hive reads: $got; key: $fp"; ls -la "$W" 2>&1 | sed 's/^/--   /'; return 1
}
show() { tail -n "${2:-15}" "/tmp/install-$1.out" | sed -E 's/#[A-Za-z0-9_-]{20,}/#SECRET/; s/(s|pin)=[A-Za-z0-9_-]{20,}/\1=MASKED/g; s/^/--   | /'; }

# The installers name no user of their own: every Hive's user comes from HIVE_USER.
for f in get.sh install.sh remove.sh get-mac.sh remove-mac.sh get.ps1 remove.ps1; do curl -fsSL --retry 5 --retry-delay 10 "$RAW/$f" -o "/tmp/src-$f" || bad "fetch $f"; done
n=$(grep -nE -- '-i?u hive([^-a-z0-9_]|$)' /tmp/src-* | tee /tmp/u-hive.txt | wc -l)
[ "$n" = 0 ] && ok "no literal -u hive in the installers" || { bad "literal -u hive in the installers: $n"; sed 's/^/--   /' /tmp/u-hive.txt; }

# 1. The first Hive, as anyone installs it.
get hive && ok "install hive" || { bad "install hive"; show hive 30; }
up hive && ok "hive answers" || bad "hive answers"
P1=$(port hive); H1=$(home hive); note "hive on port $P1"
PIN=; grep -q HIVE_APP_KEY /tmp/src-get.sh && PIN=1 || note "this candidate's line doesn't pin an app key yet, so those checks are skipped"
[ -z "$PIN" ] || { pinned hive && ok "install pins app key: the Hive id is said, and the Hive's user reads the app's key from root's pins, which it can't change" || bad "install pins app key"; }
as hive 'mkdir -p ~/projects/demo && cd ~/projects/demo && git init -q -b main && echo one > a.txt && mkdir -p sub && echo two > sub/b.txt && git add -A && git -c user.name=t -c user.email=t@t commit -qm first && echo three >> a.txt && git -c user.name=t -c user.email=t@t commit -qam second'
as hive 'hive post --thread many "a line on the first board"' >/dev/null 2>&1
B1=$(wc -c < "$H1/board.jsonl"); S1=$(sha256sum "$H1/board.jsonl" | cut -c1-64); note "hive board: $B1 bytes"

# 2. Two more at once.
get hive-work & a=$!; get hive-two & b=$!
wait $a && ok "install hive-work (at the same time as hive-two)" || { bad "install hive-work"; show hive-work 30; }
wait $b && ok "install hive-two (at the same time as hive-work)" || { bad "install hive-two"; show hive-two 30; }
up hive-work && ok "hive-work answers" || bad "hive-work answers"
up hive-two && ok "hive-two answers" || bad "hive-two answers"
[ -z "$PIN" ] || { pinned hive-two && [ -n "${HID_hive:-}" ] && [ "$HID_hive_two" != "$HID_hive" ] && ok "hive-two pinned the key too, with its own Hive id" || bad "hive-two pins: its own Hive id (${HID_hive_two:-none} vs ${HID_hive:-none})"; }
P2=$(port hive-work); P3=$(port hive-two); note "ports: hive $P1, hive-work $P2, hive-two $P3"
[ -n "$P2" ] && [ -n "$P3" ] && [ "$P2" != "$P3" ] && ok "two installs at once got different ports" || bad "two installs at once got different ports"
[ "$P1" != "$P2" ] && [ "$P1" != "$P3" ] && ok "neither took the first Hive's port" || bad "neither took the first Hive's port"
[ "$(port hive)" = "$P1" ] && ok "first Hive's port unchanged" || bad "first Hive's port changed: $(port hive)"
[ "$(head -c "$B1" "$H1/board.jsonl" | sha256sum | cut -c1-64)" = "$S1" ] && ok "first Hive's board unchanged" || bad "first Hive's board changed"
up hive && ok "first Hive still answers" || bad "first Hive still answers"
note "ports list: $(tr '\n' ' ' < /var/lib/hive/ports)"
[ "$(sort -u /var/lib/hive/ports | wc -l)" = 3 ] && [ "$(awk '{print $2}' /var/lib/hive/ports | sort -u | wc -l)" = 3 ] && ok "ports list: three Hives, three ports" || bad "ports list"
grep -h -v '^[[:space:]]*$' /tmp/install-hive-work.out | grep -iE 'port|user|folder' | head -n 4 | sed -E 's/#[A-Za-z0-9_-]{20,}/#SECRET/; s/(s|pin)=[A-Za-z0-9_-]{20,}/\1=MASKED/g; s/^/--   said: /'

# 3. The same install again: nothing to do, nothing changed.
W=$(home hive-work)
state() { as hive-work 'cat ~/.hive/web.json; git -C ~/core rev-parse HEAD; git -C ~/core status --porcelain'; cat "$W"/.config/systemd/user/*.service 2>/dev/null; }  # git as the Hive's user: root's git refuses another user's repo and prints nothing
echo 'IyBSdW4gYXMgYSBIaXZlJ3Mgb3duIHVzZXIgYmVmb3JlIHRoZSByZXJ1biBjaGVja3MuIEEgcmlnIGluc3RhbGxzIHRoZSB0ZXN0IGNhbmRpZGF0ZSAoSElWRV9CUkFOQ0gpLCB3aGljaCBpc24ndCBidWlsdCBvbiB0aGUKIyBwdWJsaXNoZWQgcmVsZWFzZSwgc28gdGhlIHJlcnVuJ3MgYGhpdmUgdXBkYXRlYCB3b3VsZCBzd2FwIGl0IGZvciB0aGF0IG9sZGVyIHJlbGVhc2UgKCJ0aGUgcmVsZWFzZSB3aW5zIikgYW5kIHRoZSBjaGVja3MgYWZ0ZXIKIyB3b3VsZCB0ZXN0IHRoZSByZWxlYXNlLCBub3QgdGhlIGNhbmRpZGF0ZS4gUmVjb3JkaW5nIHRoZSBuZXdlc3QgcHVibGlzaGVkIHRhZyBhcyBpbnN0YWxsZWQgcHV0cyB0aGUgSGl2ZSB3aGVyZSBhIHJlYWwgaW5zdGFsbCBvZgojIHRoZSBuZXdlc3QgcmVsZWFzZSBpczogdGhlIHJlcnVuIHRoZW4gZmluZHMgbm90aGluZyBuZXdlciwgd2hpY2ggaXMgdGhlIGNhc2UgdGhlIGNoZWNrIGlzIGFib3V0LgpzZXQgLWUKdD0kKGdpdCAtQyAiJEhPTUUvY29yZSIgbHMtcmVtb3RlIC0tdGFncyAtLXJlZnMgb3JpZ2luICd2Mi4qJyB8IHNlZCAncyMuKnJlZnMvdGFncy8jIycgfCBncmVwIC1FeCAndjJcLlswLTldK1wuWzAtOV0rJyB8IHNvcnQgLVYgfCB0YWlsIC1uIDEpClsgLW4gIiR0IiBdCm1rZGlyIC1wICIkSE9NRS8uaGl2ZSIgICMgd2hlcmUgdXBkYXRlLnB5IGtlZXBzIHVwZGF0ZS5qc29uIGluIGEgSGl2ZSAoU1RBVEUpCnB5dGhvbjMgLWMgImltcG9ydCBqc29uLHN5cyxwYXRobGliIGFzIFA7cD1QLlBhdGguaG9tZSgpLycuaGl2ZS91cGRhdGUuanNvbic7ZD1qc29uLmxvYWRzKHAucmVhZF90ZXh0KCkpIGlmIHAuZXhpc3RzKCkgZWxzZSB7fTtkWyd0YWcnXT1zeXMuYXJndlsxXTtwLndyaXRlX3RleHQoanNvbi5kdW1wcyhkKSkiICIkdCIKZWNobyAiJHQiCg==' | base64 -d > /tmp/pin-release.sh; chmod 644 /tmp/pin-release.sh
t=$(as hive-work 'sh /tmp/pin-release.sh') && note "hive-work recorded as on $t, the newest release (rig/pin-release.sh says why)" || bad "record the newest release in hive-work"
note "hive-work core before the rerun: $(as hive-work 'git -C ~/core rev-parse --short HEAD')"
before=$(state | sha256sum)
get hive-work && ok "second run of the same install" || { bad "second run of the same install"; show hive-work 20; }
show hive-work 6
grep -q 'already here' /tmp/install-hive-work.out && ok "second run says it was already here" || bad "second run says it was already here"
grep -q 'Setting up the Hive' /tmp/install-hive-work.out && bad "second run set it up again" || ok "second run didn't set it up again"
after=$(state | sha256sum); note "hive-work core after the rerun: $(as hive-work 'git -C ~/core rev-parse --short HEAD')"
[ "$before" = "$after" ] && ok "second run changed nothing (port, core, services)" || bad "second run changed something"
up hive-work && ok "hive-work answers after the rerun" || bad "hive-work answers after the rerun"

# 4. The list root gives the app's manager.
A=$(command -v hive-admin || command -v h2-admin); note "admin tool: ${A:-none}"
if [ -n "$A" ]; then "$A" list > /tmp/admin.txt 2>&1; "$A" list --json > /tmp/admin.json 2>&1; sed 's/^/--   admin: /' /tmp/admin.txt
  python3 - "$P1" "$P2" "$P3" <<'PY' && ok "admin list --json: all three, with their ports" || bad "admin list --json"
import json, sys
d = json.load(open("/tmp/admin.json")); hs = d if isinstance(d, list) else d.get("hives", d)
got = {h.get("user") or h.get("name"): str(h.get("port")) for h in hs}
want = dict(zip(["hive", "hive-work", "hive-two"], sys.argv[1:4]))
print("--   admin json:", json.dumps(hs)[:400]); sys.exit(0 if all(got.get(k) == v for k, v in want.items()) else 1)
PY
else bad "admin tool"; fi

# 4b. Signed from the start, step 3: root's one-time pin link, spent once by the app through the Hive's own web app.
if [ -x /usr/local/sbin/hive-pin ]; then
  cat > /tmp/pin-ask.py <<'PY'
# link key how [key the MAC is over]: sends the app's pin request (dash PORT = through the Hive's web app, direct = to root's port 857); never prints the link
import base64, hashlib, hmac, json, socket, sys, urllib.request
link, key, how = sys.argv[1], sys.argv[2], sys.argv[3]
f = dict(p.split("=", 1) for p in link.split("#", 1)[1].split("&"))
k = hashlib.sha256(f["pin"].encode()).digest(); mac = lambda *p: hmac.new(k, "\n".join(p).encode(), hashlib.sha256).hexdigest()
req = json.dumps({"hive": f["hive"], "key": key, "mac": mac("hive-pin-v1", f["hive"], sys.argv[4] if len(sys.argv) > 4 else key)}).encode()
if how.startswith("dash"):
    r = urllib.request.Request(f"http://127.0.0.1:{how.split()[1]}/api/pin", req, {"Content-Type": "application/json", "X-Hive-Dash": "1", "X-H2-Dash": "1"})
    out = json.loads(urllib.request.urlopen(r, timeout=20).read())
else:
    with socket.create_connection(("127.0.0.1", 857), timeout=20) as c: c.sendall(req + b"\n"); out = json.loads(c.makefile("rb").readline(4096))
fp = hashlib.sha256(base64.urlsafe_b64decode(key + "=")).hexdigest()[:20]
if out.get("ok"): print("ok " + fp if out.get("fp") == fp and hmac.compare_digest(str(out.get("proof")), mac("hive-pin-v1-ok", f["hive"], fp)) else "bad proof: " + json.dumps(out)[:200])
else: print("no " + str(out.get("why"))[:200])
PY
  K2=BCAnz2tlGGpsBrChwotNA3JtmdLj00nCz3ElfYobCaxOdu4IvUpGnbr98hBcevk_EQLaqCyUa4uxFtTzZM7Y7EA   # two more test public keys, P-256, base64url
  K3=BJqMzyTPTrw_3QsTu956zCXzxjY-etsMKyWo2fUiMdJiTlxG-cGGaxQgbFvaNqBGtYAHCm04YHj5cjv0rEcYjK8
  LINK=$("$A" pin-link hive 2>/tmp/pin-link.err); note "pin-link: $(sed -E 's/(s|pin)=[A-Za-z0-9_-]+/\1=MASKED/g' /tmp/pin-link.err | head -c 300)"
  case "$LINK" in "hive://localhost:$P1/#s="*"&pin="*"&hive=${HID_hive:-none}") ok "admin pin-link prints the app's link for hive (its port, its Hive id)";; *) bad "admin pin-link: $(echo "$LINK" | sed -E 's/(s|pin)=[A-Za-z0-9_-]+/\1=MASKED/g')";; esac
  [ "$(stat -c '%U %a' /var/lib/hive-word/hive/pin-token.json 2>&1)" = "root 600" ] && ! as hive 'cat /var/lib/hive-word/hive/pin-token.json' >/dev/null 2>&1 && ! grep -qF "${LINK##*pin=}" /var/lib/hive-word/hive/pin-token.json \
    && ok "the token's hash is root's alone, and the token isn't in it" || bad "pin-token.json: $(stat -c '%U %a' /var/lib/hive-word/hive/pin-token.json 2>&1)"
  r1=$(python3 /tmp/pin-ask.py "$LINK" "$K3" "dash $P1" "$K2" 2>&1); r2=$(python3 /tmp/pin-ask.py "$LINK" "$K2" "dash $P1" 2>&1); r3=$(python3 /tmp/pin-ask.py "$LINK" "$K3" direct 2>&1)
  fp2=$(as hive "cd ~/core && python3 -I -c 'import sys; sys.path.insert(0, \".\"); import signed; h, k = signed.hive_pins(); print(*[f for f, v in k.items() if v.get(\"device\") == \"app\" and not v.get(\"revoked\")])'" 2>&1)
  by=$(python3 -c 'import json,sys; print(json.load(open("/var/lib/hive-word/hive/pins.json"))["keys"].get(sys.argv[1], {}).get("by"))' 17236a9f21f1f921c37f 2>&1)
  note "swapped key: $r1; app: $r2; second use: $r3; the Hive reads: $fp2; by: $by"
  case "$r1|$r2|$r3" in "no that pin link doesn't match this key|ok 17236a9f21f1f921c37f|no no pin link is open"*)
    case " $fp2 " in *" 17236a9f21f1f921c37f "*) [ "$by" = pin-link ] && ok "link pins once: through the Hive's web app, a MAC over a swapped key is refused, the app's key is pinned with root's proof, the Hive reads it, and a second use is refused" || bad "link pins once: pinned by $by";; *) bad "link pins once: the Hive reads $fp2";; esac;;
    *) bad "link pins once";; esac
  L2=$("$A" pin-link hive-two 2>/dev/null); r4=$(python3 /tmp/pin-ask.py "$L2" "$K3" direct 2>&1); r5=$(python3 /tmp/pin-ask.py "$LINK" "$K3" direct 2>&1)
  [ "$r4" = "ok a92b76c7690c7d721b60" ] && case "$r5" in "no no pin link is open"*) true;; *) false;; esac && ok "hive-two's own link pins on root's port directly, and hive's spent link stays spent" || bad "hive-two's link: $r4; hive's again: $r5"
elif grep -q hive-pin /tmp/src-install.sh; then bad "the installer names hive-pin but didn't install it"
else note "this candidate has no pin link yet, so those checks are skipped"; fi

# 5. A project from one Hive into another, with its history.
Z=$(as hive 'hive export demo' 2>/tmp/export.err | tail -n 1); note "export: $Z $(head -c 200 /tmp/export.err)"
if [ -f "$Z" ]; then install -o hive-work -g hive-work -m 600 "$Z" "$W/demo.zip"
  as hive-work 'hive import ~/demo.zip' > /tmp/import.out 2>&1 && ok "import in hive-work" || bad "import in hive-work"; sed 's/^/--   import: /' /tmp/import.out
  l1=$(as hive 'git -C ~/projects/demo log --format="%H %s"'); l2=$(as hive-work 'git -C ~/projects/demo log --format="%H %s"')
  [ -n "$l1" ] && [ "$l1" = "$l2" ] && ok "same git log in both" || bad "same git log in both"
  t1=$(as hive 'cd ~/projects/demo && git ls-files -s && cat a.txt sub/b.txt'); t2=$(as hive-work 'cd ~/projects/demo && git status --porcelain && git ls-files -s && cat a.txt sub/b.txt')
  [ "$t1" = "$t2" ] && ok "same project, clean in hive-work" || bad "same project in hive-work"
  as hive-work 'hive import ~/demo.zip' > /tmp/import2.out 2>&1 && bad "a second import over it" || ok "a second import over it is refused"
else bad "export from hive"; fi

# 6. hive shell: into another Hive's home as its user (root here, as sudo is), and never into a system user.
o=$(printf 'pwd; id -un\n' | "$H1/.local/bin/hive" shell hive-work 2>&1 | tail -n 2 | tr '\n' ' '); note "hive shell hive-work: $o"
[ "$o" = "$W hive-work " ] && ok "hive shell hive-work lands in its home as hive-work" || bad "hive shell hive-work"
o=$(printf 'id -un\n' | "$H1/.local/bin/hive" shell daemon 2>&1); c=$?
[ "$c" != 0 ] && ! printf '%s' "$o" | grep -qx daemon && ok "hive shell daemon refused" || bad "hive shell daemon: $c $o"
o=$(printf 'pwd\n' | as hive 'hive shell' 2>&1 | tail -n 1); [ "$o" = "$H1" ] && ok "hive shell with no name: its own home" || bad "hive shell with no name: $o"

# 7. Remove the first Hive. The others keep their ports and answer.
curl -fsSL --retry 5 --retry-delay 10 "$RAW/remove.sh" > /tmp/remove.sh
printf 'delete\n' | HIVE_USER=hive HIVE_KEEP=none timeout 120 script -qec 'sh /tmp/remove.sh' /dev/null > /tmp/remove.out 2>&1; tail -n 4 /tmp/remove.out | cut -c1-220 | sed 's/^/--   remove: /'
id hive >/dev/null 2>&1 && bad "hive removed" || ok "hive removed"
[ -e "$H1" ] && bad "hive's home gone" || ok "hive's home gone"
grep -q '^hive ' /var/lib/hive/ports && bad "hive's port given back" || ok "hive's port given back"
for u in hive-work hive-two; do id "$u" >/dev/null 2>&1 && ok "$u still there" || bad "$u still there"; done
[ "$(port hive-work)" = "$P2" ] && [ "$(port hive-two)" = "$P3" ] && ok "their ports unchanged" || bad "their ports changed"
sleep 10
up hive-work && ok "hive-work answers after hive is removed" || bad "hive-work answers after hive is removed"
up hive-two && ok "hive-two answers after hive is removed" || bad "hive-two answers after hive is removed"
as hive-work 'hive post --thread many "still here"' >/dev/null 2>&1 && ok "hive-work posts" || bad "hive-work posts"
[ "$fail" = 0 ] && echo "PASS" || echo "FAILED"
exit $fail
