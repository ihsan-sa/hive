"""One hold record for pausing work: ~/.hive/holds.json (FILES-SHELL-CONTROL.md part 3, control step 1). No model.

A hold is {"scope": "hive"|"focus"|"thread", "id", "until", "by", "why", "at"}: the whole hive, one focus or one thread starts no
new run while it stands. Under a hold an agent's post is saved and waits; on resume the held posts start. The person's own posts
still start ("i still need agents i start to turn on", 11292343ab60).
`until` (UTC ISO) lifts a hold by itself at that time, and the lift is logged. A hold the person made is lifted only by the person.
The starter reads it through one gate, starter.held(), and only while config.json holds_on is true (off until reviewed).

  hive pause [hive|FOCUS|THREAD] [--until WHEN] [--why TEXT]     (bare: the hive)
  hive resume [hive|FOCUS|THREAD|all]
  hive pause --list
"""
import contextlib, datetime as dt, fcntl, json, os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))   # hive runs this with python3 -I, which leaves this folder off the path
import zone

STATE = Path(os.environ.get("HIVE_STATE") or Path.home() / ".hive")
HOLDS = Path(os.environ.get("HIVE_HOLDS") or STATE / "holds.json")
LOG = Path(os.environ.get("HIVE_HOLDS_LOG") or STATE / "holds.jsonl")
AGENT = re.compile(r"a[0-9a-f]{4}")
HELD_LINE = "Held: work here is paused (hive pause), so this post waits; it starts by itself on resume."
RELEASED_LINE = "Released: the pause is lifted, so the held work starts now. A pause or Held line above no longer holds."


def _now(): return dt.datetime.now(dt.timezone.utc)


def _iso(t): return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _t(s):
    try:
        t = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
    except ValueError: return None


def _log(**kw):
    try:
        with LOG.open("a") as f: f.write(json.dumps({"at": _iso(_now()), **kw}) + "\n")
    except OSError: pass


def load(path=None):
    """Every hold on file, lapsed ones included (`live` drops those). A missing or unreadable file is no hold."""
    try: v = json.loads(Path(path or HOLDS).read_text())
    except (OSError, ValueError): return []
    return [h for h in v if isinstance(h, dict) and h.get("scope") in ("hive", "focus", "thread")] if isinstance(v, list) else []


@contextlib.contextmanager
def _locked(path=None):
    """One writer at a time: every read-modify-write of holds.json (pause, resume, the starter's prune of a lapsed hold) runs
    under this lock and re-reads inside it, so the starter can't write back a hold the person just lifted."""
    p = Path(path or HOLDS); p.parent.mkdir(parents=True, exist_ok=True)
    with open(p.with_name(f".{p.name}.lock"), "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try: yield
        finally: fcntl.flock(f, fcntl.LOCK_UN)


def _save(hs, path=None):
    p = Path(path or HOLDS); p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f".{p.name}.{os.getpid()}")
    tmp.write_text(json.dumps(hs, indent=1)); tmp.replace(p)


def lapsed(h, now=None):
    u = _t(h.get("until")) if h.get("until") else None
    return bool(u and u <= (now or _now()))


def live(now=None, path=None):
    """The holds standing now. A hold past its `until` is dropped from the file here and its lift logged, once."""
    now = now or _now(); hs = load(path)
    if not any(lapsed(h, now) for h in hs): return hs
    try:
        with _locked(path):
            hs = load(path); gone = [h for h in hs if lapsed(h, now)]
            if gone: _save([h for h in hs if h not in gone], path)
    except OSError: return [h for h in hs if not lapsed(h, now)]   # can't prune: still read it right, log nothing (no repeat "lifted")
    for h in gone: _log(event="lifted", by="until", hold=h)
    return [h for h in hs if h not in gone]


def covers(h, thread=None, focus=None):
    return h["scope"] == "hive" or (h["scope"] == "focus" and focus and h.get("id") == focus) or (h["scope"] == "thread" and thread and h.get("id") == thread)


def held(thread=None, focus=None, now=None, path=None):
    """Why new work here can't start now ("paused by person: why"), else None. thread=focus=None asks about the hive's own work."""
    for h in live(now, path):
        if covers(h, thread, focus):
            what = "the hive" if h["scope"] == "hive" else f"{h['scope']} {h.get('id')}"
            return f"{what} paused by {h.get('by') or '?'}" + (f" until {local(h['until'])}" if h.get("until") else "") + (f": {h['why']}" if h.get("why") else "")
    return None


def pause(scope, id_, by, until=None, why="", path=None, post=None):
    h = {"scope": scope, "id": id_, "until": until, "by": by, "why": why, "at": _iso(_now())} | ({"post": post} if post else {})
    with _locked(path):
        hs = [x for x in live(path=path) if not (x["scope"] == scope and x.get("id") == id_)]
        _save(hs + [h], path)
    _log(event="paused", by=by, hold=h)
    return h


def resume(scope, id_, by, path=None):
    """Lift the matching holds (scope "all": every one). A hold the person made stays unless `by` is the person. Returns (lifted, kept)."""
    with _locked(path):
        hs = live(path=path)
        hit = [h for h in hs if scope == "all" or (h["scope"] == scope and h.get("id") == id_)]
        kept = [h for h in hit if h.get("by") == "person" and by != "person"]
        out = [h for h in hit if h not in kept]
        if out: _save([h for h in hs if h not in out], path)
    for h in out: _log(event="lifted", by=by, hold=h)
    return out, kept


def parse_until(s, now=None):
    """+2h, +30m, +1d, HH:MM (the person's clock, zone.py; next such time), YYYY-MM-DD HH:MM (the same), or a full ISO time. UTC ISO back."""
    now = now or _now()
    if m := re.fullmatch(r"\+(\d+)([mhd])", s.strip()):
        return _iso(now + dt.timedelta(**{{"m": "minutes", "h": "hours", "d": "days"}[m[2]]: int(m[1])}))
    tz = _tz()
    if m := re.fullmatch(r"(\d{1,2}):(\d{2})", s.strip()):
        loc = now.astimezone(tz); t = loc.replace(hour=int(m[1]), minute=int(m[2]), second=0, microsecond=0)
        if t <= loc: t += dt.timedelta(days=1)
        return _iso(t.astimezone(dt.timezone.utc))
    try: t = dt.datetime.fromisoformat(s.strip().replace("Z", "+00:00"))
    except ValueError: raise SystemExit(f"hive pause: can't read --until {s!r}: use +2h, 18:00 or \"2026-12-06 09:00\" ({zone.label()})")
    t = (t if t.tzinfo else t.replace(tzinfo=tz)).astimezone(dt.timezone.utc)
    if t <= now: raise SystemExit(f"hive pause: --until {s!r} is already past. Nothing changed.")
    return _iso(t)


def _tz():
    return zone.tz()   # the person's clock, never a silent UTC: that would lift the hold hours off


def local(iso):
    """A hold's until as the person reads it, with their city."""
    t = _t(iso)
    try: return t.astimezone(_tz()).strftime("%a %b %-d %H:%M") + " " + zone.label() if t else str(iso)
    except Exception: return str(iso)


def _scope(target):
    """hive, a focus id (focus.py's list) or a thread id; a name that is neither is refused, not made a hold that matches nothing."""
    if target in (None, "", "hive"): return "hive", None
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import focus
        if target in {f.get("id") for f in focus.state(posts=[]).get("foci", [])}: return "focus", target
    except Exception as e: raise SystemExit(f"hive pause: can't read the focus list ({type(e).__name__}), so {target!r} can't be placed. Nothing changed.")
    try:
        with open(Path(os.environ.get("HIVE_BOARD") or Path.home() / "board.jsonl")) as f:
            if any(f'"thread": "{target}"' in ln for ln in f): return "thread", target
    except OSError: pass
    raise SystemExit(f"hive pause: {target!r} is no focus and no thread on the board. Nothing changed.")


def _board_post(pid):
    try:
        with open(Path(os.environ.get("HIVE_BOARD") or Path.home() / "board.jsonl")) as f:
            for ln in f:
                if pid in ln and (q := json.loads(ln)).get("id") == pid: return q
    except (OSError, ValueError): pass
    return None


def who(post):
    """"person" for the person's own shell or the dashboard; an agent (HIVE_NAME set, or any Claude Code run, whose env has
    CLAUDECODE) is itself, and stands for the person only with --post ID, a post of the person's that asked for it. The
    judge and timers strip HIVE_NAME, so the bare env alone isn't trusted."""
    agent = os.environ.get("HIVE_NAME") or ("agent" if os.environ.get("CLAUDECODE") else "")
    if not agent: return "person"
    if not post: return agent
    q = _board_post(post)
    if not q: raise SystemExit(f"hive: no post {post} on the board. Nothing changed.")
    if q.get("from") != "person": raise SystemExit(f"hive: post {post} isn't the person's. Nothing changed.")
    return "person"


def _on():
    if os.environ.get("HIVE_HOLDS") and os.environ.get("HIVE_HOLDS_ON") in ("0", "1"):   # tests only: a temp hold file (HIVE_HOLDS) switches
        return os.environ["HIVE_HOLDS_ON"] == "1"                                      # it without config.json
    try: return bool(json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("holds_on"))
    except (OSError, ValueError): return False


def main(argv):
    import argparse
    cmd = argv[0] if argv and argv[0] in ("pause", "resume") else "pause"
    ap = argparse.ArgumentParser(prog=f"hive {cmd}")
    ap.add_argument("target", nargs="?", help="hive (default), a focus id or a thread id" + (", or all" if cmd == "resume" else ""))
    if cmd == "pause":
        ap.add_argument("--until", help="lifts by itself then: +2h, 18:00, \"2026-12-06 09:00\" (" + zone.label() + ")")
        ap.add_argument("--why", default="")
        ap.add_argument("--list", action="store_true", help="show the holds standing now")
    ap.add_argument("--post", help="the person's post that asked for this (an agent needs it to pause, or to lift the person's hold)")
    a = ap.parse_args(argv[1:] if argv and argv[0] in ("pause", "resume") else argv)
    off = "" if _on() else "  (holds are off: config.json holds_on is false, so nothing waits yet; `hive tier pause all` still pauses)"
    if cmd == "pause" and a.list:
        hs = live()
        if off: print(off.strip())
        for h in hs: print(f"{h['scope']:6} {h.get('id') or '':20} by {h.get('by')}" + (f" until {local(h['until'])}" if h.get("until") else "") + (f"  {h['why']}" if h.get("why") else ""))
        if not hs: print("no holds: everything runs")
        return
    if off and (cmd == "pause" or a.target in (None, "all")):  # a hold nothing reads printed "paused" and paused nothing (cloud test, 12-24): the tiers' pause is the one that works here
        if a.target not in (None, "hive") and cmd == "pause" and _scope(a.target)[0] != "hive":
            sys.exit(f"hive pause: nothing paused. This Hive can't hold one focus or thread; `hive pause` holds everything, `hive tier set {a.target} N` moves it to a paused tier (`hive tier list`)")
        until = ["--until", str(int(dt.datetime.fromisoformat(parse_until(a.until).replace("Z", "+00:00")).timestamp()))] if cmd == "pause" and a.until else []
        why = ["--why", a.why] if cmd == "pause" and a.why else []
        sys.stdout.flush(); os.execv(sys.executable, [sys.executable, "-I", str(Path(__file__).resolve().parent / "tiers.py"), cmd, "all", *until, *why, *(["--post", a.post] if a.post else [])])
    by = who(a.post)
    if cmd == "pause":
        if by != "person": sys.exit("hive pause: an agent pauses only for the person: add --post ID (their post that asked for it). Nothing changed.")
        scope, id_ = _scope(a.target)
        h = pause(scope, id_, by, parse_until(a.until) if a.until else None, a.why, post=a.post)
        print(f"paused {scope}{' ' + id_ if id_ else ''}" + (f" until {local(h['until'])}" if h["until"] else "") + ": new runs there wait, posts are kept and start on resume" + off)
        return
    scope, id_ = ("all", None) if a.target == "all" else _scope(a.target)
    out, kept = resume(scope, id_, by)
    for h in out: print(f"resumed {h['scope']}{' ' + h['id'] if h.get('id') else ''}")
    for h in kept: print(f"kept {h['scope']}{' ' + h['id'] if h.get('id') else ''}: the person paused it, so only the person lifts it (an agent: --post ID, their post asking)", file=sys.stderr)
    if not out and not kept: print("no such hold")
    if kept and not out: sys.exit(1)


if __name__ == "__main__": main(sys.argv[1:])
