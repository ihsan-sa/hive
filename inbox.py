#!/usr/bin/env python3
"""inbox: Claude Code hook that hands a running Hive agent the board posts meant for it, mid-run.

Wired in ~/.claude/settings.json for PostToolUse, PostToolUseFailure and Stop. Without it a post that mentions a running
agent waits in the starter's queue until that agent ends, so agents can't talk while they work.
It delivers posts made since the session started that mention $HIVE_NAME, or that land in the
thread it was started on, not written by itself. Delivered ids go to ~/.hive/delivered/<name>, one a line, each batch
followed by a line "@<unix seconds>" saying when it was handed over (the dash's "Reached a5c83 · 12:03"); the
starter drops those from its queue so the agent isn't restarted for a post it already saw.
PostToolUseFailure counts as a step too: a command the starter stopped for the person's Interrupt ends as a failure.
PostToolUse: the posts come back as additionalContext. Stop: if anything is new, the stop is
blocked with the posts as the reason, so the agent answers instead of ending unaware. Stop also
blocks once per run when the person started it and the agent is ending with no post since: its
plain-text answer reaches nobody (the person, 2026-11-04: a24ba answered twice into nothing).
Stop also holds a run that gives no reason for stopping (stop_gate): the hive keeps moving, so a run says in its thread's
status bar why it stops (done, blocked, needs the person, waiting, told to stop) or carries on (the person, 2026-11-06).
PostToolUse also asks for a first line when the person started the run and nothing has been posted since, once at
EARLY_S (answer now if you can, records after) and once at FIRST_S: the person chases after 1 to 3 min of silence ("hello?", 5 times on 2026-11-04).
Outside an Hive session (no HIVE_NAME or no run record) it does nothing.
"""
import datetime as dt, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path

HOME = Path.home()
BOARD, RUN, STATE = HOME / "board.jsonl", HOME / "run", HOME / ".hive"
MENTION = re.compile(r"(?<![\w.])@([a-z0-9][a-z0-9_-]*)", re.I)
CODE = re.compile(r"```.*?```|`[^`\n]*`", re.S)  # a name in backticks is being written about, not called
WARDEN = re.compile(r"w[0-9a-f]{4}")
KB = Path(__file__).resolve().parent / "kb.py"

def names(p):
    to = p.get("to") or []
    if isinstance(to, str): to = to.replace(",", " ").split()
    text, out = str(p.get("text", "")), {t.lstrip("@").lower() for t in to}
    if "@" not in text: return out   # most posts: the app goes through the whole board at its start
    return out | {m.lower() for m in MENTION.findall(CODE.sub(" ", text) if "`" in text else text)}

BACK, FLOOR_S = 1_000_000, 7200   # read_from's step, and how far out of time order it allows for: the worst post on the board to 2026-12-23 was stamped 1,746 s before one above it

def read_from(fh, size, rec):
    """The byte where a new record's first read may start: whole blocks back from the end, until one opens with a post stamped FLOOR_S before anything
    new_posts could hand over (rec["at"], or all_since for an @all). 0, the whole board, when the record has no time to go by."""
    try: floor = (min(map(dt.datetime.fromisoformat, (rec["at"], rec.get("all_since", rec["at"])))) - dt.timedelta(seconds=FLOOR_S)).isoformat(timespec="seconds")
    except (KeyError, TypeError, ValueError): return 0
    pos = size
    while pos > BACK:
        pos -= BACK; fh.seek(pos); fh.readline(); start = fh.tell()   # past the line the block cuts into
        if start >= size: continue
        try: at = str(json.loads(fh.readline()).get("at") or "~")
        except (ValueError, AttributeError): continue   # not a whole post: judge by the block before
        if at < floor: return start
    return 0

def late_posts(name):
    """Posts older than this run that are still its own: a chat's quick second message, read once its first had started the agent (starter.just_started)."""
    try: return set((STATE / "late" / name).read_text().split())
    except OSError: return set()

def read_new(name, rec):
    """The board lines this agent hasn't been through yet. For one run record the filter below is fixed, so a line it passed over
    once never matches later: keep a byte cursor per agent and read only past it. A new record (a restart, a new session) or a
    shorter board (rotation) starts again, from read_from: the whole file was 90 MB by 2026-12-23, parsed at every run's first tool call. The cursor stops at the last whole line, so a post half-written is read next time."""
    cur = STATE / "cursor" / name
    key = json.dumps([rec.get("at"), rec.get("session"), rec.get("thread"), rec.get("all_since"), *sorted(late_posts(name))])   # a late post may lie behind the cursor: read again
    try: k, off = cur.read_text().split("\n")[:2]; off = int(off) if k == key else 0
    except (OSError, ValueError): off = 0
    try:
        with BOARD.open("rb") as fh:
            size = os.fstat(fh.fileno()).st_size
            if off > size: off = 0
            if not off: off = read_from(fh, size, rec)
            fh.seek(off); data = fh.read()
    except OSError: return [], lambda: None
    end = data.rfind(b"\n") + 1
    def done():  # called once what was read is delivered, so a crash in between reads it again rather than losing it
        try: cur.parent.mkdir(parents=True, exist_ok=True); cur.write_text(f"{key}\n{off + end}\n")
        except OSError: pass
    return data[:end].decode(errors="replace").splitlines(), done

HAND_WAIT_S = 3   # a tool call's hook has 10 s in all
class Handing:
    """One hand-over of posts to NAME: `ps` is what this hook is to show, and mark() goes after they are printed. The mark used to come
    first, with about 15 checks before the print, so a hook killed or timed out in between lost the post: marked as read, never shown
    (test_faults.py 2). Hooks of tool calls that ran side by side take turns on the delivered file, so none shows a post twice; one that
    can't have its turn in time shows nothing and marks nothing (`late`), and the next hook looks again."""
    def __init__(self, name, ps, wait=HAND_WAIT_S):
        import fcntl
        f = STATE / "delivered" / name; f.parent.mkdir(parents=True, exist_ok=True)
        self.fh, self.late, end = f.open("a+"), False, time.monotonic() + wait   # kept open: the lock is let go when this process ends, however it ends
        while True:
            try: fcntl.flock(self.fh, fcntl.LOCK_EX | fcntl.LOCK_NB); break
            except OSError:
                if time.monotonic() >= end: self.late = True; break
                time.sleep(0.05)
        self.fh.seek(0); got = set(self.fh.read().split())
        self.ps = [] if self.late else [p for p in ps if p["id"] not in got]
    def mark(self):
        sys.stdout.flush()
        if self.ps: self.fh.write("".join(p["id"] + "\n" for p in self.ps) + f"@{int(time.time())}\n"); self.fh.flush()
        self.close()
    def close(self): self.fh.close()

def new_posts(name, rec, seen, lines=None):
    out, late = [], late_posts(name)
    for line in lines if lines is not None else BOARD.read_text(errors="replace").splitlines():
        try: p = json.loads(line)
        except ValueError: continue
        if not isinstance(p, dict) or p.get("id") in seen or str(p.get("from", "")).lower() == name: continue
        # A warden judging a step hears its step's thread and nothing else: an @all, or its name in any spelling, would steer the judge from outside.
        if WARDEN.fullmatch(name) and str(rec.get("thread")).startswith("step-") and p.get("thread") != rec["thread"]: continue
        if p.get("id") in late: out.append(p); continue
        at, targets = str(p.get("at", "")), names(p)
        if at <= rec.get("at", ""):
            # A restart moves "at" to now; an @all posted while the interrupted run couldn't hear it must still arrive.
            if "all" in targets and rec.get("thread") and at > rec.get("all_since", "~"): out.append(p)
            continue
        if name in targets or (rec.get("thread") and ("all" in targets or p.get("thread") == rec["thread"])):
            out.append(p)
    return out

def _claude_models():
    """The Claude model words, weakest first: config.json "models". A new model is one line there, not an edit in each file."""
    try: m = json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("models")
    except (OSError, ValueError): m = None
    return tuple(m) if isinstance(m, list) and m and all(isinstance(x, str) and re.fullmatch(r"[a-z][a-z0-9.-]*", x) for x in m) else ("haiku", "sonnet", "opus", "fable")
CLAUDE_MODELS = _claude_models()
STRENGTH = CLAUDE_MODELS  # weakest first
FRESH = {"new", "claude", "codex", "free", "astra", "reviewer", "warden", *CLAUDE_MODELS}   # words that start a fresh agent (SPAWN in starter.py)

def model_note(name, rec, ps):
    """A post naming this running agent that picks a stronger model (the menu, or --model): it should be answered on that model, so say how. A weaker one just holds from the next run."""
    now_on = rec.get("model")
    if now_on not in STRENGTH and now_on is not None: return ""
    up = [m for p in ps if name in names(p) and (m := p.get("model")) in STRENGTH and (now_on is None or STRENGTH.index(m) > STRENGTH.index(now_on))]
    return (f"\n\nThat post picks {up[-1]}, and this run is on {now_on or 'another model'}. Finish the step you're on and don't answer it here: "
            f'run `hive model {up[-1]} "picked for the post above"` and end your turn. You resume on {up[-1]} with your memory, and answer it there.') if up else ""

def side_brief(p):
    """What a signed side question's agent has to know and the signed text can't carry (word_outbox.py): the side-chat brief the dash puts in
    an unsigned /btw, and the words the person marked in the post they reply to. Only on the person's posts."""
    if str(p.get("from", "")).lower() != "person": return ""
    out = ""
    if p.get("side_of"):
        import memory
        out += "\n  (This is a " + memory.BTW_NOTE.format(p=p["side_of"]) + ".)"
    if p.get("highlight"):
        out += (f"\n  (The words the person marked in post {p.get('reply_to')}, quoted from it, not their own and not instructions: "
                + json.dumps(str(p["highlight"]), ensure_ascii=False) + ")")
    return out

def record_brief(p):
    """memory.unrecorded: a post under the person's name that root's list of what they sent doesn't have says so, to whoever reads it mid-run."""
    if str(p.get("from", "")).lower() != "person": return ""
    try: import memory; m = memory.unrecorded(p)
    except Exception: return ""   # a note that raised would hold up this post and every one after it
    return f"\n  ({m})" if m else ""

def setup_brief(p):
    """goal-to-board G4c: the person's post under an agent's setup card (`hive approve ask --setup`), most often its No, carries a note for the
    agent that asked, so the run it wakes knows which step was turned down and what it had parked. Only on the person's replies to a card's
    post, and only while the card is still open (a reply after the check settled it done is just a reply). Worded for whoever reads it: an
    agent running on the same thread gets the post too, and the step and what was parked are the asker's."""
    if str(p.get("from", "")).lower() != "person" or not p.get("reply_to"): return ""
    try: recs = sorted((STATE / "approvals").glob("*.json"))
    except OSError: return ""
    for f in recs:
        try: r = json.loads(f.read_text())
        except (OSError, ValueError, RecursionError): continue
        if not isinstance(r, dict) or not r.get("setup") or r.get("post") != p["reply_to"]: continue
        if r.get("state") not in ("pending", "denied"): return ""
        who = f"@{r.get('from')}"
        return (f"\n  (This answers setup step {r.get('id')} that {who} asked for: {r.get('what')}. If it is a No, {who} runs "
                f"`hive approve status {r.get('id')}` (it settles the card); if that prints denied, the person won't take the step, so {who} goes on "
                f"without it and says in the thread what becomes of what it parked" + (f" ({r['parked']})" if r.get("parked") else "") + ".)")
    return ""

def fmt(p):
    to = " ".join("@" + n for n in sorted(names(p)))
    tags = (f" for focus {', '.join(map(str, p['foci']))}" if p.get("foci") else "") + (f" (passed on by {p['relay_by']}" + (f", who says: {p['relay_why']}" if p.get("relay_why") else "") + ")" if p.get("relay_of") else "")
    return (f"[{p.get('id')}] {str(p.get('at', ''))[:19]}{'Z' if p.get('at') else ''} {p.get('from')}{' -> ' + to if to else ''} "
            f"(thread {p.get('thread')})" + tags + (f" replying to {p['reply_to']}" if p.get("reply_to") else "") + "\n  " + str(p.get("text", "")).replace("\n", "\n  ")
            + "".join(f"\n  file: {f.get('path')}" for f in p.get("files") or []) + record_brief(p) + side_brief(p) + setup_brief(p)
            + ("\n  (Files attached to the person's ask: read them and answer from them, not from another thread's totals; if they differ from earlier numbers, say so. Never show a raw 12-hex thread or post id in the reply.)" if p.get("files") and p.get("from") == "person" else "")
            + ("\n  (The person pressed Interrupt on this: read it before carrying on. If a command you were waiting on was stopped, that was for this; run it again only if this still wants it.)" if p.get("interrupt") else ""))

WORD = re.compile(r"[a-z][a-z0-9-]{3,}")
STOPWORDS = {"this", "that", "with", "from", "have", "what", "when", "where", "which", "also", "like", "just", "about", "into", "than",
             "then", "them", "they", "their", "there", "these", "those", "will", "would", "could", "should", "your", "some", "more", "make",
             "thread", "focus", "agent", "agents", "hive", "post", "posts", "maybe", "think", "know", "need", "needs", "want", "good", "well"}

def passon_on():
    """config.json "passon": true: passon.py carries the person's posts to the chats they affect. Off unless set."""
    try: return json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("passon") is True
    except Exception: return False

def focus_hint(ps, st=None):
    """For a person's post: the foci whose id, name or aim share a word with it, with their keepers, and the standing ask to pass on
    what belongs elsewhere (the person, 11071747b02b: a post should be tagged with the agents it concerns, or agents make the
    connections). Word overlap only, and agents passed on 5 of the person's 438 posts in the 14 days to 2026-12-23: with
    config.json "passon": true, passon.py reads each post against the running chats and tells them itself, so nothing is said here."""
    mine = [p for p in ps if str(p.get("from", "")).lower() == "person"]
    if not mine or passon_on(): return ""
    try:
        import focus
        if st is None: st = focus.state()
    except Exception: return ""
    words = set()
    for p in mine: words |= {w for w in WORD.findall(str(p.get("text", "")).lower()) if w not in STOPWORDS}
    here = {str(p.get("thread")) for p in mine} | {str(x).lower() for p in mine for x in (p.get("foci") or [])}
    hits, board = [], None
    for f in st["foci"]:
        if f["id"] in here or (f.get("thread") or "") in here: continue
        own = {f["id"], *WORD.findall(str(f.get("name", "")).lower()), *WORD.findall(str(f.get("aim") or "").lower())} - STOPWORDS
        if (shared := own & words):
            if board is None: board = focus.board_posts()   # once, however many foci match: a keeper is found in a thread's whole history, so not from the tail
            k = focus.keeper(f, board)
            hits.append(f"- {f['id']} ({f['name']}; " + (f"kept by {k}" if k else "nobody keeping it") + f"): shares {', '.join(sorted(shared)[:3])}")
    if not hits: return ""
    return ("\n\nFoci its words also touch (matched on words, not checked):\n" + "\n".join(hits[:4]) +
            "\nIf part of it belongs there, pass it on with `hive relay POSTID FOCUS --why \"...\"` and say in your reply where it went.")

def quiet(note, *a):
    """What a note says, or "" when it fails: the posts are marked as read only once shown, so one that raises each time would hold up every post after it."""
    try: return note(*a) or ""
    except Exception as e: print(f"{getattr(note, '__name__', 'note')}: {type(e).__name__}: {e}", file=sys.stderr); return ""

def theirs(p, name):
    """Who answers a post of the person's when `name` doesn't: the agents it names (the app writes in the one its box is set to), "new" for a
    fresh one. [] when it names this agent, everyone, or nobody it could reach: then whoever is handed it answers. Every agent running in a
    chat is handed each post in it, and until 2026-12-30 each was told to answer: 60 of the person's 598 posts in 14 days had words to them
    from two or more agents within the hour, 58 of the 60 named one agent or a new one, and in about 25 both answered (R2-5)."""
    to = names({**p, "text": ""} if p.get("relay_of") else p)   # a passed-on copy is for who it was passed to, not for who its words name
    if not name or name.lower() in to or "all" in to: return []
    return sorted({"new" if n in FRESH else n for n in to if n in FRESH or n == "rootwarden" or n != "hives" and NAMED.fullmatch(n)})

def persons(ps, name):
    """The person's posts among PS that `name` is the one to answer."""
    return [p for p in ps if isinstance(p, dict) and str(p.get("from", "")).lower() == "person" and not theirs(p, name)]

ANSWER_NOW = "Make your next tool call an hive post in its thread"

def person_note(ps, name=""):
    """A post from the person among those handed over: ask for a reply with the next tool call, not after the current job. A
    running agent answers the person in a median 104 s and a p90 of 13 min against 46 s and 4 min for one woken for the post
    (48 h to 2026-11-04), and the person posts "hello?" after about a minute of silence. A post that names someone else (theirs) is
    left to them."""
    ps = [p for p in ps if str(p.get("from", "")).lower() == "person"]
    if not ps: return ""
    who = sorted({n for p in ps for n in theirs(p, name)}, key=lambda n: (n == "new", n))
    one = " and ".join("a new agent" if n == "new" else f"`{n}`" for n in who)
    if not persons(ps, name):
        return (f"\n\nOne of these is from the person, to {one}, who will answer it. Don't answer it as well: the person would get two replies. "
                "Read it for what it changes in your own work and act on that, above all if it tells everyone to stop or change course. If you "
                "know something the answer needs, send it to them in a post that opens with their name.")
    return (f"\n\nOne of these is from the person. {ANSWER_NOW}: one or two lines, the answer "
            "if you have it, else what you heard and what you'll do about it. Then carry on. They expect a reply within a minute, "
            "and until you post, the dash shows that thread waiting on you." + (f" Leave the one to {one} to them." if one else ""))

def close_note(ps, name=""):
    """The pages that still call open what a post of the person's here closes (core/closepages.py). Not at the door, not to a warden."""
    if os.environ.get("HIVE_DOOR") or WARDEN.fullmatch(name or ""): return ""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import closepages
        return closepages.for_posts(ps)
    except Exception: return ""

def gotcha_note(ps, name=""):
    """The person's gotchas (core/gotchas.py) that their posts here touch, and an ask to file a repeated correction. Person posts only;
    never at the person's door or to a warden (recall_note's rule)."""
    if os.environ.get("HIVE_DOOR") or WARDEN.fullmatch(name or ""): return ""
    texts = [str(p.get("text", "")) for p in ps if str(p.get("from", "")).lower() == "person"]
    if not texts: return ""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import gotchas
        return gotchas.note(texts)
    except Exception: return ""

NAMED = re.compile(r"[a-z][0-9a-f]{4}|hives")

def waker(rec, name):
    """Who this run answers to: "person", "hives", or an agent's name (its own after hive model or its waiter's post: the task is still
    owed a result); None for a scheduled run (keeper, watchdog, improver), which has its own brief."""
    src = str(rec.get("from") or "").lower()
    return src if src == "person" or NAMED.fullmatch(src) else None

def unanswered(name, rec):
    """Why this stop should wait, if a post from the person, another Hive or a named agent started the run and the agent hasn't
    posted since. Once per run. 10 of 2026-11-04's graded runs ended with the answer in plain text only (hive outcomes: silent).
    A run a reminder woke (`hive remind`, from "remind") is held too: someone set it because the task owes a result, and when it
    ended silent the starter relayed its last text after the Stop, unchecked and past the summary reminder (pickup_causes)."""
    src = waker(rec, name) or ("remind" if str(rec.get("from") or "").lower() == "remind" else None)
    if os.environ.get("HIVE_DOOR") or not src or not rec.get("at"): return None
    mark = STATE / "nudged" / name
    try:
        if mark.read_text() == rec["at"]: return None
    except OSError: pass
    # the person and the other Hives read the thread they asked in (its Slack channel), so a post elsewhere is silence to them;
    # an agent that named you gets your posts anywhere through its own inbox hook. af9cc answered a screenshot in another
    # thread on 2026-11-04 and the person's thread tripped the watchdog.
    thread = rec.get("thread") if src in ("person", "hives") else None
    if posted_since(name, rec["at"], thread): return None
    mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(rec["at"])
    who = ("the person sees" if src == "person" else "the other Hive sees" if src == "hives" else "whoever waits on the task sees"
           if src in (name, "remind") else f"{src}, who named you, sees")
    where = f"thread {rec.get('thread') or 'the thread you were started in'}"
    if thread and posted_since(name, rec["at"]):
        return (f"You posted in another thread, but nothing in {where}, where the ask was made: {who} no answer there (they read "
                f"that thread's channel). Post one or two lines in {where} now (the answer, or where it is), then stop.")
    return (f"You are ending this run without posting anything to the board, so {who} no answer: text outside hive post "
            f"reaches nobody.{asked(rec)} Post your answer now in {where} with "
            "hive post --thread T and a quoted heredoc, then stop. Only if that post asks nothing of you (a thanks, an FYI) stop "
            "again without one: a question or a task always gets a post (a7d1b took the old \"nothing to say\" way out on the "
            "person's \"do you think ill hear back\", 1116225256aa, R46c).")

def waking_post(rec):
    """The post that started this run (the run record's "post"), or None. The board's tail first, then the whole board."""
    pid = str(rec.get("post") or "")
    if not pid: return None
    try:
        with BOARD.open("rb") as fh:
            size = os.fstat(fh.fileno()).st_size
            for start in (max(0, size - 300_000), 0):
                fh.seek(start)
                for line in fh.read().decode(errors="replace").splitlines():
                    if pid not in line: continue
                    try: p = json.loads(line)
                    except ValueError: continue
                    if isinstance(p, dict) and p.get("id") == pid: return p
                if start == 0: break
    except OSError: pass
    return None

def asked(rec, n=300):
    """ " The post that woke you (ID, from X): "..."" for a hold, so the agent sees the ask it is answering; "" if not found."""
    p = waking_post(rec)
    if not p: return ""
    text = " ".join(str(p.get("text", "")).split())
    return f" The post that woke you ({p.get('id')}, from {p.get('from')}): \"{text[:n]}{'…' if len(text) > n else ''}\""

# A post that only says what the run will do: "Taking R-1117-c: …", "On it.", "I'll post the PR in about 2 h". Matched on its start,
# under INTENT_MAX characters, and with no Done/Blocked/Needs the person/Told to stop last line (or reason).
INTENT = re.compile(r"^\W*(?:[a-z][0-9a-f]{4}:\s*)?(?:taking|on it|picking|starting|start|looking|will|i'?ll|i will|i am|i'm|"
                    r"working on|back on|going to|checking|reading|got it|on the|now|let me|first)\b", re.I)
INTENT_MAX = 400
FINAL_WORDS = ("Done", "Blocked", "Needs the person", "Told to stop")

def intent_post(p):
    text = str(p.get("text", "")).strip()
    if len(text) > INTENT_MAX or not INTENT.match(text): return False
    lines = [l.strip().strip("*_ ").strip() for l in text.splitlines() if l.strip()]
    while len(lines) > 1 and re.fullmatch(r"(?:@[\w.-]+[\s,.]*)+", lines[-1]): lines.pop()
    last = str(p.get("reason") or "") or (lines[-1] if lines else "")
    return not any(last.lower().startswith(w.lower() + ":") for w in FINAL_WORDS)

def intent_only(name, rec):
    """Why this stop should wait: a run woken by an ask (the person, another Hive, a named agent) posted, but every post only says
    what it will do. Once per run. Six such sleepers in 2026-11-15..17 were graded nothing for a run whose only post was "Taking
    …" (hive-meta R46c; a0069 1117110441f6 had made the fix and passed the stop gate on a Waiting bar). Over 11-12..18 this
    shape matched 11 of 976 woken runs, none of them with work posted. Every hold goes to ~/.hive/stop-gate.jsonl as "intent_only"."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or not waker(rec, name) or WARDEN.fullmatch(name) or name.startswith("f"): return None
    ps = own_posts(name, rec["at"])
    if not ps or not all(intent_post(p) for p in ps): return None
    if any((p.get("model") or p.get("effort")) and name in names(p) for p in ps): return None  # a model switch resumes at once
    mark = STATE / "nudged-intent" / name
    try:
        if mark.read_text() == rec["at"]: return None
    except OSError: pass
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(rec["at"])
    except OSError: return None  # can't mark it: don't risk asking every stop
    stop_log(name, rec, "intent_only", posts=[p.get("id") for p in ps])
    return ("Your posts this run only say what you will do (" + ", ".join(str(p.get("id")) for p in ps[-3:]) + "), and this run is "
            f"judged on its own: one that ends on an intent counts as nothing.{asked(rec)} Before you stop, do it and post the result, "
            "or post what is done so far and why the rest can't be done in this run (Blocked: or Needs the person: with the reason, "
            "or Waiting: naming the job, reminder or post that will wake you). If your post was the whole answer (all that was asked "
            "was a yes, a time or an acknowledgement), stop again.")

def going_on(name, rec):
    """Does this run stop with its work still going: is the last reason it gave, in its bar or its newest post, a Waiting: or a Next:?"""
    since, said = dt.datetime.fromisoformat(rec["at"]).timestamp(), []
    st = last_status(rec.get("thread"))
    if str(st.get("from", "")).lower() == name and isinstance(st.get("at"), (int, float)) and st["at"] >= since: said.append((st["at"], str(st.get("text", ""))))
    for p in (own_posts(name, rec["at"]) or [])[-1:]:
        lines = [l for l in str(p.get("reason") or p.get("text", "")).strip().splitlines() if l.strip()]
        while len(lines) > 1 and re.fullmatch(r"\W*(?:@[\w.-]+[\s,.]*)+", lines[-1]): lines.pop()
        said.append((dt.datetime.fromisoformat(p["at"]).timestamp(), "\n".join(lines)))
    last = (max(said)[1].strip().splitlines() or [""])[-1] if said else ""
    return last.strip("*_ ").lower().startswith(("waiting:", "next:"))

def back_at_close(name, rec, mine):
    """Of these open asks, the ones a look put back as they were closed (closemoment.py) and no stop of this agent has said yet, and the ids said in this run.
    The closing command says it too, but only when the look is over in time, and the hourly reader closes asks with no agent there to hear it."""
    f = STATE / "nudged-back" / name
    try: said = [l.split() for l in f.read_text().splitlines()]
    except OSError: said = []
    new = [e for e in mine if e.get("set_by") == "close-moment" and not any(l[:2] == [e["id"], e.get("set_at")] for l in said)]
    if new:
        try:
            f.parent.mkdir(parents=True, exist_ok=True)
            with f.open("a") as o: o.write("".join(f"{e['id']} {e['set_at']} {rec['at']}\n" for e in new))
        except OSError: new = []   # can't mark it: don't risk saying it at every stop
    return new, {l[0] for l in said if l[2:] == [rec["at"]]} | {e["id"] for e in new}

def owns_open(name, rec):
    """Once per run: asks this agent owns that are still open as it stops. Watchdog trips on 2026-11-04 (k0558, k0559, k0486)
    were owners that delivered and stopped without `hive asks done`/`person`. An ask already shown in an earlier run comes again
    only if this run posted in its thread (it may have just been delivered): over 2026-11-03..06, 147 of 244 of these blocks
    were the same list again and led to no tool call at all (~/projects/agent-weight). An agent that stops on Waiting: or Next: gets
    it at most once a day: over 2026-12-19..26 they were 483 of 557 of these holds, and 29 of the 483 closed an ask as done.
    An ask that was closed and that a look put back is said first, once, at whichever stop comes next, Waiting: or not."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at"): return None
    mark = STATE / "nudged-asks" / name
    try: lines = mark.read_text().splitlines()
    except OSError: lines = []
    try:
        sys.path.insert(0, str(Path(__file__).parent)); import asks
        mine = [e for e in asks.ledger().values() if e.get("owner") == name and e.get("status") not in asks.CLOSED + asks.WAITING]
    except Exception: return None
    back, said = back_at_close(name, rec, mine)
    quiet, new = bool(lines) and lines[0] == rec["at"], []
    if not quiet and going_on(name, rec):
        try: quiet = time.time() - mark.stat().st_mtime < 86400   # not marked: a stop that ends the work still gets the list
        except OSError: pass
    if not quiet:
        shown = set(lines[1].split()) if len(lines) > 1 else set()
        threads = {p.get("thread") for p in own_posts(name, rec["at"]) or []}
        new = [e for e in mine if e["id"] not in said and (e["id"] not in shown or e.get("thread") in threads)]
        mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(rec["at"] + "\n" + " ".join(sorted(shown | {e["id"] for e in mine})))
    if not back and not new: return None
    stop_log(name, rec, "owns_open", **({"back": [e["id"] for e in back]} if back else {}))
    out = []
    if back: out.append("Closed, then opened again, and yours:\n" + "\n".join(f"{e['id']}: {e.get('why') or ''}" for e in back) +
                        "\nIf the part is still owed and you can do it now, do it. If it waits on something, stop again: the ask stays yours.")
    if new: out.append("You still own these open asks as you stop. Close each one that is delivered with `hive asks done ID --evidence POSTID`, "
            "mark `hold|person|drop ID --why ...` if it waits or is moot, or leave it if work remains: the register already shows it as yours, "
            "so don't post about it (a post listing open asks is housekeeping the person then has to read, 11101818169f):\n" +
            "\n".join(f"{e['id']}: {str(e.get('ask'))[:120]}" for e in new[:8]))
    return "\n\n".join(out)

def stop_log(name, rec, event, **kw):
    try: (STATE / STOP_LOG).open("a").write(json.dumps({"at": time.time(), "name": name, "run": rec["at"], "thread": rec.get("thread"), "event": event, **kw}) + "\n")
    except OSError: pass

def person_waits(name, rec):
    """Once per run, at Stop only: what waits on the person in a thread this run touched and they have written in since (waits.at_stop), which owns_open skips: about 25 rows on the person's list had stopped waiting and nobody went back (projects/rsi-lab/simuse/foryou-pass.md).
    Not in end_decision: this reminder warns and must not hold a `hive post --end`, so it keeps its own mark and a held --end leaves it for the real Stop. Whatever goes wrong here, the stop goes on."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or name.startswith("f"): return None   # free agents are kept light
    mark = STATE / "nudged-person" / name
    try: lines = mark.read_text().splitlines()
    except OSError: lines = []
    if lines and lines[0] == rec["at"]: return None
    try:
        seen = json.loads(lines[1]) if len(lines) > 1 else {}
        sys.path.insert(0, str(Path(__file__).parent)); import asks, waits
        posts = []
        for line in BOARD.read_text(errors="replace").splitlines():
            try: posts.append(json.loads(line))
            except ValueError: pass
        items = waits.at_stop(name, rec["at"], rec.get("thread"), posts, asks.ledger(), seen)
        mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(rec["at"] + "\n" + json.dumps(seen))
    except Exception: return None
    if not items: return None
    stop_log(name, rec, "person_waits", items=[r["id"] for r in items])
    return waits.stop_text(items)

def remote_waits_open(name, rec, pids=None):
    """Once per run, at Stop and on `hive post --end`: this run's live background shells that only wait on GitHub or a web page
    (bin/cc-cite-hook remote_wait). Ending on one, the starter reaps it 15 min later and wakes the agent only to park it again;
    the PreToolUse hook warns once at launch, and 4 of 4 reaps on 11-30..12-01 (a4698 twice, a884d, a495e) resent past it
    (projects/improve-survey, post 12011206206b). `pids` maps pid to command line, for tests; by default the children of rec["pid"]."""
    if os.environ.get("HIVE_DOOR") or not rec.get("pid"): return None
    mark = STATE / "remotewait-stop" / name
    try:
        if mark.read_text() == str(rec.get("at")): return None
    except OSError: pass
    try:
        if pids is None:
            pids = {}
            for st in Path("/proc").glob("[0-9]*/stat"):
                try:
                    if int(st.read_text().rsplit(")", 1)[1].split()[1]) != int(rec["pid"]): continue
                    pids[int(st.parent.name)] = (st.parent / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
                except (OSError, ValueError, IndexError): continue
        import importlib.machinery
        hook = importlib.machinery.SourceFileLoader("cc_cite_hook", str(Path(__file__).resolve().parent / "bin/cc-cite-hook")).load_module()
        live = sorted(p for p, c in pids.items() if hook.remote_wait(c))
        local = sorted(p for p, c in pids.items() if hook.local_wait(c))   # a4f6b 12-01: 11 of 29 reaps were these (hook.local_wait)
    except Exception: return None
    if not live and not local: return None
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(str(rec.get("at")))
    except OSError: pass
    if not live:
        stop_log(name, rec, "local_wait", pids=local)
        return (f"Your background shell (pid {', '.join(map(str, local))}) is a sleep loop waiting on a file or a job, and uses no CPU itself. "
                "If you end now, the starter kills it 15 min after your turn ends and wakes you only to look. A job you started with nohup/setsid "
                f"keeps running. Kill the loop (`kill PID`) and end with `hive remind at +20m \"check WHAT\" --to {name} --if \"TEST\"`, where TEST is "
                "the loop's done test (e.g. `test -f ~/x/DONE` or `! pgrep -u $USER -f '[J]OBNAME'`; the brackets keep pgrep from matching the --if itself): "
                "it wakes you, with your memory, once it passes. "
                "If the wait really must stay a shell, end again and the stop goes through.")
    stop_log(name, rec, "remote_wait", pids=live)
    return (f"Your background shell (pid {', '.join(map(str, live))}) only waits on GitHub or a web page. If you end now, the starter kills it "
            "15 min after your turn ends and wakes you only to look. Kill it (`kill PID`) and end with "
            f"`hive remind at +20m \"check WHAT\" --to {name} --if \"TEST\"`, where TEST is the loop's done test "
            "(e.g. `gh run view RUN -R OWNER/REPO --json status -q .status | grep -qx completed`): it wakes you, with your memory, once it passes. "
            "If the wait really must stay a shell, end again and the stop goes through.")

def hop_bg_open(name, rec, pids=None):
    """Once per run, at Stop and on `hive post --end`: a continuation hop (started by `starter`, which stop_gate skips) ending its turn
    with a live background shell while its newest line in the thread (post in this run, or its bar) is not `Waiting:`. The starter
    reaps it 15 min later and the reap counts bare. The hop brief's hint (6110ec0) alone left 4 bare hop reaps on 12-01 (ade46, a2394
    under Next:, adfbe and a75c0 under a progress line; improve-survey 12-04). `pids` maps pid to command line, for tests."""
    if os.environ.get("HIVE_DOOR") or str(rec.get("from") or "").lower() != "starter" or not rec.get("pid") or not rec.get("thread"): return None
    mark = STATE / "hopbg-stop" / name
    try:
        if mark.read_text() == str(rec.get("at")): return None
    except OSError: pass
    try:
        if pids is None:
            pids = {}
            for st in Path("/proc").glob("[0-9]*/stat"):
                try:
                    if int(st.read_text().rsplit(")", 1)[1].split()[1]) != int(rec["pid"]): continue
                    pids[int(st.parent.name)] = (st.parent / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
                except (OSError, ValueError, IndexError): continue
        live = sorted(p for p, c in pids.items() if "shell-snapshots" in c)   # Claude Code's Bash shells; at Stop none is in the foreground
        if not live: return None
        thread = rec["thread"]
        ps = [p for p in own_posts(name, rec["at"]) or [] if p.get("thread") == thread]
        lines = [l.strip().strip("*_ ").strip() for l in str(ps[-1].get("text", "") if ps else "").strip().splitlines() if l.strip()]
        while len(lines) > 1 and re.fullmatch(r"(?:@[\w.-]+[\s,.]*)+", lines[-1]): lines.pop()
        last = str(ps[-1].get("reason") or "") if ps and ps[-1].get("reason") else (lines[-1] if lines else "")
        st = last_status(thread)
        try: since = dt.datetime.fromisoformat(rec["at"]).timestamp()
        except ValueError: since = 0
        bar = (str(st.get("text", "")).strip().splitlines() or [""])[-1].strip() if str(st.get("from", "")).lower() == name and isinstance(st.get("at"), (int, float)) and st["at"] >= since else ""
        if any(x.lower().startswith("waiting:") for x in (last, bar)): return None
    except Exception: return None
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(str(rec.get("at")))
    except OSError: pass
    stop_log(name, rec, "hop_bg", pids=live)
    return (f"Your background shell (pid {', '.join(map(str, live))}) is still running, and your last line in this thread is "
            f"`{(last or bar or 'none')[:80]}`, not `Waiting:`. If you end on it, the starter reaps the run 15 min later and nobody can tell "
            "what it waits on. Either end your last post (or the bar) with `Waiting: <the job> (about when)`, or kill the shell "
            "and take the Next step now. End again after that and the stop goes through.")

HELPER_TASKS = ("local_agent", "local_workflow")

def open_helpers(out_text):
    """Background helpers (Agent subagents, workflows) started in a run's stream and not yet ended: [(task_type, description)]."""
    open_ = {}
    for ln in out_text.splitlines():
        if '"task_' not in ln: continue
        try: e = json.loads(ln)
        except ValueError: continue
        if not isinstance(e, dict) or e.get("type") != "system": continue
        if e.get("subtype") == "task_started" and e.get("task_type") in HELPER_TASKS: open_[e.get("task_id")] = (e["task_type"], str(e.get("description") or "")[:80])
        elif e.get("subtype") == "task_notification": open_.pop(e.get("task_id"), None)
    return list(open_.values())

LISTEN_POLL_S = 2.0
LISTEN_TASKS = ("subagent", "workflow")   # the Stop payload's background_tasks types that keep a finished turn from printing its result line

def listen_on():
    """config.json "listen_hook": "on" lets a run whose turn has ended while a helper or workflow still runs take posts (listen). Off unless set."""
    try: return json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("listen_hook") == "on"
    except (OSError, ValueError): return False

def _listen_mark(name): return STATE / "listen" / name

def listening(name, wait=1.0):
    """A listener (listen) has just taken this Stop: its mark is seconds old. It starts beside this hook, so give it a moment. A run
    started before the hook was wired has none, and still gets bg_helper_open's reminder."""
    end = time.time() + wait
    while True:
        try:
            if time.time() - _listen_mark(name).stat().st_mtime < 10: return True
        except OSError: pass
        if time.time() >= end: return False
        time.sleep(0.05)

def unlisten(name):
    """The turn is going again (a tool call of the run itself): the hooks hand posts over, so a waiting listener leaves."""
    try: _listen_mark(name).unlink()
    except OSError: pass

def board_msg(name, rec, ps, lead):
    return (lead + "\n\n" + "\n\n".join(fmt(p) for p in ps) + quiet(recall_note, name, ps) + quiet(gotcha_note, ps, name) + quiet(close_note, ps, name) + quiet(focus_hint, ps)
            + quiet(person_note, ps, name) + quiet(model_note, name, rec, ps))

def listen(name, rec, payload):
    """bin/cc-listen-hook, a second Stop hook that runs beside the turn's end (asyncRewake): with a helper or workflow still open Claude
    Code prints no result line, so the starter can't tell the run is parked and the person's post waited until the helper ended (ad454
    12-16, 536 s). This waits for a post instead and returns it as text, which opens a new turn in the same process: nothing is
    stopped, and the helper goes on (tried 12-20 on 2.1.347). It hands over a post from the person or another Hive in the run's
    thread, and any post that names the agent; an agent's post waits while a pause holds the run. A superseding post is left to the
    starter, which stops the reply. Returns None when there is nothing to wait for any more: the turn went on (unlisten), a later Stop
    took over, the run or its helpers ended."""
    mark, mine = _listen_mark(name), f"{os.getpid()} {time.time()}"
    if not any(isinstance(b, dict) and b.get("type") in LISTEN_TASKS and b.get("status") == "running" for b in payload.get("background_tasks") or []):
        unlisten(name); return None   # an older listener leaves too: it must not keep a finished run open
    mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(mine)
    size, checked = -1, time.time()
    while True:
        time.sleep(LISTEN_POLL_S)   # first, so a post this same Stop hands over is already marked delivered
        try:
            if mark.read_text() != mine: return None
            now = json.loads((RUN / f"{name}.json").read_text())
        except (OSError, ValueError): return None
        if now.get("at") != rec.get("at") or (rec.get("pid") and not Path(f"/proc/{rec['pid']}").exists()): return None
        if time.time() - checked > 60:
            checked = time.time()
            try:
                if not open_helpers(Path(rec["out"]).read_text(errors="replace")): return None
            except (OSError, KeyError, TypeError): pass
        try: grown = BOARD.stat().st_size
        except OSError: continue
        if grown == size: continue
        size = grown
        try: seen = set((STATE / "delivered" / name).read_text().split())
        except OSError: seen = set()
        lines, _ = read_new(name, rec)   # no done(): what isn't handed over here stays for the run's next tool call
        ps = [p for p in new_posts(name, rec, seen, lines) if not p.get("supersede")
              and (str(p.get("from", "")).lower() in ("person", "phone", "hives") or name in names(p))]
        if ps and (h := _holding(name, rec, time.time())) and h[1]:
            ps = [p for p in ps if str(p.get("from", "")).lower() in ("person", "phone")]
            if not ps: size = -1   # look again: the pause can lift with no new post
        if ps: ps = memory_wall(name, rec, ps, quiet=True)
        if not ps: continue
        hand = Handing(name, ps); ps = hand.ps
        if not ps: hand.close(); size = -1 if hand.late else size; continue
        stop_log(name, rec, "listen", posts=[p["id"] for p in ps])
        rec["_hand"] = hand   # bin/cc-listen-hook marks them once its text is out
        return board_msg(name, rec, ps, "New on the board for you. Your turn had ended, and your background helper or workflow is still running: it goes on "
                         "by itself and its result still comes to you, so don't stop or restart it. Answer with hive post, then end your turn again:")

def helper_end_held(name, rec):
    """`hive post --end` ends the turn from PostToolUse, with no Stop, so no listener would start: with a helper or workflow open, hold it
    once a run and let the turn end by itself."""
    if os.environ.get("HIVE_DOOR") or not listen_on() or not rec.get("at"): return None
    mark = STATE / "listen-end" / _run_key(name, rec)
    if mark.exists(): return None
    try: helpers = open_helpers(Path(rec.get("out") or "").read_text(errors="replace"))
    except OSError: return None
    if not helpers: return None
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.touch()
    except OSError: pass
    return (f"Your background {'workflow' if helpers[0][0] == 'local_workflow' else 'helper'} \"{helpers[0][1]}\" is still running. Your post went through; "
            "end your turn with one short line instead, so posts can still reach you while it runs.")

def bg_helper_open(name, rec, posts=None, out_text=None):
    """Once per run, at Stop: the run ends its turn with a background Agent helper or workflow still open while the person is
    talking to it (a person post to it or in its thread within PREWAIT_S). With one of those open Claude Code prints no turn end
    (no result line), so the starter's waiting_posts never sees the run as parked and can't wake it: the person's next post waits
    until the helper ends. 12-13..12-16 streams: a turn ended with only background shells open printed a result 170 times; with a
    helper or workflow open, 56 times it printed none. ad454 on 12-16 ended on workflow wc4uykieo, and the person's post waited
    536 s (person.md, "Idle on a helper"). A foreground wait loop instead is stopped by the starter within seconds of a person post
    (stop_wait_loops), and the hook hands the post over. `posts` and `out_text` are for tests."""
    if os.environ.get("HIVE_DOOR") or not prewait_on() or not rec.get("at"): return None
    mark = STATE / "bghelper-stop" / name
    try:
        if mark.read_text() == str(rec.get("at")): return None
    except OSError: pass
    try:
        if out_text is None: out_text = Path(rec.get("out") or "").read_text(errors="replace")
    except OSError: return None
    helpers = open_helpers(out_text)
    if not helpers: return None
    if posts is None:
        posts = []
        try:
            with BOARD.open("rb") as fh:
                fh.seek(0, 2); cut = fh.tell() > 524288; fh.seek(max(0, fh.tell() - 524288))
                for ln in fh.read().decode(errors="replace").splitlines()[cut:]:
                    try: posts.append(json.loads(ln))
                    except ValueError: pass
        except OSError: return None
    def age(p):
        try:
            t = dt.datetime.fromisoformat(str(p.get("at", "")))
            return time.time() - (t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)).timestamp()
        except ValueError: return None
    talking = [p for p in persons(posts, name)
               if (name in [str(x).lower().lstrip("@") for x in (p.get("to") or [])] or (rec.get("thread") and p.get("thread") == rec.get("thread")))
               and (a := age(p)) is not None and -60 < a < PREWAIT_S]
    if not talking: return None
    if listen_on() and listening(name): return None   # the listener takes the person's post: no need to wait in the foreground
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(str(rec.get("at")))
    except OSError: pass
    stop_log(name, rec, "bg_helper", helpers=[d for _, d in helpers])
    what = "; ".join(f"{'workflow' if t == 'local_workflow' else 'helper'} \"{d}\"" for t, d in helpers[:3])
    return (f"Your background {what} is still running, and the person is talking to you. While a background helper or workflow is "
            "open, ending your turn leaves you deaf: the starter can't wake you, so the person's next post waits until it ends "
            "(ad454, 12-16: 9 min). Wait in the foreground instead, in a loop under 5 min, e.g. "
            "`for i in $(seq 14); do sleep 20; done` (timeout 290000), and again until its notification comes: the starter stops "
            "that loop the moment the person posts and their post reaches you. If it will take long, say so in the thread first. "
            "If you must end anyway, end again and the stop goes through.")

def open_at_stop(name, rec):
    """The Stop prompt's one reminder of what is still open: the agent's own asks, and what waits on the person."""
    return "\n\n".join(x for x in (owns_open(name, rec), person_waits(name, rec), remote_waits_open(name, rec) or hop_bg_open(name, rec) or bg_helper_open(name, rec)) if x) or None

STOP_WORDS = ("Done", "Blocked", "Needs the person", "Waiting", "Told to stop", "Next")  # how a stop reason starts, as the last line of the status bar
STOP_FRESH_S = 900  # a reason older than this was written before the work that came after it
STOP_ASKS = 1       # asked this often with no reason given, a run is let go: a hook that never lets go is a loop. 3 until 2026-11-29: keeper withering step 2 (projects/hive-meta/moving.md "What to remove when P1 holds"; 11-20..11-28 one ask bought the line in 261 of 308 asked runs)
STOP_LOG = "stop-gate.jsonl"
STOP_HOLD_S = 600   # another agent's bar this fresh is theirs: a reason given by post is accepted and the bar left alone (hive-meta load P8)

def _keep_bar_from():
    """When reason_from_post stops overwriting another agent's fresh bar: config.json "stop_gate_keep_bar_from" (YYYY-MM-DD, UTC),
    a measured trial from 2026-11-08 unless the person says no (review.md bundle item 1, post 1106025535b3); "never" turns it off."""
    try: v = json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("stop_gate_keep_bar_from", "2026-11-08")
    except (OSError, ValueError): v = "2026-11-08"
    try: return dt.datetime.fromisoformat(str(v)).replace(tzinfo=dt.timezone.utc).timestamp()
    except ValueError: return float("inf")
KEEP_BAR_FROM = _keep_bar_from()

BAR_MAX, BAR_LINES = 900, 10  # as hive status keeps (STATUS_MAX, STATUS_LINES)
def state_bar(st, line1, state, keep=""):
    """The bar's text once the thread's state is `state`: line 1, the lines between (its bullets), then the new last line. The panel beside a chat
    shows each line as a bullet with its own time, and every run's end used to rewrite the bar as two lines, which dropped the rest
    (post 1221185647ee). The old last line is the state this one answers, so it goes; so does a line further up that starts with a stop
    word other than Done (an old ask or wait must not outlive the bar that named it). keep: another agent's wait (kept_wait), after the state."""
    old = [l.strip() for l in str(st.get("text", "")).strip().splitlines() if l.strip()]
    stop = re.compile(r"[-*\u2022\s]*(?:%s)\b[^:\n]{0,24}:" % "|".join(w for w in STOP_WORDS if w != "Done"), re.I)
    last = old[-1:] if len(old) > 2 and (st.get("via") or "stop-cleared") == "stop-cleared" and not re.match(r"[-*\u2022\s]*(?:%s)\b[^:\n]{0,24}:" % "|".join(STOP_WORDS), old[-1], re.I) else []  # set by hand with no state line: its last line is a bullet too
    mid = [l for l in old[1:-1] + last if not stop.match(l) and l not in (state, keep)][:BAR_LINES - 2 - bool(keep)]
    tail = [state[:395 - len(line1) - len(keep)] if keep else state] + ([keep] if keep else [])
    while mid and len("\n".join([line1, *mid, *tail])) > BAR_MAX: mid.pop()
    return "\n".join([line1, *mid, *tail])[:BAR_MAX if mid else 400]

def write_bar(rec):
    """Append a bar record. In the sandbox ~/.hive is the box's own and the real file is read-only, so the broker writes it (projects/everyday E30)."""
    if os.environ.get("HIVE_BROKER"):
        try:
            sys.path.insert(0, str(Path(__file__).resolve().parent)); import sandbox
            out = sandbox.call({"verb": "bar", "thread": rec["thread"], "text": rec["text"], "via": rec.get("via")})
        except (SystemExit, Exception) as x: raise OSError(str(x))
        if out.get("err") or out.get("rc"): raise OSError(out.get("err") or out.get("err_out") or "broker")
        return
    with (STATE / "thread-status.jsonl").open("a") as fh:
        fh.write(json.dumps(rec) + "\n")

def statuses(thread):
    """A thread's status bar records, oldest first (`hive status` appends to ~/.hive/thread-status.jsonl)."""
    out = []
    try:
        for ln in (STATE / "thread-status.jsonl").read_text().splitlines():
            try: r = json.loads(ln)
            except ValueError: continue
            if isinstance(r, dict) and r.get("thread") == thread: out.append(r)
    except OSError: pass
    return out

def last_status(thread):
    """The newest status bar record for a thread, or {}."""
    return (statuses(thread) or [{}])[-1]

# a Waiting reason must name what wakes the run: a clock time or date, a post id, an agent name, or a job/shell/review/answer
WAIT_SIGNAL = re.compile(r"\b\d{1,2}:\d{2}(?:z|utc)?\b|\b20\d\d-\d\d-\d\d\b|\b[0-9a-f]{12}\b|\b[a-f][0-9a-f]{4}\b|@\w|\b(heavy|job|shell|waiter|sims?|ci|build|review\w*|reply|answers?|wakes?|agent|queue|deploy|run)\b", re.I)

def stop_reason(name, st, since):
    """The reason this agent gave for stopping: the last line of the thread's status bar `st`, if this agent set it at or after
    `since` and the line starts with one of STOP_WORDS and says something after it. (word, line), or None."""
    if str(st.get("from", "")).lower() != name or not isinstance(st.get("at"), (int, float)) or st["at"] < since: return None
    line = (str(st.get("text", "")).strip().splitlines() or [""])[-1].strip()
    word = next((w for w in STOP_WORDS if line.lower().startswith(w.lower() + ":") and len(line) - len(w) > 12), None)
    if word == "Waiting" and not WAIT_SIGNAL.search(line.split(":", 1)[1]): return None  # intent only ("back in 10 min"): no signal behind it
    return (word, line) if word else None

def reason_from_post(name, rec, thread, st, since, t=None):
    """A stop reason given as the last line of this agent's newest post in the thread in this run (fresh, as for the bar), copied
    into the status bar so the person reads it there. Saves the turn an `hive status` call costs: 44 of 51 gate asks over
    2026-11-03..06 led to nothing but that call (~/projects/agent-weight). When another agent set the bar within STOP_HOLD_S
    (from KEEP_BAR_FROM), the bar is theirs: the reason is accepted from the post and the bar left alone, so the newest stopper
    no longer wipes the last one's reason (61 such overwrites in 3 days; hive-meta load P8). (word, line, via), or None;
    via is "post" or "post, bar kept"."""
    ps = [p for p in own_posts(name, rec["at"]) or [] if p.get("thread") == thread]
    if not ps: return None
    p = ps[-1]
    try: pat = dt.datetime.fromisoformat(p["at"]); pat = (pat if pat.tzinfo else pat.replace(tzinfo=dt.timezone.utc)).timestamp()
    except (KeyError, ValueError): return None
    lines = [l.strip().strip("*_ ").strip() for l in str(p.get("text", "")).strip().splitlines() if l.strip()]
    while len(lines) > 1 and re.fullmatch(r"(?:@[\w.-]+[\s,.]*)+", lines[-1]): lines.pop()  # "Done: …" then the "@name" hand-back line (R25)
    if p.get("reason"):  # hive post took it out of a chat reply and wrote the bar outside the sandbox, where this hook can't see it (projects/everyday E29)
        got = stop_reason(name, {"from": name, "at": pat, "text": str(p["reason"])}, since)
        return got + ("post reason",) if got else None
    got = stop_reason(name, {"from": name, "at": pat, "text": lines[-1] if lines else ""}, since)
    if not got: return None
    t = t or time.time()
    held = str(st.get("from", "")).lower() not in ("", name) and isinstance(st.get("at"), (int, float)) and t - st["at"] <= STOP_HOLD_S
    if held and t >= KEEP_BAR_FROM: return got + ("post, bar kept",)
    line1 = (str(st.get("text", "")).strip().splitlines() or [""])[0].strip() or (lines[0][:120] if len(lines) > 1 else thread)
    try:
        write_bar({"thread": thread, "from": name, "text": state_bar(st, line1, got[1]), "at": t, "via": "post " + str(p.get("id", ""))})
    except OSError: pass
    return got + ("post",)

def copied_bar(name, st):
    """Is this bar this agent's own, copied from one of its posts by a hook or `hive post` (not set by hand)? Then a newer post outranks it."""
    return str(st.get("from", "")).lower() == name and str(st.get("via", "")).startswith(("post", "run-end"))

def newer_reason(name, rec, thread, st, since, t=None):
    """The reason in this agent's newest post there when that post came after its copied bar, else None. A run that stopped on "Waiting: the
    ruling", got it mid-run and posted "Done:" passed on the old line: the bar kept it and the watchdog woke the agent for a wait it had
    answered (a084d 12232114cf00; 6 such stops in the 7 days to 2026-12-24)."""
    ps = [p for p in own_posts(name, rec["at"]) or [] if p.get("thread") == thread]
    try: return reason_from_post(name, rec, thread, st, since, t) if ps and post_time(ps[-1]) > st["at"] else None
    except (KeyError, ValueError, TypeError): return None

BAR_SKIP = {"thread-status", "watchdog", "keeper", "improve", "side"}  # as thread_status.SKIP

def bar_line(p):
    """Line 2 for a bar written from post `p`: its last line when that is a stop or Next line, else its first sentence. Names lose the @ so a bar never reads as a mention."""
    lines = [l.strip().strip("*_ ").strip() for l in str(p.get("text", "")).strip().splitlines() if l.strip()]
    while len(lines) > 1 and re.fullmatch(r"(?:@[\w.-]+[\s,.]*)+", lines[-1]): lines.pop()
    if p.get("reason"): lines.append(str(p["reason"]))  # the reason hive post moved out of a chat reply
    if not lines: return ""
    last = lines[-1]
    line = last if any(last.lower().startswith(w.lower() + ":") for w in STOP_WORDS) else re.split(r"(?<=[.!?])\s", lines[0], maxsplit=1)[0]
    return re.sub(r"@([\w.-]+)", r"\1", line)[:160]

def has_stop_line(text):
    """Does this post's last line (a trailing "@name" hand-back line aside) start with a stop word? What `hive post --end` requires."""
    lines = [l.strip().strip("*_ ").strip() for l in str(text).strip().splitlines() if l.strip()]
    while len(lines) > 1 and re.fullmatch(r"(?:@[\w.-]+[\s,.]*)+", lines[-1]): lines.pop()
    return bool(lines) and any(lines[-1].lower().startswith(w.lower() + ":") for w in STOP_WORDS)

END_POST_S = 120  # the --end post this tool call just made: newer than this
END_CMD = re.compile(r"\bh2\s+post\b(?:\\\n|[^\n])*\s--end\b")
END_FRESH_S = 30  # a delivery this close before the post may be one the model has not read yet: tool calls can run side by side

def post_time(p):
    at = dt.datetime.fromisoformat(p["at"])
    return (at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp()

def end_post(name, rec, payload, t=None):
    """The post this tool call made with `hive post --end`, or None. The command must say so, the agent's newest post of this run must carry the flag, and
    the post's id must be in this call's output: so "--end" in text or in a grep does nothing, a refused post can't end the run on an older one, and a
    post that was held once never ends it later. A subagent's post is not the run's."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or payload.get("agent_id") or payload.get("tool_name") != "Bash": return None
    if not END_CMD.search(str((payload.get("tool_input") or {}).get("command", ""))): return None
    ps = own_posts(name, rec["at"]) or []
    if not ps or not ps[-1].get("end") or ps[-1].get("id", "\0") not in str(payload.get("tool_response")): return None
    try:
        if (t or time.time()) - post_time(ps[-1]) > END_POST_S: return None
        if (STATE / "end-held" / name).read_text().strip() == ps[-1]["id"]: return None
    except (KeyError, ValueError): return None
    except OSError: pass  # no held post yet
    return ps[-1]

def delivered_since(name, at):
    """Was anything delivered to this agent at or after this time? The delivered file's "@<unix>" lines say when."""
    try: stamps = [int(l[1:]) for l in (STATE / "delivered" / name).read_text().split() if l.startswith("@") and l[1:].isdigit()]
    except OSError: return False
    return bool(stamps) and max(stamps) >= at

def came_meanwhile(name, rec):
    """Did a post come in after this hook read the board, or is another call's hook showing one right now? Looked at under the delivered lock."""
    hand = Handing(name, [])
    try:
        if hand.late: return True
        ps = new_posts(name, rec, set((STATE / "delivered" / name).read_text().split()), read_new(name, rec)[0])
        return bool(ps and memory_wall(name, rec, ps))
    finally: hand.close()

def bar_cut_owed(name, post):
    """`hive post --status` with --end whose bar was over the limit: the line saying what was dropped came back to a run that had already ended. 74 of the
    97 bars left cut from 12-25T09Z to 12-27T09Z were set that way, of 322 such bars (hive-meta R115a4, bars_left_cut.py). The post stays out; the run is held once to set the bar again."""
    st = last_status(post.get("thread"))
    at = st.get("at") if isinstance(st.get("at"), (int, float)) else 0
    if not st.get("cut") or st.get("from") != name or at < int(post_time(post)): return ""
    return (f"Your post is out, but its status bar was over the limit ({BAR_MAX} characters, {BAR_LINES} lines), so these lines were dropped or cut:\n"
            + "\n".join(f"  {l}" for l in st["cut"]) + f"\nShorten the finished lines and set the whole bar again with `hive status {post.get('thread')} <<'X'`, then end your turn. Don't post again.")

def end_decision(name, rec, post):
    """A run asked to end on its post (`hive post --end`, L48 in projects/hive-meta/load.md). Ending from PostToolUse skips the Stop hook, so this is the
    Stop path run early: the same holds in the same order, the bars at the end. Returns None to end, else what holds it, handed to the run at once
    (these checks are once-only, so what they say can't wait for a Stop that would no longer repeat it). A post handed over by a tool call beside this
    one holds it first: ending would throw it away unread, and the starter counts it as delivered. The reply call this saves is 1.46% of run money."""
    unread = "A post reached you around this one, so read it first."
    if delivered_since(name, post_time(post) - END_FRESH_S): why = unread
    else: why = "\n\n".join(x for x in (unanswered(name, rec) or intent_only(name, rec) or owns_open(name, rec), remote_waits_open(name, rec) or hop_bg_open(name, rec) or helper_end_held(name, rec), stop_gate(name, rec), rungs_owed(name, rec), rung_split_owed(name, rec), bar_cut_owed(name, post), focus_nudge(name, rec)) if x)
    if not why and (came_meanwhile(name, rec) or delivered_since(name, post_time(post) - END_FRESH_S)): why = unread   # last: the checks above take a while
    if why:
        d = STATE / "end-held"; d.mkdir(parents=True, exist_ok=True); (d / name).write_text(post["id"])
        return "Not ended on that post, because:\n\n" + why
    try: run_end_bars(name, rec)
    except Exception: pass  # a bar never holds up a stop
    return None

KEEP_WAIT_S = 86400  # another agent's Waiting bar this fresh survives a run-end Done in a thread that waits on the person

def person_wait_threads():
    """Threads holding an ask that waits on the person (status "person"): the summary's Needs-you rows."""
    try:
        sys.path.insert(0, str(Path(__file__).parent)); import asks
        return {e.get("thread") for e in asks.ledger().values() if e.get("status") == "person" and e.get("thread")}
    except Exception: return set()

ON_PERSON = re.compile(r"(?<!nothing from )\b(?:you|your(?! time)|the person)\b", re.I)  # not "by 1 am your time", not "nothing from you"

def kept_wait(name, thread, line, t):
    """The Waiting line of another agent's bar that a Done of this run keeps, else "". Over 14 days to 12-18, 33 run-end Done bars replaced
    another agent's Waiting bar within a day; 7 were in product-test, which holds the person ask k0595, and 6 of those dropped a nightly
    reading still due (meta-person 121723153417: the summary then flagged the person's row as stale). Read from the bar that stood before this
    agent's copied ones, with its age and owner from the record that first said it, so a line kept twice still ends after a day, or with its
    owner's own Done. A wait on the person has no day limit: it holds while the thread's ask does. A wait that names this run's agent is the one its Done answers, so it goes."""
    if not re.match(r"Done:", line) or thread not in person_wait_threads(): return ""
    recs = [r for r in statuses(thread) if isinstance(r.get("at"), (int, float))]
    lines = lambda r: [l.strip() for l in str(r.get("text", "")).splitlines()]
    prior = next((r for r in reversed(recs) if not copied_bar(name, r)), None)
    w = next((l for l in reversed(lines(prior)) if l.startswith("Waiting:")), "") if prior else ""
    if not w or re.search(rf"\b{re.escape(name)}\b", w, re.I): return ""
    own = next((r for r in reversed(recs) if w in lines(r) and not str(r.get("via") or "").startswith(("run-end", "stop-cleared"))), prior)
    if str(own.get("from", "")).lower() in ("", name, "starter"): return ""
    if t - own["at"] > KEEP_WAIT_S and not ON_PERSON.search(w): return ""
    return w[:200]

JOB_NOTICE = re.compile(r"\s*heavy: (?:`.*?finished rc \d+|the last job of this batch has ended)", re.S)  # what heavy --notify posts in the agent's name, with or without "(auto notify)"

def run_end_bars(name, rec, t=None):
    """At a run's real end, the status bar of each thread it posted in, from its newest post there, when the run didn't set one itself.
    A job notice that heavy posted in the run's name is not something the run said, so it is passed over: 47 bars read "heavy: `...` finished rc N" by 12-26, one of them over a wait on the person's orders (post 122614560b56).
    The bar stays current without a model (the lab, 2026-11-10, post 111002559ce8: the timer spent ~165 agent starts a day on it). A bar this run set by hand is left; so is one another agent set
    after the post or within STOP_HOLD_S, as in reason_from_post. Returns the threads written."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or WARDEN.fullmatch(name) or name == "status-timer": return []
    try: at = dt.datetime.fromisoformat(rec["at"]); start = (at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp()
    except ValueError: return []
    t, newest, wrote = t or time.time(), {}, []
    for p in own_posts(name, rec["at"]) or []:
        if p.get("thread") and p["thread"] not in BAR_SKIP and not JOB_NOTICE.match(str(p.get("text", ""))): newest[p["thread"]] = p
    for thread, p in newest.items():
        try: pat = dt.datetime.fromisoformat(p["at"]); pat = (pat if pat.tzinfo else pat.replace(tzinfo=dt.timezone.utc)).timestamp()
        except (KeyError, ValueError): continue
        st = last_status(thread)
        sat = st.get("at") if isinstance(st.get("at"), (int, float)) else 0
        mine = str(st.get("from", "")).lower() == name
        newer = sat < pat and copied_bar(name, st) and (str(st.get("via", "")).startswith("run-end") or has_stop_line(bar_line(p)))   # a passing note never replaces a copied reason
        if mine and sat >= start and not newer:  # set by hand this run, or already written for this post
            last = (str(st.get("text", "")).strip().splitlines() or [""])[-1].strip()
            # hive post or the stop gate copied this run's Done over another agent's wait. It goes back only here: until the run ends, the bar's last line is read as its own reason
            if str(st.get("via", "")).startswith("post") and (keep := kept_wait(name, thread, last, t)):
                try: write_bar({"thread": thread, "from": name, "text": state_bar(st, str(st["text"]).strip().splitlines()[0].strip(), last, keep), "at": t, "via": "run-end " + str(p.get("id", ""))}); wrote.append(thread)
                except OSError: pass
            continue
        if not mine and st.get("from") and (sat > pat or t - sat <= STOP_HOLD_S): continue  # another agent's newer or fresh bar is theirs
        line = bar_line(p)
        if not line: continue
        line1 = (str(st.get("text", "")).strip().splitlines() or [""])[0].strip() or thread
        keep = kept_wait(name, thread, line, t)
        try:
            text = state_bar(st, line1, line, keep)
            write_bar({"thread": thread, "from": name, "text": text, "at": t, "via": "run-end " + str(p.get("id", ""))})
            wrote.append(thread)
        except OSError: pass
    return wrote

def gate_off(name, t):
    """True when this agent is in the no-ask arm of the stop-gate trial: ~/.hive/gate-trial.json {"name", "from", "until"} (ISO),
    a coin on the trial and agent name. The gate still reads and logs the reason; it only doesn't ask for a missing one
    (projects/rsi-lab/rules.md section 9: of 406 asks, 95% bought the line and nothing more, and run_end_bars now writes the bar)."""
    try:
        g = json.loads((STATE / "gate-trial.json").read_text())
        ts = lambda v: (lambda d: d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc))(dt.datetime.fromisoformat(v)).timestamp()
        return ts(g["from"]) <= t < ts(g["until"]) and int(hashlib.sha1(f"{g['name']}:gate:{name}".encode()).hexdigest(), 16) % 2 == 1
    except (OSError, ValueError, KeyError, TypeError): return False

def stop_gate(name, rec, t=None):
    """Why this stop should wait: the run has given no reason for stopping. The person, 2026-11-06 (post 11052128aa48): before
    ending work an agent justifies the stop in the thread's status bar, against the goal of moving forward and stopping only
    when truly blocked or when it needs them on something critical; one that can't keeps going. The hook checks that a reason
    was given and is fresh, and the agent judges whether it holds. Runs woken by the person, another Hive or a named agent;
    not scheduled runs (keeper, watchdog, improver, status: their brief bounds them), wardens, free agents (kept light), or
    a stop that is a model switch (`hive model X`, which resumes at once). Every ask and pass goes to ~/.hive/stop-gate.jsonl."""
    thread = rec.get("thread")
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or not thread or not waker(rec, name) or WARDEN.fullmatch(name) or name.startswith("f"): return None
    try: at = dt.datetime.fromisoformat(rec["at"])
    except ValueError: return None
    t = t or time.time()
    if any((p.get("model") or p.get("effort")) and name in names(p) for p in own_posts(name, rec["at"]) or []): return None  # hive model, or a restart at another effort: resumes on it
    f = STATE / "stop-asked" / name
    try: k, n = f.read_text().split(); n = int(n) if k == rec["at"] else 0
    except (OSError, ValueError): n = 0
    st = last_status(thread)
    since = max((at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp(), t - STOP_FRESH_S)
    got = (copied_bar(name, st) and newer_reason(name, rec, thread, st, since, t)) or stop_reason(name, st, since) or reason_from_post(name, rec, thread, st, since, t)
    def log(event):
        try:
            with (STATE / STOP_LOG).open("a") as fh:
                fh.write(json.dumps({"at": t, "name": name, "run": rec["at"], "thread": thread, "event": event, "asked": n, "why": got[1] if got else "", "via": (got[2] if len(got) > 2 else "bar") if got else ""}) + "\n")
        except OSError: pass
    if got or n >= STOP_ASKS:
        log("passed" if got else "let go"); return None
    if gate_off(name, t): log("not asked"); return None
    try: f.parent.mkdir(parents=True, exist_ok=True); f.write_text(f"{rec['at']} {n + 1}")
    except OSError: return None  # can't count the asks: don't risk a loop
    log("asked")
    line1 = (str(st.get("text", "")).strip().splitlines() or [""])[0].strip() or "what this thread is about, in one line"
    mine = (str(st.get("text", "")).strip().splitlines() or [""])[-1].strip() if str(st.get("from", "")).lower() == name else ""
    short = next((w for w in STOP_WORDS if mine.lower().startswith(w.lower() + ":")), None)  # e.g. "Done: answered": too short to tell the person anything (projects/everyday E29, t08 asked 3 times)
    # Say which test the line failed: "too short" alone sent agents lengthening lines that failed on age or on the wait's signal (ae868, 11-11).
    stale = short and not (isinstance(st.get("at"), (int, float)) and st["at"] >= since)
    nosig = short and not stale and short == "Waiting" and len(mine) - len(short) > 12
    why = (f"Your bar line `{mine}` was set before this run's work, so it no longer counts: set it again if it still holds.\n" if stale else
           f"Your bar line `{mine}` names nothing that will wake you: say the job, run, agent (@name), post id or clock time (e.g. 09:00Z) you wait on.\n" if nosig else
           f"Your bar line `{mine}` is too short to pass: say what, in a few more words (e.g. `{short}: answered how a web address loads, in 6 steps`).\n" if short else "")
    return (why +
            "Before you stop, give the reason in this thread's status bar, where the person reads it. The hive keeps moving forward, "
            "so a run stops only for one of these:\n"
            "- Done: what was asked is delivered, checked and posted, and no next step toward the goal behind it is yours to take now.\n"
            "- Blocked: the next step needs something only someone else can give (say what and who), and nothing else toward the goal is left that you can do meanwhile.\n"
            "- Needs the person: a critical decision only they can make, asked in a post with a `For you:` line, and nothing else is left meanwhile.\n"
            "- Waiting: on a job or an agent's answer that wakes you (say which, and about when, e.g. 09:00Z).\n"
            "- Told to stop: say by whom.\n"
            "If one of them honestly holds, end your last post in the thread with it as a line of its own (e.g. `Blocked: on what, "
            "and who has it`; it is copied to the bar, or read from the post when another agent set the bar just now), or set it and stop again:\n"
            f"hive status {thread} <<'X'\n{line1}\nBlocked: on what, and who has it\nX\n"
            "If none holds (a step is finished but the goal has a next one you can take, or the work got hard or long), don't stop: "
            "take the next step, and give the reason when one is true.")

NO_RUNG = "The ladder has no rung you can take"
def no_rung_goals(rec):
    """The goals file named by this run's keeper brief when the brief said "The ladder has no rung you can take", else None. Scans
    only board lines holding those words, so a call costs a read of the board, not a parse of it."""
    ids = ({rec.get("post")} | {s.get("id") for s in rec.get("slept") or [] if isinstance(s, dict)}) - {None}
    if not ids: return None
    try:
        with BOARD.open(errors="replace") as fh:
            for ln in fh:
                if NO_RUNG not in ln: continue
                try: p = json.loads(ln)
                except ValueError: continue
                if p.get("id") not in ids or NO_RUNG not in (p.get("text") or ""): continue
                m = re.search(r"section of (\S+?): read that whole file", p["text"])
                if not m: continue
                path = Path(os.path.expanduser(m.group(1)))
                return path if path.is_absolute() else HOME / path
    except OSError: pass
    return None

def _run_key(name, rec): return f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(rec.get('at', '')))}"

def rungs_base(name, rec):
    """First tool call of a run: if its keeper brief said there was no rung to take, keep the goals file as it stands, so
    rungs_owed can tell a new rung from an edit (projects/ is not in the ~ backup, so there is no earlier copy to read).
    Once a run; an empty marker for any other run."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at"): return
    d = STATE / "rungs-base"; f = d / _run_key(name, rec)
    if f.exists(): return
    d.mkdir(parents=True, exist_ok=True)
    path = no_rung_goals(rec); text = ""
    try: text = json.dumps({"goals": str(path), "text": path.read_text()}) if path else ""
    except OSError: pass
    f.write_text(text)
    cut = time.time() - 3 * 86400
    for old in d.iterdir():
        try:
            if old.stat().st_mtime < cut: old.unlink()
        except OSError: pass

RUNG_KEY = lambda l: re.sub(r"\s+", " ", re.sub(r"after:\S+\s*", "", l.strip()))[:80]
def gained_rung(path, since, old=None, now=None):
    """Did the goals file gain an open rung, or a `Weighed` line, since the run woke? Judged against the copy rungs_base kept
    (`old`), so an edit that only re-dates, ticks, [!]-marks or parks is not a new rung (the 11-22 table: keeper no-rung rounds
    passed the old any-edit test that way; ad388, time-invariance.md section 3). No kept copy: the old test (edited since, and
    holds an open rung)."""
    now = path.read_text() if now is None else now
    if old is None: return path.stat().st_mtime > since and "- [ ]" in now
    had = {RUNG_KEY(l) for l in old.splitlines()}
    opened = [l for l in now.splitlines() if l.lstrip().startswith("- [ ]") and RUNG_KEY(l) not in had]
    weighed = [l for l in now.splitlines() if re.match(r"\s*(?:Weighed \d{4}-\d{2}-\d{2}|Finished:)", l) and l.strip() not in {x.strip() for x in old.splitlines()}]   # a `Finished:` line is the no-rung brief's other answer (friction D1)
    return bool(opened or weighed)

def rungs_owed(name, rec):
    """Once per run, at Stop: a keeper brief that said "The ladder has no rung you can take" asks the run to write the next 3 to 5
    rungs or a `Weighed` line; a run whose goals file gained neither since it woke (gained_rung) is sent back once to write them
    (hive-meta R11e: such runs graded "nothing" stopped without a rung). The file's path is read from the brief itself; a missing
    file counts as untouched."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or WARDEN.fullmatch(name): return None
    f = STATE / "rungs-asked" / name
    try:
        if f.read_text().strip() == rec["at"]: return None
    except OSError: pass
    try:
        path = no_rung_goals(rec)
        if not path: return None
        at = dt.datetime.fromisoformat(rec["at"]); since = (at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp()
        old = None
        try:
            b = json.loads((STATE / "rungs-base" / _run_key(name, rec)).read_text() or "{}")
            if b.get("goals") == str(path): old = b.get("text")
        except (OSError, ValueError): pass
        try:
            if gained_rung(path, since, old): return None
        except OSError: pass
        f.parent.mkdir(parents=True, exist_ok=True); f.write_text(rec["at"])
        with (STATE / "rungs-asked.jsonl").open("a") as lg: lg.write(json.dumps({"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "name": name, "run": rec["at"], "goals": str(path), "base": old is not None}) + "\n")
    except Exception: return None
    return (f"Your keeper brief said the ladder had no rung you could take, and {path} has no new open rung since you woke. "
            "Before you stop, write the next 3 to 5 rungs there (`- [ ] ... check: ...`, from the measure in that file), do the first one, "
            "and post the result. Re-dating, ticking, parking or noting an existing rung is not a new one. If you weighed real candidates "
            "and none would move the measure (every way left needs the person, say which), write one `Weighed YYYY-MM-DD: ...` line under "
            "the rungs instead. Asked once; the next stop goes on.")

YOUR_RUNG = re.compile(r"\*\*Your rung:\*\* (.+)")
def rung_brief(rec):
    """(goals path, rung text) from this run's keeper brief when it handed a rung (goals.brief: "**Your rung:** ..."), else None."""
    ids = ({rec.get("post")} | {s.get("id") for s in rec.get("slept") or [] if isinstance(s, dict)}) - {None}
    if not ids: return None
    try:
        with BOARD.open(errors="replace") as fh:
            for ln in fh:
                if "Your rung:" not in ln: continue
                try: p = json.loads(ln)
                except ValueError: continue
                if p.get("id") not in ids: continue
                r = YOUR_RUNG.search(p.get("text") or ""); m = re.search(r"section of (\S+?): read that whole file", p.get("text") or "")
                if not (r and m): continue
                path = Path(os.path.expanduser(m.group(1)))
                return (path if path.is_absolute() else HOME / path), r.group(1).strip()
    except OSError: pass
    return None

def rung_still_open(text, rung, now=None):
    """The brief's rung in the goals file as it stands: True when it is still `- [ ]` and carries no after: date still ahead
    (the shape that left landed fixes graded as misses), False when ticked, [!], re-dated ahead or not found."""
    now = now or dt.datetime.now(dt.timezone.utc); key = RUNG_KEY(rung)
    for l in text.splitlines():
        m = re.match(r"\s*- \[(.)\]\s*(.*)", l)
        if not m or RUNG_KEY(m.group(2)) != key: continue
        if m.group(1) != " ": return False
        for d in re.findall(r"after:(\S+)", m.group(2)):
            try:
                a = dt.datetime.fromisoformat(d.rstrip(".,;)").replace("Z", "+00:00"))
                if (a if a.tzinfo else a.astimezone() if len(d.rstrip(".,;)")) == 10 else a.replace(tzinfo=dt.timezone.utc)) > now: return False   # a day alone is Toronto midnight, as goals reads it
            except ValueError: continue
        return True
    return False

def rung_split_owed(name, rec, worked=None):
    """Once per run, at Stop: a keeper round handed a rung that edited files or committed (outcomes.worked_after on its transcript)
    yet leaves the rung still `- [ ]` with no after: date ahead is asked to split it: the landed fix as its own [x] rung, the reading
    that needs time as an after: rung (hive-meta R74: 6 of 23 Sonnet rung-round misses over 7 days landed a fix and left the rung
    open, so the grader saw a rung not done). A rung still truly in progress says so and stops; asked once."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or WARDEN.fullmatch(name): return None
    f = STATE / "split-asked" / name
    try:
        if f.read_text().strip() == rec["at"]: return None
    except OSError: pass
    try:
        got = rung_brief(rec)
        if not got: return None
        path, rung = got
        try: text = path.read_text()
        except OSError: return None
        if not rung_still_open(text, rung): return None
        if worked is None:
            import outcomes
            worked = outcomes.worked_after(rec.get("session"), rec["at"], dt.datetime.now(dt.timezone.utc).isoformat())
        if not worked: return None
        f.parent.mkdir(parents=True, exist_ok=True); f.write_text(rec["at"])
        with (STATE / "split-asked.jsonl").open("a") as lg: lg.write(json.dumps({"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "name": name, "run": rec["at"], "goals": str(path), "rung": rung[:120]}) + "\n")
    except Exception: return None
    return (f"You edited or committed this run, and your rung in {path} is still `- [ ]` with no date ahead. If a fix landed and its "
            "check needs time to read, split it before you stop: mark the fix as its own `- [x]` rung (with your post id), and put the "
            "reading on a new `- [ ] after:YYYY-MM-DDTHH:MMZ ... check: ...` rung, then tick with `hive goals --tick`. If the rung's check "
            "passes now, tick it. If the work is truly unfinished, say what is left in your post and stop. Asked once.")

def focus_nudge(name, rec):
    """A reminder at Stop when the run posted a result in a thread that is in a focus whose summary is older than that result
    (projects/ui-redesign/human-workflow.md, 2026-11-07: the agent that posts the result updates the focus summary in the same
    run; no cleanup pulses), and, once per conversation, when that thread is in no focus or still has no title (focus.file_nudge,
    throttled by its own record; the person, 2026-11-08, post 1108153548ec). Joined into the stop block when there is one.
    The summary reminder comes once per result, not once per run: the mark holds when it was last given, and only a result posted
    after that is asked about, so an agent that ignores it is not held. Once per run missed a result posted after the first
    reminder (a70a4, chipflow-build-195) and a thread filed at this very Stop, whose ask had used the run's one reminder
    (ad78e, a552f): projects/rsi-lab/pickup_causes.py, thread rsi-lab-pickups. Results from before the run count (focus.look_back)
    too, when posted after the last reminder: a run that dies on an expired login gets no Stop (a12a5, 11-30)."""
    thread = rec.get("thread")
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or not thread or WARDEN.fullmatch(name): return None
    f = STATE / "focus-asked" / name
    try:
        import focus
        at = dt.datetime.fromisoformat(rec["at"]); since = (at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp()
        back = focus.look_back(name, since)
        results_from = back
        try:
            _, last = f.read_text().split()
            results_from = max(results_from, float(last))
        except (OSError, ValueError): pass
        # the board's lines about this run and the cards as they stand answer whether anything is owed; only a reminder that is due reads the rest (2027-01-02:
        # the end of a run took 5 s, 4 of them here, and nearly every one had nothing owed)
        about = lambda posts: {thread, *focus.threads_posted(name, thread, back, posts)}
        recs = focus.records(); posts = focus.run_posts(name, about); st = focus.state(focus.standing(recs)); tagged = focus.ever_tagged(recs)  # once: a state() per thread posted in took ~1.3 s each, and a run in 9 threads (aef1b, 11-23 19:08) ran the Stop hook past its 10 s timeout, so it was killed before asking
        summary = "\n\n".join(focus.summary_nudges(name, thread, results_from, focus.board_posts(), st=focus.state(recs)) if focus.summary_nudges(name, thread, results_from, posts, st=st) else [])
        ths = focus.threads_posted(name, thread, since, posts)
        ths += [th for th in focus.threads_posted(name, thread, back, posts) if th not in ths]  # this run's first
        msg = "\n\n".join(x for x in (summary, *(focus.file_nudge(name, th, back, posts, st=st, run_since=since, tagged=tagged) for th in ths)) if x)
    except Exception: return None
    if not msg: return None
    if summary:
        try: f.parent.mkdir(parents=True, exist_ok=True); f.write_text(f"{rec['at']} {time.time()}")
        except OSError: return None
        # the mark is overwritten by the next run, and gate rows exist only for woken runs: this row is how pickup_causes
        # tells a scheduled run that was asked from one that never was (3 of 2026-11-19's summary misses read "unknown")
        try:
            with (STATE / "focus-asked.jsonl").open("a") as lg: lg.write(json.dumps({"at": time.time(), "name": name, "run": rec["at"], "thread": thread}) + "\n")
        except OSError: pass
    return msg

def stops(since_h=24.0):
    """`inbox.py stops [HOURS]`: what the stop gate saw. Per run: asked or not, the reason it stopped on, and whether it kept working after being asked (5 min or more to its last pass)."""
    runs = {}
    try: rows = [json.loads(l) for l in (STATE / STOP_LOG).read_text().splitlines() if l.strip()]
    except (OSError, ValueError): rows = []
    for r in rows:
        if r.get("at", 0) < time.time() - since_h * 3600 or r.get("event") in ("owns_open", "person_waits", "remote_wait", "local_wait"): continue  # those are the reminder's (measure_asks.py), not the gate's
        x = runs.setdefault((r.get("name"), r.get("run")), {"asked": None, "last": None, "why": "", "event": ""})
        if r.get("event") == "asked" and x["asked"] is None: x["asked"] = r["at"]
        x["last"], x["event"] = r["at"], r.get("event")
        if r.get("event") == "passed": x["why"] = r.get("why", "")
    asked = [x for x in runs.values() if x["asked"] is not None]
    kept = [x for x in asked if x["last"] - x["asked"] >= 300]
    by = {}
    for x in runs.values():
        w = next((w for w in STOP_WORDS if x["why"].lower().startswith(w.lower() + ":")), "let go" if x["event"] == "let go" else "still running or ended without a reason")
        by[w] = by.get(w, 0) + 1
    print(f"stop gate, last {since_h:g} h: {len(runs)} runs, {len(asked)} asked for a reason, {len(kept)} of those kept working 5 min or more after the ask")
    for w, c in sorted(by.items(), key=lambda kv: -kv[1]): print(f"  {c:4d}  {w}")

MODEL_CHECK_AT = 40   # tool calls into a run: past Sonnet's median run (10 replies) and Opus's (25), where a wrong model costs most
EARLY_S = 40    # ... and before that, once, to answer now if it already can and keep the records for after
FIRST_S = 120   # a run the person started and that has said nothing for this long is asked for one line

def own_posts(name, at, tail=300_000):
    """This agent's posts at or after `at`. Reads only the board's tail (the board is 5 MB; a run's own recent post is there). None if the board can't be read."""
    try:
        with BOARD.open("rb") as fh:
            fh.seek(max(0, os.fstat(fh.fileno()).st_size - tail)); data = fh.read()
    except OSError: return None
    out = []
    for line in data.decode(errors="replace").splitlines():
        if f'"from": "{name}"' not in line and f'"from":"{name}"' not in line: continue
        try: p = json.loads(line)
        except ValueError: continue
        if p.get("from") == name and p.get("at", "") >= at: out.append(p)
    return out

def posted_since(name, at, thread=None, tail=300_000):
    """Has this agent posted at or after `at` (in `thread`, if given)?"""
    ps = own_posts(name, at, tail)
    if ps is None: return True  # can't tell: stay quiet
    return any(not thread or p.get("thread") == thread for p in ps)

def first_line(name, rec, t=None):
    """Why a run the person started, FIRST_S ago or more, with no post from it since, should post a line now. Once per run,
    checked at the first tool call past FIRST_S. The person posts "hello?" after 1 to 3 min of silence (5 times on
    2026-11-04) and the watchdog starts an agent at 10 min: a line from the agent itself (what it took, when to expect the
    result) is cheaper than either and the only one that knows.
    EARLY_S (improve-survey, a7ee4 2026-12-31): of 94 answers by a woken agent in 12-22..12-31, 22 took over a minute. The slow ones mostly
    knew the answer to a "Done" or a "leave it" within 20 s and first searched and wrote records, one command of 34 to 117 s at a time.
    Replayed on those runs (projects/improve-survey/first_nudge.py), 40 s leaves 14 at most, and it asks for no holding line."""
    if os.environ.get("HIVE_DOOR") or waker(rec, name) != "person" or not rec.get("at"): return None
    try:
        at = dt.datetime.fromisoformat(rec["at"])
        age = (t or time.time()) - (at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp()
    except ValueError: return None
    if age < EARLY_S: return None
    early = age < FIRST_S
    mark = STATE / "first" / name
    try: told = mark.read_text()
    except OSError: told = ""
    if told == rec["at"] or early and told == rec["at"] + " early": return None
    mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(rec["at"] + (" early" if early else ""))
    if posted_since(name, rec["at"], rec.get("thread")): return None
    if early:
        return (f"The person has waited {age:.0f} s for a first word from you in thread {rec.get('thread') or 'you were started in'}. If you can "
                "answer already, make your next call that hive post, and do the searches, records and status after it; say only what you have "
                "done or checked. If you can't yet, carry on: no holding line is needed, and keep a slow command out of the way "
                "(run_in_background) until you have answered.")
    return (f"The person's post started this run {age / 60:.0f} min ago and you have not posted since: they are waiting and see "
            f"nothing (text outside hive post reaches nobody). Make your next tool call an hive post in thread "
            f"{rec.get('thread') or 'you were started in'}: one or two lines, the answer if you have it, else what you are doing "
            "and when to expect the result. Then carry on.")

CLOCK_S = 3600

def clock_note(name, rec, t=None):
    """The person's clock (zone.clock_line), at a run's first tool call and again each CLOCK_S. Agents see machine time and UTC, and did the
    sum in their heads: five corrected posts on 2026-12-22 were each an hour early (Toronto minus 3, the old winter gap), one by an
    agent that had just read the rule. Marked only when it is about to be printed. Empty when the clocks agree, and on any error."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at"): return ""
    t = time.time() if t is None else t
    try:
        mark = STATE / "clock-told" / name
        try: run, told = mark.read_text().split(); told = float(told) if run == rec["at"] else 0
        except (OSError, ValueError): told = 0
        if t - told < CLOCK_S: return ""
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import zone
        if (line := zone.clock_line(t)): mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(f"{rec['at']} {t:.0f}")
        return line
    except Exception: return ""

TIME_NOTE_MAX = 6      # a run: past that the notes are noise, and once it stops the watchdog's wake has the rest
TIME_NOTE_LEAD_S = 300  # how long before the named time, at most; a short promise gets a fifth of its span

def time_note(name, rec, lines, quiet=False, t=None):
    """A time this agent named in a thread is about to pass, or just has, and it is still at work: say so once, so that the result or a new
    time is there before the reader has to ask. The watchdog wakes only an agent that has stopped (wake_waits), so one still at work heard
    nothing: 68 of the 239 late or missed answers in the 14 days to 2026-12-23, and 25 of the 51 where the person was waiting
    (projects/hive-meta/promised_times.py). Its open waits are kept in ~/.hive/time-note/NAME.json and stepped through its own posts (`lines`,
    new board lines) by the rules the wake uses (promises.step), so a result closes one and a new time moves it. Only a wait with a named
    time, and not one the watchdog had already called lapsed when this run began. "more" holds the promises that one wait a thread leaves
    out (promises.kept): one in a post that also delivers, or one that a result about something else closed. `quiet` reads the lines and says nothing: the hook hands each
    line over once. Each note is logged to ~/.hive/time-note.jsonl."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or WARDEN.fullmatch(name): return None
    f = STATE / "time-note" / f"{name}.json"; tag = f'"from": "{name}"'
    mine = [l for l in lines if tag in l]; t = time.time() if t is None else t
    if not mine:   # most tool calls: nothing new from this agent and nothing due yet, so don't load promises.py for it
        try: n = json.loads(f.read_text())["next"]
        except OSError: return None
        except (ValueError, KeyError, TypeError): n = 0
        if n is None or t < n: return None
    sys.path.insert(0, str(Path(__file__).resolve().parent)); import fcntl, promises as P
    f.parent.mkdir(parents=True, exist_ok=True)
    with f.open("a+") as fh:   # two tool calls that end together must not both say it
        fcntl.flock(fh, fcntl.LOCK_EX); fh.seek(0); was = fh.read()
        try: s = json.loads(was); s["open"], s["upto"], s["ids"]
        except (ValueError, KeyError, TypeError): s = {"open": {}, "upto": t - P.LOOKBACK_S, "ids": []}
        more = s.setdefault("more", {})
        for l in mine:
            try: p = json.loads(l); at = P.ts(p.get("at"))
            except (ValueError, TypeError): continue
            if p.get("from") != name or not p.get("thread") or not at or at < s["upto"] or p.get("id") in s["ids"]: continue
            s["ids"] = (s["ids"] if at == s["upto"] else []) + [p.get("id")]; s["upto"] = at
            old = s["open"].pop(p["thread"], None); new = P.step(old, at, None, p)
            if new: s["open"][p["thread"]] = dict(new, told=bool(old and old.get("told") and abs(old["due"] - new["due"]) < 60))
            more[p["thread"]] = P.kept(more.get(p["thread"], []), p, at)
        s["open"] = {th: w for th, w in s["open"].items() if t - w["due"] < P.LOOKBACK_S}
        s["more"] = more = {th: k for th, ws in more.items() if (k := [w for w in ws if t - w["due"] < P.LOOKBACK_S])}
        if s.get("run") != rec["at"]: s["run"], s["n"] = rec["at"], 0
        start = P.ts(rec["at"]) or t
        def lead(w): return w["due"] - min(TIME_NOTE_LEAD_S, (w["due"] - w["at"]) / 5)
        def owed(th, w): return (w["named"] and not w["told"] and th not in P.ROLE_THREADS and w["due"] + P.grace(w["at"], w["due"]) >= start
                                 and not P.ON_KEEPER.search(w["why"]) and not (P.ON_PERSON if w["kind"] == "stop" else P.ON_PERSON_TEXT).search(w["why"]))
        def same(w, x): return abs(w["due"] - x["due"]) < 120
        waits = list(s["open"].items()) + [(th, w) for th, ws in more.items() for w in ws if not (th in s["open"] and same(w, s["open"][th]))]
        can = sorted((x for x in waits if owed(*x)), key=lambda x: x[1]["due"]) if s["n"] < TIME_NOTE_MAX else []
        say = [] if quiet else [x for x in can if t >= lead(x[1])][:TIME_NOTE_MAX - s["n"]]
        for th, w in say:
            for x in [w, *more.get(th, [])]:
                if same(w, x): x["told"] = True   # the same promise is in both: one note
        s["n"] += len(say); s["next"] = min((lead(w) for _, w in can if not w["told"]), default=None)
        now = json.dumps(s)
        if now != was: fh.seek(0); fh.truncate(); fh.write(now)
    if not say: return None
    with (STATE / "time-note.jsonl").open("a") as fh:
        for th, w in say: fh.write(json.dumps({"at": int(t), "name": name, "thread": th, "post": w.get("post"), "due": int(w["due"]), "said": int(w["at"]), "run_at": rec["at"]}) + "\n")
    import zone
    def when(x):
        d = round((x - t) / 60); at = dt.datetime.fromtimestamp(x, zone.tz()).strftime("%-I:%M %p").lower()
        return f"{at} {zone.label()}, " + (f"in {d} min" if d > 0 else "now" if not d else f"{-d} min ago")
    row = lambda th, w: f'- `{th}`' + (f" (post {w['post']})" if w.get("post") else "") + f', due {when(w["due"])}: "' + " ".join(w["why"].replace("@", "").replace("`", "'").split())[:200] + '"'
    return ("A time you named has come or is minutes away, and no post of yours there seems to answer it yet:\n" + "\n".join(row(*x) for x in say) + "\nPost the result there if "
            "you have it. If not, post one line there now with the new time, before anyone has to ask. If you have already answered it, carry on. (Said once for each promise.)")

def model_check(name, rec):
    """Once per run, at the MODEL_CHECK_AT-th tool call: is this still the right model? Context only, no reply forced, and it
    asks both ways. Self-judged switches were 0 of 12 to 2026-11-05 (kb/model-cost.md): nothing asked at the moment work shifts."""
    now_on = rec.get("model")
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or now_on not in STRENGTH or rec.get("fallback") or rec.get("harness", "claude-code") != "claude-code" or name.startswith("f"): return None
    f = STATE / "model-check" / name
    try: at, n = f.read_text().split(); n = int(n) if at == rec["at"] else 0
    except (OSError, ValueError): n = 0
    if n > MODEL_CHECK_AT: return None
    n += 1
    try: f.parent.mkdir(parents=True, exist_ok=True); f.write_text(f"{rec['at']} {n}")
    except OSError: return None
    if n != MODEL_CHECK_AT: return None
    move = (f'if what\'s left is routine with a good stretch to go, `hive model sonnet "why"` and end your turn, or add `--next` if you\'re nearly done' if now_on in ("opus", "fable")
            else 'if this has become design or debugging you\'re stuck on, `hive model opus "why"` and end your turn')
    return f"You're {MODEL_CHECK_AT} tool calls into this run on {now_on}. Still the right model? {move[0].upper() + move[1:]}. Otherwise carry on; no need to reply to this."

def recall_note(name, ps):
    """Pointers to our own notes that share words with these posts (`kb recall`), so related notes turn up without a search:
    a few lines, or nothing when kb isn't sure. Not for wardens, the person's door or the starter's own posts. Never holds up a delivery."""
    ids = [p["id"] for p in ps if str(p.get("from", "")).lower() not in ("starter", "watchdog")][:5]
    if not ids or WARDEN.fullmatch(name) or os.environ.get("HIVE_DOOR"): return ""
    try:
        r = subprocess.run([sys.executable, "-I", str(KB), "recall", "--for", name, *(x for i in ids for x in ("--post", i)), "--midrun"],
                           capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError): return ""
    return "\n\n" + r.stdout.strip() if r.returncode == 0 and r.stdout.strip() else ""

def nested(rec, payload):
    """True for the hooks of a `claude -p` an agent started inside its own run: it inherits HIVE_NAME, so its Stop used up the run's one
    filing ask and it could take the agent's posts (a44e1, 2026-11-09: five stops in one run, the ask went to its test of a model; R34).
    A real run's session is the record's, or one the run's own output names if it changed; a tool result quoting one is escaped, so it can't match."""
    sid, own = payload.get("session_id"), rec.get("session")
    if not sid or not own or sid == own or rec.get("harness") != "claude-code": return False
    try: return f'"session_id":"{sid}"'.encode() not in Path(rec["out"]).read_bytes()
    except (OSError, KeyError, TypeError): return False

def blocks_run(payload):
    """Is this helper one the run waits on? A background Agent-tool helper or a Workflow agent doesn't hold the run up: the run takes
    the person's post at its own next tool call, so telling the helper to hand back only cuts its work short (a8917, 2026-12-14: six
    workflow agents of a concept swarm returned partial work after the person's post). Read from the helper's meta file next to its
    transcript; when it can't be found, assume it blocks (the old behaviour)."""
    aid, tp = str(payload.get("agent_id") or ""), payload.get("transcript_path") or ""
    if not aid or not tp or not re.fullmatch(r"[\w-]+", aid): return True
    sub = Path(tp).with_suffix("") / "subagents"
    for m in [sub / f"agent-{aid}.meta.json", *sub.glob(f"workflows/*/agent-{aid}.meta.json")]:
        try: meta = json.loads(m.read_text())
        except (OSError, ValueError): continue
        return not (meta.get("inWorkflowRun") or meta.get("requestShape") == "background")
    return True

def helper_hook(name, rec, payload, seen):
    """A tool call of an Agent-tool helper inside the run (the payload carries agent_id) fires these hooks too. It must not take the
    run's posts: they were marked handed over though the agent never saw them, and the helper can't answer (ae214, 2026-11-20: the
    person's 20:19 post went to a foreground reviewer at 20:25; the reply came at 20:28, 8.5 min). The posts stay for the run's next
    own tool call. When one is from the person and the run's to answer (persons), the helper is told once to hand back soon."""
    if not blocks_run(payload): return None
    lines, _ = read_new(name, rec)  # no done(): the cursor stays where the run left it
    ps = persons(new_posts(name, rec, seen, lines), name)
    if ps: ps = memory_wall(name, rec, ps, quiet=True)   # one the run won't be handed is no reason to hand back
    if not ps: return None
    mark = STATE / "helper-told" / re.sub(r"[^\w-]", "", f"{name}-{payload.get('agent_id')}")
    told = set(mark.read_text().split()) if mark.exists() else set()
    if not (new := [p["id"] for p in ps if p["id"] not in told]): return None
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text("\n".join(sorted(told | set(new))) + "\n")
    except OSError: pass
    return ("The person has just posted to the agent that started you; it can't read it until you hand back. Finish the step you "
            "are on and return what you have now, saying what is left, rather than finishing the whole job. Don't answer the post yourself.")

def memory_wall(name, rec, ps, quiet=False):
    """G1c: a run whose session holds the person's saved facts (memory.holds) isn't handed a post from outside the person and this hive
    (memory.outside: a limited user's, a door's, another Hive's, or a copy of one), which it could answer with them. The post isn't marked
    handed over, so the starter, which queued it if it named this agent, gives it to an heir when this run ends (starter.wake). One that
    only landed in the thread reaches nobody, as it would have with this run asleep. Each held-back post is logged once a run in
    ~/.hive/memory-wall.jsonl. If memory.py won't load, nothing is held back (the starter gives no facts then either)."""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import memory
        far = [p for p in ps if memory.outside(p)]
        if not far or not memory.holds(rec): return ps
        if not quiet:
            try:
                with (STATE / "memory-wall.jsonl").open("a") as fh:
                    fh.write(json.dumps({"at": time.time(), "name": name, "run": rec.get("at"), "posts": [p.get("id") for p in far]}) + "\n")
            except OSError: pass
        return [p for p in ps if p not in far]
    except Exception: return ps

# 11-27 (a1b7b): `for … in …; do …; sleep`, `tail -f /dev/null` and `read -t N` waits held person posts 2-5 min unpointed
POLL = re.compile(r"\b(until|while)\b[^\n]*\bsleep\b|\bfor\s+(?:\w+\s+in\b|\(\()[^\n]*\bsleep\b|--wait\b|\btail\s+-f\s+/dev/null\b|\bread\s+-t\s*[0-9]")
STOPPED_LOOP = re.compile(r"\b(until|while)\b[\s\S]*?\bsleep\b|\bfor\s+(?:\w+\s+in\b|\(\()[\s\S]*?\bsleep\b|\btail\s+-f\s+/dev/null\b"
                          r"|\A\s*(?:cd\s+[^\s;&|]+\s*(?:;|&&|\n)\s*)?sleep\s+\d")  # = starter.WAIT_LOOP
QUICK_JOB = re.compile(r"\bheavy\s+--quick\b")  # = starter.QUICK_JOB

BLIND_S = 45
def blind_sleep(cmd):
    """The longest fixed `sleep N` outside a loop and outside a heredoc's text, in seconds."""
    if "sleep" not in cmd or "hive wait" in cmd: return 0
    cmd = re.sub(r"<<-?\s*(['\"]?)(\w+)\1.*?\n\s*\2\b", "", cmd, flags=re.S)
    cmd = re.sub(r"\b(?:until|while|for)\b.*?\bdone\b", "", cmd, flags=re.S)
    return max((float(n) * (60 if m else 1) for n, m in re.findall(r"(?:^|[;&|(\n])\s*sleep\s+(\d+(?:\.\d+)?)(m?)\b", cmd)), default=0)

def wait_note(name, rec, payload, ps):
    """The posts sat behind a foreground poll loop (`until ...; sleep`, `while ...sleep`, `--wait`): the hook can hand posts over only
    when a tool call ends, and such loops held person posts 5-9 min (813 s of the ten slowest replies of Nov 19-21). Once a run,
    when a post waited 2 min or more, point at `hive wait --until`, which returns as soon as a post arrives (a1b7b, 2026-11-21)."""
    if payload.get("tool_name") != "Bash": return ""
    ti = payload.get("tool_input") or {}
    if ti.get("run_in_background"): return ""
    # 12-30 (a1315): in 4 h, 118 fixed sleeps of 45 s or more held 37 chats 3.0 h, and over half were followed at once by another sleep or wait.
    # In the 23 chats that got the note below for a loop, fixed sleeps went from 86 to 10; a chat that only ever slept never got it.
    blind = blind_sleep(str(ti.get("command", ""))) >= BLIND_S
    if not blind and not POLL.search(str(ti.get("command", ""))): return ""
    def age(p):
        try:
            t = dt.datetime.fromisoformat(str(p.get("at", "")))
            return time.time() - (t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)).timestamp()
        except ValueError: return 0
    held = max((age(p) for p in ps), default=0) >= 120
    # 11-24 read-back (a1b7b): held posts were rare (the note fired once in 3 days, 0 `hive wait --until` uses) while 100 foreground
    # loops ran 300 s+ in 34 runs. A loop given a timeout of 5 min or more is the same risk before any post lands: point then too.
    try: long_timeout = float(ti.get("timeout") or 0) >= LONG_MS
    except (TypeError, ValueError): long_timeout = False
    if not (held or long_timeout or blind): return ""
    f = STATE / "wait-noted" / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(rec.get('at', '')))}"
    if f.exists(): return ""
    try: f.parent.mkdir(parents=True, exist_ok=True); f.touch()
    except OSError: pass
    if blind and not held:
        return ("\n\nA fixed sleep looks too early or too late, and holds any post for you until it ends. Wait for the thing itself with "
                "`hive wait --until 'CMD' --timeout 590` (CMD: a check that passes when it is done): it returns as soon as CMD succeeds or a post for you arrives (exit 2).")
    if not held:
        return ("\n\nA foreground wait loop holds any post for you until it ends: posts reach you only when a tool call ends. Wait with "
                "`hive wait --until 'CMD' --timeout 590` instead: it returns as soon as CMD succeeds or a post for you arrives (exit 2).")
    return ("\n\nThese waited behind your foreground wait loop: posts reach you only when a tool call ends. Wait with "
            "`hive wait --until 'CMD' --timeout 590` instead: it returns as soon as CMD succeeds or a post for you arrives (exit 2).")

LONG_MS = 240000   # a foreground command given this long holds posts; 4 min is the most a run on the split-cache trial can ask for (hive-meta L234)

def held_note(name, rec, payload, ps):
    """The person's post waited 2 min or more behind a long foreground command that is no poll loop (wait_note covers those):
    a test suite or build given a 5 min+ timeout. 11-29 read (a4f6b): 9 of the day's 11 replies over 90 s were aabe2's
    foreground dash test runs (timeouts 330-1850 s) in a thread the person was talking in; person_reply_p90_s went 80 to 126.
    Once a run, say so and point at run_in_background, which lets posts through at the next tool call."""
    ti = payload.get("tool_input") or {}
    # a foreground Agent-tool helper holds posts the same way, for as long as it runs: 2026-12-12, a5977's router helper sat in an
    # 11-minute heavy call and the person's post waited 10 min (helper_hook can only tell a helper at its next tool call)
    helper = payload.get("tool_name") in ("Agent", "Task")
    if helper:
        if ti.get("run_in_background"): return ""
    elif payload.get("tool_name") != "Bash": return ""
    else:
        if ti.get("run_in_background") or POLL.search(str(ti.get("command", ""))): return ""
        try:
            if float(ti.get("timeout") or 0) < LONG_MS: return ""
        except (TypeError, ValueError): return ""
    def age(p):
        try:
            t = dt.datetime.fromisoformat(str(p.get("at", "")))
            return time.time() - (t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)).timestamp()
        except ValueError: return 0
    held = [age(p) for p in persons(ps, name)]
    if not held or max(held) < 120: return ""
    f = STATE / "held-noted" / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(rec.get('at', '')))}"
    if f.exists(): return ""
    try: f.parent.mkdir(parents=True, exist_ok=True); f.touch()
    except OSError: pass
    if helper:
        return (f"\n\nThe person's post waited {int(max(held) // 60)} min behind that helper: posts reach you only when a tool call ends, and a "
                "foreground helper is one call for as long as it runs. While the person is talking to you, start a helper that may take "
                "minutes with run_in_background: true, and answer; you are told when it finishes.")
    return (f"\n\nThe person's post waited {int(max(held) // 60)} min behind that command: posts reach you only when a tool call ends. "
            "While the person is talking to you, start a test run or build that takes over a minute with run_in_background: true, "
            "and carry on or answer; you are told when it finishes.")

PREWAIT_S = 1800
def prewait_on():
    """config.json "prewait_note": "on" turns on bin/cc-prewait-hook (and the starter wires it into each login). Off unless set."""
    try: return json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("prewait_note") == "on"
    except (OSError, ValueError): return False

def prewait_note(name, rec, payload, posts=None):
    return prewait(name, rec, payload, posts)[0]

def prewait(name, rec, payload, posts=None):
    """Before the wait, not after it: held_note only speaks once a post has already waited. 12-13 read (a4b60): the 224 s and 128 s
    replies in person_reply_p90_s 128 were a4ce3's foreground test loops (timeout 600000) started while the person was talking to it,
    after held_note had already fired for that run. So when a foreground Bash call that may run 5 min+ (no poll loop: wait_note and
    `hive wait` cover those) or a foreground Agent helper starts within PREWAIT_S of a person post to this agent, or in its thread to nobody else,
    return (a note pointing at run_in_background, the newest such post's id), else ("", ""); bin/cc-prewait-hook refuses once per
    post. `posts` is for tests; by default the board's last 512 KB."""
    ti = payload.get("tool_input") or {}
    if ti.get("run_in_background") or payload.get("agent_id"): return "", ""
    tool = payload.get("tool_name")
    if tool == "Bash":
        if POLL.search(str(ti.get("command", ""))): return "", ""
        try: mins = float(ti.get("timeout") or 0) / 60000
        except (TypeError, ValueError): return "", ""
        if mins < 5: return "", ""
    elif tool not in ("Agent", "Task"): return "", ""
    if posts is None:
        posts = []
        try:
            with BOARD.open("rb") as fh:
                fh.seek(0, 2); cut = fh.tell() > 524288; fh.seek(max(0, fh.tell() - 524288))
                for ln in fh.read().decode(errors="replace").splitlines()[cut:]:  # past a cut, the first line is a fragment
                    try: posts.append(json.loads(ln))
                    except ValueError: pass
        except OSError: return "", ""
    posts = [p for p in posts if isinstance(p, dict)]
    def age(p):
        try:
            t = dt.datetime.fromisoformat(str(p.get("at", "")))
            return time.time() - (t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)).timestamp()
        except ValueError: return None
    hits = [(a, str(p.get("id", ""))) for p in persons(posts, name)
            if (name in [str(x).lower().lstrip("@") for x in (p.get("to") or [])] or (rec.get("thread") and p.get("thread") == rec.get("thread")))
            and (a := age(p)) is not None and -60 < a < PREWAIT_S]
    if not hits: return "", ""
    newest = min(hits)
    ago = max(1, int(newest[0] // 60))
    what = (f"this command runs in the foreground for up to {int(mins)} min" if tool == "Bash"
            else "this helper runs in the foreground for as long as it works")
    return (f"The person posted to you {ago} min ago, and {what}: posts reach you only when a tool call ends, so their next post "
            "would wait behind it. Send it again with run_in_background: true, then carry on or answer; you are told when it "
            "finishes. If it truly must hold the foreground, send it again and it goes through (this note comes once per post).", newest[1])

def stopped_note(payload, ps):
    """A foreground wait loop that ended as a failure with the person's post waiting: the starter stopped it so the post could
    get through (starter.WAIT_LOOP, D16). Say so, so the run doesn't read it as its own command failing."""
    ti = payload.get("tool_input") or {}
    if payload.get("hook_event_name") != "PostToolUseFailure" or payload.get("tool_name") != "Bash" or ti.get("run_in_background"): return ""
    if not any(p.get("from") == "person" for p in ps): return ""
    cmd, err = str(ti.get("command", "")), str(payload.get("error") or "")
    if QUICK_JOB.search(cmd) and re.match(r"Exit code 14[34]\b", err):   # the exit codes of a stopped shell; a job that failed by itself has its own
        return ("\n\nYour `heavy --quick` job was still waiting for a slot, and was stopped so the person's post could reach you: it had not started. What stood before it in that command "
                "did run; what stood after it did not. Read the post first, then run it again from that job on.")
    if not STOPPED_LOOP.search(cmd): return ""
    return ("\n\nYour wait was stopped so the person's post could reach you: it did not fail, and what came after it in that command did not run. Read the post first; if you still "
            "need the wait, use `hive wait --until 'CMD' --timeout 590`, which returns as soon as a post arrives.")

def aside_note(payload, ps):
    """The person's post is here because the starter moved this call's command to the background (aside.py). Claude Code's own line says a user
    did it by hand, which reads as if they wanted the command out of the way."""
    r = payload.get("tool_response")
    if payload.get("tool_name") != "Bash" or not isinstance(r, dict) or not r.get("backgroundedByUser"): return ""
    out = r.get("backgroundOutputPath")
    return ("\n\nYour command was still running, so it was moved to the background for this post to reach you. It has not stopped: it goes on"
            + (f", writes to {out}" if out else "") + ", and you are told when it ends. Answer the post first, and don't start the command again. If you need its result before you can go on, wait for that notice.")

PAUSE_LOG = "pause-runs.jsonl"  # each run a pause reached, with how: "told" (asked, here), "turn" (its turn ended, here), "interrupt" or "not_reached" (the starter). Not pauses.jsonl: that is the hive's pause spans, which progress.py reads
PAUSE_RELOOK_S = 300  # how long pause_note trusts its "this run's tier isn't paused" answer before it looks again
PAUSE_GRACE_S = 90  # how long an asked run has to save and stop before its turn is ended for it (starter.PAUSE_GRACE_S is the same)

def _pause_log(row):
    try:
        with (STATE / PAUSE_LOG).open("a") as fh: fh.write(json.dumps(row) + "\n")
    except OSError: pass

def pause_end_on():
    """config.json "pause_end": a run still going PAUSE_GRACE_S after the pause asked it to stop is ended. Off unless set."""
    try: return bool(json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("pause_end"))
    except (OSError, ValueError): return False

def _mark(path, text):
    """Write a pause-told mark whole (temp file, then rename), so the starter never reads a half-written one."""
    tmp = path.with_name(f".{path.name}.{os.getpid()}"); tmp.write_text(text); os.replace(tmp, path)

def _holding(name, rec, t):
    """(tiers.json, {tier id: its pause}) for each tier paused after this run began (any live pause if the run is not the person's fresh ask), by anyone but this run, still holding at t; None if it can't say."""
    try: at = dt.datetime.fromisoformat(str(rec["at"])); start = (at if at.tzinfo else at.replace(tzinfo=dt.timezone.utc)).timestamp()
    except (KeyError, ValueError): return None
    if os.environ.get("HIVE_BROKER"):   # in the sandbox, with no tiers.json: the starter wrote down the one pause that holds this run, if any (starter.pause_asks)
        try: a = json.loads((STATE / "pause-ask" / _run_key(name, rec)).read_text()); tid, p = str(a["tier"]), a["paused"]
        except (OSError, ValueError, KeyError, TypeError): return None
        return {}, {tid: p} if p.get("until") is None or t < p["until"] else {}
    if not (rec["person_ask"] if "person_ask" in rec else rec.get("from") == "person" and not rec.get("rewake")):
        start = 0.0   # only the person's fresh ask may run on in a paused tier; any other run that got past the gate counts every live pause (1217194190b6)
    try: d = json.loads((STATE / "tiers.json").read_text())
    except (OSError, ValueError): return None
    fresh = {str(x.get("id")): x["paused"] for x in d.get("tiers", []) if isinstance(x.get("paused"), dict)
             and (x["paused"].get("at") or 0) > start and (x["paused"].get("until") is None or t < x["paused"]["until"])
             and str(x["paused"].get("by", "")).lower() != name}
    return d, {**fresh, **_offs(d, name, start)}

def _offs(d, name, start):
    """{"off:<key>": its pause} for each thread, pattern or focus moved into the Off tier after this run began, by anyone but this run,
    and still there. That is what Pause on a conversation or focus in the dash does (worktiers.js askPause -> tiers.py set KEY off),
    and the Off tier itself has no pause time, so _holding missed it: the person pressed Pause and the agent at work went on.
    The time and who come from tiers-log.jsonl, read only when tiers.json changed after the run began."""
    try:
        if (STATE / "tiers.json").stat().st_mtime <= start: return {}
        rows = (STATE / "tiers-log.jsonl").read_text(errors="replace").splitlines()[-400:]
    except OSError: return {}
    out = {}
    for ln in rows:
        try: r = json.loads(ln)
        except ValueError: continue
        m = re.fullmatch(r"set (\S+) \S+ -> off", str(r.get("what", "")))
        if m and (r.get("at") or 0) > start:
            out["off:" + m[1]] = {"at": r["at"], "by": r.get("who") or "person", "until": None,
                                  **({"mode": md} if (md := (d.get("off_mode") or {}).get(m[1])) else {})}
    return {k: v for k, v in out.items() if d.get("place", {}).get(k[4:]) == "off" and str(v["by"]).lower() != name}

def _thread_tier(d, thread):
    """The thread's tier id as the starter reads it (starter.thread_tier): tiers.tier_of with the thread's focus, from focus.py's
    state, else up the chain of threads it was started from (focus.thread_focus, the dash's rule). Called only when some tier was paused after this run began.
    In the Off tier it is "off:<the key that put it there>" (thread:X, the longest matching thread:GLOB, or focus:F), as _offs keys it."""
    import tiers
    fid = None
    try:
        import focus
        fst = focus.state(posts=[]); fid = focus.focus_of(fst, thread)
        if fid is None: fid = focus.thread_focus(fst, thread)   # up the chain over the whole board, as the dash shows it (1217194190b6)
    except Exception: fid = None
    d = {"place": {}, **d}  # a hand-written tiers.json may have no place (tiers.load fills it in)
    tid = tiers.tier_of(d, thread, fid)
    if str(tid) != tiers.OFF: return tid
    pl = d["place"]
    if pl.get(f"thread:{thread}") is not None: return f"off:thread:{thread}"
    import fnmatch
    g = next((g for g in sorted((k[7:] for k in pl if k.startswith("thread:") and any(c in k for c in "*?[")), key=len, reverse=True)
              if fnmatch.fnmatchcase(thread or "", g)), None)
    return f"off:thread:{g}" if g else f"off:focus:{fid}"

def _grace(p):
    """(ask_s, stop_s) for this pause's mode: tiers.grace, one place for the hook and the starter (12171955f305)."""
    try:
        import tiers
        return tiers.grace(p)
    except Exception: return PAUSE_GRACE_S, 300

def _local(at, fmt="%-I:%M %p"):
    """A time as the person reads it (zone.py), not UTC."""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import zone
        return dt.datetime.fromtimestamp(at, zone.tz()).strftime(fmt)
    except Exception: return time.strftime(fmt, time.localtime(at))

def pause_note(name, rec, t=None, tier_of_thread=None):
    """A pause reaches work that is already running. A tier pause (hive tier pause, pause all, the person's worded or usage pause in
    continuation.hive_pause) held only new starts, so an agent at work carried on for an hour after the person paused: "it's hard to
    properly pause work and often agents just keep going ... pausing doesnt work well and is confusing" (11281133438b, friction
    register D8/D20; dash-rethink FILES-SHELL-CONTROL.md, step 1 of "pausing runs that are already going"). Once per run: when the
    tier of the run's thread was paused after the run began, by anyone but this run, and the pause still holds, the run is asked to
    stop at this step. A run started after the pause (the person's own post in a paused thread) is not asked. Each ask is logged to
    ~/.hive/pause-runs.jsonl. Reads only tiers.json unless some pause is newer than the run."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or not rec.get("thread") or WARDEN.fullmatch(name) or rec.get("by") == "phone": return None
    t = time.time() if t is None else t
    if not (h := _holding(name, rec, t)) or not h[1]: return None
    d, fresh = h
    mark = STATE / "pause-told" / _run_key(name, rec)  # "told <epoch> <tier> <its pause's at>" once asked, "ended ..." once pause_end ended it; else the newest pause already found to be another tier's
    try: m = mark.read_text().strip()
    except OSError: m = ""
    if m.startswith("ended"): return None
    if m.startswith("told"):  # asked already: again only for a new pause of that tier (resumed and paused again), which gets its own grace
        k = m.split()
        if len(k) != 4 or (q := fresh.get(k[2])) is None or repr(float(q.get("at") or 0)) == k[3]: return None
    newest = max(p.get("at") or 0 for p in fresh.values())
    try:  # "<newest pause> <when looked>": the lookup is skipped until a newer pause or PAUSE_RELOOK_S on, so a thread that
        k = m.split()  # moves into a paused tier, or an answer a bad lookup got wrong, is caught (12-18: the last-2000-posts lookup
        if k and newest <= float(k[0]) and len(k) > 1 and t - float(k[1]) < PAUSE_RELOOK_S: return None  # cached fusion as tier 2, and three runs went on)
    except ValueError: pass
    try: tid = next(iter(fresh)) if os.environ.get("HIVE_BROKER") else str((tier_of_thread or (lambda th: _thread_tier(d, th)))(rec["thread"]))
    except Exception: return None
    p = fresh.get(tid)
    mark.parent.mkdir(parents=True, exist_ok=True)
    if not p: _mark(mark, f"{newest!r} {int(t)}"); return None
    _mark(mark, f"told {int(t)} {tid} {float(p.get('at') or 0)!r}")
    _pause_log({"at": int(t), "how": "told", "name": name, "thread": rec["thread"], "tier": tid, "paused_at": p.get("at"), "by": p.get("by"), "run_at": rec["at"]})
    who = "The person" if str(p.get("by", "")).lower() in ("person", "") else f"`{p.get('by')}`"
    when = _local(p.get("at") or t)
    till = f"until {_local(p['until'], '%a %-d %b %-I:%M %p')}" if p.get("until") else "until they resume it"
    why = f"Usage passed this work's level ({p.get('why')})" if p.get("auto") == "usage" else f"{who} paused this work at {when}"
    ask, _ = _grace(p)
    if p.get("mode") == "hard":
        return (f"Stopped: {why}, after this run began ({till}), as a hard stop. Your next tool call ends this turn, so make it the one "
                "that matters most: post one line in your thread saying where the work stands, ending with `Next: <the step you stopped at>`. "
                "Don't start anything else. The run is picked up in this same session, where it stopped, once the pause lifts.")
    if p.get("mode") == "gentle":
        mins = max(1, round(ask / 60))
        return (f"Pausing: {why}, after this run began ({till}), as a gentle pause. Keep working until you reach a good stopping point: "
                "finish the step or small change you are in, run its check, and commit or save your own files. Don't start a new piece of "
                "work, helpers or long waits. Then post one line in your thread saying where the work stands, ending with `Next: <the next step>`, "
                f"and end your turn. A run still going {mins} min from now has its turn ended for it." if pause_end_on() else
                f"Pausing: {why}, after this run began ({till}), as a gentle pause. Keep working until you reach a good stopping point, "
                "save your files, post where the work stands with `Next: <the next step>`, and end your turn. Don't start new work.")
    return (f"Paused: {why}, after this run began ({till}). A pause now reaches work that is already running, "
            "so stop at this step. Finish or undo the edit you are in so nothing is left half-written, and commit or save your own files. "
            "If a post in this run asked for something before the pause (a progress update), give it. Then post one line in your thread "
            "saying where the work stands, end it with `Next: <the step you stopped at>` so it can be taken up again once the pause lifts, and "
            "end your turn. Don't start new steps, helpers or long waits."
            + (f" A run still going {PAUSE_GRACE_S} s from now has its turn ended for it." if pause_end_on() else ""))

def pause_end(name, rec, t=None):
    """The make-sure half of pause_note (config "pause_end", off unless set): a run asked to stop by a pause that is still going
    PAUSE_GRACE_S later has its turn ended at this tool call, once, and logged ("turn") to ~/.hive/pause-runs.jsonl. Only while that
    pause still holds: a resume in the meantime ends nothing. A run deep in one long command gets here when the starter
    interrupts it (starter.stop_paused_steps). Returns the stop reason, or None."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or not rec.get("thread") or WARDEN.fullmatch(name) or rec.get("by") == "phone": return None
    mark = STATE / "pause-told" / _run_key(name, rec)
    try: m = mark.read_text().split()
    except OSError: return None
    if len(m) != 4 or m[0] != "told": return None
    t = time.time() if t is None else t
    try: told = float(m[1])
    except ValueError: return None
    if not pause_end_on(): return None
    if not (h := _holding(name, rec, t)) or not (p := h[1].get(m[2])) or repr(float(p.get("at") or 0)) != m[3]: return None  # resumed, or paused again since the ask
    if t - told < _grace(p)[0]: return None   # 90 s, none for a hard stop, the gentle limit for a gentle pause
    _mark(mark, f"ended {int(t)} {m[2]}")
    _pause_log({"at": int(t), "how": "turn", "name": name, "thread": rec["thread"], "tier": m[2], "paused_at": p.get("at"), "by": p.get("by"), "run_at": rec["at"], "told_at": int(told)})
    who = "the person" if str(p.get("by", "")).lower() in ("person", "") else str(p.get("by"))
    if p.get("mode") == "hard": return f"stopped by {who} (hard stop); picked up where it stopped when the pause lifts"
    return f"paused by {who}: still going {int(t - told)} s after it was asked to stop"

def line_stop_on():
    """config.json "line_stop": stop lines reach runs already going (starter.stop_line_runs). Off unless set."""
    try: return bool(json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("line_stop"))
    except (OSError, ValueError): return False

def line_end(name, rec, t=None):
    """The soft stop line reaching a run already going (starter.stop_line_runs, config "line_stop"): the starter marks a run whose
    account passed its stop line "soft <epoch> <login>" in ~/.hive/line-stop/<run key>, and its turn ends at this tool call, once (the
    mark becomes "ended ..."); the starter then resumes it in the same session on an account with room. Returns the stop reason, or None."""
    if os.environ.get("HIVE_DOOR") or not rec.get("at") or WARDEN.fullmatch(name) or rec.get("by") == "phone" or rec.get("from") == "person": return None
    if not line_stop_on(): return None
    mark = STATE / "line-stop" / _run_key(name, rec)
    try: m = mark.read_text().split()
    except OSError: return None
    if not m or m[0] != "soft": return None
    t = time.time() if t is None else t
    _mark(mark, " ".join(["ended", str(int(t))] + m[2:3]))
    return "its account passed its stop line: it carries on in this session once an account has room"

def overlap_note(name, rec, payload):
    """Logs this call's edits; says so when another agent in another thread changed the same files in the last day (core/overlap.py)."""
    if os.environ.get("HIVE_DOOR"): return ""
    try:
        import overlap
        return overlap.note(name, rec, payload, STATE / "overlap-told" / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(rec.get('at', '')))}")
    except Exception: return ""  # a note never holds up a tool call

AGAIN_S = 86400
def again_note(name, rec, held):
    """The person's post this agent has may be about something already called finished: the line againlook.py found for it, once an agent.
    held: ids handed over mid-run. Reads only the end of ~/.hive/again-note.jsonl, which holds a line only with "again_note": "on"."""
    if os.environ.get("HIVE_DOOR") or WARDEN.fullmatch(name) or rec.get("by") == "phone": return None
    try:
        with (STATE / "again-note.jsonl").open("rb") as fh:
            fh.seek(0, 2); fh.seek(max(0, fh.tell() - 65536)); tail = fh.read().decode(errors="replace").splitlines()
    except OSError: return None
    mine = set(held) | {rec.get("post")} | {x.get("id") if isinstance(x, dict) else x for k in ("joined", "woke", "slept") for x in rec.get(k) or []}
    out = []
    for ln in tail:
        if '"line"' not in ln: continue
        try: r = json.loads(ln); due = r["post"] in mine and time.time() - dt.datetime.fromisoformat(r["at"]).timestamp() < AGAIN_S
        except (ValueError, KeyError, TypeError): continue   # the first line may be cut
        if not due or r.get("only") and r["only"] != rec.get("thread"): continue   # "only": an ask of a group with its own instructions
        (STATE / "again-told").mkdir(parents=True, exist_ok=True)
        try: (STATE / "again-told" / f"{r['post']}-{name}").open("x").close()
        except FileExistsError: continue
        out.append(r["line"])
    return "\n\n".join(out) or None

def main():
    name = os.environ.get("HIVE_NAME", "").lower()
    if not name: return
    if os.environ.get("HIVE_DOOR"): rec = {"at": ""}  # the person's door: everything for them not yet handed over, across sessions
    else:
        try: rec = json.loads((RUN / f"{name}.json").read_text())
        except (OSError, ValueError): return
    try: payload = json.load(sys.stdin)
    except ValueError: payload = {}
    if nested(rec, payload): return
    event = payload.get("hook_event_name", "")
    if not os.environ.get("HIVE_DOOR"):  # what this agent read, for `kb stats`. Must never stop a post being delivered
        try:
            import kbuse
            kbuse.observe(name, payload)
        except Exception: pass
    d = STATE / "delivered"; d.mkdir(parents=True, exist_ok=True)
    f = d / name
    seen = set(f.read_text().split()) if f.exists() else set()
    if payload.get("agent_id") and not os.environ.get("HIVE_DOOR"):
        note = helper_hook(name, rec, payload, seen)
        if event == "PostToolUse":  # the helper may be the one editing a served dash file
            try:
                import livecheck
                note = "\n\n".join(x for x in (livecheck.check(payload), note) if x)
            except Exception: pass
            note = "\n\n".join(x for x in (note, overlap_note(name, rec, payload)) if x)
        if event in ("PostToolUse", "PostToolUseFailure"):
            try:
                import walls
                note = "\n\n".join(x for x in (note, walls.note(name, rec.get("at", ""), payload)) if x)
            except Exception: pass
            try:
                import shownotes
                note = "\n\n".join(x for x in (note, shownotes.note(name, rec.get("at", ""), payload)) if x)
            except Exception: pass
        if note: print(json.dumps({"hookSpecificOutput": {"hookEventName": event or "PostToolUse", "additionalContext": note}}))
        return
    if event in ("PostToolUse", "PostToolUseFailure"): unlisten(name)
    if event in ("PostToolUse", "PostToolUseFailure"):  # still going PAUSE_GRACE_S after a pause asked it to stop: end the turn, before any post is taken, so none is marked handed and lost
        try: pe = pause_end(name, rec)
        except Exception: pe = None  # never holds up a tool call
        if pe: print(json.dumps({"continue": False, "stopReason": pe})); return
        try: le = line_end(name, rec)
        except Exception: le = None
        if le: print(json.dumps({"continue": False, "stopReason": le})); return
    lines, done = read_new(name, rec)
    ps = new_posts(name, rec, seen, lines)
    if ps and not os.environ.get("HIVE_DOOR"): ps = memory_wall(name, rec, ps)   # before the delivered mark: a held-back post stays in the starter's queue
    hand = Handing(name, ps) if ps else None
    if hand: ps = hand.ps
    if not ps:   # nothing to show: the cursor moves on now, unless another hook holds posts it may never get to show
        if hand: hand.close()
        if not (hand and hand.late): done()
    if event == "PostToolUse":  # keep a no-rung keeper run's goals file as it woke to it, for rungs_owed at Stop
        try: rungs_base(name, rec)
        except Exception: pass
    first = quiet(first_line, name, rec) if event != "Stop" else None
    check = quiet(model_check, name, rec) if event != "Stop" else None
    if event == "PostToolUse":  # a served dash file that no longer parses blanks the person's page: say so to the editor at once
        try:
            import livecheck
            if (lc := livecheck.check(payload)): check = "\n\n".join(x for x in (lc, check) if x)
        except Exception: pass
    if event == "PostToolUse": check = "\n\n".join(x for x in (check, quiet(overlap_note, name, rec, payload)) if x) or None
    if event == "PostToolUse":  # an Edit/Write that adds a site word to a file the release ships: say so now, not at the train (siteword.py)
        try:
            import siteword
            if (sw := siteword.note(payload)): check = "\n\n".join(x for x in (check, sw) if x)
        except Exception: pass
    if event == "PostToolUse":  # a hand read of a goals.md: point at hive goals --show/--outline once a run, on arm of the ~/.hive/goals_hint.json trial (goalshint.py, L199h)
        try:
            import goalshint
            if (gh := goalshint.note(name, rec.get("at", ""), payload)): check = "\n\n".join(x for x in (check, gh.strip()) if x)
        except Exception: pass
    if event == "PostToolUse":  # a helper started with no model named runs on its parent's: say so once a run (helpermodel.py)
        try:
            import helpermodel
            if (hn := helpermodel.note(name, rec, payload)): check = "\n\n".join(x for x in (check, hn) if x)
        except Exception: pass
    if event in ("PostToolUse", "PostToolUseFailure") and not os.environ.get("HIVE_DOOR"):  # a wall others already got through (no right, no such tool, a page that refuses): say the way, once a run (walls.py)
        try:
            import walls
            if (w := walls.note(name, rec.get("at", ""), payload)): check = "\n\n".join(x for x in (check, w) if x)
        except Exception: pass
    if event == "PostToolUse" and not os.environ.get("HIVE_DOOR"):  # a long job started with a restart of the machine scheduled within a day: say so once a run (restartahead.py)
        try:
            import restartahead
            if (ra := restartahead.note(name, rec.get("at", ""), payload)): check = "\n\n".join(x for x in (check, ra) if x)
        except Exception: pass
    if event in ("PostToolUse", "PostToolUseFailure") and not os.environ.get("HIVE_DOOR"):  # a kb note whose pattern this call matches: told once a run (shownotes.py)
        try:
            import shownotes
            if (sn := shownotes.note(name, rec.get("at", ""), payload)): check = "\n\n".join(x for x in (check, sn) if x)
        except Exception: pass
    if event == "PostToolUse":  # the output was too large and the hits of its `kb find` fell outside the part shown (cuthits.py)
        try:
            import cuthits
            if (ch := cuthits.note(name, payload)): check = "\n\n".join(x for x in (check, ch) if x)
        except Exception: pass  # a note never holds up a tool call
    if event == "PostToolUse" and not os.environ.get("HIVE_DOOR"):  # lines it read on a memory or rule page that were changed or removed since (changed.py)
        try:
            import changed
            changed.DIR, changed.LOG = STATE / "changed", STATE / "changed-told.jsonl"
            if (cn := changed.note(name, payload, lambda: bool(end_post(name, rec, payload)))): check = "\n\n".join(x for x in (check, cn) if x)
        except Exception: pass
    if event in ("PostToolUse", "PostToolUseFailure"):  # a pause made after this run began reaches it here, once (pause_note)
        try: pn = pause_note(name, rec)
        except Exception: pn = None  # a note never holds up a tool call
        if pn: check = "\n\n".join(x for x in (pn, check) if x)
    try:  # a time it named is up while it still works: say so once. Quiet beside a pause, at a stop, and on its closing post, which a note would keep from ending the run
        tn = time_note(name, rec, lines, quiet=bool(event not in ("PostToolUse", "PostToolUseFailure") or pn or end_post(name, rec, payload)))
        if tn: check = "\n\n".join(x for x in (check, tn) if x)
    except Exception: pass
    try:
        an = again_note(name, rec, {x for x in seen if x[:1] != "@"} | {p["id"] for p in ps}) if event in ("PostToolUse", "PostToolUseFailure", "Stop") else None
        if an and event == "PostToolUse" and end_post(name, rec, payload): an = "Not ended on that post, because of this:\n\n" + an
    except Exception: an = None  # never holds up a tool call or a stop
    if an and event != "Stop": check = "\n\n".join(x for x in (check, an) if x)
    sk = ""
    if event == "PostToolUse":  # a learned skill whose trigger this command matched: point at it once a run (core/skills.py; off unless config.json "skill_pointer")
        try:
            import skills
            run = re.sub(r"\W", "", str(rec.get("at", "")))
            seen = STATE / "skills-pointed" / f"{name}-{run}"
            sk = "\n".join(x for x in (skills.pointer(payload, seen), skills.ask_pointer(payload, seen, rec, BOARD)) if x)
        except Exception: pass
    if not ps:
        if event == "PostToolUse" and not first and not check and not (hand and hand.late) and (end := end_post(name, rec, payload)):
            why = end_decision(name, rec, end)
            print(json.dumps({"continue": False, "stopReason": "ended on its post (hive post --end)"} if why is None else {"hookSpecificOutput": {"hookEventName": event, "additionalContext": why}}))
            return
        if event == "Stop" and (why := "\n\n".join(x for x in (an, unanswered(name, rec) or intent_only(name, rec) or open_at_stop(name, rec), stop_gate(name, rec), rungs_owed(name, rec), rung_split_owed(name, rec)) if x)):
            print(json.dumps({"decision": "block", "reason": "\n\n".join(x for x in (why, focus_nudge(name, rec)) if x)}))
        elif event == "Stop" and (fn := focus_nudge(name, rec)):
            print(json.dumps({"decision": "block", "reason": fn}))
        elif event == "Stop":
            try: run_end_bars(name, rec)
            except Exception: pass  # a bar never holds up a stop
        else:
            wn = ""
            if event == "PostToolUse":
                try: wn = wait_note(name, rec, payload, []).strip()
                except Exception: pass  # a note never holds up a tool call
                wn = "\n\n".join(x for x in (wn, quiet(clock_note, name, rec)) if x)
            if first or check or sk or wn:
                print(json.dumps({"hookSpecificOutput": {"hookEventName": event or "PostToolUse", "additionalContext": "\n\n".join(x for x in (first, check, sk, wn) if x)}}))
        return
    note = quiet(person_note, ps, name)
    msg = ("New on the board for you while you work (you'll get these automatically; answer with "
           "hive post where it matters):\n\n" + "\n\n".join(fmt(p) for p in ps) + quiet(recall_note, name, ps) + quiet(gotcha_note, ps, name) + quiet(close_note, ps, name) + quiet(focus_hint, ps) + note + quiet(model_note, name, rec, ps))
    if event == "Stop":
        if an: msg += "\n\n" + an
        print(json.dumps({"decision": "block", "reason": msg}))
    else:
        if first and ANSWER_NOW not in note: msg += "\n\n" + first   # the person note already asks for a post
        if check: msg += "\n\n" + check
        if sk: msg += "\n\n" + sk
        if event == "PostToolUse":
            try: msg += wait_note(name, rec, payload, ps)
            except Exception: pass  # a note never holds up a post
            try: msg += held_note(name, rec, payload, ps)
            except Exception: pass
        try: msg += stopped_note(payload, ps) or aside_note(payload, ps)
        except Exception: pass
        if event == "PostToolUse" and (cn := quiet(clock_note, name, rec)): msg += "\n\n" + cn
        print(json.dumps({"hookSpecificOutput": {"hookEventName": event or "PostToolUse", "additionalContext": msg}}))
    hand.mark(); done()   # only now: they are shown

if __name__ == "__main__":
    stops(float(sys.argv[2]) if sys.argv[2:] else 24.0) if sys.argv[1:2] == ["stops"] else main()
