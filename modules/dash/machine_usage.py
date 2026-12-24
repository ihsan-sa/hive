#!/usr/bin/env python3
"""How busy each computer has been: one row a minute, kept 35 days, for the graphs on the Machine page. No model, no network.

Rows live in ~/.hive/machine-usage/NAME.tsv: at, cpu %, memory used and total (MB), disk used and total (MB), graphics card %, its memory used and total (MB);
"-" is a figure this computer doesn't have. dash.py runs record() in a thread. Only one server writes at a time (a lock), so a second dash on the same home only reads.

Another computer joins through ~/.hive/machine-usage/feeds.json, {"name": "/path/to/snapshot.tsv"}: a file something else rewrites about once a minute with
`key<TAB>digits` lines (at, cpu_total, cpu_idle, MemTotal_kb, MemAvailable_kb, disk_used_kb, disk_size_kb, gpu_pct, gpu_used_mb, gpu_total_mb). This only reads it.

  machine_usage.py backfill NAME FILE...   put sysstat history before the first row: FILE holds `sadf -U -d saDD -- -u` and `-- -r` output, in any order
"""
import fcntl, json, os, re, shutil, socket, sys, time
from pathlib import Path

HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
KEEP_S, EVERY_S = 35 * 86400, 60
COLS = ("cpu", "mem", "mem_total", "disk", "disk_total", "gpu", "gmem", "gmem_total")
RANGES = {"hour": (60, 60), "day": (600, 144), "week": (3600, 168)}   # step in seconds, points
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,40}")


def folder(): return HOME / ".hive/machine-usage"


def here(): return re.sub(r"[^A-Za-z0-9._-]", "-", socket.gethostname().split(".")[0]) or "computer"


def feeds():
    try: f = json.loads((folder() / "feeds.json").read_text())
    except (OSError, ValueError): return {}
    return {k: str(v) for k, v in f.items() if NAME.fullmatch(k) and k != here()} if isinstance(f, dict) else {}


def line(at, r): return "\t".join([str(int(at)), *("-" if r.get(c) is None else f"{r[c]:.1f}" if c in ("cpu", "gpu") else str(int(r[c])) for c in COLS)]) + "\n"


def rows(name, since=0):
    """[(at, {col: number or None})], oldest first, from `since` on. A broken line is skipped."""
    out = []
    try:
        with open(folder() / f"{name}.tsv", "rb") as f:
            if since:   # a row is under 90 bytes: start near the asked time, not at the top of a month
                f.seek(0, 2); f.seek(max(0, f.tell() - int((time.time() - since) / EVERY_S * 90) - 4096))
                if f.tell(): f.readline()
            text = f.read().decode(errors="replace")
    except OSError: return out
    for ln in text.splitlines():
        c = ln.split("\t")
        try: at, v = int(c[0]), [None if x == "-" else float(x) for x in c[1:]]
        except ValueError: continue
        if at >= since and len(v) == len(COLS): out.append((at, dict(zip(COLS, v))))
    return out


def cpu_pct(a, b):
    """Busy % between two (total, idle) counter readings; None on the first, or after a restart put the counters back."""
    if not a or not b or b[0] <= a[0] or b[1] < a[1]: return None
    return max(0.0, min(100.0, 100 * (1 - (b[1] - a[1]) / (b[0] - a[0]))))


def local(gpus=()):
    """This computer now: (its cpu counters, the other figures)."""
    c = [int(x) for x in Path("/proc/stat").read_text().split("\n", 1)[0].split()[1:9]]
    m = {ln.split(":")[0]: int(ln.split()[1]) // 1024 for ln in Path("/proc/meminfo").read_text().splitlines() if ln.startswith(("MemTotal:", "MemAvailable:"))}
    r = {"mem": m["MemTotal"] - m["MemAvailable"], "mem_total": m["MemTotal"]}
    try: u = shutil.disk_usage(HOME); r.update(disk=u.used >> 20, disk_total=u.total >> 20)
    except OSError: pass
    if gpus: r.update(gpu=sum(g["util"] for g in gpus) / len(gpus), gmem=sum(g["mem"] for g in gpus), gmem_total=sum(g["total"] for g in gpus))
    return (sum(c), c[3] + c[4]), r


def snapshot(path):
    """Another computer's file: (at, its cpu counters or None, the other figures), or None when it can't be read or holds no reading."""
    try: v = {k: int(x) for k, x in (ln.split("\t") for ln in Path(path).read_text()[:4000].splitlines()) if x.isdigit()}
    except (OSError, ValueError): return None
    if "at" not in v or not {"MemTotal_kb", "cpu_total"} & set(v): return None
    r = {}
    if "MemTotal_kb" in v and "MemAvailable_kb" in v: r.update(mem=(v["MemTotal_kb"] - v["MemAvailable_kb"]) >> 10, mem_total=v["MemTotal_kb"] >> 10)
    if v.get("disk_size_kb") and "disk_used_kb" in v: r.update(disk=v["disk_used_kb"] >> 10, disk_total=v["disk_size_kb"] >> 10)
    if "gpu_pct" in v: r.update(gpu=v["gpu_pct"], gmem=v.get("gpu_used_mb"), gmem_total=v.get("gpu_total_mb"))
    return v["at"], ((v["cpu_total"], v["cpu_idle"]) if "cpu_total" in v and "cpu_idle" in v else None), r


def trim(name):
    """Drop rows past KEEP_S, by writing a new file and swapping it in."""
    p = folder() / f"{name}.tsv"; keep = rows(name, int(time.time()) - KEEP_S)
    if keep: write(p, keep)


def write(p, rs):
    t = p.with_name(p.name + ".new"); t.write_text("".join(line(at, r) for at, r in rs)); os.replace(t, p)


def record(gpus=lambda: [], stop=None):
    """Write a row a minute for this computer and each feed, for as long as the process lives. `gpus` is dash.py's cached card reading; it is asked
    every 15 s, because a card's own average covers only about the last 14 s."""
    d = folder(); d.mkdir(parents=True, exist_ok=True)
    lock = open(d / ".lock", "a")
    while not (stop and stop.is_set()):
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB); break
        except OSError: time.sleep(20)   # another server on this home is writing
    prev, last, trimmed = {}, {}, 0
    while not (stop and stop.is_set()):
        t0, seen = time.time(), []
        try:
            if t0 - trimmed > 86400:
                for f in d.glob("*.tsv"): trim(f.stem)
                trimmed = t0
            if not prev.get(here()): prev[here()] = local()[0]
            while time.time() < t0 + EVERY_S - 1 and not (stop and stop.is_set()):
                seen.append(gpus()); time.sleep(min(15, max(0.1, t0 + EVERY_S - time.time())))
            now, r = local(seen[-1] if seen else [])
            if r.get("gpu") is not None: r["gpu"] = sum(sum(g["util"] for g in s) / len(s) for s in seen if s) / len([s for s in seen if s])
            r["cpu"] = cpu_pct(prev[here()], now); prev[here()] = now
            with open(d / f"{here()}.tsv", "a") as f: f.write(line(time.time(), r))
            for name, path in feeds().items():
                s = snapshot(path)
                if not s or s[0] == last.get(name): continue   # nothing new from it: its graph shows a gap, not a flat line
                fresh = s[0] - last.get(name, 0) < 600
                s[2]["cpu"] = cpu_pct(prev.get(name), s[1]) if fresh else None
                prev[name], last[name] = s[1], s[0]
                with open(d / f"{name}.tsv", "a") as f: f.write(line(s[0], s[2]))
        except Exception as e:   # a full disk or a file mid-swap: say so and carry on next minute
            print(f"machine usage: {type(e).__name__}: {e}", file=sys.stderr, flush=True); time.sleep(5)


def pct(r, a, b): return None if r[a] is None or not r[b] else min(100.0, 100 * r[a] / r[b])


def series(rs, step, n, now):
    """The rows as n buckets of `step` seconds ending at now's: each figure's mean, in %. A bucket nobody wrote in stays None (drawn as a gap), except one lone
    miss between two readings and the newest one or two, which only fell just outside their bucket."""
    t0 = (int(now) // step + 1 - n) * step; got = {k: [[] for _ in range(n)] for k in ("cpu", "mem", "disk", "gpu")}
    for at, r in rs:
        i = (at - t0) // step
        if 0 <= i < n:
            for k, v in (("cpu", r["cpu"]), ("mem", pct(r, "mem", "mem_total")), ("disk", pct(r, "disk", "disk_total")), ("gpu", r["gpu"])):
                if v is not None: got[k][i].append(v)
    out = {}
    for k, bs in got.items():
        v = [round(sum(b) / len(b), 1) if b else None for b in bs]
        for i in range(1, n - 1):
            if v[i] is None and v[i - 1] is not None and v[i + 1] is not None and bs[i - 1]: v[i] = v[i - 1]
        for i in range(n - max(1, 150 // step), n):
            if i > 0 and v[i] is None: v[i] = v[i - 1]
        out[k] = v if any(x is not None for x in v) else None
    return t0, out


def view(span="day", now=None):
    """What /api/machine-usage serves: each computer's newest reading and its lines over the span."""
    span = span if span in RANGES else "day"; step, n = RANGES[span]; now = now or time.time(); out = []
    for name in [here(), *feeds()]:
        rs = rows(name, int(now) - step * (n + 1))
        t0, s = series(rs, step, n, now)
        at, r = rs[-1] if rs else (None, None)
        out.append({"name": name, "here": name == here(), "at": at, "now": r, "start": t0, "series": s})
    return {"span": span, "step": step, "machines": out}


def sadf(text):
    """`sadf -U -d` output, CPU and memory reports in any order, as rows."""
    by, head = {}, []
    for ln in text.splitlines():
        if ln.startswith("#"): head = ln.lstrip("# ").split(";"); continue
        c = ln.split(";")
        if len(c) != len(head): continue   # a restart marker, or a cut line
        v = dict(zip(head, c))
        try:
            r = by.setdefault(int(v["timestamp"]), {})
            if "%idle" in v and v.get("CPU", "-1") == "-1": r["cpu"] = max(0.0, 100 - float(v["%idle"]) - float(v["%iowait"]))
            elif "kbavail" in v and float(v["%memused"]) > 0:
                total = float(v["kbmemused"]) * 100 / float(v["%memused"]); r.update(mem=(total - float(v["kbavail"])) / 1024, mem_total=total / 1024)
        except (KeyError, ValueError): continue
    return [(at, {**dict.fromkeys(COLS), **r}) for at, r in sorted(by.items()) if r]


def backfill(name, files):
    if not NAME.fullmatch(name): sys.exit("machine_usage: that isn't a computer's name")
    have = rows(name); first = have[0][0] if have else time.time()
    old = [x for x in sadf("\n".join(Path(f).read_text(errors="replace") for f in files)) if time.time() - KEEP_S < x[0] < first - EVERY_S]
    folder().mkdir(parents=True, exist_ok=True); p = folder() / f"{name}.tsv"
    now = rows(name)   # again: a row may have landed while the files were read
    write(p, old + now); return len(old)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) > 2 and a[0] == "backfill": print(f"{backfill(a[1], a[2:])} rows added to {a[1]}")
    else: sys.exit(__doc__)
