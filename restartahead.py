#!/usr/bin/env python3
"""restartahead: when a restart of the machine is scheduled within a day, tell an agent that has just started a job which may still be
running then. Once a run. After a restart remind.py's lost_jobs names the jobs it cut off; this says it while the agent can still plan for it.

A scheduled restart is read from systemd, so nobody keeps a list: `shutdown -r 10:00` leaves /run/systemd/shutdown/scheduled, and a system
timer with "reboot" in its name (rootwarden's are called that) counts too. A job whose own `timeout` ends half an hour before is left alone.
RESTART_AHEAD_SEEN moves the marks for a test."""
import datetime as dt, json, os, re, subprocess, time
from pathlib import Path

SEEN = Path(os.environ.get("RESTART_AHEAD_SEEN") or Path.home() / ".hive/state/restart-ahead-noted")
SCHEDULED = Path("/run/systemd/shutdown/scheduled")
AHEAD_S, SPARE_S = 86400, 1800
# only where a command can stand: "a heavy board" in a post or a script's text is no job
START = r"(?:^|[\n;&|({]|\b(?:then|do|else|nohup|setsid|exec|time|env)\s|\btimeout\s+[\d.]+[smhd]?\s|\s\w+=\S*\s)\s*(?:\w+=\S*\s+)*"
JOB = re.compile(START + r"(?:heavy(?!\s+(?:--(?:quick|cancel|status|line|list|help)|status|-h)\b)\s+[\w./$\"'~-]|systemd-run\s(?![^\n;|]*--scope))")
HEREDOC = re.compile(r"<<-?\s*(['\"]?)(\w+)\1([^\n]*)\n.*?(?:\n\s*\2(?=\n|$)|$)", re.S)
LIMIT = re.compile(r"(?:\bRuntimeMaxSec=|\btimeout\s+(?:-[ks]\s+\S+\s+|-\S+\s+)*)(\d+(?:\.\d+)?)([smhd]?)\b")

def restart_at(run=subprocess.run, scheduled=None, now=None):
    """Epoch of the next scheduled restart, or None."""
    now, found = now or time.time(), []
    try:
        s = dict(l.split("=", 1) for l in (scheduled or SCHEDULED).read_text().splitlines() if "=" in l)
        if s.get("MODE") in ("reboot", "poweroff", "halt", "kexec"): found.append(int(s["USEC"]) / 1e6)
    except (OSError, ValueError, KeyError): pass
    try:
        out = run(["systemctl", "list-timers", "--output=json", "*reboot*"], capture_output=True, text=True, timeout=5).stdout
        found += [t["next"] / 1e6 for t in json.loads(out or "[]") if t.get("next")]
    except (OSError, ValueError, TypeError, subprocess.SubprocessError): pass
    return min((t for t in found if t > now), default=None)

def longest(cmd):
    """Seconds of the longest `timeout` in the command; None without one."""
    return max((float(n) * {"m": 60, "h": 3600, "d": 86400}.get(u, 1) for n, u in LIMIT.findall(cmd)), default=None)

def note(name, at, payload, when=restart_at, now=None):
    if payload.get("tool_name") != "Bash" or not name: return ""
    cmd = str((payload.get("tool_input") or {}).get("command") or "")
    cmd = HEREDOC.sub(r"\3\n", cmd)
    if not JOB.search(cmd): return ""
    mark = SEEN / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(at))}"
    if mark.exists(): return ""
    now = now or time.time(); t = when()
    if not t or not 0 < t - now <= AHEAD_S: return ""
    lim = longest(cmd)
    if lim is not None and now + lim + SPARE_S < t: return ""
    mark.parent.mkdir(parents=True, exist_ok=True); mark.touch()
    h = (t - now) / 3600; left = f"{h:.0f} h" if h >= 2 else f"{h * 60:.0f} min"
    return (f"This machine is scheduled to restart at {dt.datetime.fromtimestamp(t, dt.timezone.utc):%Y-%m-%dT%H:%MZ}, in {left}. A job still running "
            "or waiting in the queue then is cut off. If this one may take that long, have it save results as it goes and skip what is done "
            "when it starts again, or start it after the restart. If it ends well before, carry on; no need to reply.")
