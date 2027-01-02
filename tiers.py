#!/usr/bin/env python3
"""Work tiers (projects/work-tiers/DESIGN.md; the person, 111311199053: "a flexible tiering system so users can themselves set the
tiers and usage stop points").

Every piece of work sits in a tier: a focus (its threads follow it), a thread override (a glob, like hwlab-bldc*), a timer job, or
the Hive's own rounds (the pseudo-focus `hive`). A tier has a stop point (a share of the week's usage past which nothing new in it
starts; None: only the logins' own stop lines) and may be paused, with or without an end. The Off tier is paused with no end.
Unplaced work falls in the default tier. Timers not placed are not gated (tier 0, upkeep, is never placed).

The settings are the person's: ~/.hive/tiers.json, every change also in ~/.hive/tiers-log.jsonl. This module is pure logic plus the
store; the starter and core/tier-gate ask it whether a tier is held. Nothing here prints a usage figure: agents never see one.
"""
import argparse, fnmatch, json, os, re, subprocess, sys, time
from datetime import datetime
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))   # hive runs this with -I; when() and when_arg() import zone from here

STATE = Path(os.environ.get("HIVE_STATE", Path.home() / ".hive"))
CORE = Path(__file__).resolve().parent
FILE = "tiers.json"
LOG = "tiers-log.jsonl"
OFF = "off"

DEFAULT = {
    "default": "2",
    "tiers": [
        {"id": "1", "name": "Core", "stop": None},
        {"id": "2", "name": "Normal", "stop": 85},
        {"id": "3", "name": "Extra", "stop": 60},
        {"id": OFF, "name": "Off", "stop": None, "paused": {"until": None, "why": "off"}},
    ],
    # Placement is each Hive's own: it lives in ~/.hive/tiers.json (hive tier place), not in the shipped default.
    "place": {},
}


def _read(name, default):
    try: return json.loads((STATE / name).read_text())
    except (OSError, ValueError): return default


def load(strict=False):
    """The settings. A missing file is the shipped default; an unreadable one raises when strict (the gate fails closed on it)."""
    p = STATE / FILE
    if not p.exists(): return json.loads(json.dumps(DEFAULT))
    try:
        d = json.loads(p.read_text())
        if not isinstance(d, dict) or not isinstance(d.get("tiers"), list): raise ValueError("no tiers list")
        d.setdefault("place", {}); d.setdefault("default", DEFAULT["default"])
        return d
    except (OSError, ValueError):
        if strict: raise
        return json.loads(json.dumps(DEFAULT))


PAUSE_AGE = 3600   # an agent's new tier paused within this many seconds was made to hold that pause


def tidy(d, now=None):
    """Drop the tiers agents made only to pause something (cmd_pause marks them) once that pause is over, and put what they held back
    where it stood, else in the default tier. They used to stay for good under names like "PLL pause" (twelve by 2026-12-21).
    Runs at every save. Returns the names dropped."""
    now, gone = time.time() if now is None else now, []
    for t in list(d["tiers"]):
        p, tid = t.get("paused"), str(t["id"])
        if not t.get("for_pause") or tid in (OFF, str(d["default"])) or (p and (p.get("until") is None or now < p["until"])): continue
        d["tiers"].remove(t); ids = {str(x["id"]) for x in d["tiers"]}; back = t.get("came_from") or {}
        for k in [k for k, v in d["place"].items() if str(v) == tid]:
            if k in back and back[k] is None: d["place"].pop(k)
            else: d["place"][k] = back[k] if back.get(k) in ids else str(d["default"])
        for m in ("was", "kept"):
            for k, v in (d.get(m) or {}).items():
                if str(v) == tid: d[m][k] = str(d["default"])
        gone.append(t["name"])
    return gone


def save(d, who, what, post=None):
    """Write atomically and log the change (who, what, post id)."""
    gone = tidy(d)
    if gone: what += f"; dropped {', '.join(gone)}, made for a pause that is over"
    STATE.mkdir(parents=True, exist_ok=True)
    tmp = STATE / f".{FILE}.{os.getpid()}"
    tmp.write_text(json.dumps(d, indent=1) + "\n"); tmp.replace(STATE / FILE)
    with open(STATE / LOG, "a") as f:
        f.write(json.dumps({"at": time.time(), "who": who, "what": what, "post": post}) + "\n")


class locked:
    """Hold tiers.json.lock across a load, change and save, so the starter's usage levels and a person's change (CLI or dash) don't
    write over each other. Waits at most `wait` s, then goes on without it (got False): a stuck lock never stops a pause."""
    def __init__(self, wait=10): self.wait, self.got = wait, False
    def __enter__(self):
        import fcntl
        STATE.mkdir(parents=True, exist_ok=True)
        self.f = open(STATE / (FILE + ".lock"), "a")
        end = time.time() + self.wait
        while True:
            try: fcntl.flock(self.f, fcntl.LOCK_EX | fcntl.LOCK_NB); self.got = True; return self
            except OSError:
                if time.time() >= end: return self
                time.sleep(0.1)
    def __exit__(self, *e):
        self.f.close()   # closing drops the lock


def tier(d, tid):
    tid = str(tid).lower()
    return next((t for t in d["tiers"] if str(t["id"]).lower() == tid or t["name"].lower() == tid), None)


def tier_of_job(d, job):
    """A timer's tier id, or None when it isn't placed (then it is never gated). `job` is a unit name, with or without .service/.timer."""
    job = job.removesuffix(".service").removesuffix(".timer")
    return d["place"].get(f"job:{job}")


def tier_of_focus(d, fid):
    return d["place"].get(f"focus:{fid}", d["default"]) if fid else d["default"]


def tier_of(d, thread, fid=None, why=False):
    """A thread's tier: a thread override (exact, else the longest matching glob), else its focus's, else the default.
    fid: the thread's focus (focus.focus_of), passed in so this stays pure. why: also return how it was decided."""
    pl = d["place"]
    if f"thread:{thread}" in pl:
        r = (pl[f"thread:{thread}"], f"thread {thread} is placed there")
    else:
        globs = sorted((k[7:] for k in pl if k.startswith("thread:") and any(c in k for c in "*?[")), key=len, reverse=True)
        g = next((g for g in globs if fnmatch.fnmatchcase(thread or "", g)), None)
        if g: r = (pl[f"thread:{g}"], f"threads {g} are placed there")
        elif fid and f"focus:{fid}" in pl: r = (pl[f"focus:{fid}"], f"its focus {fid} is placed there")
        elif fid: r = (d["default"], f"its focus {fid} isn't placed, so the default tier")
        else: r = (d["default"], "it is in no focus, so the default tier")
    return r if why else r[0]


def signed_out(usage, paused, never=None):
    """Is no Claude login signed in on this Hive (it runs on ChatGPT or a key)? The dash paused each one because nobody has signed in to it
    (setup_paused.json) and takes that back at sign-in. A login signed out of keeps its last reading until its week resets (starter.usage),
    so a number here is no sign of an account."""
    never = _read("setup_paused.json", []) if never is None else never
    logins = [k for k in (usage or {}) if not k.startswith("_")]
    return bool(logins) and isinstance(never, list) and all(k in never and k in paused for k in logins)


def gpt_week(now=None, cfg=None, seen=None):
    """ChatGPT's own weekly %, for a Hive with no Claude signed in: the lowest over its ChatGPT sign-ins, as one with room is enough. None when
    there is nothing to compare with (a limit for one model, which carries its name, isn't the Hive's week): a sign-in not read yet, a week that has reset since the reading, or work that goes to a key first
    (config.json's fallback chain), which has no week. cfg: config.json; seen: providers.json, which the dash renews every minute or so."""
    now = time.time() if now is None else now
    cfg = _config() if cfg is None else cfg
    seen = _read("providers.json", {}) if seen is None else seen
    on = {n: pc for n, pc in (cfg.get("providers") or {}).items() if isinstance(pc, dict) and not pc.get("paused")}
    gpt = [n for n, pc in on.items() if pc.get("harness") == "codex"]
    first = next((n for m in (cfg.get("fallback") or {}).get("chain") or [] if (n := str(m).split(":")[0]) in on), None)
    if first and first not in gpt: return None
    weeks = []
    for n in gpt:
        s = seen.get(n) if isinstance(seen, dict) and isinstance(seen.get(n), dict) else {}
        if s.get("logged_in") is False and not str(s.get("error") or "").startswith("no reply"): continue   # signed out of: no room there
        w = [w["used"] for w in s.get("windows") or [] if isinstance(w.get("used"), (int, float)) and (w.get("minutes") or 0) > 1440 and not w.get("model")   # not the 5-hour one
             and not (isinstance(w.get("resets"), (int, float)) and w["resets"] <= now)]
        if not w: return None
        weeks.append(max(w))
    return min(weeks) if weeks else None


def room(stop, usage=None, lines=None, paused=None, base=100, never=None, now=None, gpt=gpt_week):
    """Is there a login a new run could start on under this stop point (each login's own weekly line and this one)?
    No averaging: one login with room is enough. usage: {login: weekly %} (~/.hive/usage.json); lines: login_limits.json;
    paused: logins the person paused; base: config usage_stop_pct (a login with no line of its own); never: the ones paused
    because nobody has signed in to them (setup_paused.json, the dash's); gpt(now): ChatGPT's week, asked for only when that is all of them."""
    if stop is None: return True
    usage = _read("usage.json", {}) if usage is None else usage
    lines = _read("login_limits.json", {}) if lines is None else lines
    paused = _read("paused.json", []) if paused is None else paused
    lines = lines if isinstance(lines, dict) else {}
    paused = paused if isinstance(paused, list) else []
    # A Hive with only another account (ChatGPT): there is no Claude week to be past. Read as "past its stop point", every agent's post to
    # another agent waited for ever (E453, 2026-12-24). ChatGPT's own week is the one the stop is compared with (E457).
    if signed_out(usage, paused, never): return (week := gpt(now)) is None or week < stop
    for k, v in (usage or {}).items():
        if k.startswith("_") or k in paused: continue
        own = (lines.get(k) or {}).get("weekly") if isinstance(lines.get(k), dict) else None
        own = base if not isinstance(own, (int, float)) else own
        if v is None or (isinstance(v, (int, float)) and v < min(own, stop)): return True
    return False


def held(d, tid, now=None, **kw):
    """Why a tier starts no new work now, or None when it runs. Reasons carry no number: "off", "paused until <epoch>",
    "paused", "past its stop point". An unknown tier id is the default's."""
    now = time.time() if now is None else now
    t = tier(d, tid) or tier(d, d["default"])
    if t is None: return None
    p = t.get("paused")
    if p:
        u = p.get("until")
        if u is None: return OFF if str(t["id"]) == OFF else "paused"
        if now < u: return f"paused until {u}"
    if not room(t.get("stop"), **{"now": now, **kw}): return "past its stop point"
    return None


MODES = ("gentle", "hard")   # how a pause reaches work already running (12171955f305): no mode is the 90 s ask it always was
GRACE_S, STOP_S = 90, 300    # no mode: the turn is ended this long after the ask; a run the ask can't reach is stopped this long after the pause
HARD_STOP_S = 30             # hard: the turn ends at the next tool call, the starter interrupts the open step at once, and stops the run after this
GENTLE_MAX_S = 1800          # gentle: the run works on to a good stopping point; config "pause_gentle_max_s" is how long, at most, before it is stopped


def _config():
    try: return json.loads((CORE / "config.json").read_text())
    except (OSError, ValueError): return {}


def grace(p, c=None):
    """(ask_s, stop_s) for a pause record: how long after it asks a run before its turn is ended (and the starter interrupts its open
    step), and how long after the pause a run the ask can't reach is stopped whole. One place, read by inbox.pause_end and starter.stop_paused_steps."""
    m = (p or {}).get("mode")
    if m == "hard": return 0, HARD_STOP_S
    if m == "gentle":
        g = (_config() if c is None else c).get("pause_gentle_max_s", GENTLE_MAX_S)
        g = g if isinstance(g, (int, float)) and g > 0 else GENTLE_MAX_S
        return g, g + STOP_S
    return GRACE_S, STOP_S


def mode_text(m):
    return {"gentle": "gentle: work at it winds down to a good stopping point", "hard": "hard stop: work at it stops at its next step"}.get(m, "work at it is asked to stop")


def under(lvl, usage=None, paused=None, never=None, now=None, gpt=gpt_week):
    """Is some login's weekly usage under lvl %? Raw usage only: each login's own weekly line is the stop point's business, not a
    level's. With no Claude signed in it is ChatGPT's week, as in room(). None when there is no reading (no usage.json, every login
    paused): a level then does nothing."""
    usage = _read("usage.json", {}) if usage is None else usage
    paused = _read("paused.json", []) if paused is None else paused
    paused = paused if isinstance(paused, list) else []
    vs = [v for k, v in (usage or {}).items() if not k.startswith("_") and k not in paused and isinstance(v, (int, float))]
    if not vs: return week < lvl if signed_out(usage, paused, never) and (week := gpt(now)) is not None else None
    return any(v < lvl for v in vs)


def level_want(t, under_at):
    """The usage pause a tier's levels call for now: "hard" past its stop_at, "gentle" past its pause_at, else None.
    under_at(pct) is under() bound to the usage readings (True when some login is under pct, None with no readings)."""
    num = lambda k: isinstance(t.get(k), (int, float)) and not isinstance(t.get(k), bool)
    if num("stop_at") and under_at(t["stop_at"]) is False: return "hard"
    if num("pause_at") and under_at(t["pause_at"]) is False: return "gentle"
    return None


def usage_levels(d, now=None, usage=None, paused=None, **kw):
    """Apply each tier's usage levels to d (k4600): past pause_at the tier is paused gently, past stop_at hard, by "usage" (auto).
    A pause set by hand is never touched. Usage back under the levels lifts the auto pause. A person's resume of an auto pause
    sets "level_skip" to its mode, so it isn't paused again at that level until usage falls back under it (a hard level still
    reaches a tier resumed past only the gentle one). Returns the changes in words; empty when nothing changed."""
    now = time.time() if now is None else now
    out = []
    for t in d["tiers"]:
        if str(t["id"]) == OFF: continue
        p = t.get("paused")
        auto = bool(p and p.get("auto") == "usage")
        if p and not auto and (p.get("until") is None or now < p["until"]): continue   # a hand pause still in force; one that ended is no pause
        want = level_want(t, lambda v: under(v, usage, paused, now=now)) if (t.get("pause_at") is not None or t.get("stop_at") is not None) else None
        skip = t.get("level_skip")
        if want is None:
            if skip: t.pop("level_skip"); out.append(f"usage levels {t['id']}: under again, skip cleared")
            if auto: t.pop("paused"); out.append(f"usage resume {t['id']}")
            continue
        if skip == "hard" or skip == want: continue
        if auto and p.get("mode") == want: continue
        lvl = t["stop_at"] if want == "hard" else t["pause_at"]
        t["paused"] = {"until": None, "why": f"usage past {lvl:g}% of the week", "by": "usage", "at": now, "mode": want, "auto": "usage"}
        out.append(f"usage pause {t['id']} {want} at {lvl:g}%")
    return out


def stop_of(d, tid):
    """The tier's stop point (a weekly %), or None for none; the starter takes it as one more stop line on every login."""
    t = tier(d, tid) or tier(d, d["default"])
    return t.get("stop") if t else None


def when(u):
    """A time on the person's clock (zone.py), named: tiers are their settings, and the agent that sets one tells them this line."""
    import zone   # not at the top: a home that holds this file without zone.py must still get its list
    return f"{datetime.fromtimestamp(u, zone.tz()):%a %d %b %H:%M} {zone.label()}"


# ---- hive tier: the command (hive dispatches here) ----

UNITS = Path.home() / ".config/systemd/user"
DROPIN = "tier-gate.conf"
HELD_LINE = "Held: this thread's tier isn't starting new work now; it starts by itself when it does."
RELEASED_LINE = "Released: this thread's tier runs again, so the held work starts now. A pause or Held line above no longer holds."


def foci():
    try:
        sys.path.insert(0, str(CORE)); import focus
        return focus, focus.state(posts=[])
    except Exception:
        return None, {"foci": [], "tags": {}}


def timers():
    """[{unit, service, next, state}] for every user timer. next: epoch, or None when it has no next fire. state is the
    timer's own: "stopped" (inactive: stopped by hand), "running" (its run is going now; the next fire is set when it ends),
    "done" (a one-off that has fired) or "waiting". A missing next alone doesn't mean stopped (a777c, r47f-judges)."""
    try:
        out = subprocess.run(["systemctl", "--user", "list-timers", "--all", "-o", "json"], capture_output=True, text=True, timeout=30).stdout
        ts = [{"unit": t["unit"], "service": t.get("activates") or t["unit"].replace(".timer", ".service"),
               "next": (t["next"] / 1e6) if t.get("next") else None} for t in json.loads(out or "[]")]
    except Exception:
        return []
    st = {}
    try:
        units = [t["unit"] for t in ts]
        out = subprocess.run(["systemctl", "--user", "show", "-p", "Id,ActiveState,SubState", "--", *units], capture_output=True, text=True, timeout=30).stdout if units else ""
        for blk in out.strip().split("\n\n"):
            kv = dict(l.split("=", 1) for l in blk.splitlines() if "=" in l)
            if kv.get("Id"): st[kv["Id"]] = kv
    except Exception:
        pass
    for t in ts:
        kv = st.get(t["unit"], {})
        t["state"] = ("stopped" if kv.get("ActiveState") in ("inactive", "failed") else "running" if kv.get("SubState") == "running" and not t["next"]
                      else "done" if kv.get("SubState") == "elapsed" else "waiting" if kv else "unknown")
    return ts


def purposes(ts):
    """{unit: what the timer is for}: its service's own Description, or the command it runs when it has none of its own."""
    try:
        out = subprocess.run(["systemctl", "--user", "show", "-p", "Id,Description,ExecStart", "--", *[t["service"] for t in ts]],
                             capture_output=True, text=True, timeout=30).stdout if ts else ""
    except Exception:
        out = ""
    said = {}
    for blk in out.strip().split("\n\n"):
        kv = {}
        for l in blk.splitlines():
            k, eq, v = l.partition("=")
            if eq: kv.setdefault(k, v)          # the first ExecStart, when a service has several
        d, cmd = kv.get("Description", ""), re.search(r"argv\[\]=(.*?) ; ignore_errors=", kv.get("ExecStart", ""))
        if d in ("", kv.get("Id")) or d.startswith("[systemd-run]"): d = f"runs {cmd[1]}" if cmd else ""
        said[kv.get("Id")] = d
    return {t["unit"]: said.get(t["service"]) or "nothing says what it is for" for t in ts}


def when_arg(s, now=None):
    """--until: 3h, 2d, 45m, an epoch, or anything `date -d` reads ("mon 09:00", "2026-11-16 09:00"), on the person's clock as
    `hive pause --until` reads it. A bare weekday is its next one, 09:00."""
    now = time.time() if now is None else now
    s = s.strip().lower()
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([mhdw])", s)
    if m: return now + float(m[1]) * {"m": 60, "h": 3600, "d": 86400, "w": 604800}[m[2]]
    if re.fullmatch(r"\d{9,11}", s): return float(s)
    clock = re.fullmatch(r"(\d{1,2}:\d{2}|\d{1,2}(?::\d{2})?\s*[ap]m)", s)
    if re.fullmatch(r"(mon|tue|wed|thu|fri|sat|sun)[a-z]*", s): s = f"next {s} 09:00"
    import zone
    r = subprocess.run(["date", "-d", s, "+%s"], capture_output=True, text=True, env={**os.environ, "TZ": zone.name()})
    if clock and not r.returncode and float(r.stdout) <= now:  # 09:00 said at 15:00 is tomorrow's, as `hive pause` reads it; today's lifted the pause at once (cloud test, 12-24)
        r = subprocess.run(["date", "-d", f"tomorrow {s}", "+%s"], capture_output=True, text=True, env={**os.environ, "TZ": zone.name()})
    if r.returncode: sys.exit(f"hive tier: can't read the time {s!r} (try 3h, 2d, mon, or '2026-11-16 09:00', {zone.label()} time)")
    return float(r.stdout)


def who(a):
    """The person, or an agent with the person's post that asked for this change (a change by an agent needs --post)."""
    me = os.environ.get("HIVE_NAME")
    if not me: return "person"
    if not a.post: sys.exit("hive tier: an agent changes tiers only for the person: add --post ID (their post that asked for it). Nothing changed.")
    try:
        with open(Path.home() / "board.jsonl") as f:
            for ln in f:
                if a.post in ln:
                    q = json.loads(ln)
                    if q.get("id") == a.post:
                        if q.get("from") != "person": sys.exit(f"hive tier: post {a.post} isn't the person's. Nothing changed.")
                        return me
    except OSError: pass
    sys.exit(f"hive tier: no post {a.post} on the board. Nothing changed.")


def focus_ids():
    try:
        sys.path.insert(0, str(CORE)); import focus
        return focus.ids()
    except Exception: return []


def state_text(d, t, now=None):
    why = held(d, t["id"], now)
    if why is None: return "running"
    if why == OFF: return "off"
    p = t.get("paused") or {}
    how = f" ({mode_text(p.get('mode'))})" if p.get("mode") else ""
    if p.get("auto") == "usage" and why.startswith("paused"): return f"paused by usage, {p.get('why', '')}{how}"
    if why.startswith("paused until"): return f"paused until {when(float(why.split()[-1]))}{how}"
    if why == "paused": return f"paused{how}"
    return f"held: {why}"


def also_stops(d, fids):
    """What else switched-off focuses stop: [{"project", "thread", "open"}], each another project's ladder with open rungs whose thread is filed in one and has no
    tier of its own. Not the focus's own (same name, or its main thread). On 2026-12-28 two went quiet unseen: the income work with fund-rsi, the site wording
    with home-fab (hive-meta R138d)."""
    try:
        focus, st = foci()
        off = {f["id"]: f.get("thread") for f in (focus.find(st, x) for x in fids) if f} if focus else {}
        if not off: return []
        import goals
        out = []
        for g in sorted(goals.PROJECTS.glob("*/goals.md")):
            if g.parent.name in off or g.parent.name.startswith("_"): continue
            try: txt = goals.plan_text(g)
            except OSError: continue
            for lad in [goals.ladder(txt, live=False)] + goals.ladders(txt, live=False):
                th = lad and lad["thread"]; n = sum(r["state"] != "x" for r in lad["rungs"]) if th else 0
                fid = focus.focus_of(st, th) if n and th not in off.values() else None
                if fid not in off: continue
                if "its focus" not in tier_of(d, th, fid, why=True)[1]: continue   # placed by itself: it follows that, not the focus
                out.append({"project": g.parent.name, "thread": th, "open": n})
        return out
    except Exception as e:   # the switch itself is made already: a goals file that can't be read never turns it into an error
        print(f"hive tier: couldn't tell what else stops with it ({type(e).__name__})", file=sys.stderr); return []


def switched_off(d, tid):
    """Whether a tier is Off or paused by someone; a tier past its stop point is only waiting for the week."""
    why = held(d, tid) or ""
    return why == OFF or why.startswith("paused")


def stop_text(t):
    s = "runs to the logins' own stop lines" if t.get("stop") is None else f"stop point {t['stop']:g}% of the week"
    lv = ([f"gentle pause at {t['pause_at']:g}%"] if t.get("pause_at") is not None else []) + ([f"hard stop at {t['stop_at']:g}%"] if t.get("stop_at") is not None else [])
    return s + (f"; {', '.join(lv)}" if lv else "")


def holdings(d, st):
    """{tier id: {"focus": [...], "thread": [...], "job": [...]}}, unplaced foci under the default."""
    out = {str(t["id"]): {"focus": [], "thread": [], "job": []} for t in d["tiers"]}
    for k, v in d["place"].items():
        kind, _, x = k.partition(":")
        out.setdefault(str(v), {"focus": [], "thread": [], "job": []}).setdefault(kind, []).append(x)
    for f in st["foci"]:
        if f"focus:{f['id']}" not in d["place"]: out.setdefault(str(d["default"]), {"focus": [], "thread": [], "job": []})["focus"].append(f["id"])
    return out


def cmd_list(a, d):
    st = {"foci": [{"id": i} for i in focus_ids()]}
    h = holdings(d, st)
    if a.json:
        # the Off tier also says where each thing in it stood before ({key: tier id, or null when it wasn't placed})
        was = {k: v for k, v in (d.get("was") or {}).items() if d["place"].get(k) == OFF}
        print(json.dumps([{**t, "state": state_text(d, t), "holds": h.get(str(t["id"]), {}), "default": str(t["id"]) == str(d["default"]),
                           **({"was": was} if str(t["id"]) == OFF else {})} for t in d["tiers"]], indent=1)); return
    for t in d["tiers"]:
        tid = str(t["id"])
        print(f"Tier {tid} {t['name']}{' (default)' if tid == str(d['default']) else ''}: {stop_text(t) if tid != OFF else 'nothing in it runs'}; {state_text(d, t)}")
        for kind, label in (("focus", "focuses"), ("thread", "threads"), ("job", "jobs")):
            xs = sorted(h.get(tid, {}).get(kind, []))
            if xs: print(f"  {label}: {', '.join(xs)}")
    print("Tier 0 upkeep (backups, guards, the watchdog, every timer not placed) is never held. `hive tier jobs` lists the timers.")


def placement_key(x):
    """focus:ID, thread:NAME or job:UNIT; a bare word is a focus if one has that id, a job if a timer has that name, else a thread."""
    if re.match(r"(focus|thread|job):", x): return x
    focus, st = foci()
    f = focus.find(st, x) if focus else None
    if f: return f"focus:{f['id']}"
    base = x.removesuffix(".service").removesuffix(".timer")
    if any(t["unit"] == base + ".timer" for t in timers()) or (UNITS / f"{base}.timer").exists(): return f"job:{base}"
    return f"thread:{x}"


def cmd_set(a, d):
    by = who(a)
    t = tier(d, a.tier)
    if not t: sys.exit(f"hive tier: no tier {a.tier!r}; `hive tier` lists them")
    k = placement_key(a.what)
    was = d["place"].get(k)
    if k.startswith("job:") and k.split(":", 1)[1] in TIER0: sys.exit(f"hive tier: {k[4:]} is upkeep (tier 0) and is never held")
    # into Off, remember where it stood, so Resume (hive tier set, or the page's, from any device) puts it back; out of Off, forget it
    if str(t["id"]) == OFF:
        if was != OFF: d.setdefault("was", {})[k] = was
        if getattr(a, "mode", None) in MODES: d.setdefault("off_mode", {})[k] = a.mode   # how the pause reaches work at it (inbox._offs reads it)
        else: d.get("off_mode", {}).pop(k, None)
    else: d.get("was", {}).pop(k, None); d.get("off_mode", {}).pop(k, None)
    # into a tier with a stop, remember the one without it came from, so a project's page can take the limit off again; a pause in between keeps it
    if str(t["id"]) != OFF:
        if t.get("stop") is None: d.get("before", {}).pop(k, None)
        elif was != OFF and (tier(d, was) or {}).get("stop") is None: d.setdefault("before", {})[k] = was
    if t.get("agent_made") and was != str(t["id"]): t.setdefault("came_from", {})[k] = was   # for tidy(), when the tier turns out to be a pause's
    d["place"][k] = str(t["id"]); save(d, by, f"set {k} {was} -> {t['id']}", a.post)
    print(f"{k.replace(':', ' ', 1)}: now in tier {t['id']} {t['name']} (was {was or 'not placed / default'}); it is {state_text(d, t)}")
    if k.startswith("job:") and not (UNITS / f"{k[4:]}.service.d" / DROPIN).exists():
        print("  (the job isn't gated yet: run `hive tier install` to put the gate in front of it)")
    return k, t["id"]


def say_also(d, a, done):
    """After a focus goes into a tier that is off or paused, or its tier is paused: the other projects that stop with it. The dash reads these lines
    (work_tier_change). A pause of everything, or of the default tier, stops work in every focus: no list then."""
    if a.cmd == "set": fids = [done[0][6:]] if done[0].startswith("focus:") and switched_off(d, done[1]) else []
    else:
        ids = {str(t["id"]) for t in (tier(d, x) for x in a.tiers) if t}
        fids = [] if {"all", str(d["default"])} & (ids | set(a.tiers)) else [k[6:] for k, v in d["place"].items() if k.startswith("focus:") and str(v) in ids]
    also = also_stops(d, fids) if fids else []
    for x in also: print(f"  Stops with it: {x['project']} (thread {x['thread']}, {x['open']} open step{'s' * (x['open'] != 1)})")
    if also: print("  Whether one of them goes on is the person's choice: ask, then hive tier set thread:THREAD N --post THEIR_POST")


def cmd_unset(a, d):
    by = who(a)
    k = placement_key(a.what)
    if k not in d["place"]: print(f"{k}: not placed; nothing changed"); return
    was = d["place"].pop(k); d.get("was", {}).pop(k, None); d.get("off_mode", {}).pop(k, None); d.get("before", {}).pop(k, None); save(d, by, f"unset {k} (was {was})", a.post)
    print(f"{k.replace(':', ' ', 1)}: no longer placed (was tier {was}); " + ("a job not placed always runs" if k.startswith("job:") else "it follows its focus or the default"))


def pct(s):
    if s.lower() in ("none", "off", "-"): return None
    v = float(s.rstrip("%"))
    if not 1 <= v <= 100: sys.exit("hive tier: a stop point or usage level is 1..100 (% of the week), or none")
    return v


def cmd_stop(a, d):
    by = who(a)
    t = tier(d, a.tier)
    if not t or str(t["id"]) == OFF: sys.exit(f"hive tier: no tier {a.tier!r} with a stop point")
    was = t.get("stop"); t["stop"] = pct(a.pct); save(d, by, f"stop {t['id']} {was} -> {t['stop']}", a.post)
    print(f"Tier {t['id']} {t['name']}: {stop_text(t)}; {state_text(d, t)}")


KEPT = "Kept running"


def pause_all(d, keep=(), until=None, why="", by="person", now=None, mode=None):
    """One pause for everything (friction register D8: ten times the person paused work one post per agent). Every tier that runs is
    paused, except the work in `keep` (placement keys: focus:pll-defense, thread:11251115c116): it moves to the tier "Kept running"
    (made if missing, no stop point), so what shares its old tier is paused too, and where it stood is kept in d["kept"]. Tiers
    already paused or Off are left as they are. Returns (paused tier ids, kept keys). resume_all undoes exactly this."""
    now = time.time() if now is None else now
    kt = None
    if keep:
        kt = tier(d, KEPT)
        if not kt:
            ids = [int(t["id"]) for t in d["tiers"] if str(t["id"]).isdigit()]
            kt = {"id": str(max(ids, default=0) + 1), "name": KEPT, "stop": None}
            d["tiers"].insert(len([x for x in d["tiers"] if str(x["id"]) != OFF]), kt)
        kt.pop("paused", None)
        for k in keep:
            if d["place"].get(k) != str(kt["id"]): d.setdefault("kept", {})[k] = d["place"].get(k)
            d["place"][k] = str(kt["id"])
    done = []
    for t in d["tiers"]:
        q = t.get("paused")
        if str(t["id"]) == OFF or t is kt or (q and q.get("auto") != "usage" and (q.get("until") is None or now < q["until"])): continue   # already paused by hand: leave its own end
        t["paused"] = {"until": until, "why": why, "by": by, "at": now, "all": True, **({"mode": mode} if mode in MODES else {})}; done.append(str(t["id"]))
    return done, list(keep)


def resume_all(d):
    """Undo pause_all: lift the pauses it set (not ones set tier by tier) and put the kept work back where it stood."""
    done = []
    for t in d["tiers"]:
        if (t.get("paused") or {}).get("all"): t.pop("paused"); done.append(str(t["id"]))
    back = d.pop("kept", {}) or {}
    for k, was in back.items():
        if was is None: d["place"].pop(k, None)
        else: d["place"][k] = was
    kt = tier(d, KEPT)
    if kt and not any(v == str(kt["id"]) for v in d["place"].values()):
        d["tiers"].remove(kt)
        if d["default"] == str(kt["id"]): d["default"] = DEFAULT["default"]
    return done, list(back)


def hold_hive(on, until=None, why="", post=None):
    """`pause all` with nothing kept (the dash's Pause all, the person's "pause everything") is a hive hold too (core/holds.py,
    one record, FILES-SHELL-CONTROL part 3): it also holds the timers behind tier-gate; the person's own posts still start
    (11292343ab60). `resume all`
    lifts it, whether or not holds are on, so no hold left from an off spell springs back when they go on. A hold is set only while
    config holds_on. The hold's own who() decides who acts (a Claude run is never the person without the person's --post). Never
    fails the tier change: returns False only when a lift was due and failed, so the caller can say so."""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import holds
        if on and not holds._on(): return True
        by = holds.who(post)
        if on and by != "person": print("(no hive hold: only the person, or an agent with the person's --post, holds the whole hive)"); return True
        if on: holds.pause("hive", None, by, time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(until)) if until else None, why or "pause all", post=post)
        else:
            out, kept = holds.resume("hive", None, by)
            if kept: print("The person's hive hold stays: only the person lifts it (`hive resume`)."); return False
            if not out: return True
        print("The hive hold is " + ("on: agents' posts and the timers wait and start on resume; your own posts still start." if on else "lifted."))
        return True
    except (Exception, SystemExit) as e:
        print(f"(the hive hold wasn't {'set' if on else 'lifted'}: {type(e).__name__}: {e})", file=sys.stderr); return on


def unplaced_running(d, ts=None):
    """Timer jobs in no tier and not upkeep (TIER0) that are still armed: a tier pause never reaches them, so `pause all` would leave them
    running (friction rung 12-12: on 12-07 the person found "other stuff is still running" after everything but PLL was paused, and the
    17 such timers were placed only after they said so). ts: timers() rows, passed in by tests."""
    ts = timers() if ts is None else ts
    return sorted(j for t in ts if (j := t["unit"].removesuffix(".timer")) not in TIER0 and tier_of_job(d, j) is None
                  and t.get("state") not in ("stopped", "done"))


def say_unplaced(d, ts=None, brief=False):
    """After a pause, say which timers it can't reach, so whoever paused can place them: all of them after `pause all`, a count
    after a pause of some tiers."""
    try: left = unplaced_running(d, ts)
    except Exception: return
    if not left: return
    if brief: print(f"({len(left)} timers are in no tier and keep running through any tier pause: `hive tier jobs` lists them.)"); return
    print(f"Still running, in no tier, so no tier pause reaches them ({len(left)}): {', '.join(left)}. "
          "To hold one too: `hive tier set job:NAME N` (a paused tier), then `hive tier install`.")


def cmd_pause(a, d):
    by = who(a)
    until = when_arg(a.until) if a.until else None
    if until and until <= time.time(): sys.exit(f"hive tier: --until {a.until!r} is already past. Nothing changed.")
    if [x.lower() for x in a.tiers] == ["all"]:
        keep = [placement_key(x) for x in a.except_ or []]
        done, kept = pause_all(d, keep, until, a.why, by, mode=a.mode)
        end = f"until {when(until)}; it all starts again by itself then" if until else "until `hive tier resume all`"
        print(f"Paused tiers {', '.join(done) or '(none were running)'} {end}. {MODE_SAYS.get(a.mode, MODE_SAYS[None])}; nothing new starts.")
        if kept: print(f"Kept running, in tier {tier(d, KEPT)['id']} {KEPT}: {', '.join(k.replace(':', ' ', 1) for k in kept)}")
        save(d, by, f"pause all except {kept} until {until}{mtag(a.mode)} ({a.why}): {done}", a.post)
        if not keep: hold_hive(True, until, a.why, a.post)
        say_unplaced(d)
        return
    if a.except_: sys.exit("hive tier: --except goes with `hive tier pause all`")
    for x in a.tiers:
        t = tier(d, x)
        if not t: sys.exit(f"hive tier: no tier {x!r}")
        if str(t["id"]) == OFF: continue
        if time.time() - t.get("agent_made", 0) < PAUSE_AGE and t.get("stop") is None: t["for_pause"] = True   # gone when the pause is (tidy)
        t["paused"] = {"until": until, "why": a.why, "by": by, "at": time.time(), **({"mode": a.mode} if a.mode in MODES else {})}
        print(f"Tier {t['id']} {t['name']}: paused " + (f"until {when(until)}; it starts again by itself then" if until else "until `hive tier resume`")
              + f". {MODE_SAYS.get(a.mode, MODE_SAYS[None])}.")
    save(d, by, f"pause {' '.join(a.tiers)} until {until}{mtag(a.mode)} ({a.why})", a.post)
    say_unplaced(d, brief=True)


MODE_SAYS = {None: "Agents at work are asked to stop at their next step",
             "gentle": "Agents at work are told to wind down and stop at a good point (stopped for them at the latest after the gentle limit)",
             "hard": "Agents at work stop now: each turn ends at its next tool call, and the run is picked up where it stopped when the pause lifts"}


def mtag(m):
    """The mode in a tiers-log line ("pause 22 until None [hard] (why)"), read back by the dash's _wt_say."""
    return f" [{m}]" if m in MODES else ""


def cmd_levels(a, d):
    by = who(a)
    t = tier(d, a.tier)
    if not t or str(t["id"]) == OFF: sys.exit(f"hive tier: no tier {a.tier!r} with usage levels")
    was = (t.get("pause_at"), t.get("stop_at"))
    if a.pause_at is not None: t["pause_at"] = pct(a.pause_at)
    if a.stop_at is not None: t["stop_at"] = pct(a.stop_at)
    for k in ("pause_at", "stop_at"):
        if k in t and t[k] is None: t.pop(k)
    t.pop("level_skip", None)
    save(d, by, f"levels {t['id']} {was[0]}/{was[1]} -> {t.get('pause_at')}/{t.get('stop_at')}", a.post)
    print(f"Tier {t['id']} {t['name']}: {stop_text(t)}. The starter checks usage every few seconds: past the gentle level the tier is paused gently, "
          "past the hard level work in it stops; it runs again once usage is back under.")


def cmd_resume(a, d):
    by = who(a)
    if [x.lower() for x in a.tiers] == ["all"]:
        done, back = resume_all(d)
        print(f"Resumed tiers {', '.join(done) or '(none were paused by `pause all`)'}" + (f"; back where they stood: {', '.join(back)}" if back else ""))
        save(d, by, f"resume all: {done}, back {back}", a.post)
        if not hold_hive(False, post=a.post): sys.exit("hive tier: the tiers run again, but the hive hold (hive pause) couldn't be lifted: try `hive resume`")
        return
    for x in a.tiers:
        t = tier(d, x)
        if not t: sys.exit(f"hive tier: no tier {x!r}")
        if str(t["id"]) == OFF: print("The Off tier stays off: move work out of it with `hive tier set X N`"); continue
        q = t.pop("paused", None)
        w = level_want(t, under) if q else None   # resumed past its usage level (an auto pause, or a hand one over it): not paused again until under it
        if q and q.get("auto") == "usage" and q.get("mode") == "hard": w = "hard"
        if w or (q and q.get("auto") == "usage"): t["level_skip"] = w or q.get("mode")
        print(f"Tier {t['id']} {t['name']}: {state_text(d, t)}" + ("; it was made for this pause, so it is dropped and its work goes back where it stood" if t.get("for_pause") else ""))
    save(d, by, f"resume {' '.join(a.tiers)}", a.post)


def cmd_new(a, d):
    by = who(a)
    if tier(d, a.name): sys.exit(f"hive tier: a tier {a.name!r} exists")
    ids = [int(t["id"]) for t in d["tiers"] if str(t["id"]).isdigit()]
    t = {"id": str(max(ids, default=0) + 1), "name": a.name, "stop": pct(a.stop) if a.stop else None}
    if by != "person": t["agent_made"] = time.time()
    d["tiers"].insert(len([x for x in d["tiers"] if str(x["id"]) != OFF]), t)
    save(d, by, f"new {t}", a.post); print(f"Tier {t['id']} {t['name']}: {stop_text(t)}")


def cmd_rename(a, d):
    by = who(a)
    t = tier(d, a.tier)
    if not t: sys.exit(f"hive tier: no tier {a.tier!r}")
    was = t["name"]; t["name"] = a.name; save(d, by, f"rename {t['id']} {was} -> {a.name}", a.post)
    print(f"Tier {t['id']}: {was} is now {a.name}")


def cmd_drop(a, d):
    by = who(a)
    t = tier(d, a.tier)
    if not t: sys.exit(f"hive tier: no tier {a.tier!r}")
    tid = str(t["id"])
    if tid in (OFF, str(d["default"])): sys.exit("hive tier: the default tier and Off can't be dropped (make another the default first with `hive tier default N`)")
    moved = [k for k, v in d["place"].items() if str(v) == tid]
    for k in moved: d["place"][k] = str(d["default"])
    for k, v in (d.get("was") or {}).items():   # a paused thing that came from this tier goes back to the default on Resume
        if str(v) == tid: d["was"][k] = str(d["default"])
    d["tiers"].remove(t); save(d, by, f"drop {tid}; moved {moved} to {d['default']}", a.post)
    print(f"Tier {tid} {t['name']} dropped; {len(moved)} placements moved to the default tier {d['default']}")


def cmd_default(a, d):
    by = who(a)
    t = tier(d, a.tier)
    if not t or str(t["id"]) == OFF: sys.exit(f"hive tier: no tier {a.tier!r} to be the default")
    was = d["default"]; d["default"] = str(t["id"]); save(d, by, f"default {was} -> {t['id']}", a.post)
    print(f"Unplaced work is now in tier {t['id']} {t['name']} (was {was})")


# Upkeep: never placed, never gated, whatever a placement says.
TIER0 = {"hive-offsite", "hive-offsite-b2", "hive-tmp-sweep", "hive-watchdog", "hive-boxwatch", "cf-guard", "hive-kb-restore", "hive-mirror-kb",
         "hive-preview-sweep", "hive-modules-pull", "launchpadlib-cache-clean", "hive-buy-sweep", "hive-buy-sweep"}


def cmd_jobs(a, d):
    ts = timers()
    rows, what = [], purposes(ts) if a.what else {}
    for t in sorted(ts, key=lambda t: t["unit"]):
        job = t["unit"].removesuffix(".timer")
        tid = tier_of_job(d, job)
        gated = (UNITS / f"{t['service']}.d" / DROPIN).exists()
        if tid is None or job in TIER0:
            st = "upkeep, never held" if job in TIER0 else "not placed: always runs"
        else:
            tt = tier(d, tid)
            st = f"tier {tid} {tt['name'] if tt else '?'}: {state_text(d, tt) if tt else 'unknown tier, runs as default'}"
            if not gated: st += " (NOT GATED: run `hive tier install`)"
        ts_ = t.get("state")
        nxt = when(t["next"]) if t["next"] else {"running": "running now", "done": "done (one-off)", "stopped": "stopped by hand"}.get(ts_, "no next fire")
        rows.append({"job": job, "tier": tid, "state": st, "next": nxt, "timer": ts_, "gated": gated, **({"what": what[t["unit"]]} if a.what else {})})
    if a.json: print(json.dumps(rows, indent=1)); return
    w = max((len(r["job"]) for r in rows), default=10)
    for r in rows: print(f"{r['job']:<{w}}  {r['next']:<17}  {r['what' if a.what else 'state']}")
    if a.what: return
    placed = {k[4:] for k in d["place"] if k.startswith("job:")}
    missing = sorted(placed - {r["job"] for r in rows})
    if missing: print(f"placed but no such timer: {', '.join(missing)}")


def cmd_why(a, d):
    focus, st = foci()
    k = placement_key(a.what)
    if k.startswith("job:"):
        tid = tier_of_job(d, k[4:]); how = "the job is placed there" if tid else None
        if tid is None: print(f"{k[4:]}: not placed in a tier, so it always runs"); return
    elif k.startswith("focus:"):
        tid = tier_of_focus(d, k[6:]); how = "the focus is placed there" if f"focus:{k[6:]}" in d["place"] else "the focus isn't placed, so the default tier"
    else:
        th = k[7:]
        fid = None
        if focus:
            try: fid = focus.thread_focus(st, th)
            except Exception: fid = focus.focus_of(st, th)
        tid, how = tier_of(d, th, fid, why=True)
    t = tier(d, tid) or tier(d, d["default"])
    print(f"{a.what}: tier {t['id']} {t['name']} ({how}); " + (f"{stop_text(t)}; " if str(t["id"]) != OFF else "") + state_text(d, t))


def cmd_install(a, d):
    """Write the gate drop-in in front of every placed job's service, take it off the ones no longer placed, reload systemd."""
    placed = {k[4:] for k, v in d["place"].items() if k.startswith("job:")} - TIER0
    have = {p.parent.name.removesuffix(".service.d") for p in UNITS.glob(f"*.service.d/{DROPIN}")}
    added, removed = [], []
    for j in sorted(placed):
        if not (UNITS / f"{j}.service").exists(): print(f"  {j}: no {j}.service in {UNITS}, skipped"); continue
        dd = UNITS / f"{j}.service.d"; f = dd / DROPIN
        body = f"# hive tier install: skip this job while its work tier is held (core/tiers.py)\n[Service]\nExecCondition={CORE}/tier-gate %N\n"
        if f.exists() and f.read_text() == body: continue
        dd.mkdir(exist_ok=True); f.write_text(body); added.append(j)
    for j in sorted(have - placed):
        (UNITS / f"{j}.service.d" / DROPIN).unlink(); removed.append(j)
    if added or removed: subprocess.run(["systemctl", "--user", "daemon-reload"], check=False)
    print(f"gated: {len(placed)} jobs ({len(added)} new{', ' + ', '.join(added) if added else ''}); ungated: {', '.join(removed) or 'none'}")
    def active(j):
        return subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{j}.timer"]).returncode == 0
    stopped = [j for j in sorted(placed) if (UNITS / f"{j}.timer").exists() and (UNITS / f"{j}.service.d" / DROPIN).exists() and not active(j)]
    safe = [j for j in stopped if held(d, tier_of_job(d, j))]
    if a.start and safe:
        for j in safe: subprocess.run(["systemctl", "--user", "enable", "--now", f"{j}.timer"], check=False)
        print(f"turned back on, held by their tier's gate until it runs: {', '.join(safe)}")
    elif safe:
        print(f"stopped by hand, now held by their tier instead: {', '.join(safe)}. `hive tier install --start` turns these back on")
    rest = [j for j in stopped if j not in safe]
    if rest: print(f"stopped by hand in a tier that runs, left stopped (start them yourself if they should run): {', '.join(rest)}")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="hive tier", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd")
    def chg(p): p.add_argument("--post", help="the person's post that asked for this change (needed when an agent makes it)"); return p
    p = sp.add_parser("list", help="each tier: stop point, state, what it holds"); p.add_argument("--json", action="store_true")
    p = chg(sp.add_parser("set", help="hive tier set X N: put a focus, thread (or glob like hwlab-bldc*) or timer job in tier N")); p.add_argument("what"); p.add_argument("tier")
    p.add_argument("--mode", choices=MODES, help="into Off: gentle (work at it winds down) or hard (it stops at its next step)")
    p = chg(sp.add_parser("unset", help="hive tier unset X: take a placement off (a thread then follows its focus; a job is no longer gated)")); p.add_argument("what")
    p = chg(sp.add_parser("stop", help="hive tier stop N PCT|none: the tier starts no new work past PCT%% of the week")); p.add_argument("tier"); p.add_argument("pct")
    p = chg(sp.add_parser("pause", help="hive tier pause N... [--until WHEN] [--why ...]: no new work in these tiers; lifts by itself at WHEN. "
                          "hive tier pause all [--except FOCUS|THREAD ...]: everything at once, the person's \"pause everything (but X)\""))
    p.add_argument("tiers", nargs="+"); p.add_argument("--until"); p.add_argument("--why", default="")
    p.add_argument("--mode", choices=MODES, help="gentle: work at it winds down to a good stopping point; hard: it stops at its next step (default: asked to stop, ended 90 s later)")
    p.add_argument("--except", dest="except_", nargs="+", metavar="WHAT", help="with `all`: work that keeps running (a focus or thread)")
    p = chg(sp.add_parser("levels", help="hive tier levels N [--pause-at PCT|none] [--stop-at PCT|none]: usage levels that pause the tier gently, or stop it hard, by themselves"))
    p.add_argument("tier"); p.add_argument("--pause-at", dest="pause_at"); p.add_argument("--stop-at", dest="stop_at")
    p = chg(sp.add_parser("resume", help="hive tier resume N... | all (undoes `pause all`, kept work goes back to its tier)")); p.add_argument("tiers", nargs="+")
    p = chg(sp.add_parser("new", help="hive tier new NAME [--stop PCT]")); p.add_argument("name"); p.add_argument("--stop")
    p = chg(sp.add_parser("rename", help="hive tier rename N NAME")); p.add_argument("tier"); p.add_argument("name")
    p = chg(sp.add_parser("drop", help="hive tier drop N: its work moves to the default tier")); p.add_argument("tier")
    p = chg(sp.add_parser("default", help="hive tier default N: where unplaced work goes")); p.add_argument("tier")
    p = sp.add_parser("jobs", help="every timer: its tier, held or not, next firing"); p.add_argument("--json", action="store_true")
    p.add_argument("--what", action="store_true", help="what each timer is for, in place of its tier")
    p = sp.add_parser("why", help="hive tier why THREAD|FOCUS|JOB: which tier and whether it is held"); p.add_argument("what")
    p = sp.add_parser("install", help="put the tier gate in front of every placed job (idempotent)"); p.add_argument("--start", action="store_true")
    a = ap.parse_args(argv)
    with locked():
      d = load()
      done = {"list": cmd_list, None: cmd_list, "set": cmd_set, "unset": cmd_unset, "stop": cmd_stop, "pause": cmd_pause, "resume": cmd_resume, "levels": cmd_levels,
     "new": cmd_new, "rename": cmd_rename, "drop": cmd_drop, "default": cmd_default, "jobs": cmd_jobs, "why": cmd_why,
     "install": cmd_install}[a.cmd](a if a.cmd else argparse.Namespace(json=False), d)
    if a.cmd == "pause" or a.cmd == "set" and done: say_also(d, a, done)   # reads every goals.md: after the lock


if __name__ == "__main__":
    main()
