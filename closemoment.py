#!/usr/bin/env python3
"""A look at an ask's closing post at the minute the ask is closed: does it say a part of the ask isn't there?

The day-after look's question (closelook.py), with the chat cut at the close. It only writes down what it found: the close is in the ledger before this
starts, and stays there whatever the look says. asks.append() calls start() for a close by an agent or by the hourly reader (`by` reconcile), never for
one by the person. A process of its own does the look, two at a time, and the closing command waits for nothing.
config.json "close_moment": "note" runs it; absent or anything else does nothing.
Rows in ~/.hive/close-moment.jsonl, one a close: `v` is the look's verdict, or "limited", "timeout" or "error" when it had none. One try, no second.
`count` prints the rows by verdict, the agents' closes and the reader's apart; `list` prints ask ids and verdicts."""
import collections, fcntl, json, os, re, shutil, subprocess, sys, time
from pathlib import Path
CORE = Path(__file__).resolve().parent
if str(CORE) not in sys.path: sys.path.insert(0, str(CORE))
# No closelook up here: start() runs inside the closing command, where it would load asks.py a second time. The look imports it.

ROWS = Path.home() / ".hive" / "close-moment.jsonl"
READER = "reconcile"
AT_ONCE = 2     # the reader can close dozens in one pass: two looks run, the rest wait their turn
TURN_S = 3600   # and one that got no turn in an hour is written down as a timeout

def wanted():
    try: return json.loads((Path.home() / "core" / "config.json").read_text()).get("close_moment") == "note"
    except (OSError, ValueError, AttributeError): return False

def start(rec):
    """Start the look at the close in this done row, and return."""
    if not rec.get("evidence") or not wanted(): return
    cmd = [sys.executable, "-I", "-B", str(CORE / "closemoment.py"), "look", json.dumps({k: rec.get(k) for k in ("id", "at", "by", "evidence")})]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC_", "CLAUDE", "HIVE_"))}   # not the closing agent's name or model: the call is the one closelook's timer makes
    run = f"/run/user/{os.getuid()}"
    if shutil.which("systemd-run") and os.path.exists(f"{run}/bus"):   # a scope of its own: when the reader's unit ends, systemd kills whatever is left in it
        cmd = ["systemd-run", "--user", "--scope", "--quiet", "--collect", *cmd]; env["XDG_RUNTIME_DIR"] = run
    subprocess.Popen(cmd, env=env, cwd=Path.home(), start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)   # no pipe: a caller reading the close's output would wait for it

def turn():
    """One of the two places, held for as long as the file stays open. None after an hour without one."""
    end = time.monotonic() + TURN_S
    while True:
        for n in range(AT_ONCE):
            f = open(ROWS.with_suffix(f".{n}.lock"), "w")
            try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); return f
            except OSError: f.close()
        if time.monotonic() >= end: return None
        time.sleep(1)

def add(row):
    with ROWS.open("a") as f:
        if not f.tell(): os.fchmod(f.fileno(), 0o664)   # as close-look.jsonl, whatever umask the closer had
        f.write(json.dumps(row) + "\n")

def look(rec, ask=None, late=False):
    """One row for this close. None when the ask isn't the person's, or was closed on their own words."""
    import closelook as C
    A, N, t = C.A, C.N, time.monotonic()
    try:
        board, e, ev = A.board(), A.ledger().get(rec["id"]) or {}, re.sub(r"[\s#]", "", str(rec["evidence"]))   # the reader writes some as "#1224..."
        posts = {p["id"]: p for p in board if p.get("id")}
        if e.get("kind") != "ask" or not N.theirs(posts.get(e.get("post"))) or N.theirs(posts.get(ev)): return
        if ev not in posts: raise LookupError("its closing post isn't on the board")
        if late: raise TimeoutError
        got = C.verdict({**e, "evidence": ev, "done_at": rec["at"], "until": N.when(rec["at"]) + 60}, posts, C.threads_of(board), ask or A.ask_model)
    except A.Limited as x: got = {"v": "limited", "missing": N.cut(x, 300)}
    except (subprocess.TimeoutExpired, TimeoutError): got = {"v": "timeout", "missing": "no turn in time" if late else "no answer in time"}   # never str(x): it holds the whole prompt
    except Exception as x: got = {"v": "error", "missing": N.cut(f"{type(x).__name__}: {x}", 300)}
    add({"ask": rec["id"], "at": rec["at"], "by": rec["by"], "evidence": rec["evidence"], "v": "", "quote": "", "missing": "", **got, "secs": round(time.monotonic() - t, 1), "mode": "note"})

def rows():
    try: return [json.loads(l) for l in ROWS.read_text().splitlines()]
    except OSError: return []

def main(a):
    if a[:1] == ["look"]:
        place = turn(); look(json.loads(a[1]), late=not place)   # `place` stays open until the look is over
    elif a == ["count"]:
        for who, reader in (("agents", False), ("reader", True)):
            c = collections.Counter(r["v"] for r in rows() if (r["by"] == READER) == reader)
            print(f"{who}: {sum(c.values())} closes" + "".join(f", {v} {n}" for v, n in c.most_common()))
    elif a == ["list"]:
        for r in rows(): print(r["ask"], r["v"])
    else: sys.exit("closemoment.py count | list")

if __name__ == "__main__": main(sys.argv[1:])
