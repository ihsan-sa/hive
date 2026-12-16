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
