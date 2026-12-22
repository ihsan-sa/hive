"""The person's clock: one place that says which zone the times written to them are in.

~/.hive/zone holds an IANA name ("America/Vancouver"); change it when they move. The dash reads the same file. Without it, the zone is the
machine's. Day boundaries on the machine (a goals.md after: date) stay on the machine's clock: this is only for times a person reads or types."""
import os
from zoneinfo import ZoneInfo

FILE = os.path.join(os.path.expanduser("~"), ".hive", "zone")
WORDS = {"pacific": "America/Vancouver", "eastern": "America/Toronto", "vancouver": "America/Vancouver", "toronto": "America/Toronto"}   # how a zone is written after a time


def name():
    """The zone's IANA name: HIVE_ZONE (the tests), the file, TZ, then the link /etc/localtime."""
    def file():
        try: return open(FILE).read()
        except OSError: return ""
    def link(): return os.path.realpath("/etc/localtime").partition("/zoneinfo/")[2]
    for get in (lambda: os.environ.get("HIVE_ZONE"), file, lambda: os.environ.get("TZ"), link):
        n = (get() or "").strip()
        if not n: continue
        try: ZoneInfo(n); return n
        except Exception: continue
    return "UTC"


def tz(): return ZoneInfo(name())


def label():
    """What to write after a time: "Vancouver"."""
    return name().split("/")[-1].replace("_", " ")


def of(word):
    """The zone of a word written after a time ("Toronto", "Pacific", the person's own city), or None."""
    w = word.strip().lower()
    if w == label().lower(): return tz()
    return ZoneInfo(WORDS[w]) if w in WORDS else None
