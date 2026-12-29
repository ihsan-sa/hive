"""One cart run: the factory's cart filled from the package the owner pressed on (goal-to-board G10a, part C of its plan). The app starts it, no agent can: a box sees
neither this account's files nor ~/.hive/carts. It never pays: modules/jlc-cart/cart_fill.mjs drives a browser that can only send the requests on a list, and none of those opens checkout.

    python3 -I cartrun.py ORDER_ID SHA256     prints the result as one line of JSON, the same as in carts/ID/run.json

Before the browser starts, with the shop's lock and the order's own both held: cart-fill is on, a sign-in is allowed here, the card still waits and is still its maker's, and the
files are the very ones SHA names. They are run from a copy made of the bytes that were hashed. A Chrome this Hive fetched itself (shopchrome.py) is hashed too. The card is asked about once more right before the save.
`unchecked`, with "filled": the parts nobody could compare, because the BOM gives no factory number for them, each row with the number the factory chose (null: it showed none or several).
`unseen`, with "filled": the choices that were made on the factory's form but that its cart doesn't show, so nobody read them back (from the order, not from the page).
The result holds only numbers, designators from the BOM and words from fixed lists, never what a page said; `step` and the page pictures are for the owner. `maybe`: it can be in the cart although the run failed.
carts/ID/run/ keeps each run's log and pictures for 7 days. run.json that says "running" while nobody holds the order's lock is a run that was cut off;
it says `maybe` too once the save was allowed. After a run that filled the cart, or may have, a failed one says `maybe` as well unless it saw the cart without this order."""
import json, os, re, secrets, shutil, signal, subprocess, sys, threading, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cartpack, shopchrome, shoplock

FILL = cartpack.HOME / "modules" / "jlc-cart" / "cart_fill.mjs"
KEEP_S, RUN_S = 7 * 86400, 21 * 60      # the browser ends itself after 20 minutes
LINE = 65536      # its last line; cart_fill.mjs stops before the save when the list of parts alone is over 40000
CODES = {"off", "module", "moved", "changed", "design", "busy", "options", "list", "signed-out", "already", "upload", "board", "option", "country", "step", "dialog", "parts", "cart", "total",
         "refused", "stopped", "window", "socket", "chrome", "closed", "timeout", "error"}

def pressed(oid, sha):
    """Why this run may not go on, or "": asked at the start and again right before the save."""
    if not cartpack.on() or shoplock.may_sign_in(): return "off"
    try: p = json.loads((cartpack.CARTS / oid / "pack" / "pack.json").read_text())
    except (OSError, ValueError): return "changed"
    if not isinstance(p, dict) or p.get("sha") != sha: return "changed"
    if cartpack.older(p): return "design"       # the board was changed after its files were packed
    c = cartpack.card_of(oid)
    return "" if cartpack.waits(c) and p.get("by") and cartpack.maker(oid) == p["by"] and re.search(r"\bjlc", str(c.get("shop")), re.I) else "moved"

def loose(v):
    """Is this a list of parts nobody compared, [{names: ["R1"], match: "C25744" or null}]? An empty one says every part was; a missing one says nothing."""
    name = lambda d: isinstance(d, str) and re.fullmatch(r"[A-Za-z0-9_$+./-]{1,24}", d)
    return isinstance(v, list) and all(isinstance(u, dict) and set(u) == {"names", "match"} and isinstance(u["names"], list) and u["names"] and all(map(name, u["names"]))
                                       and (u["match"] is None or isinstance(u["match"], str) and re.fullmatch(r"C[1-9][0-9]{0,11}", u["match"])) for u in v)

def clean(r, went):
    """The browser's last line held to a shape. WENT: it was told to save, so whatever went wrong after that, the cart may have it."""
    num = lambda v, top: type(v) in (int, float) and 0 < v <= top
    r = r if isinstance(r, dict) else {}; out = {}
    if type(r.get("layers")) is int and num(r["layers"], 64): out["layers"] = r["layers"]
    if isinstance(r.get("size"), list) and len(r["size"]) == 2 and all(num(v, 2000) for v in r["size"]): out["size"] = r["size"]
    if went and r.get("state") == "filled" and r.get("items") == 1 and num(r.get("total"), 1e6) and r.get("currency") in ("USD", "EUR", "GBP", "CAD", "AUD") and loose(r.get("unchecked")):
        return {"state": "filled", "items": 1, "total": round(r["total"], 2), "currency": r["currency"], "baking": r.get("baking") is True, "unchecked": r["unchecked"], **out}
    code = r.get("code") if r.get("code") in CODES else "error"
    if isinstance(r.get("step"), str) and re.fullmatch(r"[A-Za-z &/:]{1,60}", r["step"]): out["step"] = r["step"]
    return {"state": "signed-out" if code == "signed-out" else "failed", "code": code, **({"maybe": True, **({"baking": True} if r.get("baking") is True else {})} if went and (r.get("maybe") is True or "code" not in r) else {}), **out}

def unseen(opts): return [k for k in ("inner", "stackup", "via", "minVia", "remark", "program") if opts.get(k)]

def sweep():
    """Also called by the broker every hour, so that the pictures go after 7 days when no other cart run comes."""
    for d in cartpack.CARTS.glob("*/run/*"):
        try:
            if d.parent.is_symlink() or d.parent.parent.is_symlink(): continue
            if time.time() - d.lstat().st_mtime > KEEP_S: shutil.rmtree(d) if d.is_dir() and not d.is_symlink() else d.unlink()
        except OSError: pass

def drive(cmd, job, ask, fds, env, began=lambda pid: None, stopped=lambda: False):
    """Start the browser's script, answer its one question, return its last line. The locks go with it: they hold for as long as it lives, even if this process is killed."""
    keep = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "TMPDIR") if k in os.environ}
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="replace", env={**keep, **(env or {})}, cwd=job["dir"], pass_fds=fds, start_new_session=True)
    went = late = False; why = ""; line = ""
    def end():
        nonlocal late
        late = True; kill()
    def kill():
        try: os.killpg(p.pid, signal.SIGKILL)       # its Chrome is in the same group
        except ProcessLookupError: pass
    t = threading.Timer(RUN_S, end); t.daemon = True; t.start()
    try:
        began(p.pid)
        p.stdin.write(json.dumps(job) + "\n"); p.stdin.flush(); line = p.stdout.readline(LINE)
        if line == "READY\n":
            why = ask(); went = not why; p.stdin.write("go\n" if went else "no\n"); p.stdin.flush(); line = p.stdout.readline(LINE)
    except OSError: pass
    finally:
        t.cancel()
        try: p.wait(20)
        except subprocess.TimeoutExpired: pass
        kill(); p.wait(); p.stdout.close()
        try: p.stdin.close()
        except OSError: pass
    if late: return {"code": "timeout", "maybe": went}, went
    try: r = json.loads(line)
    except ValueError: r = {}
    if stopped() and not (isinstance(r, dict) and r.get("state") == "filled"): return {"code": "stopped", "maybe": went}, went      # the owner signs out: shoplock.sign_out() ended the browser
    if why and isinstance(r, dict): r["code"] = why        # the browser only knows it was told no
    return r, went

def run(oid, sha, cmd=None, env=None):
    """The result, a dict; also written to carts/ID/run.json unless another run has the order. CMD and ENV are for the test's stand-in shop."""
    at = lambda: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    no = lambda code: {"state": "failed", "code": code, "at": at()}
    if not re.fullmatch(r"ord_[0-9a-f]{4,20}", str(oid)) or not re.fullmatch(r"[0-9a-f]{64}", str(sha)): return no("changed")
    if not cartpack.on(): return no("off")
    if cmd is None and not FILL.is_file(): return no("module")       # no jlc-cart here, or one from before it could fill a cart
    if not (cartpack.CARTS / oid / "pack").is_dir(): return no("changed")
    had, baked = False, {}; token = secrets.token_hex(8); stopped = lambda: shoplock.stop_asked(token)
    try: shop = shoplock.take(True, 3.0)
    except (shoplock.Busy, OSError): return no("busy")
    try:
        shoplock.note(token, runner=os.getpid()); lock = cartpack.hold(oid)
        if not lock: return no("busy")
        with lock:
            base = cartpack.CARTS / oid; note = base / "run.json"
            try: old = json.loads(note.read_text())
            except (OSError, ValueError): old = {}
            had = isinstance(old, dict) and (old.get("state") == "filled" or old.get("maybe") is True)
            baked = {"baking": True} if had and old.get("baking") is True else {}       # the fee for baking isn't in the cart's total, so the card says it for as long as the order may be in there
            def told(r):       # an earlier "filled" or "maybe" stands until a run has seen the cart without this order: only then is the board uploaded
                return {**r, "maybe": True, **baked} if had and r["state"] != "filled" and "layers" not in r else r
            def save(r):
                r = told(r); t = base / "run.json.new"; t.write_text(json.dumps(r) + "\n"); os.chmod(t, 0o600); t.replace(note); return r
            sweep(); why = pressed(oid, sha); got = None if why else cartpack.read(oid, sha)
            if not got: return save(no(why or "changed"))
            opts, files = got
            if "program" in files and cmd is None and "uploadSmtPersonalFile" not in FILL.read_text(): return save(no("module"))       # a jlc-cart from before it could attach a program: never a board ordered without it
            try: facts, _ = cartpack.boxed_read(files, opts.get("dnp", ()))      # counted again: the hash names the files and the choices, not the numbers beside them
            except cartpack.Bad: return save(no("changed"))
            try: own = shopchrome.use()       # hashed now, right before it starts; None: the machine's own Chrome
            except shopchrome.Bad: return save(no("chrome"))
            for f in base.glob("run/*/*"):       # what a run that was killed left of its files; this order's lock is ours, so none is in use
                if f.suffix in (".zip", ".csv") and not f.parent.is_symlink() and not f.parent.parent.is_symlink(): f.unlink(missing_ok=True)
            if stopped(): return save(no("stopped"))
            save({"state": "running", "at": at()}); name = f"{oid}_{secrets.token_hex(3)}"; d = base / "run" / name
            made = []
            def began(pid):
                try: shoplock.note(token, runner=os.getpid(), browser=pid)
                except OSError: pass       # a full disk: a sign-out still stops it at the save
            def ask():       # on disk before the save is allowed: if this process dies after it, the card still says the cart may have it
                why = "stopped" if stopped() else pressed(oid, sha)
                if not why:
                    try: save({"state": "running", "maybe": True, "at": at()})
                    except OSError: why = "error"
                return why
            try:
                (base / "run").mkdir(mode=0o700, exist_ok=True); d.mkdir(mode=0o700)
                for f, k in ((f"{name}.zip", "gerber"), ("bom.csv", "bom"), ("cpl.csv", "cpl"), *([(cartpack.PROGRAM, "program")] if "program" in files else [])): made.append(d / f); (d / f).write_bytes(files[k])
                job = {"dir": str(d), "name": name, "options": {k: v for k, v in opts.items() if k not in cartpack.SAID}, "facts": {"layers": facts["layers"], "size": facts["size"]}, **({"program": cartpack.PROGRAM} if "program" in files else {}), **({"chrome": own} if own else {})}
                r = clean(*drive(cmd or ["node", str(FILL)], job, ask, (shop, lock.fileno()), env, began, stopped))
                if r["state"] == "filled": r["unseen"] = unseen(opts)
                elif r.get("maybe") and (d / "baking.txt").is_file(): r["baking"] = True       # a run cut off after the save has no last line to say it, but its picture of the factory's question is there
            except OSError: r = no("error")
            finally:
                for f in made:
                    try: f.unlink(missing_ok=True)
                    except OSError: pass       # the next run clears it; how this one went counts more
            r = told({**r, "at": at()})
            try: return save(r)
            except OSError: return r       # a full disk: the one who started it still hears how it went, and run.json keeps its "maybe"
    except OSError: return {**no("error"), **({"maybe": True, **baked} if had else {})}        # nothing could be written down, so no browser was started
    finally: os.close(shop)

if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit("cartrun.py ORDER_ID SHA256")
    os.umask(0o077); print(json.dumps(run(*sys.argv[1:])))
