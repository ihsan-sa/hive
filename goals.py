#!/usr/bin/env python3
"""hive goals: the hive's goals in one place, each with who is moving it, no model use.

The person's goals are spread over four records: the focuses in ~/kb/priorities.md (their numbered list), the standing
directions in the asks register (kind direction), the goals.md of each project, and the open asks. Nothing joined them, so
"is anyone working toward X" was a search. Built 2026-11-04 for the ask that goals be extracted from every interaction, filed,
and worked toward (post 11040210d8cf). A goal with no thread post for days and nobody running in it is listed as idle, oldest
first, for the keeper to start someone on, or to say in the thread why it waits.

Ladders (2026-11-06, thread focus-ladders): a `## Ladder` section in a goals.md (or a `## <Topic> ladder` section naming its own thread, one goal each) lists next steps that need nobody's sign-off, each with a
`check:` that says when it is done. HW projects keep moving because their gates define the next step; focuses stopped because a fresh agent
with a thin brief re-read "nothing left" and repeated it. `hive goals --brief THREAD` hands a round its rung, and `hive goals --rounds` counts how
many rounds did work rather than report a wait.
"""
import argparse, datetime as dt, functools, importlib.util, json, os, re, subprocess, sys, threading, time, zlib
from collections import Counter
from pathlib import Path

HOME = Path.home()
CORE, PROJECTS, KB, RUN = HOME / "core", HOME / "projects", HOME / "kb", HOME / "run"
BOARD = HOME / "board.jsonl"
OUTCOMES = HOME / "outcomes.jsonl"   # hive outcomes' grade of each run: the brief tells a woken worker when its last round in the thread was graded nothing
FOCUS = re.compile(r"^\s*(\d+)\.\s+\*\*(.+?)\*\*\s*\((?:thread\s+)?`([^`]+)`", re.M)
MEASURE = re.compile(r"^.*\b(measure|metric|score|yardstick|benchmark|pass rate|p&l|sharpe)\b.*$", re.I | re.M)   # the same words progress.py counts as a measure
THREAD = re.compile(r"\bthreads?\s+`?([0-9a-f]{12}|[a-z][a-z0-9-]{2,})`?", re.I)
NOT_AGENTS = {"person", "hives", "box", "starter", "watchdog", "progress", "asks", "keeper-timer", "postland", "leftover-router", "file-check"}
IDLE_D = 2.0   # a project goal with no agent post in its thread for this long and nobody running in it is idle
FOCUS_IDLE_H = 2.0   # a focus of the person's goes idle much sooner: it is their current work, and a focus is never held for an idle owner (2026-11-05, post 1104224972e6)

LADDER = re.compile(r"^##\s+Ladder\b(.*)$", re.M)
LADDER_ANY = re.compile(r"^##\s+(.*\bladder\b.*)$", re.M | re.I)   # a topic ladder of its own: `## Reflection ladder (thread meta-reflect)` moves at a focus's pace in that thread
RUNG = re.compile(r"^\s*-\s+\[([ x!])\]\s+(.+)$", re.M)
AFTER = re.compile(r"\bafter:\s*(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)Z?\b")   # a day, or a UTC minute (after:2026-11-08T09:50Z) for a rung that waits on a timed run; a space after the colon gates too (kb-search's "after: 2026-11-26" came up 7 days early, a518b 2026-11-19)
GATE = re.compile(r"\b(?:on or after|not before|after|on|from|until|revisits?|re-?recheck|re-?check|recheck|read(?:ing)?|judge)\b[^.;:()]{0,24}?\b(\d{4}-\d{2}-\d{2})\b", re.I)   # the same wait in words: 38 of 47 floor rounds that did nothing (2026-11-09/10) woke on a reading written with a date but no after:
CHECK_ON = re.compile(r"check:\s*(?:on or after|not before|on|after|from)\s+(\d{4}-\d{2}-\d{2})\b", re.I)   # a check that opens with its date ("check: on 2026-11-18 ...") can't pass before it; other dates in a check don't gate (rsi-lab 11-11: 3 such rungs woke the keeper every 2 h)
SINCE = re.compile(r"\bon-post:[\w-]+ since:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})Z")   # edit_rung writes this minute beside a new watch; only person posts from then on count
ON_POST = re.compile(r"\bon-post:([\w-]+)")   # a standing watch (`on-post:THREAD`): due only when the person has posted in THREAD since the last brief that handed this rung (hive-meta R76: an "Each round, log every send the person confirms" rung, re-dated by hand, woke a313b 3 times in 11 h with nothing to log)
WHEN = re.compile(r"\bwhen:`([^`]+)`")   # a gate on a file row or another agent's post (`when:`CHECK``): handed out only when CHECK (sh, from ~, 20 s) exits 0 (hive-meta R88: ae428's and a9323's rungs waited on such a row with a date guessed by hand)
WHEN_S = 20
PERSON_WAIT = re.compile(r"\bFor you [0-9a-f]{12}\b(?![^)\n]*(?<!not )(?<!not yet )\b(?:answered|given|done)\b)"
                         r"|(?<!while )(?<!not )(?<!no longer )(?<!was )(?<!were )(?<!still )(?<!n't )\b(?:wait(?:s|ing)?|held|blocked) (?:only )?(?:on|for|until) the person(?:'s)?\b"
                         r"|(?<!that )(?<!who )\bneeds the person\b", re.I)   # waiting words, not the person's X as an agent's object, a negation or a past wait (a87af's reviews, 112908149c8f, 112908188aac)
NOTE_TAIL = 90   # person_wait(): how much text may follow the waiting words in a rung's closing note
def person_wait(text):
    """Does an open rung say it waits on the person? Before `check:` the words count anywhere. After it they count only as the rung's last sentence, where rounds
    add their notes ("check: ... (code approved; the deploy waits for the person's Approve on 12271455c238)"): the keeper read only the first part and woke
    adfef on 2026-12-27 for a deploy it could not do (hive-meta R128d). Waiting words in the middle of a check or an older note hold nothing."""
    head, _, tail = text.partition("check:")
    if PERSON_WAIT.search(head): return True
    m = None
    for m in PERSON_WAIT.finditer(tail): pass
    rest = tail[m.end():] if m else ""
    return bool(m) and len(rest) <= NOTE_TAIL and not re.search(r"[.!?)]\s+\S| \u2014 ", rest)
def person_answered(thread, text):
    """Has the person (or rootwarden, acting on their Approve) answered since the rung was last handed out? In the ladder's own thread only the person counts; elsewhere, the person
    in the thread of a post the rung cites, or a post by either that names that post's id: an Approve is pressed on the ask, not in the ladder's thread."""
    if watch_fresh(thread, text): return True
    ids = set(POST_ID.findall(text))
    if not ids: return False
    board = board_posts(); at = {p["id"]: (p.get("at", ""), p.get("thread")) for p in board if p.get("id") in ids}
    if not at: return False
    handed = _HANDED["posts"] if _HANDED.get("board") is board else _handed(board)   # watch_fresh has just read them
    key = _rkey(text)[:70]; last = max([a for a, k in handed if key in k] + [max(a for a, _ in at.values())])
    threads = {th for _, th in at.values()}
    for p in board:
        who = str(p.get("from", "")).lower()
        if p.get("at", "") <= last or who not in ("person", "rootwarden"): continue
        if (who == "person" and p.get("thread") in threads) or any(i in (p.get("text") or "") or p.get("re") == i for i in at): return True
    return False
PERSON_WAIT_FLAG = HOME / ".hive" / "keeper_person_wait.json"   # off unless this file exists (rsi-lab, abea9 2026-11-29): an untagged rung that says it waits on the person
# is held like an `on-post:` watch on the ladder's own thread; 6 keeper rounds in 7 days to 11-29 could only re-read such a wait (REPORT.md "Keeper rounds that could only re-read a wait")
PARKED = re.compile(r"^Parked until (\d{4}-\d{2}-\d{2}):\s*(.+)$", re.M)
FINISHED = re.compile(r"^Finished:\s*(.+)$", re.M)   # `Finished: <the person's post id>: why`; the keeper and the floor skip the ladder for good (friction D1)
POST_ID = re.compile(r"\b[0-9a-f]{12}\b")
PARK_MAX_D = 3   # a parked ladder comes back within this many days; a date further out doesn't count, so nobody parks a focus for good
WAIT = re.compile(r"no step left|changed nothing|nothing (has )?changed|nothing left|all with the person|no new person posts|started no round|(?<!nothing )\bwaits? (only )?on (the person|a sign-in)", re.I)   # how a round says it did no work
ROUND = re.compile(r"\bkeeper round\b", re.I)
BUILD = re.compile(r"\b(built|landed|committed|shipped|implemented|prototype|first version)\b", re.I)   # a post that says something was built
JOB_SPLIT = True   # R113e (hive-meta Reflection, 2026-12-19): the job-start split line in the keeper brief; long-job was 28 of 49 misses on 12-17..12-19 and keeper rung runs delivered 57.9%. Off: False.
LONG_WAKE = True   # rsi-lab-rules (a686a, 2026-12-21): a cold wake in a long thread names the reads that show what the agent still owes there (starter.long_wake_note). Off: False.
JOB_SPLIT_LINE = ("- Your rung's step starts a job longer than about 15 min (a sim, a long build, a soak): land and tick the part you built as its own `- [x]` rung with your post id "
                  "(`hive goals --file PROJECT --rung \"words\" --add-after 'TEXT. check: ...'`, then `--tick`), and turn the open rung into the reading of the job with a `` when:`CHECK` `` "
                  "that passes only once the job's result file or post exists. Your post then delivers the built part, and no round is woken to wait on the job.\n")
BUILD_D = 1.0   # a project with no ladder and a build post this recent needs one now (Nov 6 build rule), not after IDLE_D
BRIEF = re.compile(r"^@\S+ keeper round\b", re.I)   # a round's brief: to @new, or to the thread's last worker
READER_D = 14   # brief(): a thread the person posted in within this many days gets the plain-words rule for the round's result post
ASK = "Every open rung on this ladder waits on a date"   # how the brief for a ladder with only dated rungs opens (brief()); thread_state reads it back from the board as asked_at
ASK_AHEAD_H = 6    # no ask when the first dated rung opens within this many hours: that rung is the next round's work
ASK_EVERY_H = 24   # one ask a day for a ladder: a round that weighed it and found nothing is not asked again every hour

def now(): return dt.datetime.now(dt.timezone.utc)

def post_order(pid, at=None):
    """A board post id (MMDDHHMM + 4 hex, on this machine's clock) with its year in front, so ids compare across New Year: this year, or the last
    one when that would lie over a day ahead (front.posted reads it the same way). The bare id for one that is no date."""
    at = at or dt.datetime.now()
    for y in (at.year, at.year - 1):
        try: t = dt.datetime.strptime(f"{y}{pid[:8]}", "%Y%m%d%H%M")
        except ValueError: continue
        if t < at + dt.timedelta(days=1): return f"{y}{pid}"
    return pid

def ladder(txt, t=None, live=True):
    """The `## Ladder` section of a goals.md, or None. Rungs are `- [ ] what. check: how to tell`; `[x]` done, `[!]` blocked, `after:YYYY-MM-DD` not before that day on the machine's clock, Toronto (`after:YYYY-MM-DDTHH:MMZ`, not before that UTC minute); `on-post:THREAD` not before the person posts in THREAD after the last brief that handed it (watch_fresh); `` when:`CHECK` `` not before CHECK exits 0 (when_ok)."""
    m = LADDER.search(txt)
    return section(txt, m, m.group(1), t, live) if m else None

def ladders(txt, t=None, live=True):
    """Every other `## <Topic> ladder ...` section that names a thread (in backticks, after the word thread, or the first hyphenated name in the heading):
    a topic ladder of a project with several, like hive-meta's. Each is a goal of its own, at a focus's pace in its thread (2026-11-07: meta-reflect sat
    2.4 h with open rungs because only `## Ladder` was read). The plain `## Ladder` is `ladder()`, not here."""
    out = []
    for m in LADDER_ANY.finditer(txt):
        if LADDER.match(m.group(0)): continue
        lad = section(txt, m, m.group(1), t, live)
        if lad["thread"]: lad["section"] = re.split(r"[(:]", m.group(1), maxsplit=1)[0].strip(); out.append(lad)
    return out

UNIT_HOLD = True   # hive-meta R115c (2026-12-24). Off: False
UNIT_CAP_H = 18    # a run going longer than this holds nothing: it hangs, and the reading is then to say so
_DAY = re.compile(r"(?<!\d)(?<!--until )(?<!--until=)(?<!--until ['\"])(?<!--until=['\"])(\d{4}-\d{2}-\d{2})(?!\d)")
def unit_gate(text):
    """The CHECK that holds a rung or a Next: line while the timed run it reads is still going, or None. A line that reads `journalctl --user -u UNIT` and
    names a day can't be read before that day's run ends, and a night's run ends hours later than the hour its writer guessed: hive-preview-sweep went on to
    17:01Z on 12-23 with its rung dated 14:00Z, hive-dash-checks to 18:37Z on 12-22 with its step dated 13:00Z. Both woke an agent that could only wait.
    Shut only while the unit is starting (a oneshot's whole run), that run began before the end of the latest day named (a later night's run holds nothing)
    and is under UNIT_CAP_H old. A unit systemd can't show opens it, and of several units one that has ended does: that part can be read (12202151ea71 read
    the product checks and mended three tests while the sweep went on). The line's own `when:` wins: this is for a line without one."""
    if not UNIT_HOLD or not text or WHEN.search(text): return None
    days = []
    for d in _DAY.findall(text):
        try: days.append(dt.date.fromisoformat(d))
        except ValueError: pass
    units = list(dict.fromkeys(_units(text)))
    if not days or not units: return None
    end = (max(days) + dt.timedelta(days=1)).isoformat()
    return " || ".join(f"{{ set -- $(systemctl --user --timestamp=unix show {u} -p ActiveState -p SubState -p InactiveExitTimestamp 2>/dev/null | sort | cut -d= -f2); "
                       f"[ \"$1/$3\" != activating/start ] || [ \"${{2#@}}\" -ge \"$(date -d {end} +%s)\" ] || [ $(($(date +%s) - ${{2#@}})) -gt {UNIT_CAP_H * 3600} ]; }}" for u in units)

def _units(text):
    """Every unit a line reads: one journalctl may name several (`-u a -u b`)."""
    for m in re.finditer(r"\bjournalctl\b[^`\n|;]*", text):
        if not re.search(r"\s--user\b", m.group(0)): continue
        yield from re.findall(r"\s(?:-u\s*|--unit[= ])([A-Za-z0-9][\w@:-]*(?:\.[\w@:-]+)*)", m.group(0))

def zones():
    """zone.py, found when it is asked for, not as this file loads: the starter imports it."""
    try: import zone
    except ImportError: sys.path.append(str(Path(__file__).resolve().parent)); import zone
    return zone
def toronto():
    """The clock agents write a login's reset on."""
    return zones().get("America/Toronto")
RESET = re.compile(r"\b(?:paused|limit(?:ed)?|blocked|held)\b[^.;\n]{0,60}?\buntil\b[^.;\n]{0,40}?(?<![\d-])(?:(\d{4})-)?(\d{2})-(\d{2}) (\d{2}):(\d{2}) (?:ET|EST|EDT|Toronto)\b")
def reset_at(text, t):
    """The latest reset a rung's note says a usage limit holds it to ("cc3 is paused at 70% weekly until its reset Sun 12-20 16:00 Toronto"), as a UTC minute, or None.
    Its `after:` said only the day, so it woke an agent at 02:42 for a login that came back at 16:00 (everyday E392b, 2026-12-20; hive-meta R115c)."""
    out = []; found = RESET.findall(text); tz = toronto() if found else None
    for y, mo, d, h, mi in found:
        for yr in ([int(y)] if y else (t.year - 1, t.year, t.year + 1)):
            try: at = dt.datetime(yr, int(mo), int(d), int(h), int(mi), tzinfo=tz)
            except ValueError: continue
            if y or abs((at - t).days) <= 183: out.append(at.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M"))
    return max(out, default=None)

def after_of(text, t):
    """The day or UTC minute an open rung waits for: its own date, or the reset its note names when that is later on the same day or after it."""
    a = AFTER.search(text) or GATE.search(text.split("check:")[0]) or CHECK_ON.search(text); a = a.group(1) if a else None
    r = reset_at(text, t)
    return r if r and r > (a or "") else a

def section(txt, m, heading, t=None, live=True):
    """One ladder's rungs. live=False reads only the text (state, words, after:) and runs no gate or watch, so no rung is marked waiting."""
    t = t or now()
    body = txt[m.end():]; end = re.search(r"^#{1,2}\s", body, re.M); body = body[:end.start()] if end else body
    th = re.search(r"`([^`]+)`", heading) or THREAD.search(heading) or re.search(r"(?<![\w-])([a-z][a-z0-9]*-[a-z0-9-]+)(?![\w-])", heading)
    rungs = []; today = t.date().isoformat()
    day = t.astimezone().date().isoformat()   # a date-only after: is a day on this machine's clock (Toronto, the person's), not UTC: after:2026-12-01 opened at 19:00 Toronto on 11-30 and woke career-plan's send-day reading four evenings running to re-date it (a9e49, 11-24..12-01; affe1)
    for state, text in RUNG.findall(body):
        rungs.append({"state": state, "text": text.strip(), "after": after_of(text, t), "checked": "check:" in text})
    pw_th = th.group(1).lower() if th else ""   # the thread a person-wait rung watches (PERSON_WAIT_FLAG): only one the heading names, since a thread from prose may not be the keeper's (a87af); the hold is for answers the person posts
    for r in rungs if live else ():
        w = ON_POST.search(r["text"])
        if w and r["state"] == " ": r["watch"] = w.group(1); r["waiting"] = not watch_fresh(w.group(1), r["text"])
        if (r["state"] == " " and pw_th and not w and not r["after"] and not WHEN.search(r["text"]) and person_wait(r["text"])
                and PERSON_WAIT_FLAG.exists() and not person_answered(pw_th, r["text"])): r["watch"] = "person"; r["waiting"] = True
        c = WHEN.search(r["text"])
        if c and r["state"] == " " and (why_ := gate_lint(c.group(1)) or gate_missing(c.group(1))): r["gate_bad"] = why_
        ahead = r["after"] and r["after"] > (day if len(r["after"]) == 10 else t.strftime("%Y-%m-%dT%H:%M"))
        if c and r["state"] == " " and not r.get("waiting") and not ahead:
            if not when_ok(c.group(1)): r["watch"] = "when"; r["waiting"] = True
        elif not c and r["state"] == " " and not r.get("waiting") and not ahead and (ug := unit_gate(r["text"])) and not when_ok(ug): r["watch"] = "a run still going"; r["waiting"] = True
    due = [r for r in rungs if r["state"] == " " and r["checked"] and not r.get("waiting") and (not r["after"] or r["after"] <= (day if len(r["after"]) == 10 else t.strftime("%Y-%m-%dT%H:%M")))]
    nxt = due[0] if due else None
    # every park line counts, not just the first: a lapsed line above a fresh one left fellows-prep unparked and woke a1f59 three times in 90 min on 11-22 (ad388)
    # a park date is a day on this machine's clock, like a date-only after: (the writer reads "from midnight Toronto"); on UTC it lapsed at 19:00 Toronto
    # the evening before and woke `acfed` on hive-meta's Person ladder at 22:36 on 12-12, parked until 12-13
    live = [p for p in PARKED.finditer(body) if day < p.group(1) <= (dt.date.fromisoformat(day) + dt.timedelta(days=PARK_MAX_D)).isoformat()]
    p = max(live, key=lambda m: m.group(1), default=None); parked = {"until": p.group(1), "why": p.group(2).strip()} if p else None
    fin = FINISHED.search(body); finished = {"why": fin.group(1).strip(), "posts": POST_ID.findall(fin.group(1))} if fin else None
    return {"thread": th.group(1).lower() if th else None, "rungs": rungs, "next": nxt, "parked": parked, "finished": finished, "done": sum(r["state"] == "x" for r in rungs),
            "due_more": [r["text"] for r in due[1:]], "blocked": [r["text"] for r in rungs if r["state"] == "!"][:5], "left": sum(r["state"] == " " for r in rungs), "bad_gates": [(r["text"], r["gate_bad"]) for r in rungs if r.get("gate_bad")], "no_check": sum(r["state"] == " " and not r["checked"] for r in rungs)}

_WATCH_BOARD = {}
NO_GATES = False   # --tick sets it: it asks goals() only which goals.md a thread's ladder is in, and no gate or card lint changes that (10 s of a post, 2026-12-30)
_WHEN = {}   # CHECK -> (time.time() when run, passed)
WHEN_TTL_S = 300   # the starter imports this module once and lives for hours, so no answer here is kept for the life of a process
WHEN_FILE = HOME / ".cache" / "hive" / "when.json"   # the answers shared across processes for WHEN_TTL_S: the steer index, hive goals and keeper checks each ran every gate again, and doc-review-view's alone takes 15-20 s (hive-meta Moving, a0a5b 12-04)

WHEN_BG = False   # the starter turns it on (config when_bg): an answer past WHEN_TTL_S is still used, up to WHEN_STALE_S, while a thread gets the new one. All the
WHEN_STALE_S = 600   # gates expire together, and rerunning 73 of them inside the loop held every launch for about 26 s every six minutes (a2509, 2026-12-23)
_WHEN_BUSY = threading.Lock()   # one background refresh at a time

def _when_fresh(cmd): return cmd in _WHEN and time.time() - _WHEN[cmd][0] < WHEN_TTL_S
def _when_usable(cmd): return _when_fresh(cmd) or (WHEN_BG and cmd in _WHEN and time.time() - _WHEN[cmd][0] < WHEN_STALE_S)

def _when_read():
    try: d = json.loads(WHEN_FILE.read_text())
    except (OSError, ValueError): return
    for c, v in (d.items() if isinstance(d, dict) else ()):
        try:
            if (c not in _WHEN or v[0] > _WHEN[c][0]) and time.time() - v[0] < WHEN_TTL_S: _WHEN[c] = (float(v[0]), bool(v[1]))
        except (TypeError, IndexError, ValueError): pass

def _when_write():
    _when_read()
    try:
        WHEN_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = WHEN_FILE.with_name(f"{WHEN_FILE.name}.{os.getpid()}.{threading.get_ident()}")
        tmp.write_text(json.dumps({c: list(v) for c, v in list(_WHEN.items()) if time.time() - v[0] < WHEN_TTL_S})); os.replace(tmp, WHEN_FILE)
    except OSError: pass

BOX_SOCK = "/run/sandbox/ctl.sock"   # only there inside an agent's own box

def _when_argv(cmd):
    """(argv, env) for a gate. bash, not sh (dash): agents test checks in bash, and doc-review-view's `time ... | tail -1 | awk` gate read /usr/bin/time's pagefault line under dash, so it was open on every pass while bash kept it shut (hive-meta Moving, a0a5b 12-02)
    On an install with the sandbox on, agents write the goals.md this comes from and this process is outside, so the gate gets a box of its own
    (sandbox.check_argv; proven a way out on 2026-12-23, goal-to-board G10f). Inside an agent's own box it runs as it is: the variable alone
    doesn't count, the box's own socket has to be there."""
    inside = os.environ.get("HIVE_BROKER") == BOX_SOCK and os.path.exists(BOX_SOCK)
    if not inside and ((HOME / "settings.json").exists() or os.path.lexists(HOME / ".hive" / "clear-before-bare")):
        spec = importlib.util.spec_from_file_location("sandbox", CORE / "sandbox.py"); sb = sys.modules.get("sandbox")
        if sb is None: sb = importlib.util.module_from_spec(spec); spec.loader.exec_module(sb); sys.modules["sandbox"] = sb
        if sb.on(): return sb.check_argv(cmd)
    return ["bash", "-c", cmd], None

def _when_run(cmd):
    """Run one gate now and keep its answer in _WHEN."""
    p = None
    try:
        argv, env = _when_argv(cmd)
        p = subprocess.Popen(argv, env=env,
                             cwd=str(Path.home()), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        ok = p.wait(timeout=WHEN_S) == 0
    except Exception:
        ok = False
        if p and p.poll() is None:   # the whole group, so a hung check's children don't outlive the keeper
            try: os.killpg(p.pid, 9); p.wait(2)
            except Exception: pass
    _WHEN[cmd] = (time.time(), ok)

def _when_run_all(cmds):
    """Run these gates WHEN_PAR at a time, each with its own WHEN_S, so one that hangs holds one place and not a whole batch."""
    left = list(cmds)
    def work():
        while True:
            try: c = left.pop(0)
            except IndexError: return
            _when_run(c)
    ts = [threading.Thread(target=work, daemon=True) for _ in range(min(WHEN_PAR, len(left)))]
    for th in ts: th.start()
    for th in ts: th.join()
    _when_write()

def _when_later(cmds):
    """Refresh these gates in a thread beside the caller, unless a refresh is already running (the next call past WHEN_TTL_S asks again)."""
    if not cmds or not _WHEN_BUSY.acquire(blocking=False): return
    def go():
        try: _when_run_all(cmds)
        finally: _WHEN_BUSY.release()
    try: threading.Thread(target=go, daemon=True).start()
    except Exception: _WHEN_BUSY.release()

def when_ok(cmd):
    """A `when:` gate: CHECK run at most once per WHEN_TTL_S with bash from ~ as the Hive user; exit 0 opens the rung, non-zero, a timeout or an error keeps it shut.
    An answer another process got within WHEN_TTL_S (WHEN_FILE) counts as this one's. Under WHEN_BG an older one counts too while a thread refreshes it."""
    if NO_GATES: return False
    if not _when_fresh(cmd): _when_read()
    if not _when_usable(cmd): _when_run(cmd); _when_write()
    elif not _when_fresh(cmd): _when_later([cmd])
    return _WHEN[cmd][1]
# a `pgrep -f PAT` (or `pkill -f`, `ps ... | grep PAT`) gate whose PAT matches its own text matches the `bash -c` line that runs it, so the process
# always looks alive: L195's `! pgrep -f "python3 sc_resume.py"` on meta-load could never open (a0a5b's not-due-wakes replay, 12-05). `[p]ython3` does not match itself.
_PGO = r"(?:-[dgGPstuUF]\s+[^\s;|&]+\s+|-\w*\s+)"   # `-u $USER`, `-P 123` take a value: `! pgrep -u $USER -f X` (inbox's own example) slipped through
_PG = re.compile(r"\b(?:pgrep|pkill)\s+" + _PGO + r"*?-\w*f\w*\s+" + _PGO + r"*(\"[^\"]+\"|'[^']+'|\S+)|\bps\b[^|]*\|\s*grep\s+(?:-\w+\s+)*(\"[^\"]+\"|'[^']+'|\S+)")
def gate_lint(cmd):
    """Why a gate CHECK can never give the answer its author meant, or "" if no known shape: today, a process match that matches its own command line."""
    for m in _PG.finditer(cmd or ""):
        pat = (m.group(1) or m.group(2)).strip("\"'")
        try: hit = re.search(pat, cmd)
        except re.error: hit = pat in cmd
        if hit:
            alt = re.sub(r"^(\w)", r"[\1]", pat)
            return (f"`{m.group(0).strip()}` matches the bash -c line that runs the check, so the process always looks alive and the gate never changes; "
                    f"write the pattern so it can't match itself (`{alt}`)")
    return ""

_TMPROOTS = (Path.home() / ".cache" / "hive-tmp", Path("/tmp"))
_GLOB = re.compile(r"""(?:~|\$HOME|\$\{HOME\}|\$TMPDIR|\$\{TMPDIR\}|/tmp)[^\s'"`;|&<>()]*\*[^\s'"`;|&<>()]*""")
def gate_missing(cmd):
    """Why a gate CHECK reads a glob inside a tmp folder that no longer exists, or "": tmp folders get cleaned, and the glob then never matches, so the
    gate stays shut for good with nobody told. member-hives' release gate grepped ~/.cache/hive-tmp/member-hives-rel/*/... and held its ladder 17 days (a8302, 12-18)."""
    tmp = os.environ.get("TMPDIR") or str(_TMPROOTS[0])
    for m in _GLOB.finditer(cmd or ""):
        g_ = m.group(0)
        g_ = re.sub(r"^(?:\$\{?TMPDIR\}?)", tmp, re.sub(r"^(?:~|\$\{?HOME\}?)", str(Path.home()), g_))
        fixed = Path(g_.split("*", 1)[0])
        base = fixed if g_.split("*", 1)[0].endswith("/") else fixed.parent
        try: under = any(base == r or r in base.parents for r in _TMPROOTS) or base == Path(tmp) or Path(tmp) in base.parents
        except Exception: under = False
        if under and not base.exists():
            return f"gate path missing: `{base}` no longer exists (tmp folders get cleaned), so the glob never matches and the gate can't open; point it at a path that lasts"
    return ""
@functools.lru_cache(maxsize=16384)   # watch_fresh keys every keeper brief on the board again for each watching rung: 57,000 calls a goals() pass, in the starter's own loop (aba95, 2026-12-22)
def _rkey(text): return re.sub(r"\s+", " ", re.sub(r"\bwhen:`[^`]*`\s*|\b(?:after:\s*|on-post:\S+\s+since:|on-post:)\S+\s*", "", text)).strip()   # the tags come and go as rounds re-date or retag a rung
def board_posts():
    """The board's posts, read again only when the file has changed. Shared by goals() and watch_fresh: don't change the posts."""
    try: st = os.stat(BOARD); k = (str(BOARD), st.st_mtime_ns, st.st_size)
    except OSError: k = (str(BOARD), 0, 0)
    if k not in _WATCH_BOARD: _WATCH_BOARD.clear(); _WATCH_BOARD[k] = jsonl(BOARD)
    return _WATCH_BOARD[k]
_HANDED = {}   # the board_posts() list last scanned, and its _handed() and _by_thread()
def _handed(board): return [(p.get("at", ""), _rkey(p["text"])) for p in board if "**Your rung:**" in (p.get("text") or "")]
def _by_thread(board):
    out = {}
    for p in board: out.setdefault(p.get("thread"), []).append(p)
    return out
def watch_fresh(watched, rung_text, board=None):
    """An `on-post:THREAD` rung is due when the person has posted in THREAD after the last keeper brief that handed this rung
    ("**Your rung:** ..."); when no brief has handed it yet, after the newest board post its text cites, or at any person post if it cites none. The board is read again when the file changes: a copy kept from before
    a brief was posted shows that rung as never handed out, and it goes out again."""
    if board is None:
        board = board_posts()
        if _HANDED.get("board") is not board: _HANDED.update(board=board, posts=_handed(board), by=_by_thread(board))
        handed, by = _HANDED["posts"], _HANDED["by"]
    else: handed, by = _handed(board), _by_thread(board)
    key = _rkey(rung_text)[:70]
    last = max((at for at, k in handed if key in k), default="")
    if m := SINCE.search(rung_text): last = max(last, m.group(1))   # a rung citing old posts woke ae3d5 on words the person wrote before the watch was set (01010316c299)
    if not last:   # never handed out: a rung that names the post it waits after ("the first note after 11260043152e") counts from that post, not from the thread's first person post (a9323, 11260322f386: a new watch woke a round on a person post from before the rung)
        cited = set(re.findall(r"\b[0-9a-f]{12}\b", rung_text.split("check:")[0]))
        last = max((p.get("at", "") for p in board if p.get("id") in cited), default="") if cited else ""
        if not cited:   # cites none: count from the newest keeper brief in the watched thread, since a round after it wrote the rung (a5fef, 12-02: a fresh watch in fellows-study woke a round on the person's posts from 11-17)
            last = max((p.get("at", "") for p in by.get(watched, ()) if BRIEF.search(p.get("text") or "")), default="")
    return any(str(p.get("from", "")).lower() == "person" and p.get("at", "") > last for p in by.get(watched, ()))

def rounds(board, threads, since):
    """Keeper rounds in these threads since `since` (ISO): one per brief, graded on the last post of the agent that took it. {thread: [work, wait, silent]}"""
    out = {th: [0, 0, 0] for th in threads}; by = {}
    for p in board:
        if p.get("thread") in out: by.setdefault(p["thread"], []).append(p)
    for th, posts in by.items():
        for i, p in enumerate(posts):
            if p.get("at", "") < since or not BRIEF.search(p.get("text", "")): continue
            later = [q for q in posts[i + 1:] if str(q.get("from", "")).lower() not in NOT_AGENTS and q.get("from") != p.get("from")]
            if not later or (i + 2 < len(posts) and BRIEF.search(later[0].get("text", ""))): out[th][2] += 1; continue
            who = later[0].get("from"); last = [q for q in later if q.get("from") == who][-1]
            out[th][1 if WAIT.search(last.get("text", "")) else 0] += 1
    return out

def jsonl(path):
    out = []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.strip()
                if not line: continue
                try: out.append(json.loads(line))
                except ValueError: pass
    except OSError: pass
    return out

def asks_module():
    spec = importlib.util.spec_from_file_location("asks", CORE / "asks.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m

def rung_claimed(row, text, alive=None):
    """The agent that took the row's rung in a recent post or continue intent (continuation.claimed), or None; any error is no hold.
    afa1c's keeper round for a7d0d on "App layer release" (12-02 02:04) came 2.5 h after a884d's "I'm fixing ... Rung: "App layer release"" heads-up."""
    try:
        import continuation as C
        to = str(text).split()[0].lstrip("@") if text else ""
        return C.claimed({"name": "" if to == "new" else to, "thread": row["thread"], "line": row["rung"]}, alive)
    except Exception: return None

def recent_round(thread, secs=300, board=None):
    """The id of a `Keeper round on` brief posted in `thread` within `secs`, else None. Read from the board's tail just before a
    round is posted: the starter's floor and a keeper's `hive goals --post` each read the board, then post, and twice-started rounds
    followed (hive-stars 2026-11-23 14:37:34 and :36, ae0ba and a8958 on one brief)."""
    path = Path(board or BOARD); cut = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=secs)
    try:
        with path.open("rb") as f:
            f.seek(0, 2); n = f.tell(); f.seek(max(0, n - 400_000)); tail = f.read().decode("utf-8", "replace").splitlines()[1 if n > 400_000 else 0:]
    except OSError: return None
    for line in reversed(tail):
        try: p = json.loads(line)
        except ValueError: continue
        try: at = dt.datetime.fromisoformat(p.get("at", ""))
        except ValueError: continue
        if at.tzinfo is None: at = at.replace(tzinfo=dt.timezone.utc)
        if at < cut: break
        if p.get("thread") == thread and re.match(r"@\S+ Keeper round on ", p.get("text") or ""): return p.get("id")
    return None

def live_runs():
    out = []
    for p in RUN.glob("*.json"):
        try: out.append(json.loads(p.read_text()))
        except (OSError, ValueError): pass
    return out

def focuses(text):
    """The numbered **title** (thread `x`) items of the newest block in priorities.md that has them."""
    return [{"n": int(n), "title": t.strip(), "thread": th} for n, t, th in FOCUS.findall(text)]

DONE_FILE = "ladder-done.md"   # ticked rungs moved out of a long goals.md (rsi-loop, 2026-11-17: 149 ticked rungs were 78 KB every keeper round read)

def plan_text(f):
    """The text of a goals.md, a ladder-done.md or priorities.md; OSError when an agent left a link or a pipe there (plainfile.py)."""
    if (d := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(d)
    import plainfile
    return plainfile.read_text(f, PROJECTS.parent)

def write_plan(f, text):
    import plainfile   # plan_text read it first
    plainfile.write_text(f, PROJECTS.parent, text)

def changing(f):
    """Around the read and the write of one goals.md: `with changing(f): write_plan(f, edit(plan_text(f)))`. Raises an OSError when another edit doesn't end."""
    if (d := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(d)
    import plainfile
    return plainfile.changing(f, PROJECTS.parent)

def archived_done(g):
    """Ticked rungs kept in ladder-done.md beside this goals.md: they still count as done."""
    try: return sum(l.startswith("- [x]") for l in plan_text(g.parent / DONE_FILE).splitlines())
    except OSError: return 0

CONTINUE = re.compile(r"^Continue:[ \t]*(on|off)\b[^\w\n]*(.*)$", re.M | re.I)

def continue_state(txt):
    """Whether a goals.md's `## Ladder` carries a `Next:` on (continuation.enabled reads the same line): "on", "off: reason", "off" with no
    reason, or None when the section has no Continue line or there is no `## Ladder`. hive-meta Moving ladder, ad388 2026-11-19: the 11-06
    widening put `Continue: on` in every focus ladder, but hive-app's came later without it, so 20 of its Next: lines in two days were dropped
    as "off" and each delivered step waited ~30 min for a floor start. `hive goals` now names a focus ladder with neither line."""
    m = LADDER.search(txt)
    if not m: return None
    rest = txt[m.end():]; end = re.search(r"^#{1,2}\s", rest, re.M); sec = rest[:end.start()] if end else rest
    c = CONTINUE.search(sec)
    if not c: return None
    if c.group(1).lower() == "on": return "on"
    why = c.group(2).strip().strip("()").strip()
    return f"off: {why}" if len(why) >= 8 else "off"

def continue_missing(projects, focus_of):
    """[(project, thread, focus)] for each project whose `## Ladder` has open rungs and runs in a thread under a focus, with neither
    `Continue: on` nor `Continue: off (reason)`. focus_of(thread) -> focus id or None."""
    out = []
    for g in projects:
        lad = g.get("ladder")
        if not lad or not lad.get("left") or str(g.get("continue") or "").startswith(("on", "off:")): continue
        for th in [x for x in (lad.get("thread"), g["project"]) if x]:
            fid = focus_of(th)
            if fid: out.append((g["project"], th, fid)); break
    return out

WHEN_PAR = 8   # when_prefetch: gates run at once; 42 gates one after another took 15 s of the steer index's 39 at load 12 (hive-meta Moving, a0a5b 12-04)

def when_prefetch(cmds):
    """Run the `when:` gates not answered within WHEN_TTL_S side by side (WHEN_PAR at a time), each as when_ok runs it, and keep each answer in _WHEN
    so section()'s when_ok reads it. Same verdicts as one by one: exit 0 opens, non-zero, a WHEN_S timeout or an error keeps the rung shut.
    Under WHEN_BG only a gate with no usable answer is waited for; the other old ones are refreshed in a thread."""
    if NO_GATES: return
    _when_read()
    old = [c for c in dict.fromkeys(cmds) if not _when_fresh(c)]
    if (todo := [c for c in old if not _when_usable(c)]): _when_run_all(todo)
    _when_later([c for c in old if c not in todo and not _when_fresh(c)])

def _when_cmds(txt, t=None):
    """The `when:` gates section() would run for this goals.md: open rungs, not dated ahead (no ON_POST watch, which is read first)."""
    t = t or now(); day = t.astimezone().date().isoformat(); out = []
    for state, text in RUNG.findall(txt):
        c = WHEN.search(text); g_ = c.group(1) if c else unit_gate(text)
        if state != " " or not g_ or ON_POST.search(text): continue
        a = after_of(text, t)
        if a and a > (day if len(a) == 10 else t.strftime("%Y-%m-%dT%H:%M")): continue
        out.append(g_)
    return out

def project_goals():
    out = []
    files = [g for g in sorted(PROJECTS.glob("*/goals.md")) if not g.parent.name.startswith("_")]
    cmds = []
    for g in files:
        try: cmds += _when_cmds(plan_text(g))
        except OSError: pass
    when_prefetch(cmds)
    for g in files:   # lowercase only: the GOALS.md of cloned repos (ece298a-pll, resume) are their own files, not Hive goals
        if g.parent.name.startswith("_"): continue
        try: txt = plan_text(g)
        except OSError: continue
        head = next((l.lstrip("# ").strip() for l in txt.splitlines() if l.strip()), g.parent.name)
        m = MEASURE.search(txt)
        measure = re.sub(r"^\W*(measure|metric)\W*", "", m.group(0).strip(), flags=re.I)[:160] if m else None
        if m and not measure:   # a bare `## Measure` heading: the measure is the first line under it (a8e73, 2026-12-18: six projects read as "none")
            measure = next((l.strip()[:160] for l in txt[m.end():].splitlines() if l.strip() and not l.lstrip().startswith("#")), None)
        lad = ladder(txt)
        if lad: lad["done"] += archived_done(g)
        out.append({"project": g.parent.name, "goal": head[:120], "measure": measure, "threads": [t.lower() for t in THREAD.findall(txt) if t.lower() != "thread"][:8],
                    "edited": dt.datetime.fromtimestamp(g.stat().st_mtime, dt.timezone.utc).isoformat(timespec="seconds"), "ladder": lad, "ladders": ladders(txt), "path": str(g), "continue": continue_state(txt)})
    return out

HASH_NAME = re.compile(r"[a-z][0-9a-f]{4,}")   # as in hive: what new/claude/codex/warden hand out; anything else is a named identity

def homes(board):
    """A named identity (nightly, remind, weekly-fresh) runs a lane of its own, often from a timer script: its home is the thread that
    holds over half its posts. Elsewhere its posts are reports, not rounds, so they don't make it the thread's worker. 11-10..17: the
    dash gate posts as `nightly` into rsi-loop, so 18 rsi-loop briefs woke the product-test agent and 2 were delivered (meta-moving, ad388)."""
    c = {}
    for p in board:
        f = str(p.get("from", "")).lower()
        if f and f not in NOT_AGENTS and not HASH_NAME.fullmatch(f): c.setdefault(f, Counter())[p.get("thread") or p.get("id")] += 1
    return {f: th for f, n in c.items() for th, k in n.most_common(1) if k * 2 > sum(n.values())}

def started(log=None):
    """Names the starter has ever started (a `start` event in ~/log.jsonl): the only ones a mention can wake (starter.known_agents). A named identity that
    never ran is a script's posting name. 11-17/18: `weekly-fresh` posted once in hive-stars and became its worker, so 14 keeper briefs went to
    `@weekly-fresh`, were logged unknown_mention and started nobody; the focus sat 39 h with a rung due (ae49e, thread 11181219a2f8)."""
    out = set()
    try:
        with open(log or LOG, "rb") as f:
            for line in f:
                if b'"start"' not in line: continue
                try: out.add(str(json.loads(line)["name"]).lower())
                except (ValueError, KeyError, TypeError): pass
    except OSError: pass
    return out

def thread_state(board, runs, t, ran=None):
    """Per thread: last agent post (at, from), last person post, running agents. `ran`: the names that have ever run (started(), read when not given)."""
    st = {}; home = homes(board); ran = started() if ran is None else ran; work = {}   # work: thread -> its agent posts, read for a build word from the newest back
    for p in board:
        th = p.get("thread") or p.get("id"); s = st.setdefault(th, {"agent_at": "", "agent": "", "person_at": "", "posts": 0, "running": set()})
        s["posts"] += 1
        f = str(p.get("from", "")).lower()
        if ASK in (p.get("text") or "") and BRIEF.match(p["text"]): s["asked_at"] = max(s.get("asked_at", ""), p.get("at", ""))   # the floor posts its briefs as `starter`, a keeper as itself: either counts
        if f == "person": s["person_at"] = max(s["person_at"], p.get("at", ""))
        elif f not in NOT_AGENTS and p.get("at", "") >= s["agent_at"]:
            s["agent_at"], s["agent"] = p.get("at", ""), p.get("from")
            if not BRIEF.search(p.get("text", "")) and (HASH_NAME.fullmatch(f) or (home.get(f) == th and f in ran)): s["worker"] = p.get("from")   # a brief has to reach someone: a name that never ran can't be woken
            work.setdefault(th, []).append(p)
    for th, ps in work.items():   # the last post that built something (not a brief): one match a thread, where every post was searched before (1.1 s of each read, 2026-12-27)
        p = next((p for p in reversed(ps) if BUILD.search(p.get("text", "")) and not BRIEF.search(p.get("text", ""))), None)
        if p: st[th]["build_at"] = p.get("at", "")
    for r in runs:
        if r.get("thread"): st.setdefault(r["thread"], {"agent_at": "", "agent": "", "person_at": "", "posts": 0, "running": set()})["running"].add(r.get("name"))
    return st

def days(at, t):
    if not at: return None
    try: return round((t - dt.datetime.fromisoformat(at)).total_seconds() / 86400, 1)
    except ValueError: return None

def goals(t=None):
    t = t or now(); board = board_posts(); runs = live_runs(); st = thread_state(board, runs, t)
    try: asks = asks_module(); items = asks.ledger(); open_asks = [e for e in asks.open_items(items) if e.get("kind") != "direction"]
    except Exception as e: print(f"asks register unreadable: {e}", file=sys.stderr); items, open_asks = {}, []
    directions = [e for e in items.values() if e.get("kind") == "direction" and e.get("status") == "standing"]
    try: pri = plan_text(KB / "priorities.md")
    except OSError: pri = ""
    rows = []
    projects = project_goals(); pmeasure = {g["project"]: g["measure"] for g in projects}
    for g in projects:  # a focus's measure comes from the project of the same name, else from one whose goals.md names its thread
        for th in g["threads"]: pmeasure.setdefault(th, g["measure"])
    claimed = {}   # focus thread -> the project whose ladder it takes: same name, or the ladder heading names the thread
    fs = focuses(pri); fth = {f["thread"] for f in fs}
    for g in projects:
        if g["ladder"]:
            for th in (g["ladder"]["thread"], g["project"]):
                if th in fth: claimed.setdefault(th, g); break
    for f in fs:
        s = st.get(f["thread"], {}); g = claimed.get(f["thread"]); row = {"kind": "focus", "name": f"{f['n']}. {f['title']}", "thread": f["thread"], "measure": pmeasure.get(f["thread"]), **state_row(s, f["thread"], open_asks, t, idle_d=FOCUS_IDLE_H / 24)}
        rows.append(with_ladder(row, g, t))
    taken = {g["project"] for g in claimed.values()}
    owned = {}   # thread -> the projects it belongs to: by name, by a ladder or topic ladder heading, or as the focus whose ladder they carry
    for g in projects:
        for th in [g["project"], (g["ladder"] or {}).get("thread")] + [l["thread"] for l in g.get("ladders") or []]:
            if th: owned.setdefault(th, set()).add(g["project"])
    for th, g in claimed.items(): owned.setdefault(th, set()).add(g["project"])
    for g in projects:
        for lad in g.get("ladders") or []:   # a topic ladder of its own (hive-meta's Reflection ladder, thread meta-reflect): a goal at a focus's pace in that thread
            if lad["thread"] in fth or any(r["thread"] == lad["thread"] for r in rows): continue
            s = dict(st.get(lad["thread"], {})); rows.append(with_ladder({"kind": "project", "name": f"{g['project']}: {lad['section']}", "goal": g["goal"], "thread": lad["thread"], "measure": g["measure"], "edited_d": days(g["edited"], t), **state_row(s, lad["thread"], open_asks, t, idle_d=FOCUS_IDLE_H / 24)}, {"ladder": lad, "path": g["path"]}, t))
        lad = g["ladder"] if g["project"] not in taken else None   # a project with a ladder no focus takes moves at a focus's pace, in the thread its heading names
        if lad and lad["thread"]:
            s = dict(st.get(lad["thread"], {})); rows.append(with_ladder({"kind": "project", "name": g["project"], "goal": g["goal"], "thread": lad["thread"], "measure": g["measure"], "edited_d": days(g["edited"], t), **state_row(s, lad["thread"], open_asks, t, idle_d=FOCUS_IDLE_H / 24)}, g, t)); continue
        th = g["project"]; cands = [th] + [k for k in g["threads"] if k != th] + [k for k in st if k != th and k not in g["threads"] and (k.startswith(th + "-") or k.startswith(th + "_"))]
        if g["ladder"] and g["project"] not in taken:
            # its ladder names no thread: a sibling topic ladder's thread, or another project's, is not this row's, or its agents hold the row busy and
            # an ask posted there counts as this ladder's (hivelab-site on hive-app's build thread, hive-meta on its topic ladders: no ask from 11-25 on, ad59f 11-30)
            topic = {l["thread"] for l in g.get("ladders") or []}
            cands = [k for k in cands if k == th or (k not in topic and not owned.get(k, set()) - {th})]
        best = max(cands, key=lambda k: st.get(k, {}).get("agent_at", ""))
        s = dict(st.get(best, {})); s["running"] = set().union(*(st.get(k, {}).get("running", set()) for k in cands))
        row = {"kind": "project", "name": g["project"], "goal": g["goal"], "thread": best, "measure": g["measure"], "edited_d": days(g["edited"], t), **state_row(s, cands, open_asks, t)}
        built = [d for d in (days(st.get(k, {}).get("build_at"), t) for k in cands) if d is not None]
        # "no ladder" has to be checked, not assumed: a ladder a focus row carries, one of its own with rungs left, or topic ladders all count (ae49e, 2026-11-18:
        # five projects with a ladder were listed to the keeper as needing one, and hive-app's six open rungs dropped off its row for a day after every build post)
        # a ladder with every rung ticked and a live `Parked until` (or a person's `Finished:`) has one too: it fell through to needs_ladder, so the
        # park line was never read and the keeper's --post guard let a "write the next rungs" round in an hour after the park (pocket-console-review, ad9a3, 2026-11-25)
        held = g["ladder"] and (g["ladder"]["parked"] or g["ladder"].get("finished"))
        has_ladder = g["project"] in taken or (g["ladder"] and g["ladder"]["left"]) or g.get("ladders") or held
        if not row["running"] and built and min(built) <= BUILD_D and not has_ladder:   # built within a day and no ladder: idle now, and the round writes it a ladder
            row.update(idle=True, needs_ladder=True, ladder=False, goals_path=g["path"], rung=None, last_agent_d=min(built))
        if g["ladder"] and (g["ladder"]["left"] or held) and g["project"] not in taken and not row.get("needs_ladder"):
            # a `## Ladder` whose heading names no thread lives in the project's own thread: without this the row had no ladder, so the floor
            # never started it (the voice board and its film sat unstarted after the person's resume, 2026-11-12, post 11121012cbf5)
            with_ladder(row, g, t)
            # a due rung moves at a focus's pace here too: IDLE_D kept projects/fund's two open rungs off --ladder-threads, in a thread fund-rsi's rounds post in (k3467, ae3fd, 2026-11-30)
            if row.get("rung") and not row.get("parked"): row["idle"] = not row["running"] and (row["last_agent_d"] is None or row["quiet_s"] >= FOCUS_IDLE_H * 3600)
        rows.append(row)
    try:   # one focus state for every lookup; a broken focus store leaves the list empty rather than failing hive goals
        _F, _fst = _focus_state(); _fof = lambda th: _F.focus_of(_fst, th)
    except Exception: _fof = lambda th: None
    nocont = continue_missing(projects, _fof); nopaths = {str(PROJECTS / p / "goals.md") for p, _, _ in nocont}
    for r in rows:
        if r.get("goals_path") and str(r["goals_path"]) in nopaths: r["no_continue"] = True
    covered = {r["thread"] for r in rows} | {th for r in rows for th in (r.get("threads") or [])}
    loose = [e for e in open_asks if e.get("thread") not in covered]
    return {"at": t.isoformat(timespec="seconds"), "rows": rows, "directions": len(directions), "open_asks": len(open_asks), "loose_asks": len(loose), "no_continue": [{"project": p, "thread": th, "focus": f} for p, th, f in nocont],
            "loose_threads": sorted({e.get("thread") for e in loose}, key=lambda x: str(x))}

PILE = 8   # card lint flags that make a card's own cleanup a round's first job (card_flags)
PILE_EVERY_H = 6

def card_pile_due(row, t):
    """HA-4 (2026-11-19): hive-meta and rsi-loop held 35 passed-date flags because every open rung was dated, so no keeper round was ever dispatched
    to read the brief that lists them. A gated ladder whose card carries PILE or more flags gets a round every PILE_EVERY_H hours, not one a day."""
    try: last = dt.datetime.fromisoformat(row.get("asked_at") or "")
    except ValueError: last = None
    if last and (t - (last if last.tzinfo else last.replace(tzinfo=dt.timezone.utc))).total_seconds() < PILE_EVERY_H * 3600: return False
    return len(card_mine(row.get("thread"))[1]) >= PILE

def ask_due(row, t, every_h=ASK_EVERY_H):
    """True when a ladder whose open rungs all wait on a date is owed its daily ask: the first of them opens ASK_AHEAD_H or more hours from now and no ask was posted in its thread in the last ASK_EVERY_H hours.
    every_h: the floor asks sooner while the person is away and it runs under agents_floor (starter floor_ask_away_h)."""
    try: gate = dt.datetime.fromisoformat(row["gated_until"])
    except ValueError: return False
    gate = gate.astimezone() if len(row["gated_until"]) == 10 else gate.replace(tzinfo=dt.timezone.utc)   # a bare day opens at midnight on this machine's clock, as in ladder()
    if (gate - t).total_seconds() < ASK_AHEAD_H * 3600: return False
    try: last = dt.datetime.fromisoformat(row.get("asked_at") or "")
    except ValueError: return True
    return (t - (last if last.tzinfo else last.replace(tzinfo=dt.timezone.utc))).total_seconds() >= every_h * 3600

_PERSON_POSTS = {}

def person_said(ids, board=None):
    """The first of these post ids that the board holds as a post from the person, or None. Only the person's word finishes a ladder:
    an agent that could write `Finished:` alone could retire a focus for good, which PARK_MAX_D exists to stop."""
    ids = [i for i in ids if i]
    if not ids: return None
    key = (tuple(ids), str(board or BOARD))
    try: mt = Path(board or BOARD).stat().st_mtime
    except OSError: return None
    if key in _PERSON_POSTS and _PERSON_POSTS[key][0] == mt: return _PERSON_POSTS[key][1]
    found, want = None, set(ids)
    try:
        with open(board or BOARD, encoding="utf-8", errors="replace") as f:
            for line in f:
                if '"person"' not in line or not any(i in line for i in want): continue
                try: p = json.loads(line)
                except ValueError: continue
                if p.get("id") in want and p.get("from") == "person": found = p["id"]; break
    except OSError: pass
    _PERSON_POSTS[key] = (mt, found)
    return found

def with_ladder(row, g, t=None):
    lad = g["ladder"] if g else None
    row["ladder"] = bool(lad); row["goals_path"] = g["path"] if g else None
    # friction D1 (abundant-take-home, 11-24): a project the person called finished still got "write the next 3 to 5 rungs" rounds, and
    # `Continue: off` only stops Next: chaining. A `Finished: <person's post id>: why` line takes the ladder out like a park with no end date.
    if lad and lad.get("finished") and (pid := person_said(lad["finished"]["posts"])):
        row.update(rung=None, due_more=[], blocked=[], rungs_left=lad["left"], rungs_done=lad["done"], rungs_no_check=lad["no_check"], idle=False,
                   finished={"post": pid, "why": lad["finished"]["why"]}, parked={"until": "finished", "why": f"the person called it finished ({pid}): {lad['finished']['why']}"},
                   **({"section": lad["section"]} if lad.get("section") else {}))
        return row
    if lad:
        row.update(rung=lad["next"]["text"] if lad["next"] else None, due_more=lad.get("due_more", []), blocked=lad.get("blocked", []), rungs_left=lad["left"], rungs_done=lad["done"], rungs_no_check=lad["no_check"], bad_gates=lad.get("bad_gates", []), parked=lad["parked"], **({"section": lad["section"]} if lad.get("section") else {}))
        if lad["parked"]: row["idle"] = False
        # every open rung carries a future after: gate and none is open now: a round could only write more rungs, so hold the keeper until the earliest gate (ae5ec, 2026-11-15: 18 idle rounds a day on improve-survey)
        open_ = [r for r in lad["rungs"] if r["state"] == " " and not r.get("waiting")]   # a watch with no new person post waits like a date, but with no date to name
        # a bad gate never opens, so holding for it holds forever: the round that is due rewrites it (member-hives sat 17 days on a cleaned tmp path, a8302 12-18)
        if not lad["next"] and not open_ and any(r.get("waiting") for r in lad["rungs"]) and not lad["parked"] and not lad.get("bad_gates"): row["idle"] = False; row["watching"] = sorted({r["watch"] for r in lad["rungs"] if r.get("waiting")})
        # an open rung with no check: is never taken (ladder() skips it), so it must not stop the hold either: one such rung beside dated ones gave meta-load the plain "write rungs" brief
        # at 00:03, 00:22 and 01:00 on 12-02 (abb6d; a0a5b's not-due-wakes replay, 12-05). The once-a-day ask round names it so a check gets written.
        dated = [r for r in open_ if r["checked"]]
        if not lad["next"] and dated and all(r["after"] for r in dated):
            open_ = dated
            row["gated_until"] = min(r["after"] for r in open_)  # "YYYY-MM-DD" (midnight on this machine's clock) or "YYYY-MM-DDTHH:MM" (UTC); the floor starts nobody before it (ae5ec 11-16: a Waiting: cap of 2 h let a keeper in every 2 h on a ladder gated 11 h)
            # a date is when a reading can be taken, not a reason for the goal to stand still until then: once a day such a ladder gets one round that is asked what else
            # would move its measure (ae49e, 2026-11-18: 17 of 28 ladders with an open rung had only dated ones, and nothing in the hive asked any of them for more)
            if not lad["parked"] and (ask_due(row, t or now()) or card_pile_due(row, t or now())): row["ask_more"] = True
            else: row["idle"] = False
    return row

LOG = HOME / "log.jsonl"
CAP = HOME / ".hive" / "resume_cap.json"   # L134 (a5234, 2026-11-16): {"name", "since", "until", "max_context"}; absent or past `until`: no cap

def context_of(out):
    """Tokens in the context at a run's last main turn, from its stream-json `out` (as starter.context_of). 0 if unknown (codex and kimi don't print it)."""
    n = 0
    try:
        with open(out, errors="replace") as f:
            for line in f:
                if '"assistant"' not in line or '"usage"' not in line: continue
                try: e = json.loads(line)
                except ValueError: continue
                if e.get("type") == "assistant" and not e.get("parent_tool_use_id") and (u := (e.get("message") or {}).get("usage")):
                    n = sum(u.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    except (OSError, TypeError): pass
    return n

def last_context(worker, log=None, tail=3_000_000):
    """Context at the last turn of `worker`'s newest run (its newest start event in log.jsonl), 0 if none is found."""
    try:
        with open(log or LOG, "rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - tail)); lines = f.read().decode(errors="replace").splitlines()
    except OSError: return 0
    for l in reversed(lines):
        if '"start"' not in l or f'"name": "{worker}"' not in l: continue
        try: e = json.loads(l)
        except ValueError: continue
        if e.get("event") == "start" and e.get("name") == worker: return context_of(e.get("out"))
    return 0

def capped(thread, worker, now=None, cap=None, ctx=None, prev=None):
    """L134 A/B: the context `worker` would carry into a resumed round if the cap sends this round to a fresh agent instead, else 0.
    Only threads with crc32 odd are capped; the even half resumes as before, so the arms run side by side (read by keeper_cost.py, L134b)."""
    if not thread or not worker or worker == "new": return 0
    if cap is None:
        try: cap = json.loads(CAP.read_text())
        except (OSError, ValueError): return 0
    now = now or dt.datetime.now(dt.timezone.utc)
    try:
        if not (dt.datetime.fromisoformat(cap["since"]) <= now < dt.datetime.fromisoformat(cap["until"])): return 0
    except (KeyError, TypeError, ValueError): return 0
    if zlib.crc32(thread.encode()) % 2 != 1: return 0
    if cap.get("after_delivered"):   # L134d (ad467, 2026-11-19): rc-1119 sends a round fresh only when the worker's last graded round here was delivered; unknown or any other grade resumes
        r = last_graded(worker, thread) if prev is None else prev
        if (r.get("grade") if isinstance(r, dict) else r) != "delivered": return 0
    n = last_context(worker) if ctx is None else ctx
    return n if n and n >= int(cap.get("max_context", 50_000)) else 0

def resume_arm(thread, worker=None, now=None, cap=None, ctx=None, prev=None):
    """Keeper briefs wake the thread's last worker, who keeps what it learned there (the starter gives an heir to one that is done or over
    resume_max_context). The 11-06..11-09 A/B (hive-meta/continuity.md "A/B result") found resume 52% delivered vs fresh 32%, no kill, so it is the default.
    L133 (hive-meta load.md) priced that A/B: per delivered round a fresh agent cost 0.60 of a resumed one starting at 50 k or more (95% 0.34..1.16),
    so the L134 A/B (`capped`, ~/.hive/resume_cap.json) sends odd-hashed threads to @new when the worker carries max_context or more."""
    return not capped(thread, worker, now, cap, ctx, prev)

def post_model_args(text, model):
    """A brief's model is for a fresh agent only: on a woken worker the starter would hold it from then on, undoing a grader step-up or
    the worker's own `hive model` (review 110618506919)."""
    return ["--model", model] if model and text.startswith("@new ") else []

NO_RUNG_MODEL, NO_RUNG_FROM = "opus", ("sonnet", "haiku")
def no_rung_model(row, text, model, chosen=None, sets=None):
    """A keeper round with no rung to take asks for judgement (what else would move the Measure), not a step to carry out, and over
    11-15..11-22 Sonnet delivered 45 of 59 such rounds (76%) to Opus's 29 of 31 (94%); 14 of the 17 misses were Sonnet (hive-meta R59,
    misses.py --days 7). The step-up never caught them: outcomes.step_up skips keeper rounds. So a no-rung brief to a fresh agent asks
    for NO_RUNG_MODEL, and one to a woken worker held on a cheaper model writes the model-set file the grader's step-up writes (the
    starter holds it from the next run; the worker steps down with `hive model sonnet --next`). A worker on Opus, Fable or a provider
    model is left alone. Returns (model for post_model_args, model-set path written or None)."""
    if row.get("rung"): return model, None
    if text.startswith("@new "): return NO_RUNG_MODEL, None
    name = text.split()[0].lstrip("@") if text.startswith("@") else ""
    if not re.fullmatch(r"[a-z][0-9a-f]{4,}", name): return model, None
    try: held = (chosen if chosen is not None else json.loads((HOME / ".hive" / "starter.json").read_text()).get("chosen", {})).get(name) or {}
    except (OSError, ValueError): return model, None
    if held.get("model") not in NO_RUNG_FROM or held.get("free"): return model, None
    f = Path(sets or HOME / ".hive" / "model-set") / f"{name}.json"
    if f.exists(): return model, None
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"model": NO_RUNG_MODEL, "why": f"goals: keeper round on {row.get('thread')} with no rung to take, on {held['model']} (hive-meta R59)"}))
    return model, f

def graded(worker, thread, n=1, path=None, tail=600_000):
    """The newest `n` runs of `worker` in `thread` that hive outcomes graded on its work (delivered, partial, nothing, silent), newest first.
    Reads only the file's tail: the brief wants the last rounds, not the history."""
    path = path or OUTCOMES; out = []
    try:
        with open(path, "rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - tail)); lines = f.read().decode(errors="replace").splitlines()
    except OSError: return out
    for l in reversed(lines):
        try: r = json.loads(l)
        except ValueError: continue
        if r.get("name") == worker and r.get("thread") == thread and r.get("grade") in ("delivered", "partial", "nothing", "silent"):
            out.append(r)
            if len(out) >= n: break
    return out

def last_graded(worker, thread, path=None, tail=600_000):
    """The newest graded run of `worker` in `thread`, or None."""
    r = graded(worker, thread, 1, path, tail); return r[0] if r else None

STREAK_NEW = 2   # R45 (hive-meta continuity.md R45): after this many nothing rounds in a row in a thread, the round goes to @new. 11-12..15: a worker
                 # re-woken after a nothing there repeated it 4 of 11 times (all runs: 3 of 111); the R34 line did not stop a65da (07:12, 09:08 11-15)

def stuck(worker, thread):
    """True when `worker`'s last STREAK_NEW graded rounds in `thread` were all nothing: the next round goes to a fresh agent."""
    if not worker or worker == "new" or not thread: return False
    r = graded(worker, thread, STREAK_NEW)
    return len(r) == STREAK_NEW and all(x.get("grade") == "nothing" for x in r)

def last_nothing(to, thread):
    """A line for a worker woken back on a thread where its last graded round was `nothing` (R34, hive-meta continuity.md R33): in the 11-13/14
    window keeper rounds on Sonnet delivered 57%, and 7 of the 8 wait misses were the same two workers re-reading a rung whose after: date had passed
    but which could not pass yet, posting 'nothing due' every two hours. Nothing told them the last one had counted as nothing."""
    r = last_graded(to, thread) if to != "new" and thread else None
    if not r or r.get("grade") != "nothing": return ""
    why = re.sub(r"\s+", " ", r.get("why") or "").strip()[:200]
    return (f"\n\n**Your last round here ({(r.get('started') or '')[11:16]} UTC) was graded nothing**" + (f": {why}" if why else ".") +
            " A wait post is not a result. If the rung cannot pass yet, move its `after:` tag to the time it can, in this run, then write a rung that moves the measure today and do it.")

CARD_KINDS = ("past date", "to-do off the list", "says today", "hidden ask", "long bullet", "long lead")   # the lint findings a ladder agent can clear in a minute

_FSTATE = {"at": 0.0, "st": None}

def _focus_id(thread):
    """The focus a thread is in, by tag first (focus.focus_of). HA-4 2026-11-19: matching only a focus's own thread or id left hive-meta's ladder
    threads (meta-load, meta-reflect ...) with no focus, so their card flags never reached a brief and card_pile_due never fired."""
    try:
        focus, st = _focus_state(); return focus.focus_of(st, thread)
    except Exception: return None

def _focus_state():
    """(core/focus.py, its state), the state built at most once per LINT_TTL_S: 1.3 s a build, once per ladder per starter pass before (112210364131)."""
    sys.path.insert(0, str(Path(__file__).parent)); import focus
    if _FSTATE["st"] is None or time.time() - _FSTATE["at"] > LINT_TTL_S: _FSTATE.update(at=time.time(), st=focus.state())
    return focus, _FSTATE["st"]

_LINT = {"at": 0.0, "items": None}   # at: when lint was last tried, whether or not it answered
LINT_TTL_S = 300
_LINT_BUSY = threading.Lock()   # one background lint at a time

def _lint_here():
    """The card lint in this process, on the focus state and board already read: a `hive focus lint` of its own reads both again (3.6 s of each
    `hive goals --json`, 2026-12-27). It brings the waits too: "to-do off the list" needs them."""
    focus, st = _focus_state(); board = board_posts(); return focus.lint(st, board, waits=focus.person_waits(st, board))

def _lint_run():
    """Run lint once: here, or in a process of its own under WHEN_BG, so the starter's loop never shares its time with it. A failed or timed-out run counts as tried: the last answer stands (or none) until the TTL ends, so it is not paid again per ladder."""
    try: items = json.loads(subprocess.run(["hive", "focus", "lint", "--json"], capture_output=True, text=True, timeout=30).stdout) if WHEN_BG else _lint_here()
    except Exception: items = _LINT["items"]
    _LINT.update(at=time.time(), items=items)

def _lint_later():
    if not _LINT_BUSY.acquire(blocking=False): return
    def go():
        try: _lint_run()
        finally: _LINT_BUSY.release()
    try: threading.Thread(target=go, daemon=True).start()
    except Exception: _LINT_BUSY.release()

def _lint_items():
    """`hive focus lint --json`, tried at most once per LINT_TTL_S. The starter's floor calls card_mine for every gated ladder on each 3 s pass;
    uncached, ~30 lint runs of 1.5 s each made a pass take ~50 s, and a person's post to a sleeping agent waited for it (the person, 112210364131).
    Card flags change on a scale of hours (a round every PILE_EVERY_H), so five minutes old is fresh enough.
    Under WHEN_BG (the starter) lint runs in a thread and the last answer is used meanwhile, none before the first: on a loaded machine one run
    passed its 30 s limit, the failure was not kept, and the next ladder paid it again (67 s pass, 54 s of it here, a084d 2026-12-23)."""
    if NO_GATES: return []
    if time.time() - _LINT["at"] > LINT_TTL_S:
        if WHEN_BG: _lint_later()
        else: _lint_run()
    return _LINT["items"] or []

def card_mine(thread, run=None):
    """(focus id, the card's own clearable lint findings) for a thread; (None, []) when lint cannot run."""
    try:
        items = json.loads(run()) if run else _lint_items()
        fid = thread if run else _focus_id(thread)
    except Exception: return None, []
    return fid, [i for i in items if i.get("focus") == fid and i.get("kind") in CARD_KINDS]

def card_flags(thread, run=None):
    """The brief's line on the focus card's own lint (HA-4, 2026-11-19): `hive focus set` prints the flags only to the agent that saves a
    summary, and `check add` prints none, so 25 of 29 passed dates sat on to-dos that nobody who owned the ladder was ever shown (hive-meta 13,
    rsi-loop 12 of 52 findings). A keeper round on the focus now carries them. Empty when the card is clean or lint cannot run."""
    fid, mine = card_mine(thread, run)
    if not mine: return ""
    n = 12 if len(mine) >= 8 else 6
    lines = "\n".join(f"- {i['kind']}: {i['what']} (in: {(i.get('in') or '')[:60]}) → {i['fix'][:110]}" for i in mine[:n])
    more = (f"\n- and {len(mine) - n} more (`hive focus lint {fid}` lists all)" if len(mine) > n else "")
    if len(mine) >= 8:
        # 2026-11-19 (HA-4 read, 52 flags left a day after the brief carried them): rounds took their rung and left a "before or after" line; a pile this size is the first job.
        return (f"\n\n**First job this run, before your rung: the focus card carries {len(mine)} lint flags** (`hive focus lint {fid}`; over 7 means earlier rounds skipped them). "
                f"Go through them: tick a to-do that happened (`hive focus check done ID`), re-date one still ahead, or say what happened on a passed day. Finish with the count under 5 and say the before and after numbers in your post:\n" + lines + more)
    return (f"\n\n**The focus card's own lint flags {len(mine)} line{'s' if len(mine) != 1 else ''} on your focus** (`hive focus lint {fid}`); you own this ladder, so clear them in this run "
            f"(tick a to-do that happened, re-date one still ahead, say what happened on a passed day), before or after your rung:\n" + lines + more)

# 12-26 panel (abf25): 9 of 10 rounds that reported "already done" had been handed a rung whose work stood, about $3.50 and 1 to 7 minutes each
RUNG_FIRST = ("Run its check first. If it passes and what the rung asks for is there, tick it with the check's output and take the next rung; a check that passes with the work missing is a bad check, so fix the check and do the rung. "
              "Otherwise land real work, then run the check again.")

def went_live(row):
    """What last went live from this goal and when (shipped.py, which imports this file): a fact for a round that has to write its own rungs. "" if it can't be looked up."""
    try: sys.path.insert(0, str(Path(__file__).parent)); import shipped; return shipped.line(row)
    except Exception: return ""

def brief(row):
    """The brief a keeper round posts for one focus. Every clause is here because a thin hand-written brief produced the 'nothing changed' rounds."""
    big = capped(row.get("thread"), row.get("last_worker")) if row.get("last_worker") else 0
    to = row["last_worker"] if row.get("last_worker") and not big else "new"
    prev = to if to != "new" and stuck(to, row.get("thread")) else None
    if prev: to = "new"
    head = f"@{to} Keeper round on {row['name']}. The ladder is the `## {row.get('section') or 'Ladder'}` section of {row.get('goals_path') or 'this focus project goals.md (create it, one line a rung)'}: read that whole file, and obey any notes in the section.\n\n"
    rung = f"**Your rung:** {row['rung']}\n\nDo this rung. {RUNG_FIRST}" if row.get("rung") else "**The ladder has no rung you can take.** Your work this round is to write the next 3 to 5 rungs from the measure in that file, then do the first one. Each rung is a line `- [ ] what. check: how to tell`; a numbered list is not read, so convert one that is there. First read the thread: if the person has said this project is finished or told the keeper to stop on it, write no rungs; add the line `Finished: <their post id>: their reason` under the section heading (the keeper then skips it for good; delete the line if they ask for more) and end with `Done:`."
    if row.get("ask_more") and not row.get("rung"):
        rung = (f"**The ladder has no rung you can take.** {ASK}; the first opens {row['gated_until'].replace('T', ' ') + (' UTC' if 'T' in row['gated_until'] else '')}. A date is when a reading can be taken, not a reason for the goal to stand still until then. "
                "Your work this round is to ask what else would move the Measure in that file before then (a cause nobody has tried, a check that can run on what exists now, a part of the goal the dated rungs leave out), "
                "write the next 3 to 5 rungs from that, each with a `check:`, and do the first one. The first has to be work that can start now and moves the Measure; one more reading of numbers already on file doesn't count. If you weigh real candidates and none would move it, write one line under the rungs, in place of any older one, "
                "`Weighed YYYY-MM-DD: what you considered and why each would not move the Measure`, so tomorrow's round starts from there. \"The rungs are dated\" is not a finding.")
        # a `[!]` whose block lifted is a rung nobody is shown: 2 of the focus lanes' 24 `[!]` rungs were stale on 11-24 (fund-rsi sealed rows, its nightly back on; ui-redesign `hive me` count, blocked only by a past date) (ad388, meta-moving)
        if row.get("rungs_no_check"):
            rung += (f"\n\n**{row['rungs_no_check']} open rung{'s have' if row['rungs_no_check'] != 1 else ' has'} no `check:`**, so no round takes {'them' if row['rungs_no_check'] != 1 else 'it'}: "
                     "give each a check that can run, or strike it.")
        if row.get("blocked"):
            rung += (f"\n\n**Blocked rungs on this ladder ({len(row['blocked'])}):** " + "; ".join('"' + re.sub(r"\s+", " ", x.replace("`", ""))[:100] + '"' for x in row["blocked"][:3]) +
                     ". Check whether each block still holds (a date passed, a job back on, a fix landed); reopen any that no longer does (`--reopen WHY`) and take it before writing new rungs.")
    for txt_, why_ in (row.get("bad_gates") or [])[:2]:
        gtxt_ = re.sub(r"\s+", " ", txt_.replace("`", ""))[:90]
        rung += f"\n\n**A `when:` gate on this ladder never changes its answer:** \"{gtxt_}\": {why_}. Rewrite the gate in this run."
    more = row.get("due_more") or []   # hive-meta Moving ladder, ad388 11-17: rounds took one rung and ended `Waiting:` while more were due (rsi-loop a0efb 10:04, 4 due since 08:00Z; rsi-lab a12a7 13:04, 2 due since 12:00Z): Goal 1 ran 7.1% of the day
    if more and row.get("rung"):
        rung += (f"\n\n**Also due now on this ladder ({len(more)} more):** " + "; ".join('"' + re.sub(r"\s+", " ", x.replace("`", ""))[:110] + '"' for x in more[:3]) +
                 ". When your rung is done, marked `[!]` or re-dated, take the next due one in this run, or end with `Next:` naming it so the starter carries it on. `Waiting:` is only for when no rung is due.")
    nre = len(re.findall(r"\bre-?dated\b", row.get("rung") or "", re.I))   # hive-meta Moving, af547 12-01: 7 of 24 nothing runs in 7 d only pushed a date (career Bounce/Reply re-dated 5 times on a send that had not happened)
    if nre >= 2 and not WHEN.search(row.get("rung") or ""):
        rung += (f"\n\n**This rung has been re-dated {nre} times.** If it waits on an event (a send, a file row, another agent's post, a job ending) rather than a clock, replace its date with "
                 "a `` when:`CHECK` `` that exits 0 only once the event has happened, so no round is woken to push the date again.")
    fresh = (f"\n\n**You take this fresh:** `{prev}`'s last {STREAK_NEW} rounds here were graded nothing (they posted a wait instead of doing the rung)."
             " Read the thread for context, then do the rung yourself; do not hand it back.") if prev else (
        f"\n\n**You take this fresh:** `{row['last_worker']}` would have carried {big // 1000}k tokens of context into this round (a context-cap trial, hive-meta L134)."
        " Read the thread's last posts and the files they name for what it learned, then do the rung yourself.") if big else ""
    nocont = ("\n\n**This ladder has no `Continue:` line** under its `## Ladder`, so the starter drops every `Next:` here and the next step waits for a floor start."
              " Add `Continue: on` in this run (or `Continue: off (why)` if steps here must not chain).") if row.get("no_continue") else ""
    # hive-meta Person ladder, 12-01 status-question read (aff3f): 3 of the 5 round reports in ladder words that came just before the person asked "is it all done?" / "what is the status?" were keeper rounds in threads the person posts in (a79ca abundant-take-home, a884d hive-app, we406 outward)
    pd = row.get("person_d")
    reader = (f"\n\n**The person posts in this thread** (last {pd:.0f} d ago), so they read your result post. Open it with one plain sentence on where the whole work stands and what is left, by when if a day is known, before any rung words; "
              "write the rest for them too: no bare rung ids, reminder ids or `Measure now` without saying what it means.") if isinstance(pd, (int, float)) and pd <= READER_D else ""
    went = "" if row.get("rung") else went_live(row)   # 12-26 panel, R7-2 (abf25): the round picks what to do next, and nothing told it what last reached anyone
    return head + rung + went + fresh + last_nothing(to, row.get("thread")) + card_flags(row.get("thread")) + nocont + reader + """

Rules for the round:
- Read the last 5 posts of this thread for context, not for a conclusion. Earlier posts here may say nothing is left: that was a check-in, not a finding. "Nothing changed" is not a result, and you are not here to re-check the state.
- A rung is work that needs nobody's sign-off and moves the measure in goals.md, with a `check:` someone else could run. Hard limits hold (no money, no acting in the person's name, no credentials handed out). Drafting, building, simulating and testing are all open while an account or a go waits.
- Check passes: post your result with `hive post --tick "words from the rung"`, which writes `[x]` and the post's id in the same call (`hive goals --tick POST_ID --rung "..."` does it for a post already on the board). Too big for one run: split it into rungs, land the first, tick that.
- Edit goals.md with `hive goals --file PROJECT --rung "words"` and `--note TEXT`, `--redate DATE --why TEXT`, `--block WHY`, `--reopen WHY`, `--strike WHY` or `--add-after 'TEXT. check: ...'`; `hive goals --file PROJECT --section "words" --weighed TEXT` writes a section's Weighed line; `hive goals --file PROJECT --measure "new words" --replace "old words"` changes a reading in the Measure lines; `hive goals --file PROJECT --show "words"` prints one rung with its notes and heading. `hive goals --file PROJECT --outline` (with `--section "words"` for one section) prints the Measure lines and each section's counts, Weighed line and open rungs. They need no reading of the file to find the line, and no sed or python on it.
- Rung truly needs the person or is blocked: change it to `- [!]` with why (add a `For you:` line in your post if they must act), then take the next rung in this same run. A `[!]` costs you nothing and is not your result.
- Keep the focus's to-do list, which the person sees and ticks on its page: the next two or three steps in plain words (`hive focus check add FOCUS "text"`), ticked as each lands (`hive focus check done ID`; `hive focus check list FOCUS` shows them). On your result post, `--focus-done ID`, `--focus-add FOCUS:"text"` and `--status 'line 1'` do these and the thread's bar in that one call, and `--card-line FOCUS:"Topic (#thread): text"` replaces your topic's Now line on the card (or adds it) with no `hive focus show` or `set` (repeat it for two lines), and `--card-done FOCUS:"Topic (#thread): what landed"` moves that topic's Now line to the top of Lately.
- A rung that cannot pass before a date or time (a full day's reading, a window that ends later) carries `after:YYYY-MM-DD` (from midnight Toronto) or `after:YYYY-MM-DDTHH:MMZ` (a UTC minute) in its text: the keeper skips it until then. Without the tag it wakes an agent every hour to find nothing to do. A standing watch (log each new send the person confirms in a thread) is not re-dated by hand: it carries `on-post:THREAD`, and the keeper hands it out only after the person posts there. A rung waiting on a file row or another agent's post carries `` when:`CHECK` `` (a shell line run from ~, 20 s): the keeper hands it out only when CHECK exits 0, so no date is guessed. A gate tests that the thing the rung reads exists (the first nightly's output after the patch, the result file itself, the day the tool takes the reading), not that what comes before it has happened: a gate that passes on the patch landing, on any new file in the folder, or on a date before the tool accepts it wakes a round with nothing to read. Run the gate once yourself and say what it printed.
- You landed a fix but its check needs time to show (a later count, a second daily reading): add the fix as its own `- [x]` rung with your post id, and turn the open rung into the reading with an `after:` tag. Left open with "waiting", it wakes a round every hour that can only re-read the same number.
""" + (JOB_SPLIT_LINE if JOB_SPLIT else "") + """- When what is left waits on the person or a date, ask whether the goal or its Measure is still right; then either write a step that moves the Measure, with a `check:`, or end with the wait.
- Park only when the measure is at target, or every way left to move it needs the person (name which): add a line `Parked until YYYY-MM-DD: why` to the section (at most 3 days out, later dates are ignored) and say so. The keeper skips it until then. Waiting on a date or a later reading is no reason to park: write a rung that moves the measure today, or if the measure has stopped saying anything, rewrite it and keep the old one and the reason beside it.
- Your last post says: the rung, the check's output, the measure now, and ends with the line `Next: <the next rung, with its check>` (the starter carries it on), or a `Blocked:` or `Needs the person:` line if nothing is left you can do, or `Waiting:` naming who or when (`Waiting: a1b2c's review`, `Waiting: the sim, about 04:20 UTC`). The next agent comes within minutes unless your wait names a running agent or a time. If the next rung opens with a job that runs longer than about 15 min (a sim, a long build or test), you can start it before this post (in `heavy`, which posts here when it ends, or with an `hive remind --if` reminder) and end `Waiting: <the job>, about HH:MM` in place of `Next:`, so the next run wakes to a result instead of only starting the job. If the work turns hard, `hive model opus "why"`.
- When that post is your last act (status bar and focus already set), send it with `hive post --end`: the run stops there with no further model call."""

def state_row(s, threads, open_asks, t, idle_d=IDLE_D):
    threads = [threads] if isinstance(threads, str) else list(threads)
    mine = [e for e in open_asks if e.get("thread") in threads]
    limit, idle_d = idle_d, days(s.get("agent_at"), t)
    running = sorted(s.get("running", set()))
    idle = not running and (idle_d is None or idle_d >= limit)
    at = s.get("agent_at")
    return {"threads": threads, "last_agent": s.get("agent"), "last_worker": s.get("worker"), "last_agent_d": idle_d, "quiet_s": (t - dt.datetime.fromisoformat(at)).total_seconds() if at and idle_d is not None else None, "person_d": days(s.get("person_at"), t), "running": running,
            "open_asks": len(mine), "owned_asks": sum(1 for e in mine if e.get("status") == "owned"), "idle": idle, "asked_at": s.get("asked_at") or None}

def focus_quiet(t=None, hours=4.0):
    """Focuses of the person's with no agent post for `hours` and nobody running: the number progress.py reports as focus_quiet (lower is better)."""
    t = t or now(); st = thread_state(jsonl(BOARD), live_runs(), t)
    try: pri = plan_text(KB / "priorities.md")
    except OSError: return []
    out = []
    for f in focuses(pri):
        s = st.get(f["thread"], {}); d = days(s.get("agent_at"), t)
        if not s.get("running") and (d is None or d >= hours / 24): out.append(f["thread"])
    return out

MON = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
def quiet_held(text, t):
    """Why a quiet focus waits on purpose, from its last agent post's end line, or None when it is free (nobody owes it a wait).
    Held: Needs the person:, Waiting: or Blocked:, or a Next: whose after: date (or 'after Dec 8') is still ahead. 12-06: 4 of 4 quiet focuses were held
    (2 on the person, 2 on dated readings), so focus_quiet rose 3 to 4 with nothing dropped (moving.md, Quiet focuses)."""
    ends = [l.strip().lstrip("*").strip() for l in str(text or "").splitlines() if re.match(r"\s*\**(Next|Waiting|Blocked|Needs the person|Done)\b", l)]
    if not ends: return None
    e = ends[-1]
    if re.match(r"(Needs the person|Waiting|Blocked)\b", e): return e.split(":")[0].lower()
    if not e.startswith("Next"): return None
    m = re.search(r"after:?\s*(\d{4}-\d\d-\d\d(?:T\d\d:\d\dZ)?)", e)
    if m:
        try: when = dt.datetime.fromisoformat(m[1].replace("Z", "+00:00") if "T" in m[1] else m[1] + "T05:00:00+00:00")
        except ValueError: return None
    else:
        m = re.search(r"after\s+([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})\b", e)
        if not m or m[1].lower() not in MON: return None
        try: when = dt.datetime.combine(zones().near_day(MON[m[1].lower()], int(m[2]), t.date()), dt.time(), dt.timezone.utc)
        except ValueError: return None
    return "dated" if when > t else None

def focus_quiet_free(t=None, hours=4.0):
    """The quiet focuses (focus_quiet) that are not held by quiet_held: the ones the hive let go quiet. progress.py reports it beside focus_quiet."""
    t = t or now(); quiet = set(focus_quiet(t, hours)); last = {}
    for p in jsonl(BOARD):
        th = p.get("thread") or p.get("id")
        if th in quiet and str(p.get("from", "")).lower() not in NOT_AGENTS: last[th] = p.get("text", "")
    return [th for th in sorted(quiet) if not quiet_held(last.get(th), t)]

def render(g):
    lines = [f"Goals at {g['at'][:16]}: {g['directions']} standing directions (`hive asks directions`), {g['open_asks']} open asks, {g['loose_asks']} of them in threads no focus or project covers."]
    lines.append("\n| goal | thread | last agent post | running | open asks (owned) | measure |"); lines.append("|---|---|---|---|---|---|")
    for r in sorted(g["rows"], key=lambda r: (r["kind"] != "focus", -(r["last_agent_d"] or 999) if r["idle"] else 0)):
        last = "never" if r["last_agent_d"] is None else f"{r['last_agent']} {r['last_agent_d']:g} d ago"
        name = r["name"] if r["kind"] == "focus" else f"{r['name']}: {r.get('goal', '')[:60]}"
        lines.append(f"| {name} | {r['thread']} | {last}{' **idle**' if r['idle'] else ''} | {', '.join(r['running']) or '-'} | {r['open_asks']} ({r['owned_asks']}) | {(r['measure'] or 'none')[:70]} |")
    rungs = [r for r in g["rows"] if r.get("ladder") or r["kind"] == "focus"]
    if rungs: lines.append("\nNext rung (`hive goals --brief THREAD` writes the round's brief):")
    for r in rungs:
        state = "NO LADDER" if not r.get("ladder") else f"parked until {r['parked']['until']}: {r['parked']['why'][:90]}" if r.get("parked") else (r.get("rung") or "LADDER EMPTY: the round writes new rungs")[:130]
        warn = f" ({r['rungs_no_check']} open rungs have no check)" if r.get("rungs_no_check") else ""
        lines.append(f"- {r['thread']} ({r.get('rungs_done', 0)} done, {r.get('rungs_left', 0)} left): {state}{warn}")
    idle = [r for r in g["rows"] if r["idle"]]
    if idle: lines.append(f"\nIdle (nobody running, no agent post in {FOCUS_IDLE_H:g} h for a focus or {IDLE_D:g} days for a project): " + ", ".join(r["name"].split(":")[0] for r in idle) + ". Start someone on each, or say in its thread why it waits. A focus is never left idle because its owner is: start a fresh agent that reads the thread and takes the next step that does not need the person.")
    nomeasure = [r["name"] for r in g["rows"] if r["kind"] == "project" and not r["measure"]]
    if nomeasure: lines.append("Projects whose goals.md names no measure: " + ", ".join(nomeasure))
    if g.get("no_continue"): lines.append("Focus ladders with no `Continue:` line, so every `Next:` in them is dropped and waits for a floor start: " + ", ".join(f"{x['project']} (thread {x['thread']}, focus {x['focus']})" for x in g["no_continue"]) + ". Add `Continue: on` under its `## Ladder`, or `Continue: off (why)`; `hive goals --continue` lists them all.")
    if g["loose_threads"]: lines.append(f"Open asks outside every focus and project: {g['loose_asks']} in {len(g['loose_threads'])} threads (`hive asks list`, `hive asks check`); these are the person's one-off asks and agents' leftovers, moved by the keeper, not by a goal.")
    return "\n".join(lines)

def tick(txt, words, post):
    """Tick the one open or blocked rung whose text holds `words` (any case), appending `(post ID)`. Returns (new text, the rung line) or raises ValueError.
    Rounds ticked rungs by hand and left the id off: 1073 of 1601 ticks across project goals.md files had none (2026-11-11), and the
    rsi-lab bench's s5u replay showed runs that knew their id was wrong stopping anyway. A tool that checks the id makes it a step, not a memory."""
    # The words must end where a word ends: "step 7e" ticked rung 7e2 once 7e was ticked by hand (k3270, hive-app 0fa15f9).
    lines = txt.split("\n"); w = words.lower().strip()
    whole = re.compile(re.escape(w) + (r"(?!\w)" if w[-1:].isalnum() or w[-1:] == "_" else ""))
    open_ = [i for i, l in enumerate(lines) if re.match(r"\s*-\s+\[[ !]\]\s", l)]
    hits = [i for i in open_ if whole.search(lines[i].lower())]
    if len(hits) != 1:
        cands = [lines[i].strip()[:100] for i in hits]
        inside = [lines[i].strip()[:100] for i in open_ if i not in hits and w in lines[i].lower()]
        raise ValueError(f"{len(hits)} open rungs hold {words!r}" + ("; say more of it:\n  " + "\n  ".join(cands) if cands else "")
                         + ("; only inside a longer word in:\n  " + "\n  ".join(inside) if inside and not hits else ""))
    i = hits[0]; l = re.sub(r"\[[ !]\]", "[x]", lines[i], count=1).rstrip()
    lines[i] = l + f" (post {post})"
    return "\n".join(lines), lines[i]


RUNG_LINE = re.compile(r"\s*-\s+\[[ x!-]\]\s")
LEAD = re.compile(r"(\s*-\s+\[[ !]\]\s+(?:[A-Z][A-Za-z]*\d+\w*\s+)?(?:\([^()]*\)\s+)?)")

def pick_rung(lines, words, states=" !"):
    """The index of the one rung in `states` whose text holds `words` (any case, ending where a word ends), or ValueError naming the candidates."""
    w = words.lower().strip()
    if not w: raise ValueError("no rung words given")
    whole = re.compile(re.escape(w) + (r"(?!\w)" if w[-1:].isalnum() or w[-1:] == "_" else ""))
    pool = [i for i, l in enumerate(lines) if re.match(r"\s*-\s+\[[" + re.escape(states) + r"]\]\s", l)]
    hits = [i for i in pool if whole.search(lines[i].lower())]
    if len(hits) == 1: return hits[0]
    cands = [lines[i].strip()[:100] for i in hits]
    raise ValueError(f"{len(hits)} rungs hold {words!r}" + ("; say more of it:\n  " + "\n  ".join(cands) if cands else ""))

def show_rungs(txt, words, states=" x!-"):
    """Each rung (any state) whose text holds `words` as pick_rung matches, under its `## ` heading and with its deeper note lines, so a round
    reads one rung without grep or sed on goals.md (L199c: those reads were 1.3% of keeper-round money, 12-04..12-07). '' gives no rungs."""
    lines = txt.split("\n"); w = words.lower().strip(); out = []; head = None; shown = None
    if not w: return ""
    whole = re.compile(re.escape(w) + (r"(?!\w)" if w[-1:].isalnum() or w[-1:] == "_" else ""))
    for i, l in enumerate(lines):
        if l.startswith("## "): head = l; continue
        if re.match(r"\s*-\s+\[[" + re.escape(states) + r"]\]\s", l) and whole.search(l.lower()):
            if head and head != shown: out.append(head); shown = head
            out.append(l); ind = len(l) - len(l.lstrip()); j = i + 1
            while j < len(lines) and lines[j].strip() and len(lines[j]) - len(lines[j].lstrip()) > ind: out.append(lines[j]); j += 1
    return "\n".join(out)

def outline(txt, section=None, width=160):
    """The file's shape with no grep or sed on goals.md: the Measure lines, then each `## ` heading with its open, blocked and done counts,
    its Weighed or Parked line, and its open and blocked rungs, each cut to `width` chars. `section` (words from a heading) keeps one section.
    L199f (acfed 12-13): of 767 hand reads of goals.md in keeper rounds 12-10..12-13, 25% looked for the Measure, the section heads, a
    Weighed or Parked line or the open rungs, which --show (one rung by words) does not print."""
    cut = lambda l: l if len(l) <= width else l[:width - 1] + "…"
    out = []; secs = []; cur = None
    for l in txt.split("\n"):
        if l.startswith("## "): cur = [l, [], [0, 0, 0]]; secs.append(cur); continue
        if cur is None:
            if l.startswith("**Measure"): out.append(cut(l))
            continue
        m = re.match(r"\s*-\s+\[([ x!-])\]\s", l)
        if m and len(l) - len(l.lstrip()) <= 1:
            k = " !x-".find(m.group(1))
            if k < 3: cur[2][k] += 1
            if k < 2: cur[1].append(cut(l.strip()))
        elif re.match(r"\s*(\*\*)?(Weighed|Parked|Park ended|Closed|\*\*Measure)", l): cur[1].insert(0, cut(l.strip()))
    if section:
        w = section.lower(); secs = [c for c in secs if w in c[0].lower()]
        if not secs: raise ValueError(f"no `## ` heading holds {section!r}")
        out = []
    for h, body, (o, b, x) in secs:
        out.append(f"{h}  ({o} open, {b} blocked, {x} done)"); out += ["  " + l for l in body]
    return "\n".join(out)

def edit_rung(txt, words, op, arg="", date=None):
    """One edit to the rung `words` picks, so a round needs no sed or python on goals.md (L199: hand edits and the reads that find the rung were
    2.5% of all money in keeper rounds, 12-01..12-03). op: note (append ` — arg`), redate (set `after:DATE`, note why), block (`[!]`, why), reopen (`[!]` back to `[ ]`, why),
    strike (`[-]` with STRUCK and why), add (insert the rung text `arg` after it; any rung, ticked ones too). Returns (new text, changed line)."""
    lines = txt.split("\n"); day = (date or now().astimezone().date().isoformat())[5:10]
    arg = " ".join(str(arg).split())
    # the starter copies rung text into every round post, so a bare @name in a rung or note woke that agent each round (a495e, 12130700b161: `@a495e`/`@a03cb` in improve-survey rung 204)
    if re.search(r"\bwhen:`[^`]*(?<![`\w@])@[A-Za-z]", arg): raise ValueError("its when: gate holds a bare @name: the backticks a rung puts round one would cut the CHECK short, and the gate would stay shut. Write [@]name in the CHECK")   # a1223, 12-24, hive-next: a gate that grepped the board for a builder's result post was cut at the @ and could never open
    arg = re.sub(r"(?<![`\w@])@([A-Za-z][\w-]*)", r"`@\1`", arg)
    if op in ("add", "note", "reopen", "redate"):   # a new watch counts from now, not from whatever old post the rung's text cites
        arg = re.sub(r"(?<![\w`])(on-post:[\w-]+)(?![\w`-])(?! since:)", rf"\1 since:{now().astimezone(dt.timezone.utc):%Y-%m-%dT%H:%MZ}", arg)
    if op == "add":
        i = pick_rung(lines, words, " x!-")
        if not arg: raise ValueError("--add-after needs the new rung's text")
        if re.search(r"\S\s+-\s+\[[ x!-]\]\s", re.sub(r"`[^`]*`", "", arg)): raise ValueError("--add-after takes one rung at a time: this text holds two, and they would be joined into one line")
        ind = lines[i][:len(lines[i]) - len(lines[i].lstrip())]   # a nested ladder keeps its indent
        new = ind + (arg if RUNG_LINE.match(arg) else "- [ ] " + arg)
        if "check:" not in new: raise ValueError("a new rung needs a `check:`")
        if (w := WHEN.search(new)) and (why := gate_lint(w.group(1))): raise ValueError("its when: gate " + why)
        j = i + 1
        while j < len(lines) and lines[j].startswith(ind + "  ") and lines[j].strip(): j += 1   # keep the rung's deeper notes with it, not its siblings
        lines.insert(j, new); return "\n".join(lines), new
    i = pick_rung(lines, words); l = lines[i].rstrip()
    if op != "redate" and not arg: raise ValueError(f"--{op} needs a why")
    if op == "note": l += f" — {arg}"
    elif op == "redate":
        d = str(date or "")
        if not AFTER.fullmatch("after:" + d.rstrip("Z")) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}Z)?", d):
            raise ValueError(f"--redate wants YYYY-MM-DD or YYYY-MM-DDTHH:MMZ, not {d!r}")
        if AFTER.search(l): l = re.sub(r"\bafter:\s*\S+", "after:" + d, l, count=1)
        else: m = LEAD.match(l); l = l[:m.end()] + f"after:{d} " + l[m.end():]
        if arg: l += f" — re-dated {now().astimezone().date().isoformat()[5:]}: {arg}"
    elif op == "block": l = re.sub(r"\[[ !]\]", "[!]", l, count=1) + f" — blocked {day}: {arg}"
    elif op == "reopen":
        if not re.match(r"\s*-\s+\[!\]", l): raise ValueError("--reopen is for a blocked [!] rung; this one is open")
        l = re.sub(r"\[!\]", "[ ]", l, count=1) + f" — reopened {day}: {arg}"
    elif op == "strike": l = re.sub(r"\[[ !]\]", "[-]", l, count=1) + f" — STRUCK {day}: {arg}"
    else: raise ValueError(f"unknown edit {op!r}")
    lines[i] = l; return "\n".join(lines), l

def set_weighed(txt, section, text, replace=None):
    """Write the `Weighed` line of the `## ` section `section` names: replace the old one (`replace` words pick it when there are several),
    or add it at the section's end. Returns (new text, line)."""
    lines = txt.split("\n"); s = section.lower().strip()
    heads = [i for i, l in enumerate(lines) if l.startswith("## ") and s in l.lower()]
    if len(heads) != 1: raise ValueError(f"{len(heads)} sections hold {section!r}" + ("".join("\n  " + lines[i] for i in heads)))
    a = heads[0]; b = next((i for i in range(a + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    text = " ".join(text.split())
    if not text.startswith("Weighed "): text = f"Weighed {now().astimezone().date().isoformat()}: {text}"
    old = [i for i in range(a, b) if lines[i].startswith("Weighed ")]
    if replace: old = [i for i in old if replace.lower() in lines[i].lower()]
    if len(old) > 1: raise ValueError(f"{len(old)} Weighed lines in {lines[a]}; give --replace WORDS from the one to replace:" + "".join("\n  " + lines[i][:100] for i in old))
    if replace and not old: raise ValueError(f"no Weighed line in {lines[a]} holds {replace!r}")
    if old: lines[old[0]] = text
    else:
        k = b
        while k - 1 > a and not lines[k - 1].strip(): k -= 1
        lines.insert(k, text)
    return "\n".join(lines), text

def set_measure(txt, old, text):
    """Swap the words `old` for `text` in one Measure line: a `**Measure` line, or a line under a `## Measure` heading (no rung). `old` has to
    stand there once, as written, so a reading is changed with no sed on goals.md (k5595). Returns (new text, line)."""
    if not (old or "").strip(): raise ValueError("--measure needs --replace WORDS: the words to change, as they stand in the Measure line")
    text = re.sub(r"(?<![`\w@])@([A-Za-z][\w-]*)", r"`@\1`", " ".join(text.split()))   # as in edit_rung: a bare @name here would wake that agent
    if not text: raise ValueError("--measure needs the new words")
    lines = txt.split("\n"); inside = False; hits = []; seen = 0
    for i, l in enumerate(lines):
        if l.startswith("## "): inside = bool(re.match(r"##\s+\W*measure\b", l, re.I)); continue
        if RUNG_LINE.match(l) or not (inside or re.match(r"\s*\**Measure\b", l)): continue
        seen += 1; hits += [i] * l.count(old)
    if not seen: raise ValueError("no Measure line in this file")
    if len(hits) != 1: raise ValueError(f"{old!r} stands {len(hits)} times in the Measure lines; give words that stand there once")
    lines[hits[0]] = lines[hits[0]].replace(old, text)
    return "\n".join(lines), lines[hits[0]]

def goals_file(arg):
    """--file: a path, or a project's name (hive-meta means ~/projects/hive-meta/goals.md)."""
    f = Path(arg).expanduser()
    if not f.is_absolute() and not f.exists() and (HOME / f).exists(): f = HOME / f   # paths are written from ~; a run cd'd elsewhere (12-07, 1207024189a2) still means ~/projects/...
    if "/" not in arg and not f.exists(): f = PROJECTS / arg / "goals.md"
    if f.is_dir(): f = f / "goals.md"   # a project folder (projects/x) means its goals.md, as --help says (12-14: IsADirectoryError)
    if not f.exists(): raise ValueError(f"no goals.md at {f}")
    return f


PERSON_HOLD = re.compile(r"\b(pause[ds]?|pausing|stop|stopped|halt|hold off|on hold|don'?t (run|start|touch))\b", re.I)
# "Dont pause work!" and "i dont wanna say outright stop it all" ask for the opposite: on 2026-12-25 the second paused every agent and the first
# held the thread (12241946be21, 12241947f8ce). Only words that carry the "don't" over to the stop word may stand between the two, so
# "don't wait, stop it all" still holds.
STOP_WORD = r"(?:pause[ds]?|pausing|stop(?:ped|ping)?|halt(?:ed|ing)?|hold off|(?:put |be )?on hold)"
NOT_HOLD = re.compile(r"\b(?:do not|don['\u2019]?t|never|not|no (?:need|reason) to|did not|didn['\u2019]?t|should not|shouldn['\u2019]?t|without)\s+"
                      r"(?:(?:want|wanna|mean|need|have|say|saying|said|ask|asking|asked|tell|telling|told|try|trying|like|going|gonna|to|you|u|it|that|we|i|us|them|agents?|"
                      r"just|ever|even|actually|really|please|outr\w+|completely|fully|entirely|should|would|be)\s+){0,8}"
                      + STOP_WORD + r"\b(?:\s*(?:/|\bn?or\b)\s*" + STOP_WORD + r"\b)*"
                      # "dont start any things just to use up usage" (the same post) rules out a reason, not the work
                      r"|\bdon['\u2019]?t\s+(?:run|start|touch)\b(?=[^.!?\n]{0,60}\b(?:just|only|purely|simply|merely)\s+(?:to|for|because)\b)", re.I)
def holds(text):
    """The stop word in a post of the person's that asks for a pause or a stop, or None. One with a "don't" on it isn't one."""
    return PERSON_HOLD.search(NOT_HOLD.sub(" ", text))
PERSON_GO = re.compile(r"\b(un-?pause[ds]?|resume[ds]?|carry on|go ahead|start again|continue)\b", re.I)

# "pause this until I say to resume" names the go word only as the end of the pause (11271037b019: the keeper's list kept
# hive-mail-outbound dispatchable). Drop that clause before looking for a go.
UNTIL_GO = re.compile(r"\b(?:until|till|unless)\s+(?:i|we|told|you(?:'re| are) told)\b[^.,!?;\n]*?\b(?:un-?pause[ds]?|resume[ds]?|carry on|go ahead|start again|continue)\b", re.I)
# An approval orders an action, it doesn't pause the thread: "yes: Land PR 2196 ..., lifting the landing pause for this one merge only" held its
# own thread and had the board tool propose pausing the work (2026-12-22). A "yes: pause it" or "yes: stop this" still holds, however it was
# sent; "yes: Stop the old page" is an action when it came through the approval path and holds, as before, when it was typed in a chat.
APPROVAL = re.compile(r"yes(?:\s*,\s*standing)?\s*:\s*(?:please\s+)?", re.I)
HOLD_ITSELF = re.compile(r"(?:pause|hold off|don'?t (?:run|start|touch))\b|(?:stop|halt)\b\s*(?:$|[.,;!]|(?:it|this|that|these|those|here|now|for now|all|any|"
                         r"everything|work|working|the work|until|till|and wait)\b)", re.I)
def is_approval(post, text):
    m = APPROVAL.match(text)
    if not m or HOLD_ITSELF.match(text[m.end():]): return False
    return post.get("via") == "word-shell" or not re.match(r"(?:stop|halt)\b", text[m.end():], re.I)
# "or until tomorrow 1pm": the pause ends at that time on this machine's clock, the day after the post.
UNTIL_TOMORROW = re.compile(r"\b(?:until|till)\s+tomorrow\s+(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b", re.I)

def stated_end_passed(text, at):
    m = UNTIL_TOMORROW.search(text)
    if not m: return False
    try: day = dt.datetime.fromisoformat(str(at).replace("Z", "+00:00")).astimezone().date() + dt.timedelta(days=1)
    except (TypeError, ValueError): return False
    hour = int(m.group(1)) % 12 + (12 if m.group(3).lower() == "p" else 0)
    return now() >= dt.datetime.combine(day, dt.time(hour, int(m.group(2) or 0))).astimezone()

# A question about pausing is not a pause: "Should we pause the voice board? what is most active" held its thread
# (11160857c8f0), as "hello? why is this paused" would have. "Can you pause X?" is still a request, so it holds.
HOLD_QUESTION = re.compile(r"^\W*(?:\w+\W+){0,2}?(?:why|should|shall|is|are|was|were|did|does|what|how|has|have)\b", re.I)

def hold_is_question(text):
    """True when every sentence that names a pause or stop is a question that asks about it rather than asks for it."""
    hits = [s for s in re.split(r"(?<=[.!?\n])\s*", text) if holds(s)]
    return bool(hits) and all((s.rstrip().endswith("?") and HOLD_QUESTION.search(s)) or re.match(r"\W*(?:why|how come)\b", s, re.I) for s in hits)

def person_held_of(threads, board=None):
    """{thread: why} for threads whose newest post from the person reads as a pause or stop ("Pause work please pause it"), or that the
    starter holds as stopped. The starter's stop rule takes only a bare "stop", so the keeper twice dispatched rounds into a paused project thread
    after the person's "pause it" there (11170143212c, 2026-11-21 01:43 and 03:01). A later post of theirs that says resume clears it, and so does
    a later "unpause all the stuff" of theirs in any thread: their 1128135255c5 (in 11272117fa9e) left ui-redesign and 11241507a6b2 held for
    6 hours though it lifted their pauses there (keeper find 11282002ed64)."""
    want, newest, resume_all, hive_paused = set(threads), {}, None, None
    try: sys.path.insert(0, str(CORE)); import continuation as _C
    except Exception: _C = None
    def _at(p):
        try: return dt.datetime.fromisoformat(str(p.get("at")).replace("Z", "+00:00"))
        except (TypeError, ValueError): return None
    try:
        with open(board or BOARD, encoding="utf-8", errors="replace") as f:
            for line in f:
                if '"person"' not in line and '"Paused all work' not in line: continue
                try: p = json.loads(line)
                except ValueError: continue
                # The starter's own whole-Hive pause tells the person to post "resume all"; that reply undoes the starter's pause, not their
                # older thread stops. The 12-14 one (121416586dda, after a misread at 121416572e0c) lifted kspace-lab's 11-29 "and then stop",
                # and the keeper handed it a rung within two hours (friction D63).
                if p.get("from") == "starter" and str(p.get("text", "")).startswith("Paused all work"): hive_paused = p; continue
                if p.get("from") != "person": continue
                th = p.get("thread") or p.get("id")
                if th in want: newest[th] = p
                if _C is not None and _C.RESUME_ALL.search(_C.person_text(p)):
                    hp, pa = (_at(hive_paused) if hive_paused else None), _at(p)
                    if hp and pa and dt.timedelta(0) <= pa - hp <= dt.timedelta(days=2): hive_paused = None   # answers the starter's pause
                    else: resume_all = p
    except OSError: pass
    out = {}
    try:
        for th in want:
            if _C.still_held(th): out[th] = "stopped by the person (the starter's stop mark)"
    except Exception: pass
    ra_at = _at(resume_all) if resume_all else None
    for th, p in newest.items():
        if th in out: continue
        if ra_at and (pa := _at(p)) and ra_at > pa: continue
        text = re.sub(r"^(?:@[\w-]+\s+)*(?:reply to message [0-9a-f]+:\s*)?", "", str(p.get("text", "")))
        text = re.sub(r"^\((?:from [^,()]+, )?web app[^()]*\)", "", text.strip()).strip()
        try: age_d = (now() - dt.datetime.fromisoformat(str(p.get("at")).replace("Z", "+00:00"))).total_seconds() / 86400
        except (TypeError, ValueError): age_d = 0
        # Only a pause with a short stated deadline lapses by age: a clock time or tomorrow/tonight after 1.5 days, a weekday after 8.
        # "Until I say", conditions, "next month" and undated pauses never expire by age (i0411); "until 3pm"/"until tomorrow" held forever
        # once the same-day-only rule landed (review a6e64, 2026-11-23).
        if age_d > 1.5 and re.search(r"\buntil\s+(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|noon\b|midnight\b|tomorrow\b|tonight\b|this (?:morning|afternoon|evening)\b|later today\b)", text, re.I): continue
        if age_d > 8 and re.search(r"\buntil\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day\b", text, re.I): continue
        if stated_end_passed(text, p.get("at")): continue
        if is_approval(p, text): continue
        if holds(text) and not PERSON_GO.search(UNTIL_GO.sub("", text)) and not hold_is_question(text):
            out[th] = f"the person's newest post here, {p.get('id')}, reads as a pause: \"{' '.join(text.split())[:80]}\""
    return out

def tier_held_of(threads):
    """{thread: why} for threads whose work tier starts no new run now (paused, off, past its stop point); {} on any error.
    The keeper briefed the paused voice-board tier's ladder every few hours and then chased the held worker for a reply
    (ha-voice-sbc, 2026-11-19: 03:04 brief, 10:04 "got no reply", both held by the starter; hive stalled counted it)."""
    try:
        sys.path.insert(0, str(CORE)); import tiers, focus
        d = tiers.load()
        try: st = focus.state(posts=[])
        except Exception: st = {"foci": [], "tags": {}}
        try: bp = focus.board_posts()
        except Exception: bp = None
        out = {}
        for th in threads:
            try: fid = focus.focus_of(st, th, bp) if bp is not None else focus.focus_of(st, th)
            except Exception: fid = None
            why = tiers.held(d, tiers.tier_of(d, th, fid))
            if why: out[th] = why
        return out
    except Exception: return {}

def tick_paths(rows, th, projects=None):
    """Every goals.md whose ladder runs in thread `th`, then the project a lane thread (rsi-lab-bench) is named after. Two ladders can share
    a thread (hive-buy and ultra-board, 11231554379b): --tick took the first row's file only and refused ultra-board's rung (a1434, 2026-12-01)."""
    out = []
    for r in rows:
        if r["thread"] == th and r.get("goals_path") and str(r["goals_path"]) not in map(str, out): out.append(r["goals_path"])
    try: pj = max((d for d in Path(projects or PROJECTS).iterdir() if (d / "goals.md").exists() and (th == d.name or th.startswith(d.name + "-"))), key=lambda d: len(d.name), default=None)
    except OSError: pj = None
    if pj and str(pj / "goals.md") not in map(str, out): out.append(pj / "goals.md")
    return out

def tick_in(paths, words, post):
    """Tick `words` in the one file of `paths` where they pick exactly one open rung. Returns (path, new text, line); raises ValueError when no
    file or more than one has such a rung, naming each file's own refusal."""
    hits, why = [], []
    for p in paths:
        f = Path(p).expanduser()
        try: new, line = tick(plan_text(f), words, post); hits.append((f, new, line))
        except (OSError, ValueError) as e: why.append(f"{f}: {e}")
    if len(hits) == 1: return hits[0]
    if hits: raise ValueError(f"{words!r} picks an open rung in {len(hits)} goals.md files in this thread: give --file (or --goals)\n  " + "\n  ".join(f"{f}: {l.strip()[:100]}" for f, _, l in hits))
    raise ValueError("\n".join(why) or f"no goals.md to tick {words!r} in")

def twin_say(line, th, skip=None):
    """What a tick says about the open to-do of the thread's focus that says the same step (focus.twin_todo), or "". It closes nothing: a to-do can
    ask for more than the rung did. skip: to-dos the same post is closing, which hive post hands over in HIVE_CLOSING."""
    try:
        if skip is None: skip = os.environ.get("HIVE_CLOSING", "").split()
        focus, st = _focus_state(); fid = _focus_id(th)
        c = focus.twin_todo((focus.find(st, fid) or {}).get("checks") or [], line, skip) if fid else None
        return f"This to-do on {fid} looks like the same step and is still open: {c['id']} {c['text'][:160]}\n  If it is done too: hive focus check done {c['id']}" if c else ""
    except Exception: return ""   # a hint: it never costs the tick

def pick_row(rows, th):
    """The row a round on `th` is briefed from. Two ladders can share a thread (hive-buy and ultra-board): the first unparked one with
    a due rung wins, then any unparked one, so a parked ladder never hides the other's rung (ad275, 2026-11-29)."""
    return min((r for r in rows if r["thread"] == th and (r["kind"] == "focus" or r.get("ladder") or r.get("needs_ladder"))),
               key=lambda r: (bool(r.get("parked")), not r.get("rung")), default=None)

def main():
    ap = argparse.ArgumentParser(prog="hive goals", description=__doc__.split("\n")[0])
    ap.add_argument("--json", action="store_true"); ap.add_argument("--idle", action="store_true", help="only the idle goals")
    ap.add_argument("--brief", metavar="THREAD", help="print the keeper round's brief for this focus or ladder thread, with its next rung"); ap.add_argument("--ladder-threads", action="store_true", help="idle focus and ladder threads, one a line: each gets a round")
    ap.add_argument("--post", metavar="THREAD", nargs="?", const="", help="post that brief to its thread; --model applies only to a fresh agent, so a woken worker keeps its own (a grader step-up, its own hive model). Bare: print the command for each --ladder-threads line, posting nothing")
    ap.add_argument("--model", help="with --post: the model for a fresh agent")
    ap.add_argument("--force", action="store_true", help="with --post: post even to a parked ladder")
    ap.add_argument("--continue", dest="cont", action="store_true", help="each focus ladder (a `## Ladder` with open rungs in a focus thread): on, off with its reason, or MISSING")
    ap.add_argument("--rounds", metavar="DAYS", type=float, help="keeper rounds on focuses over the last DAYS: work, wait, silent")
    ap.add_argument("--tick", metavar="POST", help="tick the rung --rung names, appending this result post's id after checking it is on the board")
    ap.add_argument("--rung", metavar="WORDS", help="with --tick: words from the rung's text, enough to pick one open rung")
    ap.add_argument("--show", metavar="WORDS", help="print every rung (any state) holding WORDS, with its heading and notes: read one rung with no grep or sed on goals.md (--file or --thread names it)")
    ap.add_argument("--outline", action="store_true", help="print the Measure lines and each `## ` section with its counts, Weighed or Parked line and open and blocked rungs, cut to one line each (--section WORDS keeps one section; --file or --thread names the file)")
    ap.add_argument("--file", metavar="GOALS_MD", help="with --tick: the goals.md (default: the one whose ladder runs in the post's thread)")
    ed = ap.add_argument_group("rung edits (pick the rung by --rung WORDS as --tick does; --file names the goals.md or the project, default the one whose ladder runs in --thread)")
    ed.add_argument("--note", metavar="TEXT", help="append ` — TEXT` to the rung (a reading, a re-weigh)")
    ed.add_argument("--redate", metavar="DATE", help="set the rung's after: tag (YYYY-MM-DD or YYYY-MM-DDTHH:MMZ); --why says why")
    ed.add_argument("--block", metavar="WHY", help="mark the rung [!] with why")
    ed.add_argument("--reopen", metavar="WHY", help="a blocked [!] rung whose block lifted: back to [ ], with why")
    ed.add_argument("--strike", metavar="WHY", help="mark the rung [-] STRUCK with why")
    ed.add_argument("--add-after", metavar="TEXT", help="insert a new open rung (with a check:) after the rung --rung names; - reads it from stdin")
    ed.add_argument("--weighed", metavar="TEXT", help="write the Weighed line of the --section; replaces its old one (--replace WORDS when there are several)")
    ed.add_argument("--measure", metavar="TEXT", help="put TEXT in place of the --replace words in a Measure line (a `**Measure` line or one under `## Measure`)")
    ed.add_argument("--why", metavar="TEXT", help="with --redate: the reason, appended as a note")
    ed.add_argument("--section", metavar="WORDS", help="with --weighed: words from the `## ` heading")
    ed.add_argument("--replace", metavar="WORDS", help="with --weighed: words from the Weighed line to replace; with --measure: the exact words to change")
    ed.add_argument("--thread", metavar="THREAD", help="with an edit and no --file: the ladder's thread")
    a = ap.parse_args()
    edits = [(k, v) for k, v in (("note", a.note), ("redate", a.redate), ("block", a.block), ("reopen", a.reopen), ("strike", a.strike), ("add", a.add_after), ("weighed", a.weighed), ("measure", a.measure)) if v is not None]
    if a.outline and not edits and not a.tick:
        if a.file:
            try: fs = [goals_file(a.file)]
            except ValueError as e: sys.exit(str(e))
        elif a.thread: fs = [Path(p).expanduser() for p in tick_paths(goals()["rows"], a.thread)]
        else: sys.exit("give --file (a path or project name) or --thread")
        for f in fs:
            try: print((f"{f}:\n" if len(fs) > 1 else "") + outline(plan_text(f), a.section))
            except (ValueError, OSError) as e: sys.exit(f"{f}: {e}")
        return
    if a.show is not None and not edits and not a.tick:
        if a.file:
            try: fs = [goals_file(a.file)]
            except ValueError as e: sys.exit(str(e))
        elif a.thread: fs = [Path(p).expanduser() for p in tick_paths(goals()["rows"], a.thread)]
        else: sys.exit("give --file (a path or project name) or --thread")
        try: got = [(f, show_rungs(plan_text(f), a.show)) for f in fs]
        except OSError as e: sys.exit(str(e))
        got = [(f, s) for f, s in got if s]
        if not got: sys.exit(f"no rung holds {a.show!r} in " + ", ".join(map(str, fs)))
        for f, s in got: print((f"{f}:\n" if len(fs) > 1 else "") + s)
        return
    if edits and not a.tick:
        if len(edits) > 1: sys.exit("one edit at a time")
        op, val = edits[0]
        if val == "-": val = sys.stdin.read()
        try:
            if a.file: f = goals_file(a.file)
            elif a.thread:
                ps = tick_paths(goals()["rows"], a.thread)
                if len(ps) != 1: sys.exit(f"{len(ps)} goals.md files run in thread {a.thread}: give --file")
                f = Path(ps[0]).expanduser()
            else: sys.exit("give --file (a path or project name) or --thread")
            with changing(f):
                txt = plan_text(f)
                if op == "weighed":
                    if not a.section: sys.exit("--weighed needs --section WORDS")
                    new, line = set_weighed(txt, a.section, val, a.replace)
                elif op == "measure": new, line = set_measure(txt, a.replace, val)
                else:
                    if not a.rung: sys.exit(f"--{op} needs --rung WORDS")
                    new, line = (edit_rung(txt, a.rung, "redate", a.why or "", date=val) if op == "redate" else edit_rung(txt, a.rung, op, val))
                write_plan(f, new)
        except (ValueError, OSError) as e: sys.exit(str(e))
        print(f"{op} in {f}:\n{line.strip()}"); return
    if a.tick:
        if not a.rung: sys.exit("--tick needs --rung WORDS")
        post = next((e for e in jsonl(BOARD) if e.get("id") == a.tick), None)
        if not post: sys.exit(f"post {a.tick} is not on the board: tick with your result post's id (`hive read --thread T -n 3` shows it)")
        if a.file:
            try: paths = [goals_file(a.file)]
            except ValueError as e: sys.exit(str(e))
        else:
            th = str(post.get("thread") or "")
            global NO_GATES; NO_GATES = True
            paths = tick_paths(goals()["rows"], th)
            if not paths: sys.exit(f"no goals.md has a ladder in thread {th}: give --file")
        try:
            f = tick_in(paths, a.rung, a.tick)[0]
            with changing(f): new, line = tick(plan_text(f), a.rung, a.tick); write_plan(f, new)   # read again: another edit may have landed since
        except (ValueError, OSError) as e: sys.exit(str(e))
        print(f"ticked in {f}:\n{line.strip()}")
        if say := twin_say(line, str(post.get("thread") or "")): print(say)
        return
    if a.cont:
        try: sys.path.insert(0, str(CORE)); import focus as _F; _fst = _F.state(); fof = lambda th: _F.focus_of(_fst, th)
        except Exception as e: sys.exit(f"focus store unreadable: {e}")
        miss = {p for p, _, _ in continue_missing(project_goals(), fof)}
        for pg in project_goals():
            lad = pg.get("ladder")
            if not lad or not lad.get("left"): continue
            th = next((x for x in (lad.get("thread"), pg["project"]) if x and fof(x)), None)
            if not th: continue
            print(f"{pg['project']:<22} {th:<16} {fof(th):<16} {'MISSING' if pg['project'] in miss else pg['continue']}")
        sys.exit(1 if miss else 0)
    g = goals()
    if a.rounds is not None:
        ths = [r["thread"] for r in g["rows"] if r["kind"] == "focus" or r.get("ladder")]; res = rounds(jsonl(BOARD), ths, (now() - dt.timedelta(days=a.rounds)).isoformat(timespec="seconds"))
        tot = [sum(v[i] for v in res.values()) for i in range(3)]; n = sum(tot)
        for th, v in res.items(): print(f"{th}: {v[0]} work, {v[1]} wait, {v[2]} silent")
        print(f"all: {tot[0]} of {n} rounds did work ({100 * tot[0] // n if n else 0}%), {tot[1]} wait, {tot[2]} silent, over {a.rounds:g} days"); return
    if a.ladder_threads or a.post == "":
        # bare `--post`: 7 keeper rounds in 24 h put it in their opening batch of checks and lost a turn to argparse's "expected one argument"
        # (cli_errors.py, 2026-11-24); it now prints the round commands to run, posting nothing, so the keeper still picks --model per rung
        seen, out = set(), []   # a thread once: two rows can share one (a focus and a project whose latest thread it is), and two lines were two rounds within seconds
        for r in g["rows"]:
            if r["idle"] and (r["kind"] == "focus" or r.get("ladder") or r.get("needs_ladder")) and r["thread"] not in seen: seen.add(r["thread"]); out.append(r["thread"])
        held, ph = tier_held_of(out), person_held_of(out)
        if a.post == "": print("--post needs a thread; nothing posted. One round per idle ladder (--model opus for a design or a build from a spec):", file=sys.stderr)
        for th in out:
            if th in held: print(f"skipped {th}: its work tier is {held[th]} (`hive tier why {th}`)", file=sys.stderr)
            elif th in ph: print(f"skipped {th}: {ph[th]}", file=sys.stderr)
            else: print(f"hive goals --post {th} --model sonnet" if a.post == "" else th)
        return
    if a.brief or a.post:
        th = a.post or a.brief
        # needs_ladder rows are on --ladder-threads, so their round has to post: x-comment-finder was refused here for four keeper rounds (2026-11-24)
        r = pick_row(g["rows"], th)
        if not r: sys.exit(f"no focus or ladder in thread {th}")
        b = brief(r)
        if not a.post: print(b); return
        if r.get("parked") and not a.force:   # a keeper hand-picking threads posted rounds into a parked ladder every 4 h (fund-rsi, 2026-11-08)
            sys.exit(f"{th} is parked until {r['parked']['until']}: {r['parked']['why'][:120]}\nNo round posted; --force posts one anyway.")
        if r.get("gated_until") and not r.get("rung") and not r.get("ask_more") and not a.force:   # every open rung gated to a later date and today's ask already made: another round could only repeat it (improve-survey, 2026-11-16: keeper rounds at 04:03 and 07:03 after the floor fix)
            sys.exit(f"{th} has no rung before {r['gated_until'] + ('Z' if 'T' in r['gated_until'] else '')} (every open rung carries after:). No round posted; --force posts one anyway.")
        if not a.force and (why := tier_held_of([th]).get(th)):   # the starter would only hold the brief, and the next keeper chase it
            sys.exit(f"{th}: its work tier is {why} (`hive tier why {th}`), so the starter would hold the brief. No round posted; --force posts one anyway.")
        if not a.force and (why := person_held_of([th]).get(th)):
            sys.exit(f"{th}: {why}. No round posted; --force posts one anyway (only once the person has said to go on).")
        if not a.force and (dup := recent_round(th)):
            sys.exit(f"{th}: a round was posted there under 5 min ago ({dup}), so a second would start a second agent on the same brief. No round posted; --force posts one anyway.")
        if not a.force and r.get("rung") and (who := rung_claimed(r, b)):
            sys.exit(f"{th}: `{who}` took this rung within the last few hours and hasn't posted Done: or Blocked: on it, so a round would wake a second agent on it. No round posted; --force posts one anyway.")
        model, _ = no_rung_model(r, b, a.model)
        cmd = ["hive", "post", "--thread", th] + post_model_args(b, model)
        sys.exit(subprocess.run(cmd, input=b, text=True).returncode)
    if a.idle: g["rows"] = [r for r in g["rows"] if r["idle"]]
    print(json.dumps(g, indent=1, default=str) if a.json else render(g))

if __name__ == "__main__": main()
