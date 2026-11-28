#!/usr/bin/env python3
"""hive-pin: root's one-time pin link (signed from the start, step 3; projects/word-shell/SIGNED-FROM-START.md).

A Hive installed on a server has no app beside it to hand the installer a key. So root prints a link only the desktop app
opens (hive://, which a browser can't load from the Hive's own server, whose page is the agents' code), holding a one-time
token. The app sends its key with HMAC(sha256(token), key) through the Hive's web app to this pinner, which root runs on a
port below 1024 that the Hive's user can't bind. The token never reaches the Hive's user: root keeps only its sha256, in a
file only root can read, the link is in no log, and what passes through the Hive is a MAC over one key, so a relay can't
put its own key in. The first good MAC within 24 h pins the key and spends the token. The answer carries a MAC too, so
the app knows root pinned it and not a page pretending to.

  hive-pin link USER     a fresh link for USER's Hive (replacing any older one); prints it. Root only.
  hive-pin serve         one request on stdin, one answer on stdout (systemd hive-pin.socket, Accept=yes).
Request: {"hive": "<32 hex>", "key": "<base64url P-256, 65 bytes>", "mac": "<64 hex>"}.
Answer:  {"ok": true, "fp": "<20 hex>", "proof": HMAC(k, "hive-pin-v1-ok\\n" + hive + "\\n" + fp)} or {"ok": false, "why": "..."}.

Later devices (step 4): approve a new device from one already pinned, with a code compared on both screens (commit, then reveal,
as in Bluetooth numeric comparison; warden 11281552509c). Each is {"op": ..., "hive": ...} plus:
  ask        key, c = sha256("hive-approve-commit-v1\\n" + key + "\\n" + n), name   the new device B, before any r exists
  list       -                                     the open asks (with r and n once set) and the pinned keys
  challenge  fp, r (32 hex)                        the pinned device A, when its Approve card opens; set once per ask
  reveal     fp, n (32 hex)                        B, only after it has read r; must open c
  approve    key, c, r, n, at, nonce, by, s        A's signature by its pinned key `by` over "hive-approve-v1\\nhive\\nkey\\nc\\nr\\nn\\nat\\nnonce"
  revoke     fp, at, nonce, by, s                  a pinned key withdraws another: "hive-revoke-v1\\nhive\\nfp\\nat\\nnonce"
Both screens show code(hive, key, c, r, n), six digits. The device name is the asker's word, never checked: the code is what counts.
Standard library only, one file; installed root-owned at /usr/local/sbin/hive-pin.
"""
import fcntl, hashlib, hmac, json, os, re, secrets, stat, sys, time

TOP = os.environ.get("HIVE_WORD_DIR", "/var/lib/hive-word")
PORT = 857
TTL = 24 * 3600
TRIES = 50     # wrong MACs before a link is spent anyway: a token can't be guessed, but nothing needs to keep trying
TAG, OK_TAG = "hive-pin-v1", "hive-pin-v1-ok"
ROOT = os.geteuid() == 0
ASKS, ASK_TTL, WINDOW = 8, 600, 300   # open asks per Hive, an ask's life, how far a signed time may be off
APPROVE, COMMIT, REVOKE = "hive-approve-v1", "hive-approve-commit-v1", "hive-revoke-v1"

# ECDSA P-256 verification, as core/signed.py has it (this file stands alone, root-owned in /usr/local/sbin)
_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff
_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
_G = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)


def _add(a, b):
    if a is None: return b
    if b is None: return a
    if a[0] == b[0]:
        if (a[1] + b[1]) % _P == 0: return None
        m = (3 * a[0] * a[0] - 3) * pow(2 * a[1], -1, _P) % _P
    else: m = (b[1] - a[1]) * pow(b[0] - a[0], -1, _P) % _P
    x = (m * m - a[0] - b[0]) % _P
    return (x, (m * (a[0] - x) - a[1]) % _P)


def _mul(k, pt=_G):
    out = None
    while k:
        if k & 1: out = _add(out, pt)
        pt = _add(pt, pt); k >>= 1
    return out


def verify(key, msg, sig):
    """key: base64url P-256 (checked on the curve by p256), sig: base64url r||s as WebCrypto and Node's ieee-p1363 give it."""
    import base64
    if not p256(key) or not re.fullmatch(r"[A-Za-z0-9_-]{86}", sig or ""): return False
    raw, sg = base64.urlsafe_b64decode(key + "="), base64.urlsafe_b64decode(sig + "==")
    q = (int.from_bytes(raw[1:33], "big"), int.from_bytes(raw[33:], "big"))
    r, s = int.from_bytes(sg[:32], "big"), int.from_bytes(sg[32:], "big")
    if not (0 < r < _N and 0 < s < _N): return False
    w = pow(s, -1, _N)
    pt = _add(_mul(int.from_bytes(hashlib.sha256(msg).digest(), "big") * w % _N), _mul(r * w % _N, q))
    return pt is not None and pt[0] % _N == r


def commit(key, n): return hashlib.sha256(f"{COMMIT}\n{key}\n{n}".encode()).hexdigest()


def code(hive, key, c, r, n):
    """The six digits both screens show; the owner compares them."""
    return "%06d" % (int(hashlib.sha256("\n".join([APPROVE, hive, key, c, r, n]).encode()).hexdigest(), 16) % 10 ** 6)


def mac(k, *parts):
    return hmac.new(k, "\n".join(parts).encode(), hashlib.sha256).hexdigest()


def owned(path, folder=False):
    """A file or folder only root can change (when run as root), and not a link."""
    try: s = os.lstat(path)
    except OSError: return False
    if stat.S_ISLNK(s.st_mode) or (stat.S_ISDIR(s.st_mode) != folder): return False
    return not ROOT or (s.st_uid == 0 and not s.st_mode & (stat.S_IWGRP | stat.S_IWOTH))


def readjson(path, cap=65536):
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode): return {}
            d = json.loads(f.read(cap))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError): return {}


def put(path, data, mode):
    t = f"{os.path.dirname(path)}/.{os.path.basename(path)}.{os.getpid()}"
    fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "w") as f: f.write(data)
    if ROOT: os.chown(t, 0, 0)
    os.chmod(t, mode); os.replace(t, path)


def folder_of(hive):
    """The Hive user's folder whose root-written pins.json holds this Hive id, or None."""
    if not re.fullmatch(r"[a-f0-9]{32}", hive or "") or not owned(TOP, True): return None
    for u in sorted(os.listdir(TOP)):
        d = os.path.join(TOP, u)
        if owned(d, True) and owned(os.path.join(d, "pins.json")) and readjson(os.path.join(d, "pins.json")).get("hive") == hive: return d
    return None


def p256(key):
    """True if key is an uncompressed P-256 public key in base64url (the app's)."""
    import base64
    if not re.fullmatch(r"[A-Za-z0-9_-]{87}", key or ""): return False
    raw = base64.urlsafe_b64decode(key + "=")
    P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff
    B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b
    x, y = int.from_bytes(raw[1:33], "big"), int.from_bytes(raw[33:], "big")
    return len(raw) == 65 and raw[0] == 4 and x < P and y < P and (y * y - x ** 3 + 3 * x - B) % P == 0


def fingerprint(key):
    import base64
    return hashlib.sha256(base64.urlsafe_b64decode(key + "=" * (-len(key) % 4))).hexdigest()[:20]


def serve(req, now=None):
    now = time.time() if now is None else now
    no = lambda why: {"ok": False, "why": why}
    if not isinstance(req, dict): return no("not a pin request")
    if "op" in req: return device(req, now)
    hive, key, m = (req.get(k) if isinstance(req.get(k), str) else "" for k in ("hive", "key", "mac"))
    if not re.fullmatch(r"[a-f0-9]{64}", m): return no("not a pin request")
    d = folder_of(hive)
    if not d: return no("no Hive here has that id")
    if not p256(key): return no("that isn't a P-256 public key")
    with open(os.path.join(d, ".pin.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        tf = os.path.join(d, "pin-token.json")
        t = readjson(tf) if owned(tf) else {}
        k = bytes.fromhex(t["k"]) if isinstance(t.get("k"), str) and re.fullmatch(r"[a-f0-9]{64}", t["k"]) else None
        until = t.get("until") if type(t.get("until")) in (int, float) else 0
        if not k: return no("no pin link is open for this Hive (sudo hive-admin pin-link USER makes one)")
        if now > until:
            os.unlink(tf); return no("that pin link has expired; sudo hive-admin pin-link USER makes a new one")
        if not hmac.compare_digest(mac(k, TAG, hive, key), m):
            tries = (t.get("tries") if type(t.get("tries")) is int else 0) + 1
            if tries >= TRIES: os.unlink(tf)
            else: put(tf, json.dumps({**t, "tries": tries}) + "\n", 0o600)
            return no("that pin link doesn't match this key")
        f = os.path.join(d, "pins.json"); pins = readjson(f)
        keys = pins.get("keys") if isinstance(pins.get("keys"), dict) else {}
        fp = fingerprint(key)
        if isinstance(keys.get(fp), dict) and keys[fp].get("revoked"): return no("this device's key was withdrawn, so it stays withdrawn")
        os.unlink(tf)   # spent before the key goes in: a crash between leaves nothing pinned and the link used, never a link that pins twice
        name = "".join(ch for ch in (req.get("name") if isinstance(req.get("name"), str) else "") if ch.isprintable())[:40]   # a label for Devices only
        keys.setdefault(fp, {"key": key, "device": "app", "name": name, "revoked": False, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)), "by": "pin-link"})
        put(f, json.dumps({**pins, "keys": keys}, indent=1) + "\n", 0o644)
        return {"ok": True, "fp": fp, "proof": mac(k, OK_TAG, hive, fp)}


def when(at):
    """A signed ISO time (the app's toISOString) as seconds, or None."""
    from datetime import datetime
    if not isinstance(at, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z", at): return None
    try: return datetime.fromisoformat(at[:-1] + "+00:00").timestamp()
    except ValueError: return None


def device(req, now):
    """Step 4's ops (see the top of this file). Everything the Hive relays is checked here; only a pinned key's signature pins or withdraws."""
    no = lambda why: {"ok": False, "why": why}
    g = lambda k, pat: req.get(k) if isinstance(req.get(k), str) and re.fullmatch(pat, req[k]) else None
    op, hive = req.get("op"), req.get("hive")
    if op not in ("ask", "list", "challenge", "reveal", "approve", "revoke"): return no("not a pin request")
    d = folder_of(hive if isinstance(hive, str) else "")
    if not d: return no("no Hive here has that id")
    with open(os.path.join(d, ".pin.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        pf, af, nf = (os.path.join(d, x) for x in ("pins.json", "pending.json", "nonces.json"))
        pins = readjson(pf); keys = pins.get("keys") if isinstance(pins.get("keys"), dict) else {}
        live = lambda fp: isinstance(keys.get(fp), dict) and not keys[fp].get("revoked") and keys[fp].get("key")
        asks = readjson(af) if owned(af) else {}
        asks = {fp: a for fp, a in asks.items() if isinstance(a, dict) and type(a.get("at")) in (int, float) and now - a["at"] < ASK_TTL}
        save = lambda: put(af, json.dumps(asks) + "\n", 0o600)

        def signed_by(msg):
            by, sig, at, nonce = req.get("by"), req.get("s"), when(req.get("at")), g("nonce", r"[A-Za-z0-9_-]{16,64}")
            if not isinstance(by, str) or not p256(by): return "the signer isn't a P-256 key"
            if not live(fingerprint(by)) or keys[fingerprint(by)]["key"] != by: return "the signer isn't a pinned device of this Hive"
            if at is None or abs(now - at) > WINDOW: return "the signed time is more than 5 min off"
            if not nonce: return "no nonce"
            if not verify(by, msg, sig): return "the signature doesn't verify"
            seen = readjson(nf) if owned(nf) else {}
            seen = {k: v for k, v in seen.items() if type(v) in (int, float) and now - v < 2 * WINDOW + 60}
            if nonce in seen: return "that nonce was used already"
            seen[nonce] = now; put(nf, json.dumps(seen) + "\n", 0o600)
            return None

        if op == "list":
            return {"ok": True, "asks": [{"fp": fp, **{k: a[k] for k in ("key", "c", "name", "r", "n") if k in a}} for fp, a in sorted(asks.items(), key=lambda x: x[1]["at"])],
                    "keys": [{"fp": fp, **{k: v.get(k) for k in ("device", "name", "revoked", "at", "by")}} for fp, v in keys.items() if isinstance(v, dict)]}
        if op == "ask":
            key, c = req.get("key"), g("c", r"[a-f0-9]{64}")
            name = req.get("name") if isinstance(req.get("name"), str) else ""
            name = "".join(ch for ch in name if ch.isprintable())[:40]
            if not isinstance(key, str) or not p256(key): return no("that isn't a P-256 public key")
            if not c: return no("an ask needs its commitment c")
            fp = fingerprint(key)
            if live(fp): return {"ok": True, "fp": fp, "pinned": True}
            if isinstance(keys.get(fp), dict): return no("this device's key was withdrawn, so it stays withdrawn")
            if fp not in asks and len(asks) >= ASKS: return no("too many devices are asking at once; sudo hive-admin pin-link USER on the server makes a link instead")
            asks[fp] = {"key": key, "c": c, "name": name, "at": now}; save()   # asking again starts over: a new c, no r, no n
            return {"ok": True, "fp": fp}
        fp = g("fp", r"[a-f0-9]{20}") if op != "approve" else (fingerprint(req["key"]) if isinstance(req.get("key"), str) and p256(req["key"]) else None)
        if op == "revoke":
            if not fp or not live(fp): return no("no pinned device has that fingerprint")
            err = signed_by("\n".join([REVOKE, hive, fp, req.get("at") or "", req.get("nonce") or ""]).encode())
            if err: return no(err)
            if sum(1 for k in keys if live(k)) <= 1: return no("that is the Hive's last pinned device; pin another first")
            keys[fp] = {**keys[fp], "revoked": True, "revoked_by": fingerprint(req["by"]), "revoked_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))}
            put(pf, json.dumps({**pins, "keys": keys}, indent=1) + "\n", 0o644)
            return {"ok": True, "fp": fp}
        a = asks.get(fp) if fp else None
        if not a: return no("no device is asking with that key (asks last 10 min)")
        if op == "challenge":
            r = g("r", r"[a-f0-9]{32}")
            if not r: return no("a challenge needs r, 32 hex")
            if "r" in a: return {"ok": a["r"] == r, **({} if a["r"] == r else {"why": "this ask already has its r; the asking device must ask again"})}
            a["r"] = r; save(); return {"ok": True}
        if op == "reveal":
            n = g("n", r"[a-f0-9]{32}")
            if "r" not in a: return no("reveal only after a pinned device has opened the card")
            if not n or commit(a["key"], n) != a["c"]: return no("that n doesn't open the commitment")
            a["n"] = n; save(); return {"ok": True}
        # approve
        key, c, r, n = req["key"], g("c", r"[a-f0-9]{64}"), g("r", r"[a-f0-9]{32}"), g("n", r"[a-f0-9]{32}")
        if not (c and r and n) or (c, r, n) != (a["c"], a.get("r"), a.get("n")) or commit(key, n) != c:
            return no("the approval doesn't name this ask's commitment, challenge and reveal")
        err = signed_by("\n".join([APPROVE, hive, key, c, r, n, req.get("at") or "", req.get("nonce") or ""]).encode())
        if err: return no(err)
        del asks[fp]; save()
        keys[fp] = {"key": key, "device": "app", "name": a.get("name", ""), "revoked": False, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)), "by": "approved:" + fingerprint(req["by"])}
        put(pf, json.dumps({**pins, "keys": keys}, indent=1) + "\n", 0o644)
        return {"ok": True, "fp": fp}


def link(user, now=None):
    """Writes a fresh token's hash for user's Hive and returns the app's link."""
    now = time.time() if now is None else now
    if not re.fullmatch(r"[a-z0-9_-]{1,32}", user) or user == "root": sys.exit(f"hive-pin: not a Hive user: {user}")
    d = os.path.join(TOP, user)
    if not owned(d, True) or not owned(os.path.join(d, "pins.json")): sys.exit(f"hive-pin: {user} has no pins from root (sudo ./install.sh {user} writes them)")
    hive = readjson(os.path.join(d, "pins.json")).get("hive", "")
    if not re.fullmatch(r"[a-f0-9]{32}", hive): sys.exit(f"hive-pin: {user}'s pins.json has no Hive id; rerun sudo ./install.sh {user}")
    home = os.environ.get("HIVE_PIN_HOME") or os.path.expanduser(f"~{user}")
    web = readjson(os.path.join(home, ".hive", "web.json"))
    port, secret = web.get("port"), web.get("secret")
    if type(port) is not int or not isinstance(secret, str) or not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", secret):
        sys.exit(f"hive-pin: {user}'s web app isn't set up yet, so there's no address to link to")
    token = secrets.token_urlsafe(32)
    with open(os.path.join(d, ".pin.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        put(os.path.join(d, "pin-token.json"), json.dumps({"k": hashlib.sha256(token.encode()).hexdigest(), "until": int(now + TTL), "made": int(now)}) + "\n", 0o600)
    return f"hive://localhost:{port}/#s={secret}&pin={token}&hive={hive}"


def main(a):
    if a[:1] == ["serve"] and len(a) == 1:
        try: req = json.loads(sys.stdin.buffer.readline(4096))
        except ValueError: req = None
        out = serve(req)
        sys.stdout.write(json.dumps(out) + "\n"); sys.stdout.flush()
        op = req.get("op", "pin") if isinstance(req, dict) else "pin"
        did = {"pin": "pinned", "approve": "pinned", "revoke": "withdrew"}.get(op, op)
        if out["ok"] and op == "list": return   # the apps poll it every few seconds: keep root's journal for what changes
        print(f"hive-pin: {did + ' ' + out.get('fp', '') if out['ok'] else op + ' refused: ' + out['why']}".rstrip(), file=sys.stderr)
    elif a[:1] == ["link"] and len(a) == 2:
        if not ROOT and not os.environ.get("HIVE_WORD_DIR"): sys.exit("hive-pin: run it as root (sudo)")
        print(link(a[1]))
    else: sys.exit("usage: hive-pin link USER | hive-pin serve")


if __name__ == "__main__": main(sys.argv[1:])
