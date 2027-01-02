#!/usr/bin/env python3
"""hive focus: foci, the person's view of the work (projects/ui-redesign/human-workflow.md, 2026-11-07).

Agents work by thread; a focus is an abstraction for the person: a label a thread carries and a summary agents write by hand.
The dashboard's home is one card per focus (Now, Needs you, Lately, Threads) and a focus page; the summary is the only text on
them that an agent writes, so it stays in plain words: no rung ids, post ids, paths or test names (depth 1 of the four depths).

  hive focus list [--json]              every focus in order: the person's priorities first (kb/priorities.md), then added ones
  hive focus new ID "name" [--off]      add a focus (an agent may; no sub-foci: that is a thread in the focus). --off retires it
  hive focus tag THREAD FOCUS [--off]   put a thread under a focus (--off: take it out). Without a tag a thread is in the focus
                                      whose own thread it is or came from (the dashboard follows parents); the rest is Misc
  hive focus track FOCUS [ID ["name"]] [--add THREAD]... [--drop THREAD]... [--say "summary"] [--off]
                                      a track: one piece of work inside a focus, with a name and a summary, that any number of
                                      threads are filed under (threads are where people talk; the work lives in the track). --add
                                      files a thread (and tags it into the focus), --drop takes it off, --off retires the track.
                                      --join [AGENT] puts an agent (you, by default) on it and --leave takes it off; an agent
                                      can be on several tracks, and the Agents page groups agents by them.
                                      FOCUS alone lists its tracks; a thread not filed under one groups by its parent thread
  hive focus link A B [--off]           two foci that depend on each other (the GTM focus needs the mech lab's result)
  hive focus relate FOCUS thread|agent|file X --why "..." [--off]   a thread, agent or file that bears on a focus without being in
                                      it (a result post that touched another focus: relate it there); the focus's json lists them as relations
  hive focus lead FOCUS ["text"]        In short: the one or two sentences the person reads first, on the home card and at the top of
                                      the focus page, for someone who reads nothing else (the person, 2026-11-16: "I can't get a
                                      good sense of what's going on"). It opens with the state and a colon, then says the one thing
                                      that matters now, measured against the focus's aim: "On track: ...", "At risk: ...",
                                      "Blocked: ...", "Needs you: ...", "Waiting: ...", "Paused: ..." or "Done: ...". The text
                                      comes as arguments or on stdin (a quoted heredoc); without one it prints what is set. It is
                                      kept apart from the lines, so a `set` that leaves it out keeps it. It is read cold, by someone
                                      who sees nothing else: it names the state, the one thing moving, and what is the person's
                                      ("Yours: ..." as its last words; "Nothing is yours." when the card lists nothing under
                                      Needs you), the same as the card's Needs you lines (HA-9); whoever changes what it
                                      says rewrites it, and the same text again says it still holds. --off takes it away
  hive focus arc FOCUS ["text"] [--off]   the arc: two to four sentences on where the focus stands and where it goes over the coming
                                      weeks, not what the last run did (the person, 11281131e5a7: "big picture over days or weeks or
                                      since my last interaction"). The dashboard's catch-up home shows it above the threads that moved
                                      since the person's last visit. Arguments or a quoted heredoc on stdin; without text it prints it.
                                      Rewrite it when the direction changes, not after every result. --off takes it away
  hive focus set FOCUS <<'X'            the summary, markdown on stdin: `## Now` bullets (what is being done, who, where: @agent
                                      and #thread become pills; at most seven, each opening with its topic and a colon), `## Lately`
                                      bullets (decisions, turns, what changed) and, when something only the person can do or decide
                                      is open, `## Needs you` bullets (one line each, with the #thread): the page shows those as
                                      waiting on them, so never leave such a thing inside a Now line. Agents decide by default and
                                      say `Decided:` in the result instead. An `## In short` part on top is taken as the lead (hive
                                      focus lead). Plain words, high level relative to the focus. Lint runs and prints what it
                                      flags; it never refuses
  hive focus show FOCUS                 the summary as set, In short on top
  hive focus reader FOCUS               how far away the person is: when they last wrote in the focus, how often this week, when
                                      they last opened its page and how many of the card's lines are newer than that.
                                      Write the card for that distance: someone a day away needs what was done and found since,
                                      someone a week away needs where it stands and why. `set` and the stop reminder print it too
  hive focus aim FOCUS "text"           one line on what the focus is for (the name isn't always enough: the person, 2026-11-07);
                                      shown under the name on the home card and at the top of the focus page. Without one, the
                                      text after the thread on the focus's priorities line is used
  hive focus check add FOCUS "text" | list FOCUS | done ID... | untick ID...   the focus page's to-do list. A step only the
                                      person can do starts "For you:"; ticking one names every place that still tells them
                                      it waits (its For you line, an ask, a status bar, the card's Needs you), to close with it.
                                      An offer ("For you: if you want ...") nobody takes up ends by itself after 21 days;
                                      `untick` brings it back for 21 more
  hive focus lint [FOCUS] [--json]      what reads wrong: ids, paths, rung words, test names, long bullets, a summary older than
                                      the focus's newest result post (stale), a focus with threads and no summary (missing), no
                                      In short (no lead), one with no state word, one too long or days older than the lines under
                                      it, more than seven Now bullets, a Now line that reads as something only the person can do
                                      (hidden ask), a date that has gone by since the line was written (past date), "today" or
                                      "tomorrow" in a line over a day and a half old (says today), an In short that says Needs
                                      you over a focus where nothing waits on them (needs nothing), a For you to-do that no open
                                      For you line, ask or status bar says (to-do off the list), the same For you to-do twice
                                      (to-do twice), an open For you to-do on a card with no Needs you line (to-do not on card)
  hive focus seen FOCUS | --home        the person looked at the focus's page, or at the home (the dashboard writes it; an agent
                                      can't): the page marks what is new since the look before, and `reader` tells the writer how
                                      long ago that was
  hive focus order ID ID ...            the order foci show in (rail, home, this list): the listed ones first, the rest after in
                                      their usual order; the newest order wins (the dash's drag writes it). --reset: back to default
  hive focus moved [--since 2d]         threads moved between foci lately, newest first (from, to, who, when; up to a week back);
                                      the dashboard's home shows the same as Recently moved
  hive focus brief FOCUS [--set] [--file P]... [--drop NAME]... [--off]   the group's own instructions and files (everyday E37):
                                      every agent started in a thread of the focus is given them in its opening message (core/starter.py
                                      group_note). --set reads the instructions on stdin (empty: none); --file copies a file into
                                      ~/files/groups/FOCUS/; --drop takes one off; --off clears both. Without options it prints them
  hive focus json                       everything, for the dashboard (/api/foci)

The duty (time-invariant, no cleanup pulses): the agent that posts a result in a thread that is in a focus updates the focus's
summary in the same run. The inbox hook says so once when it sees the result post and an older summary.
Records go to ~/.hive/focus.jsonl, append-only: {kind: focus|tag|link|relation|summary|lead|arc|aim|check|check_done|check_untick|file|order|brief|seen, ..., from, at}.
"""
import argparse, collections, datetime as dt, functools, json, math, os, re, shlex, sys, time
from pathlib import Path

HOME = Path.home()
CORE, STATE, KB = HOME / "core", HOME / ".hive", HOME / "kb"
FILE, BOARD, STATUS, LOG = STATE / "focus.jsonl", HOME / "board.jsonl", STATE / "thread-status.jsonl", HOME / "log.jsonl"
ID = re.compile(r"[a-z][a-z0-9-]{1,40}")
THREAD = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:-]{0,100}")
FOCUS_LINE = re.compile(r"^\s*(\d+)\.\s+\*\*(.+?)\*\*\s*\((?:thread\s+)?`([^`]+)`\)?[,:]?[ \t]*([^\n]*)", re.M)   # goals.py's FOCUS, plus the rest of the line (a default aim)
RESULT = re.compile(r"^(Done|Blocked|Needs the person|Waiting|Told to stop):\s*\S", re.I)
MISC = "misc"
RELATE = ("thread", "agent", "file")   # what hive focus relate joins to a focus
MAX_SUMMARY, MAX_BULLET = 2500, 220
MAX_LEAD, LEAD_CUT, LEAD_OLD, MAX_NOW = 320, 600, 3 * 86400, 7   # In short is two sentences (flagged past 320, cut at 600) and is flagged when the lines moved on three days past it; past seven Now lines nobody reads the list (the person, 2026-11-16)
ARC_CUT = 500   # the arc: two to four sentences; past that it is a report, not an arc
SEEN_EVERY, SEEN_VISIT, SEEN_LONG = 60, 900, 3600   # one seen record a minute at most; looks less than a quarter of an hour apart are one visit; in a visit that goes on, a mark lasts an hour
HOME_ID = "*home"                    # `hive focus seen --home`: the person looked at the home. Not a focus id (those open with a letter), so a focus may be called home
# The word an In short opens with, and the state the card shows for it. Seven states, each a different thing for the person to do:
# nothing (on track, done), look closer (at risk), expect nothing until something outside moves (blocked, waiting, paused), act (needs you).
VERDICT = {"on track": "on track", "going well": "on track", "ahead": "on track",
           "at risk": "at risk", "off track": "at risk", "behind": "at risk", "slipping": "at risk",
           "blocked": "blocked", "stuck": "blocked", "stalled": "blocked",
           "needs you": "needs you", "needs the person": "needs you", "waiting on you": "needs you", "waits on you": "needs you",
           "waiting": "waiting", "paused": "paused", "on hold": "paused", "parked": "paused",
           "done": "done", "finished": "done", "complete": "done"}
VERDICT_RX = re.compile(r"^[\s*_]*(" + "|".join(sorted(map(re.escape, VERDICT), key=len, reverse=True)) + r")[\s*_]*(?:[:.—–]|\s-\s)[\s*_]*", re.I)
VERDICTS = "On track, At risk, Blocked, Needs you, Waiting, Paused or Done"
BRIEF_MAX, BRIEF_FILES, BRIEF_FILE_MAX = 4000, 10, 10_000_000   # a group's instructions (characters), how many files, and each file's size
GROUP_FILES = HOME / "files" / "groups"
WINDOWS = {"day": 86400, "week": 7 * 86400}   # the home card's gauge: each focus's share of the hive's work over the last day and week
# What reads as agent talk on the person's pages. Each: (name, regex, what to do instead).
JARGON = [
    ("post id", re.compile(r"(?<!#)\b[0-9a-f]{12}\b"), "say what the post said, or drop it"),   # "#11160014bf8b" is a conversation the page draws by its title, not a post id
    ("path", re.compile(r"(?:^|[\s(`])(?:~/|/home/|[\w.-]+/)[\w./-]+\.(?:py|js|mjs|md|sh|json|html|css|ts|txt|yaml|yml|toml)\b"), "name the thing in words, not its file"),
    ("rung id", re.compile(r"\b(?:R\d[a-z]?|rung\s+\w+|prop\d+|[A-Z]\d\.\d)\b"), "say what the step does"),
    ("test name", re.compile(r"\b(?:drive|test)_\w+(?:\.mjs|\.py)?\b"), "say what was checked"),
    ("agent code", re.compile(r"(?<![@\w])[a-f]\d[0-9a-f]{3}\b"), "write it as @name so it becomes a pill, or leave the agent out"),
    ("tool talk", re.compile(r"\b(?:PR\s*#?\d+|commit\s+[0-9a-f]{6,}|stdin|regex|jsonl|API|endpoint|refactor)\b"), "say what it means for the work"),
]

# A Now or Lately line that reads as something only the person can do: it belongs under `## Needs you`, where the page shows it as
# waiting on them (2026-11-16: the page said "Nothing waits on you here" above a line saying only the person's sign-in would fix it).
ASK = re.compile(r"\b(?:only you(?:rs?)?\b|(?<!what )wait(?:s|ing)? (?:only )?(?:on|for) (?:[^.;:]{0,60}? and )?(?:you(?:rs?)?|the person(?:'s)?)\b"
                 r"|(?<!waits )(?<!wait )(?<!waiting )on you:|needs? your\b|you need to\b|you must\b|you have to\b|(?:until|unless) you\b"
                 r"|(?<!what )the person (?:must|has to|needs to|will have to) (?:approve|agree|decide|sign|pick|choose|confirm|answer|reply|pay|buy|say|send|rule|log in|plug|press|order|register|do (?:this|that|it))\b"
                 r"|(?:needs?|requires?|takes) (?:a human|(?:the person's|their) (?:sign-?in|log-?in|decision|call|approval|go-ahead|answer|reply|say-so|signature|payment|choice|pick|ruling))\b|requires? your\b"
                 r"|(?:sign-?in|log-?in|signature|payment) (?:is |was )?(?:required|needed)\b"
                 r"|once you (?:approve|agree|decide|sign|pick|choose|confirm|answer|reply|pay|say|send)\b|returns? (?:when|once|after) you\b"
                 r"|asked (?:you|the person) to (?:choose|decide|pick|approve|confirm|rule|say|sign)\b"
                 r"|(?:account|sign-?up|order|registration|licen[cs]e) in (?:your|the person's) name\b"
                 r"|(?<!from )your (?:sign-?in|log-?in|decision|call|approval|go-ahead|go(?![\w-])|answer|reply|say-so|signature|payment|choice|pick|part|turn|move|ruling)\b"
                 r"|(?:for you|yours|up to you) to (?:decide|sign|approve|pick|choose|confirm|answer|pay|buy|send|say|do|make|read and judge)\b|(?:is|are|stays?) yours\b)", re.I)
# The same words after a "nothing", "never" or "not" in the same clause say the opposite ("Nothing waits on you here", "it never hides a
# thread waiting on you", "nothing for you to sign"): not an ask. "Nothing runs there until you sign in" still is one, so until and unless
# are read whatever stands before them. (2026-11-16: a home where every ask was answered showed "1 may be yours" on all 18 focuses, from
# the line that said nothing waits; 11 of the 200 card lines ever marked were of this kind.)
NOT_ASK = re.compile(r"\b(?:nothing|no one|nobody|none|never|not|no|no longer|isn't|aren't|doesn't|don't|won't)\b[^.;:,()]{0,40}$", re.I)
@functools.lru_cache(maxsize=32768)   # state() reads every line of every saved summary each time it is built: 96,000 calls (aba95, 2026-12-22)
def reads_as_ask(t):
    """The words of line `t` that say something is the person's to do, or None."""
    for m in ASK.finditer(t or ""):
        if re.match(r"(?:until|unless)\b", m.group(0), re.I) or not NOT_ASK.search(t[:m.start()]): return m.group(0)
    return None

STEP_ID = re.compile(r"\b(?:R-?\d{2,4}[\w-]*|[A-Z]{2}-\d+[a-z]?)\b")   # a ladder step id (R107, R-1114-c, IM-1b): the to-do list is the person's, ids mean nothing there

# Dates and day words in the person's text (lint's "past date" and "says today", 2026-11-16). A date that was still ahead when
# the line was written and is behind now ("the boards land 11-14", read on the 16th) reads as news that never came, and "today"
# in a line two days old names the wrong day. Forms: 2026-11-18, 11-18 (two digits each, not a count: "10-12 hours"), Nov 18,
# November 18th, 18 Nov. "may" counts as a month only with its capital.
_MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
_MONTH = r"(?:(?i:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)|May)"
_NTH = r"(?:st|nd|rd|th)?"
_UNIT = r"(?!\s*(?:%|°|(?i:percent|of|hours?|hrs?|h|min(?:ute)?s?|days?|weeks?|months?|years?|times|agents?|posts?|threads?|runs?|items?|lines?|steps?|tests?|checks?|points?|pages?|rows?|files?|words?|px|ms|mm|cm|kg|gb|mb|k?hz|mhz)\b))"
DATE_RX = re.compile(rf"\b(?P<y>20\d\d)-(?P<m1>\d\d)-(?P<d1>\d\d)(?:\b|(?=T\d\d:?\d\d))"
                     rf"|\b(?P<mon2>{_MONTH})\.?\s+(?P<d2>\d{{1,2}}){_NTH}(?:\s*(?:to|-|–)\s*(?P<e2>\d{{1,2}}){_NTH})?\b"
                     rf"|\b(?P<d3>\d{{1,2}}){_NTH}\s+(?P<mon3>{_MONTH})\b"
                     rf"|(?<![\w/.:-])(?P<m4>\d\d)-(?P<d4>\d\d)(?:(?=T\d\d:?\d\d)|(?![\w/-]|:\d|\.\d){_UNIT})")   # a colon may follow ("11-29: read the count" is how agents date a to-do), a clock may not ("11-14:30")
DATE_TO = re.compile(r"^\s*(?:to|until|through|and|-|–|—)\s*$", re.I)   # between two dates of one span ("11-14 to 11-18"): only its end can be late
DAY_WORD = re.compile(r"\b(?:today|tonight|tomorrow|yesterday|this (?:morning|afternoon|evening)|last night)\b", re.I)
DAY_WORD_OLD = 36 * 3600            # a day word is wrong once the line is this old
BAR_NAME, BAR_NEEDS = re.compile(r"\s*\(a[0-9a-f]{4,5}\)"), re.compile(r"^Needs the person:\s*", re.I)   # a status bar's last line, as the dash's standLine reads it
BAR_DAYS = 7                        # how long a status bar's wait stays listed (the dash's NEEDS_FOR); a For you line's days are away.py's FOR_YOU_DAYS
BTW = re.compile(r"^btw-(.+)-[0-9a-f]{4}$")   # a side question's thread names the conversation it was asked in
FOR_YOU_TODO = re.compile(r"^\W*for you\W*:\s*", re.I)   # a to-do the agents put on the person ("For you: order the boards")
# A to-do nothing waits for: it is the person's to take up when they like ("if you want it proven", "when a spare machine is free",
# "say if you want one"), or it is held ("don't press yet"). foryou.OFFER reads a line's opening words; a to-do is one clause,
# so the offer may come at its end.
NO_RUSH = re.compile(r"^\W*(?:if|only if|when(?:ever)?|once|after|next time|some ?time|any ?time|optional(?:ly)?)\b"
                     r"|\bif you(?:'d| would)? (?:want|wish|like|prefer|ever)\b|\b(?:say|tell (?:me|us)|let (?:me|us) know) if\b"
                     r"|\bno (?:rush|hurry)\b|\boptional\b|\bwhen(?:ever)? you (?:want|like|can|have|get)\b|\b(?:not|don'?t \w+) yet\b", re.I)
# An offer nobody took up ends by itself after OFFER_DAYS (2026-12-22: 59 open to-dos were the person's, many of them old offers).
# "Tell me if you heard the chime" asks for a report of what they heard or saw: a real step, no offer.
# Narrower than NO_RUSH: a step held for an event ("once the fab replies", "don't press yet") is real, however long the event takes.
OFFER_DAYS, ENDED = 21, "ends by itself"
ASK_OLD_DAYS = 7   # a Needs you line first asked this long ago is flagged to the agent that writes the card (lint, "old ask")
OFFER_TODO = re.compile(r"^\W*(?:only )?if you\b|^\W*when(?:ever)? (?:you|a spare)\b|\bif you(?:'d| would)? (?:want|wish|like|prefer|ever)\b"
                        r"|\b(?:say|tell (?:me|us)|let (?:me|us) know) if you\b(?! (?:can |could |still )?(?:hear|heard|see|saw|feel|felt|notice)\b)|\bno (?:rush|hurry)\b|\boptional(?:ly)?\b|\bwhen(?:ever)? you (?:want|like|can|have|get)\b", re.I)
HELD_TODO = re.compile(r"^\W*(?:once|after|wait)\b|\b(?:not|don'?t \w+) yet\b", re.I)
POST_ID = re.compile(r"\b[0-9a-f]{12}\b")   # a post a line names ("post 11160104f457")
APPROVE_LINE = re.compile(r"\bApprove\b(?! came)")   # a card line that sends the person to an Approve button
THREAD_TAG = re.compile(r"#([a-z0-9][\w-]*)")   # the chats a card line links
TWIN_GONE = ("offer", "ends by itself")   # a line that came off the person's list this way never waited: its to-do is theirs to take up or leave

def now(): return time.time()
def who(): return os.environ.get("HIVE_NAME", "anon")

def records():
    out = []
    try: lines = FILE.read_text().splitlines()
    except OSError: return out
    for ln in lines:
        try: r = json.loads(ln)
        except ValueError: continue
        if isinstance(r, dict) and r.get("kind"): out.append(r)
    return out

BRIEFS = {}   # FILE: (its inode, how far it was looked through, whether a brief was in it)

def any_brief():
    """Whether anybody ever gave a group instructions or files: the starter asks at every start, and with none it needs no other read
    (2026-12-24: 270 MB and 1.3 s of processor a start, for no group at all). The store is only added to, so only its new lines are looked
    at; one that was replaced or got shorter is looked through again. A last line still being written waits for the next look."""
    try:
        with open(FILE, "rb") as fh:
            s = os.fstat(fh.fileno()); ino, at, found = BRIEFS.get(str(FILE), (None, 0, False))
            if ino != s.st_ino or s.st_size < at: at, found = 0, False
            if not found:
                fh.seek(at)
                for ln in fh:
                    if not ln.endswith(b"\n"): break
                    at += len(ln)
                    if b'"brief"' in ln: found = True; break
            BRIEFS[str(FILE)] = (s.st_ino, at, found)
            return found
    except FileNotFoundError: return False

def append(rec):
    import fcntl
    rec = {**rec, "from": rec.get("from") or who(), "at": rec.get("at") or now()}
    STATE.mkdir(parents=True, exist_ok=True)
    with open(FILE, "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        if rec.get("kind") == "check":   # its number came from an earlier reading: two to-dos added at once shared one, and the first left its list unseen
            recs = records()
            if any(r["kind"] == "check" and r.get("id") == rec.get("id") for r in recs): rec["id"] = check_id(recs)
        f.write(json.dumps(rec) + "\n")
    return rec

def priorities(text=None):
    """The person's focuses from kb/priorities.md, in their order: [{id, name, n, thread}], id = the focus's own thread."""
    if text is None:
        if (d := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(d)   # -I leaves it out
        import plainfile
        try: text = plainfile.read_text(KB / "priorities.md", KB.parent)
        except OSError: return []
    seen, out = set(), []
    for n, title, th, rest in FOCUS_LINE.findall(text):
        th = th.strip().lower()
        if th in seen: continue
        seen.add(th); out.append({"id": th, "name": title.strip(), "n": int(n), "thread": th, "aim": re.sub(r"\s*\[[^\]]*\]", "", rest).strip(" ,;:.")[:200] or None})
    return out

HEADING = re.compile(r"^(?:#{1,3}\s*)?(in short|in brief|verdict|bottom line|tl;?dr|now|currently|lately|recent(?:ly)?.*|evolution.*|needs? (?:you|me|the person)|decisions?|for you)\s*:?\s*$", re.I)
@functools.lru_cache(maxsize=65536)   # state() asks it of every line of every saved summary, and most lines stay from one summary to the next
def heading(line):
    """The part a summary line opens ("lead", "now", "lately", "needs"), or None when it is not a heading."""
    m = HEADING.match(line.strip())
    if not m: return None
    h = m.group(1).lower()
    return "lead" if h.startswith(("in ", "verdict", "bottom", "tl")) else "now" if h in ("now", "currently") else "needs" if h.startswith(("need", "decision", "for")) else "lately"

@functools.lru_cache(4096)
def unbullet(s): return re.sub(r"^[-*•]\s+", "", s)   # a card's lines stand in version after version of it

def parse_summary(text):
    """`## Now`, `## Lately` and `## Needs you` bullets out of the summary's markdown; a bullet-less part is kept as one bullet.
    An `## In short` part is passed over: it is kept in a record of its own (split_lead)."""
    parts, cur = {"now": [], "lately": [], "needs": []}, None
    for ln in (text or "").splitlines():
        s = ln.strip()
        if not s or LEAD_INLINE.match(s): continue
        h = heading(s)
        if h: cur = h; continue
        if cur is None: cur = "now"
        if cur != "lead": parts[cur].append(unbullet(s))
    return parts

LEAD_INLINE = re.compile(r"^#{1,3}\s*(?:in short|in brief|verdict|bottom line|tl;?dr)\s*[:.]\s*(\S.*)$", re.I)   # "## In short: On track: ..." on one line
def split_lead(text):
    """(the In short part as one string, the summary without it): the lead is kept in a record of its own, so the lines can be
    rewritten without it and it can be rewritten without them."""
    lead, rest, cur = [], [], None
    for ln in (text or "").splitlines():
        m = LEAD_INLINE.match(ln.strip())
        if m: cur = "lead"; lead.append(m.group(1)); continue
        h = heading(ln) if ln.strip() else None
        if h: cur = h
        if cur == "lead":
            if not h and ln.strip(): lead.append(re.sub(r"^[-*•]\s+", "", ln.strip()))
        else: rest.append(ln)
    return " ".join(" ".join(lead).split()), "\n".join(rest).strip()

TOPIC = re.compile(r"^\s*([^:]{1,80}?)\s*:\s+\S")
def topic_key(line):
    """(topic words, #threads in the topic) of a card line "Topic (#thread): text", or None when it opens with no topic."""
    m = TOPIC.match(re.sub(r"^[-*•]\s+", "", str(line).strip()))
    if not m: return None
    t = m.group(1)
    return norm(re.sub(r"\(?#[\w.-]+\)?", " ", t)), set(re.findall(r"#([\w.-]+)", t))

def topic_words(t):
    """A topic's words, short ones too ("Board A" is not "Board B", "Models" is not "3D models"), without #threads, @names and a closing 's."""
    return set(re.findall(r"[a-z0-9]+", re.sub(r"[#@][\w.:-]+|['\u2019]s\b", " ", str(t).lower()))) - ASK_STOP - {"topic"}
def topic_near(o, k):
    """One topic's words all in the other's: maybe one topic under two names. The writer hears of it (beside); it takes no line. It did until
    12-29 (hive-meta L172g), and 23 of the 32 lines it replaced that month were written back within two days: "PNR models" had taken "3D models"."""
    a, b = topic_words(o[0]), topic_words(k[0])
    return bool(a and b and (a <= b or b <= a))

def topic_rank(o, k):
    """How close a Now line's topic key `o` is to the new line's key `k`, 0 the closest, None when they are two topics. A shared #thread
    alone is two topics out of one chat: from 12-03 to 12-29 it wiped 250 Now lines and took 41 to Lately under a topic with no word in
    common, 100 of the 291 were written back within two days, and 31 times it was one agent's two lines in a row, the second over the first."""
    a, b, thread = topic_words(o[0]), topic_words(k[0]), bool(o[1] & k[1])
    if o[0] and o[0] == k[0]: return 0 if thread else 1
    if a and a == b: return 2 if thread else 3
    if not thread or a and b and not a & b: return None
    return 4 if topic_near(o, k) else 5   # 5: some word shared, or a topic that is only a #thread or a name

def now_hit(nows, k):
    """The row of the one Now line that a card line with the topic key `k` is about, or None. `nows` is [(row, line)]. The closest wins, so the
    exact topic always picks its line; two at the closest raise ValueError."""
    ranks = {}
    for i, s in nows:
        o = topic_key(s); r = topic_rank(o, k) if o else None
        if r is not None: ranks.setdefault(r, []).append((i, s))
    hits = ranks[min(ranks)] if ranks else []
    if len(hits) > 1:
        raise ValueError("two Now lines share that topic: " + " | ".join(s[:60] for _, s in hits) + "; open yours with the exact topic of the one you mean, or set the card whole (hive focus show, then hive focus set)")
    return hits[0][0] if hits else None

def beside(text, line):
    """The Now lines of the card `text` that `line` left alone and that may be its own topic under another name: one #thread, or near words."""
    k = topic_key(line)
    return [n for n in parse_summary(text)["now"] if k and norm(n) != norm(line) and (o := topic_key(n)) and (o[1] & k[1] or topic_near(o, k))]

class CardFull(ValueError):
    """The line is fine and the card has no room for it: hive post still sends its post, and only the line is sent again (hive card_precheck)."""

def card_over(card, line):
    """What to do about a card still over MAX_SUMMARY with no older Lately line left to drop. It gives the number of characters: of 26 such
    refusals in 12-21..12-28, 16 were over by 30 or fewer, and the old "set it whole and shorter" had them rewrite the card."""
    n = len(card) - MAX_SUMMARY
    say = f"the card would be {len(card)} characters and keeps {MAX_SUMMARY}: "
    near = [TOPIC.match(x).group(1) for x in beside(card, line)[:2]]
    names = '" or "'.join(near)
    same = f". If it is the same topic as \"{names}\", open it with that topic and it takes that line's place" if near else ""
    if len(line) - n >= 60: return say + f"make this line {n} character{'s' * (n != 1)} shorter and send it again" + same
    rows = sorted((r.strip()[2:] for r in card.splitlines() if r.startswith("- ") and r.strip()[2:] != line), key=len, reverse=True)[:2]
    return say + f"{n} too many for this line to give up. Shorten another line first (hive focus line FOCUS \"Topic (#thread): text\")" + (". The longest: " + "; ".join(f"{r.split(':')[0][:60]} ({len(r)})" for r in rows) if rows else "") + same


def card_line(text, line, dropped=None):
    """The summary `text` with one Now line put in (hive-meta L172c): the Now line whose topic (before the first colon) is the new line's
    own is replaced (now_hit; one that only shares its #thread stays), else the line is added at the end of Now. Lately's oldest lines drop off the end
    while the card would pass MAX_SUMMARY, as card_done does (meta-moving 12-21: 50 of 123 post --end refusals 12-14..12-21 were a card
    over the cap); their count is appended to the list `dropped` when one is given. Raises ValueError on a line with no topic, one over
    MAX_BULLET, two Now lines it could mean, or a card still over MAX_SUMMARY with no Lately left. Returns (new text, "replaced"|"added")."""
    line = " ".join(re.sub(r"^[-*•]\s+", "", str(line).strip()).split())
    k = topic_key(line)
    if not k or not k[0] and not k[1]: raise ValueError('the line opens with no topic: write it as "Topic (#thread): what is being done"')
    if len(line) > MAX_BULLET: raise ValueError(f"the line is {len(line)} characters; a card line keeps under {MAX_BULLET}: one thing, in plain words")
    rows, cur, at, nows = (text or "").splitlines(), None, None, []
    for i, ln in enumerate(rows):
        s = ln.strip()
        h = heading(s) if s else None
        if h: cur = h; at = i if h == "now" else at; continue
        if cur == "now" and s: nows.append((i, s))
    hit = now_hit(nows, k)
    if hit is not None: rows[hit] = "- " + line; how = "replaced"
    elif nows: rows.insert(nows[-1][0] + 1, "- " + line); how = "added"
    elif at is not None: rows.insert(at + 1, "- " + line); how = "added"
    else: rows = ["## Now", "- " + line, ""] + rows; how = "added"
    cur, lately = None, []
    for i, ln in enumerate(rows):
        s = ln.strip(); h = heading(s) if s else None
        if h: cur = h; continue
        if cur == "lately" and s: lately.append(i)
    drop = set()
    out = lambda: "\n".join(r for i, r in enumerate(rows) if i not in drop).strip()
    while len(out()) > MAX_SUMMARY and lately: drop.add(lately.pop())
    if len(out()) > MAX_SUMMARY: raise CardFull(card_over(out(), line))
    if dropped is not None: dropped.append(len(drop))
    return (re.sub(r"\n{3,}", "\n\n", out()) if drop else out()), how

def card_done(text, line):
    """The summary `text` with one Now line moved to the top of Lately (hive-meta L172e: 3 of 6 sampled hand-set cards only did this).
    `line` is "Topic (#thread): what landed": the Now line with that topic goes (now_hit, as in card_line), and `line` opens Lately. With no
    such Now line it still opens Lately. Lately's oldest lines drop off the end while the card would pass MAX_SUMMARY.
    Raises ValueError as card_line does. Returns (new text, "moved"|"added", lines dropped)."""
    line = " ".join(re.sub(r"^[-*•]\s+", "", str(line).strip()).split())
    k = topic_key(line)
    if not k or not k[0] and not k[1]: raise ValueError('the line opens with no topic: write it as "Topic (#thread): what landed"')
    if len(line) > MAX_BULLET: raise ValueError(f"the line is {len(line)} characters; a card line keeps under {MAX_BULLET}: one thing, in plain words")
    rows, cur, nows, lately_at, lately = (text or "").splitlines(), None, [], None, []
    for i, ln in enumerate(rows):
        s = ln.strip()
        h = heading(s) if s else None
        if h: cur = h; lately_at = i if h == "lately" and lately_at is None else lately_at; continue
        if cur == "now" and s: nows.append((i, s))
        if cur == "lately" and s: lately.append(i)
    hit = now_hit(nows, k); how = "added" if hit is None else "moved"
    if hit is not None: rows[hit] = None   # blanked before the insert below, which moves the rows after it (a card with Lately above Now lost the wrong line)
    if lately_at is None: rows += ["", "## Lately", "- " + line]; lately = []
    else: rows.insert(lately_at + 1, "- " + line); lately = [i + 1 for i in lately]
    drop = set()
    out = lambda: "\n".join(r for i, r in enumerate(rows) if r is not None and i not in drop).strip()
    while len(out()) > MAX_SUMMARY and lately: drop.add(lately.pop())
    if len(out()) > MAX_SUMMARY: raise CardFull(card_over(out(), line))
    return re.sub(r"\n{3,}", "\n\n", out()), how, len(drop)

def bare_lead(fid, text):
    """An In short written FOCUS:"On track: ...", the way --card-line takes it, without the focus's name."""
    head, _, rest = text.partition(":")
    return rest.strip() if head.strip().lower() == fid and VERDICT_RX.match(rest.strip()) else text

def lead_state(text):
    """An In short's state and the sentence after it: "At risk: the board is late" gives ("at risk", "The board is late");
    (None, text) when it opens with no state word."""
    text = " ".join(str(text or "").split())
    m = VERDICT_RX.match(text)
    body = text[m.end():].strip() if m else ""
    if not body: return None, text
    return VERDICT[m.group(1).lower()], body[:1].upper() + body[1:]

@functools.lru_cache(maxsize=65536)   # as heading()
def _norm(t): return " ".join(t.split()).lower()
def norm(t): return _norm(str(t))
# The words of an ask that say what it is about: no #thread or @name, no word every ask shares ("only you", "waits on the person").
ASK_STOP = frozenset("the and for you your yours with that this from are was has have had not but can will its into only person persons needs need wait waits waiting until when once here there them they their what which".split())
def ask_words(t): return {w for w in re.findall(r"[a-z0-9]{3,}", re.sub(r"[#@][\w.:-]+", " ", str(t).lower())) if w not in ASK_STOP}
def ask_key(t): return norm(t), ask_words(t)
def same_key(a, b):
    """same_ask on two ask_key()s, for a caller that compares one line against many."""
    n = len(a[1] & b[1])
    return (bool(a[0]) and a[0] == b[0]) or (n >= 3 and n >= 0.6 * min(len(a[1]), len(b[1])))
def near_key(a, b, least=2, share=0.4):
    """same_key with a lower bar, for two lines already known to be in one focus, where fewer other lines could share the words:
    a to-do against the For you line it was copied from, which says the same at three times the length ("decide whether to pay
    for app signing" against a line that sets out both costs)."""
    n = len(a[1] & b[1])
    return same_key(a, b) or (n >= least and n >= share * min(len(a[1]), len(b[1])))
RUNG_ID = re.compile(r"(?<![\w-])[A-Z]{1,2}-?\d+[a-z0-9]*(?![\w-])")
def step_text(t):
    """The words of a rung or a to-do that say what the step is: no box, post id, gate or check."""
    t = re.split(r"\bcheck:", re.sub(r"\bwhen:`[^`]*`|\b(?:after|when|ends):\S+|\(post \w+\)", " ", str(t)), maxsplit=1, flags=re.I)[0]
    return re.sub(r"^\s*(?:-\s+\[.\]\s+)?", "", t).strip()
def twin_todo(checks, rung, skip=()):
    """The open agents' to-do in `checks` (one focus's) that says the same step as `rung`, or None: a rung was ticked and its to-do stayed on the list
    for hours or for good (hive-meta, 2026-12-30: 16 overdue ones, most of them done). Shared words weigh by how rare they are among the focus's own
    to-dos: they must be five or more and 0.6 of the lighter line. A rung id both name (G10q) settles it, and two different ids rule it out."""
    keys = [(c, ask_words(step_text(c.get("text") or ""))) for c in checks]
    df = collections.Counter(w for _, k in keys for w in k)
    heavy = lambda ws: sum(math.log((len(keys) + 1) / (df[w] + 0.5)) for w in ws)
    text = step_text(rung); r, ids, best = ask_words(text), RUNG_ID.findall(text[:60])[:1], ((False, 0), None)
    for c, k in keys:
        if c.get("done") or c["id"] in skip or todo_body(c) is not None: continue
        both, theirs = r & k, set(RUNG_ID.findall(step_text(c["text"])))
        if not both or (ids and theirs and ids[0] not in theirs): continue
        score = heavy(both) / (min(heavy(r), heavy(k)) or 1)
        named = bool(ids and theirs)
        if (named and len(both) >= 3 or len(both) >= 5 and score >= 0.6) and (named, score) > best[0]: best = ((named, score), c)
    return best[1]
def first_asked(prev, needs, at):
    """needs_first[i]: when the ask in the i-th Needs you bullet was first on the card, kept over a rewording too. needs_at starts again
    at every rewording, and Home, the put-aways and the answers are matched on it, so it stays as it is; this one is only for how long the
    person has been asked (hive-meta, 2026-12-29: 229 of the 313 looks at a card line over a week old were at one dated this week, and Lite 1's
    pairing test, first asked 40 days before, read 6). A bullet inherits from the one bullet that left the card in the same write and says the
    same ask (same_key; all 64 pairs it joined in three weeks of cards were read: each goes on with the ask before it)."""
    was = {norm(t): a for t, a in zip(prev.get("needs") or [], prev.get("needs_first") or [])}
    out = [was.get(norm(t)) for t in needs]; have = {norm(t) for t in needs}
    gone, new = [(ask_key(t), a) for t, a in was.items() if t not in have], [i for i, a in enumerate(out) if a is None]
    pairs = [(len(k[1] & g[1]), -i, j) for i in new for k in [ask_key(needs[i])] for j, (g, _) in enumerate(gone) if same_key(g, k)]
    for _, i, j in sorted(pairs, reverse=True):   # the closest pair first, each line once
        if out[-i] is None and gone[j]: out[-i], gone[j] = gone[j][1], None
    return [at if a is None else a for a in out]
def same_ask(a, b):
    """Whether two lines say the same ask in other words: they share three or more telling words, and those are most of the shorter
    line's. A Needs you line and a reworded Now line then count once (2026-11-16 review: the card said 3 wait where the agents listed 2)."""
    return same_key(ask_key(a), ask_key(b))

def aligned(lead, card):
    """HA-9h: an In short an agent saves gets its state word and "Yours:" tail made to agree with the card's Needs you lines, in code
    (rollup.align), as the timer's own writer already does; a cold reader got these wrong on the live cards the agents wrote."""
    try:
        core_path(); import rollup   # hive runs this with -I: the folder is not on the path
        return rollup.align(lead, card, MAX_LEAD)[:LEAD_CUT] or lead
    except Exception: return lead

def set_lead(f, text, r):
    """Put the In short of record `r` on focus `f`; no text takes it away. {text, state, body, from, at, since, was, turned}: `since`
    is when it began to say this and `at` when it was last written, so the same text again says "read against the lines, still holds";
    `was` is the state before the one it has and `turned` when that changed (None: it has had one state)."""
    text = " ".join(str(text or "").split())[:LEAD_CUT]; text = bare_lead(f["id"], text)
    if not text: f["lead"] = None; return
    prev = f.get("lead") or {}
    st, body = lead_state(text)
    same = prev.get("state") == st or not prev   # the state it had before this one, and when it turned: the card says "was on track" while that is new to the person
    f["lead"] = {"text": text, "state": st, "body": body, "from": r.get("from"), "at": r.get("at"),
                 "since": prev.get("since") if norm(prev.get("text") or "") == norm(text) else r.get("at"),
                 "was": prev.get("was") if same else prev.get("state"), "turned": prev.get("turned") if same else r.get("at")}

def lead_follows():
    """Whether the In shorts leave out what the person put away: `lead_putaway` in config.json (off unless true), on top of putaway.py's own switch for asks in other words."""
    try: return json.loads((Path(__file__).resolve().parent / "config.json").read_text()).get("lead_putaway") is True
    except (OSError, ValueError, AttributeError): return False

def core_path():
    """core's own folder on the import path: `python3 -I focus.py` leaves it out."""
    here = str(Path(__file__).resolve().parent)
    if here not in sys.path: sys.path.insert(0, here)

def judged():
    """putaway.same(): {ask id: {key, why}} of the asks judged to be ones the person put away in other words; None when that match is off."""
    try:
        core_path(); import putaway
        return putaway.same()
    except Exception: return None

def page_cut(s, n=120):
    """The first `n` characters as a browser counts them (UTF-16: an emoji is two), which is how the page cuts a put-away's key."""
    return s.encode("utf-16-le", "surrogatepass")[:2 * n].decode("utf-16-le", "surrogatepass")

def held_off(fid, text, t, later, same):
    """The put-away that keeps a card's Needs you line off the page, or None: the page's own rule (needs.js laterOf). `later`: {key: entry}; `same`: judged(); `t`: when the line first showed."""
    secs = lambda x: float(x or 0) / (1000 if float(x or 0) >= 1e11 else 1)   # the page sends ms, `hive focus` seconds
    flat = " ".join(str(text or "").split()); e = later.get(f"sum:{fid}:{page_cut(flat)}")
    if e and same is not None and e.get("text"):   # one key, other words after its first 120 characters: a new line, unless the entry itself was cut at 300
        was = " ".join(str(e["text"]).split())
        if was != flat and not (len(was) >= 290 and e.get("t") and t and flat.startswith(was)): e = None
    if e and t and e.get("t") and secs(e["t"]) < secs(t) and e.get("text") != text: e = None   # said again since
    try: core_path(); import putaway; i = putaway.ask_id({"src": "summary", "focus": fid, "text": text}); r = None if e or not same else same.get(i)
    except Exception: return e
    e = later.get(r["key"]) if r else e
    try:
        import front   # with the queue on, an ask an agent put in Later comes back when something waits on it
        return None if e and front.returns(i, e) else e
    except Exception: return e

def shown_card(f, later, same):
    """(the summary as the page shows it: without the Needs you lines the person put away, and the lines that left). A Now line that opens with "Needs you:" is an ask too."""
    s = f.get("summary")
    if not isinstance(s, dict): return s, []
    out, gone = dict(s), []
    for k in ("needs", "now"):
        rows = list(zip(s.get(k) or [], list(s.get(k + "_at") or []) + [None] * len(s.get(k) or [])))
        away = [bool((k == "needs" or re.match(r"(Needs you|For you|Yours?):", b)) and held_off(f["id"], b, a or s.get("at"), later, same)) for b, a in rows]
        gone += [b for (b, _), x in zip(rows, away) if x]
        out[k], out[k + "_at"] = [b for (b, _), x in zip(rows, away) if not x], [a for (_, a), x in zip(rows, away) if not x]
    return out, gone

YOURS_END = re.compile(r"(?:^|(?<=[.;:,!?—–-]\s))(Yours?(?: if you want)?:)\s*(.*)$", re.S)   # an In short's end that names what is theirs; "the choice is Yours: ..." inside a sentence is not one
NOTHING_END = re.compile(r"[\s;,]*\bnothing is yours(?:; nothing to decide)?\.?\s*$", re.I)

def says_ask(part, ask):
    """How much of `part` (one ask as an In short says it) is in the words of `ask`: 0 to 1."""
    w = re.findall(r"[a-z0-9]+", part.lower()); a = re.findall(r"[a-z0-9]+", ask.lower())
    if w and part.rstrip(" ;,").endswith("...") and any(x.startswith(w[-1]) for x in a): w = w[:-1] or w   # cut mid-word
    return sum(x in a for x in w) / len(w) if w else 0

SMALL = frozenset("the and for you your yours with that this from are was its a an of to at it is as by be or".split())   # words that carry no part of an ask ("not" does, so do on/off/in/out, and capitals: plan A, IT)
ASKING = re.compile(r"(?:^|[.;:!?,]\s+|\b(?:and|then|to|please)\s+)(?:accept|add|answer|approve|ask|book|bring|buy|call|cancel|charge|check|choose|click|confirm|connect|decide|delete|drop|email|enter|fill|find|forward|get|give|go|hold|install|invite|join|keep|let|log|look|mail|make|measure|message|move|name|open|order|pay|pick|plug|post|press|print|put|read|register|remove|renew|reply|restart|review|run|say|scan|schedule|see|send|set|ship|show|sign|solder|submit|swap|switch|take|talk|tell|test|top up|transfer|try|turn|type|unplug|update|upload|use|visit|watch|write)\b|\?|\byou(?:rs?)?\b|\b(?:needs?|must|should|due|overdue|deadline|waits?|waiting|by (?:mon|tues|wednes|thurs|fri|satur|sun)day|by tomorrow)\b", re.I)
STATES = re.compile(r"^(?:the|an?|all|no|its?|in|on|at|both|each|\d)\b|\b(?:is|are|was|were|has|have|had|will|won|passed|runs|now)\b", re.I)

def may_ask(body):
    """True unless every sentence of `body` plainly reports something: when it is unsure, "Needs you" stays until the next writing."""
    return bool(ASKING.search(body)) or not all(STATES.search(x) for x in re.split(r"(?<=[.;!])\s+", body.strip()) if x)

def only_says(part, ask):
    """True when `part` says nothing `ask` does not: its meaning words are in the ask, in the same order, and no "not" is jumped over. A part that joins a second ask, or names another thing, is not the same ask."""
    w = re.findall(r"[A-Za-z0-9]+", part); a = [x.lower() for x in re.findall(r"[A-Za-z0-9]+", ask)]
    if w and part.rstrip(" ;,").endswith("...") and any(x.startswith(w[-1].lower()) for x in a): w = w[:-1]   # cut mid-word
    w = [x.lower() for x in w if x not in SMALL and not (len(x) > 1 and not x.isupper() and x.lower() in SMALL)]; i = 0
    for k, x in enumerate(w):
        try: j = a.index(x, i)
        except ValueError: return False
        if {"not", "no", "never", "without", "except", "t"} & set(a[i:j]): return False
        i = j + 1
    return bool(w)

def without(parts, gone, left):
    """`parts` less the put-away asks: each takes out at most one run of neighbours (an ask can hold a ";" itself), and none that a remaining ask also says unless the words are the put-away's own."""
    plain = lambda t: re.sub(r"^(?:needs you|for you|yours?) ", "", " ".join(re.findall(r"[a-z0-9]+", t.lower())))
    kept, free, i = [], list(gone), 0
    while i < len(parts):
        for j in range(len(parts), i, -1):
            run = "; ".join(parts[i:j]); g = next((g for g in sorted(free, key=lambda g: plain(g) != plain(run)) if only_says(run, g)), None)
            if g is not None and (not any(only_says(run, n) for n in left) or plain(run) == plain(g) and plain(run) not in map(plain, left)): free.remove(g); i = j; break
        else: kept.append(parts[i]); i += 1
    return kept

def todo_waits(f, gone):
    """An open "For you:" to-do of this focus that is neither an offer nor a step the person put away: the focus still needs them."""
    todo = [b for b in (todo_body(c) for c in f.get("checks") or [] if not c.get("done")) if b and not NO_RUSH.search(b)]
    return any(not any(near_key(ask_key(b), ask_key(g), 4, 0.5) for g in gone) for b in todo)

def lead_end(text):
    """An In short as (what comes before its "Yours:" end, that end's label or "", its asks)."""
    m = YOURS_END.search(text)
    return (text[:m.start()].rstrip(), m[1], [p.strip() for p in re.split(r";\s+", m[2].strip()) if p.strip(" .")]) if m else (text.strip(), "", [])

def page_lead(f, later, same):
    """The In short as the page shows it: an ask the person put away since it was written leaves its "Yours:" end at once (one they brought back returns with the next writing). The record keeps
    what was written; the person's own words are never changed. Only an ask that was put away leaves: one the card doesn't list stays as said, and so does one named inside the
    sentence (the next writing drops it). With nothing left that is theirs a "Needs you" goes, without another state in its place and without saying that nothing is theirs."""
    lead = f.get("lead")
    if not lead or not lead.get("state") or lead.get("from") == "person" or not isinstance(f.get("summary"), dict): return lead
    try:
        core_path(); import rollup
        shown, gone = shown_card(f, later, same); card = rollup.card_text({**f, "summary": shown})
        left = list(dict.fromkeys(rollup.asks_of(card) + [re.sub(r"^(Needs you|For you|Yours?):\s*", "", n) for n in shown.get("now") or [] if re.match(r"(Needs you|For you|Yours?):", n)]))
        old = " ".join(lead["text"].split()); head, label, parts = lead_end(old)
        kept = without(parts, gone, left); text = old
        if len(kept) < len(parts):
            tail = "; ".join(p if p.endswith("...") else p.rstrip(".") for p in kept)   # "..." says it was cut: that stays
            text = f"{head} {label} {tail}{'' if tail.endswith('...') else '.'}" if kept else head
            if not kept and left:   # all it named is put away: name what the card still asks, when nothing before the end changes by it
                new = rollup.align(text, card, MAX_LEAD)[:LEAD_CUT]; hive, _, p2 = lead_end(new)
                if p2 and hive.rstrip(" .") == head.rstrip(" .") and without(p2, gone, left) == p2: text = new
        st, body = lead_state(text)
        if not kept and not left and gone and (st == "needs you" or VERDICT_RX.fullmatch(text + " ")):
            body = NOTHING_END.sub("", body).strip() if st else ""
            if not body: return None   # it said nothing but the ask
            if not (st == "needs you" and (may_ask(body) or todo_waits(f, gone))) and not any(says_ask(g, body) >= 0.7 for g in gone): return {**lead, "text": body, "state": None, "body": body, "was": None, "turned": None}
        if text == old: return lead
        return {**lead, "text": text, "state": st, "body": body, **({} if st == lead["state"] else {"was": None, "turned": None})}
    except Exception: return lead

def look(p, t):
    """The person's looks at one place (a focus's page, the home) after one more at time `t`; `p` is the record before, or None.
    {at: the newest look, start: the first of its visit, base: the last look of the visit before (None: there was none), looks: this
    visit's looks of the last SEEN_LONG and the one before them}. A visit is looks less than SEEN_VISIT apart: by the gap between
    looks, not by the time since its first, so the marks do not go a quarter of an hour into a read (review, 2026-11-16)."""
    if p and t - float(p.get("at") or 0) <= SEEN_VISIT:
        ls = list(p.get("looks") or [p["at"]]) + [t]
        k = max((i for i, x in enumerate(ls) if x <= t - SEEN_LONG), default=0)
        return {**p, "at": t, "looks": ls[k:]}
    return {"at": t, "start": t, "base": p["at"] if p else None, "looks": [t]}

def since_seen(seen, at=None):
    """The time the person's marks count from: what is newer than this is new to them. During a visit it is their last look of the
    visit before (so what was new when they came stays marked while they read), or, in a visit that has gone on past SEEN_LONG, their
    newest look that old (what they have had an hour with is not new); after the visit, their last look. None: never looked, or
    this is the first visit, and nothing is marked."""
    if not seen: return None
    t = now() if at is None else at
    if t - float(seen.get("at") or 0) > SEEN_VISIT: return seen.get("at")
    old = [x for x in seen.get("looks") or [] if x <= t - SEEN_LONG]
    return max(old) if old else seen.get("base")

def seen_out(seen, at=None):
    """A look record as the pages get it: {at, start, base, since}, `since` worked out here so every page agrees."""
    return {"at": seen.get("at"), "start": seen.get("start"), "base": seen.get("base"), "since": since_seen(seen, at)} if seen else None

def board_posts():
    out = []
    try: lines = BOARD.read_text(errors="replace").splitlines()
    except OSError: return out
    for ln in lines:
        try: p = json.loads(ln)
        except ValueError: continue
        if isinstance(p, dict) and p.get("thread"): out.append(p)
    return out

THREAD_KEY = re.compile(rb'"thread"\s*:\s*"([^"]*)"')
def run_posts(name, threads=lambda posts: ()):
    """board_posts(), cut to what the end of one run asks about: the lines that name agent `name`, and every post of the threads that
    `threads` picks out of those, in board order. Only these lines are parsed: the whole board (120 MB) took 1.1 s at the end of every run."""
    try: lines = BOARD.read_bytes().splitlines()
    except OSError: return []
    def parsed(i):
        try: p = json.loads(lines[i].decode(errors="replace"))
        except ValueError: return None
        return p if isinstance(p, dict) and p.get("thread") else None
    key = name.lower().encode()
    got = {i: p for i, l in enumerate(lines) if key in l.lower() and (p := parsed(i))}
    want = {str(t).encode() for t in threads(list(got.values()))}
    if want: got.update((i, p) for i, l in enumerate(lines) if i not in got and not want.isdisjoint(THREAD_KEY.findall(l)) and (p := parsed(i)))
    return [got[i] for i in sorted(got)]

def first_posts():
    """Each thread's first post on the whole board, oldest first: what focus_finder reads (about 0.2 s for 80 MB). The starter's
    tier test read only the board's last 2000 posts, so a thread begun a few days back from a focus's thread fell to the default
    tier: four runs kept working in the paused fusion focus that the dash showed under it (1217194190b6)."""
    out, seen = [], set()
    try: f = BOARD.open(errors="replace")
    except OSError: return out
    with f:
        for ln in f:
            try: p = json.loads(ln)
            except ValueError: continue
            if isinstance(p, dict) and (th := p.get("thread")) and th not in seen: seen.add(th); out.append(p)
    return out

def thread_focus(st, thread, finder=None):
    """The focus a thread is in by the dash's own rule (focus_finder: its tag, its own focus, else up the chain of threads it was
    started from), for the tier tests (starter, inbox hook, hive tier), so a pause holds what the person sees under the paused focus."""
    return (finder or focus_finder(st, first_posts()))(thread)

HASH = re.compile(r"[a-z][0-9a-f]{4,}")  # an agent's name (hive's HASH_NAME)

def last_agent(posts, thread):
    """The agent who last posted in `thread` (board order); when none has, an agent running on the thread (its run file), so a
    copy passed on there doesn't start a second one beside it; else None."""
    last = None
    for p in posts:
        if p.get("thread") == thread and HASH.fullmatch(str(p.get("from") or "").lower()): last = str(p["from"]).lower()
    if last: return last
    for f in sorted((HOME / "run").glob("*.json")):
        try: r = json.loads(f.read_text()); os.kill(int(r["pid"]), 0)
        except (OSError, ValueError, KeyError, TypeError): continue
        if r.get("thread") == thread and HASH.fullmatch(str(r.get("name") or "").lower()): return str(r["name"]).lower()
    return None

def keeper(f, posts):
    """Who keeps a focus, so a post naming the focus reaches someone (the person, 110717432468): the agent who wrote its latest
    summary, unless another agent posted in its own thread since; None when nobody has."""
    s = f.get("summary") or {}
    best = (ts(s.get("at")), str(s["from"]).lower()) if HASH.fullmatch(str(s.get("from") or "").lower()) else (0.0, None)
    th = f.get("thread") or f["id"]
    for p in posts:  # a post passed on into the thread, or one asking another agent there, doesn't make its author the keeper
        if p.get("thread") != th or p.get("relay_of") or not HASH.fullmatch(str(p.get("from") or "").lower()) or ts(p.get("at")) < best[0]: continue
        if any(HASH.fullmatch(str(t).lstrip("@").lower()) and str(t).lstrip("@").lower() != str(p["from"]).lower() for t in (p.get("to") or [])): continue
        best = (ts(p.get("at")), str(p["from"]).lower())
    return best[1]

def reader(f, posts, now=None):
    """How far away the person is from a focus, as one line for whoever writes its card: when they last wrote in any of its
    threads and how often in the last week. The card is written for that distance (the person, 2026-11-10: "reading the summary
    should answer this question, not me having to message you"). A fact for judgement, never a gate."""
    now = now or dt.datetime.now(dt.timezone.utc).timestamp()
    th = set(f.get("threads") or []) | {f.get("thread") or f["id"]}
    at = sorted(ts(p.get("at")) for p in posts if p.get("thread") in th and str(p.get("from", "")).lower() == "person")
    seen, s = (f.get("seen") or {}).get("at"), f.get("summary") or {}
    span = lambda x: f"{x * 60:.0f} minutes" if x < 1 else f"{x:.0f} hours" if x < 48 else f"{x / 24:.0f} days"
    new = sum(1 for a in (s.get("now_at") or []) + (s.get("lately_at") or []) if seen and float(a or 0) > seen)
    look = "" if not seen else f" They last opened its page {span((now - seen) / 3600)} ago" + (f"; {new} of the card's lines are newer than that, and the page marks those as new to them." if new else ", and have seen every line on the card.")
    if not at: return "The person has never written in this focus: the card is all they know of it, so it says what the work is for, where it stands and what changed, before any detail." + look
    h = (now - at[-1]) / 3600; week = sum(1 for t in at if now - t <= 7 * 86400)
    days = len({int(t // 86400) for t in at if now - t <= 7 * 86400})
    back = [t for t in at if at[-1] - t > 3600]            # a post just now after a long gap is someone coming back, not someone close
    away = (at[-1] - back[-1]) / 3600 if h < 3 and back else h
    came = f", coming back after {span(away)} away" if away > h else ""
    how = ("they are following closely, so the card can be about the current step" if away < 3 else
           "its first bullets say what was done and what was found since then, at the level they would ask about, then what is next; and the In short line says where the whole piece of work stands, what is left of it and by when, since a card that tells only the latest step gets asked \"where are we\"" if away < 72 else
           "they have been away from it, so it opens with where the whole thing stands and why, and leaves out steps")
    return f"The person last wrote in this focus {span(h)} ago{came} ({week} posts on {days} of the last 7 days): {how}." + look

def ts(at):
    if isinstance(at, (int, float)): return float(at)  # records carry time.time(); posts an ISO string
    try: return dt.datetime.fromisoformat(str(at).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError): return 0.0

def where(recs=None, pri=None):
    """Only what focus_of() reads: the foci (id, name, thread) in order and the thread tags, without the summaries, checks and the rest
    state() builds. state() took 1.6 s of a 2.4 s hive post (post_tags), so the person's messages from root's box took 2 s to land."""
    recs = records() if recs is None else recs
    foci, order, tags = _foci_tags(recs, pri)
    return {"foci": [foci[i] for i in ordered(order, recs)], "tags": tags, "order": ordered(order, recs)}

def track_open(fid, tid, recs=None):
    """Whether track fid/tid is there and not retired, read cheaply (no state()): hive post --track checks it before posting."""
    recs = records() if recs is None else recs
    foci, _, _ = _foci_tags(recs, None)
    if fid not in foci: return False
    on = False
    for r in recs:
        if r["kind"] == "track" and r.get("focus") == fid and r.get("id") == tid: on = not r.get("off")
    return on

def _foci_tags(recs, pri):
    foci, order = {}, []
    for f in (priorities() if pri is None else pri):
        foci[f["id"]] = {"aim": None, **f, "own": True, "links": [], "relations": [], "lead": None, "arc": None, "summary": None, "checks": [], "threads": [], "files": []}; order.append(f["id"])
    for r in recs:
        if r["kind"] == "focus":
            fid = r.get("id")
            if not fid: continue
            if r.get("off"):
                if fid in foci and not foci[fid].get("own"): del foci[fid]; order.remove(fid)
            elif fid not in foci:
                foci[fid] = {"id": fid, "name": r.get("name") or fid, "thread": r.get("thread"), "own": False, "aim": None, "links": [], "relations": [], "lead": None, "arc": None, "summary": None, "checks": [], "threads": [], "files": [], "made": r.get("at")}; order.append(fid)
            else: foci[fid]["name"] = r.get("name") or foci[fid]["name"]
    tags = {}
    for r in recs:
        if r["kind"] == "tag" and r.get("thread"):
            if r.get("off"): tags.pop(r["thread"], None)
            elif r.get("focus") in foci: tags[r["thread"]] = r["focus"]
    return foci, order, tags

_FOCUS_ROW = re.compile(rb'"kind"\s*:\s*"focus"')

def ids():
    """The ids of every focus, in no order the person chose, without the rest of state(). state() reads every summary ever written (1 s of processor
    on 2026-12-30), and the dash asks for the tiers, which need only the ids, on every page."""
    recs = []
    try:
        with open(FILE, "rb") as fh:
            for ln in fh:
                if not _FOCUS_ROW.search(ln): continue
                try: r = json.loads(ln)
                except ValueError: continue
                if isinstance(r, dict) and r.get("kind") == "focus": recs.append(r)
    except OSError: pass
    return _foci_tags(recs, None)[1]

def take_summary(f, r):
    """Put the summary record `r` on focus `f`, over the one it has; hide_asks(f) after the last."""
    prev = f["summary"] or {}
    lead, text = split_lead(r.get("text"))
    if lead and norm(lead) != norm((f["lead"] or {}).get("text") or ""): set_lead(f, lead, r)   # an In short inside a summary counts when it says something new
    parts = parse_summary(text)
    # needs_at[i]: when the i-th Needs you bullet first showed in an unbroken run of summaries, so a rewrite doesn't make an old
    # ask look new (the person, 110813526b10: a needs-you that sits a day on fast work is likely obsolete).
    was = {norm(t): a for t, a in zip(prev.get("needs") or [], prev.get("needs_at") or [])}
    parts["needs_at"] = [was.get(norm(t), r.get("at")) for t in parts["needs"]]
    parts["needs_first"] = first_asked(prev, parts["needs"], r.get("at"))
    # now_at, lately_at: the same for the Now and Lately lines (one map, so a line moved from Now to Lately keeps its time): the
    # page marks what is new since the person last looked.
    was = {norm(t): a for k in ("now", "lately") for t, a in zip(prev.get(k) or [], prev.get(k + "_at") or [])}
    for k in ("now", "lately"): parts[k + "_at"] = [was.get(norm(t), r.get("at")) for t in parts[k]]
    f["summary"] = {"text": text, "from": r.get("from"), "at": r.get("at"), **parts}

def hide_asks(f):
    """Mark the Now lines of the summary that stands which the page lists as the person's to do."""
    if (parts := f.get("summary")):
        # Now lines that read as the person's to do: the page lists them as waiting on them. One that says in other words what a
        # Needs you line already says is that ask, not a second one. Both are on one card, so near_key's lower bar holds them together: at same_ask's
        # a router line stood under its own ask with a Done button after the person had put the ask off (2026-12-26; every pair on every card since
        # 19 Nov was read: the lower bar joins 19 more, 10 of them since 1 Dec, and each of those Now lines was an ask its card listed already).
        asks = [ask_key(n) for n in parts["needs"]]
        parts["hidden"] = [i for i, t in enumerate(parts["now"]) if reads_as_ask(t) and not any(near_key(ask_key(t), n, 3) for n in asks)]   # 3: two asks of one topic share its two words ("Rug tool: pick a colour" and "Rug tool: pay the shipping")

def standing(recs, whole=None):
    """`recs` with only the newest summary of each focus: all a caller needs that reads the cards as they stand, at a quarter of state()'s time
    (20,000 old summaries). What is counted over the old ones (how long a line has stood, an In short written inside a summary) is right
    only for the focus `whole`, whose summaries all stay."""
    last = {r.get("focus"): i for i, r in enumerate(recs) if r["kind"] == "summary"}
    return [r for i, r in enumerate(recs) if r["kind"] != "summary" or r.get("focus") == whole or last[r.get("focus")] == i]

def state(recs=None, pri=None, posts=None, at=None):
    """Everything resolved: {foci: [...], tags: {thread: focus}, order: [ids]}. A focus: {id, name, n?, thread?, own, aim, links, summary, checks, threads, files}."""
    recs = records() if recs is None else recs
    foci, order, tags = _foci_tags(recs, pri)
    moved = moves(recs, foci)
    links = set()
    for r in recs:
        if r["kind"] == "link" and r.get("a") in foci and r.get("b") in foci:
            k = tuple(sorted((r["a"], r["b"])))
            if r.get("off"): links.discard(k)
            else: links.add(k)
    for a, b in links: foci[a]["links"].append(b); foci[b]["links"].append(a)
    rel = {}   # (focus, kind, id) -> the newest relation row; --off removes it
    for r in recs:
        if r["kind"] == "relation" and r.get("focus") in foci and r.get("what") in RELATE and r.get("target"):
            k = (r["focus"], r["what"], r["target"])
            if r.get("off"): rel.pop(k, None)
            else: rel.pop(k, None); rel[k] = {"kind": r["what"], "id": r["target"], "why": r.get("why") or "", "from": r.get("from"), "at": r.get("at")}
    for (fid, _, _), x in rel.items(): foci[fid]["relations"].append(x)
    for r in recs:
        if r["kind"] == "aim" and r.get("focus") in foci: foci[r["focus"]]["aim"] = (r.get("text") or "").strip() or None
        elif r["kind"] == "arc" and r.get("focus") in foci:   # the arc: weeks, not the last run (the person, 11281131e5a7: "big picture over days or weeks")
            t = None if r.get("off") else (r.get("text") or "").strip()
            foci[r["focus"]]["arc"] = {"text": t, "from": r.get("from"), "at": r.get("at")} if t else None
    for r in recs:   # In short and the lines, each in the order it was written
        if r["kind"] == "lead" and r.get("focus") in foci: set_lead(foci[r["focus"]], None if r.get("off") else r.get("text"), r)
        elif r["kind"] == "summary" and r.get("focus") in foci:
            take_summary(foci[r["focus"]], r)
    for f in foci.values(): hide_asks(f)   # once for the summary that stands, not for each of the thousands it replaced
    # The person's looks, at a focus's page or at the home (look() above keeps the visit); since_seen() turns a record into the time
    # their "new" marks count from.
    seen = {}
    for r in recs:
        if r["kind"] == "seen" and r.get("from") == "person" and (r.get("focus") in foci or r.get("focus") == HOME_ID):
            seen[r["focus"]] = look(seen.get(r["focus"]), float(r.get("at") or 0))
    for fid, x in seen.items():
        if fid in foci: foci[fid]["seen"] = x
    checks, again = {}, {}   # again: when an unticked to-do came back
    for r in recs:
        # The person's tick waits for an agent to confirm it (the person, 1108133400fb): done_by "person" and no ok yet. An agent's
        # own done, or its confirm of the person's tick, sets ok: the step is finished and leaves the open list.
        if r["kind"] == "check" and r.get("focus") in foci and r.get("id"): checks[r["id"]] = {"id": r["id"], "focus": r["focus"], "text": r.get("text") or "", "from": r.get("from"), "at": r.get("at"), "done": None, "done_by": None, "ok": None, **({"link": r["link"]} if check_link(r.get("link")) else {}), **({"top": r["top"]} if isinstance(r.get("top"), (int, float)) else {})}
        elif r["kind"] == "check_done" and r.get("id") in checks:
            c = checks[r["id"]]; c["done"] = r.get("at"); c["done_by"] = r.get("from"); c["ok"] = None if r.get("from") == "person" else {"from": r.get("from"), "at": r.get("at")}; c["closed_why"] = r.get("why") or None   # not `why`, which says what is still missing after an untick
        elif r["kind"] == "check_ok" and r.get("id") in checks and checks[r["id"]]["done"]: checks[r["id"]]["ok"] = {"from": r.get("from"), "at": r.get("at")}
        elif r["kind"] == "check_untick" and r.get("id") in checks:
            checks[r["id"]].update(done=None, done_by=None, ok=None, closed_why=None, why=r.get("why") or None); again[r["id"]] = r.get("at")
    at = now() if at is None else at
    for c in checks.values():   # worked out, never written: an untick, or a longer OFFER_DAYS, brings it back
        end = float(again.get(c["id"]) or c["at"] or at) + OFFER_DAYS * 86400
        if not c["done"] and end <= at and is_offer(c): c.update(done=end, done_by=ENDED, ok={"from": ENDED, "at": end})
    for c in checks.values(): foci[c["focus"]]["checks"].append(c)
    for th, fid in tags.items(): foci[fid]["threads"].append(th)
    tracks, track_of, agent_tracks = _tracks(recs, foci, tags)
    for t in tracks.values(): foci[t["focus"]].setdefault("tracks", []).append(t)
    files = {}   # kb notes filed under a focus (kb file --from POST / --focus): path -> {path, post, from, at}; the newest filing of a path wins, --off removes it
    for r in recs:
        if r["kind"] == "file" and r.get("focus") in foci and r.get("path"):
            if r.get("off"): files.pop((r["focus"], r["path"]), None)
            else: files[(r["focus"], r["path"])] = {"path": r["path"], "post": r.get("post"), "from": r.get("from"), "at": r.get("at")}
    for (fid, _), x in sorted(files.items(), key=lambda kv: -(kv[1].get("at") or 0)): foci[fid]["files"].append(x)
    for r in recs:   # a group's instructions and files (E37): the newest record holds the whole of both
        # Only the person's (an agent's record would steer every chat in the group as if the person said it), only files in the group's
        # own folder (a hand-written record can't inline ~/.hive/...), and none from before the focus was last made (a re-used id starts clean).
        if r["kind"] == "brief" and r.get("focus") in foci and r.get("from") == "person" and (r.get("at") or 0) >= (foci[r["focus"]].get("made") or 0):
            own = (GROUP_FILES / r["focus"]).resolve()
            text = (r.get("text") or "").strip()
            files = [x for x in r.get("files") or [] if isinstance(x, str) and Path(x).resolve().parent == own and not Path(x).is_symlink()]
            foci[r["focus"]]["brief"] = {"text": text, "files": files, "from": r.get("from"), "at": r.get("at")} if text or files else None
    for f in foci.values():
        f.setdefault("brief", None); f.setdefault("seen", None); f.setdefault("tracks", [])
        if f.get("thread") and f["thread"] not in f["threads"]: f["threads"].insert(0, f["thread"])
    order = ordered(order, recs)
    # Needs-you items the person put off (the person, 1108133400fb): key -> {key, th, focus, text, t, what: "later"|"moot", from, at};
    # "back" takes one off again. The item's t is kept so a newer question in the same conversation still shows.
    later = {}
    for r in recs:
        if r["kind"] == "later" and r.get("key"):
            if r.get("what") == "back": later.pop(r["key"], None)
            elif r.get("what") in ("later", "moot"):
                was, by = later.get(r["key"]) or {}, r.get("from")
                if r["what"] == was.get("what") == "later" and was.get("from") == "person": by = "person"   # what the person put off stays theirs when an agent puts it off again
                later[r["key"]] = {**{k: r.get(k) for k in ("key", "th", "focus", "text", "t", "what", "at")}, "from": by}
    return {"foci": [foci[i] for i in order], "tags": tags, "track_of": track_of, "agent_tracks": agent_tracks, "order": order, "later": sorted(later.values(), key=lambda x: -(x.get("at") or 0)), "moved": moved, "home_seen": seen.get(HOME_ID)}

TRACK_POSTS = 20   # single posts a track keeps (hive post --track): the newest

def _tracks(recs, foci, tags):
    """Named tracks (the person, 113015002146: "threads are just where users and agents communicate, not where work lives. Work lives
    in a track and project/focus"): {(focus, id): {id, focus, name, summary, made, at, threads}} in the order they were made, and
    {thread: "focus/id"}. A thread counts under a track only while it is in that track's focus (moved elsewhere, it leaves the track).
    Agents join tracks themselves, any number of them (the person, 113015135e2a: agents work in the whole Hive and "attribute themselves
    to a or several projects and tracks"): each track's `agents`, and {agent: ["focus/id", ...]} newest join first.
    Single posts filed under a track (`hive post --track F/ID`: an agent's result reads on the track without its chat moving): each
    track's `posts`, [{post, from, at}] newest first, at most TRACK_POSTS."""
    tracks, filed, joined, posted = {}, {}, {}, {}
    for r in recs:
        k = r["kind"]
        if k == "track" and r.get("focus") in foci and r.get("id"):
            key = (r["focus"], r["id"])
            if r.get("off"): tracks.pop(key, None); continue
            t = tracks.get(key) or tracks.setdefault(key, {"id": r["id"], "focus": r["focus"], "name": r["id"], "summary": None, "made": r.get("at"), "at": r.get("at"), "threads": [], "agents": []})
            if r.get("name"): t["name"] = r["name"]
            if "say" in r: t["summary"] = {"text": r["say"], "from": r.get("from"), "at": r.get("at")} if (r.get("say") or "").strip() else None
            t["at"] = r.get("at")
        elif k == "track_thread" and r.get("thread"):
            if r.get("off"): filed.pop(r["thread"], None)
            else: filed[r["thread"]] = (r.get("focus"), r.get("track"))
        elif k == "track_agent" and r.get("agent"):
            key = (r["agent"], r.get("focus"), r.get("track")); joined.pop(key, None)
            if not r.get("off"): joined[key] = r.get("at") or 0
        elif k == "track_post" and r.get("post"):
            key = (r["post"], r.get("focus"), r.get("track")); posted.pop(key, None)   # per track: --unpost on one track leaves the others
            if not r.get("off"): posted[key] = r
    own = {f.get("thread"): fid for fid, f in foci.items() if f.get("thread")}
    track_of = {}
    for th, key in filed.items():
        if key in tracks and tags.get(th, own.get(th)) == key[0]:
            tracks[key]["threads"].append(th); track_of[th] = f"{key[0]}/{key[1]}"
    agent_tracks = {}
    for (ag, fid, tid), at in sorted(joined.items(), key=lambda x: -x[1]):
        if (fid, tid) in tracks:
            tracks[(fid, tid)]["agents"].append(ag); agent_tracks.setdefault(ag, []).append(f"{fid}/{tid}")
    for t in tracks.values(): t["posts"] = []
    for r in sorted(posted.values(), key=lambda r: -(r.get("at") or 0)):
        t = tracks.get((r.get("focus"), r.get("track")))
        if t is not None and len(t["posts"]) < TRACK_POSTS: t["posts"].append({"post": r["post"], "from": r.get("from"), "at": r.get("at")})
    return tracks, track_of, agent_tracks

MOVED_FOR, MOVED_MAX, MOVED_MERGE = 7 * 86400, 80, 600
def moves(recs, foci, at=None):
    """Threads moved between foci lately, newest first (the person, 110901466282: hard to know where a thread went once it moved):
    [{thread, was, to, by, at}], `was` the thread's previous tag (None: it had none, so it sat in Other or followed its parent),
    `to` None when it was taken out. A re-tag to where it already was isn't a move; moves of one thread within 10 minutes are one."""
    cur, out, last = {}, [], {}
    for r in recs:
        if r.get("kind") != "tag" or not r.get("thread"): continue
        th = r["thread"]; to = None if r.get("off") else r.get("focus")
        if to is not None and to not in foci: continue
        was = cur.get(th)
        if to == was: continue
        if to is None: cur.pop(th, None)
        else: cur[th] = to
        m = last.get(th); t = r.get("at") or 0
        if m and t - m["at"] < MOVED_MERGE:   # off then on, or a quick correction: one move from where it first was
            m.update(to=to, by=r.get("from"), at=t)
            if m["to"] == m["was"]: out.remove(m); last.pop(th)
            continue
        m = {"thread": th, "was": was, "to": to, "by": r.get("from"), "at": t}; out.append(m); last[th] = m
    since = (now() if at is None else at) - MOVED_FOR
    return sorted((m for m in out if m["at"] >= since), key=lambda m: -m["at"])[:MOVED_MAX]

def ordered(ids, recs):
    """`ids` (the default order) rearranged by the newest order record: the ids it lists that exist first, in its order, then the
    rest in their default order. An empty order record (--reset) gives the default back."""
    want = next((r.get("ids") for r in reversed(recs) if r["kind"] == "order" and isinstance(r.get("ids"), list)), None)
    if not want: return list(ids)
    have, first = set(ids), []
    for i in want:
        if i in have and i not in first: first.append(i)
    return first + [i for i in ids if i not in first]

def find(st, key):
    key = (key or "").strip().lstrip("#").lower()
    if not key: return None   # "" would match the first focus with no thread of its own
    for f in st["foci"]:   # an exact id first: hive post --track checked that id, and its step must file under the same focus
        if f["id"] == key: return f
    for f in st["foci"]:
        if (f.get("thread") or "") == key or f["name"].lower() == key or (f.get("n") and key == str(f["n"])): return f
    return None

def focus_of(st, thread, posts=None):
    """The focus a thread is in: its tag, else the focus whose own thread it is, else its first post's parent's focus; None is Misc."""
    if thread in st["tags"]: return st["tags"][thread]
    for f in st["foci"]:
        if thread in (f.get("thread"), f["id"]): return f["id"]
    if posts is not None:
        mine = [p for p in posts if p.get("thread") == thread]
        first = min(mine, key=lambda p: ts(p.get("at"))) if mine else None
        par = first and first.get("parent")
        if par and par != thread: return focus_of(st, par, None)
    return None

def focus_finder(st, posts):
    """thread -> the focus the pages show it under (None: Other), for a caller that places many threads: one pass over the board,
    then the dash's own rule (foci.js focusOf), up the chain of the conversations it was started from: its tag, else the focus
    whose own thread it is, else the same for its parent, eight steps at most. focus_of looks one parent up and no further."""
    own, first, memo = {}, {}, {}
    for f in st["foci"]:
        for k in (f.get("thread"), f["id"]):
            if k: own.setdefault(k, f["id"])
    for p in posts:
        th = p.get("thread")
        if th and th not in first: first[th] = p.get("parent")   # the board is in time order: a thread's first post is its first line
    def of(thread):
        if thread not in memo:
            t, out = thread, None
            for _ in range(8):
                if not t: break
                if t in st["tags"]: out = st["tags"][t]; break
                if t in own: out = own[t]; break
                m = BTW.match(str(t))
                t = m.group(1) if m else first.get(t)
            memo[thread] = out
        return memo[thread]
    return of

def late_dates(text, written, at=None):
    """The dates in a line that were still ahead on the day it was written and are behind today: [(as written, date)]. Days are
    local. A date with no year is in the year the line was written, or the next when that would put it half a year back."""
    text = str(text or "")
    try: day0, today = dt.date.fromtimestamp(float(written)), dt.date.fromtimestamp(float(at or now()))
    except (TypeError, ValueError, OverflowError, OSError): return []
    if (here := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(here)   # python3 -I leaves it out
    import zone
    found = []
    for m in DATE_RX.finditer(text):
        g = m.groupdict()
        try:
            if g["y"]: d = dt.date(int(g["y"]), int(g["m1"]), int(g["d1"]))
            else:
                mon = int(g["m4"]) if g["m4"] else _MONTHS.index((g["mon2"] or g["mon3"])[:3].lower()) + 1
                day = int(g["d4"] or g["d3"] or (g["e2"] if g["e2"] and int(g["e2"]) > int(g["d2"]) else g["d2"]))
                d = zone.near_day(mon, day, day0)
        except ValueError: continue
        found.append((m, d))
    out = []
    for i, (m, d) in enumerate(found):
        if i + 1 < len(found) and DATE_TO.match(text[m.end():found[i + 1][0].start()]): continue   # a span's start: its end decides
        if day0 < d < today: out.append((m.group(0).strip(), d))
    return out

ARC_CARD_OLD = 3 * 86400
def arc_doubts(card, text, at=None):
    """What to check in a big picture just written: the page dates it today, so words taken from an old card read as today's news
    (12220907125a: "getting ready to defend", stamped 12-22, from a card of 12-12 about a meeting on 12-09). Lines to print, or []."""
    at, out = at or now(), []
    if card and card.get("at") and at - float(card["at"]) > ARC_CARD_OLD:
        out.append(f"the card was last written {days(card['at'], at)} ago and the page now dates your text today: read the newest posts of its chats and check that every sentence is still true.")
        late = late_dates(card.get("text"), card["at"], at)
        if late: out.append("the card names a date that has passed since: " + ", ".join(w for w, _ in late[:3]) + ". Say what came of it, or that the record doesn't tell.")
    return out

def tag_history(recs, thread):
    """The foci a thread was tagged into, oldest first (None where it was taken out)."""
    return [None if r.get("off") else r.get("focus") for r in recs if r.get("kind") == "tag" and r.get("thread") == thread]

def picked_group(first):
    """The group the person picked when they started a chat (a group:ID tag the dash puts on their own web post), or None."""
    if str(first.get("from", "")).lower() != "person" or first.get("via"): return None   # the person's own web post, not a door or relay
    return next((t.split(":", 1)[1] for t in first.get("tags") or [] if str(t).startswith("group:")), None)

def group_for(st, recs, first):
    """The group (a focus with instructions or files) the thread of post `first` is in, as its focus dict, or None: the thread's focus as
    the board files it; only a thread never tagged falls back on its parent's focus or the group the person picked at its start, so a chat
    taken out of a group stays out (E37b)."""
    th = first.get("thread", first["id"])
    fid = focus_of(st, th)
    if not fid and not tag_history(recs, th):
        fid = picked_group(first) or (first.get("parent") and focus_of(st, first["parent"]))   # the person's own pick wins over the parent's
    f = next((x for x in st["foci"] if x["id"] == fid), None) if fid else None
    return f if f and f.get("brief") else None

def openers(threads, board=None):
    """{thread: its first post} for the given threads, read from the board (only lines naming one of them are parsed). A thread whose
    opener isn't on the board is left out."""
    want = {t for t in threads if t}; out = {}
    if not want: return out
    keys = [t.encode() for t in want]
    try:
        with open(board or BOARD, "rb") as fh:
            for ln in fh:
                if not any(k in ln for k in keys): continue
                try: p = json.loads(ln)
                except ValueError: continue
                if not isinstance(p, dict) or not p.get("id"): continue
                th = p.get("thread") or p["id"]
                if th in want and th not in out: out[th] = p
                if len(out) == len(want): break   # each one's first post is all that is asked
    except OSError: pass
    return out

def opener(first, board=None):
    """The first post of the thread of post `first` (the parent and picked-group fallbacks live there), else `first` itself."""
    th = first.get("thread") or first.get("id")
    if not th or th == first.get("id"): return first
    return openers([th], board).get(th, first)

def moved_after_last_run(recs, thread, starts=None):
    """True when the thread's latest tag record (a move in or out of a focus) is newer than every agent run begun in it, so the next run
    is the first since the move. `starts`: [(t, thread)] as run_starts gives, else read from the log."""
    tags = [r for r in recs if r.get("kind") == "tag" and r.get("thread") == thread]
    if not tags: return False
    t = ts(tags[-1].get("at"))
    starts = run_starts(t) if starts is None else starts
    return not any(th == thread and st >= t for st, th in starts)

def group_left(st, recs, first, once=False, starts=None):
    """The group a chat was last in and is in no longer (moved out, or to another focus), as its focus dict, or None (E37b: an agent that
    slept through the move is told the group's instructions no longer apply). Only a group that still has instructions or files counts.
    once: only when no run has begun in the thread since the move, so the agent is told on its next start or resume, not on every one."""
    th = first.get("thread", first["id"])
    if once and not moved_after_last_run(recs, th, starts): return None
    cur = group_for(st, recs, first)
    seq = [picked_group(first)] + tag_history(recs, th)
    for fid in reversed(seq):
        if fid and fid != (cur or {}).get("id"):
            f = next((x for x in st["foci"] if x["id"] == fid), None)
            if f and f.get("brief"): return f
    return None

def run_starts(since):
    """[(t, thread)] for every agent run the starter began after `since` (the start events in ~/log.jsonl)."""
    out = []
    try:
        with open(LOG, "rb") as fh:
            for ln in fh:
                if b'"event": "start"' not in ln: continue
                try: e = json.loads(ln)
                except ValueError: continue
                t = ts(e.get("at"))
                if t >= since: out.append((t, e.get("thread") or ""))
    except OSError: pass
    return out

def activity(st, posts, starts, at=None):
    """Each focus's share of the hive's work: runs the starter began and posts agents wrote, in its threads, over the last day and week.
    {"foci": {id: {"day": {"runs", "posts"}, "week": {...}}}, "misc": the same for threads in no focus, "total": the hive's,
     "threads": {thread: focus id or None}} for every thread that saw a run or a post this week, so the dash can lay its costs
    (one per run, from the session logs) on the same map. A run on a thread in no focus counts under Misc; every one counts in total."""
    at = now() if at is None else at
    zero = lambda: {w: {"runs": 0, "posts": 0} for w in WINDOWS}
    out = {"windows": dict(WINDOWS), "foci": {f["id"]: zero() for f in st["foci"]}, "misc": zero(), "total": zero(), "threads": {}}
    week = at - WINDOWS["week"]
    when, first = [ts(p.get("at")) for p in posts], {}   # each thread's earliest post, found once: focus_of reads the whole board for it, thread by thread
    for t, p in zip(when, posts):
        if (th := p.get("thread")) not in first or t < first[th][0]: first[th] = (t, p)
    def place(thread, t, what):
        if thread not in out["threads"]: out["threads"][thread] = focus_of(st, thread, [first[thread][1]] if thread in first else [])
        fid = out["threads"][thread]
        for w, span in WINDOWS.items():
            if t >= at - span:
                for b in (out["foci"][fid] if fid else out["misc"], out["total"]): b[w][what] += 1
    for t, th in starts:
        if t >= week and th: place(th, t, "runs")
    for t, p in zip(when, posts):
        if t >= week and p.get("from") not in (None, "person"): place(p["thread"], t, "posts")
    return out

def newest_result(threads, posts):
    """The newest agent post in these threads whose last line is a result (Done: ...), as (t, post) or (0, None)."""
    best, bt = None, 0.0
    for p in posts:
        if p.get("thread") not in threads or str(p.get("from", "")).lower() == "person": continue
        lines = [l.strip() for l in str(p.get("text", "")).splitlines() if l.strip()]
        if len(lines) > 1 and RESULT.match(lines[-1]):
            t = ts(p.get("at"))
            if t > bt: bt, best = t, p
    return bt, best

def newest_results(posts):
    """{thread: (t, its place on the board, post)}: each thread's newest result, all found in one pass. newest_result reads every post
    given, so lint, which asks for each focus, read the whole board 29 times over."""
    by, out = by_thread(posts), {}
    for th, ps in by.items():
        t, p = newest_result({th}, ps)
        if p: out[th] = (t, p)
    place = {id(p): i for i, p in enumerate(posts)}
    return {th: (t, place[id(p)], p) for th, (t, p) in out.items()}

def by_thread(posts):
    """{thread: its posts, in board order}."""
    out = {}
    for p in posts: out.setdefault(p.get("thread"), []).append(p)
    return out

def core_module(name):
    """away, asks or foryou, from beside this file: `hive focus` runs isolated (python -I), with no script directory on the path."""
    import importlib
    here = str(Path(__file__).resolve().parent)
    if here not in sys.path: sys.path.insert(0, here)
    return importlib.import_module(name)

def person_waits(st, posts, at=None):
    """What waits on the person by the board's own evidence, and what stopped waiting, for lint to hold the summaries against:
    {"open": [...], "closed": [...]}, rows {thread, text, kind: line|ask|bar, at, post|ask} and, on a closed one, rule (away.py's,
    or old, or closed) and why in words.
    Open is what the person is told waits on them: For you lines open by away.py's rules (open_on_person), asks in state person,
    and status bars ending `Needs the person:` with no word from them since. Closed is every For you line that came off: by a
    rule, by age, or by an agent's `hive foryou close`. None when it can't be known: away.py is missing or fails, or the files in
    use aren't the live ones (a test's own board says nothing about the live asks)."""
    try: away, asks, foryou = core_module("away"), core_module("asks"), core_module("foryou")
    except Exception: return None
    if FILE.parent != away.STATE or BOARD != away.HOME / "board.jsonl": return None
    at = at or now()
    try:
        items, done, shut, dropped = asks.ledger(), away.status_done(), away.closed_for_yous(), []
        kept = away.for_yous(posts, items, away.needs_order()[1], 0, latest_only=True, dropped=dropped)
    except Exception: return None
    line = lambda r, **k: {"thread": r["thread"], "text": r["text"], "kind": "line", "at": r["at"], "post": str(r["post"]), **k}
    off = lambda r, rule: line(r, rule=rule, why=away.RULE_WHY.get(rule, rule))
    open_, closed = [], [off(r, r["rule"]) for r in dropped]
    for r in kept:
        rule = away.view_rule(r, done)
        if rule: closed.append(off(r, rule))
        elif r["at"] < at - away.FOR_YOU_DAYS * 86400: closed.append(line(r, rule="old", why=f"it is over {away.FOR_YOU_DAYS} days old, and a line that old is no longer listed"))
        else: open_.append(line(r))
    said = {}                                           # thread -> when the person last wrote in it
    for p in posts:
        pid = str(p.get("id"))
        if pid in shut:
            e = shut[pid]
            for l in foryou.lines(p.get("text")):
                if not foryou.NOTHING.match(l): closed.append({"thread": p.get("thread"), "text": l, "kind": "line", "at": ts(p.get("at")), "post": pid, "rule": "closed", "why": f"{e.get('by') or 'an agent'} closed it: {' '.join(str(e.get('why') or 'no reason given').split())[:160]}"})
        if str(p.get("from", "")).lower() == "person": said[p.get("thread")] = max(said.get(p.get("thread"), 0), ts(p.get("at")))
    for i, e in items.items():
        if e.get("status") == "person" and e.get("kind") != "direction":
            open_.append({"thread": e.get("thread") or e.get("post") or "asks", "text": str(e.get("ask") or ""), "kind": "ask", "at": away.stamp(e.get("when") or e.get("at")) or 0, "ask": i})
    bars = {}
    for e in away.lines(STATUS):
        if e.get("thread"): bars[e["thread"]] = e
    for th, e in bars.items():
        rows = [l for l in str(e.get("text") or "").splitlines() if l.strip()]
        last = BAR_NAME.sub("", rows[-1]).strip() if rows else ""
        m = BAR_NEEDS.match(last)
        try: t = float(e.get("at") or 0)
        except (TypeError, ValueError): t = 0.0
        if m and at - t < BAR_DAYS * 86400 and said.get(th, 0) <= t: open_.append({"thread": th, "text": last[m.end():], "kind": "bar", "at": t})
    return {"open": open_, "closed": closed}

_WEEKDAYS = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split()
def day_meant(word, written):
    """The day a day word meant in a line written at `written`, in words ("Tuesday, 11-10"): the day it was written, the one after
    for "tomorrow", the one before for "yesterday" and "last night". Days are local. None when the time can't be read."""
    try: d = dt.date.fromtimestamp(float(written))
    except (TypeError, ValueError, OverflowError, OSError): return None
    w = " ".join(str(word or "").lower().split())
    d += dt.timedelta(days=1 if w == "tomorrow" else -1 if w in ("yesterday", "last night") else 0)
    return f"{_WEEKDAYS[d.weekday()]}, {d:%m-%d}"

def days(t, at=None):
    """How long ago `t` was, in words: "40 minutes", "5 hours", "3 days"."""
    h = ((at or now()) - float(t or 0)) / 3600
    n, unit = (h * 60, "minute") if h < 1 else (h, "hour") if h < 48 else (h / 24, "day")
    return f"{n:.0f} {unit}" + ("" if f"{n:.0f}" == "1" else "s")

def is_offer(c):
    """A to-do agents put on the person that nothing waits for, so it may end by itself (OFFER_DAYS)."""
    body = todo_body(c)
    return body is not None and c.get("from") != "person" and bool(OFFER_TODO.search(body)) and not HELD_TODO.search(body)

def todo_body(c):
    """A to-do the agents put on the person ("For you: order the boards"): the words after the marker, or None for any other to-do."""
    m = FOR_YOU_TODO.match(c.get("text") or "")
    return c["text"][m.end():] if m else None

def todo_ids(body):
    """The posts and asks a to-do names by id ("see post 11160104f457", "answer k1234")."""
    return set(POST_ID.findall(body)) | set(re.findall(r"\bk\d{4}\b", body))

def todo_rows(body, opens, mine):
    """The open rows (For you lines, asks, status bars) that tell the person what the to-do `body` says: a row anywhere in nearly
    its words, or a row of the to-do's own focus (`mine`) in other words or named by its id. Rows as lint pairs them: (ask_key, row)."""
    k, ids = ask_key(body), todo_ids(body)
    out = [r for o, r in opens if same_key(k, o)]
    return out + [r for o, r in mine if not any(r is x for x in out) and (near_key(k, o) or r.get("post") in ids or r.get("ask") in ids)]

def waits_by_focus(st, posts, waits):
    """person_waits()'s open rows with their ask_key, all of them and by the focus each one's thread shows under: (opens, {focus: [...]})."""
    of, here = focus_finder(st, posts), {}
    opens = [(ask_key(r["text"]), r) for r in waits["open"]]
    for x in opens: here.setdefault(of(x[1]["thread"]), []).append(x)
    return opens, here

def tick_note(st, checks, posts=None, waits=None, at=None):
    """For an agent that ticked or confirmed to-dos the agents had put on the person: one line for each place that still tells the
    person the step waits on them (an open For you line, an ask that is theirs, a status bar ending Needs the person, a Needs you
    line of the card), with the command that takes it off. A to-do and its line are two records of one wait, and closing one left
    the other standing (2026-11-16: six to-dos were open whose line had been closed)."""
    todo = [(c, todo_body(c)) for c in checks if todo_body(c) is not None]
    if not todo: return []
    if posts is None:
        posts = board_posts()
        if waits is None: waits = person_waits(st, posts, at)
    opens, here = waits_by_focus(st, posts, waits) if waits else ([], {})
    cut = lambda t: " ".join(str(t).split())[:70]
    out, ticked = [], {c["id"] for c, _ in todo}
    for c, body in todo:
        k, ids = ask_key(body), todo_ids(body)
        f = next((g for g in st["foci"] if g["id"] == c["focus"]), None)
        # One of a pair (lint's "to-do twice"): the other to-do still puts the step on the person, so every place that says it stays.
        if any(d["id"] not in ticked and not d["done"] and todo_body(d) is not None and near_key(k, ask_key(todo_body(d)), 4, 0.5) for d in (f or {}).get("checks") or []): continue
        rows = todo_rows(body, opens, here.get(c["focus"], []))
        # A row in the to-do's words, or one it names, is the step for sure: with one of those, a row that only shares a few words is left out.
        for r in [r for r in rows if same_key(k, ask_key(r["text"])) or r.get("post") in ids or r.get("ask") in ids] or rows:
            if r["kind"] == "line": out.append(f"{c['id']} is ticked, and a For you line in #{r['thread']} still tells the person it waits on them: \"{cut(r['text'])}\". If that is the same step, close it too: hive foryou close {r['post']} --why \"...\"")
            elif r["kind"] == "ask": out.append(f"{c['id']} is ticked, and ask {r['ask']} still waits on the person: \"{cut(r['text'])}\". If that is the same step: hive asks done {r['ask']} --evidence POST, or hive asks reopen {r['ask']} --why \"...\" when it is back with the agents")
            else: out.append(f"{c['id']} is ticked, and the status bar of #{r['thread']} still ends \"Needs the person: {cut(r['text'])}\". If that is the same step, set the bar again with where the thread stands now: hive status {r['thread']}")
        for n in ((f or {}).get("summary") or {}).get("needs") or []:
            if near_key(k, ask_key(n)): out.append(f"{c['id']} is ticked, and the card of {c['focus']} still lists under Needs you: \"{cut(n)}\". If that is the same step, take the line off: hive focus show {c['focus']}, then hive focus set {c['focus']}")
    return out

def closed_note(ids, st=None, posts=None, waits=None, at=None):
    """For an agent that closed For you lines (hive foryou close): one line for each open to-do that put the same step on the person
    and that nothing they are told about says any more, so the two are closed in one go. Lint's own "to-do off the list", for the
    lines just closed."""
    ids = {str(i) for i in ids}
    st = st or state(posts=posts)
    return [f"to-do {i['check']} of {i['focus']} still puts this on the person: \"{i['in']}\". If the step is settled, tick it too: hive focus check done {i['check']}. If it only stopped being pressing, tick it and add it again as an offer (\"For you: if you want ...\")"
            for i in lint(st, posts, waits=waits, at=at) if i["kind"] == "to-do off the list" and i.get("twin") in ids]

def lint(st, posts=None, only=None, waits=None, at=None):
    """[{focus, kind, what, fix}] for everything that reads wrong on the person's pages. Never refuses: the caller decides.
    waits: person_waits()'s answer, for the checks that hold a card against what waits on the person. Worked out here when lint
    reads the board itself; a caller that brings its own posts brings this too, or goes without those checks."""
    out = []
    at = at or now()
    if posts is None:
        posts = board_posts()
        if waits is None: waits = person_waits(st, posts, at)
    results = None   # newest_results(posts), read at the first focus that needs it
    if waits:
        # Each row with its ask_key, by the focus its thread shows under. Closed rows newest first, and one dropped as a repeat
        # last: the line it repeats is the one that says why the wait ended.
        (opens, here), of, off = waits_by_focus(st, posts, waits), focus_finder(st, posts), {}
        gone = sorted(((ask_key(r["text"]), r) for r in waits["closed"]), key=lambda x: (x[1].get("rule") == "repeat", -float(x[1].get("at") or 0)))
        for x in gone: off.setdefault(of(x[1]["thread"]), []).append(x)
    for f in st["foci"]:
        if only and f["id"] != only: continue
        s, lead = f.get("summary"), f.get("lead")
        todo = [(c, todo_body(c)) for c in f["checks"] if not c["done"] and todo_body(c) is not None]
        if waits:
            # One meaning for "needs you" (2026-11-16): the In short, the Needs you lines, the to-do list and the list of what waits on
            # the person are four places that say it, and the person reads whichever is in front of them.
            mine, was = here.get(f["id"], []), off.get(f["id"], [])
            if lead and lead["state"] == "needs you" and not ((s or {}).get("needs") or (s or {}).get("hidden") or todo or mine):
                out.append({"focus": f["id"], "kind": "needs nothing", "part": "lead", "what": "In short says Needs you, and nothing in the focus is listed as waiting on them", "in": lead["text"][:80],
                            "fix": f"if something still waits on them, put it under ## Needs you with its #thread (hive focus set {f['id']}) and write the For you line in that thread, so it is counted where they look; if nothing does, open the In short with the state it is in now"})
            # HA-9 (2026-11-17): a cold reader of the In short alone got what is theirs right on 8 of 19 cards; on 3 it said On track while the card listed asks
            if lead and lead["state"] != "needs you" and (s or {}).get("needs") and not re.search(r"\byours?\b|\bfor you\b|\bneeds you\b|\bwaits? on you\b|\bup to you\b", lead["text"], re.I):
                out.append({"focus": f["id"], "kind": "ask not in In short", "part": "lead", "what": "the card lists something under Needs you, and the In short says nothing is theirs", "in": lead["text"][:80],
                            "fix": f"end the In short with what is theirs, in a few words (\"Yours: ...\"), or open it with Needs you when that is the state: hive focus lead {f['id']} \"...\""})
            # HA-9i (2026-11-18): the one thing an In short names must be a Now line; a cold reader marked the rest wrong
            if lead and (s or {}).get("now"):
                try:
                    core_path(); import rollup
                    _card = "## Now\n" + "\n".join("- " + n for n in s["now"]) + "\n## Needs you\n" + "\n".join("- " + n for n in s.get("needs") or [])
                    _ok = rollup.on_now(lead["text"], _card) and not rollup.stray_figures(lead["text"], _card)
                except Exception: _ok = True
                if not _ok:
                    out.append({"focus": f["id"], "kind": "one thing not on card", "part": "lead", "what": "the In short names a figure or date that no Now line carries, or shares no words with any Now line", "in": lead["text"][:80],
                                "fix": f"name in the In short the thing a Now line says (a figure or date it states), or add the line: hive focus lead {f['id']} \"...\""})
            keys = [(c, body, ask_key(body)) for c, body in todo]
            for i, (c, body, k) in enumerate(keys):
                # The same step twice on the person's list (2026-11-16: one decision, added by two agents a day apart).
                first = next((d for d, _, o in keys[:i] if near_key(k, o, 4, 0.5)), None)
                if first: out.append({"focus": f["id"], "kind": "to-do twice", "part": "to-do", "what": f"to-do {c['id']} says the same as {first['id']}", "in": c["text"][:80], "fix": f"the person reads one step twice: keep the one that says more and tick the other (hive focus check done {c['id']}, or hive focus check done {first['id']})"})
                if NO_RUSH.search(body): continue
                # Said by something the person is told about: a line anywhere in nearly its words, a line, ask or bar of this focus
                # in other words or named by its id, or a Needs you line of the card.
                ids = todo_ids(body)
                if todo_rows(body, opens, mine) or any(near_key(k, ask_key(n)) for n in (s or {}).get("needs") or []): continue
                twin = (next((r for _, r in was if r.get("post") in ids), None) or next((r for o, r in was if near_key(k, o, 4, 0.5)), None)
                        or next((r for o, r in gone if same_key(k, o)), None))
                if twin and (twin.get("rule") in TWIN_GONE or any(str(twin.get("post")) in r["text"] for _, r in mine)): continue   # it never waited, or an open bar names it
                out.append({"focus": f["id"], "kind": "to-do off the list", "part": "to-do", "what": f"to-do {c['id']} is the person's, and nothing like it is on the list of what waits on them", "in": c["text"][:80],
                            "check": c["id"], "twin": str(twin["post"]) if twin and twin.get("post") else None,
                            "fix": (f"its For you line in #{twin['thread']} came off that list: {twin['why']}. " if twin else "no For you line, ask or status bar says it. ")
                                   + f"Settled or dropped: tick it (hive focus check done {c['id']}). Work stops until they do it: write the For you line in its thread, so they are told. "
                                     "No rush: tick it and add it again as an offer (\"For you: if you want …\"), which ends by itself after 21 days"})
            # A Needs you line asks for an Approve, and the ask itself is gone (1231202497e7, 2026-12-31): its "by" day had passed, so the
            # page drew the card's line alone, with no Approve button, and opened another post of the chat.
            for n in (s or {}).get("needs") or []:
                if not APPROVE_LINE.search(n): continue
                k, ids, tags = ask_key(n), todo_ids(n), set(THREAD_TAG.findall(n))
                if any(same_key(k, o) for o, _ in opens) or any(r["thread"] in tags or r.get("post") in ids or r.get("ask") in ids for _, r in opens) or any(near_key(k, o, 3) for o, _ in mine): continue
                twin = (next((r for _, r in gone if r.get("post") in ids), None) or next((r for o, r in gone if r["thread"] in tags and near_key(k, o)), None)
                        or next((r for o, r in gone if same_key(k, o)), None))
                if twin and twin.get("rule") in TWIN_GONE: continue
                out.append({"focus": f["id"], "kind": "approve with no ask", "part": "needs", "what": "the line asks for an Approve, and no open ask stands behind it, so its row has no Approve button", "in": n[:80],
                            "twin": str(twin["post"]) if twin and twin.get("post") else None,
                            "fix": (f"its ask in #{twin['thread']} (post {twin['post']}) came off the list: {twin['why']}. " if twin and twin.get("post") else "")
                                   + f"Still wanted: ask again in a new post with a new day, and name that post in the line (#POST). Settled: take the line off. hive focus show {f['id']}, then hive focus set {f['id']}"})
        # An open For you to-do on a card that lists nothing as the person's (2026-12-17): rollup.align() writes the In short's tail
        # from the Needs you lines alone, so ui-redesign and chip-flow read "Nothing is yours." with an App Store key and an Approve open.
        if todo and s and not s.get("needs") and not any(re.match(r"\W*(Needs you|For you|Yours?):", n) for n in s.get("now") or []):
            c, body = todo[0]
            out.append({"focus": f["id"], "kind": "to-do not on card", "part": "needs", "what": f"to-do {c['id']} is the person's, and the card has no Needs you line, so its In short ends \"Nothing is yours.\"" + (f" ({len(todo) - 1} more such)" if len(todo) > 1 else ""),
                        "in": c["text"][:80], "check": c["id"],
                        "fix": f"if it is still theirs, put it under ## Needs you with its #thread (hive focus show {f['id']}, then hive focus set {f['id']}), \"if you want ...\" for an offer; if it is settled, tick it (hive focus check done {c['id']})"})
        # A date that has gone by, and a day word in an old line (2026-11-16): both were right on the day they were written.
        # The arc too (12222036facf): "Next read 1 Dec" stood as the current state on the page until 22 Dec.
        arc = f.get("arc")
        dated = ([("lead", lead["text"], lead.get("since") or lead.get("at"), None)] if lead else []) + ([("arc", arc["text"], arc.get("at"), None)] if arc else []) + [(part, b, a, None) for part in ("now", "needs", "lately") for b, a in zip((s or {}).get(part) or [], (s or {}).get(part + "_at") or [])] + [("to-do", c["text"], c.get("at"), c["id"]) for c in f["checks"] if not c["done"]]
        for part, b, wrote, cid in dated:
            if not wrote: continue
            redo = f"if it happened, tick it (hive focus check done {cid}); if it is still to do, tick it and add it again with the day it is now due" if cid else f"\"Where it stands\" on the page still says it: write it again from the newest posts (hive focus arc {f['id']} \"...\")" if part == "arc" else "say what happened that day, or give the new date"
            for said, d in (late_dates(b, wrote, at) if part != "lately" else []):
                out.append({"focus": f["id"], "kind": "past date", "part": part, "what": f"{said} has passed", "in": b[:80], "fix": f"it was still ahead when this was written {days(wrote, at)} ago: {redo}"})
            m = DAY_WORD.search(b)
            if m and at - float(wrote) > DAY_WORD_OLD:
                out.append({"focus": f["id"], "kind": "says today", "part": part, "what": f"\"{m.group(0)}\" in a line written {days(wrote, at)} ago", "in": b[:80], "fix": (f"write {day_meant(m.group(0), wrote)} in its place" if day_meant(m.group(0), wrote) else "name the day") + ", so it reads right on any day" + (f": tick it and add it again (hive focus check done {cid})" if cid else "")})
        # An ask that has stood too long, by the day it was first asked: a rewording no longer makes it look new to the agent that writes the
        # card. A flag and no more: a live ask stays up however old it is, so nothing here takes a line down or counts it as cleared.
        for b, a in zip((s or {}).get("needs") or [], (s or {}).get("needs_first") or []):
            offer = bool(OFFER_TODO.search(b)) and not HELD_TODO.search(b)
            if a and at - float(a) >= (OFFER_DAYS if offer else ASK_OLD_DAYS) * 86400:
                out.append({"focus": f["id"], "kind": "old offer" if offer else "old ask", "part": "needs", "what": f"first asked {days(a, at)} ago", "in": b[:80],
                            "fix": "nobody took it up: take the line off the card, and say so in its thread" if offer else
                                   "look in its thread and at the thing itself: done, answered or overtaken, take the line off; work goes on without it, write it as an offer (\"If you want: ...\"); still theirs, leave it, a new wording doesn't make it new"})
        if not s and f["threads"]: out.append({"focus": f["id"], "kind": "missing", "what": "no summary yet", "fix": f"hive focus set {f['id']} <<'X' with ## Now and ## Lately bullets"})
        if not s and not lead: continue
        s = s or {"now": [], "lately": [], "needs": []}
        for part in ("lead", "now", "lately", "needs"):
            for b in ([lead["text"]] if lead else []) if part == "lead" else s[part]:
                for name, rx, fix in JARGON:
                    m = rx.search(b)
                    if m: out.append({"focus": f["id"], "kind": name, "part": part, "what": m.group(0).strip(), "in": b[:80], "fix": fix})
                if part != "lead" and len(b) > MAX_BULLET: out.append({"focus": f["id"], "kind": "long bullet", "part": part, "what": b[:60] + "…", "fix": f"keep a bullet under {MAX_BULLET} characters: one thing, in plain words"})
        if f.get("summary") and not s["now"] and not s["lately"]: out.append({"focus": f["id"], "kind": "empty", "what": "no bullets", "fix": "give at least one ## Now bullet"})
        # In short: the one part a person who reads nothing else gets (2026-11-16). Missing, without its state, too long, or left
        # behind by the lines under it.
        lines_at = [float(a or 0) for a in (s.get("now_at") or []) + (s.get("lately_at") or [])]
        if not lead:
            if len(s["now"]) + len(s["lately"]) >= 3: out.append({"focus": f["id"], "kind": "no lead", "part": "lead", "what": "no In short", "fix": f"say in one or two sentences whether the focus is on track against its aim and the one thing that matters now, for someone who reads nothing else: hive focus lead {f['id']} \"On track: …\" (it opens with {VERDICTS})"})
        else:
            if not lead["state"]: out.append({"focus": f["id"], "kind": "no state", "part": "lead", "what": "In short opens with no state", "in": lead["text"][:80], "fix": f"open it with {VERDICTS} and a colon: the card shows that word first"})
            if len(lead["text"]) > MAX_LEAD: out.append({"focus": f["id"], "kind": "long lead", "part": "lead", "what": f"In short is {len(lead['text'])} characters", "fix": f"keep it under {MAX_LEAD}: the state and the one thing that matters; the rest is what the lines are for"})
            if lines_at and max(lines_at) - float(lead.get("at") or 0) > LEAD_OLD:
                out.append({"focus": f["id"], "kind": "old lead", "part": "lead", "what": f"In short was last written {(max(lines_at) - float(lead.get('at') or 0)) / 86400:.0f} days before the newest line", "fix": f"read it against the lines as they are now: rewrite it, or set the same text again to say it still holds (hive focus lead {f['id']} \"…\")"})
        if len(s["now"]) > MAX_NOW: out.append({"focus": f["id"], "kind": "too many", "part": "now", "what": f"{len(s['now'])} Now lines", "fix": f"keep the {MAX_NOW} that matter at this focus's level; merge the rest, move what is settled to Lately, or leave it to its thread's status"})
        for i in s.get("hidden") or []:
            b = s["now"][i]
            out.append({"focus": f["id"], "kind": "hidden ask", "part": "now", "what": reads_as_ask(b) or "", "in": b[:80], "fix": "if only the person can do it and it is still open, move the line under ## Needs you with its #thread, so the page shows it as waiting on them; if it isn't theirs, say who does it"})
        if not f.get("summary"): continue
        if results is None: results = newest_results(posts)
        t, _, p = max((results[th] for th in set(f["threads"]) if th in results), key=lambda r: (r[0], -r[1]), default=(0, 0, None))   # at the same time, the first on the board, as newest_result
        if p and t > float(s.get("at") or 0) + 60:
            out.append({"focus": f["id"], "kind": "stale", "what": f"a result was posted in #{p['thread']} by {p.get('from')} after the summary", "fix": f"the agent that posts a result updates the summary in the same run: hive focus set {f['id']}"})
    return out

BOARD_KINDS = ("stale", "needs nothing", "to-do off the list", "approve with no ask")   # lint's findings that hold a card against the whole board

def lint_card(st, fid):
    """lint()'s findings on one card that need nothing but the card, for the command that just wrote a line on it: reading the board for the
    other four took 2.5 s of every card line, for notes on lines the writer hadn't touched. `hive focus set`, `hive focus lint` and the keeper's round still give those."""
    return [i for i in lint(st, [], only=fid, waits={"open": [], "closed": []}) if i["kind"] not in BOARD_KINDS]

def asked_only(thread):
    """An "Ask the Hive" conversation answers a question from the notes: it can be filed under a focus, but no work moved, so its answer owes the card nothing (ad775, 2026-11-09; R34)."""
    return str(thread).startswith("kb-ask-")

SUMMARY_SLACK_S = 600   # tidy.SUMMARY_SLACK_S: without it a run that set its card and then ended with `hive post --end` was held to set it again (ad388, 11-22)

def nudge(name, thread, since, posts=None, own=None, st=None):
    """For the inbox hook: one line when `name` posted a result in `thread` since `since` and the thread's focus has an older summary (or none). None otherwise.
    `own` is the run's own thread: any other thread is named in the line, since "this thread" would point the agent at the wrong card."""
    st = state() if st is None else st; posts = board_posts() if posts is None else posts
    fid = focus_of(st, thread, posts)
    if not fid or asked_only(thread): return None
    f = find(st, fid)
    mine = [p for p in posts if p.get("thread") == thread and str(p.get("from", "")).lower() == name and ts(p.get("at")) >= since]
    t, p = newest_result({thread}, mine)
    if not p: return None
    s = f.get("summary")
    if s and float(s.get("at") or 0) >= t - SUMMARY_SLACK_S: return None   # the tidy's rule: a card set just before the result (the Stop order, then `hive post --end`) is current
    lead = f.get("lead")
    short = (f"Then read In short against the lines as you left them (now: \"{lead['text'][:200]}\") and rewrite it if it is no longer the verdict: hive focus lead {f['id']} \"On track: …\"" if lead else
             f"Then give it its In short, which the person reads first and often alone, in one or two sentences (is the focus on track against its aim, and the one thing that matters now): hive focus lead {f['id']} \"On track: …\" (it opens with {VERDICTS})")
    return (f"{'This thread' if own in (None, thread) else f'#{thread}, where you posted a result,'} is in the focus \"{f['name']}\" and its summary is {'older than your result' if s else 'not written yet'}. The person reads the focus card, "
            f"not the thread, so update it now, in plain words: what is being done and what changed, each line opening with its topic and a colon, with @agent and #thread where they help. "
            # hive-meta L172f: in 47 of 88 keeper rounds (12-04..12-07) agents still copied the card to a file and hand-edited it, though every
            # sampled edit was one topic's Now line and/or one new Lately line; the line commands come first so that is the path taken
            f"Your own topic's line needs no show or set: hive focus line {f['id']} \"Topic (#{thread}): what changed\" replaces it or adds it to Now, "
            f"and hive focus line --done {f['id']} \"Topic (#{thread}): what landed\" moves it to the top of Lately, or adds it there (on a result post: --card-line / --card-done {f['id']}:\"…\"; repeat for two lines).\n"
            f"Only to rewrite several topics, run hive focus show {f['id']} first and keep the others' lines; anything only the person can do goes under ## Needs you, never inside a Now line:\n"
            f"hive focus set {f['id']} <<'X'\n## Now\n- Topic: …\n## Lately\n- …\nX\n{short}.\n"
            f"If you read the card and your result changes nothing it says, don't rewrite it: hive focus set {f['id']} --still \"why\".\n" + reader(f, posts))

FILE_ASKED = STATE / "file-asked.jsonl"     # {thread, name, at, file, title}: which agent was asked to file or title which conversation
REASK_S = 600     # the same run is asked once more at a Stop this long after its first file-and-title ask (R83, a79ca 11-23)
META, RENAMED = STATE / "thread-meta.json", STATE / "renamed.jsonl"
HEXID = re.compile(r"[0-9a-f]{12}")

def _titled(thread):
    """True when the thread has a real title: a name that is not a board id, the person's own title (thread-meta) or an `hive rename`."""
    if not HEXID.fullmatch(thread): return True
    try:
        m = json.loads(META.read_text()).get(thread) or {}
        if m.get("title"): return True
    except (OSError, ValueError, AttributeError): pass
    try: return any(json.loads(l).get("thread") == thread for l in RENAMED.read_text().splitlines() if l.strip())
    except (OSError, ValueError): return False

def threads_posted(name, thread, since, posts):
    """The run's own thread first, then the other threads `name` posted in since `since` (a keeper run posting in someone else's thread), newest post first:
    the cap drops the oldest. In board order it dropped the newest, and a long run's last result got no card ask (adfbe's 21st thread, 12-24)."""
    last = {}
    for i, p in enumerate(posts):
        th = p.get("thread")
        if th and th != thread and str(p.get("from", "")).lower() == name and ts(p.get("at")) >= since: last[th] = i
    return [thread] + sorted(last, key=last.get, reverse=True)[:19]

EARLIER_S = 6 * 3600   # how far before a run's start its file-and-title ask looks: a run that dies on a usage limit gets no Stop (aabe2, 11-28)
TURN_ENDED = ("finished", "woken", "reaped")   # the ends in ~/log.jsonl after a Stop hook. Every other one can cut a run mid-step: limit, pause_stopped, line_stopped, a kill, ... ("moved" mostly had its Stop, not always; an ask already made isn't repeated)
CUT_BACK_MAX_S = 8 * 86400   # from the cut: a weekly limit's longest pause, and a day

def look_back(name, start):
    """How far back the Stop of a run that started at `start` looks for posts nobody asked about: EARLIER_S, or, when the runs just
    before it were cut off (not TURN_ENDED), the start of the first of them. 37 of the 166 cut runs of 12-10 to 12-24 sat out over 5 h (a
    weekly limit 36 h), so what they had posted before the cut was past the 6 h and their resumed run's Stop never asked for it."""
    back, runs = start - EARLIER_S, []
    try:
        with (HOME / "log.jsonl").open("rb") as f:
            f.seek(0, 2); size = f.tell(); f.seek(max(0, size - 12_000_000)); lines = f.read().splitlines()   # about three weeks here
    except OSError: return back
    key = json.dumps(name).encode()
    for l in lines:
        if key not in l or b'"start"' not in l and b'"end"' not in l: continue
        try: r = json.loads(l); at = ts(r.get("at"))
        except (ValueError, TypeError, AttributeError): continue
        if r.get("name") != name or at > start or r.get("event") == "start" and at >= start - 1: continue   # from the run that asks, its own start row (the last run's end can be 1 s before it)
        if r.get("event") == "start": runs.append([at, at, None, r.get("pid")])
        elif r.get("event") == "end" and runs and runs[-1][3] == r.get("pid"): runs[-1][1:3] = at, r.get("by")   # by pid: an end whose own start is past the part read isn't the last run's
    for at, ended, by, _ in reversed(runs):
        if by in TURN_ENDED or ended < start - CUT_BACK_MAX_S: break
        back = min(back, at)
    return back

def summary_nudges(name, thread, since, posts, st=None):
    """The summary reminders for a run: one per focus, over every thread it posted a result in, as the file ask does (rsi-lab-pickups: a keeper or a lab run posting its result in another focus's thread left that card stale)."""
    st, out, seen = (state() if st is None else st), [], set()
    for th in threads_posted(name, thread, since, posts):
        fid = focus_of(st, th, posts)
        if fid in seen: continue
        m = nudge(name, th, since, posts, own=thread, st=st)
        if m: seen.add(fid); out.append(m)
    return out

RUNS = HOME / "run"

def run_live(r):
    """A ~/run/NAME.json record is still going: its pid lives and, when the record has it, started when the run did (the starter's
    `proc`, /proc/PID/stat field 22), so a pid reused after a reboot is not taken for it."""
    try:
        st_ = Path(f"/proc/{int(r['pid'])}/stat").read_text().rsplit(")", 1)[1].split()
        return not r.get("proc") or st_[19] == str(r["proc"])
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError): return False

def _still_in_asked_run(name, at):
    """True when `name` is still in the run it was asked in (its run file started before the ask and the run lives): it may yet act."""
    try:
        r = json.loads((RUNS / f"{name}.json").read_text())
        return ts(r.get("at")) <= at and run_live(r)
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return False

def _new_run_since(name, at):
    """True when `name` is in a live run that started after `at`: an ask from its earlier run did not reach this one."""
    try:
        r = json.loads((RUNS / f"{name}.json").read_text())
        return ts(r.get("at")) > at and run_live(r)
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return False

def test_chat(thread, posts):
    """A chat a test browser or test post opened (dash TEST_PERSON) that the person never wrote in: nothing to file or title."""
    return any(p.get("id") == thread and p.get("from") == "person-test" for p in posts) and not any(p.get("thread") == thread and p.get("from") == "person" for p in posts)

def ever_tagged(recs):
    """The threads anybody ever put in a focus or took out of one."""
    return {r.get("thread") for r in recs if r.get("kind") == "tag"}

def file_nudge(name, thread, since, posts=None, st=None, run_since=None, tagged=None):
    """For the inbox hook: one line, once per conversation ever, when `name` posted in `thread` since `since` and the thread is in no
    focus (nobody ever tagged it, so the person has not put it in Misc on purpose) or still has its board id for a title. The agent
    that worked in it files it and names it at its own hand-off: no hourly tidy pass (the person, 2026-11-08, post 1108153548ec,
    time invariance). Asks are recorded in FILE_ASKED so the audit pass can see who was asked and did not. None otherwise.
    run_since: when since reaches back before this run, a thread `name` posted in only before run_since is asked about only if
    `name` was never asked about it. tagged: ever_tagged(), from a caller that asks about many threads."""
    st = state() if st is None else st; posts = board_posts() if posts is None else posts
    if not any(p.get("thread") == thread and str(p.get("from", "")).lower() == name and ts(p.get("at")) >= since for p in posts): return None
    if test_chat(thread, posts): return None
    if run_since is not None and not any(p.get("thread") == thread and str(p.get("from", "")).lower() == name and ts(p.get("at")) >= run_since for p in posts):
        try:
            if any(r.get("thread") == thread and r.get("name") == name for r in map(json.loads, filter(str.strip, FILE_ASKED.read_text().splitlines()))): return None
        except (OSError, ValueError): pass
    try:
        # asked within the hour, this agent or one still in the run it was asked in (it may yet act). One whose run is over did not
        # act, so the next agent to stop is asked: 11-23, a79ca was asked at 19:20 for its helpers' threads, stopped at 19:35, and
        # the helpers stopping at 19:51 and 19:59 were never asked, being inside its hour (thread improve, 7 pickups in a day)
        # the same agent is asked again when it is in a new run since the ask (11-23: a79ca, asked 19:20, ended without filing, woken
        # again at 19:50 to post in the same threads, was not asked and the 20:19 pass found two untitled; rsi-lab keeper a6a48)
        # an ask can be lost on its way (11-23, a79ca: its turn ended at 19:20:26, the slow hook recorded the ask at 19:20:34 while a
        # finished background task had already started the next turn, and the text never reached it); at its real end at 19:35 the
        # same-run rule kept it silent. So the same run is asked once more at a later Stop, REASK_S after the first, and no more (R83)
        recent = [r for l in FILE_ASKED.read_text().splitlines() if l.strip()
                  if (r := json.loads(l)).get("thread") == thread and now() - r.get("at", 0) < 3600]
        mine = [r for r in recent if r.get("name") == name and not _new_run_since(name, r.get("at", 0))]
        if len(mine) >= 2 or any(now() - r.get("at", 0) < REASK_S for r in mine): return None
        if any(r.get("name") != name and _still_in_asked_run(r.get("name"), r.get("at", 0)) for r in recent): return None
    except (OSError, ValueError): pass
    unfiled = thread not in (ever_tagged(records()) if tagged is None else tagged) and focus_of(st, thread, posts) is None
    untitled = not _titled(thread)
    if not (unfiled or untitled): return None
    try:
        STATE.mkdir(parents=True, exist_ok=True)
        with FILE_ASKED.open("a") as f: f.write(json.dumps({"thread": thread, "name": name, "at": now(), "file": unfiled, "title": untitled}) + "\n")
    except OSError: return None
    out = []
    if unfiled:
        names = ", ".join(f"{f['id']} ({f['name']})" for f in st["foci"] if not f.get("off"))[:900]
        out.append(f"This conversation is in no focus, so the person won't find it on a focus page. File it in the focus it serves: "
                   f"hive focus tag {thread} FOCUS. The foci are: {names}. If none fits and the work will last, make one: hive focus new ID \"Name\" --thread {thread}. If it is plumbing the person needn't see, say so: hive focus tag {thread} --off.")
    if untitled:
        out.append(f"The conversation still shows its first words as a title. Give it a short title in plain words that says what it is about: "
                   f"hive rename {thread} \"…\" (the person's own title always wins).")
    return " ".join(out)

def put_away(fid, needs):
    """Tells the agent which of the Needs you lines it just wrote the person already put away (putaway.py; off unless config.json turns it on). After the write, which it never blocks."""
    if not needs: return
    try:
        import putaway
        sys.stdout.flush()
        if said := putaway.notice([{"src": "summary", "focus": fid, "text": n, "t": time.time()} for n in needs]): print(said, file=sys.stderr)
    except Exception: pass   # the write has landed: nothing here may make it look failed

def fmt_lint(items, each=0):
    """The flags as lines. each: at most that many of one kind in one focus, then a line counting the rest (`set` prints the
    flags after every summary, and twelve passed dates would bury the one flag about the lines just written)."""
    out, seen, more = [], {}, {}
    for i in items:
        k = (i["focus"], i["kind"]); seen[k] = seen.get(k, 0) + 1
        if each and seen[k] > each: more[i["focus"]] = more.get(i["focus"], 0) + 1; continue
        out.append(f"{i['focus']}: {i['kind']}: {i['what']}" + (f"  (in: {i['in']})" if i.get("in") else "") + f"\n    → {i['fix']}")
    out += [f"{fid}: {n} more of the same kinds: hive focus lint {fid}" for fid, n in more.items()]
    return "\n".join(out) or "nothing flagged"

def check_by_words(st, args, what="done"):
    """hive-meta L172g: the one to-do item `args` names by words, for agents that show the card only to find its id. A first word that is a
    focus id narrows the search to that focus. The words (three letters up) must all be in the item's text; done and confirm look only at
    items not yet done (untick and confirm only at done ones). Returns the id; raises ValueError with the candidates when none or several match."""
    foci = st["foci"]; args = list(args)
    if len(args) > 1 and (g := find(st, args[0])) and g in foci: foci, args = [g], args[1:]
    words = set(re.findall(r"[a-z0-9]{3,}", " ".join(args).lower()))
    if not words: raise ValueError(f"no item {' '.join(args)!r}: give its id (c0123) or words from its text")
    want_done = what in ("untick", "confirm")
    hits = [c for g in foci for c in g["checks"] if bool(c["done"]) == want_done and words <= set(re.findall(r"[a-z0-9]{3,}", c["text"].lower()))]
    if len(hits) == 1: return hits[0]["id"]
    if not hits: raise ValueError(f"no {'ticked' if want_done else 'open'} item has all of: {' '.join(sorted(words))} (hive focus check list FOCUS)")
    raise ValueError(f"{len(hits)} items match, give more words or the id: " + " | ".join(f"{c['id']} {c['text'][:50]}" for c in hits[:5]))

LINK_MAX = 2000
def check_link(u):
    """Whether `u` can be a to-do's link: one plain http(s) address, no name before an @ in the host."""
    return isinstance(u, str) and len(u) <= LINK_MAX and re.fullmatch(r"https?://[A-Za-z0-9.-]+(?::\d+)?(?:[/?#][!-~]*)?", u) is not None
def check_id(recs): return f"c{sum(1 for r in recs if r['kind'] == 'check') + 1:04d}"

def say_off(thread, fid):
    """After a thread is filed in a focus that is switched off or paused: say that it stops too, unless it has a tier of its own (hive-meta R138f)."""
    try:
        import tiers
        d = tiers.load(); tid, why = tiers.tier_of(d, thread, fid, why=True)
        if tiers.switched_off(d, tid): print(f"  {thread} stops now: {why}, and that tier is {tiers.state_text(d, tiers.tier(d, tid))}. Nothing new starts in it until the person switches it on")
    except Exception as e: print(f"hive focus: couldn't read its tier ({type(e).__name__})", file=sys.stderr)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="hive focus", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("list"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("new"); p.add_argument("id"); p.add_argument("name", nargs="?"); p.add_argument("--thread"); p.add_argument("--off", action="store_true")
    p = sp.add_parser("tag"); p.add_argument("thread"); p.add_argument("focus", nargs="?"); p.add_argument("--off", action="store_true")
    p = sp.add_parser("track", help="a track: one piece of work in a focus that threads are filed under")
    p.add_argument("focus"); p.add_argument("id", nargs="?"); p.add_argument("name", nargs="*")
    p.add_argument("--add", action="append", default=[], metavar="THREAD"); p.add_argument("--drop", action="append", default=[], metavar="THREAD")
    p.add_argument("--say", metavar="TEXT", help="the track's summary: one or two plain lines on where the work stands"); p.add_argument("--off", action="store_true")
    p.add_argument("--join", nargs="?", const="", metavar="AGENT", help="put an agent on the track (you, without a name); an agent can be on several")
    p.add_argument("--leave", nargs="?", const="", metavar="AGENT", help="take an agent off the track (you, without a name)")
    p.add_argument("--post", action="append", default=[], metavar="POST", help="file one post under the track (its chat stays where it is); hive post --track F/ID does this")
    p.add_argument("--unpost", action="append", default=[], metavar="POST", help="take a filed post off the track")
    p = sp.add_parser("link"); p.add_argument("a"); p.add_argument("b"); p.add_argument("--off", action="store_true")
    p = sp.add_parser("relate"); p.add_argument("focus"); p.add_argument("what", choices=RELATE); p.add_argument("target"); p.add_argument("--why", default=""); p.add_argument("--off", action="store_true")
    p = sp.add_parser("set"); p.add_argument("focus"); p.add_argument("--still", metavar="WHY", help="the card is still right after your result: stamp it as checked now without rewriting it, and say why (a keeper round that changed nothing on it)")
    p = sp.add_parser("line", help="put one Now line on the card: it replaces the Now line with the same topic (the words before the first colon), else adds it; two topics may share a #thread"); p.add_argument("focus"); p.add_argument("text", nargs="+"); p.add_argument("--lead", metavar="TEXT", help="also set In short"); p.add_argument("--done", action="store_true", help="move the Now line with that topic to the top of Lately, as TEXT (what landed); Lately's oldest lines drop off if the card would be too long")
    p = sp.add_parser("show"); p.add_argument("focus")
    p = sp.add_parser("reader"); p.add_argument("focus")
    p = sp.add_parser("lead", help="In short: the one or two sentences the person reads first"); p.add_argument("focus"); p.add_argument("text", nargs="*"); p.add_argument("--off", action="store_true")
    p = sp.add_parser("arc", help="the arc: where the focus stands and goes over weeks"); p.add_argument("focus"); p.add_argument("text", nargs="*"); p.add_argument("--off", action="store_true")
    p = sp.add_parser("seen", help="the person looked at the focus's page, or at the home (the dashboard writes it)"); p.add_argument("focus", nargs="?"); p.add_argument("--home", action="store_true"); p.add_argument("--json", action="store_true", help="print {noted, key, seen: {at, start, base, since}}")
    p = sp.add_parser("keeper"); p.add_argument("focus")
    p = sp.add_parser("aim"); p.add_argument("focus"); p.add_argument("text", nargs="*")
    p = sp.add_parser("check"); p.add_argument("what", choices=["add", "list", "done", "untick", "confirm", "ticked"]); p.add_argument("args", nargs="*", help="add: FOCUS TEXT; done/untick/confirm: ids (c0123), or words from one item's text, after an optional FOCUS"); p.add_argument("--why", default="")
    p.add_argument("--link", default="", help="add: a web address shown under the to-do as \"Open on SITE\" (it doesn't count toward the text's 200 characters)")
    p.add_argument("--top", type=float, default=0, metavar="HOURS", help="add: shown first, and with the list folded too, for this many hours: for one thing the person can do that goes stale (72 at most)")
    p = sp.add_parser("later", help="put off a needs-you item: later (moved to the focus page's Later), moot (not needed), back (shown again)")
    p.add_argument("what", choices=["later", "moot", "back", "list"]); p.add_argument("key", nargs="?"); p.add_argument("--th", default=""); p.add_argument("--focus", default="")
    p.add_argument("--text", default=""); p.add_argument("--t", type=float, default=0); p.add_argument("--ask", default="")   # back: the ask's own id (putaway.py ask_id), never folded again until it is put away anew
    p = sp.add_parser("lint"); p.add_argument("focus", nargs="?"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("file"); p.add_argument("path"); p.add_argument("--post"); p.add_argument("--focus"); p.add_argument("--off", action="store_true")   # a kb note filed under a focus (kb file --from/--focus calls this)
    p = sp.add_parser("brief", help="the group's own instructions and files, given to every agent started in it")
    p.add_argument("focus"); p.add_argument("--set", action="store_true", help="the instructions come on stdin (empty: none)")
    p.add_argument("--file", action="append", default=[], help="copy this file into the group"); p.add_argument("--drop", action="append", default=[], help="take this file (its name) off")
    p.add_argument("--off", action="store_true", help="clear the instructions and the files"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("order"); p.add_argument("ids", nargs="*"); p.add_argument("--reset", action="store_true")
    p = sp.add_parser("moved", help="threads moved between foci lately, newest first"); p.add_argument("--since", default="2d", help="how far back: 30m, 12h, 3d (up to a week)")
    sp.add_parser("json")
    argv = sys.argv[1:] if argv is None else list(argv)
    if not argv: argv = ["list"]   # bare `hive focus` lists them, as orientation's "(`hive focus`)" reads; 46 agent calls a day hit "arguments are required: cmd" (af3f2, 2026-11-20)
    a = ap.parse_args(argv)
    recs = records()
    if a.cmd == "line": st = state(standing(recs, (find(where(recs), a.focus) or {}).get("id")))   # one card is read and written, so the other cards' old summaries stay out
    else: st = state(recs)
    if a.cmd == "list":
        if a.json: print(json.dumps(st["foci"], default=str)); return
        for f in st["foci"]:
            s = f.get("summary"); age = f"summary {int((now() - float(s['at'])) / 3600)} h old" if s else "no summary"
            print(f"{f['id']:<16} {f['name'][:50]:<50} {len(f['threads'])} threads, {age}" + (f", linked: {', '.join(f['links'])}" if f["links"] else ""))
        return
    if a.cmd == "new":
        fid = a.id.strip().lower()
        if not ID.fullmatch(fid) or fid == MISC: sys.exit("hive focus new: the id is lowercase letters, digits and dashes (misc is taken)")
        f = find(st, fid)
        if a.off:
            if not f: sys.exit(f"hive focus new: no focus {fid}")
            if f.get("own"): sys.exit(f"hive focus new: {fid} is one of the person's priorities; it goes when kb/priorities.md changes")
            append({"kind": "focus", "id": fid, "off": True}); print(f"retired focus {fid}"); return
        if not a.name: sys.exit('hive focus new: give the name, hive focus new ID "name"')
        append({"kind": "focus", "id": fid, "name": " ".join(a.name.split())[:80], "thread": (a.thread or "").lstrip("#") or None})
        print(("renamed" if f else "new") + f" focus {fid}: {a.name}"); return
    if a.cmd == "tag":
        th = a.thread.lstrip("#")
        if not THREAD.fullmatch(th): sys.exit("hive focus tag: give a thread name")
        if a.off: append({"kind": "tag", "thread": th, "off": True}); print(f"{th} is out of its focus"); return
        if not (a.focus or "").strip():   # no focus named: say where it is and write nothing (an empty key once filed threads at random)
            cur = focus_of(st, th); f = find(st, cur) if cur else None
            print(f"{th} is in {f['id']} ({f['name']})" if f else f"{th} is in no focus (hive focus tag {th} FOCUS files it)"); return
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus tag: no focus {a.focus!r} (hive focus list)")
        append({"kind": "tag", "thread": th, "focus": f["id"]}); print(f"{th} is in {f['id']} ({f['name']})"); say_off(th, f["id"]); return
    if a.cmd == "track":
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus track: no focus {a.focus!r} (hive focus list)")
        if not a.id:
            if not f["tracks"]: print(f"{f['id']} has no tracks (hive focus track {f['id']} ID \"name\" --add THREAD makes one)"); return
            for t in f["tracks"]: print(f"{t['id']:<20} {t['name'][:50]:<50} {len(t['threads'])} threads" + (f", agents {' '.join(t['agents'])}" if t["agents"] else "") + (f": {t['summary']['text'][:80]}" if t["summary"] else ""))
            return
        tid = a.id.strip().lower()
        if not ID.fullmatch(tid): sys.exit("hive focus track: the id is lowercase letters, digits and dashes")
        cur = next((t for t in f["tracks"] if t["id"] == tid), None)
        if a.off:
            if not cur: sys.exit(f"hive focus track: no track {tid} in {f['id']}")
            append({"kind": "track", "focus": f["id"], "id": tid, "off": True}); print(f"retired track {tid} in {f['id']} (its threads group by parent again)"); return
        name = " ".join(" ".join(a.name).split())[:80]
        if not cur and not name: sys.exit(f'hive focus track: a new track needs a name, hive focus track {f["id"]} {tid} "name"')
        ths = [x.lstrip("#") for x in a.add]; drops = [x.lstrip("#") for x in a.drop]
        bad = [x for x in ths + drops if not THREAD.fullmatch(x)]
        if bad: sys.exit(f"hive focus track: not a thread name: {', '.join(bad)}")
        bad = [x for x in a.post + a.unpost if not re.fullmatch(r"[0-9a-f]{12}", x.lstrip("#"))]
        if bad: sys.exit(f"hive focus track: not a post id: {', '.join(bad)}")   # before any write: a bad id leaves nothing half done
        if not cur or name or a.say is not None:
            append({"kind": "track", "focus": f["id"], "id": tid, **({"name": name} if name else {}), **({"say": " ".join(a.say.split())[:400]} if a.say is not None else {})})
        for th in ths:
            if st["tags"].get(th) != f["id"] and f.get("thread") != th: append({"kind": "tag", "thread": th, "focus": f["id"]})
            append({"kind": "track_thread", "thread": th, "focus": f["id"], "track": tid})
        for th in drops:
            if st["track_of"].get(th) == f"{f['id']}/{tid}": append({"kind": "track_thread", "thread": th, "off": True})
        for pid in a.post: append({"kind": "track_post", "post": pid.lstrip("#"), "focus": f["id"], "track": tid})
        for pid in a.unpost: append({"kind": "track_post", "post": pid.lstrip("#"), "focus": f["id"], "track": tid, "off": True})
        for ag, off in ((a.join, False), (a.leave, True)):
            if ag is None: continue
            ag = (ag or who()).lstrip("@").strip()
            if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,31}", ag): sys.exit(f"hive focus track: not an agent name: {ag!r}")
            append({"kind": "track_agent", "agent": ag, "focus": f["id"], "track": tid, **({"off": True} if off else {})})
        t = next(t for t in state()["foci"] if t["id"] == f["id"])["tracks"]
        t = next((x for x in t if x["id"] == tid), None)
        print(("new" if not cur else "track") + f" {f['id']}/{tid}: {t['name']}, {len(t['threads'])} threads" + (f" ({', '.join(t['threads'])})" if t["threads"] else "")
              + (f", agents {' '.join(t['agents'])}" if t["agents"] else "") + (f", {len(t['posts'])} posts filed" if t["posts"] else "")); return
    if a.cmd == "link":
        fa, fb = find(st, a.a), find(st, a.b)
        if not fa or not fb or fa is fb: sys.exit("hive focus link: give two different foci (hive focus list)")
        append({"kind": "link", "a": fa["id"], "b": fb["id"], **({"off": True} if a.off else {})}); print(("unlinked" if a.off else "linked") + f" {fa['id']} and {fb['id']}"); return
    if a.cmd == "relate":
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus relate: no focus {a.focus!r} (hive focus list)")
        x = a.target.strip().lstrip("@#" if a.what != "file" else "@")
        if a.what == "agent": x = x.lower()
        if not x or (a.what != "file" and not THREAD.fullmatch(x)): sys.exit(f"hive focus relate: give the {a.what}'s name")
        why = " ".join(a.why.split())[:200]
        if not a.off and not why: sys.exit('hive focus relate: say why with --why "..." (one line: what it has to do with the focus)')
        append({"kind": "relation", "focus": f["id"], "what": a.what, "target": x, **({"off": True} if a.off else {"why": why})})
        print(("unrelated" if a.off else "related") + f" {a.what} {x} {'from' if a.off else 'to'} {f['id']}"); return
    if a.cmd == "aim":
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus aim: no focus {a.focus!r} (hive focus list)")
        text = " ".join(" ".join(a.text).split())[:200]
        if not text: print(f.get("aim") or "(no aim yet)"); return
        append({"kind": "aim", "focus": f["id"], "text": text}); print(f"aim of {f['id']}: {text}"); return
    if a.cmd == "seen":
        if who() != "person": sys.exit("hive focus seen: the dashboard records this when the person looks at the home or a focus's page; hive focus reader says when that was")
        if bool(a.home) == bool(a.focus): sys.exit("hive focus seen FOCUS, or hive focus seen --home")
        f = None if a.home else find(st, a.focus.strip().lower())
        if not a.home and not f: sys.exit(f"hive focus seen: no focus {a.focus!r}")
        fid, name = (f["id"], f["id"]) if f else (HOME_ID, "the home")
        cur = st["home_seen"] if not f else f.get("seen")
        noted = now() - (cur or {}).get("at", 0) >= SEEN_EVERY
        if noted: cur = look(cur, append({"kind": "seen", "focus": fid})["at"])
        print(json.dumps({"noted": noted, "key": fid, "seen": seen_out(cur)}) if a.json else f"{name}: seen" if noted else f"{name}: already noted"); return
    if a.cmd == "arc":
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus: no focus {a.focus!r} (hive focus list)")
        cur = f.get("arc")
        if a.off:
            if cur: append({"kind": "arc", "focus": f["id"], "off": True})
            print(f"{f['id']}: no arc now"); return
        raw = " ".join(a.text).strip()
        if not raw and not sys.stdin.isatty():   # as lead: a heredoc is there at once, an idle pipe must not hang
            import select
            try:
                if select.select([sys.stdin], [], [], 0.3)[0]: raw = sys.stdin.read().strip()
            except (OSError, ValueError): pass
        if not raw:
            print(f"{cur['text']}\n(written {days(cur['at'])} ago by {cur.get('from')})" if cur else f"(no arc yet: hive focus arc {f['id']} <<'X' ... where it stands and where it goes over the coming weeks)"); return
        text = " ".join(raw.split())
        if len(text) > ARC_CUT:
            print(f"hive focus arc: {len(text)} characters, the arc keeps {ARC_CUT}: the end was CUT OFF. Two to four sentences.", file=sys.stderr); text = text[:ARC_CUT]
        append({"kind": "arc", "focus": f["id"], "text": text})
        print(f"arc set on {f['id']}")
        for w in arc_doubts(f.get("summary"), text): print("  " + w)
        return
    if a.cmd in ("set", "show", "keeper", "reader", "lead", "line"):
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus: no focus {a.focus!r} (hive focus list; hive focus new ID \"name\" adds one)")
        cur = f.get("lead")
        if a.cmd == "lead":
            if a.off:
                if cur: append({"kind": "lead", "focus": f["id"], "off": True})
                print(f"{f['id']}: no In short now"); return
            raw = " ".join(a.text).strip()
            if not raw and not sys.stdin.isatty():   # a heredoc is there at once; an agent's idle pipe never is, and must not hang the command
                import select
                try:
                    if select.select([sys.stdin], [], [], 0.3)[0]: raw = sys.stdin.read().strip()
                except (OSError, ValueError): pass
            if not raw:
                print(f"{cur['text']}\n(written {days(cur['at'])} ago by {cur.get('from')}" + ("" if cur["at"] == cur["since"] else f"; it has said this for {days(cur['since'])}") + ")" if cur else
                      f"(no In short yet: hive focus lead {f['id']} \"On track: …\", one or two sentences opening with {VERDICTS})"); return
            text = split_lead(raw)[0] or " ".join(raw.split())
            if len(text) > LEAD_CUT:
                print(f"hive focus lead: {len(text)} characters, In short keeps {LEAD_CUT}: the end was CUT OFF. It is one or two sentences; the rest belongs in the lines.", file=sys.stderr); text = text[:LEAD_CUT]
            try: core_path(); import rollup; _card = rollup.card_text(f)
            except Exception: _card = (f.get("summary") or {}).get("text") or ""
            text = aligned(text, _card)
            same = bool(cur) and norm(cur["text"]) == norm(text)
            append({"kind": "lead", "focus": f["id"], "text": text})
            st = state(); f = find(st, f["id"])
            flags = [i for i in lint(st, only=f["id"]) if i.get("part") == "lead"]
            print((f"In short on {f['id']} still holds (it has said this for {days(f['lead']['since'])})" if same else f"In short set on {f['id']}" + (f", shown as \"{f['lead']['state']}\"" if f["lead"]["state"] else ""))
                  + (f"\nreads wrong on the person's page, fix when you can:\n{fmt_lint(flags)}" if flags else ""))
            return
        if a.cmd == "line":
            sm = f.get("summary")
            try:
                if getattr(a, "done", False): text, how, gone = card_done(sm["text"] if sm else "", " ".join(a.text)); how += " to Lately" + (f" ({gone} oldest Lately line{'s' * (gone != 1)} dropped to fit)" if gone else "")
                else:
                    gl = []; text, how = card_line(sm["text"] if sm else "", " ".join(a.text), gl)
                    if gl and gl[0]: print(f"hive focus line: {gl[0]} oldest Lately line{'s' * (gl[0] != 1)} dropped to fit the card", file=sys.stderr)
            except ValueError as e: sys.exit(f"hive focus line: card not changed: {e}")
            take_summary(f, append({"kind": "summary", "focus": f["id"], "text": text, "line": how})); hide_asks(f)   # on the state read above: reading it again cost 0.7 s of every card line
            if a.lead:
                ld = split_lead(a.lead)[0] or " ".join(a.lead.split())
                ld = append({"kind": "lead", "focus": f["id"], "text": aligned(ld, text)[:LEAD_CUT]}); set_lead(f, ld["text"], ld)
            flags = [i for i in lint(st, only=f["id"]) if i["kind"] != "stale"] if a.lead else lint_card(st, f["id"])   # a new In short may say "Needs you": only the board knows
            was = [x.strip() for x in (sm["text"] if sm else "").splitlines() if x.strip() and x not in text.splitlines()]   # L172i: echo the change, so no show is needed to check it
            now_line = " ".join(re.sub(r"^[-*•]\s+", "", " ".join(a.text).strip()).split())   # outside the f-string: Python before 3.12 reads no backslash in its braces
            echo = "".join(f"\n  was: {x[:200]}" for x in was) + f"\n  now: - {now_line}"
            if how.startswith("added"):   # it took no Now line: the ones it may have meant, and how to end each
                echo += "".join(f"\n  left as it is: - {n[:120]}\n    if yours is the same topic, end that one: hive focus line {f['id']} --done {shlex.quote(TOPIC.match(n).group(1) + ': what came of it')}" for n in beside(text, now_line)[:3])
            print((f"{how}: a line on {f['id']}" if a.done else f"{how} a Now line on {f['id']}") + (", In short set" if a.lead else (f"; In short still reads: \"{f['lead']['text'][:160]}\" (rewrite with --card-lead if your line changes it)" if f.get("lead") else "")) + echo
                  + (f"\nreads wrong on the person's page, fix when you can:\n{fmt_lint(flags, 3)}" if flags else ""))
            put_away(f["id"], [n for n in parse_summary(text)["needs"] if n not in parse_summary(sm["text"] if sm else "")["needs"]])
            return
        if a.cmd == "show":
            s = f.get("summary")
            print("\n".join(x for x in (f"## In short\n{cur['text']}\n" if cur else "", s["text"] if s else "" if cur else "(no summary yet)") if x))
            if not sys.stdout.isatty():   # L172g: 81 of 244 shows went to a file for a hand edit, 112 grepped one line or to-do id (12-10..12-13)
                print(f"(no show needed to change one thing: hive focus line {f['id']} \"Topic (#thread): text\" replaces the line with that topic; hive focus check done {f['id']} WORDS ticks the to-do they match)", file=sys.stderr)
            return
        if a.cmd == "keeper": print(keeper(f, board_posts()) or "nobody"); return
        if a.cmd == "reader": print(reader(f, board_posts())); return
        if getattr(a, "still", None) is not None:   # rsi-lab pickups: a truthful "the card already says this" was still a tidy miss (a1f59 on 11-22)
            why = " ".join(a.still.split())[:200]
            s = f.get("summary")
            if not s: sys.exit(f"hive focus set --still: {f['id']} has no summary yet; write one (hive focus set {f['id']} <<'X' ... X)")
            if len(why) < 8: sys.exit("hive focus set --still \"WHY\": say in a few words why your result changes nothing the card says")
            append({"kind": "summary", "focus": f["id"], "text": s["text"], "still": why})
            print(f"summary on {f['id']} checked and left as it was (written {days(s['at'])} ago by {s.get('from')}); if your result did change what is being done, set the lines instead")
            return
        if sys.stdin.isatty(): sys.exit("hive focus set: the summary comes on stdin, a quoted heredoc with ## Now and ## Lately bullets")
        lead, raw = split_lead(sys.stdin.read()); text = raw[:MAX_SUMMARY]
        if len(raw) > MAX_SUMMARY: print(f"hive focus set: {len(raw)} characters, the card keeps {MAX_SUMMARY}: the end was CUT OFF. Shorten it (fewer bullets, higher level) and set it again.", file=sys.stderr)
        parts = parse_summary(text)
        if not parts["now"] and not parts["lately"]: sys.exit("hive focus set: empty; give ## Now and ## Lately bullets" + (f" (In short alone: hive focus lead {f['id']})" if lead else ""))
        append({"kind": "summary", "focus": f["id"], "text": text})
        if lead: lead = aligned(lead, text)
        new_lead = bool(lead) and not (cur and norm(cur["text"]) == norm(lead))
        if new_lead:
            if len(lead) > LEAD_CUT: print(f"hive focus set: In short is {len(lead)} characters and keeps {LEAD_CUT}: the end was CUT OFF.", file=sys.stderr)
            append({"kind": "lead", "focus": f["id"], "text": lead[:LEAD_CUT]})
        st = state(); flags = [i for i in lint(st, only=f["id"]) if i["kind"] != "stale"]
        f = find(st, f["id"])   # as set: the lines' first-seen times feed the reader line
        still = "" if new_lead or not f.get("lead") else (f"\nIn short still reads, from {days(f['lead']['at'])} ago: \"{f['lead']['text']}\"\nIf the lines you just set change that, rewrite it (hive focus lead {f['id']} \"On track: …\"); if it holds, set the same text again to say so.")
        print(f"summary set on {f['id']} ({'In short, ' if new_lead else ''}{len(parts['now'])} now, {len(parts['lately'])} lately" + (f", {len(parts['needs'])} for the person" if parts["needs"] else "") + ")" + still + "\n" + reader(f, board_posts()) + (f"\nreads wrong on the person's page, fix when you can:\n{fmt_lint(flags, 3)}" if flags else ""))
        put_away(f["id"], parts["needs"])
        return
    if a.cmd == "check":
        recs = records()
        if a.what == "add":
            if len(a.args) < 2: sys.exit('hive focus check add FOCUS "text"')
            f = find(st, a.args[0])
            if not f: sys.exit(f"hive focus check: no focus {a.args[0]!r}")
            if a.link and not check_link(a.link): sys.exit(f"hive focus check: --link takes one http(s) address of at most {LINK_MAX} characters, with no spaces")
            if a.top and not 0 < a.top <= 72: sys.exit("hive focus check: --top takes hours, more than 0 and at most 72")
            r = append({"kind": "check", "focus": f["id"], "id": check_id(recs), "text": " ".join(" ".join(a.args[1:]).split())[:200], **({"link": a.link} if a.link else {}), **({"top": round(time.time() + a.top * 3600)} if a.top else {})}); print(f"{r['id']}: {r['text']}")
            if (m := STEP_ID.search(r["text"])): print(f"hive focus check: {m.group(0)!r} is a ladder step id the person can't use; say what it does in plain words (done {r['id']}, then add it again)", file=sys.stderr)
            return
        if a.what in ("list", "ticked"):   # ticked: the person's ticks no agent has checked yet
            f = find(st, a.args[0]) if a.args else None
            for g in st["foci"]:
                if f and g is not f: continue
                for c in g["checks"]:
                    if a.what == "ticked" and not (c["done"] and not c.get("ok")): continue
                    print(f"[{'x' if c.get('ok') else '?' if c['done'] else ' '}] {c['id']} {g['id']}: {c['text']}" + (" (ticked by the person: check it, then confirm or untick --why)" if c["done"] and not c.get("ok") else f" (an offer nobody took up in {OFFER_DAYS} days: ended by itself)" if c["done_by"] == ENDED else f" (closed: {c['closed_why']})" if c.get("closed_why") else ""))
            return
        known = {c["id"]: c for g in st["foci"] for c in g["checks"]}
        if a.args and not all(x in known for x in a.args):
            try: a.args = [check_by_words(st, a.args, a.what)]
            except ValueError as e: sys.exit(f"hive focus check {a.what}: {e}")
        for cid in a.args:
            if cid not in known: sys.exit(f"hive focus check: no item {cid}")
            if a.what == "confirm" and not known[cid]["done"]: sys.exit(f"hive focus check: {cid} isn't ticked; use done")
            kind = {"done": "check_done", "untick": "check_untick", "confirm": "check_ok"}[a.what]
            append({"kind": kind, "id": cid, **({"why": " ".join(a.why.split())[:200]} if a.what in ("done", "untick") and a.why.strip() else {})})
        print(f"{a.what}: " + "; ".join(f"{cid} \"{known[cid]['text'][:160]}\"" for cid in a.args), flush=True)   # L172i: the to-do's own words, so no list is needed to check
        if a.what != "untick" and who() != "person":   # a hint for the agent: never costs the tick that was just written
            try:
                for ln in tick_note(st, [known[cid] for cid in a.args]): print(f"hive focus check: {ln}", file=sys.stderr)
            except Exception: pass
        return
    if a.cmd == "lint":
        f = find(st, a.focus) if a.focus else None
        if a.focus and not f: sys.exit(f"hive focus lint: no focus {a.focus!r}")
        items = lint(st, only=f["id"] if f else None)
        print(json.dumps(items) if a.json else fmt_lint(items)); return
    if a.cmd == "file":
        posts = board_posts(); fid = None
        if a.focus:
            f = find(st, a.focus)
            if not f: sys.exit(f"no focus {a.focus}")
            fid = f["id"]
        elif a.post:
            src = next((p for p in posts if p.get("id") == a.post), None)
            if not src: sys.exit(f"no post {a.post} on the board")
            fid = focus_of(st, src.get("thread"), posts)
        if not fid: print("no focus for it (the post's thread is in Misc; give --focus ID)"); return
        append({"kind": "file", "focus": fid, "path": a.path.strip(), **({"post": a.post} if a.post else {}), **({"off": True} if a.off else {})})
        print(("taken off" if a.off else "listed on") + f" the focus page of {fid}: {a.path.strip()}"); return
    if a.cmd == "brief":
        f = find(st, a.focus)
        if not f: sys.exit(f"hive focus brief: no focus {a.focus!r} (hive focus list)")
        b = f.get("brief") or {"text": "", "files": []}
        if (a.set or a.file or a.drop or a.off) and who() != "person":
            sys.exit("hive focus brief: a group's instructions and files are the person's to set, from its focus page")
        if not (a.set or a.file or a.drop or a.off):
            if a.json: print(json.dumps(b)); return
            print(b["text"] or "(no instructions)")
            for x in b["files"]: print(f"file: {x}")
            return
        text, files = ("", []) if a.off else (b["text"], list(b["files"]))
        gone = list(b["files"]) if a.off else []
        if a.off and (GROUP_FILES / f["id"]).is_dir() and not (GROUP_FILES / f["id"]).is_symlink():   # off empties the group's folder, strays included
            gone += [str(x) for x in (GROUP_FILES / f["id"]).iterdir() if x.is_file() or x.is_symlink()]
        if a.set and not a.off:
            if sys.stdin.isatty(): sys.exit("hive focus brief --set: the instructions come on stdin, a quoted heredoc")
            text = sys.stdin.read().strip()
            if len(text) > BRIEF_MAX: sys.exit(f"hive focus brief: {len(text)} characters; a group's instructions take {BRIEF_MAX} at most")
        for d in a.drop:
            keep = [x for x in files if Path(x).name != Path(d).name]
            if len(keep) == len(files): sys.exit(f"hive focus brief: no file {d!r} in {f['id']}")
            gone += [x for x in files if x not in keep]; files = keep
        add = []
        for src in a.file:
            sp_ = Path(src).expanduser()
            if not sp_.is_file() or sp_.is_symlink(): sys.exit(f"hive focus brief: {src} isn't a file")
            if sp_.stat().st_size > BRIEF_FILE_MAX: sys.exit(f"hive focus brief: {sp_.name} is over {BRIEF_FILE_MAX // 1_000_000} MB")
            add.append(sp_)
        d = GROUP_FILES / f["id"]
        named = {}
        for sp_ in add:
            name = re.sub(r"[^A-Za-z0-9_. -]+", "_", sp_.name).strip(" .") or "file"
            if name in named: sys.exit(f"hive focus brief: {named[name].name} and {sp_.name} would both be saved as {name}; rename one")
            named[name] = sp_
        if len({*files, *(str(d / n) for n in named)}) > BRIEF_FILES: sys.exit(f"hive focus brief: a group takes {BRIEF_FILES} files at most")
        if named:
            import shutil, tempfile
            if d.is_symlink() or GROUP_FILES.is_symlink(): sys.exit(f"hive focus brief: {d} is a link; not writing through it")
            d.mkdir(parents=True, exist_ok=True)
            for name, sp_ in named.items():
                dst = d / name
                files = [x for x in files if x != str(dst)]   # the same name again replaces it
                fd, tmp = tempfile.mkstemp(dir=d, prefix=".up-"); os.close(fd)
                shutil.copyfile(sp_, tmp); os.replace(tmp, dst); files.append(str(dst))   # replace, never write through a link planted at dst
        for x in gone:
            if x not in files and Path(x).parent == d:
                try: Path(x).unlink()
                except OSError: pass
        append({"kind": "brief", "focus": f["id"], "text": text, "files": files})
        print(f"{f['id']}: " + (f"{len(text)} characters of instructions" if text else "no instructions") + f", {len(files)} file" + ("" if len(files) == 1 else "s")); return
    if a.cmd == "order":
        if a.reset: append({"kind": "order", "ids": []}); print("order back to the default"); return
        if not a.ids: print(" ".join(f["id"] for f in st["foci"])); return
        ids = []
        for k in a.ids:
            f = find(st, k)
            if not f: sys.exit(f"hive focus order: no focus {k!r} (hive focus list)")
            if f["id"] not in ids: ids.append(f["id"])
        append({"kind": "order", "ids": ids})
        print("order: " + " ".join(f["id"] for f in state()["foci"])); return
    if a.cmd == "later":
        if a.what == "list":
            for x in st["later"]: print(f"{x['what']:5} {x.get('focus') or '-'} #{x.get('th') or '-'}: {x.get('text') or ''}  [{x['key']}]")
            return
        if not a.key or len(a.key) > 200: sys.exit("hive focus later later|moot|back KEY [--th T --focus F --text X --t SECONDS]")
        if a.what == "back" and a.key not in {x["key"] for x in st["later"]}: sys.exit(f"hive focus later: {a.key!r} isn't put off")
        f = find(st, a.focus) if a.focus else None
        append({"kind": "later", "key": a.key, "what": a.what, **(({"ask": a.ask[:200], "text": " ".join(a.text.split())[:300]} if a.ask else {}) if a.what == "back" else {"th": a.th[:80] or None, "focus": f["id"] if f else None, "text": " ".join(a.text.split())[:300], "t": a.t or None})})
        print(f"{a.what}: {a.key}"); return
    if a.cmd == "moved":
        mt = re.fullmatch(r"(\d+(?:\.\d+)?)([mhd])", a.since.strip())
        if not mt: sys.exit("hive focus moved: --since like 30m, 12h or 3d")
        cut = now() - float(mt[1]) * {"m": 60, "h": 3600, "d": 86400}[mt[2]]
        rows = [m for m in st["moved"] if m["at"] >= cut]
        if not rows: print("no thread moved between foci in that time"); return
        for m in rows:
            print(f"{dt.datetime.fromtimestamp(m['at']).strftime('%m-%d %H:%M')}  {m['thread']:<14} {m['was'] or '(untagged)'} -> {m['to'] or MISC}  by {m['by']}")
        return
    if a.cmd == "json":
        posts = board_posts()
        by = by_thread(posts)   # keeper reads only its focus's own thread
        for f in st["foci"]: f["keeper"] = keeper(f, by.get(f.get("thread") or f["id"], []))
        home = seen_out(st["home_seen"])
        for f in st["foci"]: f["seen"] = seen_out(f.get("seen"))
        out = {"foci": st["foci"], "tags": st["tags"], "track_of": st["track_of"], "agent_tracks": st["agent_tracks"], "later": st["later"], "moved": st["moved"], "misc": MISC, "home_seen": home, "seen_visit": SEEN_VISIT, "lint": lint(st, posts, waits=person_waits(st, posts)), "activity": activity(st, posts, run_starts(now() - WINDOWS["week"])), "at": now()}
        if lead_follows():   # after the lint, which reads what the agents wrote
            later, same = {x["key"]: x for x in st["later"]}, judged()
            for f in st["foci"]: f["lead"] = page_lead(f, later, same)
        print(json.dumps(out, default=str)); return

if __name__ == "__main__": main()
