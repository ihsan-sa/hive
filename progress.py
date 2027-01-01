#!/usr/bin/env python3
"""Recursive self-improvement, measured. Two things, no model use:

`hive improve`  — the improvements ledger, ~/improvements.jsonl: every change meant to make the hive better (core, briefs,
                orientation, modules, a project's loop) is logged with a hypothesis, the number that would show it, and a
                revisit date. On that date someone who didn't make the change judges it: held, reverted or inconclusive.
                An earlier loop lacked this fifth step ("judge after landing"), so it never learned which of its changes helped.
`hive progress` — the scoreboard: the hive's numbers for a window (runs and failures, the person noticing first, stalled
                threads, improvements landed/judged/overdue, rsi-loop rounds, keeper/improver rounds, spend, core commits,
                projects without a measure) against the window before. `--snapshot` appends to ~/progress.jsonl so trends
                survive; `--post` puts the table in thread `progress`. The keeper reads it every round and moves the worst
                number; hive-progress.timer snapshots it without an agent.

Rules, from an earlier lesson: the loop never edits its own scorers, gates or keep-rules without a human-readable note in the
ledger; the judge is never who proposed; a judgement needs the number, not a feeling. Append-only ledger: a judge adds a
record, the last record per id wins. Every reader of the raw data is optional: a consumer Hive without hive-cost or
rsi-loop still gets a scoreboard."""
import importlib.util, argparse, datetime as dt, fcntl, json, math, os, re, shlex, subprocess, sys, time
from pathlib import Path

HOME = Path.home()
LEDGER, SNAPS, LOG, BOARD = HOME / "improvements.jsonl", HOME / "progress.jsonl", HOME / "log.jsonl", HOME / "board.jsonl"
CORE, STATE, PROJECTS = HOME / "core", HOME / ".hive", HOME / "projects"
Hive = next((CORE / n for n in ("hive", "hive") if (CORE / n).exists()), CORE / "hive")  # an installed Hive's CLI is called hive
RSI_LEDGER = PROJECTS / "rsi-loop" / "ledger.jsonl"
VERDICTS = ("held", "reverted", "inconclusive", "reverted-candidate", "unjudgeable", "expired", "inseparable", "level")  # reverted-candidate is the script's
# R47c: the closing verdicts end a row that can have no verdict, never by its owner, and the lab's index counts them apart:
# unjudgeable: no number for this change exists (a still-landed row with no check); expired: its case came up too few times by the
# revisit to read (a count and where it was counted). Neither replaces a held or reverted reading, and unjudgeable not an inconclusive one.
# inseparable (rsi-lab goals.md rung 198, 11-26): a row whose number is shared and can never be read apart from the rows it shares
# it with: one of them landed within INSEPARABLE_H of it (no window holds it alone), or one of them read reverted (the move is theirs
# too). Never credited, counted apart with the closings, the fresh reading in --why.
# level (rung 207, a4418's ruling 11270730c516): a non-owner's fresh reading of the row's own number sits inside a stated noise band of
# its logged baseline (and of a window before landing, if the --why cites one), so the change didn't reach its expect. It closes the row,
# is never credited, counts as not-held (beside reverted) in held_share, and is refused on one marked a reading.
# A row with no expect stands on the size it was first logged with (--gain; a8e41's ruling 1224202296cb, level_size), or is refused.
CLOSING = ("unjudgeable", "expired", "inseparable", "level")
LEVEL_HOW = re.compile(r"\b(?:sd|s\.d\.|stdev|std|spread|range|count|n\s*=\s*\d+|\d+\s+(?:readings?|reads|samples|cases|items|pages|runs|rows|posts))\b", re.I)
LEVEL_PRE = re.compile(r"\bpre-?landing\b|\bbefore (?:it |the change )?land", re.I)

LEVEL_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}(?:T[\d:]+Z?)?|\b\d{1,2}-\d{1,2}\b|\b\d{1,2}:\d{2}Z?\b")
LEVEL_NUM = r"-?\d+(?:\.\d+)?"

def level_numbers(text):
    """The numbers in text with dates and times taken out (a dated baseline or expect adds stray numbers)."""
    return [float(x) for x in re.findall(LEVEL_NUM, LEVEL_DATE.sub(" ", str(text or "")))]

LEVEL_STOP = {"was", "is", "are", "at", "of", "to", "the", "and", "now", "then", "day", "days", "per", "with", "from", "for", "about", "last", "week"}
LEVEL_CMP = re.compile(r"(?:>=|<=|>|<|=<|=>|\bat least|\bat most|\babove|\bbelow|\bover|\bunder)\s*(" + LEVEL_NUM + r")", re.I)
LEVEL_BY = re.compile(r"\bby\s+(" + LEVEL_NUM + r")", re.I)

def level_gap(expect, before):
    """How far row e's expect sits from its baseline, or None when the expect names no target (a4418 11271923e68c): 'by N' is
    the baseline moved N, else the number after a comparison (>=, at least, below ...); a bare first number is not taken."""
    x = LEVEL_DATE.sub(" ", str(expect or ""))
    m = LEVEL_BY.search(x)
    if m: return abs(float(m.group(1)))
    m = LEVEL_CMP.search(x)
    return abs(float(m.group(1)) - before) if m else None

def level_baselines(e, why):
    """The befores a level closing may name for row e (rung 186 (a), a4418 112707394fb0): the baseline's first number, a number
    after a label that --why names beside the same number ('live 41%, plain 51%' with 'plain 51' in --why), and the row's numeric before; not any number."""
    base = LEVEL_DATE.sub(" ", str(e.get("baseline") or ""))
    out = level_numbers(base)[:1]
    for label, n in re.findall(r"([A-Za-z_][\w-]*)\W{0,3}(" + LEVEL_NUM + r")", base):  # a4418 11271923e68c: the label beside that same number in --why
        if len(label) < 3 or label.lower() in LEVEL_STOP: continue
        if re.search(r"\b" + re.escape(label) + r"\W{0,3}" + re.escape(n) + r"(?![\d.])", why or "", re.I): out.append(float(n))
    if isinstance(e.get("before"), (int, float)): out.append(float(e["before"]))
    return out

def level_want(e):
    """The way row e's number should move: its want, else what its expect says (>= 50, below live), else None."""
    if e.get("want") in ("up", "down"): return e["want"]
    x = str(e.get("expect") or "")
    up = re.search(r">|\b(?:above|over|at least|up|rises?|more|higher|increases?)\b", x, re.I)
    down = re.search(r"<|\b(?:below|under|at most|down|falls?|fewer|less|lower|decreases?)\b", x, re.I)
    return "up" if up and not down else "down" if down and not up else None

def level_size(e, rows):
    """rows: every record of row e, first one first. (gain, None) when the size e was logged with can stand in for a missing expect, else (None, why not). a8e41's ruling
    1224202296cb: only a size in the row's first record, with its check, want and before, that the check still measures and the number can
    reach (one that starts at 0 or above is taken for a count or a share, so it can't end below 0; a percent sized past 100 isn't caught, the judge has to see that). A size or check added later never counts."""
    first = rows[0] if rows else {}
    num = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
    if not (num(first.get("gain")) and first["gain"] > 0 and first.get("check") and first.get("want") in ("up", "down") and num(first.get("before"))):
        return None, "and no size (--gain) logged with a check in its first record"
    if e.get("late"): return None, "and its check was attached after landing, so its size isn't about that number"
    moved = [k for k in ("check", "want", "before", "gain", "control", "control_before") if any(k in r and r[k] != first.get(k) for r in rows)]
    if moved: return None, f"and its {', '.join(moved)} changed after it was logged, so its size isn't about that number"
    if first["want"] == "down" and first["before"] >= 0 and first["gain"] > first["before"]:
        return None, f"and the size it was logged with can't be reached: {first['before']:g} can't fall by {first['gain']:g}"
    if num(first.get("band")) and first["gain"] <= first["band"]:
        return None, f"and its own record calls a move of {first['band']:g} noise, as big as the {first['gain']:g} it was sized at"
    return first["gain"], None
INSEPARABLE_H = 6
REAL = ("held", "reverted", "reverted-candidate")
# R47e: a row that reads a number and changes nothing (a daily reading: i0233, i0240, i0292, i0296; no where, no commit) is no change
# to judge. A non-owner marks it with hive improve reading, a later row giving it kind "reading", and it is no longer owed a verdict;
# the lab's index counts it apart with the closings, under the same ceiling.
READING = "reading"

def closes(status, verdict):
    """Whether a closing verdict may land on a row now at status (the ledger fold and hive improve judge both ask)."""
    return status not in REAL + CLOSING and not (verdict == "unjudgeable" and status == "inconclusive")

def lands(status, rec):
    """Whether a judge record folds onto a row now at status. late-check's withdrawals (2026-11-10: a check written after landing
    had read held, and was withdrawn as unjudgeable 16 min later, i0001 and 31 more) are corrections of the reading, so they land."""
    return rec.get("verdict") not in CLOSING or rec.get("by") == "late-check" or closes(status, rec.get("verdict"))
MEASURE = re.compile(r"measure|metric|score|yardstick|benchmark|passes|pass rate|p&l|sharpe", re.I)

CHECK_TIMEOUT_S = 900  # was 120: a check over a week of transcripts (~35 GB) reads from disk for minutes, and at 120 s i0483 and i0488
                       # could never read (2026-12-04, ae727). Only the hourly timer waits that long: list --due skips a fresh hour's checks (AUTOJUDGE_FRESH_S)
AUTOJUDGE_FRESH_S = 3600  # list --due runs the checks itself only when the hourly autojudge hasn't run in this long
PAUSED_MAX = 0.25  # a pause over more than this share of a check's before or after window: the number reads the pause, not the change
PAUSED_WAIT = dt.timedelta(days=3)  # with autojudge_wait_cap on: a row this far past due stops waiting for an unpaused day. Tier holds kept
# every day 12-11..12-19 over PAUSED_MAX, so nothing was read for 8 days and a hand verdict was refused for want of the script's read (a8302 12-20).
# The read is recorded inconclusive (its reading kept), which opens the row to a hand verdict that can say what the pause did to the number.
WAIT_CAP_FLAG = "autojudge_wait_cap"  # core/config.json; off by default

def wait_cap_on():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(WAIT_CAP_FLAG))
    except (OSError, ValueError, AttributeError): return False

def waited_out(e, t):
    """True when the wait cap is on and row e is PAUSED_WAIT or more past its due time."""
    if not wait_cap_on(): return False
    try: return t - dt.datetime.fromisoformat(e["due_at"]) >= PAUSED_WAIT
    except (KeyError, ValueError, TypeError): return False

REREAD_FLAG = "autojudge_pause_reread"  # core/config.json; off by default. hive-meta 12-21 (a8f00): 12 of 44 owed rows got their one read in a
# window over PAUSED_MAX and stayed inconclusive for good. With it on, such a row is read once more when the planned window before now is calm.
REREAD_LATE = dt.timedelta(days=14)  # past this after due, a re-read would read everything landed since, not this change
FROM_START = re.compile(r"--from\b|--since-landing|\b20\d\d-\d\d-\d\d|datetime\(\s*20\d\d\s*,|\b1[6-9]\d{8}\b")  # a check that counts from a fixed start still holds the paused stretch however calm the last days are

def reread_on():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(REREAD_FLAG))
    except (OSError, ValueError, AttributeError): return False

TRACK_FLAG = "autojudge_track_checks"  # core/config.json; off by default. improve-survey 12-21 (k4678): all 104 scripts that ledger checks ran
# under projects/ sat outside ~'s backup (its .gitignore starts /*), so a check could change or vanish with no history. With it on, each pass
# force-adds such scripts to ~'s repo once; the starter's add -A then keeps their history like any tracked file.
CHECK_SCRIPT = re.compile(r"(?<![\w.-])(?:~/|\$HOME/|/home/[\w-]+/)?(projects/[\w./-]+\.(?:sh|mjs|js|py))(?![\w/-])")
TRACK_MAX = 1_000_000  # bytes; a check script is small, a bigger file named in a check is data, not the script

def track_on():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(TRACK_FLAG))
    except (OSError, ValueError, AttributeError): return False

def untracked_checks(items):
    """Scripts under ~/projects that a ledger check names and ~'s repo ignores: no nested repo holds them, and no copy is tracked."""
    cand = set()
    for e in items.values():
        for rel in CHECK_SCRIPT.findall(str(e.get("check") or "")):
            p = HOME / rel
            if ".." in Path(rel).parts or p.is_symlink() or not p.is_file(): continue
            try:
                if p.stat().st_size > TRACK_MAX: continue
            except OSError: continue
            if any((d / ".git").exists() for d in p.parents if d != HOME and HOME in d.parents): continue  # that repo keeps its own history
            cand.add(rel)
    if not cand: return []
    try: r = subprocess.run(["git", "-C", str(HOME), "check-ignore", "--stdin"], input="\n".join(sorted(cand)), capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired): return []
    return sorted(set(r.stdout.split()) & cand)  # check-ignore leaves tracked files out: they aren't subject to ignore rules

def track_checks(items):
    """git add -f each untracked check script; returns the paths added. A busy index (the starter's backup) is tried again next pass."""
    new = untracked_checks(items)
    if not new: return []
    try: r = subprocess.run(["git", "-C", str(HOME), "add", "-f", "--", *new], capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.TimeoutExpired): return []
    return new if r.returncode == 0 else []

def reread_window(e, r, t):
    """The window to re-read row e in, or None. r is its last judge record. Only a row the script left inconclusive because
    its after window read a pause (or it was read waited out) gets one more read: never one with a hand verdict since,
    a late check, a fixed check, a check that counts from a fixed start (--from or a date), a paused baseline (a later calm
    week can't fix a before number that read the pause), or a row more than REREAD_LATE past due.
    The read waits until the planned window before t (due minus landing, at least a day) is itself under PAUSED_MAX."""
    if e.get("status") != "inconclusive" or not e.get("check") or e.get("late") or e.get("fixed") or e.get("kind") == READING: return None
    if FROM_START.search(str(e["check"])): return None
    if r.get("by") != "check" or r.get("verdict") != "inconclusive" or r.get("reread"): return None
    pb, pa = (r.get("paused") or [0, 0])[:2]
    if pb > PAUSED_MAX or not (pa > PAUSED_MAX or r.get("waited")): return None
    try:
        at, due, first = (dt.datetime.fromisoformat(x) for x in (e["at"], e.get("due_at") or e["at"], r["at"]))
    except (KeyError, ValueError, TypeError): return None
    w = max(due - at, dt.timedelta(hours=24))
    if t - first < dt.timedelta(hours=24) or t - due > REREAD_LATE or paused_share(t - w, t) > PAUSED_MAX: return None
    return w


def pause_spans(t):
    """Every stretch before t the hive stood still: login pauses and holds (~/.hive/pauses.jsonl, holds.jsonl) and usage pauses (log.jsonl)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent)); import pauses
    return pauses, sorted(pauses.spans(STATE / "pauses.jsonl", until=t) + pauses.usage_spans(LOG, t, scaled=scaled_usage_on()), key=lambda x: x[:2])


SCALED_USAGE_FLAG = "pause_scaled_usage"  # core/config.json; off by default: a usage pause counts as stopped only for the share of runs that stopped (pauses.scale_by_starts)

def scaled_usage_on():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(SCALED_USAGE_FLAG))
    except (OSError, ValueError, AttributeError): return False


def paused_windows(e, t):
    """(before, after) paused shares of row e's windows: after is landing to the read at t; before is the same planned
    length ahead of landing, which the baseline read. ~/.hive/pauses.jsonl (core/pauses.py)."""
    try:
        pauses, sp = pause_spans(t)
        at, due = dt.datetime.fromisoformat(e["at"]), dt.datetime.fromisoformat(e.get("due_at") or e["at"])
        return pauses.share(at - max(due - at, dt.timedelta(hours=24)), at, sp=sp), pauses.share(at, t, sp=sp)
    except (ImportError, KeyError, ValueError, TypeError): return 0.0, 0.0


def recent_paused(t):
    """The larger paused share of the 24 h before t and of the last full UTC day before t. Over PAUSED_MAX, autojudge
    waits: many checks print yesterday's number, and a paused day's number is the pause, not the change."""
    try:
        (pauses, sp), d = pause_spans(t), t.replace(hour=0, minute=0, second=0, microsecond=0)
        return max(pauses.share(t - dt.timedelta(days=1), t, sp=sp), pauses.share(d - dt.timedelta(days=1), d, sp=sp))
    except (ImportError, KeyError, ValueError, TypeError): return 0.0


def paused_share(t0, t1):
    """The paused share of [t0, t1] (aware datetimes), 0..1; 0 when there is no record."""
    try:
        pauses, sp = pause_spans(t1)
        return round(pauses.share(t0, t1, sp=sp), 3)
    except (ImportError, ValueError, TypeError): return 0.0


def woke_thread():
    """HIVE_THREAD, else the agent's run record (a warm agent was booted before its post; a boxed agent's env never had it): as hive's woke_thread."""
    if (t := os.environ.get("HIVE_THREAD")): return t
    n = os.environ.get("HIVE_NAME", "").lower()
    if not re.fullmatch(r"[a-z0-9_-]+", n): return ""
    try: r = json.loads(open(os.path.expanduser(f"~/run/{n}.json")).read())
    except (OSError, ValueError): return ""
    return r.get("thread") or r.get("post") or ""

def now(): return dt.datetime.now(dt.timezone.utc)
def iso(t=None): return (t or now()).isoformat(timespec="seconds")

def span(s):
    m = re.fullmatch(r"(\d+)([mhdw])", s or "")
    if not m: sys.exit(f"bad span {s!r}: use 30m, 6h, 1d, 2w")
    return dt.timedelta(**{{"m": "minutes", "h": "hours", "d": "days", "w": "weeks"}[m[2]]: int(m[1])})

# While scoreboard() runs, the files several numbers read are parsed once and shared, and each core module is loaded once. Before, one
# snapshot parsed the board about ten times (its two windows, asks, goals, the summary's lint): 81 s and 1.4 GB on 2026-12-22.
# None outside scoreboard(), so every other caller reads fresh. The rows are shared: a reader that changes one must copy it first.
_ONCE = None

def shared(path): return _ONCE is not None and Path(path) in (LOG, BOARD, HOME / "asks.jsonl", HOME / "outcomes.jsonl")

def jsonl(path):
    if shared(path):
        k = ("rows", str(path))
        if k not in _ONCE: _ONCE[k] = _jsonl(path)
        return _ONCE[k]
    return _jsonl(path)

def core_mod(name):
    """core/NAME.py as a module; inside scoreboard() loaded once, with its own file reader handed the shared rows."""
    if _ONCE is not None and ("mod", name) in _ONCE: return _ONCE[("mod", name)]
    spec = importlib.util.spec_from_file_location(f"h2_{name}", CORE / f"{name}.py"); m = importlib.util.module_from_spec(spec); sys.modules[spec.name] = m; spec.loader.exec_module(m)
    if _ONCE is not None:
        _ONCE[("mod", name)] = m
        if name in ("asks", "goals"):
            own = m.jsonl; m.jsonl = lambda path: jsonl(path) if shared(path) else own(path)
            if name == "goals": m.asks_module = lambda: core_mod("asks")
        if name == "away":
            each = m.lines; m.lines = lambda path: (r for r in jsonl(path) if isinstance(r, dict)) if shared(path) else each(path)
    return m

def once(key, fn):
    """fn()'s value, worked out once per scoreboard() run."""
    if _ONCE is None: return fn()
    if key not in _ONCE: _ONCE[key] = fn()
    return _ONCE[key]

def _jsonl(path):
    out = []
    try:
        for line in path.open(errors="replace"):
            try: out.append(json.loads(line))
            except ValueError: pass
    except OSError: pass
    return out

def append(path, rec):
    with path.open("a") as f: f.write(json.dumps(rec, ensure_ascii=False) + "\n")

# ---------- ledger ----------

def append_new(rec):
    """Write a new entry under a number nobody else has. An entry is numbered from the ledger as it was before its check ran, and a check
    can take minutes: on 2026-12-22 two agents logged i0647 three minutes apart, ledger() folded the two into one, and the first change
    would have been judged by the second one's check. The lock covers this read and this write only, never a check."""
    with LEDGER.open("a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        items = ledger()
        if rec["id"] in items: rec["id"] = next_id(items)
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")

def ledger():
    """Improvements by id, last record wins; judge records fold into the entry they judge."""
    items = {}
    for r in jsonl(LEDGER):
        if r.get("judge"):
            e = items.get(r["judge"])
            if e and lands(e.get("status"), r):  # R47c: a closing never overwrites a reading (a late-check withdrawal does)
                e.update(status=r["verdict"], judged_at=r["at"], judged_by=r.get("by"), judged_why=r.get("why", ""))
            continue
        if r.get("id"):  # later rows (notes, corrections) add fields; when and by whom it landed stay the first row's (R47c review)
            old = items.get(r["id"], {})
            items[r["id"]] = {**old, **r, **{k: old[k] for k in ("at", "by") if old.get(k)}}
    # rsi-loop's landed wins count too: they're the measured ones
    for r in jsonl(RSI_LEDGER):
        if r.get("verdict") != "win": continue
        if "no land step" in str((r.get("land") or {}).get("why")): continue  # a rule won on a replay changed nothing live yet (heavyq n3, 12-26); whoever puts it in logs it
        i, proj = f"rsi-{r.get('arm')}", r.get("project")
        if proj and i in items and items[i].get("project") != proj:  # arm names repeat across projects (n1 in dupefind and jsonltally)
            i = f"rsi-{proj}-{r.get('arm')}"
        if i in items: continue
        at = r.get("at", "")
        try: rev = (dt.datetime.fromisoformat(at) + dt.timedelta(days=7)).date().isoformat()
        except ValueError: rev = ""
        kind = r.get("kind", "orientation")
        files = r.get("files") or ["orientation.md"]
        where = ", ".join("core/" + f for f in files)
        measure = "rsi-loop replay delivered score and cost (results/replay-*)" if r.get("gate") == "replay" else "rsi-loop bench passes and cost (results/)"
        if proj:  # a project code-variant: its gate is the project's spec checks, not the Sonnet orientation bench
            wins = re.findall(r"wins \[([^\]]*)\]", " ".join((r.get("numbers") or {}).get("lines") or []))
            where = f"projects/{proj}/"
            measure = f"`python3 projects/{proj}/gate.py check` live passes all checks, incl. won {wins[0] if wins else '?'}"
        # a project win's gate is a script, so the hourly autojudge reads it: failing live checks, 0 at landing, want down
        # (7 such rows sat overdue for a hand judge until 12-10; a regression now comes back as reverted-candidate)
        # the gate is the project's own spec tests, so a hive pause can't move it: fixed (5 such rows sat overdue 12-17..12-20 behind the pause gate)
        chk = {"check": f"python3 projects/{proj}/gate.py check | awk '/^live: /{{print $4-$2}}'", "want": "down", "before": 0.0,
               "due_at": f"{rev}T00:00:00+00:00", "fixed": True} if proj and rev and re.fullmatch(r"[\w.-]+", proj) else {}
        if chk and own_check_on() and (own := own_check(proj, re.findall(r"'([^']*)'", wins[0]) if wins else [])): chk.update(check=own, split=True)
        items[i] = {"id": i, "at": at, "by": "rsi-loop", "what": f"{kind}: {r.get('arm')} won " + ("the replay gate" if r.get("gate") == "replay" else "the benchmark") + (f" ({proj})" if proj else ""),
                    "where": where, "measure": measure, "baseline": r.get("why", ""), "revisit": rev, "status": "landed",
                    "commit": r.get("landed") or r.get("commit", ""), "thread": "rsi-loop", **({"project": proj} if proj else {}), **chk}
        for r2 in jsonl(LEDGER):  # a judge record for an rsi id
            if r2.get("judge") == i and lands(items[i].get("status"), r2): items[i].update(status=r2["verdict"], judged_at=r2["at"], judged_by=r2.get("by"), judged_why=r2.get("why", ""))
    return items

OWN_CHECK_FLAG = "rsi_own_check"  # core/config.json; off by default. hive-meta Reflection ladder, 12-22: since 12-10 every win of one
# rsi project carried the identical check command, so same_check tied them all together and each read 0 -> 0 but closed
# inconclusive ("shares its number"): 19 of the 48 inconclusive verdicts since 12-01, and no project win held after 12-14.

def own_check_on():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(OWN_CHECK_FLAG))
    except (OSError, ValueError, AttributeError): return False

def own_check(proj, names):
    """The check for one project win alone: how many of the spec checks it won fail on the live code now (0 = it still holds).
    No number at all, so never a held, when the gate dies or a check it won is no longer in the bench. None without plain names."""
    if not names or not all(re.fullmatch(r"\w+", n) for n in names): return None
    there = " && ".join(f"grep -q '^def c_{n}(' projects/{proj}/bench/checks.py" for n in names)
    return (f"set -o pipefail; {there} && python3 projects/{proj}/gate.py check | "
            f"awk '/^live: /{{s=1}} /^FAILING: ({'|'.join(names)})$/{{f++}} END{{if (s) print f+0}}'")

def due_groups(items, t=None):
    """Overdue landings, one list per item: landings linked by --also or a shared number (shares) are listed together,
    each only once its own revisit date has come."""
    today, out, seen = (t or now()).date().isoformat(), [], set()
    for e in sorted(items.values(), key=lambda e: e.get("at", "")):
        if e["id"] in seen or e.get("status") != "landed" or e.get("kind") == READING: continue
        g = [items[i] for i in [e["id"]] + judged_with(items, e) if i in items and items[i].get("status") == "landed" and items[i].get("kind") != READING]
        seen.update(x["id"] for x in g)
        g = [x for x in g if x.get("due_at", "") <= iso(t) and (x.get("revisit") or "9999") <= today]  # a check runs at its hour, not at the start of its day
        if g: out.append(g)
    return out

def waited_open(items):
    """Rows autojudge read as inconclusive under the wait cap (marked waited) with no judgement since: they leave
    due_groups, so list --due shows them apart until someone gives a hand verdict (a96c0's gap, 121920150328)."""
    last = {}
    for r in jsonl(LEDGER):
        if r.get("judge"): last[r["judge"]] = r
    return [items[i] for i, r in last.items() if r.get("waited") and i in items and items[i].get("status") == "inconclusive"]

WORSE_RULE_H = 24  # an agent that didn't build the change has this long to rule on a worse number; from then on list --due names it, which every keeper round reads

def worse_open(items, t=None):
    """Rows whose last word is a worse number, WORSE_RULE_H or longer ago: the change is still in, and being judged took the row off due_groups, so
    no list named it (blind-panel-1226 R13-6: since 12-16 seven of eight were ruled on within half an hour; i0716 stood 29 h, six older ones a month)."""
    by = iso((t or now()) - dt.timedelta(hours=WORSE_RULE_H))
    return [e for e in items.values() if e.get("status") == "reverted-candidate" and str(e.get("judged_at") or "") <= by]

TWICE, SAME_READING_H = 2, 1  # readings that couldn't show an effect: from the second on, someone who didn't log the change takes it out or writes why it stays

def twice_open(items):
    """Rows whose last word is inconclusive, read so TWICE or more, with no reason to stay written since: a change that couldn't be shown to do
    anything and is still on. Nothing took one out before (blind-panel-1226 R14-1, 2026-12-30: 22 such rows, and 14 of 1,172 core commits in 14
    days removed more than they added). It is named until judge ID reverted, or keep ID --why; a reading after a keep asks again. A verdict by
    hand within SAME_READING_H of the last one is a second look at the same number (a8302 wrote two on 12-20, 90 s after the script)."""
    n, last = {}, {}
    for r in jsonl(LEDGER):
        i, at = r.get("judge"), str(r.get("at") or "")
        if not i or r.get("verdict") != "inconclusive" or (i in last and hours_between(last[i], at) < SAME_READING_H): continue
        n[i], last[i] = n.get(i, 0) + 1, at
    return [items[i] for i, k in n.items() if k >= TWICE and i in items and items[i].get("status") == "inconclusive"
            and items[i].get("kind") not in (READING, "baseline") and str(items[i].get("kept_at") or "") < last[i]]

def hours_between(a, b):
    """Hours from ISO time a to b; without two readable times, too long to be one moment."""
    try: return (dt.datetime.fromisoformat(str(b)[:19]) - dt.datetime.fromisoformat(str(a)[:19])).total_seconds() / 3600
    except ValueError: return float("inf")

def overdue(items, t=None):
    return [e for g in due_groups(items, t) for e in g]

def next_id(items):
    n = max((int(i[1:]) for i in items if re.fullmatch(r"i\d+", i)), default=0) + 1
    return f"i{n:04d}"

OVERLAP_DAYS = 7  # floor: a landing this recent counts as open even when its revisit date has passed unjudged

def named_numbers(measure):
    """The numbers a measure names: snake_case names (stalled_threads, kb_recall_opened_pct), not script names (x_y.py)."""
    return set(re.findall(r"\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b(?!\.py)", (measure or "").lower()))

def overlaps(items, measure, t=None, skip=()):
    """Open landings whose measure names a number this measure names: {id: [numbers]}.
    Open = status landed and its revisit still ahead, or landed within OVERLAP_DAYS (revisit passed but unjudged)."""
    t = t or now()
    mine, t0, today, out = named_numbers(measure), t - dt.timedelta(days=OVERLAP_DAYS), t.date().isoformat(), {}
    if not mine: return out
    for e in items.values():
        if e.get("status") != "landed" or e["id"] in skip: continue
        shared = mine & named_numbers(e.get("measure"))
        if not shared: continue
        try: at = dt.datetime.fromisoformat(e.get("at", "").replace("Z", "+00:00"))
        except ValueError: at = None
        if str(e.get("revisit", "")) >= today or (at and at >= t0): out[e["id"]] = sorted(shared)
    return out

def links(e, items=None):
    """The ids e names in --also and shares; given the ledger, only those in it. R47e: i0281's --also holds a free-text case list
    ('case list: replay.py ...'), which read as a row with no landing time and refused every window placed apart from it."""
    ids = set(e.get("also") or []) | set(e.get("shares") or [])
    return ids if items is None else {i for i in ids if i in items}

def same_check(items, x):
    """Rows reading the very same check command over a window that overlaps x's: one number, so it can't credit either."""
    e = items.get(x, {})
    if not e.get("check"): return set()
    return {o["id"] for o in items.values() if o["id"] != x and o.get("check") == e["check"] and o.get("at", "") <= e.get("due_at", "") and e.get("at", "") <= o.get("due_at", "")}

def judged_with(items, e):
    """Ids judged together with e: its own --also and shares, rows on the same check, entries that named it in theirs, and theirs in turn.
    A --split row's check counts only its own cases, so only a row on the very same command ties it (rsi-lab "Shared-number landings")."""
    if e.get("split"): return sorted(same_check(items, e["id"]))
    seen, todo = {e["id"]}, [e["id"]]
    while todo:
        x = todo.pop()
        near = links(items.get(x, {}), items) | same_check(items, x) | {o["id"] for o in items.values() if x in links(o)}
        todo += sorted(near - seen); seen |= near
    return sorted(seen - {e["id"]})

# ---------- the measure as a command: a script judges it ----------

def check_env():
    return {"HOME": str(HOME), "PATH": f"{HOME}/.local/bin:{CORE}:" + os.environ.get("PATH", "/usr/bin:/bin"), "LANG": "C.UTF-8"}

GREP_COUNT_END = re.compile(r"""(?:^|[|;&])\s*[ef]?grep\s(?:'[^']*'|"[^"]*"|[^|;&'"])*$""")

JOURNAL_GREP = re.compile(r"""^\s*journalctl\s(?:'[^']*'|"[^"]*"|[^|;&'"])*?\s(?:-g|--grep)[\s=](?:'[^']*'|"[^"]*"|[^|;&'"])*\|""")   # journalctl -g also exits 1 when nothing matches

def clean_zero(cmd, r):
    """grep -c prints 0 and exits 1 when nothing matches: a number, not a failure (i0510 and i0594 could never read held on it).
    Only when everything before that grep succeeded, so a reader that died still fails the check. journalctl -g may exit 1 too: it does when
    it finds nothing, and a real failure of it says so on stderr, which fails the check above (not if the check hides stderr)."""
    if r.returncode != 1 or r.stdout.strip() != "0" or r.stderr.strip() or not GREP_COUNT_END.search(cmd): return False
    try: r = subprocess.run(["bash", "-c", cmd + "\necho \"pipe ${PIPESTATUS[*]}\""], cwd=HOME, env=check_env(), capture_output=True, text=True, timeout=CHECK_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError): return False
    first = "[01] " if JOURNAL_GREP.match(cmd) and "2>" not in cmd and "|&" not in cmd else "0 "
    return re.fullmatch(rf"0\npipe (?:{first}(?:0 )*)?1", r.stdout.strip()) is not None

def run_check(cmd):
    """(number, None), or (None, why not). The check must print exactly one number; it runs in ~ with nothing but HOME and PATH."""
    try: r = subprocess.run(["bash", "-c", cmd], cwd=HOME, env=check_env(), capture_output=True, text=True, timeout=CHECK_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as e: return None, f"did not finish: {type(e).__name__}"
    if clean_zero(cmd, r): return 0.0, None
    if r.returncode: return None, f"exit {r.returncode}: {r.stderr.strip()[-120:]}"
    try: n = float(r.stdout.strip())
    except ValueError: return None, f"printed {r.stdout.strip()[:60]!r}, not one number"
    return (n, None) if math.isfinite(n) else (None, f"printed {n}")

def read_check(e):
    """((number, control number or None), None), or (None, why not)."""
    n, err = run_check(e["check"])
    if n is None or not e.get("control"): return ((n, None), None) if n is not None else (None, err)
    c, err = run_check(e["control"])
    return ((n, c), None) if c is not None else (None, f"control: {err}")

UNIT_STARTED = "39f53479d3a045ac8e11786248231fbf"  # systemd's message id for "Finished X" (a oneshot that succeeded) and "Started X" (a service that came up)

def journal_reads(check):
    """[(units, the journalctl arguments that pick its journal and window)] for each journalctl -u in a check; [] when none is readable."""
    try: lex = shlex.shlex(check or "", posix=True, punctuation_chars=True); lex.whitespace_split = True; words = list(lex)
    except ValueError: return []
    out, i = [], 0
    while i < len(words):
        if os.path.basename(words[i]) != "journalctl": i += 1; continue
        units, keep, i = [], [], i + 1
        while i < len(words) and not set(words[i]) <= set("|;&()<>"):
            w, i = words[i], i + 1
            if w == "--user": keep.append(w); continue
            m = re.fullmatch(r"(--unit|--user-unit|--since|--until)=(.*)|(-[uSU])(.+)", w)
            if m: k, v = m[1] or m[3], m[2] if m[1] else m[4]
            elif w in ("-u", "--unit", "--user-unit", "-S", "--since", "-U", "--until") and i < len(words): k, v, i = w, words[i], i + 1
            else: continue
            if k in ("-u", "--unit", "--user-unit"): units.append(v)
            else: keep.append(("--since=" if k in ("-S", "--since") else "--until=") + v)
        if units: out.append((units, keep))
    return out

def never_ran(e):
    """Why a low count says nothing: the thing it counts failures of did not run after the change landed. None when it ran, or when the
    check doesn't show what to look for. A count of failure lines reads 0 on a dead timer just as it does on a fixed one."""
    if e.get("ran"):
        n, err = run_check(e["ran"])
        return f"its run count failed ({err})" if n is None else None if n > 0 else "its run count (--ran) reads 0"
    env = {**check_env(), "XDG_RUNTIME_DIR": os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"}
    try: landed = dt.datetime.fromisoformat(str(e.get("at"))).timestamp()
    except ValueError: landed = 0
    for units, keep in journal_reads(e.get("check")):
        for u in units:
            try:
                r = subprocess.run(["journalctl", *keep, "-u", u, f"MESSAGE_ID={UNIT_STARTED}", "-o", "json", "--output-fields=MESSAGE", "--no-pager"], cwd=HOME, env=env, capture_output=True, text=True, timeout=CHECK_TIMEOUT_S)
                if r.returncode: return f"the journal of {u} could not be read for finished runs"
                if any(int(json.loads(l)["__REALTIME_TIMESTAMP"]) / 1e6 >= landed for l in r.stdout.splitlines() if l.startswith("{")): continue
                up = subprocess.run(["systemctl", *[k for k in keep if k == "--user"], "is-active", u], env=env, capture_output=True, text=True, timeout=60)
                if up.stdout.strip() == "active": continue  # a service up since before the window
            except (OSError, ValueError, KeyError, subprocess.SubprocessError) as x: return f"the journal of {u} could not be read for finished runs ({type(x).__name__})"
            return f"{u} finished no run in the window since landing"
    return None

UNIT = re.compile(r"\W*(?:[\w-]+ ){0,2}(?:minutes|hours|seconds|percent|share|average|median|mean|ratio)\b", re.I)
def not_count(e):
    """Why a row's number isn't a count of things that happened: "fixed" (a test result, no chance in it), "rate" (a share, an average, a
    time: --rate, or its measure opens with the unit), None when it may be one."""
    return "fixed" if e.get("fixed") else "rate" if e.get("rate") or UNIT.match(e.get("measure") or "") else None

def noise(base, after, how=None, logged=None):
    """The move that counts as noise when the row states no band: 5% of the baseline, and for a count also 2 x sqrt(before + after), about
    what two counts of the same thing differ by with nothing changed (blind-panel-1226 R13-2: 60 of the 100 whole-number helds the script had
    given were inside it). A count is whole numbers of 0 or more on a row not_count() lets through (how); logged is the row's own before when base was moved by its control."""
    count = not how and all(x >= 0 and float(x).is_integer() for x in (base if logged is None else logged, after))
    return max(abs(base) * 0.05, 2 * math.sqrt(max(base, 0) + after) if count else 0)

def score(base, after, want, band=None, how=None, logged=None):
    """The verdict for a move from base to after: held or worse only past the band, noise() unless stated. Inside it a number says
    nothing, so inconclusive; that takes in a count that stayed at 0, which didn't move. A fixed test that has to stay at 0 and does, holds."""
    if how == "fixed" and want == "down" and base == after == 0: return "held"
    band = noise(base, after, how, logged) if band is None else band
    gain = (after - base) if want == "up" else (base - after)
    return "held" if gain > band else "reverted-candidate" if gain < -band else "inconclusive"

def check_fields(a):
    if a.want not in ("up", "down"): sys.exit("hive improve: --check needs --want up|down, the way the number should move.")
    return {"check": a.check, "want": a.want, **({"band": a.band} if a.band is not None else {}), **({"rate": True} if getattr(a, "rate", False) else {}), **({"fixed": True} if getattr(a, "fixed", False) else {}), **({"ran": a.ran} if getattr(a, "ran", None) else {})}

def autojudge(post=True, t=None):
    """Judge every landed change whose check is due, with no model and no agent. Runs hourly after hive outcomes grade and at
    hive improve list --due. Never reverts: a number that got worse is named to its owner in thread improve."""
    STATE.mkdir(exist_ok=True)
    with (STATE / "autojudge.lock").open("w") as lock:
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: return []  # another run is on it
        t, items, out, rp = t or now(), ledger(), [], None
        last = {r["judge"]: r for r in jsonl(LEDGER) if r.get("judge")} if reread_on() else None
        for e in sorted(items.values(), key=lambda e: e.get("at", "")):
            rr = None
            if e.get("status") != "landed":
                if last is None or e.get("status") != "inconclusive": continue
                rp = recent_paused(t) if rp is None else rp
                if rp > PAUSED_MAX or (rr := reread_window(e, last.get(e["id"], {}), t)) is None: continue  # a re-read waits for a calm day, never waits out
            elif not e.get("check") or e.get("due_at", "") > iso(t) or str(e.get("revisit") or "") > iso(t)[:10]: continue
            rp = recent_paused(t) if rp is None else rp
            waited = rr is None and not e.get("fixed") and rp > PAUSED_MAX
            if waited and not waited_out(e, t): continue  # a check that reads "the last day" would read the pause itself (i0243 read 11-12, paused all day): wait for a full day; a fixed check reads a result file, not a day
            base, (after, err) = e.get("before"), read_check(e)
            try: retries_over = t - dt.datetime.fromisoformat(e["due_at"]) >= dt.timedelta(days=1)
            except (KeyError, ValueError): retries_over = True
            if after is None and (rr is not None or not retries_over): continue  # a check that fails once gets a day of hourly retries; a failed re-read tries next hour (REREAD_LATE bounds it)
            if after is not None and base is not None and e.get("control") and e.get("control_before"): base = base * after[1] / e["control_before"]  # what the untouched thing says would have happened anyway
            control = after[1] if after is not None else None; after = after[0] if after is not None else None
            reading = "inconclusive" if after is None or base is None else score(base, after, e.get("want"), e.get("band"), not_count(e), e.get("before"))
            stood = began_at_zero(e) if reading == "reverted-candidate" else None
            if stood is not None and after < stood: reading = "inconclusive"
            else: stood = None
            idle = never_ran(e) if reading == "held" and e.get("want") == "down" else None
            if idle and not retries_over: continue  # its next run may still come: a day of hourly retries, as for a failed check
            if idle: reading = "inconclusive"
            why = (f"check failed: {err}" if after is None else "no baseline" if base is None else f"{e.get('want')}: {e.get('before'):g} -> {after:g}" + (f" (expected {base:g} from control {e['control_before']:g} -> {control:g})" if e.get("control") else "") + (f" (noise band {e['band']:g})" if e.get("band") is not None else f" (a move of up to {noise(base, after, not_count(e), e.get('before')):.3g} is noise)" if reading == "inconclusive" and not idle and stood is None else ""))
            if stood is not None: why += f"; the 0 at landing was a count that had just begun: the row's baseline says it stood at {stood:g}, so {after:g} is not worse. Not a pass either, the two may count different stretches: someone who didn't build it reads both and records held or reverted by hand"
            seen = None if after is None or base is None else (after - base if e.get("want") == "up" else base - after)
            sized = seen is not None and isinstance(e.get("gain"), (int, float)) and not e.get("late")  # a check attached later is not the number the size was written for
            if sized: why += f"; sized at {e['gain']:g} before landing, came to {seen:g}" + (" net of the control" if e.get("control") else "")
            if not e.get("late"): why += "".join(f"; {label}: {str(e[k])[:100]}" for k, label in (("needs", "rests on"), ("beats", "to beat")) if e.get(k))
            if idle: why += f"; {idle}, so the low count is not a pass"
            # a worse number with a run count of 0 stays a revert candidate, since a broken change can zero its own count, but the reader is told (i0618: 0 -> 2 by crashes the change had no part in)
            if reading == "reverted-candidate" and e.get("ran") and run_check(e["ran"])[0] == 0: why += "; its run count reads 0: either its case never came up and something else moved the number, or the change stopped the runs, so find out which before reverting"
            # a failure count that did not move while its case came up is the fix not showing, not the pause (i0594: 1 -> 1, and the reason read "88% paused")
            cases = run_check(e["ran"])[0] if e.get("ran") and reading == "inconclusive" and e.get("want") == "down" and base and after else None
            if cases: why += f"; its case came up (run count {cases:g}) and the failure still shows, with no clear drop: read what still fails, it may be another fault the check also counts"
            w, v = judged_with(items, e), reading
            pb, pa = paused_windows(e, t)
            if rr is not None: pa, why = paused_share(t - rr, t), why + f"; re-read on the {round(rr.total_seconds() / 86400, 1):g} days before now, {round(100 * paused_share(t - rr, t))}% paused, after a first read the pause left inconclusive ({REREAD_FLAG})"
            # A fall after a mostly paused week, read over a calm one, stays inconclusive: a pause can make a count as well as hide one (a backlog, a wait it lengthened,
            # events only a pause causes: i0614). For a plain count the reason gives the fall with the paused share off, so the hand read is quick (R114h, review 123023445f8f).
            plain = not (e.get("control") or e.get("late") or w or waited or rr is not None) and not_count(e) is None and None not in (base, after) and float(base).is_integer() and float(after).is_integer()
            fell = plain and reading == "held" and e.get("want") == "down" and pa <= PAUSED_MAX < pb and score(base * (1 - pb), after, "down", e.get("band"), None, e.get("before")) == "held"
            if max(pb, pa) > PAUSED_MAX:  # a count reads the pause; a rate or paired comparison loses sample, not meaning (ae868, 11131132a3fd): noted, kept
                why += f"; window {round(100 * max(pb, pa))}% paused ({'before' if pb >= pa else 'after'} landing)" + (", a fixed result file, so the pause doesn't touch the number" if e.get("fixed") else ", a rate, so the reading stands on a smaller sample" if e.get("rate") else ", which does not explain a failure that came up after landing" if cases and pa <= PAUSED_MAX else ", so the number reads the pause")
                if fell: why += f"; with the paused share off the old number ({base * (1 - pb):.3g} -> {after:g}) the fall is still clear of the noise. Before a hand held, ask whether a pause could have raised the old number"
                if not e.get("rate") and not e.get("fixed"): v = "inconclusive"
            if waited: v, why = "inconclusive", why + f"; read {PAUSED_WAIT.days} days or more past due while the last day was {round(100 * rp)}% paused, so this {reading} reading is not a verdict: a hand verdict may follow ({WAIT_CAP_FLAG})"
            if e.get("late"): v, why = "inconclusive", why + f"; the check was written after landing, so this read {reading} is not a verdict"
            if w: v, why = "inconclusive", why + f"; shares its number with {', '.join(w)}, so this cannot credit one change"
            if rr is not None and [r for r in jsonl(LEDGER) if r.get("judge") == e["id"]][-1:] != [last.get(e["id"])]: continue  # a hand verdict landed while checks ran: it stands
            append(LEDGER, {"judge": e["id"], "at": iso(t), "by": "late-check" if e.get("late") else "check", "verdict": v, "reading": reading, "why": why, "before": e.get("before"), "after": after,
                            **({"gain_expected": e["gain"], "gain_seen": round(seen, 6)} if sized else {}), **({"with": w} if w else {}), **({"paused": [round(pb, 3), round(pa, 3)]} if max(pb, pa) > 0 else {}), **({"waited": True} if waited else {}), **({"reread": True} if rr is not None else {})})
            out.append((e, v if not (waited and reading == "reverted-candidate") else "waited-worse", why))
        if joint_on(): out += joint_verdicts(t)  # off until rsi-lab-challenge rules on it (rsi-lab goals.md, joint verdicts)
        if track_on(): track_checks(items)  # a check script under projects/ gets history in ~'s backup (TRACK_FLAG)
    bad = [(e, why) for e, v, why in out if v in ("reverted-candidate", "waited-worse")]  # a worse number read through a pause is still named to its owner
    out = [(e, "inconclusive" if v == "waited-worse" else v, why) for e, v, why in out]
    if bad and post:
        owner = lambda e: "@" + e["by"] if re.fullmatch(r"[a-z][0-9a-f]{4}", str(e.get("by"))) else str(e.get("by"))
        by = iso((t or now()) + dt.timedelta(hours=WORSE_RULE_H))[:16] + "Z"
        body = (f"A check says these changes made their number worse. Nothing was reverted. By {by} an agent that didn't build the change runs its check again (one reading can be noise) and records `hive improve judge ID reverted --why ...` or `held --before N --now N --why ...`; "
                "the owner may record reverted, but not held. " if worse_needs_other() else
                f"A check says these changes made their number worse. Nothing was reverted; by {by} each owner runs the check again (one reading can be noise), decides, and records `hive improve judge ID reverted --why ...` or `held --before N --now N --why ...`. ") + "One nobody has ruled on by then is on every keeper round's list.\n" + "\n".join(f"- {e['id']} {owner(e)}: {why}. {e.get('what', '')[:100]}" for e, why in bad)
        subprocess.run([sys.executable, "-I", str(Hive), "post", "--thread", "improve"], input=body, text=True, capture_output=True, env={**os.environ, "HIVE_NAME": "improve-judge"})
    return out

WORSE_FLAG = "worse_needs_other"  # core/config.json; off by default. hive-meta self-change-verdicts (a8f00 12-16): a held on a worse
# reading came from the change's own builder in 16 of 22 answers 11-20..12-10, because the improve-judge post asked each owner to decide.
# With it on, the post asks for an agent that didn't build the change, and judge refuses an owner's --self held on a reverted-candidate row
# (an owner's reverted stays open: agreeing the change made things worse needs no second reader).

def worse_needs_other():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(WORSE_FLAG))
    except (OSError, ValueError, AttributeError): return False

JOINT_READ_GAP = dt.timedelta(days=7)  # rung 199 (2): a group is read by hand at most once a week, pass or fail
JOINT_FLAG = "joint_verdicts"  # core/config.json; off by default

def joint_on():
    try: return bool(json.loads((CORE / "config.json").read_text()).get(JOINT_FLAG))
    except (OSError, ValueError, AttributeError): return False

def joint_groups(items=None):
    """[(verdict, ids)]: rows the script left inconclusive only because they share one number, where every row in the
    judged_with group read the same real verdict on its own check. One move of one number cannot credit one change, but it
    can credit the group: rsi-lab 11-26, 12 of the 20 rows due in a week and not known were shared-number rows. A row
    whose window read the pause (as autojudge decides it), a late check, a hand verdict, or a member not yet read keeps
    the whole group out, and so does a group whose readings differ."""
    items = items if items is not None else ledger()
    last = {}
    for r in jsonl(LEDGER):
        if r.get("judge"): last[r["judge"]] = r
    def clean(i):
        e, r = items.get(i, {}), last.get(i, {})
        if e.get("status") != "inconclusive" or r.get("by") != "check" or r.get("verdict") != "inconclusive" or not r.get("with") or r.get("reading") not in REAL or r.get("waited"): return None  # a waited-out read is no verdict (autojudge_wait_cap)
        p = r.get("paused") or [0, 0]
        if max(p) > PAUSED_MAX and not e.get("rate") and not e.get("fixed"): return None
        return r["reading"]
    out, seen = [], set()
    for i in sorted(items):
        if i in seen or clean(i) is None: continue
        g = sorted({i} | set(judged_with(items, items[i])))
        seen |= set(g)
        rs = {clean(x) for x in g}
        if len(g) > 1 and len(rs) == 1 and None not in rs: out.append((rs.pop(), g))
    return out

def joint_verdicts(t=None, write=True):
    """Write each joint group's verdict on every row in it, by "joint", with the group in "joint": a held here says the
    changes held together, and credits none of them alone."""
    t, items, out = t or now(), ledger(), []
    for v, g in joint_groups(items):
        for i in g:
            why = f"{v} jointly with {', '.join(x for x in g if x != i)}: every row sharing this number read {v} on its own check, so this credits the group, not one change"
            if write: append(LEDGER, {"judge": i, "at": iso(t), "by": "joint", "verdict": v, "reading": v, "why": why, "joint": g})
            out.append((items[i], v, why))
    return out

def inseparable_why_not(items, e):
    """None when e shares its number with a row that landed within INSEPARABLE_H of it or that read reverted, else why not."""
    w = judged_with(items, e)
    if not w: return "it shares its number with no row"
    def t(x):
        d = dt.datetime.fromisoformat(str(x).replace("Z", "+00:00")); return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
    rev = {r["judge"] for r in jsonl(LEDGER) if r.get("judge") in w and "reverted" in (str(r.get("verdict")) + str(r.get("reading")))}
    for i in w:
        o = items[i]
        if o.get("status") in ("reverted", "reverted-candidate") or i in rev: return None
        try:
            if abs(t(o["at"]) - t(e["at"])) <= dt.timedelta(hours=INSEPARABLE_H): return None
        except (KeyError, ValueError): pass
    return f"none of {', '.join(w)} landed within {INSEPARABLE_H} h of it or read reverted, so a window apart may exist (hive improve judge --apart)"

def joint_read(i, t=None, write=True):
    """hive improve joint --read ID (rung 198 a): a non-owner of every row in ID's group reruns each row's own check now. The
    group is held jointly, once in held_share, only when every row has a check, every one moved its wanted way past its
    before, no row's window is more than PAUSED_MAX paused, and every row is inconclusive now. [(row, verdict, why)], or exits why not."""
    t, items = t or now(), ledger()
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    e = items.get(i)
    if not e: sys.exit(f"hive improve joint: no improvement {i}")
    g = sorted({i} | set(judged_with(items, e)))
    if len(g) < 2: sys.exit(f"hive improve joint: {i} shares its number with no row, so it has its own verdict (hive improve judge).")
    if me in ("check", "late-check", "joint"): sys.exit(f"hive improve joint: {me} is a script's name; a read by hand signs with yours.")
    mine = [x for x in g if items[x].get("by") == me]
    if mine: sys.exit(f"hive improve joint: {', '.join(mine)} was logged by you; the joint read is by a non-owner of every row in {', '.join(g)}.")
    if not write: sys.exit("hive improve joint: a --read is always on the record (pass or fail), so there is no --dry read.")
    since = iso(t - JOINT_READ_GAP)
    last = [r for r in jsonl(LEDGER) if r.get("joint_read") and r.get("judge") in g and str(r.get("at", "")) >= since]
    if last: sys.exit(f"hive improve joint: {last[-1]['judge']} was read jointly at {last[-1]['at']} ({last[-1]['verdict']}); a group is read at most once in 7 days, so it can't be re-read until it happens to read held.")
    pre = [f"{x} has no check" if not items[x].get("check") else f"{x} reads {items[x].get('status')}, not inconclusive" if items[x].get("status") != "inconclusive"
           else f"{x} has no before or want" if items[x].get("before") is None or items[x].get("want") not in ("up", "down") else None for x in g]
    # a landed row is the script's to read first; a held, reverted or closed one has its verdict; a row with no check can never pass: nothing is read, so nothing is written
    if any(pre): sys.exit(f"hive improve joint: no joint read of {', '.join(g)}: " + "; ".join(x for x in pre if x))
    reads, bad = {}, []
    for x in g:
        o = items[x]
        n, err = read_check(o)
        if n is None: bad.append(f"{x}'s check did not read: {err}"); reads[x] = (None, 0.0, 0.0); continue
        base = o["before"] * n[1] / o["control_before"] if o.get("control") and o.get("control_before") else o["before"]
        v = score(base, n[0], o["want"], o.get("band"), not_count(o), o["before"])
        pb, pa = paused_windows(o, t)
        if v != "held": bad.append(f"{x} {o['want']}: {o['before']:g} -> {n[0]:g} reads {v}")
        elif max(pb, pa) > PAUSED_MAX: bad.append(f"{x}'s window is {round(100 * max(pb, pa))}% paused")
        reads[x] = (n[0], pb, pa)
    if bad:  # rung 199 (2): the failed read is on the record, each row with its number, so the next read is a week off
        for x in g:
            n = reads[x][0]; o = items[x]
            append(LEDGER, {"judge": x, "at": iso(t), "by": me, "verdict": "inconclusive", "reading": "inconclusive", "before": o["before"], "after": n, "joint": g, "joint_read": True,
                            "why": f"joint read by {me} did not pass: " + "; ".join(bad) + f"; this row {o['want']}: {o['before']:g} -> " + (f"{n:g}" if n is not None else "no reading") + "; the group can be read again after 7 days"})
        sys.exit(f"hive improve joint: no joint verdict for {', '.join(g)}: " + "; ".join(bad) + ". Written as inconclusive on each row; the group can be read again in 7 days.")
    out = []
    for x in g:
        n, pb, pa = reads[x]; o = items[x]
        why = (f"held jointly with {', '.join(y for y in g if y != x)}, read by {me} at {iso(t)}: {o['want']}: {o['before']:g} -> {n:g} on its own check now, every row in the group moved its wanted way"
               f" (paused {round(100 * pb)}%/{round(100 * pa)}%), so this credits the group, not one change")
        if write: append(LEDGER, {"judge": x, "at": iso(t), "by": me, "verdict": "held", "reading": "held", "why": why, "before": o["before"], "after": n, "joint": g, "joint_read": True})
        out.append((o, "held", why))
    return out

def cmd_joint(a):
    if a.read:
        if not joint_on(): sys.exit(f"hive improve joint: off ({JOINT_FLAG} in core/config.json)")
        out = joint_read(a.read, write=not a.dry)
        for e, v, why in out: print(e["id"], v, why)
        return
    if not a.dry and not joint_on(): sys.exit(f"hive improve joint: off ({JOINT_FLAG} in core/config.json); --dry lists what it would write")
    out = joint_verdicts(write=not a.dry)
    for e, v, why in out: print(e["id"], v, why)
    if not out: print("no joint verdicts")

def autojudge_fresh():
    try: return (now() - dt.datetime.fromisoformat((STATE / "autojudge.ran").read_text().strip())).total_seconds() < AUTOJUDGE_FRESH_S
    except (OSError, ValueError): return False

def cmd_autojudge(a):
    out = autojudge(post=not a.no_post)
    try: (STATE / "autojudge.ran").write_text(iso(now()))
    except OSError: pass
    for e, v, why in out: print(e["id"], v, why)
    if not out: print("no checks due")

def cmd_attach(a):
    """Give a logged change a check after the fact. Its number is recorded, but it is late-check and inconclusive, never held: the scorer is not chosen after the change."""
    e = ledger().get(a.id)
    if not e or not re.fullmatch(r"i\d+", a.id): sys.exit(f"hive improve attach: no improvement {a.id}")
    if e.get("status") != "landed": sys.exit(f"hive improve attach: {a.id} already has a verdict ({e.get('status')})")
    rec, n = {"id": a.id, "late": True, **check_fields(a)}, a.before
    if n is None:
        n, err = run_check(a.check)
        if n is None: sys.exit(f"hive improve attach: the check doesn't work yet ({err})")
    rec.update(before=n, due_at=max(iso(now() if a.before is not None else now() + span("48h")), str(e.get("revisit") or "")[:10] + "T00:00:00+00:00"))
    append(LEDGER, rec); print(f"{a.id}: check attached, before {n:g}, due {rec['due_at']}")

def cmd_num(a):
    """One number from the scoreboard's snapshots, for a --check: the latest, or the mean over --from .. --to."""
    v = [s[a.field] for s in jsonl(SNAPS) if s.get("since") == "1d" and isinstance(s.get(a.field), (int, float)) and (a.frm or "") <= s.get("at", "") and (not a.to or s.get("at", "") <= a.to)]
    if not v: sys.exit(f"hive improve num: no snapshot has {a.field} in that window")
    print(f"{sum(v) / len(v):.4g}" if a.frm or a.to else v[-1])

NAMES_FILE = re.compile(r"(?<![\w/.~-])((?:~/|/|[\w.-]+/)?[\w./-]*\w\.(?:jsonl|json|csv|md|txt|log|py|sh))\b")
READ_CMDS = r"hive (?:progress|read|search|who|asks|improve|outcomes|stalled|summary|waits|focus|goals|show)|kb (?:find|stats|due|recall|miss)"  # real read-only subcommands: "the kb has it" or "hive is paused" is prose, not a command
NAMES_CMD = re.compile(r"\b((?:" + READ_CMDS + r")(?: [a-z][\w-]*)?(?: --?[\w-]+(?: \S+)?)*|(?:jq|grep|wc|sqlite3) [^,;()`]*[\w'\"])")

FIXED_READ = re.compile(r"^(?:cat|grep|egrep|wc|head|tail|jq|awk|sed|sort|uniq|cut|tr|python3?(?:\s+-I)?\s+\S*gate\.py)\b")
FIXED_MOVING = re.compile(r"\b(?:date|now|time\.time|since|--days|today|log\.jsonl|board\.jsonl|runs\.jsonl|hive|kb)\b|~/\.hive|\.hive/|\$\(")
def fixed_hint(check):
    """Whether a check only reads a fixed result file: each piped part is cat/grep/wc/head/tail/jq/awk/... or a gate.py run, it names a path under
    projects/, and nothing in it reads the clock or a growing log. Such a row is judged through a hive pause only if marked --fixed (i0597)."""
    c = str(check or "").strip()
    if not c or FIXED_MOVING.search(c) or not re.search(r"(?:^|[\s<'\"])(?:~/|/home/\w+/)?projects/[\w.-]+/\S+", c): return False
    parts = [p.strip() for p in re.split(r"\|", re.sub(r"^cd\s+\S+\s*&&\s*", "", c))]
    return all(p and FIXED_READ.match(p) for p in parts)

def check_hint(why):
    """A --check that could read what a --no-check reason names (a command or a file), or None. A hint, never a refusal
    (ae868, 11131125b13a): a refusal keyed on wording blocks honest cases and teaches people to word around it."""
    code = next((c for c in re.findall(r"`([^`\n]+)`", why or "") if " " in c.strip()), None)  # backtick pairs in order: the text between `a` and `b` is prose
    if code: return code.strip().rstrip(",.;:")
    m = NAMES_CMD.search(why or "")
    if m: return m.group(1).strip().rstrip(",.;:")
    f = NAMES_FILE.search(why or "")
    if f: return f"wc -l < {f.group(1)}" if f.group(1).endswith((".jsonl", ".csv", ".log", ".txt")) else f"grep -c PATTERN {f.group(1)}"
    return None

def linked_record(items, since="2026-11-11"):
    """(n, m): landings since `since` that were linked at logging (shares or also), have a verdict, and carry no --split;
    m of them ended inconclusive. 9 of the 12 shared-number inconclusives since 11-11 were linked at landing (rsi-lab REPORT.md)."""
    done = [e for e in items.values() if e.get("at", "") >= since and links(e) and not e.get("split")
            and e.get("status") in ("held", "reverted", "reverted-candidate", "inconclusive")]
    return len(done), sum(e["status"] == "inconclusive" for e in done)

def not_begun(check, t=None):
    """The first date or time a check names that hasn't come yet (a window not begun reads 0 at log time), or None."""
    t = iso(t)
    for m in re.finditer(r"(?<!\d)(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d))?", check or ""):
        d = m.group(1) + ("T" + m.group(2) if m.group(2) else "")
        if d > t[:len(d)]: return d
    return None

def false_zero(check, baseline="", rate=False, t=None):
    """Why a 0 read at landing, on a number wanted up, is likely "nothing counted yet" and not where the number stood; None when nothing says so.
    From 0 any later reading passes as held (R129f, 2026-12-30: 43 of 451 rows wanted up from 0; i0557 read held on 0 -> 11 when it had stood at 10)."""
    m = re.match(r"\s*[~<>]?\s*(\d+(?:\.\d+)?)", str(baseline or ""))
    if m: return f"--baseline says it stood at {m.group(1)}" if float(m.group(1)) else None  # a stated 0 is taken at its word
    t = dt.datetime.fromisoformat(iso(t)); day = t.date()
    for m in re.finditer(r"(?<!\d)(\d{4}-\d\d-\d\d)(?!\d)", check or ""):
        try: d = dt.date.fromisoformat(m.group(1))
        except ValueError: continue
        if d >= day - dt.timedelta(days=1): return f"it counts from {m.group(1)}, so nothing from before the change is in it"
    return "a share reads 0 when it has no cases yet" if rate else None

def began_at_zero(e):
    """The number a row's baseline says it stood at, when its check read 0 at landing on a number wanted down; None when the 0 may be real.
    From 0 a count wanted down can only read worse (12-31: i0702, 28 to 15, and i0699, 100 to 67.8, were both posted as worse; seven earlier
    rows like them went the same way and none was reverted by hand). A --fixed check that reads 0 is a repair that has to stay at 0."""
    if e.get("want") != "down" or e.get("before") != 0 or e.get("fixed") or e.get("before_check") or e.get("from_zero") or e.get("late"): return None
    m = re.match(r"\s*[~<>]?\s*(\d+(?:\.\d+)?)", str(e.get("baseline") or ""))
    return float(m.group(1)) or None if m else None

def partner_number(items, ids, check, before):
    """(id, why) for the first linked row whose check is this command (comments and spacing aside) or prints the same number now, else None.
    The same test --split refuses on (review a97fa); a 0 reading matches too often to tell anything."""
    norm = lambda c: " ".join(re.sub(r"\s#.*$", "", c or "").split())
    rows = [(i, items[i]["check"]) for i in sorted(ids) if items.get(i, {}).get("check")]
    for i, c in rows:  # review a0b24: the free match first, before running any partner's check (each up to CHECK_TIMEOUT_S)
        if norm(c) == norm(check): return i, f"{i} reads the same command ({c!r})"
    for i, c in rows:
        if before != 0 and run_check(c)[0] == before: return i, f"{i}'s check prints the same number now ({before:g})"
    return None

def cmd_log(a):
    items = ledger()
    if a.split and not a.check: sys.exit("hive improve log: --split says the --check counts only this change's own cases; give the --check.")
    if a.split and a.shared: sys.exit("hive improve log: --split says the check counts only this change's cases and --shared says it reads the shared number; give one.")
    if a.split and a.also: sys.exit("hive improve log: --also judges it together with those rows and --split judges it apart; give one.")
    if a.expect and not a.check:  # a gain no number reads (the person 11101138a853, 2026-11-10): written down before it lands, read by someone else at the revisit
        a.measure, a.no_check = a.measure or "judged: " + a.expect, a.no_check or "a gain read by eye, not by a number"
    if not a.measure: sys.exit("hive improve log: say how anyone will know it worked. --measure with --check CMD when a command can print the number; when the gain is one a reader sees and no number reads, --expect 'what will be visibly better, who could see it, and what would count as not better', and someone who didn't build it judges that at the revisit.")
    if a.control and not a.check: sys.exit("hive improve log: --control needs --check.")
    if (a.before_check or a.from_zero) and not a.check: sys.exit("hive improve log: --before-check and --from-zero need --check.")
    if a.ran and not a.check: sys.exit("hive improve log: --ran needs --check.")
    if not a.check and not a.no_check: sys.exit("hive improve log: give --check CMD --want up|down, a command that prints the number now, so a script judges the change at its revisit and nobody grades their own. Written later it can't be a verdict. If no command can read this number, say why with --no-check WHY; if the gain is not a number at all, use --expect instead of forcing one.")
    if a.kind == "behaviour" and a.check and not a.control: sys.exit("hive improve log: a change meant to shift behaviour is compared against something it didn't touch: add --control CMD, printing the same number for that.")
    a.needs, a.beats = ((x or "").strip() or None for x in (a.needs, a.beats))
    if a.gain is not None and not (math.isfinite(a.gain) and a.gain > 0): sys.exit("hive improve log: --gain is a size, above 0, in the check's own units; --want says which way.")
    rev, fields = a.revisit or ("48h" if a.check and a.kind != "behaviour" else "7d"), {}
    if a.check:
        fields = {**check_fields(a), **({"kind": a.kind} if a.kind else {})}; fields["before"], err = run_check(a.check)
        if err: sys.exit(f"hive improve log: the check doesn't work yet ({err}). It must print one number, now, in ~.")
        d = not_begun(a.check) if fields["before"] == 0 and fields.get("want") == "down" else None
        if a.before_check and a.from_zero: sys.exit("hive improve log: --before-check gives the number from before the change and --from-zero says that number is 0; give one.")
        if (a.before_check or a.from_zero) and fields["before"] != 0: sys.exit(f"hive improve log: the check already reads {fields['before']:g} now, and that is the number the revisit is compared with; --before-check and --from-zero are only for a check that reads 0 at landing.")
        if a.before_check:
            fields["before_check"] = a.before_check; fields["before"], err = run_check(a.before_check)
            if err: sys.exit(f"hive improve log: the --before-check doesn't work yet ({err}). It must print one number, now, in ~.")
            d = None
        elif a.from_zero: fields["from_zero"] = a.from_zero
        elif fields["before"] == 0 and a.want == "up" and (z := false_zero(a.check, a.baseline, a.rate)):
            sys.exit(f"hive improve log: not logged yet. The check reads 0 now and you want it up, so any later reading would pass as held, but {z}. The revisit is compared with what the check reads now, not with --baseline."
                     " Log again with --before-check CMD, the same count over a stretch of the same length that ended at the landing; or, if the number really stood at 0, with --from-zero 'WHY'.")
        if d: sys.exit(f"hive improve log: the check reads 0 now and you want it down, so it can never read held: it counts from {d}, which hasn't come, and the revisit is compared with this 0, not with --baseline (i0450 read 0 -> 51 as worse against a baseline of 100). Not logged. Count a rolling window that ends now (the last 24 h, the last 7 days), so it reads the baseline today and the change at the revisit; or give --before-check CMD, the same count over a stretch of the same length that ended at the landing.")
        elif not a.before_check and (z := began_at_zero({**fields, "baseline": a.baseline})):
            print(f"note: the check reads 0 now and --baseline says it stood at {z:g}. The revisit is compared with the 0, so it can't read held, and a number under {z:g} gets no verdict from the script. If the 0 is a count that has just begun, log it with --before-check CMD, the same count over a stretch of the same length that ended at the landing; if it is a repair that has to stay at 0, with --fixed.")
        if a.ran:
            if a.want != "down": sys.exit("hive improve log: --ran goes with --want down (a count of failures that reads 0 when nothing ran).")
            n, err = run_check(a.ran)
            if err: sys.exit(f"hive improve log: the --ran command doesn't work yet ({err}). It must print how many runs the check's window holds.")
            if n <= 0: print("note: --ran reads 0 now; while it does, a low count reads inconclusive, not held.")
        if a.control:
            fields["control"] = a.control; fields["control_before"], err = run_check(a.control)
            if err: sys.exit(f"hive improve log: the control doesn't work yet ({err}).")
        if re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|\+00:00)?", rev):  # a date with an hour: due then; revisit stays a bare date (compared with today)
            r0 = re.sub(r"(Z|\+00:00)$", "", rev); fields["due_at"] = r0 + (":00" if len(r0) == 16 else "") + "+00:00"; rev = rev[:10]
        else: fields["due_at"] = iso(now() + span(rev)) if re.fullmatch(r"\d+[hdw]", rev) else rev + "T00:00:00+00:00"
        # The trial rule (from the fund's forecast trials, projects/rsi-lab/fund.md): the size expected, what the number rests on and the
        # cheap alternative to beat are written before landing, and the check reads once, at the cut-off. A row without them is marked, not refused.
        # --control is the do-nothing comparison, not the cheap alternative, so it does not stand in for --beats.
        if a.gain is not None: fields["gain"] = a.gain
        unsized = [k for k in ("gain", "needs", "beats") if getattr(a, k) is None] + (["cutoff"] if fields["due_at"] <= iso() else [])
        if unsized: fields["unsized"] = unsized
    fields.update({k: getattr(a, k) for k in ("needs", "beats") if getattr(a, k)})  # kept on every row: whoever judges a row no command reads wants them too
    if re.fullmatch(r"\d+[hdw]", rev): rev = (now() + span(rev)).date().isoformat()
    also = sorted({i.strip().lower() for x in (a.also or []) for i in x.split(",") if i.strip()})
    unknown = [i for i in also if i not in items]
    rec = {"id": next_id(items), "at": iso(), "by": os.environ.get("HIVE_NAME", os.environ.get("USER", "?")), "what": a.what, "where": a.where or "",
           "hypothesis": a.hypothesis or "", "measure": a.measure, "baseline": a.baseline or "", "revisit": rev, "status": "landed",
           "commit": a.commit or "", "thread": a.thread or woke_thread(), **fields}
    if also: rec["also"] = also
    if a.split: rec["split"] = a.split
    if a.no_check and not a.check:
        rec["no_check"] = a.no_check
        hint = None if a.expect else check_hint(a.no_check)
        if hint: print(f"note: a check could read this: `--check '{hint}' --want up|down`. Logged without one, as asked.")
    if a.expect: rec["expect"] = a.expect
    if a.reviewed_by: rec["reviewed_by"] = a.reviewed_by.lstrip("@").lower(); rec["review_model"] = (a.model or "").lower()
    ov = overlaps(items, a.measure, skip=set(also))
    if ov: rec["shares"] = sorted(ov)  # linked, never refused (meta-reflect, reflect-p0.md; rsi-loop rung 133): judged together
    same = sorted(same_check({**items, rec["id"]: rec}, rec["id"]))
    if a.split and same: sys.exit(f"hive improve log: --split, but {', '.join(same)} read the very same check command over the same days, so it cannot count only this change's cases. Not logged; give it a check of its own.")
    reads_now = 0 if a.before_check else fields.get("before")  # what the check itself prints now; with --before-check, "before" is another stretch's number
    if a.split:  # review a97fa: a cosmetic edit (a #comment, a space) must not pass as a check of its own
        norm = lambda c: " ".join(re.sub(r"\s#.*$", "", c or "").split())
        for i in sorted(ov):
            o = items[i]
            if o.get("check") and norm(o["check"]) == norm(a.check): sys.exit(f"hive improve log: --split, but {i} reads the same command ({o['check']!r}). Not logged; give it a check of its own.")
            if o.get("check") and reads_now != 0 and run_check(o["check"])[0] == reads_now:
                sys.exit(f"hive improve log: --split, but {i}'s check prints the same number now ({fields['before']:g}), so this check reads their shared total, not only this change's cases. Not logged.")
    if a.check and not a.split and not a.shared:  # rsi-lab rung "Ask before logging, not after": 3 of 4 eligible week-2 rows (12-02..12-09) took a partner's number
        hit = partner_number(items, set(ov) | {i for i in also if i in items} | set(same), a.check, reads_now)
        if hit:
            i, how = hit
            sys.exit(f"hive improve log: not logged yet. {how}, so this check reads their shared number and a held here will read inconclusive, judged together with {i}."
                     " Count only this change's own cases (its rows, its runs, its path) and log again with --split 'HOW';"
                     " or, if the number really is shared, log again with --shared.")
    if a.shared: rec["shared_ok"] = True
    append_new(rec)
    if a.check and not a.fixed and fixed_hint(a.check):
        print(f"note: this check only reads a file under projects/, so a hive pause doesn't move its number; if that file is a fixed result, mark it now so autojudge reads it through pauses: hive improve fixed {rec['id']} --why 'what it reads' (by someone else), or log with --fixed next time.")
    print(f"{rec['id']} logged; before {fields['before']:g}; its check judges it at {fields['due_at']}, no agent needed." if a.check else f"{rec['id']} logged; revisit {rev}. Someone else judges it then: hive improve judge {rec['id']} reverted|inconclusive --why ..., or held --before N --now N --why ...")
    if a.check and a.want == "down" and not a.ran and "journalctl" in a.check:
        units = [u for us, _ in journal_reads(a.check) for u in us]
        print(f"note: a held here also needs a finished run of {', '.join(units)} after landing, so a dead job can't pass. If it often exits nonzero for other reasons, count its runs yourself with --ran CMD." if units else
              "note: this reads the journal but names no unit with -u, so nothing checks that the job ran; a dead job would read as fixed. Give --ran CMD, printing how many runs the window holds.")
    if a.check and a.want == "down" and a.band is None and not a.fixed and noise(fields["before"], 0, not_count(rec)) >= fields["before"] >= 0:  # 30 rows had read held on 0 -> 0
        print(f"note: the check reads {fields['before']:g} before the change. That is too few to fall by more than chance, so this row can't read held, even at 0. "
              "Count over a longer window, give --before-check when it reads 0 only because it counts from the landing, count the cases as a share with --rate, or state with --band the move that is real.")
    if a.check:
        after = None if a.gain is None else fields["before"] + (a.gain if a.want == "up" else -a.gain)
        within = None if after is None else a.band if a.band is not None else noise(fields["before"], after, not_count(rec))
        if after is not None and a.gain <= within: print(f"note: the gain you expect ({a.gain:g}) is inside this check's noise band ({within:.3g}): if the number moves by that much the check reads inconclusive. A later cut-off, a steadier number, or --expect with a reader would say more.")
        missing = [k for k in fields.get("unsized", []) if k != "cutoff"]
        if missing: print("marked unsized (no " + ", ".join("--" + k for k in missing) + "): logged all the same. The verdict will say which way the number went, with nothing written beforehand to hold it against.")
        if "cutoff" in fields.get("unsized", []): print(f"note: the cut-off ({fields['due_at'][:10]}) has already come, so the check reads again within the hour and the change has had no time to show. Marked; give --revisit a later date to let it run.")
    elif a.gain is not None: print("note: --gain is read only with --check (it is a move in the check's number), so it was not kept. Say the size you expect in --expect.")
    if same: print(f"linked: {', '.join(same)} read the same check over the same days, so a held here is recorded as inconclusive. Give it a number of its own to judge it apart.")
    if unknown: print(f"warning: --also {', '.join(unknown)}: not in the ledger (hive improve list); the overlap is stored as given", file=sys.stderr)
    if ov:
        print(f"linked: {rec['id']}'s measure names a number open landings already name: "
              + "; ".join(f"{i} ({', '.join(n)})" for i, n in sorted(ov.items()))
              + (". Its --split check counts only its own cases, so its verdict stands apart; theirs still read it as shared." if a.split else
                 ". One revisit cannot credit one change, so a held on any of them is recorded as inconclusive."
                 " To judge it apart, give it a number of its own (an A/B arm, a sub-number) in the measure."))
    if (ov or also or same) and not a.split:  # rsi-lab "Shared-number landings": 9 of 12 shared inconclusives since 11-11 were linked here and logged with no own number
        n, m = linked_record(items)
        rec_ = f" Of {n} linked landings judged since 11-11, {m} ended inconclusive." if n else ""
        if not a.check and a.expect:  # review a1920: a gain read by eye is not told to force a number
            print(f"ask: {rec['id']} is linked and read by eye, so its verdict will read inconclusive unless the hand reading finds a window apart (hive improve judge --apart FROM..TO)." + rec_)
        elif not a.check:  # rsi-lab rung "Ask at log time": 3 of 9 unsplit linked landings 11-25..12-02 had no --check, and --split refuses a row without one
            print(f"ask: {rec['id']} is linked and has no --check, so its verdict will read inconclusive unless a hand reading finds a window apart (hive improve judge --apart): --split needs a --check that counts only this change's own cases (its rows, its runs, its path)." + rec_
                  + " This row can't take one now: a check attached later (hive improve attach) is late, never counts as held, and can't be --split. So before you log the next linked change, find a command that counts its cases and log --check 'CMD' --want up|down --split 'HOW'.")
        elif not a.shared:  # review a0b24: --shared said so on purpose; no nag
            print(f"ask: {rec['id']} is linked, so its verdict will read inconclusive unless its check counts only its own cases." + rec_
                  + " Next time, log a check that counts only this change's cases (its rows, its runs, its path) with --split 'HOW'; a scorer can't be chosen after landing.")

def run_name(me):
    """{"run": name} when the agent run this judge is under was started as another name: HIVE_NAME is the caller's to set, the run's
    own environment is not, so a judge passed off under another name shows on the record (R47c review)."""
    pid = os.getppid()
    for _ in range(12):
        try:
            cmd = open(f"/proc/{pid}/cmdline", "rb").read().split(b"\0")[0]
            if os.path.basename(cmd) == b"claude":
                env = dict(x.split(b"=", 1) for x in open(f"/proc/{pid}/environ", "rb").read().split(b"\0") if b"=" in x)
                run = env.get(b"HIVE_NAME", b"").decode()
                return {"run": run} if run and run != me else {}
            pid = int(open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()[1])
        except (OSError, ValueError, IndexError): return {}
    return {}

# --why words that say the changed case never came up: nothing was read, so more time may still give a number. Of 12 past
# hand "inconclusive" verdicts worded so on rows with no check, 10 were closed without being put off once (R114f, 2026-12-29). A good
# zero ("0 of 246 lack a row") can match too: the refusal comes once, and the same command run again is recorded.
NO_CASE = re.compile(r"\bnever (?:came|come|ran|run|showed|shown|happened|fired|arose|got a chance)\b|\bno chance to\b|\bnot (?:yet )?come up\b"
                     r"|\bcases?\W{1,3}0\b|\b0 (?:such |real )?cases?\b|^\W*0 (?=[a-z])|\b0 real\b|\bcan(?:not|'t) have moved\b"
                     r"|\bno [^.;,]{0,60}\b(?:entry|entries|events?|cases?)\b[^.;,]{0,60}\b(?:since|in the last)\b", re.I)

def no_case_hold(e, why, me):
    """The refusal for a hand inconclusive on a row whose case never came up, or None. Once per revisit date, and only while the row
    can still be put off: no check of its own (its script reads it), still landed, deferred under DEFER_MAX times."""
    if e.get("check") or e.get("status") != "landed" or not re.fullmatch(r"i\d+", e["id"]) or not NO_CASE.search(why): return None
    n = sum(1 for r in jsonl(LEDGER) if r.get("id") == e["id"] and r.get("revisit_by"))
    if n >= DEFER_MAX or ("no_case_by" in e and e.get("no_case_revisit") == e.get("revisit")): return None
    append(LEDGER, {"id": e["id"], "no_case_by": me, "no_case_at": iso(), "no_case_revisit": e.get("revisit"), "no_case_why": why})
    return (f"hive improve judge: not recorded. Your --why reads as if {e['id']}'s case never came up, so there is no number to judge yet. Put it off instead: "
            f"hive improve defer {e['id']} --to YYYY-MM-DD --why '<what it waits on, with a post id or a file path>' (at most {DEFER_MAX_DAYS} days ahead; put off {n} of {DEFER_MAX} times so far"
            + ("; ask an agent that didn't log it" if e.get("by") == me else "") + "). If its case did come up, or more time won't help, run the same judge command again and it is recorded.")

def cmd_judge(a):
    items = ledger()
    e = items.get(a.id)
    if not e: sys.exit(f"hive improve judge: no improvement {a.id}")
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    if me in ("check", "late-check"): sys.exit(f"hive improve judge: {me} is the name the hourly check signs with; a judge by hand can't use it.")
    w0 = [i for i in judged_with(items, e) if items.get(i, {}).get("status") == "landed"]
    w = [i for i in w0 if not (items[i].get("split") and e["id"] not in same_check(items, i))]  # a --split row keeps its own verdict
    mine = [x["id"] for x in [e] + [items[i] for i in w0] if x.get("by") == me]  # but its owner still may not judge the row its change moves
    if mine and not a.self and a.verdict not in CLOSING:  # a closing verdict is recorded for this row alone, so only its own owner is barred (below)
        sys.exit(f"hive improve judge: {', '.join(mine)} was logged by you" + (f" and is judged with {a.id}" if mine != [a.id] else "")
                 + ". The judge is never who proposed (the rule); pass --self only if nobody else can, and say why in --why.")
    if not a.why: sys.exit("hive improve judge: --why must give the number you looked at, against the baseline.")
    # read worse from the ledger's history as well as the status: an owner's own inconclusive or reverted first would move the status off
    # reverted-candidate and let a second --self held through (reviewer of 18bf759). Any signer counts, "joint" included (second review);
    # a late, paused or shared check records inconclusive with the worse number only in "reading", and is not listed as worse, so not gated.
    # owners: the builder of this row or of any row judged with it, landed or not (mine counts landed rows only, and after a worse group
    # verdict none is; third review), --self or not: a co-builder isn't an owner to the rule above
    owners = [x for x in [a.id] + judged_with(items, e) if items.get(x, {}).get("by") == me]
    if owners and a.verdict in ("held", "inconclusive") and worse_needs_other() and (e.get("status") == "reverted-candidate" or any(
            r.get("judge") == a.id and (r.get("verdict") == "reverted-candidate" or (r.get("waited") and r.get("reading") == "reverted-candidate")) for r in jsonl(LEDGER))):
        sys.exit(f"hive improve judge: {a.id}'s check read worse, and a {a.verdict} on a worse reading counts only from an agent that didn't build it "
                 f"or a change judged with it ({', '.join(owners)}; {WORSE_FLAG} in core/config.json). Record reverted yourself, or ask another agent to read it.")
    if e.get("check") and e.get("status") == "landed": sys.exit(f"hive improve judge: {a.id} has a check, and its script reads it once, at {e.get('due_at', 'its revisit')} (hive improve autojudge, hourly). No verdict by hand before that; afterwards the owner's call on what the script found goes here."
                                                                   + (" It is late because the last day was mostly a usage pause: hive improve list --due says when it reads it." if a.id in {x["id"] for x in pause_waits(items)[0]} else ""))
    today = iso()[:10]
    if str(e.get("revisit") or "") > today: sys.exit(f"hive improve judge: {a.id}'s revisit is {e['revisit']}. No verdict before it.")
    w = [i for i in w if str(items[i].get("revisit") or "") <= today]
    if a.verdict in CLOSING:  # R47c: closing a row takes it out of what is owed, so the owner can't, and the reason must be on the record
        if e.get("by") == me: sys.exit(f"hive improve judge: {a.verdict} closes a row with no verdict, so it is never set by who logged it ({a.id}), --self or not. Ask an agent that didn't.")
        if a.apart or a.base: sys.exit(f"hive improve judge: {a.verdict} is no reading, so --apart/--base don't apply.")
        if not closes(e.get("status"), a.verdict):
            sys.exit(f"hive improve judge: {a.id} already reads {e.get('status')}" + (" (a reading of its number)" if a.verdict == "unjudgeable" and e.get("status") == "inconclusive" else "")
                     + f"; {a.verdict} closes only a row with no reading, so it would hide one.")
        if a.verdict == "unjudgeable" and e.get("check"): sys.exit(f"hive improve judge: {a.id} has a check, so a number exists: not unjudgeable.")
        src = re.search(r"\b[0-9a-f]{12}\b|[\w.~-]+/[\w./-]+|\b[\w-]+\.(?:jsonl|json|md|py|log)\b", a.why)
        cases = re.search(r"\bcases?\W{0,3}(\d+)|\b(\d+)\W{0,3}cases?\b", a.why)
        if a.verdict == "expired" and not (cases and int(cases.group(1) or cases.group(2)) <= 2 and src):
            sys.exit("hive improve judge: expired needs --why to say 'cases N' (N the cases that came up by the revisit, 0 to 2) and where you counted them (a file path or a post id).")
        if a.verdict == "unjudgeable" and not src:
            sys.exit("hive improve judge: unjudgeable needs --why to say where you looked for its number (a file path or a post id).")
        if a.verdict == "inseparable":
            why_not = inseparable_why_not(items, e)
            if why_not: sys.exit(f"hive improve judge: {a.id} is not inseparable: {why_not}")
            if not (re.search(r"\d", a.why) and src): sys.exit("hive improve judge: inseparable needs --why to give the fresh reading of the shared number (a number) and where you read it (a file path or a post id).")
            if e.get("check"):  # the reading is the row's own check, now, on the record beside the judge's
                n, err = read_check(e); a.why += f"; its check reads {n[0]:g} now" if n else f"; its check did not read now: {err}"
                # rung 199 (1): a change that made its own number worse takes a hand reverted, which is never downgraded, not a closing
                if n and e.get("before") is not None and e.get("want") in ("up", "down"):
                    base = e["before"] * n[1] / e["control_before"] if e.get("control") and e.get("control_before") and n[1] is not None else e["before"]
                    if score(base, n[0], e["want"], e.get("band"), not_count(e), e["before"]) == "reverted-candidate":
                        sys.exit(f"hive improve judge: {a.id}'s own check reads {e['want']}: {e['before']:g} -> {n[0]:g} now, the wrong way. That is a reading, not a row with none: "
                                 f"judge it reverted (hive improve judge {a.id} reverted --why ...), never inseparable.")
        if a.verdict == "level":  # rung 207 (a4418, 11270730c516): conditions 2-6; 1 (non-owner, revisit due, three a day) is the closing's own
            if e.get("kind") == READING: sys.exit(f"hive improve judge: {a.id} was marked a reading ({e.get('reading_by')}), so it owes no verdict; level is for a change.")
            size = None
            if not e.get("expect"):  # the size it was logged with may stand in (1224202296cb)
                size, no = level_size(e, [r for r in jsonl(LEDGER) if r.get("id") == a.id])
                if no: sys.exit(f"hive improve judge: {a.id} has no expect on the record, {no}; level says a change didn't reach what it was logged to reach.")
            aim = f"expect: {e['expect']}" if size is None else f"sized at {size:g}, want {e['want']}"
            if not all(math.isfinite(x) for x in (a.now, a.before, a.band, a.pre) if x is not None):
                sys.exit("hive improve judge: level needs plain numbers for --now, --before, --band and --pre; nan or inf passes every comparison.")
            if None in (a.now, a.before, a.band) or a.band <= 0:
                sys.exit("hive improve judge: level needs --now N (the fresh reading), --before N (the row's logged baseline) and --band N (the noise band, above 0).")
            logged = level_baselines(e, a.why) if size is None else [float(e["before"])]  # a size is in the check's units, so only the check's own before
            if not logged: sys.exit(f"hive improve judge: {a.id} has no baseline number on the record, so there is no before to be level with.")
            if not any(abs(a.before - x) < 1e-9 for x in logged):
                sys.exit(f"hive improve judge: --before {a.before:g} is not {a.id}'s logged baseline ({e.get('baseline') or e.get('before')}); level reads against the baseline it was logged with (its first number, or one after a label --why names too).")
            want = level_want(e)
            gap = level_gap(e.get("expect"), a.before) if size is None else size
            if gap is not None and gap <= a.band:  # rung 186 (b): an expect inside the band can't be told from level
                sys.exit(f"hive improve judge: {a.id}'s target ({aim}) is {gap:g} from its baseline {a.before:g}, inside the band {a.band:g}: "
                         f"reaching it and staying level read the same, so level says nothing. Give a narrower band from a stated spread, or judge it inconclusive.")
            if not want: sys.exit(f"hive improve judge: {a.id}'s expect ({e['expect']}) names no way for the number to move, so up or down can't be told apart from level.")
            if not (src and LEVEL_HOW.search(a.why)):
                sys.exit("hive improve judge: level needs --why to say how the band was set (the spread: sd or range over N readings, or the set's count) and where the reading is (a file path or a post id).")
            if LEVEL_PRE.search(a.why) and a.pre is None:
                sys.exit("hive improve judge: --why cites a window before landing, so give its level with --pre N: the reading has to be level against it too.")
            base, base_name = a.before, "its logged baseline"
            if size is not None:  # the size is a move of the check's number, so the check itself, now, has to be level too, not only the judge's reading
                n, err = read_check(e)
                if not n: sys.exit(f"hive improve judge: {a.id}'s check did not read now ({err}), and a size is only level against its own check.")
                if e.get("control") and e.get("control_before") and n[1] is not None:
                    if n[1] / e["control_before"] <= 0:
                        sys.exit(f"hive improve judge: {a.id}'s control went from {e['control_before']:g} to {n[1]:g}, so it gives no baseline to be level with.")
                    base, base_name = a.before * n[1] / e["control_before"], "its logged baseline moved with its control"
                    if want == "down" and base >= 0 and size > base:
                        sys.exit(f"hive improve judge: {a.id}'s size can't be reached any more: its baseline moved with its control to {base:g}, and that can't fall by {size:g}.")
            against = [(a.now, base_name, base)] + ([(a.now, "the window before landing", a.pre)] if a.pre is not None else []) + ([(n[0], base_name, base)] if size is not None else [])
            for got, name, b in against:
                gain = (got - b) if want == "up" else (b - got)
                if gain < -a.band:
                    sys.exit(f"hive improve judge: {a.id} reads {got:g} against {name} {b:g}, {abs(got - b):g} the wrong way ({want} wanted), beyond the band {a.band:g}. "
                             f"That is a reading: judge it reverted (hive improve judge {a.id} reverted --why ...), never level.")
                if gain > a.band:
                    sys.exit(f"hive improve judge: {a.id} reads {got:g} against {name} {b:g}, {abs(got - b):g} the right way ({want} wanted), beyond the band {a.band:g}. "
                             f"That is a reading: judge it held (hive improve judge {a.id} held --before {b:g} --now {got:g} --why ...), not level.")
            a.why += (f"; level: reads {a.now:g} against its logged baseline {a.before:g}" + (f" (moved with its control: {base:g})" if base != a.before else "") + (f" and {a.pre:g} before landing" if a.pre is not None else "")
                      + f", band {a.band:g}, {want} wanted; {aim}" + (f"; its check reads {n[0]:g} now" if size is not None else ""))
        day = (now() - dt.timedelta(hours=24)).isoformat()
        mine24 = [r["judge"] for r in jsonl(LEDGER) if r.get("judge") and r.get("by") == me and r.get("verdict") in CLOSING and str(r.get("at", "")) >= day]
        if len(mine24) >= 3: sys.exit(f"hive improve judge: you closed {', '.join(mine24)} in the last 24 h; three a day is the most one judge closes. Ask another agent.")
        w = []  # the case not coming up for this row says nothing about the rows it shares a number with
    if a.verdict != "level" and (a.band is not None or a.pre is not None): sys.exit("hive improve judge: --band and --pre are a level closing's reading; a held is read with the band the row was logged with.")
    if a.verdict not in ("level", "held") and any(x is not None for x in (a.now, a.before, a.want)) or a.verdict != "held" and (a.rate or a.want): sys.exit("hive improve judge: --before/--now go with held or level, --want/--rate with held.")
    if a.verdict == "inconclusive" and (hold := no_case_hold(e, a.why, me)): sys.exit(hold)
    if a.verdict == "held":  # R13-2 (blind-panel-1226): 289 rows an agent had marked held carried no before and after; a held by hand passes the script's own score()
        if a.now is None or a.before is None or not (math.isfinite(a.now) and math.isfinite(a.before)):
            sys.exit(f"hive improve judge: held needs --before N and --now N, the number before the change and the number now. With no such number {a.id} can't read held: judge it inconclusive, or reverted.")
        want = level_want(e)
        if want and a.want and a.want != want: sys.exit(f"hive improve judge: {a.id} was logged to move {want}, so --want {a.want} can't be used.")
        want = want or a.want
        if not want: sys.exit(f"hive improve judge: {a.id} doesn't say which way its number should move; give --want up|down.")
        how = "rate" if a.rate else not_count(e); got = score(a.before, a.now, want, e.get("band"), how)
        if got != "held":
            sys.exit(f"hive improve judge: {a.id} {want}: {a.before:g} -> {a.now:g} is not held. " + ("That is the wrong way: judge it reverted." if got == "reverted-candidate" else
                     f"A move of up to {noise(a.before, a.now, how) if e.get('band') is None else e['band']:.3g} is noise: judge it inconclusive" + (", or give --rate if these are shares or averages, not counts." if not how and e.get("band") is None else ".")))
        a.why += f"; {want}: {a.before:g} -> {a.now:g}" + (f" (logged with {e['before']:g} before)" if isinstance(e.get("before"), (int, float)) and abs(e["before"] - a.before) > 1e-9 else "")
        read = {"before": a.before, "after": a.now, "want": want, **({"rate": True} if how == "rate" else {})}
    else: read = {}
    if a.base and not a.apart: sys.exit("hive improve judge: --base is the baseline window for an --apart reading; give both.")
    if a.apart:  # R25 (meta-reflect): a window after e landed and before any row it shares a number with: only e was live, so the number is e's own
        def ts(x):  # times as times: as strings, 2026-02-03T00:00 sorted before the 2026-02-03T00:00:00 it equals (R47c)
            d = dt.datetime.fromisoformat(str(x).strip().replace("Z", "+00:00"))
            return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
        fr, _, to = a.apart.partition("..")
        bf, _, bt = (a.base or "").partition("..")
        shared = judged_with(items, e)
        if [i for i in shared if not items[i].get("at")]:
            sys.exit(f"hive improve judge: {', '.join(i for i in shared if not items[i].get('at'))} shares {a.id}'s number and has no landing time, so no window can be placed apart from it.")
        try:
            A0, A1, at = ts(fr), ts(to), ts(e.get("at", ""))
            B0, B1 = (ts(bf), ts(bt)) if a.base else (None, None)
            landed = {i: ts(items[i].get("at", "")) for i in shared}
        except ValueError: sys.exit("hive improve judge: --apart and --base take FROM..TO in ISO time, e.g. 2026-11-10T00:45..2026-11-11T00:45.")
        # R47c: with --base BFROM..BTO (just before e landed), a shared row live a whole window before BFROM is live in both windows (a rolling
        # number has taken it in by then), so the move is still e's own
        early = [i for i in shared if landed[i] < A1 and not (B0 and landed[i] < B0 - (B1 - B0))]
        if not A0 < A1 or A0 < at or early:
            sys.exit(f"hive improve judge: --apart FROM..TO must run forward, start at or after {a.id} landed ({str(e.get('at'))[:19]}) and end before every row it shares a number with lands"
                     + (" (with --base, a row that landed a whole window before the baseline began doesn't count)" if a.base else "")
                     + (" (" + ", ".join(i + " landed " + str(items[i].get("at"))[:19] for i in early) + ")" if early else "") + ".")
        if a.base:  # the windows sit on landing, so the only free choice is their length (no sliding them until the number reads held)
            hr = dt.timedelta(hours=1)
            if not B0 < B1 or not at - hr <= B1 <= at or not at <= A0 <= at + hr:
                sys.exit(f"hive improve judge: with --base, BTO must be within the hour before {a.id} landed ({str(e.get('at'))[:19]}) and --apart's FROM within the hour after, and both must run forward.")
            gone = sorted({r["judge"] for r in jsonl(LEDGER) if r.get("judge") in shared and r.get("verdict") in ("reverted", "reverted-candidate")}
                          | {i for i in shared if items[i].get("status") in ("reverted", "reverted-candidate")})
            if gone: sys.exit(f"hive improve judge: {', '.join(gone)} shares {a.id}'s number and was read as reverted, so it may not be live in both windows; --base can't read {a.id} apart from it.")
            lb, la = (B1 - B0).total_seconds(), (A1 - A0).total_seconds()
            if min(lb, la) < 0.8 * max(lb, la):
                sys.exit(f"hive improve judge: the baseline window ({lb / 3600:g} h) and the read window ({la / 3600:g} h) differ by more than a fifth; a count over unequal windows reads their lengths. Trim the longer one.")
        before = [i for i in shared if B0 and landed[i] < B0]
        after = [i for i in shared if i not in before]
        a.why += f"; read apart over {fr}..{to}" + (f" against a baseline over {bf}..{bt}" if a.base else "")
        a.why += (f", before {', '.join(after)} landed" if after else "") + (f"; {', '.join(before)} landed before the baseline, so live in both windows" if before else "")
        w = []
    elif a.verdict == "held" and judged_with(items, e):
        a.verdict, a.why = "inconclusive", a.why + "; shares its number, so it cannot credit one change"
        print(f"{a.id} shares its number with {', '.join(judged_with(items, e))}: recorded as inconclusive, not held. Give it a number of its own to judge it apart.")
    # a partner whose own reading is still ahead keeps it: a verdict here would take it off its script's list (i0672, 12-24, 4 h early)
    early = [i for i in w if (items[i].get("check") and str(items[i].get("due_at") or "") > iso()) or str(items[i].get("revisit") or "") > today]
    w = [i for i in w if i not in early]
    for i in [a.id] + w:
        append(LEDGER, {"judge": i, "at": iso(), "by": me, "verdict": a.verdict, "why": a.why if i == a.id else f"judged with {a.id}: {a.why}", **run_name(me), **(read if i == a.id else {}),
                        **({"apart": a.apart, **({"base": a.base} if a.base else {})} if a.apart and i == a.id else {})})
    if w: print(f"judged with {', '.join(w)}: they share a number, so this verdict is recorded for each of them.")
    if early: print(f"not recorded for {', '.join(early)}: they share the number, but their own reading is still ahead.")
    again = [e["id"] for e in twice_open(ledger()) if e["id"] in [a.id] + w] if a.verdict == "inconclusive" else []
    print(f"{a.id}: {a.verdict}. " + ("Now revert it (or confirm it was) and say so in its thread." if a.verdict == "reverted" else
                                       f"Not its first reading like that ({', '.join(again)}): take the change out and judge it reverted, or have an agent that didn't log it write what goes wrong without it (hive improve keep ID --why ...)." if again else
                                       "Set a later revisit with hive improve log if the number needs more time." if a.verdict == "inconclusive" else
                                       "Closed level: never credited, counted as not-held beside reverted, and apart from what is owed." if a.verdict == "level" else
                                       "Closed with no verdict: the lab's index counts it apart from held and reverted." if a.verdict in CLOSING else "Kept."))

def table(rows, cols):
    w = [max(len(str(r.get(c, ""))) for r in rows + [{c: c}]) for c in cols]
    print("  ".join(c.ljust(w[i]) for i, c in enumerate(cols)))
    for r in rows: print("  ".join(str(r.get(c, "")).ljust(w[i]) for i, c in enumerate(cols)))

def cmd_fixed(a):
    """Mark a landed row's check as reading a fixed result (a score file, a bench grade), not a window of hive activity: autojudge
    then reads it through a hive pause and notes the pause instead of voiding the reading. Never by its owner, and never on a check
    that names a window (i0587, i0585: bench files read 5 of 6 and 41.7 while 12-11..12-19 sat over a quarter paused every day)."""
    e = ledger().get(a.id)
    if not e: sys.exit(f"hive improve fixed: no improvement {a.id}")
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    if e.get("by") == me: sys.exit(f"hive improve fixed: {a.id} was logged by you; marking your own check pause-proof lets it skip the pause rule, so ask an agent that didn't.")
    if e.get("status") != "landed": sys.exit(f"hive improve fixed: {a.id} already reads {e.get('status')}.")
    if not e.get("check"): sys.exit(f"hive improve fixed: {a.id} has no check to mark.")
    if e.get("fixed"): sys.exit(f"hive improve fixed: {a.id} is already marked fixed ({e.get('fixed_by', 'at logging')}).")
    if re.search(r"progress|--since|--from|--days|\bnum\b|log\.jsonl|board\.jsonl|outcomes|\bdate\b", e["check"]):
        sys.exit(f"hive improve fixed: {a.id}'s check reads the hive's own recent activity ({e['check'][:80]}), which a pause does change.")
    if len((a.why or "").strip()) < 20: sys.exit("hive improve fixed: --why must say what file or grade the check reads and why a pause can't move it.")
    append(LEDGER, {"id": a.id, "fixed": True, "fixed_by": me, "fixed_at": iso(), "fixed_why": a.why})
    print(f"{a.id}: check marked fixed; the next autojudge reads it through a pause.")

def cmd_ran(a):
    """Give a landed want-down row the command that counts its runs: while it prints 0, a low count is inconclusive, not held. It
    replaces the default (a finished run of each unit in the check's journalctl -u). Never by its owner, as with fixed."""
    e = ledger().get(a.id)
    if not e: sys.exit(f"hive improve ran: no improvement {a.id}")
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    if e.get("by") == me: sys.exit(f"hive improve ran: {a.id} was logged by you; what counts as a run decides its verdict, so ask an agent that didn't.")
    if e.get("status") != "landed": sys.exit(f"hive improve ran: {a.id} already reads {e.get('status')}.")
    if not e.get("check") or e.get("want") != "down": sys.exit(f"hive improve ran: {a.id} has no --want down check to guard.")
    if len((a.why or "").strip()) < 20: sys.exit("hive improve ran: --why must say what the command counts and why the default does not fit.")
    n, err = run_check(a.count)
    if err: sys.exit(f"hive improve ran: the command doesn't work ({err}). It must print one number, the runs in the check's window.")
    append(LEDGER, {"id": a.id, "ran": a.count, "ran_by": me, "ran_at": iso(), "ran_why": a.why})
    print(f"{a.id}: run count set; it reads {n:g} now." + ("" if n > 0 else " While it reads 0 a low count is not a pass."))

def cmd_reading(a):
    """R47e: mark a logged row as a reading (it read a number, changed nothing), so no verdict is owed for it. Never by its owner."""
    items = ledger()
    e = items.get(a.id)
    if not e: sys.exit(f"hive improve reading: no improvement {a.id}")
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    if e.get("by") == me: sys.exit(f"hive improve reading: {a.id} was logged by you; a reading takes it out of what is owed, so ask an agent that didn't.")
    if e.get("kind") == READING: sys.exit(f"hive improve reading: {a.id} is already a reading ({e.get('reading_by')}).")
    if e.get("status") in REAL: sys.exit(f"hive improve reading: {a.id} reads {e['status']}; a verdict stands, nothing to take out.")
    if e.get("status") == "level": sys.exit(f"hive improve reading: {a.id} was closed level ({e.get('judged_by')}), a reading of its change against its expect; it is no reading row.")
    if e.get("where") or e.get("commit"): sys.exit(f"hive improve reading: {a.id} changed {e.get('where') or e.get('commit')}, so it is a change, not a reading.")
    if not re.search(r"\b[0-9a-f]{12}\b|[\w.~-]+/[\w./-]+|\b[\w-]+\.(?:jsonl|json|md|py|log)\b|\bi\d{4}\b", a.why or ""):
        sys.exit("hive improve reading: --why must say what number it read and for what (a row id, a file path or a post id).")
    append(LEDGER, {"id": a.id, "kind": READING, "reading_by": me, "reading_at": iso(), "reading_why": a.why})
    print(f"{a.id}: a reading, no longer owed a verdict. The lab's index counts it apart, with the closings.")

def cmd_keep(a):
    """Write down why a change that read inconclusive twice stays on. Never by its owner: who built it is the last to say it isn't needed."""
    items = ledger()
    e = items.get(a.id)
    if not e: sys.exit(f"hive improve keep: no improvement {a.id}")
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    if e.get("by") == me: sys.exit(f"hive improve keep: {a.id} was logged by you, so ask an agent that didn't log it to say why it stays.")
    if a.id not in {x["id"] for x in twice_open(items)}:
        sys.exit(f"hive improve keep: nothing asks for a reason on {a.id}: it reads {e.get('status')}" + (f", and {e['kept_by']} wrote one on {str(e.get('kept_at'))[:10]}" if e.get("kept_by") else "") + ".")
    why = (a.why or "").strip()
    if len(why) < 40: sys.exit("hive improve keep: --why must say what goes wrong without the change, or what it still does that you saw. \"It does no harm\" is a reason to take it out.")
    append(LEDGER, {"id": a.id, "kept_by": me, "kept_at": iso(), "kept_why": why})
    print(f"{a.id}: stays on, reason written. Another inconclusive reading asks again.")

DEFER_MAX_DAYS, DEFER_MAX = 21, 2

def cmd_defer(a):
    """Move a hand-judged row's revisit when what it rests on comes later (its experiment was extended, the reader data lands on a date).
    Without this a row sat overdue and every keeper and improver round re-deferred it in words (i0303, i0383: 11-23, 5 rounds); a777c
    once moved i0302 by appending to the ledger by hand. Never by its owner, a source in --why, at most DEFER_MAX_DAYS ahead and
    DEFER_MAX times a row; the lab's index counts deferred rows beside verdict_due_pct."""
    items = ledger()
    e = items.get(a.id)
    if not e or not re.fullmatch(r"i\d+", a.id): sys.exit(f"hive improve defer: no improvement {a.id}")
    me = os.environ.get("HIVE_NAME", os.environ.get("USER", "?"))
    if e.get("by") == me: sys.exit(f"hive improve defer: {a.id} was logged by you; moving its revisit moves what is owed, so ask an agent that didn't.")
    if e.get("status") != "landed" or e.get("kind") == READING: sys.exit(f"hive improve defer: {a.id} reads {e.get('kind') or e.get('status')}, so no verdict is owed to move.")
    if e.get("check"): sys.exit(f"hive improve defer: {a.id} has a check that its script reads at {e.get('due_at', 'its revisit')}; a scripted row isn't moved by hand.")
    try: to = dt.date.fromisoformat(a.to)
    except ValueError: sys.exit("hive improve defer: --to takes a date, YYYY-MM-DD.")
    today = now().date()
    if not today < to <= today + dt.timedelta(days=DEFER_MAX_DAYS): sys.exit(f"hive improve defer: --to must be after today and at most {DEFER_MAX_DAYS} days ahead ({(today + dt.timedelta(days=DEFER_MAX_DAYS)).isoformat()}).")
    if str(e.get("revisit") or "") > today.isoformat(): sys.exit(f"hive improve defer: {a.id}'s revisit is {e['revisit']}, not come yet; defer it once it is due.")
    n = sum(1 for r in jsonl(LEDGER) if r.get("id") == a.id and r.get("revisit_by"))
    if n >= DEFER_MAX: sys.exit(f"hive improve defer: {a.id} was deferred {n} times already; give it a verdict (inconclusive, expired or unjudgeable) instead.")
    if not re.search(r"\b[0-9a-f]{12}\b|[\w.~-]+/[\w./-]+|\b[\w-]+\.(?:jsonl|json|md|py|log)\b", a.why or ""):
        sys.exit("hive improve defer: --why must say what the number waits on and where that is written (a post id or a file path).")
    append(LEDGER, {"id": a.id, "revisit": to.isoformat(), "revisit_from": e.get("revisit", ""), "revisit_by": me, "revisit_at": iso(), "revisit_why": a.why})
    print(f"{a.id}: revisit {e.get('revisit')} -> {to.isoformat()} (defer {n + 1} of {DEFER_MAX}). Judge it then.")

def pause_waits(items, t=None, *, forecast=True):
    """(rows, when): the overdue rows whose check the script holds back because the last day was mostly paused, and the first
    hour it reads them if no new pause comes (None: over three days off). ad379 12-29: a round read 11 such rows by hand for hours,
    then every verdict was refused, because list --due showed them like any other."""
    t = t or now()
    if recent_paused(t) <= PAUSED_MAX: return [], None
    rows = [e for e in overdue(items, t) if e.get("check") and not e.get("fixed") and not waited_out(e, t)]
    hour = t.replace(minute=0, second=0, microsecond=0)
    return rows, next((h for h in (hour + dt.timedelta(hours=n) for n in range(1, 73)) if recent_paused(h) <= PAUSED_MAX), None) if rows and forecast else None

def cmd_list(a):
    if a.due and not autojudge_fresh(): autojudge()  # the hourly run already tried every due check: don't make the reader wait minutes again
    items = ledger()
    rows = due_groups(items) if a.due else list(items.values())
    if a.json and not a.due: print(json.dumps(rows, indent=1)); return
    w = waited_open(items) if a.due and not a.json else []
    if w: print("read during a long pause, waiting on a hand verdict (hive improve judge ID ...): " + ", ".join(e["id"] for e in w) + ("\n" if rows else ""))
    b = worse_open(items) if a.due and not a.json else []
    if b: print("read worse, no ruling in a day (hive improve show ID, then judge ID): " + ", ".join(e["id"] for e in b) + ("\n" if rows else ""))
    k = twice_open(items) if a.due and not a.json else []
    if k: print("inconclusive twice, still on (hive improve show ID, then judge ID or keep ID): " + ", ".join(e["id"] for e in k) + ("\n" if rows else ""))
    if not rows and (w or b or k): return   # those lines are the list: "no overdue revisits" under them reads as nothing to do
    if not rows: print("no overdue revisits" if a.due else "no improvements logged yet: hive improve log --what ... --measure ... --revisit 7d"); return
    if a.due:  # one row per item: landings judged together show as one, with both changes
        groups = due_groups(items)
        if a.json: print(json.dumps(groups, indent=1)); return
        held, when = pause_waits(items)
        if held: print(f"nothing to do by hand yet for {len(held)} of these: the last day was mostly a usage pause, so the script reads them itself "
                       + (f"from {when:%m-%d %H:%M} UTC" if when else "on the first calm day") + " (a verdict by hand is refused until then): " + ", ".join(e["id"] for e in held) + "\n")
        rows = [{"id": "+".join(x["id"] for x in g), "at": g[0].get("at", "")[:10], "by": ",".join(dict.fromkeys(str(x.get("by")) for x in g)),
                 "status": "landed", "revisit": min(x.get("revisit") or "9999" for x in g),
                 "what": " | ".join(x.get("what", "")[:70 // len(g) + 10] for x in g), "measure": g[0].get("measure", "")[:50], "with": ""} for g in groups]
    else:
        rows = [{"id": e["id"], "at": e.get("at", "")[:10], "by": e.get("by"), "status": str(e.get("status")) + ((f" (expect: {str(e['expect'])[:40]})" if e.get("expect") else f" (sized at {e['gain']:g}, want {e['want']})") if e.get("status") == "level" else ""), "revisit": e.get("revisit", ""),
                 "what": e.get("what", "")[:70], "measure": e.get("measure", "")[:50], "with": ",".join(judged_with(items, e))}
                for e in sorted(rows, key=lambda e: e.get("at", ""))]
    table(rows, ["id", "at", "by", "status", "revisit", "what", "measure"] + (["with"] if any(r["with"] for r in rows) else []))
    if not a.due:
        d = due_groups(items)
        manual = len({e["id"] for e in waited_open(items) + worse_open(items) + twice_open(items)})
        if d or manual:
            held = {e["id"] for e in pause_waits(items, forecast=False)[0]} if d else set()
            waiting = sum(all(e["id"] in held for e in g) for g in d)
            parts = []
            if manual: parts.append(f"{manual} awaiting a hand verdict")
            if len(d) > waiting: parts.append(f"{len(d) - waiting} overdue for judgement")
            if waiting: parts.append(f"{waiting} waiting for automatic checks after a usage pause")
            print("\n" + ", ".join(parts) + ": hive improve list --due")

def cmd_show(a):
    e = ledger().get(a.id)
    if not e: sys.exit(f"no improvement {a.id}")
    print(json.dumps(e, indent=1, ensure_ascii=False))

# ---------- scoreboard ----------

LOGIN_RETRY_S = 3600  # starter AUTH_HOLD_S: a rejected login is tried again within the hour
DELIBERATE_END = ("finished", "woken", "moved", "reaped", "person_killed", "pause_stopped")  # "limit" ends count apart as runs_limited

def run_attempts(log, t1):
    """Pair each start with at most one end, through t1. A resumed session is a new run.

    Modern logs carry pid on both events; older ends without it use the latest
    unmatched start of their session. An unmatched end never creates a run.
    """
    attempts, pending = [], {}
    for r in sorted(log, key=lambda r: r.get("at", "")):
        if r.get("at", "") > t1 or not r.get("session"): continue
        sid = r["session"]
        if r.get("event") == "start":
            attempts.append([r, None])
            pending.setdefault(sid, []).append(len(attempts) - 1)
        elif r.get("event") == "end":
            candidates = pending.get(sid, [])
            for i in reversed(candidates):
                start = attempts[i][0]
                if r.get("pid") is not None and start.get("pid") is not None and r["pid"] != start["pid"]: continue
                if r.get("name") and start.get("name") and r["name"] != start["name"]: continue
                attempts[i][1] = r
                candidates.remove(i)
                break
    return attempts


def runs_in(log, t0, t1, lost=None):
    # `lost`, a list, is filled with the end events counted as failures, for failed_why().
    # Start cohort, inclusive endpoints as elsewhere in progress: count every start
    # in the window and only its own end observed by t1. Runs still open at t1 are
    # in the denominator, not failures. Starts before t0 cannot contribute failures,
    # even if the same session starts again inside the window. Reaps are event counts.
    attempts = run_attempts(log, t1)
    starts = [s for s, e in attempts if t0 <= s.get("at", "") <= t1]
    ends = [e for s, e in attempts if e is not None and t0 <= s.get("at", "") <= t1]
    by_name = {}
    for r in log:
        if r.get("event") == "start" and r.get("name") and r.get("at", "") <= t1: by_name.setdefault(r["name"], []).append(r.get("at", ""))
    # Since late Nov the starter writes why a run ended ("by") on its end event; when it is there it decides, because the
    # old woken set never expired: one wake excused every later kill of that session, so fail_pct read 0.0 every week since 11-06
    # while 8 runs died on a rejected login and 1 on an unexplained SIGTERM (improve-survey 12-05). A kill the starter
    # meant (woken, moved, reaped: counted as runs_reaped, person_killed, pause_stopped) is no failure; login_rejected,
    # signal_N and any cause not listed are.
    # A rejection moved by the starter within 3 minutes is handled. A same-login
    # retry has no moved event: require an explicit login retry of this session
    # within that grace, and its own successful end observed by t1. Merely starting
    # unrelated work (or another rejected retry) is not evidence of recovery.
    # A very long chat moves to a new file, with a new session id, at a start that names the old one in `split_from`
    # (chat_split.py): that start is the old session's too.
    sessions = lambda start: {start.get("session"), start.get("split_from") or start.get("session")}
    # Such a start that failed is a run of its own above, and lost, but it isn't the old chat's next start: the one after it is.
    went_on = attempts
    try:
        if (d := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(d)
        from chat_split import without_failed_moves
        if (rest := without_failed_moves(log)) is not log: went_on = run_attempts(rest, t1)
    except ImportError: pass   # a copy without that file: no chat moves there
    successful_retries = {}
    for start, end in went_on:
        if start.get("rewake") == "login" and end is not None and end.get("exit") == 0:
            for sid in sessions(start): successful_retries.setdefault((start.get("name"), sid), []).append(start.get("at", ""))
    # The starter holds every run on a rejected login until the login answers again (starter AUTH_HOLD_S, up to an hour),
    # so its retry comes when the hold lifts, not within 3 minutes: 12-13 04:32Z five runs were rejected, held, and
    # retried on the same login at 04:40 (377-443 s); a75c0's and aabe2's retries finished 0 yet read as 2 lost runs.
    # A same-login retry counts when it is the session's very next start (nothing else ran in between) within that hour.
    session_starts = {}
    for start, end in went_on:
        for sid in sessions(start): session_starts.setdefault((start.get("name"), sid), []).append(start.get("at", ""))
    moved_at = {}
    for r in log:
        if r.get("event") == "moved" and r.get("name") and r.get("at", "") <= t1: moved_at.setdefault(r["name"], []).append(r.get("at", ""))
    def taken_up(e):
        try: te = dt.datetime.fromisoformat(e.get("at", "")).timestamp()
        except ValueError: return False
        for a in moved_at.get(e.get("name"), []):
            try: ta = dt.datetime.fromisoformat(a).timestamp()
            except ValueError: continue
            if 0 <= ta - te <= 180: return True
        key = (e.get("name"), e.get("session"))
        after = [a for a in session_starts.get(key, []) if a > e.get("at", "")]
        if after and min(after) in successful_retries.get(key, []):
            try: ta = dt.datetime.fromisoformat(min(after)).timestamp()
            except ValueError: return False
            if 0 <= ta - te <= LOGIN_RETRY_S: return True
        return False
    def resumed(e):
        if e.get("by") == "login_rejected": return taken_up(e)
        if e.get("by"): return e["by"] in DELIBERATE_END
        t = e.get("at", "")
        try: te = dt.datetime.fromisoformat(t).timestamp()
        except ValueError: return False
        for a in by_name.get(e.get("name"), []):
            try: ta = dt.datetime.fromisoformat(a).timestamp()
            except ValueError: continue
            if 0 <= ta - te <= 180: return True
        return False
    # A run stopped by its provider's usage limit is held and resumed (or handed to an heir) by the starter: not a
    # failure. Its "limited" event names the run but may carry another session id (a codex thread id), so match on
    # name and time: a limited event for the same name within 60 s after the end. (2026-11-07: 32 codex runs stopped
    # on Codex's limit read as fail_pct 0.0 -> 8.2.)
    lim = {}
    for r in log:
        if r.get("event") == "limited" and r.get("name") and r.get("at", "") <= t1: lim.setdefault(r["name"], []).append(r.get("at", ""))
    # A stop line can hold work for over an hour. Count a nonzero exit as
    # limited only when the next start explicitly resumes that session by t1.
    # The resumed attempt still owns any failure of its own.
    line_names = {e["name"] for e in ends if e.get("by") == "line_stopped" and e.get("name")}
    line_starts = {name: [] for name in line_names}
    for start in starts:
        for name in {start.get("name"), start.get("heir_of")} & line_names:
            line_starts[name].append(start)
    # A run stopped at half of Codex: by name, since a Codex agent's first run is logged under the starter's own id and its resume under Codex's.
    # One that goes on where its session can't be read (on Claude) does so as a new agent, its heir.
    def limited(e):
        if e.get("by") == "line_stopped":
            for start in line_starts.get(e.get("name"), []):
                if start["at"] > e["at"]:
                    return e.get("session") in sessions(start) and start.get("rewake") in ("limit", "stop_line") or start.get("rewake") == "codex_half" \
                        or start.get("heir_of") == e["name"]
            return False
        if e.get("by"): return e["by"] == "limit"
        try: te = dt.datetime.fromisoformat(e.get("at", "")).timestamp()
        except ValueError: return False
        for a in lim.get(e.get("name"), []):
            try: ta = dt.datetime.fromisoformat(a).timestamp()
            except ValueError: continue
            if 0 <= ta - te <= 60: return True
        return False
    # a rejected-login end can carry no exit code (12-13: 3 of 5 had exit None); its "by" still makes it a failure
    bad = [r for r in ends if (r.get("exit") not in (0, None) or r.get("by") == "login_rejected") and not resumed(r)]
    failed = [r for r in bad if not limited(r)]
    if lost is not None: lost.extend(failed)
    # a move (move=True: parked on a login that ran out, ended so it resumes on another) is logged as reaped but is no stuck run;
    # 4 of the 15 reaps on 11-24/25 were moves (i0441 read-back), so they count apart as runs_moved
    reaped = sum(1 for r in log if r.get("event") == "reaped" and not r.get("move") and t0 <= r.get("at", "") <= t1)
    return len(starts), len(failed), reaped, len(bad) - len(failed)

def failed_why(ends, log=()):
    """Failed runs by cause, most first: [{"why", "n", "first", "last"}]. fail_pct alone can't tell one dead login from many separate faults:
    on 12-31 146 runs hit one signed-out login, and the scoreboard said only "0.0 -> 15.9"."""
    at = {(r.get("name"), r.get("at", "")[:16]): r["login"] for r in log if r.get("event") == "login_rejected" and r.get("login")}   # the end itself doesn't say which login
    by = {}
    for r in ends:
        why = r.get("by") or f"exit {r.get('exit')}"
        if why == "login_rejected" and (login := at.get((r.get("name"), r.get("at", "")[:16]))): why += f" on {os.path.basename(str(login).rstrip('/'))}"
        by.setdefault(why, []).append(r.get("at", ""))
    return [{"why": k, "n": len(v), "first": min(v), "last": max(v)} for k, v in sorted(by.items(), key=lambda x: (-len(x[1]), x[0]))]

def reaped_repeat(log, t0, t1):
    """Reaps of an agent already reaped within the 3 h before (the reaper doubles that agent's quiet time, i0156), counted in the window."""
    last, n = {}, 0
    for r in sorted((r for r in log if r.get("event") == "reaped" and not r.get("move")), key=lambda r: r.get("at", "")):
        try: t = dt.datetime.fromisoformat(r["at"]).timestamp()
        except (KeyError, ValueError): continue
        if r.get("name") in last and t - last[r["name"]] <= 3 * 3600 and t0 <= r["at"] <= t1: n += 1
        last[r.get("name")] = t
    return n

def reaped_signalled(log, posts, t0, t1):
    """Reaps of an agent whose latest post before the reap ended with a Waiting: line (it said what it waited on), against bare parked shells."""
    n = 0
    bar_rows = once("bars", lambda: jsonl(HOME / ".hive" / "thread-status.jsonl"))
    # the reaped run's thread, from its start: an agent's newer bar or post in another thread ("Note for anyone editing the dash tests")
    # hid a0f4b's "Waiting: on a rerun of the 13 checks" in ui-redesign, and its 11-29 16:38 reap counted bare (improve-survey, 11-30)
    starts = sorted((r for r in log if r.get("event") == "start" and r.get("thread")), key=lambda r: r.get("at", ""))
    for r in log:
        if r.get("event") != "reaped" or r.get("move") or not (t0 <= r.get("at", "") <= t1): continue
        th = next((s["thread"] for s in reversed(starts) if s.get("name") == r.get("name") and s.get("at", "") <= r.get("at", "")), None)
        mine = [p for p in posts if p.get("from") == r.get("name") and p.get("at", "") <= r.get("at", "") and (th is None or p.get("thread") == th)]
        if mine and re.search(r"(?mi)^\s*waiting:", max(mine, key=lambda p: p["at"]).get("text", "")): n += 1; continue
        try: tr = dt.datetime.fromisoformat(r["at"]).timestamp()
        except (KeyError, ValueError): continue
        # the stop gate also takes the reason from the status bar's last line (`hive status`), so a bar that says Waiting: counts
        bars = [b for b in bar_rows if str(b.get("from", "")).lower() == r.get("name") and b.get("at", 0) <= tr and (th is None or b.get("thread") == th)]
        if bars and (str(max(bars, key=lambda b: b["at"]).get("text", "")).strip().splitlines() or [""])[-1].lower().startswith("waiting:"): n += 1
    return n

def noticed_in(posts, t0, t1, kinds=("works",)):
    """How many of the person's posts tell of a fault of these kinds that they ran into before the hive did (core/noticed.py reads them every hour); None while too few are read."""
    try: f = core_mod("noticed"); got = f.found(f.theirs(posts, t0, t1), kinds)
    except Exception: return None
    return None if got is None else len(got)

def chases_in(posts, t0, t1):
    """How many of their posts ask after work they wait for, from the same reading. Until 2026-12-29 a list of words counted them: it found 9 of the 44 the model finds in 12-15 to 12-29."""
    try: f = core_mod("noticed"); got = f.chases(f.theirs(posts, t0, t1))
    except Exception: return None
    return None if got is None else len(got)

def board_in(posts, t0, t1):
    ps = [p for p in posts if t0 <= p.get("at", "") <= t1]
    person = [p for p in ps if p.get("from") == "person"]
    return len(ps), len(person), noticed_in(posts, t0, t1)

UNHAPPY_D = 14   # days: a week holds too few of the person's posts to show a fall by a third
def unhappy_pct(posts, t1):
    """Of the person's posts in the two weeks before t1, whatever span the report has: the share that tells of a fault of any kind, their own words "it's still wrong"
    included, or asks after work they wait for. It reads the whole system. Never judge one change by it. None while too few of the posts are read."""
    t0, t1 = iso(t1 - dt.timedelta(days=UNHAPPY_D)), iso(t1)
    try: f = core_mod("noticed"); ps = f.theirs(posts, t0, t1); got, asks = f.found(ps, f.KINDS), f.chases(ps)
    except Exception: return None
    if got is None or asks is None or not ps: return None
    return round(100.0 * len({p["id"] for p, _ in got + asks}) / len(ps), 1)

AGENT = re.compile(r"[a-z][0-9a-f]{4}")

AUTO_NOTIFY = re.compile(r"\A\s*heavy: `.*\(auto notify\)", re.S)

def reply_s(posts, t0, t1):
    """Seconds from each of the person's posts in the window that names an agent to that agent's next post in the thread, sorted.
    A post with no reply yet is left out (not a number), so the count is the answered ones. The person says "hello?" after a minute.
    Posts answered by the same reply count once, timed from the earliest: a burst of five lines sent in a minute is one wait, not five
    (improve-survey 11-26: aca94's five-line burst made p90 96 where the waits gave 76)."""
    out, by_th = {}, {}
    for i, p in enumerate(posts): by_th.setdefault(p.get("thread") or p.get("id"), []).append((i, p))
    for i, p in enumerate(posts):
        if p.get("from") != "person" or not t0 <= p.get("at", "") <= t1: continue
        to = p.get("to") or []
        if isinstance(to, str): to = to.split()
        to = [n for n in (str(x).lstrip("@").lower() for x in to) if AGENT.fullmatch(n)]
        if not to: continue
        th = p.get("thread") or p.get("id")
        try: tp = dt.datetime.fromisoformat(p["at"]).timestamp()
        except (KeyError, ValueError): continue
        for j, q in by_th.get(th, []):
            if j <= i or str(q.get("from", "")).lower() != to[0]: continue
            # heavy's "finished rc N (auto notify)" goes out in the agent's name but answers nobody: 12-12, a5977's 494 s "reply" was one, the real answer came at 600 s
            if AUTO_NOTIFY.search(str(q.get("text", ""))): continue
            try: d = dt.datetime.fromisoformat(q["at"]).timestamp() - tp
            except (KeyError, ValueError): break
            k = q.get("id") or j
            out[k] = max(out.get(k, 0), d)
            break
    return sorted(out.values())

def done_min(posts, t0, t1):
    """Minutes from each post of the person's to the end of the run that did what it asked, over the runs graded in the window, shortest first.
    Their first reply can be "taking this"; this is the wait for the work. A run graded twice counts once, by its last grade.
    A run that took another post of theirs before it ended is left out: it ends with the last thing asked, so its end says nothing about the first
    ("make all corners curved", answered in 35 s, read 3.0 h; 26 of the 42 runs over an hour from 12-14 to 01-01 were such runs, improve-survey a7ee4)."""
    rows = {r["key"]: r for r in jsonl(HOME / "outcomes.jsonl") if r.get("key")}
    done = [r for r in rows.values() if r.get("from") == "person" and r.get("grade") == "delivered" and t0 <= r.get("at", "") <= t1]
    ids, out = {r.get("post") for r in done}, []
    theirs, sent = [], {}
    for p in posts:
        if p.get("from") != "person": continue
        if p.get("id") in ids: sent[p["id"]] = p
        to = p.get("to") or []
        if isinstance(to, str): to = to.split()
        try: theirs.append((dt.datetime.fromisoformat(p["at"]).timestamp(), p.get("id"), {str(x).lstrip("@").lower() for x in to}))
        except (KeyError, TypeError, ValueError): pass
    for r in done:
        try: a, z = dt.datetime.fromisoformat(sent[r["post"]]["at"]).timestamp(), dt.datetime.fromisoformat(r["ended"]).timestamp()
        except (KeyError, TypeError, ValueError): continue
        woke = {r["post"], *(r.get("also") or [])}   # several posts that woke it together are one ask
        if any(a < t < z and i not in woke and r.get("name") in to for t, i, to in theirs): continue
        out.append((z - a) / 60)
    return sorted(out)

def pct(xs, f, digits=None): return round(xs[min(len(xs) - 1, int(len(xs) * f))], digits) if xs else None

def watchdog_trips(t_from):
    """(key, t) per watchdog trip since t_from. From ~/.hive/watchdog-trips.jsonl (one row per trip, since 12-12) when it reaches back that far,
    else from watchdog.json "fired", which keeps only each key's last firing for 7 days: past weeks read low or empty there. None if neither."""
    rows = []
    try:
        for l in (STATE / "watchdog-trips.jsonl").read_text().splitlines():
            try: r = json.loads(l); rows.append((str(r["key"]), float(r["t"])))
            except (ValueError, KeyError, TypeError): pass
    except OSError: pass
    if rows and min(v for _, v in rows) <= t_from: return [r for r in rows if r[1] >= t_from]
    try: st = json.loads((STATE / "watchdog.json").read_text())
    except (OSError, ValueError): return rows or None
    seen = set(rows); return rows + [(k, v) for k, v in st.get("fired", {}).items() if v >= t_from and (k, v) not in seen]

def _span(t0, t1):
    try: return dt.datetime.fromisoformat(t0).timestamp(), dt.datetime.fromisoformat(t1).timestamp()
    except (ValueError, TypeError): return None, None   # window("2000", "9999") in the tests: no trip count for a bare year

def watchdog_in(t0, t1):
    a, b = _span(t0, t1)
    if a is None: return None
    trips = watchdog_trips(a)
    return None if trips is None else sum(1 for _, v in trips if a <= v <= b)

def watchdog_repeat_in(t0, t1, days=3):
    """Trips in the window whose kind (the key before ':') also fired in the `days` before it: a kind coming back, not a new break.
    watchdog_trips counts every trip, so a day of three different breaks each fixed within the hour reads the same as one noisy check
    firing three times (improve-survey 11-15..11-20: six readings of 3 to 11, every kind but handoff_dropped new each day)."""
    a, b = _span(t0, t1)
    if a is None: return None
    trips = watchdog_trips(a - days * 86400)
    if trips is None: return None
    before = {k.split(":")[0] for k, v in trips if a - days * 86400 <= v < a}
    return sum(1 for k, v in trips if a <= v <= b and k.split(":")[0] in before)

def stalled_now():
    try:
        out = subprocess.run([sys.executable, str(Hive), "stalled"], capture_output=True, text=True, timeout=60).stdout
        return sum(1 for l in out.splitlines() if l and not l.startswith(" "))
    except (OSError, subprocess.TimeoutExpired): return None

def cost_since(t0):
    """What hive-cost (module cost) says the hive's model use since t0 would cost at API list prices; None without the module."""
    exe = HOME / ".local" / "bin" / "hive-cost"
    if not exe.exists(): exe = HOME / "modules" / "cost" / "cost.py"
    if not exe.exists(): return None
    try:
        out = subprocess.run([str(exe), "--since", t0, "--by", "day", "--json"], capture_output=True, text=True, timeout=120).stdout
        return float(json.loads(out).get("total_usd", 0))
    except (OSError, ValueError, subprocess.SubprocessError, TypeError, AttributeError): return None

def cost_split(tp, t0):
    """(USD since tp, USD since t0): what module cost's spend() yields, read once and summed on each side of t0 (it keeps what it has read, so a run
    reads only what the transcripts grew by). Two hive-cost runs when the module can't be imported. Until 2026-12-27 this counted the calls in the chats'
    own files only, and missed about a fifth: shortenings, workflows' helpers, what a run books beyond its calls."""
    try:
        spec = importlib.util.spec_from_file_location("h2cost", HOME / "modules" / "cost" / "cost.py"); cm = importlib.util.module_from_spec(spec); spec.loader.exec_module(cm)
        cut, both, cur = t0[:19], 0.0, 0.0
        for c in getattr(cm, "spend", cm.calls)(cm.parse_since(tp)):   # calls: an installed Hive whose module is older than its core
            both += c["usd"]
            if (c.get("ts") or "")[:19] >= cut: cur += c["usd"]
        return round(both, 2), round(cur, 2)
    except Exception:
        return cost_since(tp), cost_since(t0)

def core_log(t0, t1, *args):
    """`git log` of core over the window, None where core isn't a git repo of its own: git would read the one above it, such as home's backup."""
    try: r = subprocess.run(["git", "log", f"--since={t0}", f"--until={t1}", *args], cwd=CORE, capture_output=True, text=True, timeout=120, env={**os.environ, "GIT_CEILING_DIRECTORIES": str(Path(CORE).parent)})
    except (OSError, subprocess.TimeoutExpired): return None
    return None if r.returncode else r.stdout

def commits_in(t0, t1):
    out = core_log(t0, t1, "--oneline")
    return None if out is None else len(out.splitlines())

def lines_in(t0, t1):
    """Core's lines over the window, the built files in dist/ left out: (added less taken out, taken out). Core only grew, and no number said so
    (blind-panel-1226 R14-1). None where core isn't a git repo."""
    if (out := core_log(t0, t1, "--numstat", "--format=", "--", ".", ":!dist")) is None: return None, None
    n = [[int(x) for x in l.split("\t")[:2]] for l in out.splitlines() if re.match(r"\d+\t\d+\t", l)]   # a picture or other binary reads "-"
    return sum(a - b for a, b in n), sum(b for _, b in n)

def projects_unmeasured():
    bad = []
    if (d := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(d)
    import plainfile
    for g in sorted(PROJECTS.glob("*/goals.md")):
        try: txt = plainfile.read_text(g, PROJECTS.parent)
        except OSError: continue
        if not MEASURE.search(txt): bad.append(g.parent.name)
    return bad

def focus_quiet():
    """From core/goals.py: the person's focuses (priorities.md) with no agent post for 4 h and nobody running. The long-horizon work is what goes quiet first (2026-11-05: 6 of 8 focuses silent 11-20 h while 35 short runs an hour cleared asks)."""
    try:
        gl = core_mod("goals")
        return gl.focus_quiet()
    except Exception: return None

def focus_quiet_free(quiet=None):
    """focus_quiet less the focuses held on the person, a Waiting/Blocked line or a Next: date still ahead (goals.quiet_held): the ones the hive let drop."""
    try:
        gl = core_mod("goals")
        if quiet is not None: gl.focus_quiet = lambda *a, **k: quiet   # just counted by focus_quiet(): no second pass over the board
        return gl.focus_quiet_free()
    except Exception: return None

def events_in(log, t0, t1, ev): return sum(1 for r in log if r.get("event") == ev and t0 <= r.get("at", "") <= t1)

def model_steps(posts, t0, t1, way):
    """Agents' own moves between models (hive model posts), leaving out the ones another post told them to make."""
    return sum(1 for p in posts if t0 <= p.get("at", "") <= t1 and re.match(rf"(Switching to|Next wake on) \S+ \({way} from ", str(p.get("text", ""))) and "picked for the post above" not in p["text"])

def for_you_numbers(posts, t0, t1):
    """For you lines from agents in the window and how many read as more than a plain ask (core/foryou.py)."""
    try:
        spec = importlib.util.spec_from_file_location("foryou", Path(__file__).resolve().parent / "foryou.py"); f = importlib.util.module_from_spec(spec); spec.loader.exec_module(f)
        n, flagged = f.tally(posts, t0, t1)
        kinds = {f"for_you_{k}": v for k, v in f.kind_tally(posts, t0, t1).items()}
        kinds["for_you_decidable"] = f.decidable_tally(posts, t0, t1)[1]  # lines naming none of the six person-only things (hive-meta 2026-11-23)
    except Exception: return {}
    return {"for_you_lines": n, "for_you_flagged": flagged, "for_you_flagged_pct": round(100.0 * flagged / n, 1) if n else 0.0, "decided_lines": decided_lines(posts, t0, t1), **reversal_numbers(posts, t0, t1), **kinds}

DECIDED_LINE = re.compile(r"^\s*(?:[-*>]\s*)?(?:\*\*|__)?decided(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*\S", re.I | re.M)

def decided_lines(posts, t0, t1):
    """`Decided:` lines from agents in the window (hive-meta P4; the convention's measure against person_asks). Same agent filter as For you: not the person, not the hive's own threads."""
    return sum(len(DECIDED_LINE.findall(str(p.get("text", "")))) for p in posts if t0 <= p.get("at", "") <= t1 and p.get("from") not in ("person", "starter", "keeper") and p.get("thread") not in ("keeper", "improve", "watchdog"))

REVERSE = re.compile(r"\b(revers\w*|undo|revert\w*|don'?t do (?:that|it|this)|stop doing|take (?:that|it) back)\b", re.I)

def reversal_numbers(posts, t0, t1, within_h=24):
    """Reversals per 100 `Decided:` lines (hive-meta P4): decisions in the window whose thread got a person post within 24 h that reads as a reversal (keyword match, so a count to watch, not a verdict). Empty when there are no decisions."""
    skip = ("person", "starter", "keeper"); n = rev = 0
    stamp = lambda a: dt.datetime.fromisoformat(str(a)[:19]).timestamp()
    said = {}   # thread -> when the person said something that reads as a reversal: one pass over the board, not one for each decision (13 s of `hive progress`, 2026-12-26)
    for q in posts:
        if q.get("from") == "person" and q.get("at", "") > t0 and REVERSE.search(str(q.get("text", ""))): said.setdefault(q.get("thread"), []).append(q["at"])
    for p in posts:
        if not t0 <= p.get("at", "") <= t1 or p.get("from") in skip or p.get("thread") in ("keeper", "improve", "watchdog"): continue
        k = len(DECIDED_LINE.findall(str(p.get("text", ""))))
        if not k: continue
        n += k; t = stamp(p["at"])
        if any(at > p["at"] and 0 < stamp(at) - t <= within_h * 3600 for at in said.get(p.get("thread"), ())): rev += k
    return {"reversals_per_100": round(100.0 * rev / n, 1) if n else 0.0} if n else {}

def summary_numbers():
    """From the dash module's lint: stale, duplicate and wrong-owner items in Where things stand, and threads open on the person that it lacks. None where there's no dash module."""
    try:
        spec = importlib.util.spec_from_file_location("needs_you", HOME / "modules" / "dash" / "needs_you.py"); n = importlib.util.module_from_spec(spec); spec.loader.exec_module(n)
        if _ONCE is not None: n.core = core_mod   # its own core() runs the module file again at every call, once per status bar
        c = n.flagged_count()
        if c is not None and c > 5:   # a high count (22 at 2026-11-10 21:08Z; 2 at 22:55Z, nothing measured between): keep the findings so the cause can be read
            try:
                away = n.core("away"); cur = n.load_json(n.OUT, {}) or {}
                f = [x for x in n.lint(cur.get("brief") or {}, [], n.core("asks").ledger(), list(away.lines(HOME / "board.jsonl")), n.status_bars(), time.time(), links=away.needs_order()[1]) if x["kind"] in n.LINT_FOCUS]
                with open(HOME / ".cache" / "summary-flagged-spikes.jsonl", "a") as fh: fh.write(json.dumps({"at": dt.datetime.utcnow().isoformat()[:19], "n": c, "findings": [str(x)[:200] for x in f]}) + "\n")
            except Exception: pass
        return {"summary_flagged": c, "needs_gap": n.needs_gap()}
    except Exception: return {"summary_flagged": None, "needs_gap": None}

def indep_review(e):
    """A ledger entry that records a review by someone other than the builder, on opus or fable (the Nov 6 rule: a design is reviewed on a stronger model by an agent that did not build it)."""
    r = (e.get("reviewed_by") or "").lstrip("@").lower()
    # the reviewer often logs its own review (by == reviewed_by), so that is allowed; the entry's builder is not recorded, independence is the logger's claim
    return bool(r) and e.get("review_model") in ("opus", "fable")

def window(t0, t1, log, posts, items):
    lost = []
    runs, failed, reaped, limited = runs_in(log, t0, t1, lost)
    nposts, nperson, noticed = board_in(posts, t0, t1)
    rs, ds = reply_s(posts, t0, t1), done_min(posts, t0, t1)
    landed = [e for e in items.values() if t0 <= e.get("at", "") <= t1]
    judged = [e for e in items.values() if t0 <= e.get("judged_at", "") <= t1 and e.get("judged_by") != "late-check" and e.get("status") not in CLOSING]
    rsi = [r for r in jsonl(RSI_LEDGER) if t0 <= r.get("at", "") <= t1]
    net, out = lines_in(t0, t1)
    w = {"from": t0, "to": t1, "runs": runs, "runs_failed": failed, "failed_why": failed_why(lost, log), "runs_reaped": reaped, "runs_reaped_signalled": reaped_signalled(log, posts, t0, t1), "runs_reaped_repeat": reaped_repeat(log, t0, t1), "runs_moved": events_in(log, t0, t1, "reaped") - reaped, "runs_limited": limited, "runs_login_rejected": events_in(log, t0, t1, "login_rejected"), "runs_woken": events_in(log, t0, t1, "woken"),
         "fail_pct": round(100.0 * failed / runs, 1) if runs else 0.0,
         "posts": nposts, "person_posts": nperson, "person_noticed_first": noticed, "person_looks": noticed_in(posts, t0, t1, ("looks",)), "person_way": noticed_in(posts, t0, t1, ("way",)), "person_chases": chases_in(posts, t0, t1), "watchdog_trips": watchdog_in(t0, t1), "watchdog_repeat": watchdog_repeat_in(t0, t1),
         "person_reply_p50_s": pct(rs, 0.5), "person_reply_p90_s": pct(rs, 0.9), "person_replies": len(rs), "person_done_p50_min": pct(ds, 0.5, 1), "person_done_p90_min": pct(ds, 0.9, 1), "person_done_runs": len(ds),
         "keeper_rounds": events_in(log, t0, t1, "keeper"), "improve_rounds": events_in(log, t0, t1, "improve"),
         "improvements_landed": len(landed), "improvements_judged": len(judged), "improvements_sized": sum(1 for e in landed if e.get("check") and e.get("gain") is not None and not e.get("unsized")), "reviews_independent": sum(1 for e in landed if indep_review(e)), **for_you_numbers(posts, t0, t1),
         "held": sum(1 for e in judged if e.get("status") == "held"), "reverted": sum(1 for e in judged if e.get("status") == "reverted"),
         "asks_done": asks_done_in(t0, t1), **leftovers_flow(items, t0, t1), "rsi_rounds": len(rsi), "rsi_wins": sum(1 for r in rsi if r.get("verdict") == "win"),
         "core_commits": commits_in(t0, t1), "core_lines_net": net, "core_lines_removed": out, **outcomes_in(t0, t1, posts), **kb_numbers(t0, t1),
         "model_steps_up": model_steps(posts, t0, t1, "up"), "model_steps_down": model_steps(posts, t0, t1, "down")}
    return w

def outcomes_in(t0, t1, posts=None):
    """From ~/outcomes.jsonl (core/outcomes.py): of the runs graded in the window, the share that delivered what their post asked, and how many were silent though named."""
    try:
        oc = core_mod("outcomes")
        s = oc.stats([r for r in jsonl(HOME / "outcomes.jsonl") if t0 <= r.get("at", "") <= t1])
    except Exception: return {"outcomes_graded": 0, "outcome_delivered_pct": None, "outcomes_silent": None, "outcomes_nothing": None, "outcomes_intent_only": None}
    if not s["outcomes_graded"]: return {"outcomes_graded": 0, "outcome_delivered_pct": None, "outcomes_silent": None, "outcomes_nothing": None, "outcomes_intent_only": None}  # no grades, so no count: "0 -> 11, worse" on the grader's first day was a false verdict
    out = {k: s[k] for k in ("outcomes_graded", "outcome_delivered_pct", "outcomes_silent", "outcomes_nothing", "outcomes_intent_only")}
    try: out.update(oc.followups(jsonl(HOME / "outcomes.jsonl"), t0, t1, board=posts))   # R39: of the handed-on/promised/long-job misses, the share whose work came within 6 h
    except Exception: pass
    return out

def kb_numbers(t0, t1):
    """From the kb query log (core/kbuse.py): searches, how many led to an observed read of what they showed, recall pointers, misses."""
    try:
        ku = core_mod("kbuse")
        x = ku.numbers(t0[:19], t1[:19], rs=once("kbuse", ku.records))
    except Exception: return {}
    # kb_finds counts every search, tests and bursts too (2026-11-15: 407, of which 342 were one tester's replay); kb_finds_counted is what kb_find_read_pct divides by (63).
    return {"kb_finds": x["finds"], "kb_finds_counted": x["finds_logged"], "kb_find_read_pct": x["find_read_pct"], "kb_dead_find_pct": x["find_dead_pct"], "kb_recall_injections": x["recalls"], "kb_recall_opened_pct": x["recall_opened_pct"], "kb_misses_explicit": x["misses"], "kb_miss_candidates": x["candidates"]}

LOWER_IS_BETTER = {"fail_pct", "person_unhappy_pct_14d", "runs_reaped", "runs_reaped_repeat", "person_noticed_first", "person_looks", "person_way", "person_chases", "person_reply_p50_s", "person_reply_p90_s", "person_done_p50_min", "person_done_p90_min", "runs_limited", "watchdog_trips", "watchdog_repeat", "stalled_threads", "improvements_overdue", "improvements_unproven", "projects_unmeasured", "asks_orphaned", "leftovers_orphaned", "asks_stale", "asks_unowned", "leftovers_unowned", "asks_oldest_open_d", "artifacts_stale", "outcomes_silent", "outcomes_nothing", "outcomes_intent_only", "focus_quiet", "focus_quiet_free", "for_you_lines", "for_you_flagged", "for_you_flagged_pct", "for_you_command", "for_you_many", "for_you_long", "for_you_chain", "for_you_ours", "for_you_decidable", "person_asks", "summary_flagged", "needs_gap"}
NEUTRAL = {"decided_lines", "reversals_per_100", "kb_finds", "kb_finds_counted", "kb_find_read_pct", "kb_dead_find_pct", "kb_recall_injections", "kb_recall_opened_pct", "kb_misses_explicit", "kb_miss_candidates", "model_steps_up", "model_steps_down", "runs", "runs_woken", "person_replies", "person_done_runs", "keeper_rounds", "improve_rounds", "core_commits", "core_lines_net", "core_lines_removed", "rsi_rounds", "reverted", "spend_usd", "asks_open", "leftovers_open", "leftovers_filed", "leftovers_closed", "outcomes_graded", "followup_misses"}  # activity and cost: context, not a score (the person: don't ration work for pace)
HEADLINE = ["person_unhappy_pct_14d", "kb_finds", "kb_finds_counted", "kb_find_read_pct", "kb_dead_find_pct", "kb_recall_injections", "kb_recall_opened_pct", "kb_misses_explicit", "kb_miss_candidates", "runs", "model_steps_up", "model_steps_down", "fail_pct", "runs_limited", "runs_reaped", "runs_reaped_signalled", "runs_reaped_repeat", "runs_woken", "person_noticed_first", "person_looks", "person_way", "person_chases", "person_reply_p50_s", "person_reply_p90_s", "person_done_p50_min", "person_done_p90_min", "person_done_runs", "watchdog_trips", "watchdog_repeat", "stalled_threads", "improvements_landed", "improvements_judged", "improvements_sized", "reviews_independent", "held", "reverted",
            "improvements_overdue", "improvements_unproven", "core_lines_net", "core_lines_removed", "reviews_independent", "focus_quiet", "focus_quiet_free", "for_you_lines", "for_you_flagged", "for_you_flagged_pct", "for_you_command", "for_you_many", "for_you_long", "for_you_chain", "for_you_ours", "for_you_decidable", "decided_lines", "reversals_per_100", "person_asks", "summary_flagged", "needs_gap", "asks_open", "leftovers_open", "leftovers_filed", "leftovers_closed", "asks_orphaned", "leftovers_orphaned", "asks_stale", "outcomes_intent_only", "asks_unowned", "leftovers_unowned", "asks_done", "asks_oldest_open_d", "outcome_delivered_pct", "followup_closed_pct", "followup_misses", "outcomes_silent", "outcomes_nothing", "outcomes_graded", "rsi_rounds", "rsi_wins", "keeper_rounds", "improve_rounds", "core_commits", "projects_unmeasured", "artifacts_stale", "spend_usd"]

def scoreboard(since):
    global _ONCE
    _ONCE = {}
    try: return _scoreboard(since)
    finally: _ONCE = None

def _scoreboard(since):
    d = span(since); t1 = now(); t0 = t1 - d; tp = t0 - d
    # the two memory-heavy steps that share nothing go first, so their peaks don't sit on top of the loaded board
    stalled = stalled_now(); both, cur_cost = cost_split(iso(tp), iso(t0))
    log, posts, items = jsonl(LOG), jsonl(BOARD), ledger()
    cur = window(iso(t0), iso(t1), log, posts, items)
    prev = window(iso(tp), iso(t0), log, posts, items)
    cur["paused_share"], prev["paused_share"] = paused_share(t0, t1), paused_share(tp, t0)  # a window the hive sat paused in reads the pause
    cur["spend_usd"] = None if cur_cost is None else round(cur_cost, 2)
    prev["spend_usd"] = None if both is None or cur_cost is None else round(both - cur_cost, 2)
    cur["person_unhappy_pct_14d"], prev["person_unhappy_pct_14d"] = unhappy_pct(posts, t1), unhappy_pct(posts, t1 - dt.timedelta(days=UNHAPPY_D))   # the two weeks before these, not the span before
    od = due_groups(items)
    fq = focus_quiet(); fqf = focus_quiet_free(fq); unmeasured = projects_unmeasured()
    cur["artifacts_stale"] = fresh_count()  # core/fresh.py: downstream artifacts older than their source
    cur.update(stalled_threads=stalled, improvements_overdue=len(od), improvements_unproven=len(twice_open(items)), overdue_ids=[e["id"] for g in od for e in g],
               focus_quiet=None if fq is None else len(fq), focus_quiet_threads=fq or [], focus_quiet_free=None if fqf is None else len(fqf),
               projects_unmeasured=len(unmeasured), projects_unmeasured_names=unmeasured, at=iso(t1), since=since, **summary_numbers(), **asks_numbers(iso(t1)))
    snaps = jsonl(SNAPS)
    older = next((s for s in reversed(snaps) if s.get("since") == since and s.get("at", "") < iso(t0)), None)
    for k in ("stalled_threads", "improvements_overdue", "improvements_unproven", "focus_quiet", "focus_quiet_free", "projects_unmeasured", "person_asks", "summary_flagged", "needs_gap", "asks_open", "leftovers_open", "asks_orphaned", "leftovers_orphaned", "asks_stale", "asks_unowned", "leftovers_unowned", "asks_oldest_open_d"):
        if older and k in older: prev[k] = older[k]
    return cur, prev

def fresh_count():
    try:
        spec = importlib.util.spec_from_file_location("fresh", CORE / "fresh.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        return m.stale_count()
    except Exception: return None

def asks_numbers(t1):
    """From the asks register (core/asks.py): open and owned, orphaned (nobody moving them for 6 h), unowned (open with no owner for 6 h, busy thread or not), oldest open one that isn't waiting for its date, in days."""
    try:
        asks = core_mod("asks")
        items = asks.ledger()
    except Exception: return {}
    o = [e for e in asks.open_items(items) if e.get("status") in ("open", "owned") and e.get("kind") != "direction"]
    t = dt.datetime.fromisoformat(t1)
    waits = getattr(asks, "not_due", lambda e, t=None: False)   # an owned ask before its `after` date is open, and nobody is late on it
    oldest = min((e.get("when") or e.get("at") for e in o if not waits(e, t)), default=None)
    stale = getattr(asks, "stale_items", lambda items, t=None: [])(items, t=t)
    orph = [x[0] for x in asks.orphaned(items, t=t)]
    un = getattr(asks, "unowned_items", lambda items, t=None: [])(items, t=t)
    return {"asks_open": len(o), "person_asks": sum(1 for e in items.values() if e.get("status") == "person" and e.get("kind") != "direction"), "asks_orphaned": sum(1 for e in orph if e.get("kind") != "leftover"), "asks_stale": len(stale),
            "asks_unowned": sum(1 for e in un if e.get("kind") != "leftover"), "leftovers_unowned": sum(1 for e in un if e.get("kind") == "leftover"),
            "leftovers_open": sum(1 for e in o if e.get("kind") == "leftover"), "leftovers_orphaned": sum(1 for e in orph if e.get("kind") == "leftover"),
            "asks_oldest_open_d": None if not oldest else round((t - dt.datetime.fromisoformat(oldest)).total_seconds() / 86400, 1)}

def leftovers_flow(items, t0, t1):
    """Leftovers filed and closed (done or dropped) in the window, from the asks register, so leftovers_open can be read as a rate."""
    try:
        asks = core_mod("asks")
        L = [e for e in asks.ledger().values() if e.get("kind") == "leftover"]
    except Exception: return {}
    return {"leftovers_filed": sum(1 for e in L if t0 <= e.get("at", "") <= t1), "leftovers_closed": sum(1 for e in L if e.get("status") in ("done", "dropped") and t0 <= (e.get("done_at") or "") <= t1)}

def asks_done_in(t0, t1):
    try: rows = jsonl(HOME / "asks.jsonl")
    except Exception: return 0
    return sum(1 for r in rows if r.get("status") == "done" and t0 <= r.get("at", "") <= t1)

# A percentile over a handful of samples moves on one slow reply (person_reply_p90_s 80 -> 111 on 4 replies, 12-18):
# under MIN_SAMPLE in either window it is shown but neither better nor worse, and the keeper doesn't pick it.
SAMPLE = {"person_reply_p50_s": "person_replies", "person_reply_p90_s": "person_replies", "person_done_p50_min": "person_done_runs", "person_done_p90_min": "person_done_runs"}
MIN_SAMPLE = 10

def thin(k, cur, prev):
    """The smaller sample size behind k when either window has under MIN_SAMPLE, else None."""
    n = SAMPLE.get(k)
    if not n: return None
    m = min(cur.get(n) or 0, prev.get(n) or 0)
    return m if m < MIN_SAMPLE else None

def worst(cur, prev):
    """The numbers that got worse, worst first (by relative change), for the keeper to pick from."""
    out = []
    for k in HEADLINE:
        a, b = cur.get(k), prev.get(k)
        if a is None or b is None or k in NEUTRAL or thin(k, cur, prev) is not None: continue
        d = (a - b) if k in LOWER_IS_BETTER else (b - a)
        if d > 0: out.append((d / (abs(b) + 1), k, b, a))
    return sorted(out, reverse=True)

def text(cur, prev, index=""):
    lines = [*([index, ""] if index else []), f"Hive progress, last {cur['since']} vs the {cur['since']} before (snapshot {cur['at'][:16]}Z)", "", "| number | before | now | |", "|---|---|---|---|"]
    for k in HEADLINE:
        a, b = cur.get(k), prev.get(k)
        mark = ""
        if a is not None and b is not None and a != b and k not in NEUTRAL:
            better = (a < b) if k in LOWER_IS_BETTER else (a > b)
            mark = "better" if better else "worse"
            if thin(k, cur, prev) is not None: mark = f"thin (n={thin(k, cur, prev)})"
        lines.append(f"| {k} | {'-' if b is None else b} | {'-' if a is None else a} | {mark} |")
    if cur.get("person_unhappy_pct_14d") is not None: lines[:0] = [f"The person complained, corrected or chased in {cur['person_unhappy_pct_14d']}% of their posts of the last {UNHAPPY_D} days" + (f", {prev['person_unhappy_pct_14d']}% in the {UNHAPPY_D} before" if prev.get("person_unhappy_pct_14d") is not None else "") + ". This reads the whole system; it can't judge one change.", ""]
    ps = [(n, w.get("paused_share") or 0) for n, w in (("this", cur), ("the one before", prev))]
    if any(v for _, v in ps): lines.append("\nPaused: " + ", ".join(f"{n} window {round(100 * v)}%" for n, v in ps if v) + " (by hand or on usage), so its moves read the pause, not a change.")
    if cur.get("failed_why"): lines.append("\nFailed runs by cause: " + "; ".join(f"{w['n']} {w['why']} ({w['first'][5:16]}Z" + (f" to {w['last'][5:16]}Z)" if w["last"][:16] != w["first"][:16] else ")") for w in cur["failed_why"][:5]) + (f"; {len(cur['failed_why']) - 5} more causes" if len(cur["failed_why"]) > 5 else "") + ".")
    if cur.get("overdue_ids"): lines.append(f"\nOverdue for judgement: {', '.join(cur['overdue_ids'])} (`hive improve list --due`)")
    if cur.get("asks_orphaned"): lines.append(f"Asks of the person nobody is moving: {cur['asks_orphaned']} (`hive asks check`)")
    if cur.get("leftovers_orphaned"): lines.append(f"Work agents left undone that nobody is moving: {cur['leftovers_orphaned']} (`hive asks check`, kind leftover)")
    if cur.get("asks_stale"): lines.append(f"Open asks over 3 days old in busy threads: {cur['asks_stale']} (`hive asks check`, stale section)")
    if cur.get("asks_unowned") or cur.get("leftovers_unowned"): lines.append(f"Open asks with no owner for over 6 h in busy threads: {cur.get('asks_unowned', 0)} of the person, {cur.get('leftovers_unowned', 0)} left by agents (`hive asks check`, unowned section)")
    if cur.get("outcomes_silent") or cur.get("outcomes_nothing"): lines.append(f"Runs that were asked something and delivered nothing: {cur.get('outcomes_nothing', 0)} posted but did not deliver, {cur.get('outcomes_silent', 0)} silent though named (`hive outcomes list --grade nothing`)")
    if cur.get("summary_flagged"): lines.append(f"Where things stand has {cur['summary_flagged']} stale, duplicate or wrong-owner items (`hive summary lint`)")
    if cur.get("needs_gap"): lines.append(f"Threads open on the person that Where things stand lacks: {cur['needs_gap']} (`hive summary lint`, count finding)")
    if cur.get("focus_quiet"): lines.append(f"Focuses of the person with nobody on them for over 4 h: {cur['focus_quiet']} ({', '.join(cur.get('focus_quiet_threads', []))}; `hive goals --idle`, start a fresh agent on each)")
    if cur.get("artifacts_stale"): lines.append(f"Stale artifacts: {cur['artifacts_stale']} (`hive fresh` names them)")
    if cur.get("projects_unmeasured_names"): lines.append(f"Projects whose goals.md names no measure: {', '.join(cur['projects_unmeasured_names'])}")
    w = worst(cur, prev)
    if w: lines.append("Got worse, worst first: " + ", ".join(f"{k} {b}->{a}" for _, k, b, a in w[:4]))
    return "\n".join(lines)

# The one place the core names the lab's index. `hive steer` and the head of `hive progress` both read it through here;
# the lab's scripts (index, roots, pickup_causes, durability, safety, lab, movers) move into the core after the lab's 11-17 closing verdict.
STEER_INDEX = HOME / "core" / "steer" / "index.py"

def cmd_steer(a):
    """hive steer [--brief|--first|--log|...]: the few numbers the hive steers by (the RSI lab's index), flags handed to it whole."""
    if not STEER_INDEX.exists():
        sys.exit(f"hive steer: the index is not at {STEER_INDEX} (core/steer moved); `hive progress` still prints the table.")
    os.execv(sys.executable, [sys.executable, "-I", str(STEER_INDEX)] + list(a.rest))

def steer_start():
    """Start the RSI lab's index (the few numbers the hive steers by, in the order the person named their pain points; the table below is for diagnosis).
    Started before the scoreboard and read after it, so its 15 s (13 of them safety.py's scan) overlap the table's (2026-11-15, continuity.md R43)."""
    try: return subprocess.Popen([sys.executable, "-I", str(STEER_INDEX), "--brief"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    except Exception: return None

def steer(p=None):
    p = p or steer_start()
    if p is None: return ""
    try:
        out, _ = p.communicate(timeout=60)
        return out.strip() if p.returncode == 0 else ""
    except Exception:
        p.kill(); p.wait(); return ""

def cmd_progress(a):
    sp, t_go = None if a.json else steer_start(), time.monotonic()
    try: cur, prev = scoreboard(a.since)
    except BaseException:
        if sp: sp.kill(); sp.wait()
        raise
    try: cur["took_s"], cur["load1"] = round(time.monotonic() - t_go, 1), round(os.getloadavg()[0], 1)  # R43: the scoreboard's own seconds and the load it ran at, so a slow table can be told from a busy machine
    except OSError: pass
    if a.snapshot: append(SNAPS, cur)
    if a.json: print(json.dumps({"now": cur, "before": prev, "worse": worst(cur, prev)}, indent=1)); return
    t = text(cur, prev, steer(sp))
    print(t)
    if a.post:
        subprocess.run([sys.executable, str(Hive), "post", "--thread", "progress"], input=t, text=True,
                       env={**os.environ, "HIVE_NAME": os.environ.get("HIVE_NAME", "progress")})

def main(argv=None):
    ap = argparse.ArgumentParser(prog="hive improve / hive progress", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(required=True)
    p = sp.add_parser("log", help="log a landed change: --what, --measure (required), --check CMD --want up|down [--band N] [--kind fix|behaviour] [--control CMD] [--gain N --needs TEXT --beats TEXT: the size, written before landing] (written at landing, a command printing the number: a script judges it; a fix is due in 48h, a behaviour change in 7d against a --control it didn't touch), --revisit 7d|YYYY-MM-DD, --where, --hypothesis, --baseline, --commit, --thread, --also IDS (warns when the measure names a number an open landing, revisit still ahead, names)")
    for f in ("what", "measure", "revisit", "where", "hypothesis", "baseline", "commit", "thread", "check", "want", "kind", "control"): p.add_argument("--" + f)
    p.add_argument("--band", type=float, help="the move that counts as noise (default 5%% of the baseline, and for a count at least 2 x sqrt(before + after))")
    p.add_argument("--rate", action="store_true", help="the check prints a rate or a paired comparison, not a count: its noise is 5%% of the baseline, and a hive pause over its window is noted, not made inconclusive")
    p.add_argument("--fixed", action="store_true", help="the check reads a fixed result (a score file, a bench grade), not the hive's recent activity: autojudge reads it through a hive pause and notes the pause")
    p.add_argument("--before-check", dest="before_check", metavar="CMD", help="for a --check that reads 0 only because it counts from the landing: prints the same number for a stretch of the same length that ended at the landing. The revisit is compared with it, and the row can still read held")
    p.add_argument("--from-zero", dest="from_zero", metavar="WHY", help="the number really stood at 0 before the change (nothing could do this yet), when log takes the 0 for a window that has only begun")
    p.add_argument("--ran", metavar="CMD", help="with --want down: prints how many runs the check's window holds; at 0 a low count reads inconclusive, not held. Without it a journalctl -u check needs a finished run of that unit")
    p.add_argument("--gain", type=float, help="the size: the move you expect in the check's number by the cut-off (--revisit), in its own units and above 0 (--want gives the direction). The check reads at landing and once more at the cut-off, not between, and the verdict prints this beside what came. A --check row without --gain, --needs and --beats is logged all the same and marked unsized")
    p.add_argument("--needs", metavar="TEXT", help="what the number will rest on by the cut-off, e.g. '40 graded runs' or '12 days of readings'")
    p.add_argument("--beats", metavar="TEXT", help="the strongest cheap alternative the change must beat, e.g. 'last week's number' or 'the one-line version' (--control CMD is the do-nothing comparison and does not stand in for it). The verdict names it, for whoever reads the number")
    p.add_argument("--reviewed-by", dest="reviewed_by", help="the agent that reviewed this design or build and did not build it (counted as reviews_independent when --model is opus or fable)")
    p.add_argument("--model", help="the reviewer's model: opus|fable count as an independent review, anything else does not")
    p.add_argument("--no-check", metavar="WHY", help="why no command can read this number")
    p.add_argument("--expect", metavar="TEXT", help="for a gain no number reads: what will be visibly better, who could see it, and what would count as not better, written before it lands; a non-builder judges it at the revisit. A wrong or unchecked number is worse than none")
    p.add_argument("--also", action="append", help="ids of open landings on the same number, judged together with this one at the revisit (silences the overlap warning)")
    p.add_argument("--shared", action="store_true", help="the --check reads the number a linked landing reads (its command, or the same number now), on purpose: logged, judged together with it. Without --split or --shared such a landing is not logged")
    p.add_argument("--split", metavar="HOW", help="the --check counts only this change's own cases, though its measure names a number other landings share: say how (its rows, runs, path). Its verdict is then not made inconclusive by the overlap; a check identical to another open row's is refused")
    p.set_defaults(f=cmd_log)
    p = sp.add_parser("judge", help="judge a landed change on its revisit date: ID reverted|inconclusive --why 'the number vs baseline', or held --before N --now N --why ...; expired (its case never came up) or unjudgeable (no number exists) close it with no verdict, never by its owner; level (a non-owner's fresh reading inside a stated band of the logged baseline; the row has an expect, or a --gain from its first record): --now N --before N --band N [--pre N]")
    p.add_argument("id"); p.add_argument("verdict", choices=VERDICTS); p.add_argument("--why", default=""); p.add_argument("--self", action="store_true")
    p.add_argument("--now", type=float, help="held, level: the fresh reading of the row's own number"); p.add_argument("--before", type=float, help="held: the number before the change; level: the row's logged baseline (for a row with no expect, closed on its --gain: what its check read when logged)")
    p.add_argument("--want", choices=("up", "down"), help="held: the way the number should move, when the row doesn't say"); p.add_argument("--rate", action="store_true", help="held: the two numbers are shares or averages, not counts")
    p.add_argument("--band", type=float, help="level: the noise band, set from a stated spread or count in --why"); p.add_argument("--pre", type=float, help="level: the number over a window before landing, when --why cites one")
    p.add_argument("--apart", help="FROM..TO (ISO): the number was read over a window when only this row was live, after it landed and before every row it shares a number with; a held then stays held")
    p.add_argument("--base", help="BFROM..BTO (ISO; a time with no zone is UTC), with --apart: the baseline window, ending within the hour before this row landed, with --apart starting within the hour after, the two within a fifth of each other in length; a row it shares a number with that landed a whole window before BFROM (and was never read as reverted) is live in both, so it doesn't block. --why gives the number over each"); p.set_defaults(f=cmd_judge)
    p = sp.add_parser("fixed", help="mark a landed row's check as reading a fixed result file, so a hive pause neither delays nor voids its verdict; never by its owner: ID --why 'what it reads'")
    p.add_argument("id"); p.add_argument("--why", required=True); p.set_defaults(f=cmd_fixed)
    p = sp.add_parser("ran", help="give a landed --want down row the command that counts its runs, so a job that never ran can't read as fixed; never by its owner: ID --count CMD --why 'what it counts'")
    p.add_argument("id"); p.add_argument("--count", required=True); p.add_argument("--why", required=True); p.set_defaults(f=cmd_ran)
    p = sp.add_parser("reading", help="mark a row that read a number and changed nothing (no --where, no --commit) as a reading, not owed a verdict; never by its owner: ID --why 'what it read, for what'")
    p.add_argument("id"); p.add_argument("--why", required=True); p.set_defaults(f=cmd_reading)
    p = sp.add_parser("defer", help="move a due hand-judged row's revisit when what it rests on comes later; never by its owner, at most 21 days ahead and twice a row: ID --to YYYY-MM-DD --why 'what it waits on, with a post id or path'")
    p.add_argument("id"); p.add_argument("--to", required=True); p.add_argument("--why", required=True); p.set_defaults(f=cmd_defer)
    p = sp.add_parser("keep", help="write why a change that read inconclusive twice stays on; never by its owner: ID --why 'what goes wrong without it, or what it still does that you saw'")
    p.add_argument("id"); p.add_argument("--why", required=True); p.set_defaults(f=cmd_keep)
    p = sp.add_parser("list", help="the ledger; --due for revisits past their date"); p.add_argument("--due", action="store_true"); p.add_argument("--json", action="store_true"); p.set_defaults(f=cmd_list)
    p = sp.add_parser("attach", help="give a logged change a check after the fact, on or after its revisit date; the number is kept but never counts as held (late-check): ID --check CMD --want up|down [--band N] [--before N: the number from before the change; without it, measured now and read in 48 h]")
    p.add_argument("id"); p.add_argument("--check", required=True); p.add_argument("--want"); p.add_argument("--band", type=float); p.add_argument("--before", type=float); p.set_defaults(f=cmd_attach)
    p = sp.add_parser("autojudge", help="run the checks that are due and write verdicts, no model (hourly, after hive outcomes grade)"); p.add_argument("--no-post", action="store_true"); p.set_defaults(f=cmd_autojudge)
    p = sp.add_parser("joint", help="credit a group of rows that share one number when every row read the same verdict (behind joint_verdicts in core/config.json)"); p.add_argument("--dry", action="store_true"); p.add_argument("--read", metavar="ID", help="rerun every check in ID's group now, by a non-owner of all of them; held jointly only if each moved its wanted way past its before with no window over 25%% paused"); p.set_defaults(f=cmd_joint)
    p = sp.add_parser("num", help="one scoreboard number for a --check: FIELD, the latest snapshot's, or the mean over --from ISO --to ISO")
    p.add_argument("field"); p.add_argument("--from", dest="frm"); p.add_argument("--to"); p.set_defaults(f=cmd_num)
    p = sp.add_parser("show", help="one entry in full"); p.add_argument("id"); p.set_defaults(f=cmd_show)
    p = sp.add_parser("progress", help="the scoreboard: --since 1d (default), --snapshot appends to ~/progress.jsonl, --post puts it in thread progress, --json")
    p.add_argument("--since", default="1d"); p.add_argument("--snapshot", action="store_true"); p.add_argument("--post", action="store_true"); p.add_argument("--json", action="store_true"); p.set_defaults(f=cmd_progress)
    p = sp.add_parser("steer", help="the few numbers the hive steers by (the RSI lab's index); flags go to it whole"); p.add_argument("rest", nargs=argparse.REMAINDER); p.set_defaults(f=cmd_steer)
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["steer"]:  # argparse refuses a REMAINDER that starts with a flag: hand the index its flags whole
        rest = argv[1:]; return cmd_steer(argparse.Namespace(rest=rest[1:] if rest[:1] == ["--"] else rest))
    a = ap.parse_args(argv); a.f(a)

if __name__ == "__main__": main()
