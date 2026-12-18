"""When the hive was paused: ~/.hive/pauses.jsonl, append-only, no model.

A pause is every Claude login paused at once (~/.hive/paused.json covers all of config.json's logins): the person's way of
stopping the hive's work. Lines are either events {"at", "paused": true|false, "why", "post", "by"}, written by `note` when
that all-paused state flips (hive login pause|resume, the dashboard's Pause), or whole spans {"from", "to", "why", "post"}
written by hand for the time before this record existed. A check whose window a pause covers reads the pause, not the
change: progress.autojudge calls such a reading inconclusive, and hive progress and the RSI lab index flag those windows."""
import datetime as dt, json, os
from pathlib import Path

PAUSES = Path(os.environ.get("HIVE_PAUSES") or Path.home() / ".hive" / "pauses.jsonl")


def _t(s):
    try:
        t = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
    except ValueError: return None


def _rows(path=None):
    try: lines = Path(path or PAUSES).read_text().splitlines()
    except OSError: return []
    out = []
    for l in lines:
        try: r = json.loads(l)
        except ValueError: continue
        if isinstance(r, dict): out.append(r)
    return out


def spans(path=None, until=None):
    """[(from, to, why, post)] as aware datetimes, sorted. An open pause runs to `until` (default now)."""
    until, out, start = until or dt.datetime.now(dt.timezone.utc), [], None
    rows = _rows(path)
    for r in sorted((r for r in rows if "at" in r and _t(r["at"])), key=lambda r: _t(r["at"])):
        if r.get("paused") and start is None: start = r
        elif not r.get("paused") and start is not None:
            out.append((_t(start["at"]), _t(r["at"]), start.get("why", ""), start.get("post"))); start = None
    if start is not None: out.append((_t(start["at"]), until, start.get("why", ""), start.get("post")))
    out += [(_t(r["from"]), _t(r.get("to")) or until, r.get("why", ""), r.get("post")) for r in rows if "from" in r and _t(r["from"])]
    out += hold_spans(Path(path or PAUSES).with_name("holds.jsonl"), until)
    return sorted(out)


def hold_spans(log, until):
    """Whole-hive holds (hive pause, the dashboard's Settings pause: core/holds.py) from their log beside pauses.jsonl, as spans.
    Since 12-06 the person's Settings pause is a hive hold, not a login pause, so it never reached pauses.jsonl: the week to
    12-12T22 read paused_share 0.0 over 49 h held (12-06 06:52..12-07 03:38, 12-11 17:21..12-13 00:41). A lapsed hold ends at its `until`."""
    out, open_ = [], {}
    for r in _rows(log):
        h = r.get("hold") or {}
        if h.get("scope") != "hive" or not _t(h.get("at")): continue
        k = h["at"]
        if r.get("event") == "paused": open_[k] = h
        elif r.get("event") == "lifted" and _t(r.get("at")):
            h = open_.pop(k, h); end = _t(r["at"])
            if _t(h.get("until")): end = min(end, _t(h["until"]))
            out.append((_t(h["at"]), end, h.get("why", ""), h.get("post")))
    for h in open_.values():
        end = until
        if _t(h.get("until")): end = min(until, _t(h["until"]))
        out.append((_t(h["at"]), end, h.get("why", ""), h.get("post")))
    return [x for x in out if x[1] > x[0] and x[0] < until]


def usage_spans(log, until, scaled=False):
    """Usage pauses as spans: the starter's "paused" -> "resumed" events in log.jsonl (every login at its limit, so nothing
    starts). Not part of spans(): the lab's away readings count these hours apart (steer/roots.py limit_hours). For judging,
    a stopped day is a stopped day whoever stopped it: 12-15 sat 19 of 24 h in one and read as 0% paused."""
    out, start = [], None
    try: f = open(log)
    except OSError: return out
    with f:
        for l in f:
            if '"paused"' not in l and '"resumed"' not in l: continue
            try: r = json.loads(l)
            except ValueError: continue
            if not isinstance(r, dict) or r.get("event") not in ("paused", "resumed"): continue
            t = _t(r.get("at"))
            if not t: continue
            if r["event"] == "paused": start = start or t
            elif start: out.append((start, min(t, until), "usage", None)); start = None
    if start: out.append((start, until, "usage", None))
    out = [x for x in out if x[1] > x[0]]
    return scale_by_starts(out, log, until) if scaled else out


def _start_times(log, a, b):
    """Run starts (event "start") in log.jsonl between a and b, as aware datetimes."""
    out = []
    try: f = open(log)
    except OSError: return out
    with f:
        for l in f:
            if '"start"' not in l: continue
            try: r = json.loads(l)
            except ValueError: continue
            if isinstance(r, dict) and r.get("event") == "start" and (t := _t(r.get("at"))) and a <= t < b: out.append(t)
    return out


def scale_by_starts(sp, log, until, days=7):
    """Usage spans cut to the share of work that actually stopped. The starter logs "paused" when the Claude logins are at
    their limit, but a fallback provider (.codex) can keep starting runs: 12-17 sat 24 h in one with 109 starts, a third of
    a normal day. Each hour of a span counts as stopped by 1 - starts that hour / the mean starts per hour over the `days`
    before the span that no usage span covered (a short sub-span at the hour's start, so share() is unchanged). With no
    unpaused hours to rate against, the span stays whole. Off unless core/config.json sets pause_scaled_usage."""
    if not sp: return sp
    starts = sorted(_start_times(log, min(a for a, *_ in sp) - dt.timedelta(days=days), until))
    out = []
    for a, b, why, post in sp:
        w0 = a - dt.timedelta(days=days)
        free = (a - w0).total_seconds() - sum((min(y, a) - max(x, w0)).total_seconds() for x, y, *_ in sp if min(y, a) > max(x, w0))
        n = sum(1 for t in starts if w0 <= t < a and not any(x <= t < y for x, y, *_ in sp))
        if free < 3600 or n == 0: out.append((a, b, why, post)); continue
        rate, h = n / (free / 3600), a
        while h < b:
            e = min(h + dt.timedelta(hours=1), b); length = (e - h).total_seconds()
            got = sum(1 for t in starts if h <= t < e)
            stop = max(0.0, 1 - got / (rate * length / 3600))
            if stop > 0: out.append((h, h + dt.timedelta(seconds=length * stop), why, post))
            h = e
    return out


def share(a, b, path=None, sp=None):
    """The fraction of the window [a, b] that a pause covers, 0..1 (overlapping spans counted once)."""
    a, b = (_t(a) if isinstance(a, str) else a), (_t(b) if isinstance(b, str) else b)
    if not a or not b or b <= a: return 0.0
    covered, edge = 0.0, a
    for f, t, *_ in (spans(path) if sp is None else sp):
        f, t = max(f, edge), min(t, b)
        if t > f: covered += (t - f).total_seconds(); edge = t
    return covered / (b - a).total_seconds()


def paused_now(path=None):
    rows = [r for r in _rows(path) if "at" in r and _t(r["at"])]
    return bool(rows) and bool(max(rows, key=lambda r: _t(r["at"])).get("paused"))


def note(all_paused, why="", post=None, by=None, path=None):
    """Append an event when the all-logins-paused state flips; nothing when it doesn't. Never raises: a pause must not fail."""
    try:
        if bool(all_paused) == paused_now(path): return False
        p = Path(path or PAUSES); p.parent.mkdir(exist_ok=True)
        r = {"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "paused": bool(all_paused), "why": why, "post": post,
             "by": by or os.environ.get("HIVE_NAME", "")}
        with p.open("a") as f: f.write(json.dumps(r) + "\n")
        return True
    except OSError: return False
