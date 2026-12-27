"""The person's clock: one place that says which zone the times written to them are in.

~/.hive/zone holds an IANA name ("America/Vancouver"); change it when they move. The dash reads the same file. Without it, the zone is
the one of the browser the owner last opened the app in (~/.hive/zone.seen, which the dash writes), then the machine's: a new owner in
Vancouver was written the machine's New York times (goal-to-board run 3b). Day boundaries on the machine (a goals.md after: date) stay
on the machine's clock: this is only for times a person reads or types."""
import os
from zoneinfo import ZoneInfo

FILE = os.path.join(os.path.expanduser("~"), ".hive", "zone")
SEEN = FILE + ".seen"
WORDS = {"pacific": "America/Vancouver", "eastern": "America/Toronto", "vancouver": "America/Vancouver", "toronto": "America/Toronto"}   # how a zone is written after a time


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


def tz(): return ZoneInfo(name())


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
    return ZoneInfo(WORDS[w]) if w in WORDS else None
