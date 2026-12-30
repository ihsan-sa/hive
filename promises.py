#!/usr/bin/env python3
"""Overdue waits: a run that stopped on `Waiting: X` (it handed work to a builder, promised a result by a time, or waits on a job) and then
said nothing more in that thread after X was due. The watchdog's wake_waits names the agent there, once per wait, so it picks the work back up
before the person has to ask (thread friction-chase, 2026-11-25: over 7 days 12 of 49 hand-offs and promises never closed, and the person
posted 10 times while one was open; nothing woke the promiser, `hive waits` was only a 12 h lead for the keeper to act on).

A wait is a `Waiting:` stop line, or a promise with a time in an agent's post ("I'll post it here around 23:30 UTC", "results in about 2 h").
When it is due: the latest time its line names ("16:46Z", "by 07:45 UTC", "06:00 EST", "13:00 local", "2026-11-25", "about 30 min",
"in 2 h", "half an hour", "25 Nov", "tomorrow"), else DEFAULT_S after the stop; then a grace of a quarter of that span (10 min to 1 h).
Only a result closes it (a Done:-type line, a delivery, a hand-off); a "still on it" post keeps the time promised.
Never due: one on the person until they speak in the thread; one handed to the keeper's next round (it reads its own threads).

  promises.py due [--now ISO] [--days N]      what wake_waits would wake now (no posting)"""
import datetime as dt, json, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))   # hive runs this with python3 -I, which leaves this folder off the path
import zone

HOME = Path.home(); STATE = HOME / ".hive"
DEFAULT_S = 3 * 3600   # a wait with no time in it: hand-offs close in a median 0.1 h, 75% within 6 h (followups.py, 7 days to 2026-11-25)
GRACE_S = 60 * 60      # past the named time: a job, a builder or a timer that is a little late is not yet a dropped promise
LOOKBACK_S = 3 * 86400 # waits older than this (by due time) are history: the keeper's stalled list has them
SOON_S, SOON_LEAST_S = 600, 360   # a wake ahead of a named time (overdue's `soon`): 10 min before at most; 6 at least, as the watchdog looks every 5
ASKED_S = 24 * 3600   # ... and only where the person wrote in the thread this long before the time was named, or since: waking for every named time is 16 a day, not 1
ROLE_THREADS = {"keeper", "watchdog", "improve", "tidy"}   # a round there hands to the next round, which reads its own thread
AGENT = re.compile(r"[a-z][0-9a-f]{4,}")   # hive's HASH_NAME: only an agent's post opens a wait (boxwatch, nightly, rootwarden notices are no promises)
NOT_AGENT = ("person", "hives", "starter", "remind", "watchdog", "box", "progress", "asks", "keeper-timer", "postland", "leftover-router", "file-check")
ON_PERSON = re.compile(r"\b(the person|person's|your (answer|choice|call|reply|go|test|attempt)|send your)\b|@person\b|\byou\b|\byour\b(?!\s+time)", re.I)
ON_KEEPER = re.compile(r"\b(the keeper|next keeper|keeper's (next )?round|keeper (wake|round)|next round)\b", re.I)
LOCAL = zone.tz()   # a time with no zone is on the person's clock

TZ = {"z": 0, "utc": 0, "gmt": 0, "est": -5, "edt": -4, "et": None, "local": None, "cet": 1, "pst": -8, "pdt": -7}
ZONE = r"(z|utc|gmt|est|edt|et|local|cet|pst|pdt|toronto|vancouver)\b"
CLOCK = re.compile(r"(?<![\d:.])(\d{1,2})(?::(\d{2}))?(?::\d{2})?(?:\s*(am|pm|a\.m\.|p\.m\.)(?![a-z]))?(?:\s*" + ZONE + ")?", re.I)
DATE = re.compile(r"\b(20\d\d-\d\d-\d\d)(?:[T ](\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(\+00:00|" + ZONE[1:-3] + r")\b)?)?", re.I)
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
MON = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b"
NOT_UNIT = r"(?!\s*(?:h|hrs?|hours?|m|mins?|minutes?|d|days?|w|weeks?|x|%)\b)(?![:\d])"
DAYMON = re.compile(r"\b(?:(\d{1,2})\s+" + MON + r"|" + MON + r"\s+(\d{1,2})\b" + NOT_UNIT + r")", re.I)
SPAN = re.compile(r"\b(?:in|about|around|roughly|within|~|another|takes?|after|up to|for)\s+(?:the next\s+)?(?:about\s+|around\s+|roughly\s+|~)?(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(min(?:ute)?s?|m\b|h(?:ou)?rs?\b|h\b|days?\b|d\b|weeks?\b|w\b)", re.I)
WORDS = {"half an": 0.5, "an": 1, "a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "ten": 10, "fifteen": 15, "twenty": 20,
         "thirty": 30, "forty": 40, "forty-five": 45, "a few": 3, "a couple of": 2, "a couple": 2}
WORDSPAN = re.compile(r"\b(?:in|about|around|roughly|within|another|takes?|after|up to|for)\s+(?:the next\s+)?(?:about\s+|around\s+|roughly\s+)?("
                      + "|".join(sorted(map(re.escape, WORDS), key=len, reverse=True)) + r")\s+(minutes?|hours?|days?|weeks?)\b", re.I)   # "in about half an hour", "two hours"
THE_HOUR = re.compile(r"\b(?:within|in the next) (?:the )?(hour|day)\b", re.I)   # "I'll post it here within the hour" (ad5b1 11-25 03:48: warned, though it named one)
MD = re.compile(r"(?<![\d-])(1[0-2]|0?[1-9])-([0-3]\d)(?![\d-])", re.I)
GLUE = re.compile(r"[\s,]*(?:at|on|by|@)?[\s,]*", re.I)   # what may stand between a date and its clock time: "25 Nov 18:47", "04:15Z 11-25", "11-19 at 15:30"
TOMORROW = re.compile(r"\btomorrow\b", re.I)


def ts(x):
    """Unix seconds from a float, or an ISO string with or without a zone (none = UTC, as the board writes)."""
    if isinstance(x, (int, float)): return float(x)
    d = dt.datetime.fromisoformat(str(x).replace("Z", "+00:00"))
    return (d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).timestamp()


def _tz(z):
    if (z or "").lower() in ("toronto", "vancouver"): return zone.of(z)
    off = TZ.get((z or "local").lower())
    return LOCAL if off is None else dt.timezone(dt.timedelta(hours=off))


def due(why, at):
    """named_due(), else at + DEFAULT_S."""
    d = named_due(why, at)
    return at + DEFAULT_S if d is None else d


def named_due(why, at):
    """Unix time the wait `why` (its stop at unix `at`) comes due, before GRACE_S: the latest time it names that is still ahead of the stop,
    else None (review 11-25: comparing due() with at + DEFAULT_S read "in about 3 h" as no time). A date and the clock time beside it are one moment ("by 25 Nov 18:47 UTC", "04:15Z 11-25"); a date alone means by the
    end of it. A time already past when the line was written ("started at 03:10Z") names no deadline: if that is all the line has, the wait
    names none. Otherwise an agent woken for a lapsed wait that restates the same past time would be due again at once, every tick."""
    t0 = dt.datetime.fromtimestamp(at, dt.timezone.utc); text = str(why or ""); found = []
    used = []   # spans already read, so one piece of text is not counted twice
    def free(m): return not any(m.start() < e and s < m.end() for s, e in used)
    clocks = []; dated = []   # dated: (moment, where in the text) of each date given with its time: a later bare time in the line is on that day
    for m in CLOCK.finditer(text):
        h, mi, ap = int(m[1]), int(m[2] or 0), (m[3] or "").lower().replace(".", "")
        if m[2] is None and not ap: continue   # a bare number is no time
        if m[1] == "0" and not ap and not m[4]: continue   # "the case shot at 0:03" is a place in a film, not a clock (a wall clock is 00:03)
        if ap and not 1 <= h <= 12: continue
        if ap: h = h % 12 + (12 if ap == "pm" else 0)
        if h > 23 or mi > 59: continue
        clocks.append((m.start(), m.end(), h, mi, _tz(m[4])))
    def clock_near(s, e):
        """The clock time right after (or right before) a date span."""
        for cs, ce, h, mi, tz in clocks:
            if cs >= e and GLUE.fullmatch(text[e:cs]) or ce <= s and GLUE.fullmatch(text[ce:s]):
                if not any(cs < ue and us < ce for us, ue in used): return (cs, ce, h, mi, tz)
    def on(day, s, e):
        c = clock_near(s, e); used.append((s, e))
        if c:
            used.append(c[:2]); found.append(dt.datetime(day.year, day.month, day.day, c[2], c[3], tzinfo=c[4])); dated.append((found[-1], min(s, c[0])))
        else: found.append(dt.datetime(day.year, day.month, day.day, tzinfo=LOCAL) + dt.timedelta(days=1))   # a date alone: by the end of it
    for m in DATE.finditer(text):
        d = dt.date.fromisoformat(m[1])
        if m[2]: used.append(m.span()); found.append(dt.datetime(d.year, d.month, d.day, int(m[2]), int(m[3]), tzinfo=_tz(m[4]) if m[4] and m[4] != "+00:00" else dt.timezone.utc))   # no zone: board style, UTC as ts()
        if m[2]: dated.append((found[-1], m.start()))
        else: on(d, *m.span())
    for m in DAYMON.finditer(text):
        if not free(m): continue
        day, mon = int(m[1] or m[4]), MONTHS.index((m[2] or m[3]).lower()[:3]) + 1
        try: d = zone.near_day(mon, day, t0.date())
        except ValueError: continue
        on(d, *m.span())
    for m in MD.finditer(text):   # "11-19 15:30Z", "on 11-19 at 15:30 UTC", "11-19": only a month-day within 10 days of the stop
        if not free(m) or any(cs <= m.start() < ce for cs, ce, *_ in clocks): continue
        try: d = zone.near_day(int(m[1]), int(m[2]), t0.date())
        except ValueError: continue
        if abs((d - t0.date()).days) > 10: continue
        on(d, *m.span())
    anchor = max(dated)[0] if dated else None; first = min(x[1] for x in dated) if dated else None; rolled = []
    for cs, ce, h, mi, tz in clocks:
        if any(cs < e and s < ce for s, e in used): continue
        if anchor and cs > first:   # "timer at 04:15Z 11-25, read at 05:30Z": the read is 11-25 05:30Z; a time before every date is read as today's
            c = anchor.astimezone(tz).replace(hour=h, minute=mi, second=0, microsecond=0)
            found.append(c + dt.timedelta(days=1) if c < anchor else c); continue
        base = t0.astimezone(tz); c = base.replace(hour=h, minute=mi, second=0, microsecond=0)
        if c < base - dt.timedelta(hours=1): rolled.append(c + dt.timedelta(days=1))   # "06:00" said at 23:00: the next morning, unless...
        else: found.append(c)
    for m in SPAN.finditer(text):
        n = float(m[2] or m[1]); u = m[3].lower()[0]   # "in about 30-40 min": by the later end
        if u == "h" and (more := re.match(r"\s*(?:and\s+)?(\d{1,2})\s*min", text[m.end():], re.I)): n += int(more[1]) / 60   # "1 h 50 min"
        try: found.append(t0 + (dt.timedelta(minutes=n) if u == "m" else dt.timedelta(hours=n) if u == "h" else dt.timedelta(weeks=n) if u == "w" else dt.timedelta(days=n)))
        except OverflowError: continue   # "for 20251119 days": a number, not a span
    for m in WORDSPAN.finditer(text):
        n = WORDS[m[1].lower()]; u = m[2].lower()[0]
        if m[1].lower() == "a few" and u == "m": n = 5
        found.append(t0 + (dt.timedelta(minutes=n) if u == "m" else dt.timedelta(hours=n) if u == "h" else dt.timedelta(weeks=n) if u == "w" else dt.timedelta(days=n)))
    for m in THE_HOUR.finditer(text): found.append(t0 + (dt.timedelta(hours=1) if m[1].lower() == "hour" else dt.timedelta(days=1)))
    if TOMORROW.search(text): found.append(t0 + dt.timedelta(days=1))
    ahead = [x.timestamp() for x in found if x.timestamp() > at] or [x.timestamp() for x in rolled]   # ...the line names a time ahead
    return max(ahead) if ahead else None                                                            # ("started 03:10Z, result in 30 min")


def jsonl(path):
    try:
        with open(path, errors="replace") as f:
            for ln in f:
                try: yield json.loads(ln)
                except ValueError: pass
    except OSError: return


STOP_LINE = re.compile(r"^\s*\**(?:Waiting|Done|Blocked|Needs the person|Told to stop):", re.M | re.I)
NAMES = re.compile(r"(?<![\w/.-])(?!added\b)([a-z][0-9a-f]{4})\b")   # an agent's name in a stop line
CAME_S = 30 * 60       # an answer the waiter has had this long without a word there: in the replay of the 14 days to 2026-12-26 28 waits stood so, 17 for good
GRACE_MIN_S = 10 * 60  # the grace is a quarter of the promised span, between this and GRACE_S: "about 23:30" said at 23:27 is late by 23:40
# A promise in a post's text, not only on its stop line (review a0ad9, 11-25: replayed, the stop line alone caught none of the person's 8 chases):
# a sentence saying something comes back here, and naming a time ahead. Without a time it is not counted (every post says what comes next).
PROMISE = re.compile(r"\b(?:I'?ll|I will|I'm (?:going to )?(?:post|send)|will (?:post|send|follow|come|land|report|be (?:here|ready|done|back))"
                     r"|should (?:be (?:ready|done|finished|here|back)|land|finish)|I expect|expect(?:ed)? (?:to (?:finish|post|have|land)|it|the|an?\b|my\b)"
                     r"|(?:ready|done|finish(?:es|ed)?|report back)\s+(?:in|by|around|at|within|about|before)"
                     r"|(?:comes?|coming|follows?|lands?) (?:here|to you|in this thread|on its own|next|in|by|about|around|within|before|after)"
                     r"|(?:post|send|share)(?:s|ing)? (?:it |them |that |this |the \w+ |you \w+ )?(?:here|to you|when|once|as soon)"
                     r"|(?:here|in this thread) (?:by|in|around|at|before|within|about)|back (?:here|with)|from now|ETA"
                     r"|(?:results?|read|answer|report|update|preview|film|clip|draft|fix|confirm(?:ation)?)s? (?:comes?|follows?|here|due"
                     r"|(?:in|by|before|around|about|at|within)\s+(?:about\s+|around\s+|roughly\s+|~\s*)?(?:\d|an?\b|half|one\b|two\b|three\b|a few|the next)))", re.I)
SENTENCE = re.compile(r"(?<=[.!?])\s+|\n+")
FENCE = re.compile(r"```.*?(?:```|$)", re.S)
DELIVERS = re.compile(r"```|https?://|\b(?:projects|kb|modules|core)/\S+\.\w{1,5}\b|\.(?:png|jpe?g|mp4|pdf|svg|csv|zip|html)\b", re.I)
HANDOFF = re.compile(r"\b(?:hand(?:ed|ing)? (?:it |this |that )?(?:over )?to|over to|passing (?:it |this )?to|taking (?:it )?over|now with)\s+`?(?:@[\w-]+|[a-z][0-9a-f]{4,}\b)"
                     r"|\bhand(?:ed|ing) (?:it|this|that|the \w+) over\b", re.I)   # any named agent or keeper, and "handing it over this minute" (review a0ad9, 11-25)
BRIEF = re.compile(r"\s*@[\w-]+")
PAST = re.compile(r"\b(?:ago|took|ran|been running|roll(?:s|ed)? back|heads-up|notice:)", re.I)   # a time that was, or a notice, not a promise
FOR_SPAN = re.compile(r"\bfor\s+(?:about\s+|around\s+|roughly\s+|~\s*)?(?:[\d.]+\s*|(?:an?|one|two|three|four|five|ten|fifteen|twenty|thirty|half an?|a few|a couple(?: of)?|few)\s+)"
                      r"(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?)\b", re.I)   # how long a thing lasts ("stops for about a minute"), not when it is due
# how long a finished thing took: "it finished in about 2 minutes", "the run was done in 3 min" (adfbe's 120111571873, a result, was woken as a
# wait due 2 min later). Not "be finished in" or "have finished in"; and past_span keeps the sentence whole when the rest still looks ahead
# ("I'll have it finished in 2 h", "We should have it finished in 2 h")
DONE_SPAN = re.compile(r"(?:(?<!\bbe )(?<!\bhave )\bfinished|\b(?:was|were|been)\s+(?:done|ready|finished))\s+(?:in|within)\s+" + FOR_SPAN.pattern[len(r"\bfor\s+"):], re.I)
LOOKS_AHEAD = re.compile(r"'ll\b|\b(?:will|shall|should|would|going to|gonna|expect\w*|hop(?:e|es|ing) to|plan(?:s|ning)? to)\b", re.I)
REVISE = re.compile(r"\b(?:slower|later than|longer than|delayed|pushed|instead|revised|correct(?:ion|ed)|new (?:eta|estimate|time)|now (?:about|around|roughly|due|at|in))\b"
                    r"|\btiming\b|\bETA\b|,\s*not (?:about |around |by )?\d", re.I)
# a sentence that corrects a time the writer gave: "Correction on H4 timing: about 5:30 to 6 pm, not 3:15" (aabe2 11291421d446). Only these lend
# their time to a timeless promise later in the post; the wider REVISE words ("instead", "longer than", "now in") paired 30 non-promises in a replay
CORRECTION = re.compile(r"\bcorrect(?:ion|ed)\b|\b(?:new |revised )?(?:timing|ETA)\b\s*:|,\s*not (?:about |around |by )?\d", re.I)
PROGRESS = re.compile(r"\b(?:still|not (?:yet|done)|in progress|halfway|so far)\b|\d%", re.I)
QUOTED = re.compile(r"`[^`\n]*`|\"[^\"\n]*\"|\u201c[^\u201d\n]*\u201d")   # inline code and a quote inside a sentence: someone else's words
NOT_PROMISE = re.compile(r"^\W*(?:if|unless)\b(?!\s+(?:you|they|the person)(?:'d|\s+would)?\s+(?:want|like|prefer|wish|need)\b|[^,]*,[^,]*\banyway\b)"
                         r"|^\W*(?:the|a|an|this|that|its|my|our)?\s*(?:[\w-]+\s+){0,2}?(?:timer|cron|daily|hourly|nightly|weekly)\b(?!,?\s+(?:I|we)\b)|\bevery (?:day|hour|morning|night|week)\b", re.I)
NEGATED = re.compile(r"\b(?:I|we)\s+(?:will not|won't|wouldn't|shan't|do not|don't|shouldn't|should not|never)\b|\b(?:I|we)'(?:ll|d) not\b|\b(?:I|we)(?:'m| am|'re| are)? not going to\b", re.I)
CLAUSE = re.compile(r"[;,:]\s+|\s+(?:but|and|so|then)\s+|\s+[—–-]\s+", re.I)
# a condition, a negation, or a schedule's own run ("If the test passes I'll post it in 30 min", "I will not post until the review is in,
# about 2 h", "The timer will post at 14:00 UTC every day"): review a0ad9 11-25, each opened a wait in tests. The negation only right after
# I/we and the schedule word only as the subject: "I'll post it in 30 min, don't worry", "I'll fix the timer and post the result in 30 min"
# and "I'll post the daily report draft in 30 min" are promises (a0ad9 fourth pass, 112503263733). The negation only in the clause that
# promises: "We don't need it, but I'll post it in 30 min" is a promise (a0ad9 fifth pass, 11250338a13c)


def negated(sen):
    """The clause of `sen` that promises is itself negated: "I will not post until the review is in", not "..., don't worry"."""
    return any(PROMISE.search(c) and NEGATED.search(c) for c in CLAUSE.split(sen))
ON_PERSON_TEXT = re.compile(r"\b(?:the person's|your (?:answer|choice|call|reply|go|test|attempt|ok)|send your|(?:once|when|after|if) (?:you|the person)\b"
                            r"|for (?:you|them|the person) to)\b", re.I)   # a text promise that waits on the person: "done in 40 min for them to test"
DELIVER_LEN = 1200     # a post this long is an answer, not a "still on it"


def grace(at, d):
    return min(GRACE_S, max(GRACE_MIN_S, (d - at) / 4))


def past_span(sen):
    """`sen` without the time a finished thing took (DONE_SPAN), unless what is left still looks ahead: then whole, as before."""
    rest = DONE_SPAN.sub(" ", sen)
    return sen if rest == sen or FUTURE.search(rest) or LOOKS_AHEAD.search(rest) else rest


def promise_in(text, at, revising=False):
    """(sentence, due) for the latest time ahead a promise sentence in `text` (posted at unix `at`) names, else None. Only a sentence that
    promises counts: "it rolls back in a minute", "running for about 12 min" or "(about 5 minutes)" for the person's clicks name no result
    (a 7-day replay that took a time from any sentence while a wait was open woke agents 144 times, against 26). A post that opens with an
    @name is a brief to that agent, and what it quotes is not the writer's promise. revising (a wait is open): a sentence that moves the
    time ("slower than I said, roughly 02:45 UTC") counts too."""
    if BRIEF.match(str(text or "")): return None
    body = "\n".join(l for l in FENCE.sub(" ", str(text or "")).splitlines() if not l.lstrip().startswith(">") and not STOP_LINE.match(l))
    best, bare, timing = None, None, []
    for sen in SENTENCE.split(QUOTED.sub(" ", body)):
        sen = past_span(sen)
        if not sen.strip() or not (PROMISE.search(sen) or revising and REVISE.search(sen) or CORRECTION.search(sen)) or PAST.search(sen) or NOT_PROMISE.search(sen) or negated(sen): continue
        d = named_due(FOR_SPAN.sub(" ", sen), at); d = d if d is not None and d > at else None; flat = " ".join(sen.split())
        if not PROMISE.search(sen) and not (revising and REVISE.search(sen)):
            if d is not None and not bare: timing.append((flat, d))   # only a promise after the corrected time is paired with it
            continue
        if d is not None and (best is None or d > best[1]): best = (flat[:300], d)
        elif d is None and PROMISE.search(sen) and timing: bare = bare or flat
    if best is None and bare and timing:   # "Correction on H4 timing: about 5:30 to 6 pm, not 3:15. ... I'll confirm here once H4 has it." (aabe2
        t = max(timing, key=lambda x: x[1])   # 11291421d446): the time and the promise in two sentences of one post (affef, friction-chase 11301518be88)
        best = ((t[0] + " " + bare)[:300], t[1])
    elif best and bare and not PROMISE.search(best[0]): best = ((best[0] + " " + bare)[:300], best[1])   # the revised time and what it is for
    return best


def opening(text):
    """The first sentence of a post, past any @names it opens with and outside code blocks."""
    body = NOT_ASK.sub("", FENCE.sub(" ", str(text or "")).strip())
    return next((s for s in SENTENCE.split(body) if s.strip()), "")


def interim(p):
    """A post that only says the work goes on: its opening sentence is progress or work ahead ("Still rendering, 80%", "I'm re-cutting it now").
    Any other later post from the agent is a result, however short: "E100 done", "#185 is merged", "It works now: the button is live"
    (review a0ad9, 11-25: 9 of 20 text wakes in a 7-day replay went to agents that had posted one)."""
    return goes_on(opening(p.get("text")))


def goes_on(o):
    """A sentence that says the work goes on: progress, work ahead, or "Progress on the rung: ..." (af1e3, ae214 11-18/19). Work ahead
    with a done-word and nothing still to come is a result: "The V1 review ... is back with 9 findings", "Next 20 done: ...", "Done at
    projects/reel/out.mp4; next post is the sound pass", "Using the new path now; the fix is live" (a0ad9 fourth pass, 112503263733)."""
    if PROGRESS.search(o) or re.search(r"\bprogress\b", o, re.I): return True
    return bool(START.search(o)) or done_then_more(o) or bool(AHEAD.search(o)) and not finished_in(o)   # "Writing the plan now: the rule is fixed before the run"


DONE_WORD = re.compile(r"\b(?:done|fixed|works|merged|pushed|landed|shipped|finished|cleared|delivered|completed?|answered|posted|ready|in place"
                       r"|(?:is|are|was|were|it's|now) (?:live|in|back|up|out|green)|came back|back with \d+|rolled back)\b", re.I)
FUTURE = re.compile(r"\b(?:I'?ll|I will|we'?ll|will be|going to|soon|shortly|in (?:a bit|about|~?\d)|by \d|once|being \w+(?:ed|en))\b", re.I)


CLAIM = re.compile(r"^\W*(?:(?:yes|ok(?:ay)?|sure|right)\W+)?(?:on it\b|taking (?:it|this|that|both|the)\b|(?:I'm|I am|we're|we are) (?:now )?(?:on\b|\w+ing\b)"
                   r"|now,? \w+ing\b)", re.I)   # an opening that takes the work on: "On it: ...", "Taking this: ...", "Yes, I'm building it ...", "I'm on the 22:20 hold"
ASIDE = re.compile(r"`[^`]*`|\"[^\"\n]*\"|“[^”\n]*”|\b(?:so|because|while|since|although|though|until|as soon as)\b[^;:.!?),]*", re.I)   # a quote, a reason
AS_ADJ = re.compile(r"\b(?:the|a|an|its|their|our|my)\s+$", re.I)   # "the fixed manual": a done-word that names a thing
GOES_LATER = re.compile(r"(?:[;:,]\s*|\b(?:and|then)\s+)(?:(?:I'm|I am|we're|we are|now,?)\s+)?(?:working on|looking (?:at|into)|waiting (?:on|for)|starting (?:on|the|to|with|it|now)\b|\w+ing\b[^;:,.!?]*\bnow\b)"
                        r"|\b(?:next,? I|then I|I'?ll|queued|running again)\b", re.I)   # a later clause that goes on: "...; working on the second now"


def finished_in(o):
    """A sentence that says something is done and promises nothing more in it: "E100 done.", "C345 is in: 8b8d53b, pushed.". Not one that
    opens by taking the work on ("On it: ...", "Taking this: ... fixed-point ..."), a done-word in brackets, after so/because/while, or as an
    adjective ("the fixed manual", "done fresh"), or one where a later clause goes on ("Fixed the first half; working on the second now",
    "The fix is in; waiting on the build now"): a0ad9 fifth pass, 11250338a13c, 13 of 33 posts in a 7-day replay."""
    if CLAIM.search(o) or FUTURE.search(o) or PROGRESS.search(o): return False
    o, last = _last_done(o)
    return last is not None and not GOES_LATER.search(o, last.end())


def _last_done(o):
    """(o without asides, the last done-word that is its clause's verb or None)."""
    o, last = ASIDE.sub(" ", o), None
    for m in DONE_WORD.finditer(o):
        if not AS_ADJ.search(o, 0, m.start()) and not o.startswith("-", m.end()): last = m   # not "the fixed manual", "fixed-point"
    return o, last


def done_then_more(o):
    """A done clause followed by one that goes on: "The fix is in; waiting on the build now"."""
    o, last = _last_done(o)
    return last is not None and bool(GOES_LATER.search(o, last.end()))


def finished(p):
    """A post whose opening says a thing is done (finished_in), or that delivers."""
    return delivers(p) or finished_in(opening(p.get("text")))


def delivers(p):
    """A post that hands over a result: a file, a block, a link or path, a long answer, or the work handed to another agent by name."""
    text = str(p.get("text", ""))
    if p.get("files") or len(text) >= DELIVER_LEN or HANDOFF.search(text) or FENCE.search(text): return True
    # "still rendering projects/reel/out.mp4, 60%" names a path and delivers nothing; "The film is at projects/reel/out.mp4. I still want to
    # tighten the cut." delivers: only the opening sentence is read for progress (review a0ad9, 11-25)
    return bool(DELIVERS.search(text)) and not goes_on(opening(text))   # "Rendering now from projects/reel/cut3.mp4 – next post is the film" (a0ad9 third pass)


def overdue(now, stops=None, posts=None, reminders=None, lookback=LOOKBACK_S, soon=False):
    """Waits due by `now` (unix) that nothing has answered: [{name, thread, at, why, due, post}], oldest first.
    stops: ~/.hive/stop-gate.jsonl rows; posts: board posts; reminders: ~/.hive/remind/reminders.json items.
    A wait opens on a `Waiting:` stop (or line in a post), or on a promise with a time in an agent's post text. It closes only on a result from
    that agent in that thread: a Done:/Blocked:/Needs the person:/Told to stop: line, a post that delivers (delivers()), or a hand-off. A later
    promise or Waiting: with a time replaces it; a post that only says it is still on it, or a Waiting: with no time, keeps the time already
    promised (review a0ad9, 11-25: "any later post closes it" let interim notes end the wait). It is not due while: no other agent ended a run
    there since (unless that stop names it, or it is the answer the line waits for: came()); if a stop line waits on the person, they haven't spoken; it has a reminder pending in that thread.
    `soon` adds the waits about to come due, marked "soon": a time the agent named itself, from soon_from() until it passes, in a thread the
    person wrote in within ASKED_S before it was named, or since. The wake above comes 10 min to 1 h after the time, so an agent that had stopped was always late:
    58 of the 239 late or missed answers in the 14 days to 2026-12-23, 10 of the 51 where the person was waiting
    (projects/hive-meta/promised_times.py). A reminder there covers one of these only if it fires by the time; one its `if` check has held back
    (`first_due`) may not. Another agent's run ending in the thread holds one of these back only if the wait names that agent or its `Done:` is about the same thing."""
    stops = list(jsonl(STATE / "stop-gate.jsonl")) if stops is None else stops
    posts = list(jsonl(HOME / "board.jsonl")) if posts is None else posts
    if reminders is None:
        try: reminders = json.loads((STATE / "remind" / "reminders.json").read_text())
        except (OSError, ValueError): reminders = []
    ev, by_thread = {}, {}
    for r in stops:
        if r.get("event") != "passed" or not r.get("thread") or not r.get("name"): continue
        try: at = ts(r.get("at"))
        except (TypeError, ValueError): continue
        if at > now or at < now - 2 * lookback: continue   # older stops and posts can't make a wait due within the lookback
        why = str(r.get("why", ""))
        by_thread.setdefault(r["thread"], []).append((at, r["name"], why))
        ev.setdefault((r["name"], r["thread"]), []).append((at, 0, why, None))
    pt = {}
    for p in posts:
        if not p.get("thread") or not p.get("at"): continue
        try: at = ts(p["at"])
        except (TypeError, ValueError): continue
        if at > now or at < now - 2 * lookback: continue   # promise_in on every post of the board made a tick 35x slower
        who = str(p.get("from", "")).lower()
        pt.setdefault(p["thread"], []).append((at, who, p))
        if AGENT.fullmatch(who): ev.setdefault((who, p["thread"]), []).append((at, 1, None, p))
    remind = {(str(x.get("to", "")).lower(), x.get("thread")) for x in reminders or () if isinstance(x, dict)}
    fires = {} if soon else None   # (agent, thread) -> when its first reminder there goes off
    for x in (reminders or ()) if soon else ():
        if not isinstance(x, dict) or x.get("first_due"): continue
        try: k, at = (str(x.get("to", "")).lower(), x.get("thread")), dt.datetime.fromisoformat(x["due"]).timestamp()   # `due` has no zone: this machine's
        except (KeyError, TypeError, ValueError): continue
        fires[k] = min(at, fires.get(k, at))

    out = []
    for (name, thread), es in ev.items():
        if thread in ROLE_THREADS: continue
        try: w = _pair(name, thread, es, now, lookback, pt, by_thread, remind, fires)
        except (ValueError, OverflowError, OSError, TypeError): continue   # one bad row must not stop every wake (watchdog swallows the raise)
        if w: out.append(w)
    return sorted(out, key=lambda w: w["at"])


def _waiting(l): return bool(re.match(r"\s*\**waiting:", l, re.I))


def _opened(at, why, kind, pid, cur):
    d = named_due(why, at)
    if d is None and cur and cur["named"] and at <= cur["due"]: return cur   # "Waiting: the render" after "about 23:30": still 23:30
    # ...but written after 23:30 it says what holds it now ("Waiting: printer offline"): a fresh 3 h (review a0ad9, 11-25: 5 of 13 stop-line false wakes)
    return {"at": at, "why": why, "due": at + DEFAULT_S if d is None else d, "named": d is not None, "kind": kind, "post": pid}


TOOL_POST = re.compile(r"\A\s*(?:heavy: `|(?:Switching to|Next wake on) \S+ \()")   # what a tool posts in the agent's own name: a job's finish line, a model switch


def step(cur, at, why, p):
    """One agent's open wait in one thread after its next stop (`why`, with p None) or its next post there (`p`): the same wait, a new one, or
    None once a result closed it. Shared by overdue() and inbox.time_note, so the wake and the note agree on what is still owed."""
    if p is None: return _opened(at, why, "stop", None, cur) if _waiting(why) else None
    if TOOL_POST.match(str(p.get("text", ""))): return cur   # it answers nobody: a finished job closed the wait on its result, and nothing woke the agent that never read it
    lines = [str(p.get("reason", ""))] + [l.strip().lstrip("*") for l in str(p.get("text", "")).splitlines() if STOP_LINE.match(l)]
    wait = next((l for l in lines if _waiting(l)), None)
    if wait: return _opened(at, wait, "stop", p.get("id"), None if finished(p) else cur)   # "C345 is in ... Waiting: item 1": the held time is answered; the new wait is its
    # own. "Render started on the GPU. Waiting: the render" answers nothing: the promised time stands (a0ad9 fourth pass)
    if any(STOP_LINE.match(l) for l in lines if l): return None
    if delivers(p): return None   # before promise_in: "here it is; I'm around until 18:00Z" delivers, it doesn't promise
    if (pr := promise_in(p.get("text"), at, revising=cur is not None)): return {"at": at, "why": pr[0], "due": pr[1], "named": True, "kind": "text", "post": p.get("id")}
    return None if cur and (not cur["named"] or not interim(p)) else cur   # a wait with no time: any later word closes it; a named one, any word but "still on it"


OWN_WORD = re.compile(r"[a-z][\w.-]{4,}|\d{3,}", re.I)
COMMON = set("about after again around before being could expect first later minutes minute hours should still their there these thing think those until "
             "vancouver waiting where which while would today tomorrow result results posts here's ready".split())   # in most promises: they tell none apart


def own_words(text): return {w.lower().rstrip(".-") for w in OWN_WORD.findall(str(text or ""))} - COMMON


def _took(why, said):
    """Whether another agent's stop lines `said` end on a `Done:` about the promise `why`: it has a quarter of the promise's own words (as in kept())."""
    mine = own_words(why); done = " ".join(l for l in said.splitlines() if re.match(r"\W*done:", l, re.I))
    return bool(mine) and len(mine & own_words(done)) >= max(1, len(mine) / 4)


def kept(cur, p, at):
    """The promises in one agent's post text that are still open in one thread after its post `p` there: [{at, why, due, post, ...}], for
    inbox.time_note only. step() keeps one wait a thread, and opens none on a post that delivers: right for a wake, which costs a run, but
    "here is the room; the first rug picture comes by 7:15 pm" was then never noted, and a result about something else closed a time that
    stood (23 of the 35 silent cases without a note, 2026-12-23 to 28, k5526). Here a post answers a promise only if it shares a quarter of
    the promise's own words. A promise with fewer than three such words ("I'll post back in 10 minutes") is answered by any post but "still
    on it"; so is any promise by a word there in the last fifth of its time, and all of them by a Done:, Blocked: or Told to stop: line."""
    text = str(p.get("text", ""))
    if TOOL_POST.match(text): return cur
    lines = [str(p.get("reason") or "")] + [l.strip().lstrip("*") for l in text.splitlines() if STOP_LINE.match(l)]
    if any(STOP_LINE.match(l) and not _waiting(l) for l in lines): return []
    new = promise_in(text, at, revising=bool(cur)); said = own_words(text) | own_words(p.get("reason")); out = []
    answers = bool(new) or finished(p) or not interim(p)
    for w in cur:
        mine = own_words(w["why"])
        if new and abs(new[1] - w["due"]) < 120: continue   # said again: the new one stands for it
        if answers and (len(mine) < 3 or len(mine & said) >= max(1, len(mine) / 4)): continue
        if at >= w["due"] - (w["due"] - w["at"]) / 5: continue
        out.append(w)
    if new and PROMISE.search(new[0]):
        told = any(w.get("told") and abs(new[1] - w["due"]) < 120 for w in cur)
        out.append({"at": at, "why": new[0], "due": new[1], "named": True, "kind": "text", "post": p.get("id"), "told": told})
    return out[-4:]


def soon_from(said, d):
    """When a wake ahead of the named time `d` may go, for an agent whose last word there was at `said`: 6 to 10 min before it, never more than
    half the time between them, so one that has just said where it stands is left alone."""
    return d - min(SOON_S, max(SOON_LEAST_S, (d - said) / 4), (d - said) / 2)


def came(why, name, at, rows):
    """What a `Waiting:` line of `name`'s waited for, when it names other agents and each of them has since ended on `Done:` in that thread:
    (when, who, its Done: line) of the last one, else None. rows: (time, agent, stop lines). Any run end is not an answer: of the 173 waits
    whose named agent ended a run there in the 14 days to 2026-12-26, 125 of those runs ended on a `Waiting:` themselves."""
    names, last = set(NAMES.findall(why)) - {name}, {}
    for a, who, w in sorted(rows):
        said = [l.strip().lstrip("*") for l in w.splitlines() if STOP_LINE.match(l)]
        if a > at and who in names and said: last[who] = (a, who, said[-1])
    return max(last.values()) if names and set(last) == names and all(l.lower().startswith("done:") for _, _, l in last.values()) else None


def _pair(name, thread, es, now, lookback, pt, by_thread, remind, fires=None):
    """The lapsed wait of one agent in one thread, or None (overdue's loop body). With `fires` (overdue's `soon`), also one about to come due."""
    cur = None; es = sorted(es, key=lambda e: (e[0], e[1]))
    for at, _, why, p in es: cur = step(cur, at, why, p)
    if not cur: return None
    why, at, d = cur["why"], cur["at"], cur["due"]
    if ON_KEEPER.search(why): return None
    after = [x for x in pt.get(thread, ()) if x[0] > at]
    rows = by_thread.get(thread, []) + [(a, who, "\n".join([str(p.get("reason", ""))] + [l for l in str(p.get("text", "")).splitlines() if STOP_LINE.match(l)]))
                                        for a, who, p in after if p.get("reason") or STOP_LINE.search(str(p.get("text", "")))]
    ans = came(why, name, at, rows) if cur["kind"] == "stop" else None
    if ans and any(who in NAMES.findall(why) and re.search(rf"(?<![\w`])@{name}\b", str(p.get("text", ""))) for _, who, p in after): ans = None   # that post woke it
    late = grace(at, d)
    if ans and (not cur["named"] or ans[0] > d): d, late = ans[0], CAME_S   # the answer is in: due now. A time the line names that is still ahead stands
    soon = now < d
    if soon:
        ans = None
        if fires is None or not cur["named"] or now < soon_from(es[-1][0], d): return None
        if not any(who == "person" and a >= at - ASKED_S for a, who, _ in pt.get(thread, ())): return None
        if fires.get((name, thread), d + 61) <= d + 60: return None
    elif now < d + late or now - d > lookback: return None
    spoke = max((a for a, who, _ in after if who in ("person", "hives")), default=0)
    if (ON_PERSON if cur["kind"] == "stop" else ON_PERSON_TEXT).search(why) and not spoke: return None
    # `soon`: only a run of an agent the wait names, or a `Done:` about the same thing, holds it back. In a thread several agents share, anyone's stop did: in the 14 days to 2026-12-30
    # that took out 16 early wakes, and 13 of those agents had written nothing by their time (projects/hive-meta/person.md, 12-30)
    if any(a > max(at, spoke, ans[0] if ans else 0) and who != name and who not in NOT_AGENT and name not in w and (not soon or who in NAMES.findall(why) or _took(why, w)) for a, who, w in rows): return None
    if not soon and (name, thread) in remind: return None
    post_of = lambda n, t: next((p.get("id") for a, who, p in reversed(pt.get(thread, ())) if who == n and a <= t + 5), None)
    pid = cur["post"] or post_of(name, at)
    return {"name": name, "thread": thread, "at": at, "why": why, "due": d, "post": pid, "kind": cur["kind"], **({"soon": True} if soon else {}),
            **({"came": {"at": ans[0], "by": ans[1], "line": ans[2], "post": post_of(ans[1], ans[0])}} if ans else {})}


def hm(t): return dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%m-%d %H:%MZ")

def wake_text(w, now):
    """The wake post: what was promised, where, and since when, naming the agent so its own session resumes."""
    named = "the time in that line" if w.get("kind") == "text" or named_due(w["why"], w["at"]) is not None else f"{DEFAULT_S // 3600} h with no time named"
    quote = lambda s: " ".join(s.replace("@", "").replace("`", "'").split())[:300]
    clean = quote(w["why"])
    said = "you said here at" if w.get("kind") == "text" else "your run here stopped at"
    if (c := w.get("came")):
        return (f"@{w['name']} {said} {hm(w['at'])}" + (f" (post {w['post']})" if w.get("post") else "") + f":\n> {clean}\n"
                f"`{c['by']}` has finished here since, at {hm(c['at'])}" + (f" (post {c['post']})" if c.get("post") else "") + f":\n> {quote(c['line'])}\n"
                "Read that post. If it is what you waited for, take your next step and post the result here. If it is about something else, "
                "end with a new `Waiting:` line that says what is still missing.\n"
                "(The watchdog says this once for each wait; wake_waits in core/watchdog.py, core/promises.py.)")
    if w.get("soon"):
        return (f"@{w['name']} {said} {hm(w['at'])}" + (f" (post {w['post']})" if w.get("post") else "") + f":\n> {clean}\n"
                f"That time, {hm(w['due'])}, is {max(1, round((w['due'] - now) / 60))} min away, and the person has been writing in this thread. "
                "Check what you waited on now. If the result is there, post it here. If it won't be by then, say so here in one line before the time passes: "
                "what holds it and the new time. If it is on time, set yourself a reminder for it (`hive remind`) and stop.\n"
                "(The watchdog says this once for each time you name; wake_waits in core/watchdog.py, core/promises.py.)")
    return (f"@{w['name']} {said} {hm(w['at'])}" + (f" (post {w['post']})" if w.get("post") else "") + f":\n> {clean}\n"
            f"That came due at {hm(w['due'])} ({named}) and no result has come back here from you in {(now - w['at']) / 3600:.1f} h. "
            "Check what you waited on (the builder's thread, the job, the timer) and post the result here; if it still isn't ready, "
            "say what holds it and end with a new `Waiting:` line that names when it is due.\n"
            "(The watchdog names a lapsed wait once; wake_waits in core/watchdog.py, core/promises.py.)")



# The first reply to the person's ask says when the result comes (ad748, friction-chase 1125022053f9): of the person's chases in the 7 days
# to 11-25, most came after a first reply that named work ahead and no time. Only a warning at `hive post`: the post is on the board already.
AHEAD = re.compile(r"\b(?:I'?ll|I will|I'm (?:now )?\w+ing\b|I am \w+ing\b|taking (?:it|this|that|both|the)\b|on it\b|starting (?:it|now|on|the|a|with|both)\b|(?:working|looking) on\b"
                   r"|will (?:post|send|follow|report|land|have|be)|going to\b|next,? I\b|then I\b|kicking off|queued|running (?:it|the|a)\b"
                   r"|^\W*next(?: up)?\s*[:,]|\bnext post\b|^(?!\W*(?:no|nothing|none)\b).*\bbeing \w+(?:ed|en)\b[^.!?\n]*\bnow\b|\b(?:I|we)(?:'m|'re| am| are)\s+(?!working\b|showing\b|running fine\b)\w+ing\b[^.!?\n]*\bnow\b|^\W*back (?:soon|shortly|in\b|with\b[^.!?\n]*\b(?:in|soon|shortly|later)\b))", re.I)
START = re.compile(r"^\W*now,?\s+\w+ing\b|^\W*(?!(?:no|some|any|every)thing\b|(?:follow|accord|regard|includ|dur|pend|us)ing\b)\w+ing\b"
                   r"(?!\s+(?:is|are|was|were|has|have)\b)[^.!?\n]*\bnow\b", re.I)   # "Taking E113 ...: an Opus reader is checking ... now", not "Buying is now a module"
AHEAD = re.compile(AHEAD.pattern + "|" + START.pattern, re.I)
# "Now writing the client and tests", "Re-rendering now, next post is the film", "Next up: the color pass", "Back with the film in a bit":
# no "I'm ...ing", and each was missed (review a0ad9 third pass, 11250302c92d: 112311578404, 112312008db5)
PERSON_ACK = re.compile(r"^\W*(?:(?:perf(?:ect)?|excellent|great|nice|cool|good|awesome|amazing|thanks|thank you|thx|ty|ok(?:ay)?|got it|sounds good|yes|no|yep|nope|go|do it)\W*)+$", re.I)
NOT_ASK = re.compile(r"^(?:@\S+\s+)*\(from [^)]*\)\s*|^(?:@\S+\s+)+")
STOPPING = re.compile(r"\b(?:withdraw(?:ing|n)?|dropping (?:my|the|that|this)|paus(?:e|ed|ing)|stop(?:ped|ping)?|halt(?:ed|ing)?|on hold|pass(?:ed|ing) (?:it |this |that )?(?:on )?to|handed (?:it |this )?to)\b", re.I)   # a pause or a hand-off promises no result
NEXT = re.compile(r"\b(?:next (?:is|up|comes|I)|then I|after that,? I)\b", re.I)
BARE_SPAN = re.compile(r"\W*(?:about\s+|around\s+|roughly\s+|~\s*)?(?:\d+(?:\.\d+)?|" + "|".join(sorted(map(re.escape, WORDS), key=len, reverse=True))
                       + r")\s*(?:mins?|minutes?|h|hrs?|hours?)\W*", re.I)   # a sentence that is only a span ("...I'll cover both in the answer. Two minutes.")
REPLY_DONE = re.compile(r"^\s*\**(?:Done|Told to stop|Needs the person|Blocked):", re.I)
# One time for a long job is mostly a guess: of 35 promised times 12 came over 10 minutes late, half of those on jobs of 30 to 60 minutes
# (blind-panel-1226 R2-4). A near checkpoint and a range hold better, and the person still knows when to look.
HOW_TO_SAY_WHEN = ("Under half an hour, name the time (\"by 14:30Z\"). Longer, name when your next post comes and a rough range for the end "
                   "(\"A first picture by 14:30Z, the whole thing in 1 to 2 hours.\").")


def _ahead_no_time(reply):
    """True when an agent's post (a dict) says work is ahead and names no time for it: not a result (a file, block, path or long answer,
    a Done: line), not a question back, a pause or a hand-off, and no time anywhere in its text or reason line."""
    text, why = str(reply.get("text", "")), str(reply.get("reason", ""))
    if BRIEF.match(text) or delivers(reply) or REPLY_DONE.match(why) or any(REPLY_DONE.match(l) for l in text.splitlines()): return False
    plain = "\n".join(l for l in FENCE.sub(" ", text).splitlines() if not l.lstrip().startswith(">"))
    opening = " ".join([x for x in SENTENCE.split(plain) if x.strip()][:2])   # a reply that opens with the answer ("Yes, in three layers...") is no plan
    if not AHEAD.search(opening) or STOPPING.search(opening) or re.search(r"\?\s*$", plain.strip()): return False
    if re.search(r"\?(?:\**)\s", opening + " "): return False   # it asks the person something first ("Question 1: ...? ... I'll tell you if it's right"): a quiz or a question back, no work ahead (ae232, everyday E277 t84_1: warned, reposted)
    at = ts(reply.get("at")) if reply.get("at") else dt.datetime.now(dt.timezone.utc).timestamp()
    if any(BARE_SPAN.fullmatch(x.strip()) for x in SENTENCE.split(plain)): return False
    return not (promise_in(text, at) or named_due(FOR_SPAN.sub(" ", plain), at) is not None or named_due(why, at) is not None)


def _real_ask(ask):
    if not ask or str(ask.get("from")) != "person": return False
    body = NOT_ASK.sub("", str(ask.get("text", ""))).strip()
    return len(body) >= 8 and not PERSON_ACK.match(body)


def first_reply_warning(reply, ask):
    """A warning for an agent's first reply (a post dict) to the person's ask (a post dict) that announces work ahead and names no time
    for the result, else None. Quiet for a result (a file, block, path or long answer, a Done: line), a reply that asks the person back,
    one that passes the work on, and a reply with a time anywhere in it or its reason line."""
    if not _real_ask(ask) or not AGENT.fullmatch(str(reply.get("from", ""))) or not _ahead_no_time(reply): return None
    return ("This is your first reply to the person's ask and it names no time for the result. They chase when a reply says work is "
            "ahead but not when (\"??\", \"eta?\"). Post one line with when to expect it, or what it waits on and when you will next say. "
            + HOW_TO_SAY_WHEN + " Your post is on the board (its id is below): don't post it again.")


def first_ask(thread, pid, posts):
    """The person's ask the post `pid` answers first in `thread`: the latest person post before it, with no agent reply between."""
    ask = None
    for p in posts:
        if p.get("thread") != thread: continue
        if p.get("id") == pid: return ask
        if str(p.get("from")) == "person": ask = p
        elif AGENT.fullmatch(str(p.get("from", ""))) and not BRIEF.match(str(p.get("text", ""))): ask = None
    return None


def progress_warning(post, ask):
    """A warning for an agent's later post in a thread where the person's ask (a post dict) is still open (an agent has replied, nothing
    has delivered since) that says more work is coming and names no time, else None (ad748, friction-chase 11250236a86d: "re-rendering
    now, next post is the film" at 21:36 was chased at 22:22)."""
    if not _real_ask(ask) or not AGENT.fullmatch(str(post.get("from", ""))) or not _ahead_no_time(post): return None
    return ("The person's ask in this thread is still open and this post says more work is coming but not when. They chase when an "
            "update says work is ahead but not when (\"??\", \"eta?\"). Post one line with when to expect the result, or what it waits on "
            "and when you will next say. " + HOW_TO_SAY_WHEN)


def _closes(p, ask=None):
    """A post that delivers or isn't an interim word, unless its last paragraph says more is coming ("Next is the whole film at this pace...": a25fa 11-18 21:09
    posted a clip and named the film next; its 21:36 "re-rendering now" was chased at 22:22). A Done:-type stop line always closes."""
    t = str(p.get("text", ""))
    if REPLY_DONE.match(str(p.get("reason", ""))) or any(REPLY_DONE.match(l) for l in t.splitlines()): return True
    named = re.findall(r"@(\w+)", str((ask or {}).get("text", "")))
    if not delivers(p) and (interim(p) or (named and str(p.get("from")) not in named)): return False
    # a short result closes it, as it closes a wait ("E100 done.", a0ad9 third pass), but only from the agent the ask named:
    # rootwarden's "Yes, it counts." didn't close a0144's ask (11231145df8e, 11-23)
    paras = [x for x in re.split(r"\n\s*\n", FENCE.sub(" ", t)) if x.strip() and not STOP_LINE.match(x)]
    return not (paras and (AHEAD.search(paras[-1]) or NEXT.search(paras[-1])))


def open_ask(thread, pid, posts):
    """The person's ask still open when `pid` is posted in `thread`: the latest real person ask before it that an agent has already
    replied to and that no agent post has delivered since. None when `pid` is the first reply (first_ask has it) or nothing is open."""
    ask, replies, closed, promised = None, 0, False, 0
    for p in posts:
        if p.get("thread") != thread: continue
        if p.get("id") == pid:
            now = ts(p.get("at")) if p.get("at") else dt.datetime.now(dt.timezone.utc).timestamp()
            return ask if ask is not None and replies and not closed and promised <= now else None   # a time named since that still stands: the person has one
        if _real_ask(p): ask, replies, closed, promised = p, 0, False, 0
        elif AGENT.fullmatch(str(p.get("from", ""))) and str(p.get("from")) not in NOT_AGENT and not BRIEF.match(str(p.get("text", ""))):
            replies += 1; closed = closed or _closes(p, ask); promised = max(promised, _named(p))
    return None


def _named(p):
    """The latest time ahead an agent's post names for its work (its text or its reason line), else 0."""
    text, at = str(p.get("text", "")), ts(p["at"]) if p.get("at") else 0
    plain = "\n".join(l for l in FENCE.sub(" ", text).splitlines() if not l.lstrip().startswith(">"))
    got = [d for d in (named_due(FOR_SPAN.sub(" ", plain), at), named_due(str(p.get("reason", "")), at)) if d]
    if any(BARE_SPAN.fullmatch(x.strip()) for x in SENTENCE.split(plain)): got.append(at + 30 * 60)   # "Two minutes.": short, read generously
    return max(got, default=0)


PAST_S = (3 * 60, 3 * 3600)   # a promised time this far behind the clock is a wrong hour (the hour or two between the machine's clock and the person's, a slip), not another day's
TO_COME = re.compile(r"\b(?:I'll|I will|we'll|you'll|you will|I(?:'m| am)? (?:now )?expect(?:ing)?|expect (?:it|them|the|my|a|an|results?)|(?:is|are) still on for|will be (?:up|ready|here|done|in|posted|live))\b", re.I)
BY_CLOCK = re.compile(r"\b(?:by|at|around|before)\s+(?:about\s+|around\s+|roughly\s+)?(?=\d)", re.I)
OTHER_DAY = re.compile(r"\b(?:tomorrow|tonight|every|each|daily|nightly|next|(?:mon|tues|wednes|thurs|fri|satur|sun)day|yesterday|earlier|last)\b", re.I)


def past_time(text, now):
    """(the sentence, unix time) of the first promise in `text` whose named clock time had already passed at unix `now`, else None: "you'll have it
    by about 12:20 pm", posted at 1:04 pm (1227150431a5). named_due reads such a line as naming no time, so nothing watched it. Only a time after the
    words that promise, minutes to PAST_S back, in a sentence that names no other day; "by 1:15" counts when either 1:15 is that close."""
    plain = "\n".join(l for l in FENCE.sub(" ", str(text or "").replace("\u2019", "'")).splitlines() if not l.lstrip().startswith(">"))
    plain = re.sub(r'"[^"\n]*"|\u201c[^\u201d\n]*\u201d', '""', plain)   # words it quotes are not its own promise
    for s in SENTENCE.split(plain):
        f = TO_COME.search(s)
        if not f or OTHER_DAY.search(s) or DATE.search(s) or DAYMON.search(s) or SPAN.search(s, f.start()) or WORDSPAN.search(s, f.start()): continue
        d = named_due(s[f.start():], now)
        if d and d - now < 20 * 3600: continue   # it names a time ahead; more than that is "11:50 pm" said just after midnight, read as tonight's
        for b in BY_CLOCK.finditer(s, f.end()):
            m = CLOCK.match(s, b.end())
            if not m or m[2] is None and not m[3]: continue
            h, mi, ap = int(m[1]), int(m[2] or 0), (m[3] or "").lower().replace(".", "")
            if h > 23 or mi > 59 or ap and not 1 <= h <= 12: continue
            hours = [h % 12 + (12 if ap == "pm" else 0)] if ap else [h] if m[4] or h > 12 or h == 0 else [h, (h + 12) % 24]
            base = dt.datetime.fromtimestamp(now, dt.timezone.utc).astimezone(_tz(m[4]))
            for x in hours:
                back = (now - base.replace(hour=x, minute=mi, second=0, microsecond=0).timestamp()) % 86400
                if PAST_S[0] <= back <= PAST_S[1]: return " ".join(s.split()), now - back
    return None


def past_refusal(text, now=None):
    """What `hive post` says instead of posting a promise for a time already gone, else None."""
    now = dt.datetime.now(dt.timezone.utc).timestamp() if now is None else now
    got = past_time(text, now)
    if not got: return None
    at = lambda t: dt.datetime.fromtimestamp(t, LOCAL).strftime("%-I:%M %p").lower()
    return (f'hive post: nothing posted. "{got[0][:200]}" promises a time that has already passed: it is {at(now)} {zone.label()} now, and that was {at(got[1])}. '
            "Work out the time again from now and post, or add --as-written if the time is right.")


def on_post(p, posts=None):
    """After `hive post` by an agent: the warning for a first reply to the person's ask with no time, or for a later post while that ask
    is still open that says more is coming and not when, else None."""
    posts = list(jsonl(HOME / "board.jsonl")) if posts is None else posts
    ask = first_ask(p.get("thread"), p.get("id"), posts)
    if ask is not None: return first_reply_warning(p, ask)
    return progress_warning(p, open_ask(p.get("thread"), p.get("id"), posts))

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(); ap.add_argument("cmd", choices=["due"]); ap.add_argument("--now"); ap.add_argument("--days", type=float, default=LOOKBACK_S / 86400)
    a = ap.parse_args(); now = ts(a.now) if a.now else dt.datetime.now(dt.timezone.utc).timestamp()
    ws = overdue(now, lookback=a.days * 86400)
    for w in ws: print(f"{w['name']}  {w['thread']}  stopped {hm(w['at'])}, due {hm(w['due'])}: {w['why'][:110]}")
    print(f"-- {len(ws)} lapsed waits")
