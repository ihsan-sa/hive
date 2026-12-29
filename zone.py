"""The person's clock: one place that says which zone the times written to them are in.

~/.hive/zone holds an IANA name ("America/Vancouver"); change it when they move. The dash reads the same file. Without it, the zone is
the one of the browser the owner last opened the app in (~/.hive/zone.seen, which the dash writes), then the machine's: a new owner in
Vancouver was written the machine's New York times (goal-to-board run 3b). Day boundaries on the machine (a goals.md after: date) stay
on the machine's clock: this is only for times a person reads or types."""
import os
from datetime import date, datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo

FILE = os.path.join(os.path.expanduser("~"), ".hive", "zone")
SEEN = FILE + ".seen"
WORDS = {"pacific": "America/Vancouver", "eastern": "America/Toronto", "vancouver": "America/Vancouver", "toronto": "America/Toronto"}   # how a zone is written after a time


class _Eastern(tzinfo):
    """Toronto and New York by the rule since 2007 (second Sunday of March to first Sunday of November, at 2 am), for a machine with no time zone files."""
    def _summer(self, y):
        mar, nov = datetime(y, 3, 8, 2), datetime(y, 11, 1, 2)
        return mar + timedelta(days=(6 - mar.weekday()) % 7), nov + timedelta(days=(6 - nov.weekday()) % 7)
    def dst(self, d):
        a, b = self._summer(d.year); n = d.replace(tzinfo=None, fold=0)
        return timedelta(hours=1 if a <= n < b and not (d.fold and n >= b - timedelta(hours=1)) else 0)
    def utcoffset(self, d): return timedelta(hours=-5) + self.dst(d)
    def tzname(self, d): return "EDT" if self.dst(d) else "EST"
    def fromutc(self, d):
        a, b = self._summer(d.year); u = d.replace(tzinfo=None)   # the clock moves at 07:00 UTC in March and 06:00 UTC in November
        end = b + timedelta(hours=4)
        return (d + timedelta(hours=-4 if a + timedelta(hours=5) <= u < end else -5)).replace(fold=int(end <= u < end + timedelta(hours=1)))


BARE = {"America/Toronto": _Eastern(), "America/New_York": _Eastern(), "America/Vancouver": timezone(timedelta(hours=-7), "PDT")}   # Vancouver stays on UTC-7 all year since 2026


def get(n):
    """The zone called n. A small Linux (Ubuntu 22.04's base image) has no time zone files, and there ZoneInfo fails for every name, "UTC" too: goals.py
    asked for Toronto's as it loaded, so the starter died every 5 s and no agent ever started (2026-12-28). There: the ones core names itself, else UTC."""
    try: return ZoneInfo(n)
    except Exception: return BARE.get(n, timezone.utc)


def name():
    """The zone's IANA name: HIVE_ZONE (the tests), the file, the browser's, TZ, then the link /etc/localtime."""
    def file(p):
        try: return open(p).read(80)
        except (OSError, ValueError): return ""
    def link(): return os.path.realpath("/etc/localtime").partition("/zoneinfo/")[2]
    for get in (lambda: os.environ.get("HIVE_ZONE"), lambda: file(FILE), lambda: file(SEEN), lambda: os.environ.get("TZ"), link):
        n = (get() or "").strip()
        if not n: continue
        try: ZoneInfo(n); return n
        except Exception: continue
    return "UTC"


def near_day(month, day, ref):
    """The date a month and day with no year mean in words written on ref (a date): the first that is not over 180 days before it. So "Jan 5" written
    in December is next year's and "Dec 22" written in January last year's: read as this year's, `hive waits` hid that wait for eleven months.
    ValueError for a day that is in no calendar near ref."""
    for y in (ref.year - 1, ref.year, ref.year + 1):
        try: d = date(y, month, day)
        except ValueError: continue   # 02-29
        if d >= ref - timedelta(days=180): return d
    raise ValueError(f"no such day: {month}-{day}")


def tz(): return get(name())


def label():
    """What to write after a time: "Vancouver"."""
    return name().split("/")[-1].replace("_", " ")


def clock_line(t):
    """The person's clock at epoch t beside this machine's and UTC, with the hours between them, for an agent about to write them a time.
    Empty while the two clocks read the same."""
    from datetime import datetime, timezone
    u = datetime.fromtimestamp(t, timezone.utc); here, there = u.astimezone(), u.astimezone(tz())
    if here.utcoffset() == there.utcoffset(): return ""
    def gap(a, b):
        h = (a.utcoffset() - b.utcoffset()).total_seconds() / 3600
        return f"{'plus' if h > 0 else 'minus'} {abs(h):g} h" if h else "as it is"
    at = lambda d: d.strftime("%a %-I:%M %p").replace("AM", "am").replace("PM", "pm")
    return (f"The person's clock: {at(there)} {label()} (this machine says {at(here)}; UTC {u:%H:%M}). To write them a time: "
            f"machine time {gap(there, here)}, UTC (board times, Z) {gap(there, u)}.")


def of(word):
    """The zone of a word written after a time ("Toronto", "Pacific", the person's own city), or None."""
    w = word.strip().lower()
    if w == label().lower(): return tz()
    return get(WORDS[w]) if w in WORDS else None
