#!/usr/bin/env python3
"""Which computers are up and what runs on them, for the Machine page (GET /api/machines). No model. Reads only.

This computer is always listed. Others come from ~/.hive/machine-usage/feeds.json (machine_usage.py) and from machines.json beside it:
  [{"name": "server2", "running": "/path/services.tsv"},
   {"name": "laptop", "label": "The laptop", "tailnet": "its-tailscale-name", "queue": "https://github.com/ORG/REPO.git", "beat_s": 1800}]
  tailnet  the name `tailscale status` gives it: up or not comes from there
  running  a file something else rewrites about once a minute: `at<TAB>seconds`, then `system|user<TAB>unit<TAB>processor ns<TAB>memory bytes`
  queue    a git repository its job runner pulls from and pushes to: jobs/ID.json, results/ID/started.json and done.json, status/worker.json;
           a job is shown in its own "what", else in the words of a commit about it alone, else by its ID;
           its file can also say whose it is, and is then shown in that conversation too: "by" the agent that sent it, "thread" the
           conversation it is for, "project" the project's folder name, "chip" "gpu" or "cpu", what it runs on there;
           beat_s is how often an idle runner checks in

A computer is "up" when the private network says so or something from it is recent, "down" when the network says it is off or everything from it is old, and
"unknown" when nothing here can tell.
"""
import json, os, re, subprocess, sys, threading, time
from pathlib import Path

HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,40}")
JOB = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,60}")
WHOSE = {"by": NAME, "thread": re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:-]{0,100}"), "project": re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}"), "chip": re.compile(r"gpu|cpu")}   # what a job's file can say of itself
FEED_LATE, QUEUE_TTL, LOCK_OLD = 300, 90, 120
# what every Linux computer runs anyway: left out
PLUMBING = re.compile(r"^(systemd-|dbus|getty@|serial-getty@|snapd|polkit|rsyslog|cron|chrony|ssh|user@|udisks2|upower|bolt|fwupd|thermald|multipathd|ModemManager|"
                      r"wpa_supplicant|NetworkManager|networkd-dispatcher|unattended-upgrades|smartmontools|containerd|accounts-daemon|irqbalance|at-spi|gpg-agent|dirmngr|"
                      r"keyboxd|packagekit|colord|avahi|power-profiles|switcheroo|nvidia-persistenced|earlyoom|sysstat|gvfs|pipewire|wireplumber|xdg-|rtkit|tracker|gnome-|gdm|iscsid|netplan-|uuidd|open-vm|qemu-guest|lvm2|blk-avail|kmod|apparmor|ufw)")


def folder(): return HOME / ".hive/machine-usage"


def listed():
    """machines.json's rows with a usable name; a broken file is none."""
    try: f = json.loads((folder() / "machines.json").read_text())
    except (OSError, ValueError): return []
    return [x for x in f if isinstance(x, dict) and NAME.fullmatch(str(x.get("name") or ""))] if isinstance(f, list) else []


def iso(s):
    from datetime import datetime
    try: return int(datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp())
    except ValueError: return None


def tailnet():
    """{name: (online, last seen or None)} from tailscale, {} where there is none."""
    try: d = json.loads(subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, timeout=6).stdout)
    except (OSError, ValueError, subprocess.SubprocessError): return {}
    if d.get("BackendState") != "Running": return {}   # this computer is off the network: it can't tell who else is on
    out = {}
    for p in (d.get("Peer") or {}).values():
        seen = iso(p.get("LastSeen")); out[str(p.get("DNSName") or "").split(".")[0].lower()] = (bool(p.get("Online")), seen if seen and seen > 0 else None)
    return out


PREV = {}   # a services file's last two readings, for how busy each service is between them

def running(path):
    """(at, services), leaving out what every computer runs: each {"name", "cpu" in cores or None, "mem" in MB or None}, the busy ones first."""
    try: lines = [ln.split("\t") for ln in Path(path).read_text(errors="replace")[:60000].splitlines()]
    except OSError: return None
    at = next((int(c[1]) for c in lines if c[0] == "at" and len(c) == 2 and c[1].isdigit()), None)
    if not at: return None
    units = {(c[0], c[1]): (int(c[2]) if c[2].isdigit() else None, int(c[3]) if c[3].isdigit() else None) for c in lines if len(c) == 4 and c[0] in ("system", "user")}
    was, now = PREV.get(path) or (None, None)
    if not now or now[0] != at: was, now = now, (at, units); PREV[path] = (was, now)
    out = []
    for (scope, u), (cpu, mem) in units.items():
        if PLUMBING.match(u): continue
        b = was[1].get((scope, u), (None,))[0] if was and 0 < at - was[0] < 900 else None
        out.append({"name": u.removesuffix(".service"), "cpu": round((cpu - b) / 1e9 / (at - was[0]), 2) if cpu is not None and b is not None and cpu >= b else None, "mem": mem >> 20 if mem else None})
    out.sort(key=lambda s: (-(s["cpu"] or 0) if (s["cpu"] or 0) >= 0.05 else 0, -(s["mem"] or 0), s["name"]))
    return at, out


QUEUES, QLOCK = {}, threading.Lock()

def git(d, *a, t=25):
    p = subprocess.Popen(["git", "-C", str(d), *a], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    try: out, err = p.communicate(timeout=t)
    except subprocess.TimeoutExpired:   # asked to stop, git takes its lock files away; killed outright it leaves them
        p.terminate()
        try: p.communicate(timeout=5)
        except subprocess.TimeoutExpired: p.kill(); p.communicate()
        raise
    if p.returncode: raise OSError(err.strip()[:200] or "git failed")
    return out


def unlock(d):
    """Take away the lock files a git that was killed left in d, or every later fetch fails on them. No fetch here lives as long as LOCK_OLD."""
    for f in (*d.glob("*.lock"), *d.glob("refs/**/*.lock")):
        try:
            if time.time() - f.stat().st_mtime > LOCK_OLD: f.unlink()
        except OSError: pass


def read_queue(d):
    """The runner's state from the fetched repository."""
    has = lambda *p: git(d, "ls-tree", "-r", "--name-only", "q", "--", *p).splitlines()
    ids = [p[5:-5] for p in has("jobs") if p.endswith(".json") and JOB.fullmatch(p[5:-5])]
    res = set(has("results")); show = lambda p: json.loads(git(d, "show", "q:" + p))
    said = {}   # a job's own words, from the commit that queued it ("ID: what it is"); the runner's own lines are single words
    for ln in reversed(git(d, "log", "-200", "--format=%ct%x09%s", "q").splitlines()):
        at, _, s = ln.partition("\t"); j, sep, w = s.partition(": ")
        if sep and j in ids and " " in w.strip() and j not in said: said[j] = w.strip()[:120]
    for c in git(d, "log", "-200", "--diff-filter=A", "--name-only", "--format=%x00%s", "q", "--", "jobs").split("\0")[1:]:
        s, *new = [x for x in c.splitlines() if x] or [""]   # a commit that queued several jobs doesn't say which is which
        p, sep, w = s.partition(": "); w = (w if sep and " " not in p else s).strip()
        if len(new) == 1 and " " in w: said.setdefault(new[0][5:-5], w[:120])
    def tells(j):   # what it is, and whose, as far as its file says
        try: f = show(f"jobs/{j}.json")
        except (OSError, ValueError): f = None
        f = f if isinstance(f, dict) else {}; w = f.get("what")
        return {"what": " ".join(w.split())[:120] if isinstance(w, str) and w.strip() else said.get(j), **{k: f[k] if isinstance(f.get(k), str) and rx.fullmatch(f[k]) else None for k, rx in WHOSE.items()}}
    beat = None
    try: beat = iso(show("status/worker.json").get("at"))
    except (OSError, ValueError, AttributeError): pass
    row = lambda j, **k: {"id": j, **tells(j), **k}
    live, wait, ends = [], [], []
    for j in ids:
        if f"results/{j}/done.json" in res: continue
        try: live.append(row(j, since=iso(show(f"results/{j}/started.json").get("started")))) if f"results/{j}/started.json" in res else wait.append(row(j))
        except (OSError, ValueError, AttributeError): wait.append(row(j))
    for ln in git(d, "log", "-60", "--format=%ct%x09%s", "q").splitlines():   # the newest job that ended
        at, _, s = ln.partition("\t"); j, _, w = s.partition(": ")
        if f"results/{j}/done.json" in res and w and " " not in w.strip() and w != "started":
            try: x = show(f"results/{j}/done.json"); ends.append(row(j, ended=iso(x.get("ended")) or int(at), status=str(x.get("status"))[:20])); break
            except (OSError, ValueError, AttributeError): continue
    news = [x for x in (beat, *(r["since"] for r in live), *(r["ended"] for r in ends)) if x]
    return {"at": max(news) if news else None, "running": live, "queued": wait, "last": ends[0] if ends else None}


def queue(name, url):
    """read_queue of a fresh fetch, at most every QUEUE_TTL. A fetch that fails gives the last answer with "stale" set, so an outage here isn't told as one there."""
    with QLOCK:
        t, v = QUEUES.get(name, (0, None))
        if time.time() - t < QUEUE_TTL: return v
        d = folder() / "queues" / f"{name}.git"
        try:
            if not (d / "HEAD").exists(): d.mkdir(parents=True, exist_ok=True); git(d, "init", "-q", "--bare")
            unlock(d)
            # the results are hundreds of MB and only the small notes are read: without the big files a fetch takes seconds, with them it can outlast its time every time
            git(d, "fetch", "-q", "--depth=200", "--filter=blob:limit=100k", "--no-tags", "--", url, "+HEAD:refs/heads/q"); v = read_queue(d)
        except (OSError, ValueError, subprocess.SubprocessError) as e:
            print(f"machines: {name}: {type(e).__name__}: {str(e)[:160]}", file=sys.stderr, flush=True); v = {**v, "stale": True} if v else {"at": None, "stale": True}
        QUEUES[name] = (time.time(), v); return v


def limited(v):
    """The view for a caller without full rights: which computers are up, not what their jobs and services are called, nor which project a job is for."""
    cut = lambda r: r and {**{k: v for k, v in r.items() if k != "project"}, "id": "a job", "what": None}
    return {"machines": [{**{k: x for k, x in m.items() if k != "services"}, **({"jobs": {**j, "last": cut(j.get("last")), **{k: [cut(r) for r in j.get(k) or []] for k in ("running", "queued")}}} if (j := m.get("jobs")) else {})} for m in v["machines"]]}


def view(usage, now=None):
    """What /api/machines serves. `usage` is the machine_usage module: its feeds are computers too, and its newest row is an answer from one."""
    now = now or time.time(); more = {x["name"]: x for x in listed()}; here = usage.here(); feeds = usage.feeds()
    names = [here, *[n for n in feeds], *[n for n in more if n != here and n not in feeds]]
    net = tailnet() if any(x.get("tailnet") for x in more.values()) else {}; out = []
    for n in names:
        x = more.get(n, {}); m = {"name": n, "label": str(x.get("label") or n)[:60], "here": n == here, "always": n == here or n in feeds}   # always: one that sends readings is meant to stay on
        if n == here: out.append({**m, "state": "up", "seen": int(now)}); continue
        seen, fresh = [], False
        if n in feeds:
            s = usage.snapshot(feeds[n])
            if s: seen.append(s[0]); fresh |= now - s[0] < FEED_LATE
        if x.get("running") and (r := running(str(x["running"]))):
            seen.append(r[0]); fresh |= now - r[0] < FEED_LATE
            if now - r[0] < FEED_LATE: m["services"] = r[1]   # an old list isn't what runs there now
        if x.get("queue"):
            q = queue(n, str(x["queue"])); late = 2 * float(x.get("beat_s") or 1800)
            if q.get("at"): seen.append(q["at"]); fresh |= now - q["at"] < late
            # a runner is silent while it works on a job, so only an idle one can be late
            m["jobs"] = {**q, "late": bool(q.get("at")) and not q.get("running") and not q.get("stale") and now - q["at"] >= late}
        on = net.get(str(x.get("tailnet") or "").lower())
        if on and on[1] and not on[0]: seen.append(on[1])
        m["seen"] = int(now) if on and on[0] else max(seen) if seen else None
        m["state"] = "up" if on and on[0] else "down" if on else "up" if fresh else "down" if seen and not (m.get("jobs") or {}).get("stale") else "unknown"
        out.append(m)
    return {"machines": out}
