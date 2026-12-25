"""Admission control for the starter: a cap on agents working at once, back-pressure, and the owner's lane.

Off unless config `max_agents` is above 0: a Hive on a big machine that wants a fan-out to start at once leaves it unset;
a new or updated Hive gets 8 from the release's config. Once a small box ran about 30 agents and their headless Chrome at
once: load ~168, 126 OOM kills, and the owner's own chat went unanswered. under_pressure only spaces starts; it lets
every one through once memory looks free for a moment. With the cap on:

- `max_agents` runs at once. A start over the cap waits in the pending queue and goes when a slot frees. Its thread gets
  one line saying it is queued.
- Back-pressure: while memory stall (PSI full avg60) is at or over `admit_max_stall` (25%), or the OOM killer struck in
  the last `admit_oom_window_s` (300 s), or the 1-minute load is over `admit_load_x` (2) times the CPU count, nothing
  new is admitted. For `admit_cooldown_s` (600 s) after that clears, the cap is halved, so the queue drains slowly
  instead of refilling the box at once. Running agents are never stopped by this.
- The owner's posts (from "person") always start at once, over the cap and under pressure.

Pure functions only, so the tests drive them with a fake clock and fake /proc readings (test_admission.py).
"""
import os, re, time
from pathlib import Path

DEFAULTS = {"max_agents": 0, "admit_max_stall": 25, "admit_oom_window_s": 300, "admit_load_x": 2, "admit_cooldown_s": 600}
OWNER = ("person",)


def setting(c, k):
    v = c.get(k, DEFAULTS[k])
    return DEFAULTS[k] if v is None else v


def max_agents(c):
    """The configured cap; 0 (unset) means admission control is off."""
    return max(0, int(setting(c, "max_agents")))


def is_owner(posts):
    """Any of these queued posts is the owner's own (their chat, the web app, their door)."""
    return any(str(p.get("from", "")).lower() in OWNER for p in posts or ())


def read_psi(path="/proc/pressure/memory"):
    """PSI 'full' avg60 for memory, in percent, or None."""
    try: return float(re.search(r"full avg10=\S+ avg60=([\d.]+)", Path(path).read_text())[1])
    except (OSError, TypeError, ValueError): return None


def read_load(path="/proc/loadavg"):
    try: return float(Path(path).read_text().split()[0])
    except (OSError, ValueError, IndexError): return None


def pressure(c, oom_at, t=None, psi=None, load=None, ncpu=None):
    """Why the box can take nothing new right now, or None. oom_at: when the starter last saw the OOM count go up (0 = never)."""
    t = time.time() if t is None else t
    ncpu = ncpu or os.cpu_count() or 1
    if psi is not None and psi >= setting(c, "admit_max_stall"): return f"memory stall {psi:.0f}%"
    if oom_at and t - oom_at < setting(c, "admit_oom_window_s"): return f"OOM kill {int(t - oom_at)} s ago"
    if load is not None and load > setting(c, "admit_load_x") * ncpu: return f"load {load:.0f} on {ncpu} CPUs"
    return None


class Gate:
    """One per starter. note() once a pass with the readings; cap() then says how many may run; admit() decides one start."""

    def __init__(self):
        self.why, self.last_pressure = None, 0.0

    def note(self, c, oom_at, t=None, psi=None, load=None, ncpu=None):
        t = time.time() if t is None else t
        if not max_agents(c):
            self.why, self.last_pressure = None, 0.0
            return None
        self.why = pressure(c, oom_at, t, psi, load, ncpu)
        if self.why: self.last_pressure = t
        return self.why

    def cap(self, c, t=None):
        """The effective cap: none when off, 0 under pressure, half for the cooldown after it, else max_agents."""
        t = time.time() if t is None else t
        full = max_agents(c)
        if not full: return float("inf")
        if self.why: return 0
        if self.last_pressure and t - self.last_pressure < setting(c, "admit_cooldown_s"): return max(1, full // 2)
        return full

    def admit(self, c, posts, n_running, t=None):
        """True: start it now. The owner always; anyone else only under the effective cap."""
        return is_owner(posts) or n_running < self.cap(c, t)

    def reason(self, c, n_running, t=None):
        if self.why: return f"the machine is under load ({self.why}); nothing new starts until it clears"
        cap = self.cap(c, t)
        half = " (halved while the machine recovers)" if cap < max_agents(c) else ""
        return f"agents working: {n_running}, the cap: {cap}{half}"

# Two agents that keep waking each other are paused, and the person hears of it.
#
# An agent that ends every post with the other's name starts it, and gets started back: nothing ended that (a cloud tester's stub pair made
# 608 starts in 12 minutes, projects/cloud-swarm/reports/06-reliability.txt, finding 9). In the 25,000 starts on this Hive to 2026-12-24 no two
# agents woke each other more than 6 times each in an hour, or 20 times each in a day, so real work stays under both limits below.
#
# The starter calls `pair_held` before it starts an agent, `pair_count` when it has, and `pair_forget` when the person writes to one. State is st["pairs"], by
# "NAME NAME" (sorted): t the wakes of the last day as [time, who wrote], until when the pause ends, trips when it paused before.
# A pause holds only posts between the two: anybody else's post starts either of them as always, and takes the waiting posts along.
PAIR_HOUR_MAX, PAIR_DAY_MAX = 10, 30   # wakes each way; config.json pair_hour_max and pair_day_max, 0 turns that one off
AGENT_NAME = re.compile(r"[a-z][0-9a-f]{4,}")

def _now_name(st, n):
    """n, or the agent that has taken its place (st["heirs"]): a pair that goes on through heirs is still one pair."""
    heirs, seen = st.get("heirs", {}), set()
    n = str(n or "").lower()
    while n in heirs and n not in seen: seen.add(n); n = heirs[n]
    return n

def _pair(st, a, b):
    a, b = _now_name(st, a), _now_name(st, b)
    return " ".join(sorted((a, b))) if a != b and AGENT_NAME.fullmatch(a) and AGENT_NAME.fullmatch(b) else None

def pair_held(st, n, posts, now):
    """True while every post waiting for n is from an agent it is paused with."""
    pairs = st.get("pairs") or {}
    return bool(posts) and all(not p.get("continue") and (k := _pair(st, p.get("from"), n)) and now < (pairs.get(k) or {}).get("until", 0) for p in posts)

def pair_count(st, c, n, posts, now):
    """n was started with these posts. [(the other agent, wakes in all, "hour" or "day", pause end, whether it paused in the last day too)] for each pair that is paused by it."""
    out, pairs = [], st.setdefault("pairs", {})
    for k in [k for k, p in pairs.items() if not any(now - t < 86400 for t in [x[0] for x in p.get("t", [])] + p.get("trips", []) + [p.get("until", 0)])]: pairs.pop(k)
    for a in dict.fromkeys(str(p.get("from") or "").lower() for p in posts if not p.get("continue")):
        if not (k := _pair(st, a, n)): continue
        p = pairs.setdefault(k, {"t": []})
        p["t"] = [x for x in p["t"] if now - x[0] < 86400] + [[round(now), _now_name(st, a)]]
        for word, secs, most in (("hour", 3600, c.get("pair_hour_max", PAIR_HOUR_MAX)), ("day", 86400, c.get("pair_day_max", PAIR_DAY_MAX))):
            by = [w for t, w in p["t"] if now - t < secs]
            each = min(by.count(w) for w in k.split())
            if not most or each < most: continue
            trips = [t for t in p.get("trips", []) if now - t < 86400]
            p.update(t=[], trips=trips + [round(now)], until=round(now + min(86400, 3600 * 2 ** len(trips))))
            out.append((next(w for w in k.split() if w != _now_name(st, n)), len(by), word, p["until"], bool(trips))); break
    return out

def pair_forget(st, n):
    """The person wrote to n: its pairs start again from nothing, and what they held goes out."""
    n = _now_name(st, n); pairs = st.get("pairs") or {}
    for k in [k for k in pairs if n in k.split()]: pairs.pop(k)

def pair_words(a, b, wakes, word, until):
    return (f"`{a}` and `{b}` started each other {wakes} times in the last {word}, so I've paused that. What they write to each other waits until {until}. "
            "If you write to either one, they go on right away.")
