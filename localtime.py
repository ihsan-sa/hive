"""Times in posts, in the reader's zone: the app's modules/dash/web/js/core/localtime.js in Python, for what leaves the app (Slack) and for the times
rule (gotchas.py), which judges a post as the person will read it. Its names follow that file's, whose comments say why each rule is there; change the
two together. test_localtime.py holds both to the same cases and compares them part by part.

    here_times(text, at)   the text with each time as the reader's clock ("2:45 PM"), `code` left as written; at is the post's own time
    utc_times(text, ms)    the text split into plain strings and {src, t, t2, plain, day} for each such time
    slack_times(text, at)  the text with each time as a Slack date token, for the two Slack modules
The reader's zone is zone.py's (~/.hive/zone) unless `zone` names another. Times are epoch ms, as in the app."""
import re, time
from datetime import datetime, timedelta, timezone
try: import zone as Z
except ImportError:   # run with python3 -I, or loaded from another folder
    import os, sys; sys.path.append(os.path.dirname(os.path.abspath(__file__))); import zone as Z

DAY, MIN, HOUR = 86_400_000, 60_000, 3_600_000
EPOCH, F = datetime(1970, 1, 1, tzinfo=timezone.utc), re.I | re.A
def _re(x): return re.compile(x, F)

S = "[ \t\u00a0\u202f]"   # a space on the same line
DOT = rf"(?:\.(?=,|{S}*(?:\d|(?:at|by|from)(?!\w))))?"   # "Dec. 5", not the full stop of "on 23 Dec."
MO = rf"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\w){DOT}"
WD = rf"(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day(?!\w)|(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)(?!\w){DOT})"
NUM = r"(?:20\d\d-)?(?:0\d|1[0-2])-(?:[0-2]\d|3[01])(?![\d-])"
CAL = rf"(?:\d{{1,2}}(?:st|nd|rd|th)?{S}{MO}|{MO}{S}\d{{1,2}}(?:st|nd|rd|th)?(?![\w:]|[–-]\d))(?:,?{S}20\d\d(?![\w:]))?"
REL = rf"(?:(?:this|last|yesterday|tomorrow){S}(?:morning|afternoon|evening|night)|today|tonight|tomorrow|yesterday)(?!\w)(?:{S}\((?:{NUM}|{CAL}|{WD})\))?"
DATE = rf"(?:(?:{WD},?{S})?(?:{NUM}|{CAL})|{REL}|{WD})"
AP, PREPS = r"([ap])(?:\.m\.|m(?!\w))", "at|by|from|until|till|before|after|since|around|about"
AT = f"(?:{PREPS})"
TOK = _re(rf"(?<!\w)(?<!\d:)(?:((?:20\d\d-)?\d\d-\d\d)T)?(?:([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?!\d|:\d|\.\d)(?:{S}?{AP})?"
          rf"|(\d{{1,2}}){S}?{AP}|([01]\d|2[0-3])(?=Z(?!\w))|(\d{{1,2}})(?=(?:{S}?[–-]{S}?|{S}(?:to|and|or){S})\d{{1,2}}(?::[0-5]\d)?{S}?[ap](?:\.m\.|m(?!\w)))|(noon|midnight)(?!\w))")
LT, CITY = rf"(?:{S}(?:local{S})?time)?(?!\w)", "(Toronto|Eastern|EST|EDT|ET|Vancouver|Pacific|PST|PDT|PT)"
IN = rf"(?:(?:all|both){S}(?:in{S})?|in{S})?"
ZONE = _re(rf"(?:(Z)(?!\w)(?![+-]\d)|,?{S}?(?:\({IN}(UTC|GMT){LT}\)|{IN}(UTC|GMT){LT}(?![+-]\d))|,?{S}(?:\({IN}{CITY}(?:{S}clock|{LT})\)|{IN}{CITY}{LT}(?!['’-](?!ish(?!\w))\w)"
           rf"(?!{S}(?:campus|airport|pearson|office|shop|store|warehouse|branch|island|street)(?!\w))))")
FRONT = _re(rf"(?<![\w.\-])(?<!\d:)((?:on{S}+)?)({DATE})((?:['’]s)?)(,?{S}+(?:{AT}{S}+)*[~≈]?)\Z")
MID = _re(rf"(,?{S}+(?:on{S}+)?)({DATE})")
BACK = _re(rf"(?:(,?{S}+(?:(?:on|of){S}+)?)({DATE})|{S}+\(({DATE})\))(?!['’]s|:\d|,?{S}+(?:{AT}{S}+)*[~≈]?(?:\d{{1,2}}:\d|\d{{1,2}}{S}?[ap]\.?m|noon|midnight|[012]\dZ))")
STUCK = _re(rf"(?:{MO}{S}\d{{1,2}}(?:{S}?(?:,|&|and|to|[–-]){S}?\d{{1,2}})+|(?:mon|tues|wednes|thurs|fri|satur|sun)days|\d{S}?(?:,|&|and|to|[–-]){S}?{CAL})(?:,?{S}+(?:{AT}{S}+)*[~≈]?)?\Z")
OFTEN = _re(r"\b(?:every|each|daily|nightly|hourly|weekdays|always|usually)\b[^.;:!?\n]{0,16}\Z")
MORE = rf"(?:(?:at|about|around){S}+)?[~≈]?"
LINKS = [(k, _re(x)) for k, x in (("R", rf"{S}?(?:[–—-]|\.\.){S}?"), ("r", rf"{S}+(?:to|until|till|through){S}+{MORE}"),
    ("L", rf"(?:{S}?,{S}*(?:(?:and|or|then){S}+)?|{S}+(?:and|or|&){S}+|{S}?/{S}?){MORE}"), ("N", rf",?{S}+not{S}+(?:(?:at|by|until){S}+)?{MORE}"),
    ("D", rf"(?:{S}[a-z][\w-]*){{0,2}}{S}?\((?:(?:or|that is|that['’]s|which is|i\.e\.,?|=){S}*)?{MORE}"),
    ("W", rf"(?:,?{S}+(?:which is|that is|that['’]s|i\.e\.,?){S}+|{S}?={S}?){MORE}"))]
PREP, FROM = _re(rf"(?<!\w)(?:{PREPS}|on|to){S}+[~≈]?\Z"), _re(rf"(?<!\w)(?:from|between){S}+{MORE}\Z")
QUOTE = frozenset("\"“”'‘’")
NUMD, TYPED = re.compile(r"(?:20\d\d-)?\d\d-\d\d", re.A), _re(rf",?{S}+")
NAMED = _re(rf"(?<![\w.:-])(?:{NUM}|{CAL})")
CUT = re.compile(r"[.!?:][\"')\]*]*[\s\ufeff]+(?=[A-Z`*(0-9])")
THAT = _re(rf"{S}+(?:that|the{S}(?:next|same|following)){S}(?:day|morning|afternoon|evening|night)(?!\w)")
MON3, DAY3 = "jan feb mar apr may jun jul aug sep oct nov dec".split(), "sun mon tue wed thu fri sat".split()
D_NOTE, D_WEEK = re.compile(rf"{S}\((.*)\)\Z"), _re(rf"(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[.,]*{S}(?=.*\d)")
D_NUM, D_YEAR = re.compile(r"(?:(20\d\d)-)?(\d\d)-(\d\d)\Z", re.A), re.compile(r"20\d\d\Z", re.A)
D_CAL = _re(rf"(?:^|[^a-z\d])(\d{{1,2}})[a-z]*{S}([a-z]{{3}})[a-z]*|(?:^|[^a-z\d])([a-z]{{3}})[a-z]*\.?{S}(\d{{1,2}})(?!\d)")
D_PART, D_REL = _re(rf"(this|last|yesterday|tomorrow)?{S}?(morning|afternoon|evening|night)"), _re("today|tonight|tomorrow|yesterday")
# The hours a part of the day runs, from its day's midnight.
HOURS = {"morning": (3, 12.5), "afternoon": (12, 18.5), "evening": (16, 24), "night": (17, 29)}


def ms(at):
    """Epoch ms of an ISO time or of epoch seconds."""
    d = datetime.fromisoformat(at.replace("Z", "+00:00")) if isinstance(at, str) else datetime.fromtimestamp(at, timezone.utc)
    return (d - EPOCH if d.tzinfo else d.astimezone() - EPOCH) // timedelta(milliseconds=1)


def _offs(zone):
    """t (ms) -> minutes east of UTC there. Offsets change on a quarter hour."""
    seen = {}
    def off(t):
        q = int(t // 900_000)
        if q not in seen: seen[q] = int((EPOCH + timedelta(minutes=15 * q)).astimezone(zone).utcoffset().total_seconds() // 60)
        return seen[q]
    return off
_east = _offs(Z.get("America/Toronto"))
def _day(t, off): return int((t + off * MIN) // DAY)
def _near(ts, ref): return min(ts, key=lambda t: abs(t - ref))   # the first of the nearest
def _utc(y, mo, d): return (datetime(y, mo + 1, 1, tzinfo=timezone.utc) - EPOCH) // timedelta(milliseconds=1) + (d - 1) * DAY
def _year(t): return (EPOCH + timedelta(milliseconds=t)).year


def _date(s):
    """A written day: {mo, d, y}, {wd} (a weekday alone), {n, part} (today, tomorrow night); None when the words are no day ("it may 5", "sat")."""
    if (b := D_NOTE.search(s)) and "mo" in (sure := _date(b[1]) or {}): return sure   # "tonight (11-22)": the date decides
    s = D_WEEK.sub("", D_NOTE.sub("", s, count=1), count=1)
    if m := D_NUM.search(s): y, mo, d = int(m[1] or 0), int(m[2]) - 1, int(m[3])
    elif m := D_CAL.search(s):
        if re.search(r"(?:^|[^a-z])(?:may|mar|march)(?![a-z])", s): return None
        w = (m[2] or m[3]).lower(); mo, d, y = MON3.index(w) if w in MON3 else -1, int(m[1] or m[4]), int((D_YEAR.search(s) or ["0"])[0])
    elif m := D_PART.fullmatch(s): return {"n": {"tomorrow": 1, "yesterday": -1, "last": -1}.get((m[1] or "").lower(), 0), "part": m[2].lower()}
    elif D_REL.fullmatch(s): return {"n": {"tomorrow": 1, "yesterday": -1}.get(s.lower(), 0), "part": "night" if s.lower() == "tonight" else ""}
    else: return None if re.fullmatch(r"(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\.?", s) else {"wd": DAY3.index(s[:3].lower())}
    return {"y": y, "mo": mo, "d": d} if 0 <= mo < 12 and 0 < d <= (31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[mo] else None


def _span(date, ref, off):
    a, b = HOURS[date["part"]]; day = _day(ref - (5 * HOUR if date["part"] == "night" and not date["n"] else 0), off) + date["n"]
    return day * DAY - off * MIN + a * HOUR, day * DAY - off * MIN + b * HOUR


class _Clock:
    """One clock in the text, its zone mark and its written day. start and end hold all of it, c0 to z1 the clock and its mark."""
    date = was = nz = t = keep = frm = wz = None
    mark = at = z = words = after = on = join = ""
    dig = num = zed = stuck = took = told = loose = False
    def __init__(k, **kw): k.__dict__.update(kw)


def _h24(h, ap): return h % 12 + (12 if ap == "p" else 0) if ap else h
def _min(k): return _h24(k.h, k.ap) * 60 + k.mi
def _off(z, t): return 0 if z == "U" else _east(t)
def _on(k, day):
    """The clock of k on day number `day` of its zone, or of k.wz: "11 am Vancouver on December 27 (18:00Z)" is 18:00Z on Vancouver's 27th."""
    o = _off(k.z, day * DAY + DAY // 2); w = o if k.wz is None else k.wz
    return day * DAY + ((_min(k) - o + w) % 1440 - w) * MIN
def _wrote(k, t): return _off(k.z, t) if k.wz is None else k.wz   # the offset its written day is on
def _around(k, t): return _near([_on(k, _day(t, _off(k.z, t)) + v) for v in (-1, 0, 1)], t)


def _dated(k, ref):
    """The instant of a clock with its own written day."""
    d = k.date; today = _day(ref, _wrote(k, ref))
    if "mo" in d: yr = _year(ref); return _on(k, _near([_utc(v, d["mo"], d["d"]) for v in ([d["y"]] if d["y"] else [yr, yr - 1, yr + 1])], ref) // DAY)
    if "wd" in d: return _near([_on(k, today + v + (d["wd"] - 4 - today - v) % 7) for v in (-10, -3, 4)], ref)
    every, n = [_on(k, today + v) for v in (-2, -1, 0, 1, 2)], d["n"]
    if d["part"]: a, b = _span(d, ref, _east(ref)); return _near([x for x in every if a <= x <= b] or every, ref)
    two = [_on(k, today + n), _on(k, _day(ref, _east(ref)) + n)]
    t = _near([t for t in two if not n or (t - ref) * n > 0] or two, ref)
    k.loose = not n and (two[0] - ref) * (two[1] - ref) < 0 and abs(t - ref) > 2 * HOUR   # "14:39 UTC today" at 03:36Z: this morning's or tomorrow's? Only the clock is sure
    return t


def _holds(k, t, ref, known, here):
    """Whether the written day still holds on the reader's clock. known: ref is when the words were written."""
    d = k.date; day = _day(t, here(t))
    if k.loose: return False
    if "n" not in d or not known: return day == _day(t, _wrote(k, t)) and (not d.get("part") or known or d["part"] != "night")
    if d["part"]: a, b = _span(d, ref, here(ref)); return a <= t <= b
    return day - _day(ref, here(ref)) == d["n"]


def _clocks(text):
    out, pos = [], 0
    while m := TOK.search(text, pos):
        iso, h, mi, ap, h_ap, ap2, hz, bare, word = m.groups(); c0, c1 = m.span(); frm, pos = pos, m.end()
        k = _Clock(c0=c0, c1=c1, start=c0, end=c1, z1=c1, h=int(h or h_ap or hz or bare or 12), mi=int(mi or 0), word=bool(word), bare=bool(bare),
                   ap=("p" if word.lower() == "noon" else "a") if word else (ap or ap2 or "").lower())
        if (k.ap or bare) and not 1 <= k.h <= 12: continue
        # "18:00-19:30" and "03:00Z..12-07 04:00Z" are ranges, "v2-10:30" and "2.3.293.10:30" names
        tie = len(t[0]) if out and out[-1].end == frm and (t := re.match(r"[ \t]?(?:\.\.|[–—-])", text[frm:c0])) else 0
        if c0 and text[c0 - 1] in ".-" and not (tie and frm + tie == c0): continue
        cut = max(frm + tie, c0 - 72); before = text[cut:c0]; f = None if iso else FRONT.search(before)
        day = _date(iso) if iso else _date(f[2]) if f else None
        if iso and not day: continue
        if iso: k.date, k.at, k.dig = day, "iso", True
        elif day:
            k.date, k.at, k.start, k.on, k.join, k.dig = day, "front", cut + f.start(), f[1], f[4], bool(NUMD.fullmatch(f[2]))
            k.num = k.dig and not f[1] and bool(TYPED.fullmatch(f[4]))
        elif STUCK.search(before): k.stuck = True
        elif re.search(r"(?:^|[^A-Za-z0-9_-])[0-9]{2}-[0-9]{2}[ \t]\Z", before): continue   # "13-45 10:00Z"
        if hz and not iso and not k.num: continue
        if bare and re.search(r"(?i)and|or", text[c1:c1 + 5]) and not re.search(r"(?i)(?:between|from|at|either)[ \t]+\Z", before): continue
        rest = text[c1:c1 + 80]; z, mid = ZONE.match(rest), None
        if not z and not hz and not day and (mid := MID.match(rest)):
            d2 = _date(mid[2]); z = ZONE.match(rest[mid.end():]) if d2 else None
            if z: k.date, k.at, k.words = d2, "mid", mid[0]
            else: mid = None
        name = next((g for g in z.groups() if g), "") if z else ""
        if z and not (z[1] and k.ap) and not (re.fullmatch(r"(?i)[ep][sd]?t", name) and name != name.upper()):
            k.mark = "U" if name.upper() in ("Z", "UTC", "GMT") else "E" if name.lower().startswith(("tor", "e")) else "P"
            k.zed = bool(z[1]); k.z1 = k.end = c1 + (mid.end() if mid else 0) + z.end()
        elif hz: continue
        if not k.date and (b := BACK.match(text[k.z1:k.z1 + 80])) and (d := _date(b[2] or b[3])): k.date, k.at, k.words = d, "back", b[0]; k.end = k.z1 + b.end()
        pos = k.end; out.append(k)
    return out


def _link(gap): return next((k for k, x in LINKS if x.fullmatch(gap)), "")
def _real(z): return z in ("U", "E")


def _same(a, b, ref, here):
    """"17:30Z (10:30 am Vancouver)", "15:00Z, which is 10:00 Toronto": the offset at which clock a tells b's time, if there is one."""
    offs = lambda k: {"U": [0], "E": [_east(ref)], "P": [-420, -480]}.get(k.mark) or [_east(ref), here(ref), -420]
    told = {(_min(b) - y) % 1440 for y in offs(b)}
    return next((x for x in offs(a) if (_min(a) - x) % 1440 in told), None)


def _fold(text, ks, ref, here):
    """Takes the second telling of a time into the first: the clock with a zone we know (and a day, if one has it) is the one that counts."""
    ranged = lambda i: i + 1 < len(ks) and _link(text[ks[i].end:ks[i + 1].start]) in ("R", "r")
    i = -1
    while (i := i + 1) + 1 < len(ks):
        a, b = ks[i], ks[i + 1]; gap = text[a.end:b.start]; how = _link(gap)
        if how in ("", "R", "r", "N"): continue
        # a range told twice: "04:11–04:27Z (23:11–23:27 Toronto)"
        two = i > 0 and ranged(i - 1) and ranged(i + 1); last = ks[i + 2] if two else b
        if how == "L" and not (last.mark and a.mark != last.mark if a.mark else a.ap and b.mark == "U" and not b.ap): continue
        # "the 12:00Z reading (07:00 Toronto)" keeps its word
        words = re.sub(rf"{S}*\([\s\S]*\Z", "", re.sub(rf"(?i)\A{S}(?:local|machine|[a-z]+(?={S}time))(?:{S}time)?(?![A-Za-z0-9_])", "", gap), count=1) if how == "D" else ""
        if words and not (_real(a.mark) and last.mark): continue
        if not two and ranged(i + 1): continue
        if not _real(a.mark) and not _real(last.mark): continue
        pairs = [(ks[i - 1], b), (a, last)] if two else [(a, b)]
        for x, y in pairs:
            if not x.mark: x.was = x.mark; x.mark = a.mark if two else x.mark
            if not y.mark and two: y.mark = last.mark
        wz = [_same(x, y, ref, here) for x, y in pairs]
        if None in wz:
            for x, y in pairs if two else ():
                if x.was is not None and x is not a: x.mark = x.was
                if y is not last: y.mark = ""
            continue
        end, after = last.end, ""
        if how == "D":
            tail = text[end:]
            if shut := re.match(r"[ \t]?\)", tail): end += shut.end(); after = words
            elif more := re.match(r"[,;]?[ \t]+(?=[^()\n]{1,120}\))", tail): end += more.end(); after = words + " ("
            else: continue
        take = not _real(a.mark) or (_real(last.mark) and not a.date and not pairs[0][0].date and (last.date or pairs[0][1].date))
        for (x, y), w in zip(pairs, wz):
            if take:
                if x.date and not _real(x.mark): x.wz = w
                else: x.date, x.at = y.date, "in" if y.date else ""
                x.h, x.mi, x.ap, x.word, x.z, x.took = y.h, y.mi, y.ap, y.word and not y.date, y.mark, True
            elif y.date: x.word = False
        if two and ks[i - 1].was is not None: ks[i - 1].mark = ks[i - 1].was
        a.end, a.after, a.told, a.nz = end, after, True, last.mark if how == "W" else a.mark or last.mark
        del ks[i + 1:i + (3 if two else 2)]; i -= 1
    return ks


def _day_before(text, i, ks, ref, here):
    """The day named last in the sentence before i: t of the clock it belongs to, or its number; seen: the day the reader is shown for it; open: whether
    i is in a bracket behind it."""
    sent = CUT.split(text[max(0, i - 400):i].split("\n")[-1])[-1]; m = None
    for m in NAMED.finditer(sent): pass
    d = m and _date(m[0])
    if not d or "mo" not in d: return None
    p = i - len(sent) + m.start(); k = next((x for x in ks if x.t is not None and x.start <= p < x.end), None); yr = _year(ref)
    day = _near([_utc(v, d["mo"], d["d"]) for v in ([d["y"]] if d["y"] else [yr, yr - 1, yr + 1])], ref) // DAY; opened = 0
    for c in text[p + len(m[0]):i]: opened = opened + 1 if c == "(" else max(0, opened - 1) if c == ")" else opened
    return {"t": k.t if k else None, "day": day, "seen": _day(k.t, here(k.t)) if k else day, "open": opened > 0, "taken": False}


def _half(k, o, back):
    """"7:20 to 7:53 pm", "11:00 and 2:00 pm": a clock without am or pm beside one that has it takes the half of the day that runs on to it."""
    if k.ap or not o or not o.ap or k.zed or k.took or not 1 <= k.h <= 12: return
    gap = lambda p: (_h24(k.h, p) * 60 + k.mi - _min(o)) * (1 if back else -1) % 1440
    k.ap = "a" if gap("a") < gap("p") else "p"


def _step(k, o, how, way):
    """The instant of k beside the clock o of its run: before or after it in a range or a list, the nearest behind ", not"."""
    if how == "N": return _around(k, o.t)
    t = _on(k, _day(o.t, _off(k.z, o.t)))
    if how in ("R", "r"):
        while (t - o.t) * way <= 0: t += way * DAY
    elif (o.t - t) * way > DAY // 2: t += way * DAY
    return t


def utc_times(text, ref, known=True, digits=False, zone=None):
    """Splits text into plain strings and {src, t, t2, plain, day} for each time in it that the reader's clock tells otherwise. ref is the post's time in
    ms; known: False when the line's own time isn't known. plain: only the clock is shown (its day is written beside it, or is no news); day: its day is
    known. digits: only times with a date in digits, for a file."""
    if not text: return []
    if (not re.search(rf"(?i)[0-9](?::[0-9][0-9]|Z|{S}?[ap]\.?m)|noon|midnight", text)
            or not re.search(r"(?i)[0-9]Z|UTC|GMT|E[SD]?T|Toronto|Eastern", text)): return [text]
    here = _offs(zone or _zone()); ks, out, last = _fold(text, _clocks(text), ref, here), [], 0; today, i = _day(ref, here(ref)), 0
    seen = lambda t: _day(t, here(t))
    def say(s):
        if not s: return
        if out and isinstance(out[-1], str): out[-1] += s
        else: out.append(s)
    while i < len(ks):
        # One run: clocks joined by a dash, "to", "and", a comma. Its zone mark stands for the clocks before it, and for ", not 4:40" behind it.
        run, by = [ks[i]], []
        while (i := i + 1) < len(ks):
            how = _link(text[ks[i - 1].end:ks[i].start])
            if how not in ("R", "r", "L", "N") or run[-1].after: break
            by.append(how); run.append(ks[i])
        for j in range(len(run) - 1, -1, -1):
            k, nxt = run[j], run[j + 1] if j + 1 < len(run) else None
            if not k.z: k.z = k.mark or (nxt.z if nxt and by[j] != "N" and not nxt.took and nxt.z and not (k.ap and nxt.z == "U" and not nxt.ap) else "")
        for j in range(1, len(run)):
            if not run[j].z and by[j - 1] == "N": run[j].z = run[j - 1].nz or run[j - 1].z
        # "started 03:04 Toronto, about 05:00", "from 10:07 Toronto to noon": the zone holds for the clock behind it, unless that one is the same time here
        for j in range(1, len(run)):
            k, o = run[j], run[j - 1]
            if k.z or by[j - 1] == "N" or not _real(o.z) or (by[j - 1] == "L" and (o.z != "E" or o.ap or (k.ap and not k.word))): continue
            if (_min(k) - _min(o) - here(ref) + _off(o.z, ref)) % 1440: k.z = o.z
        for j in range(len(run) - 2, -1, -1): _half(run[j], run[j + 1], False)
        for j in range(1, len(run)):
            k, o = run[j], run[j - 1]
            if by[j - 1] != "N": _half(k, o, True)
            elif not k.ap and o.ap and 0 < k.h < 13:
                far = lambda p: min(g := (_h24(k.h, p) * 60 + k.mi - _min(o)) % 1440, 1440 - g)
                k.ap = "a" if far("a") < far("p") else "p"
        if any(k.bare and not k.ap for k in run): continue
        k0 = run[0]
        if len(run) == 1 and k0.word and k0.ap == "a" and not k0.date and re.search(rf"(?i)(?:^|[^A-Za-z0-9_])from{S}+\Z", text[max(0, k0.c0 - 8):k0.c0]): continue   # where a day named elsewhere starts
        # Their instants, left to right: a written day carries on to the clocks behind it, and one written last counts for those before it.
        live = [k for k in run if _real(k.z)]; how = lambda j: by[j] if 0 <= j < len(by) else ""; ranged = lambda j: how(j) in ("R", "r")
        named, vague = None, False   # the day the sentence named before it; no day we can be sure of
        if not live: continue
        idx = [run.index(k) for k in live]; first = next((j for j, k in enumerate(live) if k.date), -1)
        if first >= 0:
            for j, k in enumerate(live):
                if k.date: k.t = _dated(k, ref)
                elif j > first: k.t = _step(k, live[j - 1], how(idx[j] - 1), 1); k.frm = live[j - 1].frm or live[j - 1]
            front = live[first].at in ("front", "iso")
            for j in range(first - 1, -1, -1):
                k = live[j]; k.t = _around(k, ref) if front and not ranged(idx[j]) else _step(k, live[j + 1], how(idx[j]), -1)
                if not front: k.frm = live[first]
        else:
            tries = []
            for v in (-1, 0, 1):
                for j, k in enumerate(live): k.t = _step(k, live[j - 1], how(idx[j] - 1), 1) if j else _on(k, _day(ref, _off(k.z, ref)) + v)
                tries.append([k.t for k in live])
            def off(ts): a, b = min(ts), max(ts); return a - ref if ref < a else ref - b if ref > b else 0, abs((a + b) / 2 - ref)
            best = min(tries, key=off)
            for k, t in zip(live, best): k.t = t
            # A day named earlier in the sentence: in a bracket behind it the clock is that day's, unless it is about now; elsewhere, where the two
            # disagree, only the clock is sure.
            c, away, k0 = _day_before(text, run[0].start, ks, ref, here), off(best)[0], live[0]
            tc = c and (_on(k0, c["day"]) if c["t"] is None else _around(k0, c["t"]))
            if c and tc == k0.t: named = c
            elif c and c["open"] and (away > 2 * HOUR or not known):
                named = {**c, "taken": True}
                for j, k in enumerate(live): k.t = _step(k, live[j - 1], how(idx[j] - 1), 1) if j else tc
            else: vague = bool(c) or away > 6 * HOUR
            if THAT.match(text[run[-1].end:run[-1].end + 40]): vague = True
        if digits and not all((k.frm or k).dig for k in live): continue
        # Text that quotes a time ("not "02:14 UTC""), and a day that would be wrong here but can't be taken in, stay as written.
        g0, g1 = run[0].start, run[-1].end
        if g0 and text[g0 - 1] in QUOTE and text[g1:g1 + 1] in QUOTE and not any(k.at == "iso" or k.num for k in run): continue
        for k in live: k.keep = _holds(k, k.t, ref, known, here) if k.date else None
        if any((k.stuck and seen(k.t) != _day(k.t, _off(k.z, k.t))) or (k.keep is False and not known and "mo" not in k.date) for k in live): continue
        often = bool(OFTEN.search(text[max(last, g0 - 60):g0])); shown, told, j = today, False, -1
        while (j := j + 1) < len(live):
            k, n = live[j], idx[j]; owner, r = k.frm or k, seen(k.t); nx = live[j + 1] if j + 1 < len(live) else None
            # "5:50 to 5:59 pm Toronto" is one span; "from 5:50 to 5:59 pm" keeps its words.
            pair = nx if (nx and idx[j + 1] == n + 1 and ranged(n) and not k.mark and not k.took and (not nx.date or nx.at in ("back", "mid"))
                          and not (by[n] == "r" and FROM.search(text[max(0, k.c0 - 24):k.c0]))) else None
            z = pair or k; behind = z if z.date and z.at in ("back", "mid") else None
            # a day written behind a list holds for all of it, or it is taken in
            whole = not behind or all(x.keep is not False and (x is z or not x.frm or seen(x.t) == seen(z.t)) for x in live if x is z or x.frm is z or x is k)
            if here(k.t) == _off(k.z, k.t) and not k.told and not (pair and pair.told): shown, told, j = r, bool(k.date), j + bool(pair); continue   # already the reader's clock
            own = bool(k.date) and k.at in ("front", "iso", "in"); eat = own and (k.keep is False or k.at != "front" or (k.num and k.z == "U" and k.wz is None))
            beside = bool(behind and behind.keep and whole)   # the day behind it stays as written
            covered = owner is not k and owner.at in ("back", "mid") and all(seen(x.t) == seen(owner.t) for x in live if x is owner or x.frm is owner) and owner.keep
            sure = bool(k.date or k.frm or z.date or named)
            plain = bool(owner.loose or z.loose or (own and not eat) or beside or covered or (j > 0 and told and r == shown) or k.stuck or ((k.word or often) and not sure)
                         or vague or (n > 0 and by[n - 1] == "N") or (named and named["taken"] and r == named["seen"]))
            a, b = k.start if eat else k.c0, z.z1 if beside and not z.told else z.end
            say(text[last:a])
            # "on Dec 1 at 03:37 UTC" is "on Nov 30, 8:37 PM", and "at 8:37 PM" when that is the post's own day
            if eat and k.at == "front":
                if r != today and not k.loose: say(k.on)
                elif (k.on or re.search(rf"(?i)at{S}", k.join)) and not PREP.search(text[max(last, a - 12):a]): say("At " if k.on.startswith("O") else "at ")
                say("".join(w if w in "~≈" else w + " " for w in re.findall(r"[A-Za-z]+|[~≈]", k.join) if w.lower() != "at"))
            if not plain and j == 0 and named and r == today and r != named["seen"]: say(_wday(k.t, here) + " ")   # the reader would take it for the day just named
            if not plain and j > 0 and r == today and shown != today and told and (not ranged(n - 1) or k.t - live[j - 1].t >= DAY) and (known or sure): say(_wday(k.t, here) + " ")
            out.append({"src": text[a:b], "t": k.t, "t2": pair.t if pair else None, "plain": plain, "day": sure and not plain})
            if beside and (z.told or z.at == "mid"): say(z.words.removesuffix(","))
            say(z.after); last, shown, told = b, r, True
            if pair: shown = seen(pair.t); j += 1
    say(text[last:])
    return out


def _zone(): return Z.tz()


def _at(t, here): return EPOCH + timedelta(milliseconds=t, minutes=here(t))
def _wday(t, here): return DAY3[(_day(t, here(t)) + 4) % 7].title()
def _clock(t, here): d = _at(t, here); return f"{d.hour % 12 or 12}:{d.minute:02d} {'AM' if d.hour < 12 else 'PM'}"


def label(t, ref, t2=None, zone=None):
    """The reader's words for t: "2:45 PM"; "Sun 1:10 AM" on another day than ref; "Nov 3, 9:00 AM" a week or more away."""
    here = _offs(zone or _zone()); span = _clock(t, here) + ("" if t2 is None else "–" + _clock(t2, here))
    if _day(t, here(t)) == _day(ref, here(ref)): return span
    if abs(t - ref) < 6 * DAY: return _wday(t, here) + " " + span
    d = _at(t, here); return f"{MON3[d.month - 1].title()} {d.day}, {span}"


def here_times(text, at=None, zone=None):
    """The text as the reader is shown it, `code` left as written. Without the text's own time (at), an undated time is only the clock."""
    if not text or not re.search(r"(?i)[0-9]Z|UTC|GMT|E[SD]?T(?![A-Za-z0-9_])|Toronto|Eastern", text): return text
    zone, r = zone or _zone(), ms(time.time() if at is None else at)
    if _offs(zone)(r) == 0: return text
    show = lambda p: p if isinstance(p, str) else label(p["t"], p["t"] if p["plain"] or (at is None and not p["day"]) else r, p["t2"], zone)
    return "".join(s if s[:1] == "`" else "".join(map(show, utc_times(s, r, at is not None, zone=zone))) for s in re.split(r"(```[\s\S]*?(?:```|\Z)|`[^`\n]*`)", text))


SECOND = _re(rf"(.*?\S){S}*(?:[–—-]|\.\.|(?<!\w)(?:to|until|till|through)(?!\w)){S}*(?={MORE}(?:\d{{1,2}}(?::\d|{S}?[ap]\.?m|Z)|noon|midnight))")


def slack_times(text, at=None, zone=None):
    """The text with the same times as Slack date tokens: each reader's Slack shows its own clock, or the time as written where it can't. The day is there
    when the app shows one. None for a Hive on UTC, where a UTC time reads as already the reader's: Slack's other readers still need it told."""
    if not text or not re.search(r"(?i)[0-9]Z|UTC|GMT|E[SD]?T(?![A-Za-z0-9_])|Toronto|Eastern", text): return text
    zone, r, out = zone or _zone(), ms(time.time() if at is None else at), [""]; here = _offs(zone)
    if here(r) == 0: return None
    token = lambda t, fmt, src: f"<!date^{t // 1000}^{fmt}|{src}>"
    for p in utc_times(text, r, at is not None, zone=zone):
        if isinstance(p, str): out.append(p); continue
        fmt, src, on = "{time}", p["src"], re.search(rf"(?i)(?<![a-z])on{S}+\Z", out[-1])
        if not (p["plain"] or (at is None and not p["day"]) or _day(p["t"], here(p["t"])) == _day(r, here(r))): fmt = "{date_short} {time}" if on else "{date_short_pretty} {time}"   # never "on yesterday"
        if on: src = re.sub(rf"(?i)\Aon{S}+", "", src)
        if p["t2"] is None: out.append(token(p["t"], fmt, src)); continue
        m = SECOND.match(src); out.append(token(p["t"], fmt, m[1] if m else src) + "–" + token(p["t2"], "{time}", src[m.end():] if m else _clock(p["t2"], here)))
    return "".join(out)
