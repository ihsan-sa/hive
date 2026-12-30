#!/usr/bin/env python3
"""A clock time in an agent's post that its own run shows to be on the wrong hour: `hive post` turns it down before anyone plans on it.

An agent reads machine time and UTC and writes the person's clock. Two sums go wrong: UTC less the old winter gap (Vancouver minus 8, so every
time is an hour early), and the machine's time copied as it stands. The clock note (inbox.clock_note, 2026-12-23) had been in view in nearly every
run that still wrote a wrong hour in the week after it, so this reads what the run was shown and compares:
  pair    the post itself has the same moment on two clocks, 13:30 UTC (5:30 am Vancouver), and they are not the same moment
  early   the same minute stands in the run's last lines an hour later than the post has it, and nowhere at the post's hour
  ahead   the post tells it as past, and on the person's clock it is still to come (the machine's clock is the one ahead)
Only times on the person's clock (6:07 pm, 18:07 Vancouver); not one in a quotation, in code, or with another clock named beside it.

`hive status` runs the same check on the lines that are new, and one more, for a time that names no clock at all (18:07): the app shows a Z time on the
person's clock and leaves a plain one as it stands, so they read it as theirs. In the week to 2026-12-30, 165 of 359 such times in status lines were
UTC or this machine's clock. Most were copied from what a command had printed, so hive, asks.py, inbox.py, remind.py and heavy print the Z too.

  hourcheck.py NAME [--now ISO] < TEXT      what `hive post` would say to that agent (nothing is posted)"""
import datetime as dt, json, os, re, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))   # hive runs with python3 -I, which leaves this folder off the path
import zone

HOME = Path.home(); STATE = HOME / ".hive"
READ = 3 << 20          # the end of the run's record that is read: the time it copied stood 1 to 12 lines back in most of the wrong posts
NEAR, FAR = 25, 100     # lines of the record: a time an hour later counts this near; one at the post's own hour clears it this far
AHEAD_LEAST = 15        # minutes: "live at about 5:58" posted at 5:53 is a guess at now, not a wrong clock
OLD_S = 36 * 3600       # a dated time this far from now is another day's

A = r"[ \u00a0\u202f]?"
T12 = re.compile(r"(?<![\w:.\-/#$])(\d{1,2})(?::(\d{2}))?(?::\d{2})?" + A + r"([ap])\.?m\b\.?", re.I)
T24 = re.compile(r"(?<![\w:.\-/#$])([01]?\d|2[0-3]):(\d{2})(?::\d{2})?(?=[ ,(]{1,3}(?:(?:in|on|at) )?(?:the )?(THEIRS))", re.I)
NAMED = re.compile(r"\b(?:machine|box|toronto|eastern|E[SD]?T|UTC|GMT|new york|berlin|CET|CEST|china|beijing|shenzhen|london|this computer|server)\b|\b(?!your|their|the|this|that|same|some|any|long|first|last|next|of|in|each|every|run|real|full|part|vancouver)\w+(?:'s)?[ -](?:time|clock)\b", re.I); OTHER = re.compile(NAMED.pattern + r"|\dZ\b", re.I)
QUOTED = re.compile(r"```.*?```|`[^`\n]*`|(?m:^[ \t]*>.*$)|\"[^\"\n]{0,400}\"|\u201c[^\u201d\n]{0,400}\u201d", re.S)
NOT = re.compile(r"\b(?:not|n't|instead of|rather than|said|told (?:you|them)|wrote|was wrong)\s*(?:it was |about |around |at |by )*$", re.I)


def theirs():
    """How a post names the person's clock."""
    return r"\b(?:" + "|".join([re.escape(zone.label()), "your (?:time|clock)", "their (?:time|clock)", "the person(?:'s (?:time|clock))?"] + [w for w, n in zone.WORDS.items() if n == zone.name()]) + r")\b"


def blank(text): return QUOTED.sub(lambda m: " " * len(m[0]), str(text or "").replace("\u2019", "'"))


def given(text):
    """[(start, end, hour, minute, has a minute)]: the times in a post that stand for the person's clock."""
    s = blank(text); own = theirs(); mine = re.compile(own, re.I); out = []
    for m in [*T12.finditer(s), *re.compile(T24.pattern.replace("THEIRS", own), re.I).finditer(s)]:
        h = int(m[1])
        if m.re.pattern == T12.pattern:
            if not 1 <= h <= 12: continue
            h = h % 12 + (12 if m[3].lower() == "p" else 0)
        after = re.split(r"[.;\n\d]", s[m.end():m.end() + 34])[0]; near = OTHER.search(after)
        if near and not mine.search(after[:near.start()]): continue
        if (b := OTHER.search(re.split(r"[.;,\n\d]", s[max(0, m.start() - 24):m.start()])[-1])) and not mine.search(after): continue
        out.append((m.start(), m.end(), h, int(m[2] or 0), m[2] is not None))
    return sorted(set(out))


# --- two clocks in the post itself ------------------------------------------------------------------------------------------------------------------
CLOCK = r"(?:20\d\d-\d\d-\d\d[ T])?(\d{1,2}):(\d{2})(?::\d{2})?" + A + r"(?:([ap])\.?m\.?)?" + A + r"(UTC|GMT|Z|[A-Za-z]+)(?:'s)?\b(?: time| clock)?"
LEFT = re.compile(CLOCK + r"\s*(?:\(|=|/)\s*(?:about |around )?$", re.I)
RIGHT = re.compile(r"\s{0,3}(?:(?:in |on )?(?:OWN)(?: time)?)?\s{0,3}(?:\(|=|/)\s*(?:about |around )?" + CLOCK, re.I)


def offset(word, now):
    """Minutes east of UTC of the clock a word names, or None."""
    w = word.lower(); here = time.localtime(now)
    if w in ("utc", "gmt", "z"): return 0
    if w in ("machine", "server", "box") or w in [n.lower() for n in time.tzname]: return here.tm_gmtoff // 60
    z = zone.of(w); return int(dt.datetime.fromtimestamp(now, z).utcoffset().total_seconds() // 60) if z else None


def pairs(text, now):
    """[(start, end, said, right, the other clock's words)]: the person's clock beside another one's for the same moment, an hour apart or on the
    machine's hour. Any other gap is two different moments, more often than a wrong sum."""
    s = blank(text); own = theirs(); right = re.compile(RIGHT.pattern.replace("OWN", own), re.I); out = []
    their = int(dt.datetime.fromtimestamp(now, zone.tz()).utcoffset().total_seconds() // 60); here = time.localtime(now).tm_gmtoff // 60
    known = {(a, b): (h, m) for a, b, h, m, _ in given(text)}
    for m in T12.finditer(s):   # 07:11 UTC (2:11 am): no clock named, so the reader takes it as theirs
        if (m.start(), m.end()) not in known and 1 <= int(m[1]) <= 12 and s[m.end():m.end() + 1] == ")" and LEFT.search(s[max(0, m.start() - 60):m.start()]):
            known[(m.start(), m.end())] = (int(m[1]) % 12 + (12 if m[3].lower() == "p" else 0), int(m[2] or 0))
    for (a, b), (h, mi) in sorted(known.items()):
        o = right.match(s, b) or LEFT.search(s[max(0, a - 60):a])
        if not o: continue
        z = offset(o[4], now); named = z is not None
        if not named and o[4].islower() and re.search(r"(?:time|clock)\b", o[0][o.end(4) - o.start():]): z = here   # "12:54 pm rack time": this machine's; "Berlin time" isn't
        if z is None or z == their: continue
        oh = int(o[1])
        if o[3]:
            if not 1 <= oh <= 12: continue
            oh = oh % 12 + (12 if o[3].lower() == "p" else 0)
        gap = (h * 60 + mi - (oh * 60 + int(o[2]) - z + their) + 720) % 1440 - 720
        if gap and abs(gap) in ((60, abs(here - their)) if named else (60,)): out.append((a, b, h * 60 + mi, (h * 60 + mi - gap) % 1440, o[0][o.start(1) - o.start():].rstrip(" (=/")))
    return out


# --- what the run was shown -------------------------------------------------------------------------------------------------------------------------
HEAD = re.compile(rb"(?<![\w:.,\-/+$#])(?:(20\d\d-[01]\d-[0-3]\d)([T ]))?([0-2]?\d)$")
TAIL = re.compile(rb":[0-5]\d(:[0-5]\d(?:[.,]\d+)?)?(?:(Z)\b|([+-][01]\d:?[0-5]\d)\b|[ \n]{0,2}([ap]m)?[ ]?(UTC|GMT|[A-Z][SD]T|[A-Z][a-z]{3,11})?\b)?", re.I)


def record(name, end=None, size=READ):
    """The last `size` bytes of the run's own record (stream-json), from a line's start."""
    try:
        f = json.loads((HOME / "run" / f"{name}.json").read_text())["out"] if not isinstance(name, Path) else name
        with open(f, "rb") as h:
            n = os.fstat(h.fileno()).st_size if end is None else end
            h.seek(max(0, n - size)); b = h.read(min(n, size))
    except (OSError, ValueError, KeyError, TypeError): return b""
    return b if n <= size else b[b.find(b"\n") + 1:]


def shown(blob, minutes, now):
    """{minute: [(lines back, [(minute of the UTC day, how, epoch or None)], the words)]}, newest first. how: "sure" has its zone beside it (or is a
    board time, 2026-12-23T19:07:15, which is UTC); "bare" could be this machine's clock or UTC; "said" is a time in words (6:07 pm), as posts have them."""
    off = lambda z: int(dt.datetime.fromtimestamp(now, z).utcoffset().total_seconds() // 60)
    here = time.localtime(now).tm_gmtoff // 60; their = off(zone.tz()); names = {n.upper() for n in time.tzname}; mine = dt.datetime.fromtimestamp(now, zone.tz()).tzname()
    out = {m: [] for m in minutes}; pats = {m: b":%02d" % m for m in minutes}
    for back, l in enumerate(reversed([l for l in blob.split(b"\n") if l.startswith(b'{"type":"user"')])):
        k = l.find(b',"parent_tool_use_id":'); body = l if k < 0 else l[:k]   # past that: the record's own times and ids, which the run never saw
        if not any(p in body for p in pats.values()): continue
        body = body.replace(b"\\n", b"\n").replace(b"\\t", b"\t").replace(b'\\"', b'"')
        for m, p in pats.items():
            i = body.find(p)
            while i >= 0:
                h = HEAD.search(body, max(0, i - 14), i) if i else None
                t = TAIL.match(body, i) if h else None; i = body.find(p, i + 3)
                if not t or int(h[3]) > 24: continue
                hour = int(h[3]); ap = (t[4] or b"").lower(); word = (t[5] or b"").decode(); up = word.upper()
                if ap:
                    if not 1 <= hour <= 12: continue
                    hour = hour % 12 + (12 if ap == b"pm" else 0)
                if t[2] or up in ("UTC", "GMT"): z = [(0, "sure")]
                elif t[3]: z = [((int(t[3][1:3]) * 60 + int(t[3][-2:])) * (-1 if t[3][:1] == b"-" else 1), "sure")]
                elif up and up in names: z = [(here, "sure")]
                elif word and (w := zone.of(word)): z = [(off(w), "said" if ap else "sure")]
                elif up and up == mine: z = [(their, "sure")]
                elif ap: z = [(their, "said")]
                elif h[2] == b"T" and t[1]: z = [(0, "sure")]
                else: z = [(here, "bare"), (0, "bare")]   # `hive remind` prints 2026-12-25T02:02 on this machine's clock, others print UTC so
                try: day = dt.datetime.fromisoformat(h[1].decode()).replace(tzinfo=dt.timezone.utc).timestamp() if h[1] else None
                except ValueError: continue
                at = hour * 60 + m
                out[m].append((back, [((at - o) % 1440, how, None if day is None else day + (at - o) * 60) for o, how in z], body[max(0, h.start()):t.end()].decode("utf8", "replace").strip()))
    return out


# --- a time told as past ----------------------------------------------------------------------------------------------------------------------------
SAID = r"(?:about |around |roughly |just (?:after|before) |~ ?)?$"
SINCE = re.compile(r"\b(?:since|as of|as (?:it|they) (?:was|were) at|most recently at|(?:copy|files|copies|snapshot|tree|page|version)\b[^.;:,\n]{0,24} from)\s+" + SAID, re.I)
DID = (r"\b(?<!\bis )(?<!\bare )(?<!\bbe )(?<!\bget )(?<!\bgets )(?:went|came|was|were|began|ran|got|saw|died|broke|took|fell|sent|made|found|lost|left|gave|wrote|drew|built|kept|held|did|had|woke|spoke|"
       r"(?!need|speed|feed|proceed|succeed|exceed|embed|indeed|promised|planned|expected|scheduled|queued|estimated|moved|supposed|booked|timed|aimed|asked)[a-z]{2,}ed)\b")
GAP = r"(?:(?![.;:|\n]|, (?!and |then )|\b(?:is|are|comes|goes|runs|starts|begins|ends|stops|wakes|opens|closes|lands|reads|finishes)\b|\b(?:for|to|until|till|by|so|but|if|when|once|which|before|after)\s+(?:about |around )?$).){0,60}?"
PAST = re.compile(DID + GAP + r"\sat\s+" + SAID, re.I)
LIVE = re.compile(r"\b(?:is|are|now) (?:in|on|out|up|back|live|merged|done|landed) (?:at|since)\s+" + SAID, re.I)
TOCOME = re.compile(r"\b(?:will|won't|'ll|would|should|could|can|may|might|until|till|due|next|expect\w*|again at|later|limit|remind\w*|resets?|deadline|estimate\w*|ETA|about to|going to|promis\w+|plan\w*|schedul\w*|"
                    r"still on|on track|not|no longer|never|if|once|unless|when)\b|n't\b|'ll\b", re.I)
MONTH = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DAY = re.compile(r"\b(?:yesterday|tomorrow|tonight|last night|night|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|" + MONTH + r"\.? \d{1,2}|\d{1,2} " + MONTH + r"|20\d\d-\d\d(?:-\d\d)?|\d\d-\d\d|days? (?:ago|before|earlier)|daily|every|each)\b", re.I)
SOON = re.compile(r"\b(?:will|won't|'ll|would|next|until|till|due|expect\w*|again at|resets?|deadline|estimate\w*|ETA|about to|going to|remind\w*|plan\w*|schedul\w*|wakes?|starts?|opens?|runs? again|by|I (?:look|check|judge|merge|post|report|answer|return|come back))\b", re.I)


def around(s, a, b, far=1000):
    """(the words before s[a:b] in its sentence, the whole sentence), `far` characters each way at most"""
    low = max(0, a - far); i = low + max((m.end() for m in re.finditer(r"(?<=[.!?])[\s*]+|\n+|(?<=[;:|])\s", s[low:a])), default=0); e = re.search(r"[.!?](?:\s|$)|\n", s[b:b + far])
    return s[i:a], s[i:b + (e.start() if e else far)]


def told_past(s, a, b):
    """Does the post `s` tell the time at s[a:b] as something that has happened, today, on a clock it doesn't name as another?"""
    pre, sent = around(s, a, b); after = s[b:b + 30]
    if DAY.search(sent) or re.match(r"\s*(?:on (?:the|this) \w+|\(\w+\))", after) and not re.search(theirs(), after, re.I): return False
    return bool(SINCE.search(pre) or (PAST.search(pre) or LIVE.search(pre)) and not TOCOME.search(pre))


# --- the check --------------------------------------------------------------------------------------------------------------------------------------
def wrong(text, now=None, blob=b""):
    """[{start, end, said, right, why, seen, back}] for the times in `text` on the wrong hour. said, right: minutes of the person's day."""
    now = time.time() if now is None else now; s = blank(text)
    n = dt.datetime.fromtimestamp(now, dt.timezone.utc); their = int(n.astimezone(zone.tz()).utcoffset().total_seconds() // 60); here = time.localtime(now).tm_gmtoff // 60
    if their == here: return []   # one clock: the note is silent too, and nothing has been seen to go wrong
    out = [dict(start=a, end=b, said=t, right=r, why="pair", seen=w, back=None) for a, b, t, r, w in pairs(text, now)]; done = {x["start"] for x in out}
    ts = [x for x in given(text) if x[0] not in done and not NOT.search(s[max(0, x[0] - 40):x[0]])]; have = {(h, m) for _, _, h, m, _ in given(text)}
    ev = shown(blob, {m for *_, m, _ in ts}, now) if blob and ts else {}; now_m = (n.hour * 60 + n.minute + their) % 1440; day0 = (now + their * 60) // 86400 * 86400 - their * 60
    for a, b, h, m, _ in ts:
        t = h * 60 + m; ahead = (t - now_m) % 1440; last = day0 + t * 60 - (86400 if day0 + t * 60 > now else 0)   # `last`: when their clock last read t
        if here > their and AHEAD_LEAST <= ahead <= here - their + 5 and told_past(s, a, b):
            out.append(dict(start=a, end=b, said=t, right=(t - (here - their)) % 1440, why="ahead", seen=None, back=None)); continue
        if ((h + 1) % 24, m) in have: continue   # both hours stand in the post: it says which is which
        if 0 <= now - last < 3600 and not SOON.search(around(s, a, b)[1]): continue   # an hour later is still to come, and nothing says it is
        hit = clear = None
        for back, hows, words in ev.get(m, []):
            for w, how, day in hows:
                if how == "said" or day is not None and abs(day - now) > OLD_S: continue
                gap = (w - t + their) % 1440
                if gap == 0 and (clear is None or clear[1] == "bare" != how): clear = (back, how)
                # A round minute (6:30) stands in every record many times over: only a dated one, an hour after the post's own moment, is the same time
                if gap == 60 and hit is None and back <= NEAR and (m % 5 or how == "sure" and day is not None and min(abs(day - q - 3600) for q in (last, last + 86400)) < 60): hit = (back, words)
        if hit and not (clear and (clear[1] == "sure" and clear[0] <= FAR or clear[0] <= max(NEAR, 2 * hit[0]))):
            out.append(dict(start=a, end=b, said=t, right=(t + 60) % 1440, why="early", seen=hit[1], back=hit[0]))
    return sorted(out, key=lambda x: x["start"])


# --- a time that names no clock ---------------------------------------------------------------------------------------------------------------------
PLAIN = re.compile(r"(?<![\w:.\-/#$+])([01]?\d|2[0-3]):([0-5]\d)(?::\d{2})?(?![\w:]|" + A + r"[ap]\.?m\b|-\d|\.\d)", re.I)
TO = r"\s*(?:to|and|or|,|until|till|-|\u2013|then|/)\s*(?:about |around |by |at )?\d{1,2}(?::\d\d)?"   # 9:05 to 9:20 am: the second one names the clock for both
PART = re.compile(r"\s{0,3}(?:o'clock |on (?:the )?)?(?:this|that|in the|tomorrow|yesterday|today)?\s{0,3}(?:morning|afternoon|evening|tonight|noon|at night)\b", re.I)


def turned(s, now):
    """[(start, end)]: the times in `s` that the app shows on the reader's clock (12:56Z, 12:56 and 13:10Z, 12:56 UTC)."""
    import localtime
    out, at = [], 0
    for p in localtime.utc_times(s, int(now * 1000)):
        if isinstance(p, str): at += len(p) if s.startswith(p, at) else 0   # a day it moves is written in the words between
        elif (i := s.find(p["src"], at)) >= 0: at = i + len(p["src"]); out.append((i, at))
    return out


def no_clock(text, now=None, blob=b""):
    """[{start, end, said, why "none", utc, here, seen}] for the times in `text` that the reader sees as written, with no clock named in the sentence and
    nothing in the run's record that has them on the person's clock. utc, here: what the time is in UTC if it is UTC, or if it is this machine's clock,
    None for one the record rules out; seen: the record's words."""
    now = time.time() if now is None else now; s = blank(text); own = re.compile(theirs(), re.I); out = []
    n = dt.datetime.fromtimestamp(now, dt.timezone.utc); their = int(n.astimezone(zone.tz()).utcoffset().total_seconds() // 60); here = time.localtime(now).tm_gmtoff // 60
    if not their: return out   # their clock is UTC
    done = turned(s, now); rest = list(s)
    for a, b in done: rest[a:b] = " " * (b - a)
    rest = "".join(rest); known = {a for a, *_ in given(text)}; range_ = re.compile(TO + r"(?:" + A + r"[ap]\.?m\b|[ ,(]{1,3}(?:(?:in|on|at) )?(?:the )?(?:" + theirs() + "))", re.I)
    ts = []
    for m in PLAIN.finditer(rest):
        a, b = m.span()
        if a in known or m[1] == "0": continue   # 0:16 is a place in a video or a length
        if range_.match(rest, b) or PART.match(rest, b): continue
        sent = around(rest, a, b)[1]
        if NAMED.search(sent) or own.search(sent): continue
        ts.append((a, b, int(m[1]) * 60 + int(m[2])))
    ev = shown(blob, {t % 60 for *_, t in ts}, now) if blob and ts else {}
    for a, b, t in ts:
        near = {}   # minutes from the person's reading of it: (how, lines back, words), the surest and then the newest
        for back, hows, words in ev.get(t % 60, []):
            for w, how, _ in hows:
                k = (w - t + their) % 1440; v = (("sure", "said", "bare").index(how), back, words)
                if k not in near or v[:2] < near[k][:2]: near[k] = v
        if 0 in near and near[0][0] < 2 and near[0][1] <= FAR: continue
        u, h = near.get(their % 1440), near.get((their - here) % 1440); u, h = [x if x and x[0] == 0 and x[1] <= FAR else None for x in (u, h)]
        if their == here and not u: continue   # one clock on this machine: a plain time is theirs, unless the run read it in UTC
        only = u or h if not (u and h) else None
        out.append(dict(start=a, end=b, said=t, right=None, why="none", utc=None if only is h and h else t, here=None if only is u and u else (t - here) % 1440, seen=only and only[2], back=only and only[1]))
    return out


def hm(t): return dt.time(t // 60 % 24, t % 60).strftime("%-I:%M %p").lower()


def z_of(t): return f"{t // 60 % 24:02d}:{t % 60:02d}Z"


def quote(text, x):
    """The time as it stands in its line, with up to 70 characters before it."""
    line = text.rfind("\n", 0, x["start"]) + 1; i = max(line, x["start"] - 70)
    return '"' + ("..." if i > line else "") + " ".join(text[i:x["end"]].split()) + '"'


def hour_words(text, bad, now):
    """The sentences for times on the wrong hour (wrong)."""
    w = bad[0]; z = zone.label(); n = dt.datetime.fromtimestamp(now, zone.tz()); their = int(n.utcoffset().total_seconds() // 60); say = quote(text, w) + ": "
    if w["why"] == "pair": say += f"{w['seen']} is {hm(w['right'])} in {z}, not {hm(w['said'])}."
    elif w["why"] == "ahead": say += f"it is {hm(n.hour * 60 + n.minute)} in {z} now, so {hm(w['said'])} is still to come there. If you copied it from this machine's clock, it is {hm(w['right'])} in {z}."
    else: say += f"your run last showed that time as {w['seen']}, which is {hm(w['right'])} in {z}, an hour later than you wrote."
    if len(bad) > 1: say += " Also: " + ", ".join(f"{hm(x['said'])} is {hm(x['right'])}" for x in bad[1:6]) + "."
    return say + f" Correct it. No sum needed: write {z_of((w['right'] - their) % 1440)} and the app and Slack show it on their clock."


def clock_words(text, bare, cmd):
    """The sentences for times that name no clock (no_clock)."""
    z = zone.label(); first = text[bare[0]["start"]:bare[0]["end"]]
    out = [f"The person reads a time that names no clock as {z} time. " + ("This bar has:" if cmd == "hive status" else "The thread's status would have (a post's last line goes there too):")]
    for x in bare[:6]:
        u, h = x["utc"], x["here"]
        if x["seen"]: say = f"your run showed it as {x['seen']}, which is " + ("UTC" if h is None else "this machine's clock") + f". Write {z_of(u if h is None else h)}."
        else: say = f"write {z_of(u)}" + ("." if u == h else f" if it is UTC, {z_of(h)} if it is this machine's clock.")
        out.append(f"  {quote(text, x)}: {say}")
    return "\n".join(out) + f"\nThe app and Slack turn a time with a Z into {z} time. If one is {z} time already, say so: {first} {z}."


def refusal(text, name, now=None, thread=None, kept=False, bar="", cmd="hive post"):
    """What `hive post` says instead of posting, or `hive status` instead of setting it, else "". `bar`: the lines that go on the thread's status, in `text` or not;
    only there is a time turned down for naming no clock. ~/.hive/hour-refused.jsonl gets each one, and each that went through --as-written (kept), so a
    count of the two says how often this is right."""
    if not re.search(r"\d ?[ap]\.?m\b|\d:\d\d", f"{text}\n{bar}", re.I): return ""
    now = time.time() if now is None else now; blob = record(name); plain = lambda l: l.strip().strip("*_ ").strip()
    own = set(map(plain, text.splitlines())); rest = "\n".join(l for l in bar.splitlines() if plain(l) not in own)
    bad = [(t, xs) for t in (text, rest) if t and (xs := wrong(t, now, blob))]; bare = no_clock(bar, now, blob) if bar else []
    if not bad and not bare: return ""
    row = lambda x: {"why": x["why"], "said": hm(x["said"]), "seen": x["seen"], **({"right": hm(x["right"])} if x["right"] is not None else {k: None if x[k] is None else z_of(x[k]) for k in ("utc", "here")})}
    try:
        with open(STATE / "hour-refused.jsonl", "a") as f:
            f.write(json.dumps({"at": dt.datetime.fromtimestamp(now, dt.timezone.utc).isoformat(timespec="seconds"), "from": name, "thread": thread, "kept": bool(kept), "cmd": cmd,
                                "times": [row(x) for x in [*(x for _, xs in bad for x in xs), *bare]]}) + "\n")
    except OSError: pass
    if kept: return ""
    return (f"{cmd}: nothing {'set' if cmd == 'hive status' else 'posted'}. " + "\n".join([hour_words(t, xs, now) for t, xs in bad] + ([clock_words(bar, bare, cmd)] if bare else []))
            + (" If your time is right, add --as-written." if bad and not bare else " To leave it as it is, add --as-written."))


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(); ap.add_argument("name"); ap.add_argument("--now"); a = ap.parse_args()
    STATE = Path(os.devnull)   # a try from the shell is not counted
    print(refusal(sys.stdin.read(), a.name, dt.datetime.fromisoformat(a.now.replace("Z", "+00:00")).timestamp() if a.now else None) or "nothing to say")
