#!/usr/bin/env bash
# Install the Hive. As a user, from a clone at ~/core:  ~/core/install.sh [--no-service]
# Inside someone's own account, get.sh --this-account makes a folder with a .hive-account file holding the real home, and runs this with HOME set to that folder.
# As root, from a clone anywhere:  sudo ./install.sh [user]   makes the user (default hive), copies the clone, installs Claude Code, and runs this as them.
set -eu
export HIVE_INSTALLING=1   # `hive module add` below must not start this script again (module_start_units in hive)
die() { echo "hive install: $*" >&2; exit 1; }
CORE="$(cd "$(dirname "$0")" && pwd)"; SERVICE=1
# Each Hive's port, picked under a lock and kept in a list only root can write, so two installs at once get two ports,
# a rerun keeps its own, and no Hive's port (running or stopped) goes to another. The ports Hives already hold count too.
pick_port() {  # user home; prints the port
  python3 -I - "$1" "$2" "${HIVE_PORTS:-/var/lib/hive/ports}" <<'PICK'
import fcntl, json, os, pwd, socket, sys
u, home, f = sys.argv[1:4]
os.makedirs(os.path.dirname(f), mode=0o755, exist_ok=True)
def held(h):
    try: return int(json.load(open(os.path.join(h, ".hive", "web.json")))["port"])
    except (OSError, ValueError, KeyError, TypeError): return None
def free(p):
    with socket.socket() as s:
        try: s.bind(("127.0.0.1", p)); return True
        except OSError: return False
with open(f + ".lock", "a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    try: given = {w[0]: int(w[1]) for w in (l.split() for l in open(f)) if len(w) == 2 and w[1].isdigit()}
    except OSError: given = {}
    taken = {p for k, p in given.items() if k != u}
    for e in pwd.getpwall():
        if e.pw_name != u and e.pw_name not in given and (p := held(e.pw_dir)): taken.add(p)
    mine = given.get(u) or held(home)
    port = mine if mine and mine not in taken else next((p for p in range(8077, 8177) if p not in taken and free(p)), None)
    if port is None: sys.exit("hive install: all 100 ports (8077-8176) are given to Hives here")
    given[u] = port
    t = f"{f}.{os.getpid()}"
    with open(t, "w") as o: o.write("".join(f"{k} {v}\n" for k, v in sorted(given.items())))
    os.chmod(t, 0o644); os.replace(t, f)
print(port)
PICK
}
admin_tool() {  # prints hive-admin, which root runs, so it's written from this file and never from a Hive's home
cat <<'ADMIN'
#!/usr/bin/env python3
"""hive-admin list [--json] | stop USER | start USER: the Hives in this Linux, for the app's manager. Run as root (it reads every Hive's home).
A Hive is a user whose home holds .hive-installed, or one given a port (an install under way). Each: user, home, port,
version (the release it runs), mem (bytes its user slice holds now), state (running: its web app answers; stopped; installing) and update (installed tag,
newest release seen, failed releases it skips, last error, from the Hive's .hive/update.json); --json adds system: this
Linux's total and available memory. list writes nothing. stop USER turns that Hive's linger off and stops its user manager, so every service of
it ends and it stays stopped after a reboot; start USER turns linger back on and starts the manager, which brings up the
services its install enabled. Both take only a Hive that has finished installing. open USER prints that Hive's sign-in address
(its own `hive open --print`, run as its user, which starts it if it was stopped) and nothing else, for the app's Open on its row."""
import json, os, pwd, re, socket, stat, subprocess, sys
PORTS = os.environ.get("HIVE_PORTS", "/var/lib/hive/ports")
def users():
    f = os.environ.get("HIVE_ADMIN_PASSWD")  # the tests' stand-in for the passwd database
    if not f: return [(e.pw_name, e.pw_dir, e.pw_uid) for e in pwd.getpwall()]
    return [(w[0], w[5], int(w[2])) for w in (l.rstrip("\n").split(":") for l in open(f)) if len(w) >= 6 and w[2].isdigit()]
def readjson(path):  # a Hive's own file: no links followed, a small cap, and anything odd reads as nothing
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode): return {}
            d = json.loads(f.read(65536))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError): return {}
def answers(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1): return True
    except OSError: return False
def text(v): return v if isinstance(v, str) and len(v) < 2000 else None
CG = os.environ.get("HIVE_CGROUP", "/sys/fs/cgroup")  # the tests' stand-in for the cgroup tree
def mem(uid):  # bytes the Hive's user slice holds now (every process of that user), or None
    try: return int(open(f"{CG}/user.slice/user-{uid}.slice/memory.current").read().strip())
    except (OSError, ValueError): return None
def system():  # this Linux's memory: total and available bytes (on the Mac and Windows, the VM's)
    try: m = {w[0].rstrip(":"): int(w[1]) * 1024 for w in (l.split() for l in open(os.environ.get("HIVE_MEMINFO", "/proc/meminfo"))) if len(w) >= 2 and w[1].isdigit()}
    except OSError: return None
    return {"total": m.get("MemTotal"), "available": m.get("MemAvailable")}
def hives():
    try: given = {w[0]: int(w[1]) for w in (l.split() for l in open(PORTS)) if len(w) == 2 and w[1].isdigit()}
    except OSError: given = {}
    out = []
    for u, home, uid in users():
        installed = os.path.isfile(os.path.join(home, ".hive-installed"))
        if not installed and u not in given: continue
        web, up = readjson(os.path.join(home, ".hive", "web.json")), readjson(os.path.join(home, ".hive", "update.json"))
        port = given.get(u) or (web.get("port") if type(web.get("port")) is int else None)
        failed = [t for t in up.get("failed", []) if text(t)] if isinstance(up.get("failed"), list) else []
        state = "installing" if not installed else "running" if port and answers(port) else "stopped"
        out.append({"user": u, "home": home, "port": port, "version": text(up.get("tag")), "state": state, "mem": mem(uid),
                    "update": {"tag": text(up.get("tag")), "newest": text(up.get("newest")), "failed": failed, "error": text(up.get("error")),
                               "checked": up.get("checked") if type(up.get("checked")) in (int, float) else None}})
    return sorted(out, key=lambda h: (h["port"] is None, h["port"] or 0, h["user"]))
a = sys.argv[1:]
if a[:1] == ["pin-link"] and len(a) == 2:   # a fresh one-time link that pins the Hive app opening it (hive-pin, signed from the start step 3)
    if not os.path.isfile("/usr/local/sbin/hive-pin"): sys.exit("hive-admin: this machine has no pinner; rerun sudo ./install.sh to add it")
    os.execv(sys.executable, [sys.executable, "-I", "/usr/local/sbin/hive-pin", "link", a[1]])
if a[:1] in (["stop"], ["start"]) and len(a) == 2:   # the app's Stop and Start buttons (Many Hives step 8.3)
    verb, user = a
    h = {x["user"]: x for x in hives()}.get(user)
    if not h: sys.exit(f"hive-admin: {user} is not a Hive here")
    if h["state"] == "installing": sys.exit(f"hive-admin: {user} is still installing; wait for it to finish")
    uid = next(i for u, _, i in users() if u == user)
    run = lambda *c: subprocess.run(c, stdin=subprocess.DEVNULL).returncode == 0
    if verb == "stop": done = run("loginctl", "disable-linger", user) & run("systemctl", "stop", f"user@{uid}.service")
    else: done = run("loginctl", "enable-linger", user) and run("systemctl", "start", f"user@{uid}.service")
    if not done: sys.exit(f"hive-admin: couldn't {verb} {user}")
    print(f"{'stopped' if verb == 'stop' else 'started'} {user}"); sys.exit(0)
if a[:1] == ["open"] and len(a) == 2:   # the app's Open on another Hive's row (Many Hives step 8.6)
    user = a[1]
    h = {x["user"]: x for x in hives()}.get(user)
    if not h: sys.exit(f"hive-admin: {user} is not a Hive here")
    if h["state"] == "installing": sys.exit(f"hive-admin: {user} is still installing; wait for it to finish")
    try: r = subprocess.run(["runuser", "-l", user, "-c", "hive open --print"], stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace", timeout=240)
    except (OSError, subprocess.TimeoutExpired): r = None
    # Only a local address, and only the first: the key to that Hive goes to the app and nowhere else (no log, no other line).
    url = next((w for w in (r.stdout.split() if r else []) if re.fullmatch(r"http://(localhost|127\.0\.0\.1):\d{1,5}/\S*", w)), None)
    if not url: sys.exit(f"hive-admin: {user} didn't give its address; it may still be starting, so try again in a minute")
    print(url); sys.exit(0)
if a[:1] != ["list"] or a[1:] not in ([], ["--json"]): sys.exit("usage: hive-admin list [--json] | hive-admin stop USER | hive-admin start USER | hive-admin open USER | hive-admin pin-link USER")
hs = hives()
if a[1:] == ["--json"]: print(json.dumps({"v": 1, "hives": hs, "system": system()}, indent=1))
else:
    for h in hs: print(f"{h['user']}\t{h['port'] or '-'}\t{h['state']}\t{h['version'] or '-'}\t{h['home']}")
    if not hs: print("No Hives here.")
ADMIN
}
# Signed from the start (projects/word-shell/SIGNED-FROM-START.md, step 2). Root writes, per Hive, a pin file and a copy of the checker
# that the Hive's user can read but not change: /var/lib/hive-word/<user>/pins.json {"hive": id, "keys": {fp: {"key", "device", "revoked", "at", "by"}}}.
# The Hive id is made once and kept. The desktop app hands its public key in HIVE_APP_KEY (base64url P-256, 65 bytes), and it is pinned here,
# so the owner's first message is signed and pinned with nothing to click. A key root withdrew stays withdrawn. Prints "Hive id: <id>".
pin_app() {  # user
  python3 -I - "${HIVE_WORD_DIR:-/var/lib/hive-word}" "$1" "${HIVE_APP_KEY:-}" "$CORE/signed.py" <<'PIN'
import base64, json, os, re, secrets, sys, time
top, user, key, checker = sys.argv[1:5]
root = os.geteuid() == 0
def mine(d):   # a folder only root can change, even if something else made it first
    os.makedirs(d, mode=0o755, exist_ok=True)
    if os.path.islink(d): sys.exit(f"hive install: {d} is a link, so the Hive's pins can't go there")
    if root: os.chown(d, 0, 0)
    os.chmod(d, 0o755)
mine(top); d = os.path.join(top, user); mine(d)
def put(name, data):
    t = os.path.join(d, f".{name}.{os.getpid()}")
    with open(t, "w") as f: f.write(data)
    if root: os.chown(t, 0, 0)
    os.chmod(t, 0o644); os.replace(t, os.path.join(d, name))
f = os.path.join(d, "pins.json")
try: old = json.load(open(f)) if not os.path.islink(f) else {}
except (OSError, ValueError): old = {}
if not isinstance(old, dict): old = {}
hive = old.get("hive") if isinstance(old.get("hive"), str) and re.fullmatch(r"[a-f0-9]{32}", old["hive"]) else secrets.token_hex(16)
keys = {k: v for k, v in (old.get("keys") if isinstance(old.get("keys"), dict) else {}).items() if isinstance(v, dict)}
pinned = ""
if key:
    sys.path.insert(0, os.path.dirname(checker)); import signed
    raw = signed.unb64(key) if re.fullmatch(r"[A-Za-z0-9_-]{87}", key) else b""
    x, y = int.from_bytes(raw[1:33], "big"), int.from_bytes(raw[33:], "big")
    if len(raw) != 65 or raw[0] != 4 or not (x < signed.P and y < signed.P) or (y * y - x ** 3 - signed.A * x - signed.B) % signed.P:
        print("NOTE: the app's key isn't a P-256 public key, so it wasn't pinned; this Hive's messages show as unproved until a key is pinned")
    else:
        pinned = signed.fingerprint(key)
        keys.setdefault(pinned, {"key": key, "device": "app", "revoked": False, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "by": "install"})
put("signed.py", open(checker).read())
put("pins.json", json.dumps({"hive": hive, "keys": keys}, indent=1) + "\n")
print(f"Hive id: {hive}")
if pinned: print(f"The app's key {pinned} is pinned{' (withdrawn earlier, so it stays withdrawn)' if keys[pinned].get('revoked') else ''}.")
PIN
}
# The python3 the services run. /usr/bin/python3 wherever there is one. NixOS has none, so there it's the one on PATH, and the services are written with it.
# The path as found, not where it leads: a system upgrade moves what's behind /run/current-system/sw/bin.
PY=/usr/bin/python3
if [ ! -x "$PY" ] && p=$(command -v python3); then
  case "$p" in /*) ;; *) die "python3 is at $p, which isn't a full path; fix PATH and rerun this" ;; esac
  case "$p" in *[!A-Za-z0-9_./+-]*) die "python3 is at $p, and the service files can't hold a character in that; put it somewhere plainer" ;; esac
  PY=$p
fi
# Step 3: root's pinner (hive_pin.py), for a Hive on a server with no app beside it. One socket for every Hive here, on a port
# below 1024 the Hives' users can't bind, on 127.0.0.1 only; each Hive's web app relays the app's request to it (POST /api/pin).
pin_service() {
  local sbin="${HIVE_SBIN:-/usr/local/sbin}" units="${HIVE_UNITS:-/etc/systemd/system}"
  [ -d "${HIVE_SYSTEMD_RUN:-/run/systemd/system}" ] && command -v systemctl >/dev/null || { echo "NOTE: no systemd here, so no pin link: messages from the Hive app show as unproved until a key is pinned"; return 1; }
  [ -w "$units" ] || { echo "NOTE: $units can't be written here (NixOS keeps it read-only), so no pin link: messages from the Hive app show as unproved until a key is pinned"; return 1; }
  cp "$CORE/hive_pin.py" "$sbin/.hive-pin.$$" && chmod 755 "$sbin/.hive-pin.$$" && mv -f "$sbin/.hive-pin.$$" "$sbin/hive-pin" || return 1
  printf '%s\n' "[Unit]" "Description=The Hive's one-time pin link (hive-pin)" "[Socket]" "ListenStream=127.0.0.1:857" "Accept=yes" "MaxConnections=8" \
    "[Install]" "WantedBy=sockets.target" > "$units/hive-pin.socket" || return 1
  printf '%s\n' "[Unit]" "Description=The Hive's one-time pin link, one request" "[Service]" "ExecStart=$PY -I $sbin/hive-pin serve" \
    "StandardInput=socket" "StandardOutput=socket" "StandardError=journal" "RuntimeMaxSec=20" "NoNewPrivileges=yes" "PrivateTmp=yes" \
    "ProtectSystem=strict" "ProtectHome=yes" "ReadWritePaths=${HIVE_WORD_DIR:-/var/lib/hive-word}" > "$units/hive-pin@.service" || return 1
  systemctl daemon-reload && systemctl enable --now hive-pin.socket >/dev/null 2>&1 || { echo "NOTE: the pinner's socket didn't start (systemctl status hive-pin.socket)"; return 1; }
}
# Whether this Hive has a key root pinned that isn't withdrawn: then no link is needed.
pinned_key() { python3 -I -c 'import json,sys; k=json.load(open(sys.argv[1])).get("keys") or {}; sys.exit(0 if any(isinstance(v, dict) and not v.get("revoked") for v in k.values()) else 1)' "${HIVE_WORD_DIR:-/var/lib/hive-word}/$1/pins.json" 2>/dev/null; }
[ "${1:-}" != --port ] || { pick_port "$2" "$3"; exit; }   # the tests' way in
[ "${1:-}" != --pin-service ] || { pin_service; exit; }
[ "${1:-}" != --pin-app ] || { pin_app "$2"; exit; }
[ "${1:-}" != --admin-tool ] || { admin_tool; exit; }
# An account this install made: root writes its home's identity down here, where no user can. Whatever is in that home came after (/etc/skel, a desktop's snaps), so it's nobody's own files.
# The home's inode and birth time are in it, so an account deleted and made again under the same name doesn't count. get.sh reads it too.
MADE="${HIVE_MADE:-/var/lib/hive/made}"
home_id() { stat -c '%u:%i:%W' "$1" 2>/dev/null; }
made_here() { [ -s "$MADE/$1" ] && [ "$(cat "$MADE/$1")" = "$(home_id "$2")" ]; }
# An install stopped while it was making the account: the time is written to USER.new just before useradd, and a home born within two minutes after it is that one. The same check as in get.sh.
making_here() {
  local t b; t=$(cat "$MADE/$1.new" 2>/dev/null) && b=$(stat -c %W "$2" 2>/dev/null) || return 1
  case "$t$b" in *[!0-9]*) return 1 ;; esac
  [ "${t:-0}" -gt 0 ] && [ "$b" -ge "$t" ] && [ "$b" -le $((t + 120)) ]
}
# Whether a home ($1, of user $2) holds nothing but a Hive's own files. ~/.ssh counts even in an account made here: someone put a key in it. The same list as others_in in get.sh. core.part is a copy the root part below was stopped in.
strangers() {
  [ ! -e "$1/.ssh" ] || return 1
  made_here "$2" "$1" || making_here "$2" "$1" || [ -z "$(find "$1" -mindepth 1 -maxdepth 1 ! -name '.*' ! -name core ! -name core.part ! -name kb ! -name projects \
          ! -name run ! -name sessions ! -name board.jsonl ! -name log.jsonl ! -name reports ! -name asks.jsonl ! -name outcomes.jsonl ! -name progress.jsonl ! -name improvements.jsonl ! -name modules ! -name files ! -name settings.json ! -name memory.md ! -name 'hive-old-*' | head -3)" ]
}
if [ "$(id -u)" = 0 ]; then
  U="${1:-hive}"
  case "$U" in "" | -* | root | *[!a-z0-9_-]*) die "the user must be a plain name other than root, not $U" ;; esac
  # Before anything is written: the install as that user refuses this too, but only after Claude Code, a port and the rest are in the account.
  if id "$U" >/dev/null 2>&1 && [ ! -e "$(eval echo "~$U")/.hive-installed" ] && [ -d "$(eval echo "~$U")" ] && ! strangers "$(eval echo "~$U")" "$U"; then
    die "the account $U has files or ~/.ssh, and the Hive's agents would have full rights to them. Nothing changed.
Name an account that isn't there yet, and it's made for the Hive: sudo ./install.sh NAME"
  fi
  command -v git >/dev/null && command -v python3 >/dev/null && command -v curl >/dev/null || die "install git, python3 and curl first"
  # One install of an account at a time. What su started outlives a killed run and still holds fd 9, so a rerun waits for that too, then carries on from what it left.
  mkdir -p "$MADE" && chmod 755 "$MADE" || die "couldn't write $MADE"
  exec 9>"$MADE/$U.lock"
  if command -v flock >/dev/null; then
    # The words "Trying again in" are what makes get.sh show this line while it waits.
    flock -n 9 || { echo "An earlier run is still setting up $U. This one goes on when that ends. Trying again in a moment, for up to 15 minutes."
      flock -w "${HIVE_LOCK_WAIT:-900}" 9 || die "an earlier run of this install is still setting up $U after 15 minutes. Restart this computer, then rerun this"; }
  fi
  # A command as that user. su gives it a session of its own, where Ctrl-C or a closed window doesn't reach it. So a stopped run ends every process group but its own that holds fd 9:
  # those are what su started, also when su itself is already gone.
  SU=""
  as_user() { local r=0; su - "$U" -c "$1" <&0 & SU=$!; wait "$SU" || r=$?; SU=""; return $r; }
  group() { sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f3; }
  stopped() {
    trap '' INT TERM HUP
    local f g me; me=$(group $$)
    for f in /proc/[0-9]*/fd/9; do
      [ "$f" -ef "$MADE/$U.lock" ] || continue
      f=${f#/proc/}; g=$(group "${f%%/*}") || g=""
      [ -z "$g" ] || [ "$g" = "$me" ] || kill -TERM -- "-$g" 2>/dev/null || true
    done
    [ -z "$SU" ] || { kill -TERM "$SU" 2>/dev/null || true; wait "$SU" 2>/dev/null || true; }
    echo "Stopped. Run the same line again to carry on."; exit 130
  }
  trap stopped INT TERM HUP
  # hive-admin lists the Hives here for the app's manager: root-owned, rewritten on every run so a rerun updates it.
  mkdir -p /usr/local/sbin   # NixOS has no /usr/local
  admin_tool > /usr/local/sbin/hive-admin.$$ && chmod 755 /usr/local/sbin/hive-admin.$$ && mv -f /usr/local/sbin/hive-admin.$$ /usr/local/sbin/hive-admin || die "couldn't write /usr/local/sbin/hive-admin"
  # Before the rerun's early exit, so a rerun handed a new app key pins it too.
  pin_app "$U" || die "couldn't write the Hive's pins in /var/lib/hive-word"
  PINNER=""; pin_service && PINNER=1
  id "$U" >/dev/null 2>&1 && [ -e "$(eval echo "~$U")/.hive-installed" ] && { echo "$U already has it: sudo -iu $U, then git -C ~/core pull"; exit 0; }
  new=""
  if ! id "$U" >/dev/null 2>&1; then
    mkdir -p "$MADE" && chmod 755 "$MADE" && date +%s > "$MADE/$U.new" || echo "NOTE: couldn't write $MADE/$U.new"
    useradd -m -s "$([ -x /bin/bash ] && echo /bin/bash || command -v bash)" "$U" || { rm -f "$MADE/$U.new"; die "couldn't make the account $U"; }
    new=1
  fi
  H="$(eval echo "~$U")"
  if [ -z "$new" ] && [ -s "$MADE/$U.new" ]; then   # an earlier run was stopped while it made this account, maybe before its home was there
    [ -e "$H" ] || { mkdir "$H" && { [ ! -d /etc/skel ] || cp -a /etc/skel/. "$H/"; } && chown -R "$U:" "$H" && new=1; } || die "couldn't make $H"
    ! making_here "$U" "$H" || new=1
  fi
  # Some systems make homes readable by a group. The Hive's sign-ins are in this one.
  [ -z "$new" ] || chmod 700 "$H"
  [ -z "$new" ] || { mkdir -p "$MADE" && home_id "$H" > "$MADE/$U" && chmod 755 "$MADE" && chmod 644 "$MADE/$U"; } || echo "NOTE: couldn't write $MADE/$U"
  rm -f "$MADE/$U.new"
  # The Windows and Mac installers say so (HIVE_HOST), because inside their Linux this Hive can't tell. Only those two words are kept; the check-in reads it for the OS family.
  case "${HIVE_HOST:-}" in windows | mac) (umask 077; printf '%s\n' "$HIVE_HOST" > "$H/.hive-host"; chown "$U:" "$H/.hive-host" 2>/dev/null || true) ;; esac
  loginctl enable-linger "$U" 2>/dev/null || echo "NOTE: couldn't enable linger; the hive stops when $U logs out"
  # Copied beside it and then moved, so a copy cut short (a full disk, a closed window) isn't taken for a whole one on the rerun.
  # An unfinished install of an older release, in an account made here, takes this copy: what stopped it may be fixed in this one.
  have=1; [ -e "$H/core" ] || have=""
  if [ -n "$have" ] && made_here "$U" "$H" && v=$(git -C "$CORE" rev-parse HEAD 2>/dev/null) && [ "$(su - "$U" -c 'git -C ~/core rev-parse HEAD' 2>/dev/null)" != "$v" ]; then have=""; fi
  [ -n "$have" ] || { rm -rf "$H/core.part"; cp -a "$CORE" "$H/core.part" && chown -R "$U:" "$H/core.part" && rm -rf "$H/core" && mv "$H/core.part" "$H/core"; } || die "couldn't copy the Hive into $H (is the disk full?); rerun this"
  # Three tries, because a dropped connection is the usual reason it fails. A failed download pipes nothing into bash, which counts as success, so it's checked by looking.
  net="--connect-timeout 20 --speed-limit 1000 --speed-time 60"   # a lost connection fails a try in about a minute
  has='command -v claude >/dev/null || [ -x ~/.local/bin/claude ]'
  for i in 1 2 3; do
    as_user "$has || curl -fsSL $net https://claude.ai/install.sh | bash" || true
    as_user "$has" && break
    [ "$i" != 3 ] || die "Claude Code didn't install for $U, after three tries. Check this machine's internet connection, then rerun this"
    echo "Claude Code didn't install (try $i of 3). Trying again in $((i * i * 10))s."; sleep "${HIVE_RETRY_WAIT:-$((i * i * 10))}"
  done
  echo "Claude Code is in place. The Hive's install isn't finished yet, so keep this window open..."
  PORT=$(pick_port "$U" "$H") || die "couldn't give $U a port; rerun this"
  P="HIVE_PORT=$PORT "; [ -z "${HIVE_PLAIN:-}" ] || P="${P}HIVE_PLAIN=1 "
  case "${HIVE_SERVER:-}" in 0|1) P="${P}HIVE_SERVER=$HIVE_SERVER ";; esac
  [ "${HIVE_VOICE:-}" != 0 ] || P="${P}HIVE_VOICE=0 "   # su - clears the environment, and the Mac rig skips the voice build with this
  [ -z "${HIVE_MADE:-}" ] || P="${P}HIVE_MADE=$HIVE_MADE "   # the tests' own
  case "${HIVE_SETUP_CHECKIN:-}" in 0|1) P="${P}HIVE_SETUP_CHECKIN=$HIVE_SETUP_CHECKIN ";; esac
  as_user "$P"'PATH="$HOME/.local/bin:$PATH" XDG_RUNTIME_DIR=/run/user/$(id -u) ~/core/install.sh' \
    || die "the install as $U failed; fix the error above and rerun this"
  [ -n "${HIVE_PLAIN:-}" ] || { echo; echo "To print that address again:  sudo -iu $U hive web"; }
  # No app handed a key (a Hive on a server): root prints the app's one-time link itself, so its token never passes the Hive's user.
  # Not with HIVE_PLAIN, whose output goes to a log; the app and the Mac and Windows installers hand the key instead.
  if [ -z "${HIVE_PLAIN:-}" ] && [ -n "$PINNER" ] && ! pinned_key "$U" && link=$(/usr/local/sbin/hive-pin link "$U"); then
    echo; echo "In the Hive app, Add a Hive and paste this, so the messages you send are signed as yours (works once, within 24 hours; keep it to yourself):"
    echo "  $link"; echo "A new one: sudo hive-admin pin-link $U"
  fi
  exit 0
fi
for a in "$@"; do case "$a" in
  --no-service) SERVICE=0 ;;
  *) die "unknown option $a" ;;
esac; done

[ "$CORE" = "$HOME/core" ] || die "clone it to ~/core (it is at $CORE)"
# A Hive in a folder of someone's account: its sign-ins go in here. v2.3.0 left the folder open to other users, and every update runs this.
[ ! -e "$HOME/.hive-account" ] || chmod 700 "$HOME"
[ "$(uname -s)" = Linux ] || die "Linux only: the starter reads /proc and runs under systemd"
for t in python3 git claude; do command -v "$t" >/dev/null || { echo "hive install: $t not found on PATH" >&2; exit 75; }; done  # 75: the machine, not the release (update.py tries again)

# A Hive in a folder inside someone's account. Its git repo is its own, whatever the home above it is in.
ACCOUNT=""
if [ -e "$HOME/.hive-account" ]; then
  ACCOUNT=$(cat "$HOME/.hive-account")
  case "$HOME" in *[!A-Za-z0-9_./-]*) die "$HOME has a character the service files can't hold; pick another folder" ;; esac
  case "$ACCOUNT" in /*) ;; *) die "$HOME/.hive-account doesn't hold a home folder" ;; esac
  if [ ! -e "$HOME/.git" ]; then
    [ -z "$(git -C "$ACCOUNT" rev-parse --show-toplevel 2>/dev/null)" ] || echo "NOTE: $ACCOUNT is in a git repo. $HOME has its own, so tell that repo to ignore this folder."
    touch "$HOME/.hive-home"; git -C "$HOME" init -q
  fi
  touch "$HOME/.hive-home"
  # The service manager only reads the account's units, so that's where this folder's go too.
  mkdir -p "$ACCOUNT/.config/systemd/user" "$HOME/.config"
  [ -L "$HOME/.config/systemd" ] || ln -s "$ACCOUNT/.config/systemd" "$HOME/.config/systemd"
fi

# Agents run with bypassed permissions and everything this account can reach, so insist on a spare account.
# Once installed, the files here are the Hive's own work, and an update has to get past this.
if [ ! -e "$HOME/.hive-installed" ]; then
  strangers "$HOME" "$(id -un)" || die "this account has files or ~/.ssh, and its agents would have full rights to them.
Use a new user (sudo ./install.sh), or install in a folder of this account with the --this-account line on the Hive's site."
fi
top=$(git -C "$HOME" rev-parse --show-toplevel 2>/dev/null || true)
[ -z "$top" ] || [ "$top" = "$HOME" ] && [ ! -e "$HOME/.git" ] || [ -e "$HOME/.hive-home" ] \
  || die "$HOME is already in a git repo ($top); the backup would commit into it"

mkdir -p "$HOME/.local/bin" "$HOME/kb" "$HOME/projects" "$HOME/.config/systemd/user"
ln -sf "$CORE/hive" "$HOME/.local/bin/hive"
ln -sf "$CORE/kb.py" "$HOME/.local/bin/kb"   # an agent's opening message tells it to run `kb find`; without the link 57 of 60 fresh test boxes answered "kb: command not found" (2026-12-23)
# Inside an account, its own command has to give the Hive its own home. Someone's other program called this stays.
if [ -n "$ACCOUNT" ]; then
  W="$ACCOUNT/.local/bin/hive"; mkdir -p "$ACCOUNT/.local/bin"
  if [ -e "$W" ] && ! grep -qs '^# made by the Hive install' "$W"; then
    echo "NOTE: $W is something else, so I left it. The command for this Hive is $HOME/.local/bin/hive-account"; W="$HOME/.local/bin/hive-account"
  fi
  cat > "$W" <<WRAP
#!/bin/sh
# made by the Hive install: runs the Hive in $HOME with that folder as its home
unset XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_STATE_HOME CLAUDE_CONFIG_DIR
HOME='$HOME' PATH='$HOME/.local/bin':"\$PATH" exec '$CORE/hive' "\$@"
WRAP
  chmod +x "$W"
  case ":$PATH:" in *":$ACCOUNT/.local/bin:"*) ;; *) grep -qs '.local/bin' "$ACCOUNT/.profile" || echo "NOTE: $ACCOUNT/.local/bin may not be on your PATH. The command is $W" ;; esac
fi
# A login bash reads only the first of these it finds (Fedora and RHEL make ~/.bash_profile, so ~/.profile would be skipped)
for PROFILE in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do [ -e "$PROFILE" ] && break; done
# ~/.local/bin may not be on PATH in a fresh login shell
grep -qs '.local/bin' "$PROFILE" || echo 'PATH="$HOME/.local/bin:$PATH"' >> "$PROFILE"
# sudo -iu and su - don't set this, and systemctl --user needs it
grep -qs 'XDG_RUNTIME_DIR' "$PROFILE" || echo 'export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"' >> "$PROFILE"

# Backup: the starter commits ~ every few minutes. Only the board, log and notes; core is its own repo.
[ -e "$HOME/.gitignore" ] || printf '/*\n!/.gitignore\n!/board.jsonl\n!/log.jsonl\n!/kb/\n' > "$HOME/.gitignore"
touch "$HOME/.hive-home"  # this home's repo is ours, so a rerun after a failure can carry on; before the repo, so a stop between the two leaves none that looks like someone else's
[ -e "$HOME/.git" ] && [ -e "$HOME/.hive-installed" ] || git -C "$HOME" init -q   # over one that a stop left half made too; it changes nothing in a whole one
git -C "$HOME" config user.name >/dev/null  || git -C "$HOME" config user.name hive
git -C "$HOME" config user.email >/dev/null || git -C "$HOME" config user.email hive@localhost
git config --global user.name >/dev/null  || git config --global user.name hive
git config --global user.email >/dev/null || git config --global user.email hive@localhost

# Codex, so the app can sign in to either Claude or Codex (or both). OpenAI's single-file build: no Node. Every update puts it back if
# it's gone. Not fatal: without it the Hive runs on Claude, and the app says how to add it.
NET="--connect-timeout 20 --speed-limit 1000 --speed-time 60"   # a lost connection fails a try in about a minute, not in 5
codex_get() {
  case "$(uname -m)" in x86_64 | amd64) a=x86_64 ;; aarch64 | arm64) a=aarch64 ;; *) return 1 ;; esac
  u="${HIVE_CODEX_URL:-https://github.com/openai/codex/releases/latest/download/codex-$a-unknown-linux-musl.tar.gz}"
  d="$HOME/.local/bin/.codex.part"; rm -rf "$d"; mkdir -p "$d"
  curl -fsSL $NET --retry 2 -o "$d/c.tgz" "$u" && tar -xzf "$d/c.tgz" -C "$d" && [ -f "$d/codex-$a-unknown-linux-musl" ] \
    && chmod 755 "$d/codex-$a-unknown-linux-musl" && "$d/codex-$a-unknown-linux-musl" --version >/dev/null 2>&1 \
    && mv -f "$d/codex-$a-unknown-linux-musl" "$HOME/.local/bin/codex" && rm -f "$HOME/.local/bin/codex-code-mode-host"; r=$?   # that one matched the old codex; it comes again below
  rm -rf "$d"; return $r
}
if [ "${HIVE_CODEX:-1}" != 0 ] && ! command -v codex >/dev/null && [ ! -x "$HOME/.local/bin/codex" ]; then
  echo "Installing Codex..."
  ok=""; for i in 1 2 3; do
    codex_get && { ok=1; break; }
    [ "$i" = 3 ] || { echo "Codex didn't install (try $i of 3). Trying again in $((i * 10))s."; sleep "${HIVE_RETRY_WAIT:-$((i * 10))}"; }
  done
  [ -n "$ok" ] || echo "NOTE: Codex didn't install, so for now the Hive runs on Claude. The next update tries again, or the app shows how to add it."
fi

# Codex (0.180 for one) runs every command through a second program beside it. Without that one an agent on ChatGPT starts, can't run
# anything, and stops (E451, 2026-12-24). It comes from the same release as the codex that is here, so a Hive installed earlier gets its match on
# its next update. Only for the copy put here above: an npm install brings its own. A release without the file doesn't need it.
codex_host_get() {
  case "$(uname -m)" in x86_64 | amd64) a=x86_64 ;; aarch64 | arm64) a=aarch64 ;; *) return 1 ;; esac
  v="$("$HOME/.local/bin/codex" --version 2>/dev/null | sed -n 's/^codex-cli \([0-9][0-9A-Za-z.-]*\)$/\1/p')"; [ -n "$v" ] || return 1
  n="codex-code-mode-host-$a-unknown-linux-musl"; d="$HOME/.local/bin/.codex-host.part"; rm -rf "$d"; mkdir -p "$d"
  code="$(curl -sSL $NET --retry 2 -o "$d/c.tgz" -w '%{http_code}' "${HIVE_CODEX_HOST_URL:-https://github.com/openai/codex/releases/download/rust-v$v/$n.tar.gz}")"; r=$?
  if [ "$code" = 404 ]; then rm -rf "$d"; return 0; fi
  [ "$r" = 0 ] && tar -xzf "$d/c.tgz" -C "$d" && [ -f "$d/$n" ] && chmod 755 "$d/$n" && mv -f "$d/$n" "$HOME/.local/bin/codex-code-mode-host"; r=$?
  rm -rf "$d"; return $r
}
if [ "${HIVE_CODEX:-1}" != 0 ] && [ -f "$HOME/.local/bin/codex" ] && [ ! -L "$HOME/.local/bin/codex" ] && [ ! -x "$HOME/.local/bin/codex-code-mode-host" ]; then
  codex_host_get 2>/dev/null || { sleep "${HIVE_RETRY_WAIT:-10}"; codex_host_get; } || echo "NOTE: part of Codex didn't install, so agents on ChatGPT can't work yet. The next update tries again."
fi

# The web app is the bundled dash. It's copied fresh, so rerunning this after a pull updates it; the secret stays.
rm -rf "$HOME/modules/dash" "$HOME/modules/report" "$HOME/modules/providers"
for m in dash report providers; do "$CORE/hive" module add "$m" >/dev/null; done
# The research tools come with a Hive, once: someone who removes them keeps them removed, and a failure here doesn't stop the install. They use the network only when an agent runs them.
if [ ! -e "$HOME/.hive-research-added" ]; then
  if [ -d "$HOME/modules/research" ] || "$CORE/hive" module add research >/dev/null; then touch "$HOME/.hive-research-added"
  else echo "NOTE: the research module didn't install. Try again with: hive module add research."; fi
fi
# A first install on a server gets the server module. It holds no root, opens nothing and starts nothing until someone asks. HIVE_SERVER=0 or 1 overrides the guess.
if [ ! -e "$HOME/.hive-installed" ] && [ ! -e "$HOME/.hive-account" ] && [ ! -d "$HOME/modules/server" ] && [ "$(uname -s)" = Linux ] && ! grep -qi microsoft /proc/version 2>/dev/null \
  && { [ "${HIVE_SERVER:-}" = 1 ] || { [ "${HIVE_SERVER:-}" != 0 ] && [ ! -e /etc/systemd/system/display-manager.service ]; }; }; then
  if "$CORE/hive" module add server >/dev/null; then echo "NOTE: This looks like a server, so the server module is in. Run: server check. To remove it: hive module remove server."
  else echo "NOTE: the server module didn't install. Try again with: hive module add server."; fi
fi
# It can print the address, which is the key, and with HIVE_PLAIN what this prints goes to a log.
if [ -n "${HIVE_PLAIN:-}" ]; then "$CORE/hive" web --setup >/dev/null; else "$CORE/hive" web --setup; fi

# A new Hive gets the setup walkthrough and the sandbox. Only here: no file means an install from before these, which carries on as it was.
if [ ! -e "$HOME/.hive-installed" ] && [ ! -e "$HOME/settings.json" ]; then
  # "Boxed since install" (core/shoplock.py): every agent of this Hive has been in the sandbox. Not where agents ran before: a Hive whose files are still
  # here, an old one (v0.x), which had this account to itself, or one removed from this account that remove.sh couldn't call always boxed. Nothing else
  # writes it, and without it there's no factory sign-in. clear-before-bare: going bare has things to delete first, whatever ran here before.
  ran=""; for x in "$HOME/.hive/starter.json" "$HOME/.config/hive/workspace" "$HOME"/hive-old-* ${ACCOUNT:+"$ACCOUNT/.config/hive/workspace" "$ACCOUNT"/hive-old-* "$ACCOUNT/.hive-ran-unboxed"}; do [ ! -e "$x" ] && [ ! -L "$x" ] || ran=1; done
  [ -z "$ACCOUNT" ] || for x in "$ACCOUNT"/hive-kept-* "$(dirname "$HOME")"/hive-kept-*; do [ ! -d "$x" ] || [ -e "$x/.always-boxed" ] || ran=1; done
  (umask 077; mkdir -p "$HOME/.hive"; date -u +%FT%TZ > "$HOME/.hive/clear-before-bare"; [ -n "$ran" ] || cp "$HOME/.hive/clear-before-bare" "$HOME/.hive/boxed-since-install")
  (umask 077; printf '{"power":3,"sandbox":"on","share":{"failures":true,"usage":false},"share_defaults":1,"setup_done":false}\n' > "$HOME/settings.json.part" && mv "$HOME/settings.json.part" "$HOME/settings.json")   # last: with it there, a rerun skips all of this
fi
# The release this is, for a first install of one: `hive update` would write it 5 minutes later, and until then the app said reports go nowhere while the person chose
# what to send. Only a commit with a release's tag on it: any other copy stays without a version, and sends nothing.
tag=$(git -C "$CORE" tag --points-at HEAD 2>/dev/null | grep -E '^v2(\.[0-9]+){2}$' | sort -V | tail -n 1 || true)
if [ -n "$tag" ] && [ ! -e "$HOME/.hive-installed" ] && [ ! -e "$HOME/.hive/update.json" ]; then
  mkdir -p "$HOME/.hive"; printf '{"tag": "%s"}\n' "$tag" > "$HOME/.hive/update.json.part" && mv "$HOME/.hive/update.json.part" "$HOME/.hive/update.json"
fi
# The setup check-in (projects/hive-app/SETUP-STARTED.md): the app's first-screen box comes as HIVE_SETUP_CHECKIN=1 or 0, on a fresh install or a Repair
# before Finish. Unset (a terminal install, which never showed the box) writes nothing, and absent means off.
case "${HIVE_SETUP_CHECKIN:-}" in 0|1) [ ! -e "$HOME/settings.json" ] || python3 -c 'import json, os, sys
f, on = sys.argv[1], sys.argv[2] == "1"
v = json.load(open(f))
if isinstance(v, dict) and v.get("setup_done") is False:
    v["setup_checkin"] = on
    if on and v.get("setup_seen") not in ("installed", "account", "signin", "share", "power", "finish"): v["setup_seen"] = "installed"
    if not on: v.pop("setup_seen", None)
    t = f + ".part"; fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600); os.write(fd, (json.dumps(v) + "\n").encode()); os.close(fd); os.replace(t, f)' "$HOME/settings.json" "$HIVE_SETUP_CHECKIN" || true ;; esac
# Every Hive takes each release as soon as it's out (the person, post 11081812ac64). New installs used to be written "update_pace": "daily" here; that goes, unless
# someone picked it in Settings, which also saves "update_pace_chosen".
python3 -c 'import json, sys
c = json.load(open(sys.argv[1]))
if c.get("update_pace") == "daily" and not c.get("update_pace_chosen"): del c["update_pace"]; open(sys.argv[1], "w").write(json.dumps(c, indent=2) + "\n")' "$CORE/config.json" || true

if [ -z "${HIVE_PLAIN:-}" ] && [ ! -s "$HOME/.claude/.credentials.json" ] && [ -z "${ANTHROPIC_API_KEY:-}" ]; then
  echo "NOTE: no Claude login yet. The web app walks you through it."
fi

if [ "$SERVICE" = 1 ]; then
  command -v systemctl >/dev/null || die "no systemctl; rerun with --no-service and run: python3 ~/core/starter.py"
  export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
  U="$HOME/.config/systemd/user"
  # %h is always the account's home. In a folder inside it, a unit gets written out with that folder instead, each time this runs.
  # So is one on a machine with no /usr/bin/python3, with the python3 this found. The first line is how `hive module remove` knows it as the Hive's (module_stop_units).
  UPATH=/usr/local/bin:/usr/bin:/bin; [ "$PY" = /usr/bin/python3 ] || UPATH="$UPATH:$(dirname "$PY")"
  place() {
    if [ -z "$ACCOUNT" ] && [ "$PY" = /usr/bin/python3 ]; then ln -sf "$1" "$U/$2"; return; fi
    rm -f "$U/$2"   # it may be a link into core, and writing would go through it
    { [ "$PY" = /usr/bin/python3 ] || echo "# written out by the Hive install"; sed ${ACCOUNT:+-e "s|%h|$HOME|g"} -e "s|/usr/bin/python3|$PY|g" "$1"; } > "$U/$2"
  }
  # The service's PATH must find claude wherever it was installed (nvm, npm prefix, ...).
  local_conf() {
    if [ -n "$ACCOUNT" ]; then
      printf '[Service]\nEnvironment=PATH=%s:%s/.local/bin:%s\nEnvironment=HOME=%s\nUnsetEnvironment=XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_STATE_HOME CLAUDE_CONFIG_DIR\nEnvironmentFile=-%s/.config/hive/env\n' \
        "$(dirname "$(command -v claude)")" "$HOME" "$UPATH" "$HOME" "$HOME"
    else
      printf '[Service]\nEnvironment=PATH=%s:%%h/.local/bin:%s\nEnvironmentFile=-%%h/.config/hive/env\n' "$(dirname "$(command -v claude)")" "$UPATH"
    fi
  }
  # Turns on a timer, but not one someone switched off since we did (systemctl --user disable --now NAME): every update runs this file, and each one used to bring it back.
  # hive-timers-on lists the ones we turned on. It sits beside the links that keep them on, so a home copied without those links doesn't come up with every timer off.
  [ -e "$HOME/.hive-installed" ] || rm -f "$U/hive-timers-on"
  timer_on() {
    if grep -qxF "$1" "$U/hive-timers-on" 2>/dev/null; then
      case "$(systemctl --user is-enabled "$1" 2>/dev/null || true)" in linked|disabled) return 0 ;; esac   # `place` just put its file back, so it's never not-found here
    fi
    systemctl --user enable --now "$1"
    grep -qxF "$1" "$U/hive-timers-on" 2>/dev/null || echo "$1" >> "$U/hive-timers-on"
  }
  place "$CORE/hive-starter.service" hive-starter.service
  mkdir -p "$U/hive-starter.service.d"
  local_conf > "$U/hive-starter.service.d/local.conf"
  [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" = yes ] || loginctl enable-linger "$(id -un)" 2>/dev/null \
    || echo "NOTE: the Hive stops when you log out until an admin runs: sudo loginctl enable-linger $(id -un)"
  for _ in 1 2 3 4 5 6 7 8 9 10; do systemctl --user show-environment >/dev/null 2>&1 && break; sleep 1; done  # the user manager starts after linger, not with it; the bus socket alone needs dbus-user-session
  systemctl --user daemon-reload
  [ -e "$HOME/.hive-installed" ] || systemctl --user try-restart hive-starter || true   # one a stopped install started may run an older copy
  systemctl --user enable --now hive-starter
  place "$HOME/modules/dash/hive-dash.service" hive-dash.service
  mkdir -p "$U/hive-dash.service.d"
  local_conf > "$U/hive-dash.service.d/local.conf"
  systemctl --user daemon-reload
  systemctl --user enable hive-dash
  systemctl --user reset-failed hive-dash 2>/dev/null || true  # a crash loop's start limit would refuse this restart
  systemctl --user restart hive-dash
  # Updates from the releases; "auto_update": false in config.json stops them.
  mkdir -p "$U/hive-update.service.d"; cp "$U/hive-dash.service.d/local.conf" "$U/hive-update.service.d/local.conf"
  place "$CORE/hive-update.service" hive-update.service; place "$CORE/hive-update.timer" hive-update.timer
  systemctl --user daemon-reload
  timer_on hive-update.timer
  # The scoreboard: every 6 h, the hive's numbers against the day before (hive progress, no model), then told.py's labels for new sentences in what agents are told (Sonnet).
  mkdir -p "$U/hive-progress.service.d"; cp "$U/hive-dash.service.d/local.conf" "$U/hive-progress.service.d/local.conf"
  place "$CORE/hive-progress.service" hive-progress.service; place "$CORE/hive-progress.timer" hive-progress.timer
  systemctl --user daemon-reload
  timer_on hive-progress.timer
  # The asks register: hourly, the person's new posts become asks in ~/asks.jsonl and delivered ones get marked (hive asks; one or two Sonnet calls), and each new post is read for a fault they ran into (noticed.py; one call a post).
  mkdir -p "$U/hive-asks.service.d"; cp "$U/hive-dash.service.d/local.conf" "$U/hive-asks.service.d/local.conf"
  place "$CORE/hive-asks.service" hive-asks.service; place "$CORE/hive-asks.timer" hive-asks.timer
  systemctl --user daemon-reload
  timer_on hive-asks.timer
  # Outcomes: hourly, each run that ended gets a grade on whether it did what its waking post asked (hive outcomes; a Sonnet call or three).
  mkdir -p "$U/hive-outcomes.service.d"; cp "$U/hive-dash.service.d/local.conf" "$U/hive-outcomes.service.d/local.conf"
  place "$CORE/hive-outcomes.service" hive-outcomes.service; place "$CORE/hive-outcomes.timer" hive-outcomes.timer
  systemctl --user daemon-reload
  timer_on hive-outcomes.timer
  # Reminders: once a minute, posts what is due from `hive remind` (no model, no port). The one ticker agents use instead of writing their own timers.
  mkdir -p "$U/hive-remind.service.d"; cp "$U/hive-dash.service.d/local.conf" "$U/hive-remind.service.d/local.conf"
  place "$CORE/hive-remind.service" hive-remind.service; place "$CORE/hive-remind.timer" hive-remind.timer
  systemctl --user daemon-reload
  timer_on hive-remind.timer
  # Reports and the daily check-in: every 6h; a no-op until setup is done, while "share" in settings.json is off, or with no endpoint.
  mkdir -p "$U/hive-report.service.d"; cp "$U/hive-dash.service.d/local.conf" "$U/hive-report.service.d/local.conf"
  place "$HOME/modules/report/hive-report.service" hive-report.service; place "$HOME/modules/report/hive-report.timer" hive-report.timer
  systemctl --user daemon-reload
  timer_on hive-report.timer
fi
# Voice calls and memos come with a new Hive (Linux, first install only), built in the background once the app is up: CPU by default, the NVIDIA GPU where there is one.
# Never fatal and never waited on. Too little disk or memory, HIVE_VOICE=0, or a Hive in a folder of someone's account (the multi-GB build is theirs to ask for), skips it; ~/.hive-voice-added makes a later removal stick. The Call button shows once it is built.
# Settings > This device > Voice calls tells the person where it stands (modules/dash voice_view, projects/everyday/VOICE.md): a skip leaves its reason in ~/.hive/voice-skipped,
# and the build leaves voice-setup.pid while it runs and voice-setup.rc (its exit code) when it ends. HIVE_VOICE=test with HIVE_VOICE_CMD runs the block without a service
# and with that command in place of the real setup (the everyday harness: no download, no unit).
# 3>&-: get.sh's fd 3 is the terminal or, inside a Mac or Windows VM, the session's output, and a build holding it keeps that session open until it ends (the Mac rig's hang, 2026-11-18).
# A build cut off partway (a pid, no exit code, nothing running) starts again: here in an install that never finished, and in a finished one when the app starts (dash.py voice_resume).
vskip=""
voice_runs() { local p; p=$(cat "$HOME/.hive/voice-setup.pid" 2>/dev/null) && [ -n "$p" ] && grep -qs voice-setup "/proc/$p/cmdline"; }   # the name too: after a restart another program can have the number
if [ -e "$HOME/.hive-installed" ] || { [ -e "$HOME/.hive-voice-added" ] && { [ -e "$HOME/.hive/voice-setup.rc" ] || [ ! -d "$HOME/modules/phone" ] || voice_runs; }; }; then vskip=-   # not a first install, or one stopped after its build ended, or while it still runs: nothing to say here
elif [ -e "$HOME/.hive-account" ]; then vskip=own-account
elif [ "${HIVE_VOICE:-1}" = 0 ]; then vskip=off
elif [ "$(uname -s)" != Linux ]; then vskip=not-linux
elif grep -qi microsoft /proc/version 2>/dev/null; then vskip=wsl
elif [ "$SERVICE" != 1 ] && [ "${HIVE_VOICE:-1}" != test ]; then vskip=no-service
fi
if [ -z "$vskip" ]; then
  if command -v nvidia-smi >/dev/null && timeout 10 nvidia-smi -L >/dev/null 2>&1; then need_gb=9; else need_gb=4; fi
  free_gb=$(df -Pk "$HOME" | awk 'NR==2{print int($4/1048576)}'); mem_gb=$(awk '/MemTotal/{print int($2/1048576)}' /proc/meminfo)
  if [ "${free_gb:-0}" -lt "$need_gb" ] || [ "${mem_gb:-0}" -lt 3 ]; then
    vskip="small $need_gb ${free_gb:-?} ${mem_gb:-?}"
    echo "NOTE: skipping voice calls: they need ${need_gb} GB of free disk and 3 GB of memory (this has ${free_gb:-?} GB and ${mem_gb:-?} GB). Turn them on later: hive module add phone && phone setup."
  elif "$CORE/hive" module add phone >/dev/null && "$CORE/hive" module add voice >/dev/null; then
    touch "$HOME/.hive-voice-added"; mkdir -p "$HOME/.hive"; rm -f "$HOME/.hive/voice-skipped" "$HOME/.hive/voice-setup.rc"
    vcmd='phone setup; p=$?; voice setup; v=$?; [ $p = 0 ] && exit $v; exit $p'
    [ "${HIVE_VOICE:-1}" = test ] && [ -n "${HIVE_VOICE_CMD:-}" ] && vcmd=$HIVE_VOICE_CMD
    ( export PATH="$HOME/.local/bin:$PATH" VCMD="$vcmd"; nohup setsid sh -c 'echo $$ >"$HOME/.hive/voice-setup.pid"; sh -c "$VCMD"; echo $? >"$HOME/.hive/voice-setup.rc"' >"$HOME/.hive/voice-setup.log" 2>&1 </dev/null 3>&- 9>&- & )
    echo "NOTE: voice calls are installing in the background (a few minutes; log: ~/.hive/voice-setup.log). Remove: hive module remove phone voice."
    command -v ffmpeg >/dev/null || echo "NOTE: voice memos need ffmpeg, which isn't here: install it, then run: voice setup."
  else vskip=failed-add; echo "NOTE: the voice modules didn't install. Try again with: hive module add phone && phone setup."; fi
fi
case "$vskip" in ""|-) ;; *) mkdir -p "$HOME/.hive" && echo "$vskip" >"$HOME/.hive/voice-skipped" ;; esac
# Everything above goes to the disk before the mark does. Linux keeps new files in memory for up to half a minute, and a machine that died in that time came back
# with empty files, once without its web app (2 of 2 Macs, 2027-01-01). Only this home's disk, a minute at most, never fatal: a Mac's own sync has no -f.
timeout 60 sync -f "$HOME" 2>/dev/null || true
touch "$HOME/.hive-installed"  # only now: a failure above can be rerun
# Tell the makers the install finished, only with the box ticked (report.py checks setup_checkin itself). Never fatal or long.
[ "${HIVE_SETUP_CHECKIN:-}" != 1 ] || [ ! -e "$HOME/modules/report/report.py" ] || timeout 30 python3 -I "$HOME/modules/report/report.py" send-setup >/dev/null 2>&1 </dev/null || true

# get.sh is around this, and says all of this itself.
[ -z "${HIVE_PLAIN:-}" ] || exit 0

# Whether the sandbox works here, in plain words. Never fails the install: the app asks what to do when it doesn't.
[ ! -e "$HOME/settings.json" ] || "$CORE/hive" sandbox check || true

cat <<MSG

The Hive is installed. Open this address in a browser on this machine, and it takes you from there:
  $("$CORE/hive" web 2>/dev/null)
It's the key to this hive, so keep it to yourself. Run hive web to see it again.
On another machine: ssh -L PORT:127.0.0.1:PORT this-machine, with the port from that address, then open it there.
If you'd rather stay in a terminal: hive setup asks the same three steps, then hive
Code, issues and updates: https://github.com/ihsan-sa/hive (a star there helps others find it).
MSG
[ "$SERVICE" = 1 ] || echo "You chose no service, so start the app and the hive yourself: python3 ~/modules/dash/dash.py serve   and   python3 ~/core/starter.py"
