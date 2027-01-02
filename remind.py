#!/usr/bin/env python3
"""hive remind: a post into a chat at a time or on a schedule. Use this for any reminder or recurring job; never write a timer or a cron line.
  hive remind at WHEN TEXT [--to NAME] [--thread T]     WHEN: +30m, +2h, +1d, HH:MM (next one), or 2026-11-06T09:00 / "2026-11-06 09:00" (local time)
  hive remind every "M H DOM MON DOW" TEXT [--to NAME] [--thread T]     five-field cron: * , - / lists, ranges, steps; DOW 0-7
  hive remind list [--thread T]     hive remind rm ID     hive remind tick (what the hive-remind timer runs once a minute, or the starter where there is no timer: posts what is due)
  --if "CMD" [--wait 24h]   (with at or every) post only once the shell check CMD exits 0: a reminder that waits on something outside
                            CMD tests that the thing you will read exists (the result file itself, the first nightly after a patch), not that what comes before it happened
                            (a job's `finished` file, a printer back on line, a key pinned) wakes nobody to say "not yet". At the due time
                            and every 15 min after, CMD runs (20 s cap, in ~); a one-shot posts when it passes, or after --wait (default
                            24h, at most 7d) anyway, saying the check still failed. A schedule skips a firing whose check fails.
                            Set for yourself at +N (up to 12h) on your own job (a file, a CI run, a unit, a commit going live), CMD runs every 2 min from when you
                            set it, and the reminder posts once it has passed twice, before its time too. If it passes when set, it keeps its time.
                            While a reminder you set for yourself this way waits, your `heavy` jobs then running in its thread don't wake you one
                            by one: the notice of one that ends well comes with the reminder (hive remind each ID: woken by each again).
                            e.g. hive remind at +30m "read deans3/REVIEW.md" --to a1b2c --if "test -e ~/projects/x/deans3/finished"
                            Not for merging your own PR when GitHub's checks are green: projects/hive-meta/land_pr.py does that with no run,
                            where the Hive has it, and such a reminder is refused with the command to use (hive-meta R117).
  --log PATH                the job's log: when the reminder posts, it says how the log ends ("the job's log ends in an error: ..." or
                            its last line), so a run woken by `! pgrep -f job` sees whether the job finished or died. Without --log, a
                            .log/.out path named in the text or the check that exists is read the same way; a process-gone check with no
                            log found says that it passes the same way for a finished job and a dead one (hive-meta R101e).
The thread defaults to the one that woke you (the asking chat). --to is an agent's own name, or person. An agent must say which (without
it the reminder used to ping the person by mistake); typed by the person, it defaults to person.
The post is made as `remind` into that thread, `@NAME TEXT`, addressed to NAME. Moved here from the arm-remind module so it works on a fresh install."""
import datetime as dt, fcntl, json, os, re, secrets, shutil, subprocess, sys
from pathlib import Path

HOME = Path.home()
CORE = Path(__file__).resolve().parent
sys.path.insert(0, str(CORE))
from durable import Busy, copy_of, load_json, locked, save_json  # noqa: E402
STATE = HOME / ".hive" / "remind"
BOARD = HOME / "board.jsonl"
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
                     r"|\bread \S*(?:\.done|/(?:finished|done))\b"   # R132j: a855a's 18 waits of 12-30..12-31, "read rs/new86/q.done (8x rc 0), ship", got no hint
                     r"|\(finished( file)?\)|\bcheck .{0,60} finished\b", re.I)
OWN_JOB_MIN = 180
NOT_OWN = re.compile(r"\bcheck (whether|if)\b|\bthe person\b|\b(released|lease)\b", re.I)  # outside waits: the --if hint's


def own_job_hint(text, to, by, minutes):
    """The nudge printed when an agent reminds itself, within 3 h, to read the result of a job it just started."""
    if by == "person" or to != by or minutes is None or minutes > OWN_JOB_MIN or not OWN_JOB.search(text or "") or NOT_OWN.search(text): return ""
    return ("remind: this reads like a reminder to read your own job's result. Set it at +60m or later with --if and the job's done test "
            "(e.g. --if \"test -e .../finished\") so it wakes you when the result is there, before that time too, then hive remind rm the one above. "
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
    return (f"not set: this --if check waits on your own job and is due in {mins:.0f} min. If the job ends within {GRACE_MIN:.0f} min, "
            f"wait in this run: `timeout {GRACE_MIN * 60:.0f} sh -c 'until YOUR_CHECK; do sleep 30; done'` with run_in_background wakes you when it passes. "
            f"If it takes longer, set the reminder at +{REFUSE_MIN:.0f}m or later and end your turn on it (it wakes you when the check passes, before that time too): a background waiter left idle "
            f"{GRACE_MIN:.0f} min after your turn ends is reaped and wakes you just to look.")


def if_job_hint(cond, to, by, mins=None):
    """The nudge printed when an agent sets itself an --if reminder whose check is the state of its own job (CI run, finished file, unit)."""
    if not cond or by == "person" or to != by or not IF_JOB.search(cond) or IF_NOT_JOB.search(cond): return ""
    if mins is not None and mins > OWN_JOB_MIN: return ""
    return ("remind: this --if reminder waits on your own job (its check reads a CI run, a finished file or a unit), and it wakes you once "
            f"that passes, so you can end your turn on it. A background waiter left idle {GRACE_MIN:.0f} min after your turn ends is reaped and "
            f"wakes you just to look. If the job ends within {GRACE_MIN:.0f} min, a waiter in this run is quicker: "
            f"`timeout {GRACE_MIN * 60:.0f} sh -c 'until YOUR_CHECK; do sleep 30; done'` with run_in_background, then hive remind rm the reminder above.")


# R117 (hive-meta, 2026-12-25): an agent that set itself a reminder on its own PR's checks was woken only to press merge, or to push a fix and
# wait again. land_pr.py (R116b) merges on green by itself and wakes the agent only when something is wrong, and nothing pointed to it here.
PR_READ = re.compile(r"\bgh\b[^;&|\n]{0,40}\bpr (?:checks|view)\b|\bstatusCheckRollup\b|\bcheck-(?:runs|suites)\b", re.I)
PR_DONE = re.compile(r"\bMERGED\b|\bmergedAt\b|--json[ =]state\b", re.I)   # waits for the merge itself: what to do after it
_OK = r"(?:green|pass(?:es|ed)?|succeed(?:s|ed)?)\b"; _MERGE = r"\b(?:(?:squash-)?merge|land)\b(?! (?:request|conflict|commit|base))"
LAND_ASK = re.compile(rf"\b{_OK}.{{0,120}}?{_MERGE}|{_MERGE}.{{0,120}}?\b{_OK}|\b(?:finished|ended|result)\b.{{0,60}}?{_MERGE}", re.I | re.S)
LAND_READ = re.compile(rf"\b(?:read|look at|compare|count)\b.*?{_MERGE}", re.I | re.S)   # it has to judge something before the merge: that needs a run
LAND_OTHER = re.compile(r"\b(?:ask|tell|get|for|until|when) @?[\w-]+ (?:to |has |have )?(?:squash-)?merge[sd]?\b|\bby hand\b|\b(?:don't|do not|not|never) merge\b", re.I)
LAND_PR = HOME / "projects" / "hive-meta" / "land_pr.py"


def pr_check(cond):
    """CMD, with the text of the small scripts it runs: agents put their `gh pr checks` in a file (a45c6-ci.sh, adc45-ci.sh)."""
    out = [cond or ""]
    for w in re.findall(r"[~$/][^\s;|&\"'()<>]*\.sh\b", cond or "")[:3]:
        try:
            f = Path(os.path.expandvars(os.path.expanduser(w)))
            if f.is_file() and f.stat().st_size < 20000: out.append(f.read_text(errors="replace"))
        except (OSError, ValueError): continue
    return "\n".join(out)


def reads_pr(cond):
    """Whether this --if check reads the state of a PR's checks (and not whether the PR is merged)."""
    c = pr_check(cond); return bool(PR_READ.search(c)) and not PR_DONE.search(c)


def land_case(cond, text, to, by):
    """(PR number, OWNER/REPO), either "" when not found, for an agent's own reminder to merge a PR once its checks are green; else None."""
    if by == "person" or to != by or not reads_pr(cond) or not LAND_ASK.search(text or "") or LAND_OTHER.search(text) or LAND_READ.search(text): return None
    c = pr_check(cond)
    n = re.search(r"\bpr (?:checks|view) (\d+)", c) or re.search(r"\bPR #?(\d+)", text) or re.search(r"#(\d+)", text)
    r = re.search(r"(?:-R|--repo)[ =]['\"]?([\w.-]+/[\w.-]+)", c) or re.search(r"\brepos/([\w.-]+/[\w.-]+)/", c)
    return (n[1] if n else "", r[1] if r else "")


def land_refusal(cond, text, to, by, thread):
    """Why a merge-on-green reminder is not set, with the command that does the job, or "" when it may be."""
    if not LAND_PR.exists() or (case := land_case(cond, text, to, by)) is None: return ""
    n, repo = case[0] or "N", case[1] or "OWNER/REPO"
    return (f"not set: nobody has to wake up to merge PR {n}. Run `python3 -I ~/projects/hive-meta/land_pr.py {n} --repo {repo} --thread {thread or 'THREAD'} --name {by} --detach` "
            f"and end with `Waiting: land-pr merges PR {n}`: it merges when every check is green and wakes you if one goes red. (A draft needs `gh pr ready` first.) "
            f"If you have work after the merge, set this reminder again with --if \"gh pr view {n} -R {repo} --json state -q .state | grep -q MERGED\". "
            "Several PRs: one land_pr.py each. If you have to merge it yourself, say `by hand` and why in the reminder's text.")


# R134b (hive-meta, 2026-12-31): the same wake for a change that goes live by a local merge. Of 498 reminders since 12-25
# 27 mostly read a results file and then pressed the merge. A hint, not a refusal: many go on with other work after it.
LOCAL_GO = re.compile(r"\b(?:ship|land|commit|merge)\b(?! (?:request|conflict|base))", re.I)
LOCAL_TEST = re.compile(r"\brc 0\b|\bapprove[ds]?\b|\btests?\b.{0,60}?\b(?:pass(?:ed|es)?|green|ok)\b|\bpass(?:ed|es)?\b.{0,60}?\btests?\b|\b(?:all|every part|they) pass(?:ed|es)?\b", re.I | re.S)
LOCAL_OTHER = re.compile(r"\bPRs? #?\d|\bpull request|\bland_(?:page|dash|pr|local)\b|\.(?:patch|diff)\b", re.I)   # these have a way in of their own

def local_hint(text, cond, to, by):
    """A line for an agent's own reminder to put a tested change live by hand, or ""."""
    if by == "person" or to != by or not LAND_PR.with_name("land_local.py").exists() or reads_pr(cond): return ""
    if not LOCAL_GO.search(text or "") or not LOCAL_TEST.search(text) or LOCAL_OTHER.search(text) or LAND_OTHER.search(text): return ""
    return ("remind: if this only reads test results and then puts your commit live in one of our own repos, nobody has to wake up for it: `python3 -I ~/projects/hive-meta/land_local.py COMMIT --repo ~/modules/X "
            f"--thread T --name {by} --done RESULTS=N --detach` does it, waits for the approval where code is locked, and wakes you only if something is wrong (-h). Then you can go on with the next thing now")


# R117c (hive-meta, 2026-12-25): the same wait with no reminder. 18 of 58 runs in two days that ended `Waiting:` on a PR's checks sat behind a background
# watcher or nothing (projects/hive-meta/pr_waits.py). hive post asks before it posts: with --end the run is over at the post, so a hint after it is never read.
WAIT_PR = re.compile(r"[\s*_]*Waiting\s*:\s*(?:(?:on|for)\s+)?(?:the\s+)?(?:GitHub\b|CI\b)[^.;,\n]{0,60}?\b(?:PRs?|pull requests?)\s+#?(\d+)([^.;\n]*)", re.I)
WAIT_ALSO = re.compile(r"\band\b(?!\s+(?:PR\b|pull request|#?\d))", re.I)   # it waits on something else too, which may have to be read before the merge

WAIT_HOLD = re.compile(r"\bask(?:ing)? for (?:a |the )?review\b|\breview request\b|\b(?:is|are|still) (?:reading|reviewing)\b|\b(?:awaiting|waits? (?:on|for)) (?:a |the |its )?review\b", re.I)   # not free to merge yet

def wait_refusal(text, by, thread):
    """Why a post that ends the run waiting on a PR's checks is not posted, with the command that merges it, or "" when it may be."""
    lines = (text or "").strip().splitlines(); line = lines[-1] if lines else ""; m = WAIT_PR.match(line)
    if not m or not LAND_PR.exists() or WAIT_ALSO.search(m[2]) or re.search(r"\bland[-_ ]?pr\b", line, re.I) or LAND_OTHER.search(line) or WAIT_HOLD.search(text): return ""
    n = m[1]
    if any((HOME / ".hive" / "land-pr").glob(f"*-{n}.log")): return ""   # handed over already
    r = re.search(rf"github\.com/([\w.-]+/[\w.-]+)/pull/{n}\b", text); repo = r[1] if r else "OWNER/REPO"
    return (f"hive post: nothing posted. The last line waits on GitHub's checks for PR {n}, and nobody has to wake up to merge it. Run `python3 -I ~/projects/hive-meta/land_pr.py {n} --repo {repo} "
            f"--thread {thread or 'THREAD'} --name {by} --detach`, then post again ending `Waiting: land-pr merges PR {n}`: it merges when every check is green and wakes you if one goes red. "
            f"If you have work after the merge, set hive remind with --if \"gh pr view {n} -R {repo} --json state -q .state | grep -q MERGED\". Several PRs: one land_pr.py each. "
            "If it isn't yours to merge, needs a review, or you have to look at something first, post again with --as-written.")


# R134c (hive-meta, 2027-01-01): and for a change that goes live by a local merge. From 12-29 to 01-01, 8 of the 15 missed runs that had one waiting were
# one agent's, which ended nearly every run "Waiting: reminder X, when I read the test results and put the fix in" and did nothing in between.
WAIT_TEST = re.compile(r"\btests?\b|\breview(?:er(?:'s)?)?\b|\bapproval\b|\bverdict\b|\bsecond reader\b", re.I)
WAIT_GO = re.compile(r"(?:\b(?:I(?:'ll| will)?|then|and)|,) (?:then )?(?:put (?:it|them|this|(?:the|both|my) [\w -]{1,40}?) (?:in\b(?! the (?:thread|post|notes|report))|live\b)|(?:land|ship|commit|merge) (?:it|them|this|both|the \w+)\b|(?:apply(?: it)?,? (?:[\w ]{1,20} )?and )?commit\b(?! to))"
                     r"|\bthen (?:it|they|both) go(?:es)? live\b|\bwhen it(?:'s| is) live\b", re.I)
WAIT_ELSE = re.compile(r"^\W*Waiting\W+(?:for )?[`@\w]+ to [a-z]|\bdash\b|\bgate\b|\brestart\b|\b(?:chat|page|browser|pen) tests?\b|\bland[-_ ]?(?:page|dash|pr|local)\b|\bPRs?\b|pull request|GitHub|\bCI\b|(?<!\w)#\d{2,}|\byes or no\b|\bpatch\b|@person\b", re.I)   # the dash and GitHub have a way in of their own

def wait_local(text, by, thread):
    """Why a post that ends the run waiting only for a local change's tests or approval is not posted, or "" when it may be."""
    lines = (text or "").strip().splitlines(); line = lines[-1] if lines else ""
    if not re.match(r"[\s*_]*Waiting\s*:", line) or not LAND_PR.with_name("land_local.py").exists() or not WAIT_TEST.search(line) or not WAIT_GO.search(line): return ""
    if WAIT_ELSE.search(line) or LAND_OTHER.search(line) or str(thread).startswith("dash") or re.search(r"\bdash\b", text): return ""
    return ("hive post: nothing posted. The last line waits for tests or an approval and then puts your change live, and nobody has to wake up for that. Commit it in a worktree and run "
            f"`python3 -I ~/projects/hive-meta/land_local.py COMMIT --repo ~/modules/X --thread {thread or 'THREAD'} --name {by} --done RESULTS=N --detach` (RESULTS: the file with a `PART rc 0` line for each of N test parts). "
            "It waits for the approval where code is locked, puts it live, says so in the thread, and wakes you only if something is wrong. Cancel your own reminder for it (`hive remind cancel ID`). "
            "Then take your next piece of work now, or post again ending `Waiting: land-local puts COMMIT live`. If you have to look at something yourself first, post again with --as-written.")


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
# R132j (hive-meta, 2026-12-31): of a855a's 18 waits on a render at a guessed time, 10 woke it before the last file was in and 8 after, idle 126 min
# in all; 50 file-test --if reminders of December posted a middle 12 min after the file was written, 15 of them over 15 min. The time an agent sets
# for its own job is a guess, so the check is looked at from the start. Two passes running, for a file half written or a gap between two jobs.
OWN_EVERY_MIN, OWN_EARLY_MAX_H = 2, 12
# R132l: land_local.py's "is live" wakes nobody, so the next step after a landing hangs on a test that the commit is in. a855a's 2bbf558 (01-01)
# went live 03:29Z, and its reminder still kept the guessed 03:52Z. Only a look at a repo on this machine: no fetch every 2 min.
LANDED = re.compile(r"\bgit\b[^;&|\n]*\bmerge-base\b[^;&|\n]*--is-ancestor\b|\bgit\b[^;&|\n]*\bbranch\b[^;&|\n]*--contains\b")
REMOTE = re.compile(r"\b(?:fetch|pull|remote\s+update|ls-remote|gh|curl|ssh)\b")
CHECK_TIMEOUT_S = 20
CHECK_MEMORY = "1G"   # one check's own limit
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
    """The saved list. A damaged file used to read as none, and the next save wrote that over it: every reminder was gone. Now its copy is used."""
    v, how = load_json(path, [], lambda v: isinstance(v, (list, dict)), missing_from_copy=True)
    if how == "unread": raise OSError(f"{path} can't be read just now")   # an empty list here would be saved over it
    if how == "lost": print(f"remind: {path} is damaged and has no whole copy; what it held is in {path}.bad", file=sys.stderr)
    return v


def save(items, path):
    save_json(path, items)


def lock(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    return locked(str(path) + ".lock")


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
    try: code = run([*own_scope(), "bash", "-c", 'eval "$HIVE_IF"'], cwd=str(HOME), env=env, capture_output=True, timeout=CHECK_TIMEOUT_S, stdin=subprocess.DEVNULL).returncode
    except (subprocess.TimeoutExpired, OSError): return False
    if code in (137, -9): print(f"remind: this check was killed, likely over its {CHECK_MEMORY} of memory: {cmd[:200]}", file=sys.stderr)
    return code == 0


def own_scope(limit=CHECK_TIMEOUT_S + 10):
    """The words that run a check or a post in a cgroup of its own, so its memory isn't the tick's: one that read the whole board (351 MB) got
    hive-remind.service (200 MB) killed with every due reminder unposted (12-30), and one `hive post` can need 217 MB. limit: seconds, or None. Empty where there is no systemd user manager."""
    run = os.environ.get("XDG_RUNTIME_DIR")   # no guessing /run/user/UID: systemd-run can't reach the bus without the variable, and the post was lost
    if not (run and os.path.exists(f"{run}/systemd/private") and shutil.which("systemd-run")): return []
    return ["systemd-run", "--user", "--scope", "--collect", "--quiet", "-p", f"MemoryMax={CHECK_MEMORY}", "-p", "MemorySwapMax=0",
            *(["-p", f"RuntimeMaxSec={limit}"] if limit else []), "--"]   # RuntimeMaxSec: what a timed-out check started ends too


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


def add(kind, when, text, to="person", thread=None, store=None, now=None, by="", cond=None, wait=None, log=None, d=None, checker=None):
    d = d or (Path(store).parent / "heavy" if store else HEAVY_DIR)   # another store (a test's) never touches the live markers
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
    item["holds"] = 0
    try:   # a check that passes already waits for no job (it only guards the time): the reminder comes at its time, and the jobs' notices as ever
        own = kind == "at" and when.strip().startswith("+") and due <= now + dt.timedelta(hours=OWN_EARLY_MAX_H) and bool(if_job_hint(cond, to, by.lower()) or cond and to == by.lower() and LANDED.search(cond) and not REMOTE.search(cond))
        if (own or held_by(item, d)) and not (checker or check)(cond):
            with lock(store):
                items = load(store)
                if me := next((i for i in items if i.get("id") == item["id"]), None):
                    if own: me["own"] = item["own"] = True; me["early"] = (now + dt.timedelta(minutes=OWN_EVERY_MIN)).isoformat(timespec="minutes"); save(items, store)
                    item["holds"] = hold_jobs(item, d)   # not saved: only for what is printed
    except Exception as e: print(f"remind: hold_jobs: {e!r}", file=sys.stderr)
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


# A job's rc-0 notice waits for the reminder that waits for the whole set (hive-meta Moving ladder, openjobs.md, 2026-12-24): in 12-17..12-24, 33 runs were
# woken by "finished rc 0" although the agent's last post said a reminder would wake it when all of it was in; 13 were graded missed ("15 of 24 done, waiting").
# So a one-shot --if reminder an agent sets for itself leaves BK.hold.ID beside the live files of its `heavy` jobs in that thread: when to stop holding, then
# the thread, "PID START" of each job and of the script that starts them one after another. heavy writes the notice of a marked job that ended rc 0 to BK.held.ID instead of
# posting it (a failure still posts at once), and tick looks at the reminder's check right then, so the last job to end wakes the agent within a minute. The
# reminder's post carries the held lines. Nothing marked still runs and the check fails HOLD_STRANDED_S later: the lines are posted by themselves, naming the
# agent. A marker whose reminder is gone is cleared, its lines posted. HIVE_HEAVY_NOTIFY_REMIND=0 turns it off.
HOLD_STRANDED_S = 1200


def proc_start(pid):
    try: return Path(f"/proc/{int(pid)}/stat").read_text().rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError, ValueError): return ""


def job_parent(pid):
    """(pid, start) of the script that started this job, or None: not init, a service manager or the agent itself, which outlive the set."""
    try:
        pp = int(Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[1])
        comm = os.path.basename(os.readlink(f"/proc/{pp}/exe"))   # not comm: a script started as ./sweep.sh has its own name there
    except (OSError, IndexError, ValueError): return None
    return (pp, proc_start(pp)) if pp > 1 and re.fullmatch(r"(ba|da|z)?sh|python[\d.]*|make", comm) else None


def held_by(item, d=None, alive=None):
    """This agent's live jobs in the reminder's thread, which it may wait for."""
    if os.environ.get("HIVE_HEAVY_NOTIFY_REMIND") == "0" or not item.get("if") or item.get("cron") or not item.get("until"): return []
    if not AGENT.match(item["to"]) or item["to"] != (item.get("by") or "").lower(): return []
    return [j for j in live_jobs(d) if ".live." in j["file"] and j["name"].lower() == item["to"] and j["thread"] == item["thread"] and (alive or job_alive)(j)]


def hold_jobs(item, d=None, alive=None, parent=job_parent):
    """Mark those jobs; how many. Any trouble marks none: their notices then come as before."""
    n, marks = 0, {}
    for j in held_by(item, d, alive):
        m = marks.setdefault(j["file"].rsplit(".live.", 1)[0], []); n += 1
        m.append(f"{j['pid']} {j['start']}"); pp = parent(j["pid"])
        if pp and f"{pp[0]} {pp[1]}" not in m: m.append(f"{pp[0]} {pp[1]}")
    until = int(dt.datetime.fromisoformat(item["until"]).timestamp())
    for bk, m in marks.items():
        f = (d or HEAVY_DIR) / "notify" / f"{bk}.hold.{item['id']}"; t = f.with_name(f".{f.name}.tmp")
        t.write_text("\n".join([str(until), "thread " + item["thread"], *m]) + "\n"); t.replace(f)
    return n


def hold_files(rid, d=None):
    nd = (d or HEAVY_DIR) / "notify"
    return sorted(nd.glob(f"*.hold.{rid}")), sorted(nd.glob(f"*.held.{rid}"))


def held_lines(rid, d=None):
    out = []
    for f in hold_files(rid, d)[1]:
        try: out += notices(f)
        except OSError: continue
    return out


def notices(f): return [l.strip() for l in f.read_text(errors="replace").splitlines() if l.strip() and not l.startswith("thread ")]   # heavy writes "thread T" before each


def ended(rid, d=None):
    """How many of the jobs marked for this reminder ended fine so far. `heavy` writes the notice for one reminder only; the markers of others that wait for the same job get a line "ended PID"."""
    n = len(held_lines(rid, d))
    for f in hold_files(rid, d)[0]:
        try: n += sum(l.startswith("ended ") for l in f.read_text(errors="replace").splitlines())
        except OSError: continue
    return n


def also_held(rid, d=None):
    """Other reminders whose markers name a job this one's do."""
    marks = hold_files(rid, d)[0]; job = lambda f: {l for l in f.read_text(errors="replace").splitlines()[2:] if l[:1].isdigit()}
    try: return sorted({g.name.rsplit(".", 1)[1] for f in marks for g in f.parent.glob(f.name.rsplit(".hold.", 1)[0] + ".hold.*") if g != f and job(g) & job(f)})
    except OSError: return []


def release(rid, d=None):
    """Stop holding for this reminder: (lines held, the files they are in now). The marker goes first: a job that ends meanwhile sees it gone and posts by
    itself. The files stay, as BK.taken.ID, until settle(files, True) says the lines were told; a tick killed before that leaves them for the next (untake).
    Only under the store's lock, so a BK.taken.ID seen by a tick is nobody's."""
    lines, files = [], []
    for f in hold_files(rid, d)[0]: f.unlink(missing_ok=True)
    for f in hold_files(rid, d)[1]:   # listed after the markers went, or a file made in between is missed
        t = f.with_name(f.name.replace(".held.", ".taken."))
        try: f.rename(t); lines += notices(t); files.append(t)
        except OSError: continue
    return lines, files


def settle(files, told):
    """The lines were told: their files go. Not told: they go back to BK.held.ID, with any line a job added there meanwhile."""
    for t in files:
        if told: t.unlink(missing_ok=True); continue
        f = t.with_name(t.name.replace(".taken.", ".held."))
        try:
            if f.exists():
                with open(f, "a") as o: o.write(t.read_text(errors="replace"))
                t.unlink()
            else: t.rename(f)
        except OSError: continue


def touch_held(rid, d=None):
    """HELD_MAX_H counts from the first try to post the lines, not from the job's end: a line can wait days for its reminder."""
    for f in hold_files(rid, d)[1]:
        try: os.utime(f)
        except OSError: continue


def untake(d=None): settle(list(((d or HEAVY_DIR) / "notify").glob("*.taken.*")), False)


def held_text(lines):
    ls = [re.sub(r"^heavy: ", "", l) for l in lines]
    return "\n".join("- " + l for l in ls[:20]) + (f"\n- and {len(ls) - 20} more" if len(ls) > 20 else "")


def stranded(rid, d=None, now=None):
    """Every marked job and its script has ended, and the last one did so HOLD_STRANDED_S ago: nothing of the agent's is still working toward the check."""
    marks, held = hold_files(rid, d)
    if not ended(rid, d): return False   # the notice itself may be with another reminder that holds the same job
    try:
        if any(proc_start(l.split()[0]) == l.split()[1] for f in marks for l in f.read_text().splitlines()[1:] if len(l.split()) == 2): return False
        return (now or dt.datetime.now()).timestamp() - max(f.stat().st_mtime for f in held + marks) >= HOLD_STRANDED_S
    except OSError: return False


def post_released(name, thread, lines, why, run=subprocess.run):
    check_names(name)
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")}
    once([sys.executable, "-I", str(CORE / "hive"), "post", "--as", "remind", "--to", name, "--thread=" + thread], (f"@{name} These `heavy` jobs of yours finished; {why}\n{held_text(lines)}" if lines else f"@{name} Your `heavy` jobs here have ended; {why}"), env, run)


def sweep_holds(ids, d=None, post=post_released):
    """Markers and held lines of a reminder that is no longer in the list (removed, dropped, or lost with a damaged file)."""
    marks = [f for g in ("*.hold.*", "*.held.*") for f in ((d or HEAVY_DIR) / "notify").glob(g) if not f.name.startswith(".")]
    for rid, bk in {(f.name.rsplit(".", 1)[1], re.split(r"\.(?:hold|held)\.", f.name)[0]) for f in marks}:
        if rid in ids: continue
        (thread, _, name), old = bk.rpartition("."), False
        if hold_files(rid, d)[0]: touch_held(rid, d)   # the marker is still there: this is the first try
        for f in sum(hold_files(rid, d), []):
            try: thread = next((l[7:] for l in f.read_text(errors="replace").splitlines() if l.startswith("thread ")), thread); old = dt.datetime.now().timestamp() - f.stat().st_mtime > HELD_MAX_H * 3600   # the file name has _ for . and :
            except OSError: continue
        lines, files = release(rid, d)
        if lines and thread:
            try: post(name, thread, lines, "the reminder that held their notices is gone.")
            except SystemExit as e: print(f"remind: held notices for {name} not posted: {e}", file=sys.stderr)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
                if not old: settle(files, False); continue   # the next tick tries again, for HELD_MAX_H at most
        settle(files, True)


def post_as_remind(item, late=False, run=subprocess.run):
    """Posted as `remind`, never as the person. The setter's own text keeps its mentions; they were checked when set and are checked again now."""
    check_names(item["to"], *MENTION.findall(item["text"]))
    text = (f"@{item['to']} " + item["text"] + (" (this was due earlier; the machine was off or busy)" if late else "")
            + (f" (the check `{item['if']}` still fails; posted because its wait ran out)" if item.get("gave_up") else f" (its check `{item['if']}` now passes)" if item.get("if") else "")
            + ("" if not item.get("failed") else f" (none could be posted since the one due {z(item['failed']).replace('T', ' ')})" if item["cron"] else f" (it was due {z(item['failed']).replace('T', ' ')}; posting it failed until now)")
            + job_end(item) + (f"\n\nWhile this waited, these jobs of yours finished with no error:\n{held_text(item['held'])}" if item.get("held") else ""))
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")}
    r = once([sys.executable, "-I", str(CORE / "hive"), "post", "--as", "remind", "--to", item["to"], "--thread=" + item["thread"]], text, env, run)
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


def missed(it, due, now, sent=False):
    """{n, first, last}: the times of this schedule that passed unsent since the post the agent is still to be handed. sent: `due` itself is posted now."""
    was = {} if sent else it.get("missed") or {}
    n, first, last = was.get("n", 0), was.get("first"), was.get("last")
    t = next_after(it["cron"], due) if sent else due
    while t <= now and n < 1000:
        last = t.isoformat(timespec="minutes"); first = first or last; n += 1; t = next_after(it["cron"], t)
    return {"n": n, "first": first, "last": last} if n else None


def missed_note(ids, store=None):
    """For the message that wakes an agent with these posts. A fresh Hive's hourly count (2026-12-31) was held at a usage stop from 2 am; the 7 am
    firing, the one that owed the person a summary, was skipped and nothing would have told the agent."""
    out = ""
    for it in load(store or STATE / "reminders.json"):
        m = it.get("missed") if it.get("cron") and it.get("last_id") in ids else None
        if not m: continue
        a, b = (dt.datetime.fromisoformat(m[k]).strftime("%a %H:%M") for k in ("first", "last"))
        out += (f" The repeating reminder in post {it['last_id']} came due {m['n']} more time{'s' if m['n'] > 1 else ''} before you could be woken "
                f"({a if m['n'] == 1 else a + ' to ' + b}, this machine's clock), and nothing was sent for {'those' if m['n'] > 1 else 'that'}. Do its routine part once, now. "
                "If it asks for something at one of the times that passed, such as a summary, do that now too and say it is late and which times were missed.")
    return out


def look(it, now, d):
    """(when it is due, the item as this tick sees it)."""
    due = dt.datetime.fromisoformat(it["due"])
    if it.get("if") and not it.get("cron") and (n := ended(it["id"], d)) > it.get("held_n", 0):   # a held job just ended: look now
        due = min(due, now); it = {**it, "held_n": n, "first_due": it.get("first_due", it["due"]), "due": due.isoformat(timespec="minutes")}
    elif it.get("early") and due > now and dt.datetime.fromisoformat(it["early"]) <= now:   # its own job's check, before its time
        due = now; it = {**it, "peek": True, "first_due": it.get("first_due", it["due"]), "due": now.isoformat(timespec="minutes")}
    return due, it


def asked(it): return it.get("id"), it["due"], it["if"], it.get("held_n")


def run_checks(items, now, checker, starter, d):
    """What the --if checks of the due reminders say. Run before the lock is taken: one may take CHECK_TIMEOUT_S, and every `hive remind` waited it out."""
    out = {}
    for it in items:
        try: due, it = look(it, now, d)
        except (KeyError, TypeError, ValueError): continue
        if due <= now and it.get("if") and not (it.get("cron") and undelivered(it.get("to"), it.get("last_id"), starter)): out[asked(it)] = checker(it["if"])
    return out


def board_end():
    try: return BOARD.stat().st_size
    except OSError: return 0


def tick(store=None, now=None, post=post_as_remind, checker=check, starter=None, d=None, post_free=post_released):
    d = d or (Path(store).parent / "heavy" if store else HEAVY_DIR)
    store, now = store or STATE / "reminders.json", now or dt.datetime.now()
    fired, says = [], run_checks(load(store), now, checker, starter, d)
    onward = lambda it: {**{k: v for k, v in it.items() if k != "try_at"}, "due": next_after(it["cron"], now).isoformat(timespec="minutes")}
    with lock(store):
        untake(d); keep, items = [], load(store)
        before = json.dumps(items)
        for i, it in enumerate(items):
            was = it
            try: due, it = look(it, now, d)
            except (KeyError, TypeError, ValueError): print("remind: dropped an unreadable item", json.dumps(it)[:200], file=sys.stderr); continue
            if due > now: keep.append(it); continue
            late = (now - due).total_seconds() > 1800
            if it["cron"] and undelivered(it["to"], it.get("last_id"), starter):
                keep.append({**onward(it), "skipped": it.get("skipped", 0) + 1, "missed": missed(it, due, now)}); continue  # last firing not handed over yet
            if it.get("if"):
                if asked(it) not in says: keep.append(was); continue   # set, or a job of it ended, while the checks ran: the next tick looks
                if it.pop("peek", None) and not (says[asked(it)] and was.get("passed")):
                    ok = says[asked(it)]; keep.append({**{k: v for k, v in was.items() if k != "passed"}, **({"passed": True} if ok else {}), "early": (now + dt.timedelta(minutes=0 if ok else OWN_EVERY_MIN)).isoformat(timespec="minutes")}); continue
                it = {k: v for k, v in it.items() if k not in ("early", "passed")}
                if says[asked(it)]: it.pop("gave_up", None)
                elif it["cron"]: keep.append(onward(it)); continue  # this firing skipped
                elif now < dt.datetime.fromisoformat(it.get("until") or it["due"]):
                    keep.append({**it, "due": (now + dt.timedelta(minutes=OWN_EVERY_MIN if it.get("own") else CHECK_EVERY_MIN)).isoformat(timespec="minutes"), "first_due": it.get("first_due", it["due"])})
                    if stranded(it["id"], d, now):
                        lines, files = release(it["id"], d) if held_lines(it["id"], d) else ([], [])
                        try: post_free(it["to"], it["thread"], lines, f"nothing you had running here is left, and the check of your reminder {it['id']} (`{it['if'][:200]}`) still fails, so look at it."); settle(files, True); release(it["id"], d)
                        except (SystemExit, subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError): settle(files, False)
                    continue
                else: it = {**it, "gave_up": True}
                if it.get("first_due"): late = False   # held on purpose, not missed
            held, files = release(it["id"], d) if it.get("if") and not it.get("cron") else ([], [])
            if held: it = {**it, "held": held}
            told = True
            try:
                pid = posted(it["try_at"], f"@{it['to']} {it['text']}", it["thread"], "remind") if "try_at" in it else False
                if pid: told = not held or bool(posted(it["try_at"], held_text(held), it["thread"], "remind"))   # an earlier try was killed right after its post; not told: sweep_holds posts them
                else:
                    it.setdefault("try_at", board_end())   # saved first, so the tick after a kill knows where to look
                    save(keep + [{k: v for k, v in it.items() if k != "held"}] + items[i + 1:], store); pid = post(it, late)
            except SystemExit as e: print(f"remind: dropped {it.get('id')}: {e}", file=sys.stderr); continue  # a name it may no longer use: retrying won't help
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError, KeyError):
                back = {**{k: v for k, v in it.items() if k != "held"}, "fails": it.get("fails", 0) + 1}
                if back["fails"] >= MAX_FAILS:   # never dropped: one that repeats goes on to its next date, any other is tried once an hour
                    back["failed"] = it.get("failed") or it.get("first_due") or it["due"]
                    back = {**onward(back), "fails": 0} if it["cron"] else {**back, "due": (now + dt.timedelta(hours=1)).isoformat(timespec="minutes")}
                    print(f"remind: {it.get('id')} could not be posted {MAX_FAILS} times or more; next try {back['due']}", file=sys.stderr)
                keep.append(back); settle(files, False); touch_held(it["id"], d)
                continue  # try again next tick
            fired.append(it["id"]); settle(files, told); it = {k: v for k, v in it.items() if k not in ("fails", "failed", "try_at", "missed")}
            if isinstance(pid, str): it["last_id"] = pid
            if it["cron"] and (m := missed(it, due, now, sent=True)): it["missed"] = m   # the machine was off through some of its times
            if it["cron"]: keep.append(onward(it))
            save(keep + items[i + 1:], store)   # after each post: a tick killed later in the list doesn't send the first ones again
        if json.dumps(keep) != before or not copy_of(store).exists(): save(keep, store)
        try: sweep_holds({i.get("id") for i in keep}, d, post_free)
        except Exception as e: print(f"remind: sweep_holds: {e!r}", file=sys.stderr)
    return fired


def live_jobs(d=None):
    """Every `heavy --notify` wrapper's live file (~/.hive/heavy/notify/THREAD.NAME.live.PID: start time, family, command, thread, tool call), dead ones too."""
    out = []
    nd = (d or HEAVY_DIR) / "notify"
    for f in sorted(f for k in ("live", "dead", "ending") for f in nd.glob(f"*.{k}.*")):   # .dead.: a sibling job found the wrapper gone (bsib in heavy); .ending.: its notice is on its way
        try: lines, mtime, (bk, pid) = f.read_text(errors="replace").split("\n"), f.stat().st_mtime, re.split(r"\.(?:live|dead|ending)\.(?=\d+$)", f.name)
        except (OSError, ValueError): continue
        if "." not in bk or not pid.isdigit(): continue
        thread, name = bk.rsplit(".", 1); lines += [""] * 5; c = lines[4].split()
        out.append({"file": f"{bk}.live.{pid}", "pid": int(pid), "start": lines[0], "name": name, "thread": lines[3] or thread, "cmd": lines[2] or lines[1], "mtime": mtime,
                    "shell": c[:2] if len(c) == 4 else [], "run": c[2:] if len(c) == 4 else []})
    return out


def job_alive(j):
    """The wrapper still runs: its pid has the start time the file recorded (a reused pid does not)."""
    return pid_alive(j["pid"], j["start"])


def pid_alive(pid, start):
    try: st = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    except (OSError, IndexError): return False
    return st[19] == start and st[0] not in "ZX"


def post_lost(o, run=subprocess.run):
    check_names(o["name"])
    n, cmds = len(o["cmds"]), o["cmds"][:8]
    at = o["at"] + (f" on {o['day']}" if o.get("day") not in (None, f"{dt.date.today()}") else "")   # one that couldn't be posted for hours may come a day late
    head = (f"Something killed the process that tells you when a `heavy` job of yours ends, after {at}. It was watching {n} job{'s' * (n > 1)}:" if o.get("killed") else
            f"The machine restarted just after {at}, which stopped {n} job{'s' * (n > 1)} of yours, running or waiting in line:")
    text = (f"@{o['name']} {head}\n"
            + "\n".join("- `" + (c.replace("`", "'") or "(command not recorded)") + "`" for c in cmds) + (f"\n- and {n - 8} more" if n > 8 else "")
            + ("\n\nThe job itself may have died with it or may still be running, so look first." if o.get("killed") else "")
            + "\n\nNo `finished` notice will come for them, and a reminder that waits for them to finish may never pass. What they wrote is still on disk, "
            "though the last file may be cut short. Restart only what is missing, unless you already have.")
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")}
    once([sys.executable, "-I", str(CORE / "hive"), "post", "--as", "remind", "--to", o["name"], "--thread=" + o["thread"]], text, env, run)


def end_noticed(j):
    """The job's own end notice is on the board since it started: its wrapper posted it and was killed before it took its file away
    (12-24..12-31: 19 or more of 47 "Something killed" notices came a minute after the job's own notice, hive-meta)."""
    return bool(j.get("cmd")) and bool(posted(0, f"heavy: `{j['cmd']}`\nfinished rc", j["thread"], j["name"], since=j["mtime"] - 5))


def own_units(run=subprocess.run, d=None):
    """{unit: {"cmd", "env"}} of the systemd-run services now running and timers still to fire. None: not known, or the machine is shutting down
    (its units are being stopped one by one then, so the list of the minute before is the true one)."""
    d = d or Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}") / "systemd" / "transient"
    def ctl(*a): return run(["systemctl", *a], capture_output=True, text=True, timeout=10).stdout
    try:
        names = sorted(f.name for k in ("service", "timer") for f in d.glob(f"*.{k}"))
        if "stopping" in (ctl("is-system-running").strip(), ctl("--user", "is-system-running").strip()): return None
        if not names: return {}
        on = {}
        for b in ctl("--user", "show", "-p", "Id,ActiveState,SubState", "--", *names).split("\n\n"):
            p = dict(l.split("=", 1) for l in b.splitlines() if "=" in l); on[p.get("Id")] = (p.get("ActiveState"), p.get("SubState"))
        if not any(n in on for n in names): return None
    except (OSError, subprocess.SubprocessError): return None
    out = {}
    for n in names:
        if on.get(n, ("",))[0] not in ("active", "activating", "reloading") or n.endswith(".timer") and on[n][1] == "elapsed": continue
        try: text = (d / n).read_text(errors="replace") + ((d / (n[:-6] + ".service")).read_text(errors="replace") if n.endswith(".timer") else "")
        except OSError: continue
        env = {k: v for k, v in re.findall(r'^Environment="?(HIVE_NAME|HIVE_AGENT|HIVE_THREAD)=([^"\s]+)', text, re.M)}   # these three only: others may hold a key
        cmd = " ".join(a or b for a, b in re.findall(r'"((?:[^"\\]|\\.)*)"|(\S+)', "".join(re.findall(r"^ExecStart=[:@!+-]*([^\s:@!+-].*)$", text, re.M)[:1])))
        out[n] = {"cmd": re.sub(r"(?i)((?:token|key|secret|password)\w*[= ])[^\s$]+", r"\1...", cmd.replace("\n", " "))[:600], "env": env}
    return out


def unit_owner(name, u, items=(), last=None):
    """(agent, thread) of a unit: what it was started with, its command's --name and --thread, an agent's code at the start of its name, the reminder
    that waits on it, then a code in its command. The thread, when nothing says, is the one that agent posted in last. None: nobody can be told."""
    env, cmd = u.get("env") or {}, u.get("cmd") or ""; stem = name.rsplit(".", 1)[0]
    arg = lambda k: (re.search(rf"(?:^|\s)--{k}[ =](\S+)", cmd) or ["", ""])[1]
    code = lambda t: (re.search(r"(?<![0-9A-Za-z])a[0-9a-f]{4}(?![0-9A-Za-z])", t) or [""])[0]
    it = next((i for i in items if re.search(rf"(?<![\w-]){re.escape(stem)}(?![\w-])", f"{i.get('if') or ''} {i.get('text') or ''}")), {})
    who = next((w for w in (env.get("HIVE_NAME"), env.get("HIVE_AGENT"), arg("name"), code(stem), it.get("to"), code(cmd)) if w and AGENT.match(w)), "")
    thread = env.get("HIVE_THREAD") or arg("thread") or (it.get("thread") if it.get("to") == who else "") or (who and (last or last_thread)(who))
    return (who, thread) if who and thread else None


def last_thread(who):
    """The thread `who` last posted in, from the board's last 20 MB."""
    try:
        with BOARD.open("rb") as f: f.seek(0, 2); f.seek(max(0, f.tell() - 20_000_000)); rows = f.read().splitlines()
    except OSError: return ""
    for r in reversed(rows):
        if who.encode() not in r: continue
        try: r = json.loads(r)
        except ValueError: continue
        if r.get("from") == who and r.get("thread"): return r["thread"]
    return ""


def lost_units(was, units, groups, at, day, items=None, last=None):
    """Add the units of before the restart that aren't back to the notices in `groups`, one post an agent where it has one already."""
    items = load(STATE / "reminders.json") if items is None else items
    for n, u in sorted(was.items()):
        if n in (units or {}) or n.endswith(".service") and n[:-8] + ".timer" in was: continue
        own = unit_owner(n, u, items, last)
        if not own: print(f"remind: the restart stopped {n}, and nothing says whose it is: {(u.get('cmd') or '')[:120]}", file=sys.stderr); continue
        o = next((o for o in groups.values() if o["name"] == own[0]), None) or groups.setdefault(own, {"name": own[0], "thread": own[1], "at": at, "day": day, "killed": False, "cmds": [], "files": []})
        o["cmds"].append(f"{n}: {(u.get('cmd') or '')[:140]}" + (" (a timer that had not fired yet)" if n.endswith(".timer") else ""))


def merges_again(was, run=subprocess.run):
    """Start the merges again that the restart cut off (projects/hive-meta/land_back.py); their units, which need no notice."""
    f = LAND_PR.with_name("land_back.py")
    if not f.exists(): return set()
    try: r = run([sys.executable, "-I", str(f), "again", str(was["ts"]), *was["of"]], capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.SubprocessError) as e: print(f"remind: {f.name}: {e}", file=sys.stderr); return set()
    if r.stderr.strip(): print(r.stderr.strip()[-600:], file=sys.stderr)
    return {f"{n}.service" for n in r.stdout.split()}


def lost_jobs(d=None, store=None, boot=None, now=None, alive=job_alive, post=post_lost, booted=None, there=pid_alive, noticed=end_noticed, units=None, again=None):
    """Tell agents about heavy jobs a machine restart killed. The wrapper that posts "finished rc N" dies with the job, so an agent that had
    ended its run on Waiting: was never woken: after the hard reset of 2026-12-20 19:32, six agents were waiting on jobs that were gone.
    Each tick keeps the list of wrappers seen alive; the first tick of a new boot posts once per agent and thread about those now gone. A
    leftover file from an earlier SIGKILL was not on the list, so it is never reported; a job that ended before the restart removed its file.
    With no restart, a wrapper that was killed (its file is there, its process isn't) is told the same way: nobody else would say so.
    Unless its tool call went with it and the agent's run goes on: the agent stopped the call, or it hit its time limit, and Claude Code said so
    in the run (most of the 42 notices of 12-24..12-27, each sent to an agent that knew). Such a job waits one tick ("run" in its owed row): the run still there
    then has been told, and one that ended in between gets the notice.
    `units` (own_units): the background units agents started with systemd-run, which a restart wipes with their timers. Their owners are told in the
    same post (hive-meta, 2027-01-01: 13 were running, 4 of them merges on their way, and nothing would have said they were gone).
    `again` (merges_again) first starts the merges among them that can go on by themselves: nobody is woken for those.
    HIVE_HEAVY_LOST_NOTICE=0 turns it off."""
    if os.environ.get("HIVE_HEAVY_LOST_NOTICE") == "0": return []
    d, store, now = d or HEAVY_DIR, store or STATE / "livejobs.json", now or dt.datetime.now()
    try: boot = boot or Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    except OSError: return []
    if booted is None: booted = next((int(l.split()[1]) for l in Path("/proc/stat").read_text().splitlines() if l.startswith("btime")), now.timestamp())
    st = load(store); st = st if isinstance(st, dict) else {}
    jobs, owed, posted, nd = live_jobs(d), st.get("owed", []), [], d / "notify"
    up = [j for j in jobs if alive(j)]   # asked once: a wrapper that dies while this tick runs is on the list for the next
    on_disk = lambda f: [p for p in (nd / f, *(nd / f.replace(".live.", k) for k in (".dead.", ".ending."))) if p.exists()]
    if st.get("boot"):
        seen, at, killed = {tuple(k) for k in st.get("live", [])}, dt.datetime.fromtimestamp(st["ts"]).strftime("%H:%M"), st["boot"] == boot
        day = dt.datetime.fromtimestamp(st["ts"]).strftime("%Y-%m-%d")
        incall = set(st.get("incall", []))   # its tool call was still open at the last tick; a shell that ended before that says nothing about the job
        told, groups = {f for o in owed for f in o["files"]}, {}
        for j in jobs:
            # started after the last tick (before the restart, when there was one): not on the list, but its file's time says so
            if j["file"] in told or j in up or not ((j["file"], j["start"]) in seen or st["ts"] - 5 <= j["mtime"] and (killed or j["mtime"] < booted)): continue
            if not on_disk(j["file"]): continue   # it ended by itself since live_jobs looked: a wrapper removes its file before it exits
            if noticed(j):   # the agent has the job's own notice already
                for p in on_disk(j["file"]): p.unlink(missing_ok=True)
                continue
            # started since that tick: its call was open less than a minute ago, when the wrapper wrote it down
            open_ = j["file"] in incall or j["shell"] and (j["file"], j["start"]) not in seen
            run = j["run"] if killed and open_ and not there(*j["shell"]) and there(*j["run"]) else []
            o = groups.setdefault((j["name"], j["thread"], *run), {**({"run": run} if run else {}), "name": j["name"], "thread": j["thread"], "at": at, "day": day, "killed": killed, "cmds": [], "files": []})
            o["cmds"].append(j["cmd"]); o["files"].append(j["file"])
        was = st.get("units") or {}   # its own boot and time: the first ticks after a restart may not get the list yet
        if units is not None and was.get("boot") not in (None, boot):
            t = dt.datetime.fromtimestamp(was["ts"]); back = again(was) if again else set(); lost_units({n: u for n, u in was["of"].items() if n not in back}, units, groups, f"{t:%H:%M}", f"{t:%Y-%m-%d}")
        owed = owed + list(groups.values())
    st = {"boot": boot, "units": {"boot": boot, "ts": now.timestamp(), "of": units} if units is not None else st.get("units") or {}, "ts": now.timestamp(), "live": [[j["file"], j["start"]] for j in up], "incall": [j["file"] for j in up if j["shell"] and there(*j["shell"])], "owed": owed}
    save(st, store)   # before any post: a tick that dies here retries what is owed and finds nothing twice
    for o in owed:
        if o.get("run") and not o.get("waited"): o["waited"] = True; continue
        if o.get("next", 0) > now.timestamp(): continue
        try:
            if o.get("run") and there(*o["run"]): print(f"remind: no lost-job notice for {o['name']}: its run goes on and saw the call end: {o['cmds'][0][:80]}", file=sys.stderr)
            else: o.pop("run", None); post(o); posted.append((o["name"], o["thread"]))
        except SystemExit as e: print(f"remind: no lost-job notice for {o['name']}: {e}", file=sys.stderr)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
            o["fails"] = o.get("fails", 0) + 1
            if o["fails"] >= MAX_FAILS:   # never dropped: tried once an hour from here on, as a reminder is
                o["next"] = (now + dt.timedelta(hours=1)).timestamp()
                print(f"remind: the lost-job notice for {o['name']} in {o['thread']} could not be posted {MAX_FAILS} times or more; next try in an hour", file=sys.stderr)
            continue   # next tick, or the hour above
        o["done"] = True
        for f in o["files"]:   # a pid may come back as a live wrapper with the same file name
            j = next((j for j in live_jobs(d) if j["file"] == f), None)
            if j and not alive(j):
                for p in on_disk(f): p.unlink(missing_ok=True)
        save({**st, "owed": [x for x in owed if not x.get("done")]}, store)
    if owed: save({**st, "owed": [x for x in owed if not x.get("done")]}, store)
    kept = {f for o in owed if not o.get("done") for f in o["files"]}
    for j in jobs:   # a .dead. or .ending. file nobody is owed a word about
        if j not in up and j["file"] not in kept:
            for k in (".dead.", ".ending."): (nd / j["file"].replace(".live.", k)).unlink(missing_ok=True)
    return posted + held_notices(nd, now, alive)


HELD_MIN, HELD_MAX_H = 40, 72   # a held notice is posted by 30 min (HIVE_HEAVY_NOTIFY_BATCH_CAP_S in heavy); one older than 3 days is no news

def held_notices(nd, now, alive=job_alive, post=None):
    """Post the end notices `heavy` held for a batch (BK.done) when nothing is left to post them: no job of the batch is live and the process
    that waits to post them is gone, as after a machine restart (core/test_faults.py case 28c: the agent never heard). BK.owed is the other
    half: the lines are posted, but not yet with the agent's name. Claimed by rename to BK.done.PID, as post_held in heavy does, so one poster wins."""
    out, live = [], {j["file"].rsplit(".live.", 1)[0] for j in live_jobs(nd.parent) if alive(j)}
    def dead(pid):
        """No poster has this pid: nothing does, or after a restart some other program (or the file was cut short and names none)."""
        try: return not (pid.isdigit() and re.search(rb"heavy|remind", Path(f"/proc/{pid}/cmdline").read_bytes()))
        except OSError: return True
    groups = {}
    for f in nd.glob("*.*"):
        if (m := re.fullmatch(r"(.+\..+)\.(done|owed)(?:\.(\d+))?", f.name)) and (not m[3] or dead(m[3])): groups.setdefault(m[1], []).append((m[2], f))
    for bk, fs in sorted(groups.items()):
        try:
            lock = nd / f"{bk}.loop"
            if bk in live or lock.exists() and not dead(lock.read_text().strip()): continue
            if not dt.timedelta(minutes=HELD_MIN) <= now - dt.datetime.fromtimestamp(max(f.stat().st_mtime for _, f in fs)) <= dt.timedelta(hours=HELD_MAX_H): continue
            thread, name = bk.rsplit(".", 1); mine = nd / f"{bk}.done.{os.getpid()}"; lines = []; since = min(f.stat().st_mtime for _, f in fs) - 5
            for kind, f in fs:
                os.replace(f, mine)
                if kind == "done": lines += [l for l in mine.read_text(errors="replace").splitlines() if l.strip()]
                mine.write_text("\n".join(lines) + "\n")   # every line claimed so far, so a kill here leaves them for the next tick
        except (OSError, ValueError): continue   # its own process took it first
        if lines and all(k == "done" for k, _ in fs):   # a poster killed after its post was written: what is on the board is not sent again (case 28f)
            lines = [l for l in lines if not posted(0, l, thread, name, since=since)]
            if not lines: mine.unlink(missing_ok=True); continue
        text = "\n".join(lines) or "heavy: the last job of this batch has ended; the notices above are all of it."
        try: (post or post_held)(thread, name, text); out.append((name, thread)); mine.unlink(missing_ok=True)
        except (SystemExit, subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as e:
            print(f"remind: a held notice for {name} in {thread} was not posted: {e}", file=sys.stderr)
            os.replace(mine, nd / f"{bk}.{'done' if lines else 'owed'}")   # tried again in HELD_MIN: its age is counted from now
    return out


def post_held(thread, name, text):
    """As `heavy` posts it: from the agent itself, naming it, which wakes it when it isn't running."""
    who = "" if name in ("anon", "?") else name
    env = {k: v for k, v in os.environ.items() if k not in ("HIVE_NAME", "HIVE_THREAD")} | ({"HIVE_NAME": who} if who else {})
    once([sys.executable, "-I", str(CORE / "hive"), "post", "--thread=" + thread], text + (f" @{who}" if who else ""), env)


def posted(offset, text, thread="", who="", since=None):
    """The id of (else False) a post by who in thread with every line of text was written to the board after byte `offset`: hive post can write it and still
    fail. Another agent's job can end with the very same line, so the sender and the thread count too. With `since` (epoch seconds) the board's
    last 2 MB are read and only posts from that time on count: for a caller that knows when, not where."""
    want = [l.strip() for l in text.splitlines() if l.strip()]
    try:
        with BOARD.open("rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - 2_000_000) if since is not None else min(offset, f.tell()) if offset <= f.tell() else max(0, f.tell() - 200_000)); rows = f.read().splitlines()
    except OSError: return False
    for r in rows:
        try: r = json.loads(r); t = str(r.get("text", ""))
        except (ValueError, AttributeError): continue
        if thread and r.get("thread") != thread or who and r.get("from") != who: continue
        if since is not None:
            try:
                if dt.datetime.fromisoformat(str(r.get("at"))).timestamp() < since: continue
            except (ValueError, TypeError): continue
        if want and all(l in t for l in want): return r.get("id") or True
    return False


def once(cmd, text, env, run=subprocess.run):
    """Run an `hive post`; one that fails after its post reached the board counts as sent, so it isn't sent again."""
    at = BOARD.stat().st_size if BOARD.exists() else 0
    try: return run([*own_scope(None), *cmd], input=text, text=True, capture_output=True, check=True, env=env, timeout=120)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        thread = next((x[9:] for x in cmd if x.startswith("--thread=")), "")
        if not posted(at, text, thread, cmd[cmd.index("--as") + 1] if "--as" in cmd else env.get("HIVE_NAME", "")): raise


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


# Two newcomers in a row were told "I'll remind you at 8:31 pm" on a Hive with no hive-remind timer (installed with --no-service), and nothing came
# (everyday E466). Each tick now leaves a stamp. The starter, which any Hive that can answer has running, ticks when the stamp gets old
# (remind_beat there), and a reminder set while nobody ticks says so, so the agent doesn't promise it.
QUIET_S = 300        # nothing ticked for this long: say so
TAKE_OVER_S = 150    # the timer comes round every 60 to 75 s, so the starter leaves it two rounds
OWN_BEAT_S = 50      # once the starter is the one that ticks, it does so each minute


def ticked(d=None):
    """(seconds since the last tick, who made it), or (None, "") when there never was one."""
    d = d or STATE; now = dt.datetime.now().timestamp()
    for f in (d / "ticked", d / "livejobs.json"):   # the second is from before the stamp: every tick writes it, so a Hive just updated isn't told its timer is off
        try: at = f.stat().st_mtime; by = f.read_text().strip() if f.name == "ticked" else "timer"
        except OSError: continue
        return (now - at if now - at > -60 else float("inf")), by   # a stamp from the future (the clock was set back) says nothing
    return None, ""


def tick_due(d=None):
    """Whether the starter should tick now: the timer hasn't for a while, or the starter has stood in for it since."""
    age, by = ticked(d)
    return age is None or age >= (OWN_BEAT_S if by == "starter" else TAKE_OVER_S)


def stamp(by, d=None):
    d = d or STATE; d.mkdir(parents=True, exist_ok=True)
    t = d / f".ticked.{os.getpid()}"; t.write_text(by + "\n"); t.replace(d / "ticked")


def quiet_hint(d=None):
    """What to say when a reminder was saved and nothing on this machine is posting reminders, else ""."""
    age, _ = ticked(d)
    if age is not None and age < QUIET_S: return ""
    since = "never has" if age is None else "hasn't for a while" if age == float("inf") else f"hasn't for {age / 60:.0f} min" if age < 7200 else f"hasn't for {age / 3600:.0f} h"
    return (f"remind: WON'T ARRIVE AS THINGS ARE: the part of this Hive that sends reminders isn't running (it {since}). The reminder is saved, and comes late "
            "if that part starts again. Don't promise it: say in plain words that it is saved but may not come, and that they should set one on their phone too.")


def z(t):
    """A stored time (this machine's clock, no zone) as it is printed: 2026-12-25T07:02Z. Printed bare, agents copied it into status lines as the person's own hour, two off here (9 in the week to 2026-12-30)."""
    try: return dt.datetime.fromisoformat(t).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    except (TypeError, ValueError): return str(t)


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
            if why := land_refusal(cond, " ".join(rest), to.lstrip("@").lower(), by.lower(), thread or woke_thread()): fail(why)
            if why := if_job_refusal(cond, to.lstrip("@").lower(), by.lower(), m0): fail(why)
        it = add(a[0], when, " ".join(rest), to, thread, by=by, cond=cond, wait=wait, log=opts.get("--log")); print(it["id"], "next", z(it["due"]), "in", it["thread"], (f"once `{cond}` passes" + (f", or at {z(it['until'])} anyway" if it.get("until") else "") + (f", looked at every {OWN_EVERY_MIN} min from now " if it.get("own") else " ")) if cond else "", "(stop it: hive remind rm " + it["id"] + ")")
        if (h := quiet_hint()): print(h, flush=True)
        try: mins = (dt.datetime.fromisoformat(it["due"]) - dt.datetime.now(dt.datetime.fromisoformat(it["due"]).tzinfo)).total_seconds() / 60 if a[0] == "at" else None
        except (ValueError, TypeError): mins = None
        # on stdout, after the id line and naming the id: agents often run `hive remind ... 2>&1 | tail -1` or `2>/dev/null`, which hid it
        # on stderr (ae232's own-job wait of 2026-11-29 05:36; 14 of 115 --if reminders set 11-26..11-29 did one of the two)
        if (h := (not cond and own_job_hint(it["text"], it["to"], by.lower(), mins)) or if_job_hint(cond, it["to"], by.lower(), mins)): print(f"{h} (this reminder: {it['id']})", flush=True)
        elif not os.environ.get("HIVE_REMIND_NO_IF") and (h := if_hint(it["text"], cond, by)): print(h, file=sys.stderr)  # the sandbox can't set --if
        if cond and (h := gate_lint(cond)): print(f"remind: this --if never changes its answer: {h} (this reminder: {it['id']}; hive remind rm it and set it again)", flush=True)
        if n := it.get("holds"):
            print(f"heavy: your {n} job{'s' * (n > 1)} running here won't wake you one by one: when one ends well its notice waits for this reminder, whose check is looked at right then. "
                  f"A job that fails still wakes you at once. To be woken by each: hive remind each {it['id']}", flush=True)
        elif by != "person" and it["to"] == by.lower() and (h := heavy_hint(by.lower(), it["thread"])): print(f"{h} (this reminder: {it['id']})", flush=True)
        if h := local_hint(it["text"], cond, it["to"], by.lower()): print(f"{h} (this reminder: {it['id']})", flush=True)   # last: agents read the output with `| tail -1`
    elif a[:1] == ["list"]:
        here = woke_thread() if by != "person" else None
        items = [it for it in load(STATE / "reminders.json") if mine(it, by, here) and (not thread or it["thread"] == thread)]
        for it in items: print(it["id"], z(it["due"]), it["cron"] or "once", "@" + it["to"], it["thread"], it["text"][:60] + (f"  [if {it['if'][:50]}]" if it.get("if") else "") + (f"  [failed: could not be posted since {z(it['failed'])}, still trying]" if it.get("failed") else ""))
        if not items: print("no reminders" + (f" in {thread}" if thread else ""))
        elif (h := quiet_hint()): print(h)
    elif a[:1] == ["rm"] and len(a) == 2:
        with lock(STATE / "reminders.json"):
            items = load(STATE / "reminders.json"); here = woke_thread() if by != "person" else None
            keep = [i for i in items if i["id"] != a[1] or not mine(i, by, here)]
            if len(keep) == len(items): fail(f"no reminder {a[1]} of yours or in this thread (see: hive remind list)")
            save(keep, STATE / "reminders.json")   # another agent's (or the person's) rm: the next tick posts the held lines to the agent they are for
            held, files = release(a[1]) if any(i["id"] == a[1] and i["to"] == by.lower() for i in items) else ([], [])
        print("removed", a[1] + (f"\nheld for it until now, finished with no error:\n{held_text(held)}" if held else ""), flush=True)
        settle(files, True)
    elif a[:1] == ["each"] and len(a) == 2:
        with lock(STATE / "reminders.json"):
            if not any(i["id"] == a[1] and i["to"] == by.lower() for i in load(STATE / "reminders.json")): fail(f"no reminder {a[1]} that wakes you (see: hive remind list); only the agent it wakes can turn this off")
            more = also_held(a[1]); held, files = release(a[1])
        print((f"your jobs still wait for {', '.join(more)}: hive remind each {more[0]} too" if more else "your jobs wake you one by one again") + f"; reminder {a[1]} stays"
              + (f"\nheld until now, finished with no error:\n{held_text(held)}" if held else ""), flush=True)
        settle(files, True)
    elif a[:1] == ["posted"] and len(a) == 4:   # for `heavy`: is the text on stdin on the board after byte N, in this thread, from this agent?
        if a[1][:1] == "@" and a[1][1:].isdigit(): return 0 if posted(0, sys.stdin.read(), a[2], a[3], since=int(a[1][1:])) else 1   # @EPOCH: since then
        return 0 if a[1].isdigit() and posted(int(a[1]), sys.stdin.read(), a[2], a[3]) else 1
    elif a[:1] == ["tick"]:
        # One at a time: the starter can tick while the timer does, and two at once told an agent twice about the same killed job
        STATE.mkdir(parents=True, exist_ok=True); one = open(STATE / "tick.lock", "w")
        try: fcntl.flock(one, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: return 0   # no stamp: the one that runs leaves it
        try: lost_jobs(units=own_units(), again=merges_again)
        except Exception as e: print(f"remind: lost_jobs: {e!r}", file=sys.stderr)   # never costs a reminder
        tick()
        stamp("starter" if os.environ.get("HIVE_REMIND_BY") == "starter" else "timer")   # after it: a tick that fails doesn't count
    else: return print(__doc__) or 2
    return 0


if __name__ == "__main__":
    try: sys.exit(main(sys.argv[1:]))
    except Busy as e: fail(str(e))
