#!/usr/bin/env python3
"""hive remind: a post into a chat at a time or on a schedule. Use this for any reminder or recurring job; never write a timer or a cron line.
  hive remind at WHEN TEXT [--to NAME] [--thread T]     WHEN: +30m, +2h, +1d, HH:MM (next one), or 2026-11-06T09:00 / "2026-11-06 09:00" (local time)
  hive remind every "M H DOM MON DOW" TEXT [--to NAME] [--thread T]     five-field cron: * , - / lists, ranges, steps; DOW 0-7
  hive remind list [--thread T]     hive remind rm ID     hive remind tick (what the hive-remind timer runs once a minute: posts what is due)
  --if "CMD" [--wait 24h]   (with at or every) post only once the shell check CMD exits 0: a reminder that waits on something outside
                            CMD tests that the thing you will read exists (the result file itself, the first nightly after a patch), not that what comes before it happened
                            (a job's `finished` file, a printer back on line, a key pinned) wakes nobody to say "not yet". At the due time
                            and every 15 min after, CMD runs (20 s cap, in ~); a one-shot posts when it passes, or after --wait (default
                            24h, at most 7d) anyway, saying the check still failed. A schedule skips a firing whose check fails.
                            e.g. hive remind at +30m "read deans3/REVIEW.md" --to a1b2c --if "test -e ~/projects/x/deans3/finished"
  --log PATH                the job's log: when the reminder posts, it says how the log ends ("the job's log ends in an error: ..." or
                            its last line), so a run woken by `! pgrep -f job` sees whether the job finished or died. Without --log, a
                            .log/.out path named in the text or the check that exists is read the same way; a process-gone check with no
                            log found says that it passes the same way for a finished job and a dead one (hive-meta R101e).
The thread defaults to the one that woke you (the asking chat). --to is an agent's own name, or person. An agent must say which (without
it the reminder used to ping the person by mistake); typed by the person, it defaults to person.
The post is made as `remind` into that thread, `@NAME TEXT`, addressed to NAME. Moved here from the arm-remind module so it works on a fresh install."""
import datetime as dt, fcntl, json, os, re, secrets, subprocess, sys
from pathlib import Path

HOME = Path.home()
CORE = Path(__file__).resolve().parent
STATE = HOME / ".hive" / "remind"
MAX_ITEMS = 50
MIN_GAP_MIN = 15          # a schedule can't fire more often than this
MENTION = re.compile(r"(?<![\w.])@([a-z0-9][a-z0-9_-]*)", re.I)
AGENT = re.compile(r"[a-z][0-9a-f]{4,}$")
WARDEN = re.compile(r"w[0-9a-f]{4}$")
# A reminder worded as a check on something outside ("should be done", "check whether X is free") woke its agent to find
# "not yet" 12 of 22 times in the week to 2026-11-22 (10 of 69 for other reminders): creating one without --if gets a hint.
WAITS_ON = re.compile(r"\b(should be (done|free|finished|ready|back)|check (whether|if|that)\b|once (it|the|they|[\w-]+ (is|are|has|have))\b"
                      r"|is (it|.{0,30}) (finished|done|free|back)\b|has .{0,40}(been|finished|pinned|landed)"
                      r"|if .{0,40}(is|are) (free|done|finished|ready|back|up)|(finished|done)[:,;] (start|read|run)"
                      r"|when .{0,30}(finishes|is done|is free|lands))", re.I)


def gate_lint(cmd):
    """goals.gate_lint: a process match in CMD that matches its own bash -c line (hive-meta, 12-05)."""
    try: sys.path.insert(0, str(Path(__file__).resolve().parent)); import goals; return goals.gate_lint(cmd)
    except Exception: return ""


def if_hint(text, cond, by):
    """The nudge printed when an agent sets a reminder that reads like a wait on an outside state but has no --if."""
    if cond or by == "person" or not WAITS_ON.search(text or ""): return ""
    return ("remind: this reads like a wait on something outside; reminders worded so found it not ready about half the time. "
            "If a shell check can tell (a `finished` file, `serialtab lease list | grep -q`, a printer ping), set it again with "
            "--if \"CMD\" so it posts only once that passes (hive remind rm the one above).")


# An agent that starts its own long job (a replay, a lead list) and sets itself a reminder to read it was graded part-done
# on the first run and woke again for the reading: 5 of 35 misses over 48 h to 2026-11-23 (ab5b4, ac009 x4), 16 in the week.
# A background waiter wakes it at the job's end and the run is graded as one (a reaped waiter resumes on the same post).
OWN_JOB = re.compile(r"^\s*(read|check|judge|look at)\b.{0,80}\b(finished|results?|output|replay|run\d*|lead-list|REVIEW|log)\b"
                     r"|\(finished( file)?\)|\bcheck .{0,60} finished\b", re.I)
OWN_JOB_MIN = 180
NOT_OWN = re.compile(r"\bcheck (whether|if)\b|\bthe person\b|\b(released|lease)\b", re.I)  # outside waits: the --if hint's


def own_job_hint(text, to, by, minutes):
    """The nudge printed when an agent reminds itself, within 3 h, to read the result of a job it just started."""
    if by == "person" or to != by or minutes is None or minutes > OWN_JOB_MIN or not OWN_JOB.search(text or "") or NOT_OWN.search(text): return ""
    return ("remind: this reads like a reminder to read your own job's result. Set it at +60m or later with --if and the job's done test "
            "(e.g. --if \"test -e .../finished\") so it wakes you only once the result is there, then hive remind rm the one above. "
            f"If the job ends within {GRACE_MIN:.0f} min, wait in this run instead (`timeout {GRACE_MIN * 60:.0f} sh -c 'until test -e .../finished; "
            "do sleep 30; done'`, run_in_background); a background waiter left idle longer than that after your turn ends is reaped and wakes you just to look.")


# R67's hint reads the reminder's words, so an own-job wait set with --if got none: on 2026-11-26 nine runs set themselves an --if
# reminder on their own CI run, finished file or unit (a884d x6, a11e9, a0f2b, ac395), each was graded part-done, and in 8 of 9
# the run the reminder woke delivered. The check itself says it is the agent's own job; it can be the loop of a background waiter.
IF_JOB = re.compile(r"\bgh (run|api)\b.{0,80}\b(runs?|jobs?)\b|\bgh run (view|watch) \d+|actions/(runs|jobs)|\btest -[efs]\b|\[ -[efs] |\bls\b.{0,80}\bwc -l"
                    r"|\bgrep -\w*q\w*\b.{0,40}\b(finished|done|ALL DONE|ok)\b|\bsystemctl\b.{0,40}\b(is-active|ActiveState)\b"
                    r"|\bcurl\b.{0,80}\|\s*grep -\w*q|\bps -p\b|\bgrep -\w*q\w* ['\"]?rc="
                    # R97: a job's own status file read for any marker, not just finished/done: af5d4's four Sonnet misses of 2026-11-28
                    # 19:06-22:40 each set `grep -q '^TOP_' wt/.../rec/st.txt`, `... | grep -q 'ade bench_strength rc='` or `test A -nt B`
                    # and got no hint; 12 of 24 unmatched --if checks 11-14..11-28 were this shape (a12a5, a5e17, a149b, af5d4, a884d)
                    r"|\bgrep -\w*[qc]\w*\b[^;&]{0,80}(\bwt/|hive-tmp/|\$TMPDIR|/rec/|\.(out|log)\b)|\bgrep\b[^;&]{0,60}\brc="
                    r"|\btest\b[^;&|]{0,120}\s-nt\s|\bpgrep\b|\bgh run list\b"
                    # R85b: of the 71 distinct agent --if checks on the board 11-14..11-29, 17 still got no hint; 6 of those were the
                    # agent's own job: its pids (`! kill -0 N`), its PR's CI (`gh pr checks N`, a732a x2), `grep -l` on its logs (a75c0),
                    # its run's progress file (ae232 11-29) and `ls DIR/*.json` for its outputs (a12a5)
                    r"|\bkill -0\b|\bgh pr checks\b|\bstatusCheckRollup\b|\bgrep -\w*l\w*\b[^;&]{0,80}\.(out|log)\b|\bprogress\.(txt|log|json)\b|\bls\b[^;&|]{0,120}/\*\.\w+", re.I)
IF_NOT_JOB = re.compile(r"\b(hive|h4) (read|search)\b|board\.jsonl|\bprinter\b|\blease\b|\bserialtab\b|\bgh (pr (?!checks\b|view\b[^;&|]*statusCheckRollup)|release)\b|\bping\b", re.I)  # others' posts, a print, a bench


# R90: it keyed on --wait, which is the give-up time, not the job's length: from 16:15 to 01:20 on 2026-11-26 a12a5 set 12 such
# reminders to first check in 10-90 min with --wait 6h-48h, and only the one with --wait 3h got the hint (that run then waited in-run).
# The minutes to the first check say how long the agent expects the job to take; over 3 h a reminder is the right tool.
# R99b (hive-meta, 2026-12-02): 13 --if misses 11-29..12-02 after R99, every one an Opus run; in 6 the hint showed and the run ended on
# the reminder anyway (a884d x3, a8cbf, ade46, a4eb9) and in 2 more the agent's own `| head -1` hid it (a732a). A hint wasn't enough,
# so an own-job check due within the hour is refused (stderr, one line, so `2>&1 | head -1` shows it); from an hour on it stays a hint.
# The 15-minute trial raised own-job misses to 16/386 (12-17, i0576).
# The idle reaper still uses its own, shorter grace.
REFUSE_MIN = 60
try: GRACE_MIN = json.loads((CORE / "config.json").read_text()).get("done_grace_s", 900) / 60
except Exception: GRACE_MIN = 15


def if_job_refusal(cond, to, by, mins):
    """Why an agent's own-job --if reminder due in under REFUSE_MIN minutes is not set, or "" when it may be."""
    if mins is None or mins >= REFUSE_MIN or not if_job_hint(cond, to, by, mins): return ""
    return (f"not set: this --if check waits on your own job and is first looked at in {mins:.0f} min. If the job ends within {GRACE_MIN:.0f} min, "
            f"wait in this run: `timeout {GRACE_MIN * 60:.0f} sh -c 'until YOUR_CHECK; do sleep 30; done'` with run_in_background wakes you when it passes. "
            f"If it takes longer, set the reminder at +{REFUSE_MIN:.0f}m or later and end your turn on it: a background waiter left idle "
            f"{GRACE_MIN:.0f} min after your turn ends is reaped and wakes you just to look.")


def if_job_hint(cond, to, by, mins=None):
    """The nudge printed when an agent sets itself an --if reminder whose check is the state of its own job (CI run, finished file, unit)."""
    if not cond or by == "person" or to != by or not IF_JOB.search(cond) or IF_NOT_JOB.search(cond): return ""
    if mins is not None and mins > OWN_JOB_MIN: return ""
    return ("remind: this --if reminder waits on your own job (its check reads a CI run, a finished file or a unit), and it wakes you once "
            f"that passes, so you can end your turn on it. A background waiter left idle {GRACE_MIN:.0f} min after your turn ends is reaped and "
            f"wakes you just to look. If the job ends within {GRACE_MIN:.0f} min, a waiter in this run is quicker: "
            f"`timeout {GRACE_MIN * 60:.0f} sh -c 'until YOUR_CHECK; do sleep 30; done'` with run_in_background, then hive remind rm the reminder above.")


# L182 (hive-meta, 2026-12-01): over 11-17..12-01, 51 reminder or lapsed-Waiting: wakes came while the agent's own `heavy` job ran,
# about $127 a week leaving out a12a5's two long runs; 19 of them woke with the job still running. `heavy --notify THREAD` (R39b) posts
# "finished rc N" naming the agent when the job ends, and nothing pointed to it. Read-only: ~/.hive/heavy's slot, quick and first .who/.pid
# files and the w.* tickets of jobs waiting in line.
HEAVY_DIR = HOME / ".hive" / "heavy"


def heavy_running(name, d=None):
    """[(pid, cmd)] of this agent's heavy jobs that are running or waiting in line now; any read error reads as none."""
    d, out = d or HEAVY_DIR, []
    if not name or name == "person": return out
    try:
        for who in sorted(d.glob("*.who")):
            try:
                pid = int((who.with_suffix(".pid")).read_text().split()[0]); os.kill(pid, 0)
                w = who.read_text().split(None, 2)
            except (OSError, ValueError, IndexError, ProcessLookupError, PermissionError): continue
            if w and w[0].lower() == name.lower(): out.append((pid, w[2].strip() if len(w) > 2 else ""))
        for t in sorted([*d.glob("w.*"), *d.glob("gq.*")]):
            try:
                pid = int(t.name.rsplit(".", 1)[1]); os.kill(pid, 0)
                if t.read_text().split("\n", 1)[0].strip().lower() == name.lower(): out.append((pid, "(waiting in line)"))
            except (OSError, ValueError, IndexError, ProcessLookupError, PermissionError): continue
    except OSError: return []
    return out


def heavy_hint(name, thread, d=None, what="reminder"):
    """The nudge printed when an agent sets itself a reminder, or stops on Waiting:, while one of its own heavy jobs runs."""
    jobs = heavy_running(name, d)
    if not jobs: return ""
    pid, cmd = jobs[0]
    return (f"heavy: you have {len(jobs)} `heavy` job(s) running now (pid {pid}: `{' '.join(cmd.split())[:80]}`). A {what} set on a guess at its "
            f"end wakes you early or late; `heavy --notify {thread or 'THREAD'} ...` posts `finished rc N` naming you in the thread when the job ends, "
            f"and that post wakes you then. For this job, a background waiter does the same: `timeout 21600 sh -c 'while kill -0 {pid}; do sleep 30; done'` "
            "with run_in_background. A plain or --first job you start from now on posts that by itself once it runs past 5 min (L182c).")


def woke_thread():
    """As hive's: HIVE_THREAD, else the run record of HIVE_NAME (a warm agent has no HIVE_THREAD)."""
    if (t := os.environ.get("HIVE_THREAD")): return t
    n = os.environ.get("HIVE_NAME", "").lower()
    if not re.fullmatch(r"[a-z0-9_-]+", n): return None
    try: r = json.loads((HOME / "run" / f"{n}.json").read_text())
    except (OSError, ValueError): return None
    return r.get("thread") or r.get("post")


def fail(msg): raise SystemExit("remind: " + msg)


def check_names(*names):
    """Only person or an ordinary agent code can be named. Not rootwarden, warden or a warden code, and not the words that start fresh agents."""
    for n in (x.lower() for x in names):
        own = n == os.environ.get("HIVE_NAME", "").lower() and (HOME / "run" / f"{n}.json").exists()   # a named agent (nightly) may remind itself, as the help says
        if n != "person" and not own and (not AGENT.match(n) or WARDEN.match(n)) or n in ("reviewer", "warden", "rootwarden"):
            fail(f"@{n} can't be named in a reminder (only @person or an agent's own name, never the reviewer)")


THREAD = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:-]{0,100}")
MAX_FAILS = 30
CHECK_EVERY_MIN = 15      # an unmet --if is looked at again this often
CHECK_TIMEOUT_S = 20
WAIT_DEFAULT_H, WAIT_MAX_H = 24, 7 * 24
# i0423 (a3810, 2026-11-22): 15 of the 21 reminder wakes graded nothing or partial in the 7 days to 11-22 were polls of an outside
# condition that had not changed (printer off line, key not pinned, lease held, replay not finished): a whole model run to say "not yet".  # a post that fails this many ticks in a row (a thread hive refuses) is dropped, not retried forever


def mine(it, by, here):
    """The person may touch every reminder; an agent the ones it set and the ones in the thread it is working in (whoever answers "stop it" there)."""
    return by == "person" or it.get("by") == by or (here is not None and it.get("thread") == here)


def parse_when(s, now):
    s = s.strip()
    if m := re.fullmatch(r"\+(\d+)([mhd])", s): return now + dt.timedelta(**{{"m": "minutes", "h": "hours", "d": "days"}[m[2]]: int(m[1])})
    if m := re.fullmatch(r"(\d{1,2}):(\d\d)", s):
        try: t = now.replace(hour=int(m[1]), minute=int(m[2]), second=0, microsecond=0)
        except ValueError: fail(f"can't read the time {s!r}")
        return t if t > now else t + dt.timedelta(days=1)
    try: t = dt.datetime.fromisoformat(s.replace(" ", "T"))
    except ValueError: fail(f"can't read the time {s!r}")
    if t.tzinfo: t = t.astimezone().replace(tzinfo=None)
    if t < now - dt.timedelta(minutes=1): fail(f"{s} is in the past (now is {now:%Y-%m-%d %H:%M})")
    return t


def field(spec, lo, hi):
    out = set()
    for part in spec.split(","):
        rng, _, step = part.partition("/")
        a, b = (lo, hi) if rng == "*" else (map(int, rng.split("-")) if "-" in rng else (int(rng),) * 2)
        if not (lo <= a <= b <= hi) or (step and (not step.isdigit() or int(step) < 1)): raise ValueError(spec)
        out |= set(range(a, b + 1, int(step or 1)))
    return out


def parse_cron(s):
    try:
        f = s.split(); assert len(f) == 5
        mi, h, dom, mon, dow = field(f[0], 0, 59), field(f[1], 0, 23), field(f[2], 1, 31), field(f[3], 1, 12), field(f[4], 0, 7)
    except (ValueError, AssertionError): fail(f"can't read the schedule {s!r} (five fields: minute hour day month weekday)")
    return mi, h, dom, mon, {d % 7 for d in dow}, f[2] != "*", f[4] != "*"


def next_after(cron, t):
    """First minute after t that matches. Like cron: day-of-month and weekday are either/or when both are restricted."""
    mi, h, dom, mon, dow, dom_r, dow_r = parse_cron(cron)
    t = t.replace(second=0, microsecond=0) + dt.timedelta(minutes=1)
    for _ in range(366 * 24 * 60 * 2):
        d_ok, w_ok = t.day in dom, (t.isoweekday() % 7) in dow
        day = (d_ok or w_ok) if dom_r and dow_r else d_ok and w_ok
        if t.month in mon and day and t.hour in h and t.minute in mi: return t
        t += dt.timedelta(minutes=1)
    fail("that schedule never comes up")


def too_often(cron, now):
    t = now
    for _ in range(4):
        n = next_after(cron, t)
        if t is not now and (n - t).total_seconds() < MIN_GAP_MIN * 60: return True
        t = n
    return False


def load(path):
    try: return json.loads(Path(path).read_text())
    except (OSError, ValueError): return []


def save(items, path):
    p = Path(path); p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp"); tmp.write_text(json.dumps(items, indent=1)); tmp.replace(p)


def lock(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    f = open(str(path) + ".lock", "w"); fcntl.flock(f, fcntl.LOCK_EX); return f


def parse_wait(s):
    m = re.fullmatch(r"\+?(\d+)([mhd])", str(s).strip())
    if not m: fail(f"can't read --wait {s!r} (e.g. 6h, 2d)")
    h = int(m[1]) * {"m": 1 / 60, "h": 1, "d": 24}[m[2]]
    if not 0 < h <= WAIT_MAX_H: fail(f"--wait is at most {WAIT_MAX_H // 24}d")
    return h


def check(cmd, run=subprocess.run):
    """True when the --if shell check exits 0. A check that hangs or can't start counts as not met."""
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")}
    env["HIVE_IF"] = cmd   # the text rides in env, not argv: with `bash -c CMD` a `! pgrep -f X` check matched its own shell and never passed (a8f00, 12-02)
    try: return run(["bash", "-c", 'eval "$HIVE_IF"'], cwd=str(HOME), env=env, capture_output=True, timeout=CHECK_TIMEOUT_S, stdin=subprocess.DEVNULL).returncode == 0
    except (subprocess.TimeoutExpired, OSError): return False


def person_facts(text, thread, by):
    """An agent's reminder to the person gets the check its posts get (gotchas.py), when it is set: the agent can still fix the text then,
    and tick posts as `remind`, which nothing checks (122212587446 told the person a time on the clock of the city they had left)."""
    try:
        sys.path.insert(0, str(CORE)); import gotchas
        got = gotchas.check_post(text, thread, [], ("person",), json.loads((CORE / "config.json").read_text()).get("person_gotchas"), by)
    except Exception: return   # the check is an extra: a reminder is never lost to it
    if not got: return
    facts = "\n".join(l for l in got[0].splitlines() if l.startswith(("- [", "  ")))
    if got[1]: fail("not set: it goes to the person, and says something the hive already learned does not work for them:\n" + facts)
    print("remind: set, but it says something the hive already learned does not work for the person:\n" + facts, file=sys.stderr)


def add(kind, when, text, to="person", thread=None, store=None, now=None, by="", cond=None, wait=None, log=None):
    store, now = store or STATE / "reminders.json", now or dt.datetime.now()
    thread = thread or woke_thread() or fail("which thread? add --thread T")
    if not THREAD.fullmatch(thread): fail(f"{thread!r} is not a thread id")
    to = to.lstrip("@").lower(); check_names(to, *MENTION.findall(text))
    if by and by != "person" and to not in ("person", by.lower()): fail(f"an agent's reminder goes to @person or to itself, not @{to}")
    if not text.strip(): fail("no text")
    if to == "person" and by and by != "person": person_facts(text, thread, by)
    if kind == "at": due = parse_when(when, now); cron = None
    else:
        cron = when; due = next_after(cron, now)
        if too_often(cron, now): fail(f"that fires more than once in {MIN_GAP_MIN} minutes")
    with lock(store):
        items = load(store)
        if sum(i.get("by") == by for i in items) >= MAX_ITEMS or len(items) >= 10 * MAX_ITEMS: fail("too many reminders; remove some")
        item = {"id": secrets.token_hex(3), "due": due.isoformat(timespec="minutes"), "cron": cron, "to": to, "thread": thread, "text": text, "by": by}
        if log: item["log"] = log
        if cond:
            item["if"] = cond
            if not cron: item["until"] = (due + dt.timedelta(hours=parse_wait(wait) if wait else WAIT_DEFAULT_H)).isoformat(timespec="minutes")
        elif wait: fail("--wait goes with --if")
        save(items + [item], store)
    return item


# A "process gone" check (`! pgrep -f run.py`) passes the same way when the job finishes and when it dies: 3 of the 11 nothing grades of
# 2026-12-02 were runs woken so that found the job dead, relaunched it and were graded nothing (hive-meta moving.md 10d, R101e). The post
# now says how the job's log ends, so the woken run starts from "it died, rc 1" rather than "it is done".
GONE = re.compile(r"!\s*(pgrep|pidof|kill\s+-0|ps\b|test\s+-[de]\s+/proc/)")
LOGPATH = re.compile(r"(?<![\w/~.-])((?:~|/)[\w./+-]*?\.(?:log|out|err))\b")
DIED = re.compile(r"Traceback \(most recent call last\)|^\w*(Error|Exception)\b.*|\b(rc|exit(ed)?( with)?( code| status)?)[ =:]+-?[1-9]\d*\b"
                  r"|\bKilled\b|\bSegmentation fault\b|\bcore dumped\b|\bout of memory\b|\bOOM\b|\bFATAL\b|\bpanic:|\bAborted\b"
                  r"|\b(401|403) (Unauthorized|Forbidden)\b|\btoken (has )?expired\b|\bterminated\b", re.I | re.M)
TAIL_BYTES = 8192


def find_log(item):
    """The log the reminder names: --log, else the first existing .log/.out/.err path in its check or text. None if none exists."""
    for c in [item.get("log")] + LOGPATH.findall(item.get("if") or "") + LOGPATH.findall(item.get("text") or ""):
        if not c: continue
        p = Path(os.path.expanduser(c)) if c.startswith("~") else Path(c) if c.startswith("/") else HOME / c
        if p.is_file(): return p
    return None


def job_end(item):
    """One line on how the job the reminder waits on ended, or "" when it is not about a job. Read when the post is made, not when set."""
    log, gone = find_log(item), bool(GONE.search(item.get("if") or ""))
    if not log:
        return (" (a process-gone check passes the same way when the job finishes and when it dies; no log was named, so check how it ended"
                " before treating it as done)") if gone and not item.get("gave_up") else ""
    try:
        with open(log, "rb") as f:
            f.seek(0, 2); n = f.tell(); f.seek(max(0, n - TAIL_BYTES)); tail = f.read().decode("utf-8", "replace")
    except OSError: return ""
    lines = [l.strip() for l in tail.splitlines() if l.strip()][-20:]
    where = str(log).replace(str(HOME), "~", 1)
    if not lines: return f" (the job's log {where} is empty)"
    bad = [l for l in lines if DIED.search(l)]
    if bad: return f" (the job looks to have died: its log {where} ends in an error, `{bad[-1][:160]}`)"
    return f" (the job's log {where} ends: `{lines[-1][:160]}`)"


def post_as_remind(item, late=False, run=subprocess.run):
    """Posted as `remind`, never as the person. The setter's own text keeps its mentions; they were checked when set and are checked again now."""
    check_names(item["to"], *MENTION.findall(item["text"]))
    text = (f"@{item['to']} " + item["text"] + (" (this was due earlier; the machine was off or busy)" if late else "")
            + (f" (the check `{item['if']}` still fails; posted because its wait ran out)" if item.get("gave_up") else f" (its check `{item['if']}` now passes)" if item.get("if") else "")
            + job_end(item))
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")}
    r = run([sys.executable, "-I", str(CORE / "hive"), "post", "--as", "remind", "--to", item["to"], "--thread=" + item["thread"]], input=text, text=True, capture_output=True, check=True, env=env, timeout=120)
    first = ((getattr(r, "stdout", "") or "").strip().splitlines() or [""])[0].strip()
    return first if re.fullmatch(r"[0-9a-f]{12}", first) else None


def undelivered(name, pid, starter=None):
    """True while the post pid still waits in the starter's queue for name (pending or held): the agent hasn't been handed it yet.
    2026-12-21 (a65fe): a8917's tier was paused and its 3-hourly heartbeat stacked 27 identical posts in its queue, all to be handed
    over at once on release; a schedule now skips a firing while its last one is still waiting there."""
    if not pid or not AGENT.match(name or ""): return False
    try: st = json.loads((starter or HOME / ".hive" / "starter.json").read_text())
    except (OSError, ValueError): return False
    return any(p.get("id") == pid for k in ("pending", "held") for p in ((st.get(k) or {}).get(name) or []) if isinstance(p, dict))


def tick(store=None, now=None, post=post_as_remind, checker=check, starter=None):
    store, now = store or STATE / "reminders.json", now or dt.datetime.now()
    fired = []
    with lock(store):
        keep = []
        for it in load(store):
            try: due = dt.datetime.fromisoformat(it["due"])
            except (KeyError, TypeError, ValueError): print("remind: dropped an unreadable item", json.dumps(it)[:200], file=sys.stderr); continue
            if due > now: keep.append(it); continue
            late = (now - due).total_seconds() > 1800
            if it["cron"] and undelivered(it["to"], it.get("last_id"), starter):
                keep.append({**it, "due": next_after(it["cron"], now).isoformat(timespec="minutes"), "skipped": it.get("skipped", 0) + 1}); continue  # last firing not handed over yet
            if it.get("if"):
                if checker(it["if"]): it.pop("gave_up", None)
                elif it["cron"]: keep.append({**it, "due": next_after(it["cron"], now).isoformat(timespec="minutes")}); continue  # this firing skipped
                elif now < dt.datetime.fromisoformat(it.get("until") or it["due"]):
                    keep.append({**it, "due": (now + dt.timedelta(minutes=CHECK_EVERY_MIN)).isoformat(timespec="minutes"), "first_due": it.get("first_due", it["due"])}); continue
                else: it = {**it, "gave_up": True}
                if it.get("first_due"): late = False   # held on purpose, not missed
            try: pid = post(it, late)
            except SystemExit as e: print(f"remind: dropped {it.get('id')}: {e}", file=sys.stderr); continue  # a name it may no longer use: retrying won't help
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError, KeyError):
                if it.get("fails", 0) + 1 >= MAX_FAILS: print(f"remind: dropped {it.get('id')} after {MAX_FAILS} failed posts", file=sys.stderr)
                else: keep.append({**it, "fails": it.get("fails", 0) + 1})
                continue  # try again next tick
            fired.append(it["id"]); it.pop("fails", None)
            if isinstance(pid, str): it["last_id"] = pid
            if it["cron"]: keep.append({**it, "due": next_after(it["cron"], now).isoformat(timespec="minutes")})
        save(keep, store)
    return fired


def live_jobs(d=None):
    """Every `heavy --notify` wrapper's live file (~/.hive/heavy/notify/THREAD.NAME.live.PID: start time, family, command, thread), dead ones too."""
    out = []
    for f in sorted(((d or HEAVY_DIR) / "notify").glob("*.live.*")):
        try: lines, mtime, (bk, pid) = f.read_text(errors="replace").split("\n"), f.stat().st_mtime, f.name.rsplit(".live.", 1)
        except (OSError, ValueError): continue
        if "." not in bk or not pid.isdigit(): continue
        thread, name = bk.rsplit(".", 1); lines += [""] * 4
        out.append({"file": f.name, "pid": int(pid), "start": lines[0], "name": name, "thread": lines[3] or thread, "cmd": lines[2] or lines[1], "mtime": mtime})
    return out


def job_alive(j):
    """The wrapper still runs: its pid has the start time the file recorded (a reused pid does not)."""
    try: return Path(f"/proc/{j['pid']}/stat").read_text().rsplit(")", 1)[1].split()[19] == j["start"]
    except (OSError, IndexError): return False


def post_lost(o, run=subprocess.run):
    check_names(o["name"])
    n, cmds = len(o["cmds"]), o["cmds"][:8]
    text = (f"@{o['name']} The machine restarted just after {o['at']}, which stopped {n} `heavy` job{'s' * (n > 1)} of yours, running or waiting in line:\n"
            + "\n".join("- `" + (c.replace("`", "'") or "(command not recorded)") + "`" for c in cmds) + (f"\n- and {n - 8} more" if n > 8 else "")
            + "\n\nNo `finished` notice will come for them, and a reminder that waits for them to finish may never pass. What they wrote is still on disk, "
            "though the last file may be cut short. Restart only what is missing, unless you already have.")
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")}
    run([sys.executable, "-I", str(CORE / "hive"), "post", "--as", "remind", "--to", o["name"], "--thread=" + o["thread"]], input=text, text=True, capture_output=True, check=True, env=env, timeout=120)


def lost_jobs(d=None, store=None, boot=None, now=None, alive=job_alive, post=post_lost, booted=None):
    """Tell agents about heavy jobs a machine restart killed. The wrapper that posts "finished rc N" dies with the job, so an agent that had
    ended its run on Waiting: was never woken: after the hard reset of 2026-12-20 19:32, six agents were waiting on jobs that were gone.
    Each tick keeps the list of wrappers seen alive; the first tick of a new boot posts once per agent and thread about those now gone. A
    leftover file from an earlier SIGKILL was not on the list, so it is never reported; a job that ended before the restart removed its file.
    HIVE_HEAVY_LOST_NOTICE=0 turns it off."""
    if os.environ.get("HIVE_HEAVY_LOST_NOTICE") == "0": return []
    d, store, now = d or HEAVY_DIR, store or STATE / "livejobs.json", now or dt.datetime.now()
    try: boot = boot or Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    except OSError: return []
    if booted is None: booted = next((int(l.split()[1]) for l in Path("/proc/stat").read_text().splitlines() if l.startswith("btime")), now.timestamp())
    st = load(store); st = st if isinstance(st, dict) else {}
    jobs, owed, posted = live_jobs(d), st.get("owed", []), []
    if st.get("boot") and st["boot"] != boot:
        seen, at = {tuple(k) for k in st.get("live", [])}, dt.datetime.fromtimestamp(st["ts"]).strftime("%H:%M")
        groups = {}
        for j in jobs:
            # started between the old boot's last tick and the restart: not on the list, but its file's time says so
            if not alive(j) and ((j["file"], j["start"]) in seen or st["ts"] - 5 <= j["mtime"] < booted):
                o = groups.setdefault((j["name"], j["thread"]), {"name": j["name"], "thread": j["thread"], "at": at, "cmds": [], "files": []})
                o["cmds"].append(j["cmd"]); o["files"].append(j["file"])
        owed = owed + list(groups.values())
    st = {"boot": boot, "ts": now.timestamp(), "live": [[j["file"], j["start"]] for j in jobs if alive(j)], "owed": owed}
    save(st, store)   # before any post: a tick that dies here retries what is owed and finds nothing twice
    for o in owed:
        try: post(o); posted.append((o["name"], o["thread"]))
        except SystemExit as e: print(f"remind: no lost-job notice for {o['name']}: {e}", file=sys.stderr)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
            o["fails"] = o.get("fails", 0) + 1
            if o["fails"] < MAX_FAILS: continue   # next tick
            print(f"remind: gave up on the lost-job notice for {o['name']} in {o['thread']}", file=sys.stderr)
        o["done"] = True
        for f in o["files"]:   # a pid may come back as a live wrapper with the same file name
            j = next((j for j in live_jobs(d) if j["file"] == f), None)
            if j and not alive(j): (d / "notify" / f).unlink(missing_ok=True)
        save({**st, "owed": [x for x in owed if not x.get("done")]}, store)
    if owed: save({**st, "owed": [x for x in owed if not x.get("done")]}, store)
    return posted


def options(a):
    """--to NAME / --thread T (or --to=NAME) are read before the words, right after WHEN (`at 13:00 --to me TEXT`: else the flags were text and the
    reminder went to the person), and at the very end only, so text that says "--to" mid-sentence stays text; -- ends them."""
    opts = {}
    def take(i):
        f, eq, v = a[i].partition("=")
        if f not in ("--to", "--thread", "--if", "--wait", "--log"): return False
        if not eq:
            if i + 1 >= len(a): fail(f"{f} needs a value")
            v = a.pop(i + 1)
        opts[f] = v; a.pop(i); return True
    while a and take(0): pass
    if a and a[0] == "--": a.pop(0); return a, opts
    if a[:1] in (["at"], ["every"]):  # the text starts after WHEN, two words for "at 2026-11-06 09:00"
        i = 3 if a[0] == "at" and len(a) > 3 and re.fullmatch(r"\d{4}-\d\d-\d\d", a[1]) and re.fullmatch(r"\d\d:\d\d", a[2]) else 2
        while len(a) > i and take(i): pass
    # the last word is a flag only in the --to=NAME form; a value with "=" in it (`--if "grep -q rc= log"`) is still the value of the
    # flag before it, else every flag became text and the reminder went to the person (a12a5 2026-11-24)
    tail = lambda: take(len(a) - 1) if "=" in a[-1] and a[-1].partition("=")[0] in ("--to", "--thread", "--if", "--wait", "--log") else take(len(a) - 2)
    while len(a) >= 2 and tail(): pass
    return a, opts


def main(argv):
    a, opts = options(list(argv)); to, thread = opts.get("--to", "person"), opts.get("--thread")
    cond, wait = opts.get("--if"), opts.get("--wait")
    if cond is not None and not cond.strip(): fail("--if needs a shell check")
    if cond is not None and os.environ.get("HIVE_REMIND_NO_IF"): fail("--if can't be set from inside the sandbox (its check runs outside it)")
    by = os.environ.get("HIVE_NAME") or "person"
    if a[:1] in (["at"], ["every"]) and len(a) >= 3:
        if "--to" not in opts and AGENT.fullmatch(by.lower()): fail(f"not set: say who it is for: --to {by.lower()} wakes you, --to person reaches the person. Put it right after the time and send it again")
        when, rest = a[1], a[2:]
        if a[0] == "at" and len(rest) > 1 and re.fullmatch(r"\d\d:\d\d", rest[0]) and re.fullmatch(r"\d{4}-\d\d-\d\d", when): when, rest = f"{when} {rest[0]}", rest[1:]
        if a[0] == "at" and cond and by != "person":
            try: t0 = dt.datetime.now(); m0 = (parse_when(when, t0) - t0).total_seconds() / 60
            except SystemExit: m0 = None  # add() says what is wrong with the time
            if why := if_job_refusal(cond, to.lstrip("@").lower(), by.lower(), m0): fail(why)
        it = add(a[0], when, " ".join(rest), to, thread, by=by, cond=cond, wait=wait, log=opts.get("--log")); print(it["id"], "next", it["due"], "in", it["thread"], (f"once `{cond}` passes" + (f", or at {it['until']} anyway " if it.get("until") else " ")) if cond else "", "(stop it: hive remind rm " + it["id"] + ")")
        try: mins = (dt.datetime.fromisoformat(it["due"]) - dt.datetime.now(dt.datetime.fromisoformat(it["due"]).tzinfo)).total_seconds() / 60 if a[0] == "at" else None
        except (ValueError, TypeError): mins = None
        # on stdout, after the id line and naming the id: agents often run `hive remind ... 2>&1 | tail -1` or `2>/dev/null`, which hid it
        # on stderr (ae232's own-job wait of 2026-11-29 05:36; 14 of 115 --if reminders set 11-26..11-29 did one of the two)
        if (h := (not cond and own_job_hint(it["text"], it["to"], by.lower(), mins)) or if_job_hint(cond, it["to"], by.lower(), mins)): print(f"{h} (this reminder: {it['id']})", flush=True)
        elif not os.environ.get("HIVE_REMIND_NO_IF") and (h := if_hint(it["text"], cond, by)): print(h, file=sys.stderr)  # the sandbox can't set --if
        if cond and (h := gate_lint(cond)): print(f"remind: this --if never changes its answer: {h} (this reminder: {it['id']}; hive remind rm it and set it again)", flush=True)
        if by != "person" and it["to"] == by.lower() and (h := heavy_hint(by.lower(), it["thread"])): print(f"{h} (this reminder: {it['id']})", flush=True)
    elif a[:1] == ["list"]:
        here = woke_thread() if by != "person" else None
        items = [it for it in load(STATE / "reminders.json") if mine(it, by, here) and (not thread or it["thread"] == thread)]
        for it in items: print(it["id"], it["due"], it["cron"] or "once", "@" + it["to"], it["thread"], it["text"][:60] + (f"  [if {it['if'][:50]}]" if it.get("if") else ""))
        if not items: print("no reminders" + (f" in {thread}" if thread else ""))
    elif a[:1] == ["rm"] and len(a) == 2:
        with lock(STATE / "reminders.json"):
            items = load(STATE / "reminders.json"); here = woke_thread() if by != "person" else None
            keep = [i for i in items if i["id"] != a[1] or not mine(i, by, here)]
            if len(keep) == len(items): fail(f"no reminder {a[1]} of yours or in this thread (see: hive remind list)")
            save(keep, STATE / "reminders.json")
        print("removed", a[1])
    elif a[:1] == ["tick"]:
        try: lost_jobs()
        except Exception as e: print(f"remind: lost_jobs: {e!r}", file=sys.stderr)   # never costs a reminder
        tick()
    else: return print(__doc__) or 2
    return 0


if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
