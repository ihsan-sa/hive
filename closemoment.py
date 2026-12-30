#!/usr/bin/env python3
"""A look at an ask's closing post at the minute the ask is closed: does it say a part of the ask isn't there?

The day-after look's question (closelook.py), with the chat cut at the close. The close is in the ledger before this starts. asks.append() calls start()
for a close by an agent or by the hourly reader (`by` reconcile), never for one by the person. A process of its own does the look, two at a time.
config.json "close_moment": "note" only writes down what it found. "on" also puts the ask back, once, with whoever had it, when the look finds a part missing
or never tried: `hive asks done` waits up to 20 s to say so (heard()), and so does the agent's next stop (inbox.owns_open). It wakes nobody, and a look that
fails leaves the ask closed. A later close of that ask stands; when the look still finds a part missing then, the part becomes an item of its own (kind leftover, `of` the ask)
with whoever closed (filed()). Anything else in config.json, or nothing, and no look runs.
Rows in ~/.hive/close-moment.jsonl, one a close: `v` is the look's verdict, or "limited", "timeout" or "error" when it had none. One try, no second.
`count` prints the rows by verdict, the agents' closes and the reader's apart; `list` prints ask ids and verdicts, and who an ask went back to;
`try kNNNN ...` reads each close of those asks again and changes nothing."""
import collections, fcntl, json, os, re, shutil, subprocess, sys, time
from pathlib import Path
CORE = Path(__file__).resolve().parent
if str(CORE) not in sys.path: sys.path.insert(0, str(CORE))
# No closelook up here: start() runs inside the closing command, where it would load asks.py a second time. The look imports it.

ROWS = Path.home() / ".hive" / "close-moment.jsonl"
READER = "reconcile"
AT_ONCE = 2     # the reader can close dozens in one pass: two looks run, the rest wait their turn
TURN_S = 3600   # and one that got no turn in an hour is written down as a timeout
HEARD_S = 20    # how long the closing command waits, for all its looks together: 160 of the first 162 were over by then
RUNNING = {}    # the looks this process started: ask id -> (process, when it was closed)

def mode():
    try: m = json.loads((Path.home() / "core" / "config.json").read_text()).get("close_moment")
    except (OSError, ValueError, AttributeError): return None
    return m if m in ("note", "on") else None

def start(rec):
    """Start the look at the close in this done row, and return."""
    if not rec.get("evidence") or not mode(): return
    cmd = [sys.executable, "-I", "-B", str(CORE / "closemoment.py"), "look", json.dumps({k: rec.get(k) for k in ("id", "at", "by", "evidence")})]   # not its `why`: any account can read a command line in /proc
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC_", "CLAUDE", "HIVE_"))}   # not the closing agent's name or model: the call is the one closelook's timer makes
    run = f"/run/user/{os.getuid()}"
    if shutil.which("systemd-run") and os.path.exists(f"{run}/bus"):   # a scope of its own: when the reader's unit ends, systemd kills whatever is left in it
        cmd = ["systemd-run", "--user", "--scope", "--quiet", "--collect", *cmd]; env["XDG_RUNTIME_DIR"] = run
    RUNNING[rec["id"]] = subprocess.Popen(cmd, env=env, cwd=Path.home(), start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL), rec["at"]   # no pipe: a caller reading the close's output would wait for it

def turn(reader=False):
    """One of the two places, held for as long as the file stays open. The reader's looks share the first, so an agent never waits behind a pass of dozens. None after an hour without one."""
    end = time.monotonic() + TURN_S
    while True:
        for n in range(AT_ONCE)[:1] if reader else range(AT_ONCE)[::-1]:
            f = open(ROWS.with_suffix(f".{n}.lock"), "w")
            try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); return f
            except OSError: f.close()
        if time.monotonic() >= end: return None
        time.sleep(1)

def add(row):
    with ROWS.open("a") as f:
        if not f.tell(): os.fchmod(f.fileno(), 0o664)   # as close-look.jsonl, whatever umask the closer had
        f.write(json.dumps(row) + "\n")

def read(rec, ask=None, late=False):
    """(the ask as this close left it, who it goes back to, what the look found), or None when it isn't the person's ask or was closed on their own words."""
    import closelook as C
    A, N = C.A, C.N
    board, e, ev = A.board(), A.ledger().get(rec["id"]) or {}, re.sub(r"[\s#]", "", str(rec["evidence"]))   # the reader writes some as "#1224..."
    posts = {p["id"]: p for p in board if p.get("id")}
    if e.get("kind") != "ask" or not N.theirs(posts.get(e.get("post"))) or N.theirs(posts.get(ev)): return None
    if ev not in posts: raise LookupError("its closing post isn't on the board")
    if late: raise TimeoutError
    note = next((r.get("why") for r in A.jsonl(A.LEDGER) if (r.get("id"), r.get("at"), r.get("status")) == (rec["id"], rec["at"], "done")), None)
    e = {**e, "evidence": ev, "done_at": rec["at"], "until": N.when(rec["at"]) + 60, "note": note}
    who = next((w for w in (e.get("owner"), posts[ev].get("from")) if C.agent(w)), None)
    return e, who, C.verdict(e, posts, C.threads_of(board), ask or A.ask_model)

def filed(rec, e, who, got):
    """The number of a new item (kind leftover, with whoever closed) for the part a later close still leaves out; None when one was already filed from that post. An ask goes back
    once, so this part was only written down: by 30 December 8 of the 32 asks sent back were closed again with a part missing, and 7 of those parts were held nowhere (thread 1223224133b8)."""
    import closelook as C
    A, items = C.A, C.A.ledger()
    if not str(got.get("missing") or "").strip() or any(h.get("kind") == "leftover" and h.get("post") == e["evidence"] for h in items.values()): return None
    new = {"id": A.next_id(items), "at": A.iso(), "by": "close-moment", "post": e["evidence"], "when": rec["at"], "thread": e.get("thread"), "of": rec["id"],
           "ask": f"Left out when {rec['id']} was closed: {got['missing']}"[:300], "kind": "leftover", "status": "owned", "owner": who, "said_by": who}
    A.append_new(new); return new["id"]

def look(rec, ask=None, late=False):
    """One row for this close, none where read() has nothing to look at. With "on", an ask with a part missing or never tried is open again."""
    import closelook as C
    A, N, t, e, who = C.A, C.N, time.monotonic(), None, None
    try:
        if not (had := read(rec, ask, late)): return
        e, who, got = had
    except A.Limited as x: got = {"v": "limited", "missing": N.cut(x, 300)}
    except (subprocess.TimeoutExpired, TimeoutError): got = {"v": "timeout", "missing": "no turn in time" if late else "no answer in time"}   # never str(x): it holds the whole prompt
    except Exception as x: got = {"v": "error", "missing": N.cut(f"{type(x).__name__}: {x}", 300)}
    m, now = mode(), A.ledger().get(rec["id"]) or {}   # both read now, the model took a while: only an ask that still ends on this close goes back
    short = m == "on" and got["v"] in C.BACK and bool(who) and [now.get(k) for k in ("status", "set_at", "set_by")] == ["done", rec["at"], rec["by"]]
    back = short and not now.get("back_at_close")
    sent = {"owner": who, "sent": C.why(e, got, when="at closing")} if back else {}
    if short and not back and (part := filed(rec, e, who, got)): sent = {"owner": who, "part": part}
    add({"ask": rec["id"], "at": rec["at"], "by": rec["by"], "evidence": rec["evidence"], "v": "", "quote": "", "missing": "", **got, "secs": round(time.monotonic() - t, 1), "mode": m or "off", "back": back, **sent})
    if back: A.append(A.LEDGER, {"id": rec["id"], "at": A.iso(), "by": "close-moment", "status": "owned", "owner": who, "back_at_close": A.iso(), "why": sent["sent"]})   # after the row, so a crash here can't put it back twice

def heard(wait=HEARD_S):
    """What the looks this process started put back, for the command that closed the asks. Nothing with "note", and nothing when all of them stay closed."""
    if mode() != "on": return ""
    end, out = time.monotonic() + wait, []
    for p, _ in RUNNING.values():
        try: p and p.wait(max(0, end - time.monotonic()))
        except subprocess.TimeoutExpired: pass
    found = {(r["ask"], r["at"]): r for r in rows()}
    for k, (p, at) in RUNNING.items():
        r = found.get((k, at))
        if r and r.get("back"): out.append(f"{k} is open again, with {r['owner']}. {r['sent']}")
        elif r and r.get("part"): out.append(f"{k} stays closed, but a model reading the chat at closing still finds a part missing: {r['missing']} That part is now {r['part']}, with {r['owner']}: do it, or close {r['part']} on the post that shows where it is held.")
        elif not r and p and p.poll() is None: out.append(f"{k}: a model is still reading the closing post. If it finds a part missing, {k} opens again and your next stop says so.")
    return "\n".join(out)

def rows():
    try: return [json.loads(l) for l in ROWS.read_text().splitlines()]
    except OSError: return []

def main(a):
    if a[:1] == ["look"]:
        rec = json.loads(a[1]); place = turn(rec.get("by") == READER); look(rec, late=not place)   # `place` stays open until the look is over
    elif a[:1] == ["try"] and a[1:]:
        import closelook as C
        for r in C.A.jsonl(C.A.LEDGER):
            if r.get("id") in a[1:] and r.get("status") == "done" and r.get("evidence") and (r.get("by") == READER or C.A.AGENT_RE.match(str(r.get("by") or ""))):
                had = read(r); print(r["id"], r["at"][:16], json.dumps(had[2] if had else None), flush=True)
    elif a == ["count"]:
        for who, reader in (("agents", False), ("reader", True)):
            c = collections.Counter(r["v"] for r in rows() if (r["by"] == READER) == reader)
            print(f"{who}: {sum(c.values())} closes" + "".join(f", {v} {n}" for v, n in c.most_common()))
    elif a == ["list"]:
        for r in rows(): print(r["ask"], r["v"], *(["back to", r["owner"]] if r.get("back") else ["part", r["part"]] if r.get("part") else []))
    else: sys.exit("closemoment.py count | list | try kNNNN ...")

if __name__ == "__main__": main(sys.argv[1:])
