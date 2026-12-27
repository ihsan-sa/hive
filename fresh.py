#!/usr/bin/env python3
"""hive fresh: the freshness table. One row per downstream artifact with its source(s); a row fails when a source changed after the artifact did,
when a file is missing, or when a docs file is in no row (so the table cannot quietly fall behind the hive). Time of a file in ~/core is its last
commit (its mtime if uncommitted edits sit on it); outside ~/core (kb, modules, projects: the ~ repo is an auto backup) it is the mtime; a directory
is its newest file. The @closed-issues row lists notes that call a closed GitHub issue open. The keeper starts a sonnet run per stale row, in the row's thread, with brief(row): the source's diff since the artifact's date.
A source change that needs nothing in the artifact is marked with --checked, not with a note typed into the docs (7 of the docs README's 12 commits
to 2026-12-24 were such notes). The mark holds until a source's content changes again.
Usage: hive fresh [--json] [--brief]   exit 1 when any row fails
       hive fresh --checked ARTIFACT --why WHY   (what changed, and why the artifact needs nothing)"""
import hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parent))
import plainfile  # noqa: E402
H = Path(os.environ.get("HIVE_HOME", Path.home())); CORE = Path(os.environ.get("HIVE_CORE", H / "core"))

# artifact -> (sources, thread). Paths from home. kind "cmd" rows run a command; "watch" reads ui-design-watch state.
ROWS = [
    ("core/dist/orientation.md", ["core/orientation.md"], "core-docs"),
    ("kb/hive.md", ["core/orientation.md"], "core-docs"),
    ("core/docs/tutorials/09-how-it-works.md", ["core/orientation.md"], "core-docs"),
    ("core/dist/repo/CHANGELOG.md", ["@release-notes"], "core-docs"),
    ("core/docs/guide.md", ["modules/dash/web/js/core/nav.js", "modules/dash/web/js/ui/tour.js"], "ui-docs"),
    ("core/docs/README.md", ["modules/dash/web/js/core/nav.js", "modules/dash/web/js/ui/tour.js"], "ui-docs"),
    ("modules/dash/reel", ["modules/dash/web/js/core/nav.js", "modules/dash/web/js/ui/tour.js"], "ui-docs"),
    ("@docs-fresh-test", ["modules/dash/web/test/test_docs_fresh.mjs"], "ui-docs"),
    ("core/docs/install.md", ["core/dist/install.sh"], "core-docs"),
    ("@ui-design-watch", ["projects/ui-redesign/human-workflow.md"], "ui-redesign"),
    ("@closed-issues", ["projects/hive-meta/closed-issues.json"], "meta-knowledge"),
]
COVERED_DIRS = ["core/docs"]   # every .md here must be an artifact or source above
# No row for docs.hivelab.ca: dist/site/build.sh copies core/docs at each release, and release.sh runs
# dist/site/docs_release_check.py against live after deploying (a row on projects/hivelab-site went stale on
# every core/docs commit with nothing to update there; removed 24 Nov, i-log in thread improve).

def p(rel): return H / rel
def _git(*a, cwd=CORE):
    r = subprocess.run(["git", "-C", str(cwd), *a], capture_output=True, text=True); return r.stdout.strip() if r.returncode == 0 else ""
def mtime(path):
    path = Path(path)
    if path.is_dir(): return max((f.stat().st_mtime for f in path.rglob("*") if f.is_file() and "__pycache__" not in f.parts and ".git" not in f.parts), default=0)
    return path.stat().st_mtime if path.exists() else 0
def when(rel):
    """Last change of a path from home: commit time inside ~/core (mtime when dirty), else mtime. 0 = missing."""
    f = p(rel)
    if not f.exists(): return 0
    try: inner = f.resolve().relative_to(CORE.resolve())
    except ValueError: return mtime(f)
    ct = _git("log", "-1", "--format=%ct", "--", str(inner))
    if not ct or _git("status", "--porcelain", "--", str(inner)): return mtime(f)
    return float(ct)
def release_commits(since=0):
    """(time, text) of each commit since `since` with a note to publish, newest first. `Release-note: none` says there's nothing."""
    out = _git("log", *([f"--since={int(since)}"] if since else []), "--grep=^Release-note:", "--format=%ct%x00%h %s%n%b%x01")
    for c in out.split("\x01"):
        if "\x00" not in c: continue
        ct, text = c.strip().split("\x00", 1)
        if any(n and n.lower().rstrip(".") != "none" for n in re.findall(r"(?im)^Release-note:[ \t]*(.*?)[ \t]*$", text)):
            yield float(ct), text
def release_note_time(): return next((t for t, _ in release_commits()), 0)
def shown(s):
    """A source as written in a post: `@release-notes` in backticks, so a brief carrying it mentions nobody (log.jsonl unknown_mention, 2026-11-26)."""
    return f"`{s}`" if s.startswith("@") else s

def src_time(s): return release_note_time() if s == "@release-notes" else when(s)
def marks():
    """{artifact: its newest --checked mark}."""
    out = {}
    try: lines = (H / ".hive/fresh-checked.jsonl").read_text(errors="replace").splitlines()
    except OSError: return out
    for l in lines:
        try: m = json.loads(l)
        except ValueError: continue
        if isinstance(m, dict) and isinstance(m.get("sources"), dict): out[m.get("artifact")] = m
    return out
def sig(s):
    """What a mark holds a source to: a file's content (committing it unchanged is no change), else its time."""
    f = None if s.startswith("@") else p(s)
    return hashlib.sha256(f.read_bytes()).hexdigest() if f and f.is_file() else str(src_time(s))
def mark(art, why, rows=None):
    """Record that the artifact was read against its sources as they are now and needs no change. An error text, or None."""
    row = next((r for r in rows or ROWS if r[0] == art), None)
    if not row: return f"{art} is in no row; the rows are what `hive fresh` prints"
    if art.startswith("@"): return f"{art} runs its own check, so it can't be marked"
    if not why.strip(): return '--checked needs --why "what changed, and why the artifact needs nothing"'
    gone = [x for x in (art, *row[1]) if not (src_time(x) if x.startswith("@") else when(x))]
    if gone: return f"{gone[0]} is missing, so there is nothing to check"
    f = H / ".hive/fresh-checked.jsonl"; f.parent.mkdir(exist_ok=True)
    with f.open("a") as o: o.write(json.dumps({"t": round(time.time()), "artifact": art, "by": os.environ.get("HIVE_NAME", ""), "why": why.strip(), "sources": {s: sig(s) for s in row[1]}}) + "\n")
def iso(t): return time.strftime("%m-%d %H:%M", time.gmtime(t)) if t else "missing"

def diff_since(rel, t0):
    """The source's diff since the artifact's date: git inside ~/core, the backup repo of ~ elsewhere, else the note that only mtime is known."""
    f = p(rel)
    try: inner = f.resolve().relative_to(CORE.resolve())
    except ValueError:
        base = _git("rev-list", "-1", f"--before={int(t0)}", "HEAD", cwd=H)
        d = _git("diff", base, "--", rel, cwd=H) if base else ""
        return d[:6000] or f"(no history for {rel}: changed {iso(when(rel))}; read the file)"
    base = _git("rev-list", "-1", f"--before={int(t0)}", "HEAD")
    d = _git("diff", base, "--", str(inner)) if base else _git("log", "-p", "--", str(inner))
    return d[:6000] or f"(no committed diff for {rel} since {iso(t0)}; uncommitted edits? see git status)"

# A note that calls an issue or pull request open after it closed. Only plain claims count ("PR 12 open", "open PR 12", "open on #12", "Open: #12",
# "Next gap: #12"): a wider net (any "open" near a number) was 4 parts noise to 1 (K203, projects/hive-meta/find-follow-by-source.md).
# A line that starts with a date is a log entry, true when written. States come from GitHub in one query, kept for STATES_H hours.
_N = r"(?:\[?(?P<repo>[\w.-]+/)?(?P<name>[\w.-]+)? ?(?:#|(?:PR|issue|pull request) #?)(?P<n>\d{1,5})\b(?:\]\((?P<url>[^)\s]*)\))?)"
CLAIMS = [re.compile(r"\b(?:[Oo]pen|OPEN)(?! issues| PRs)(?: on|:| issue| pull request)? " + _N), re.compile(r"\b[Nn]ext gap:\**:? " + _N),
          re.compile(_N + r" (?:is |are |was )?(?:still |left )?\(?open\b(?![- ](?:drain|collector|pad|circuit|source))")]
STATES_H = 12
def open_claims(cfg):
    """[(file, line, repo, number)]: every plain claim in kb/ that an issue or PR of the config's org is open. A bare #N in a file with no repo of its own is left out."""
    out = []
    for f in sorted(p("kb").rglob("*.md")):
        rel = str(f.relative_to(H))
        if rel.startswith(tuple(cfg.get("skip", []))): continue
        own = next((r for k, r in cfg.get("files", []) if rel.startswith(k)), None)
        try: text = plainfile.read_text(f, H)
        except OSError: continue   # a link or a pipe an agent left
        for i, l in enumerate(text.splitlines(), 1):
            if re.match(r"\W*20\d\d-\d\d-\d\d", l): continue
            for m in (m for c in CLAIMS for m in c.finditer(l)):
                u = re.search(r"github\.com/([^/]+)/([^/]+)/(?:issues|pull)/(\d+)", m["url"] or "")
                org, name = (u[1], u[2]) if u else ((m["repo"] or "").rstrip("/") or cfg["org"], m["name"] or "")
                if org.lower() != cfg["org"].lower(): continue
                name = cfg.get("names", {}).get(name, name)
                repo = name if u or m["repo"] or name in cfg.get("names", {}).values() or name in dict(map(reversed, cfg.get("files", []))) else own
                if repo and (rel, i, repo, int(m["n"])) not in out: out.append((rel, i, repo, int(m["n"])))
    return out
def ask_github(cfg, want):
    """{"repo#n": "OPEN"|"CLOSED"|"MERGED"} for a set of (repo, number), in one query; {} when GitHub can't be asked."""
    by = {}
    for r, n in sorted(want): by.setdefault(r, []).append(n)
    q = " ".join(f'r{i}: repository(owner: "{cfg["org"]}", name: "{r}") {{ name ' + " ".join(f"n{n}: issueOrPullRequest(number: {n}) {{ ... on Issue {{ state }} ... on PullRequest {{ state }} }}" for n in ns) + " }" for i, (r, ns) in enumerate(by.items()))
    try:
        env = {**os.environ, "GH_TOKEN": (H / cfg["token_file"]).read_text().strip()} if cfg.get("token_file") else None
        r = subprocess.run(["gh", "api", "graphql", "-f", "query={" + q + "}"], capture_output=True, text=True, timeout=30, env=env)
        data = json.loads(r.stdout).get("data") or {}   # a number that doesn't exist fails the exit code and leaves the rest answered
    except (OSError, ValueError, subprocess.TimeoutExpired): return {}
    return {f"{list(by)[int(k[1:])]}#{a[1:]}": v["state"] for k, d in data.items() if d for a, v in d.items() if a != "name" and v and v.get("state")}
def closed_claims(cfg_rel, ask=ask_github):
    """(stale lines, how many claims have no known state). Each state is asked again after STATES_H hours, so a reopened one is seen too."""
    try: cfg = json.loads(p(cfg_rel).read_text())
    except (OSError, ValueError): return [], 0
    claims = open_claims(cfg); cf = H / ".hive/closed-issues-cache.json"; now = time.time()
    try: cache = json.loads(cf.read_text())
    except (OSError, ValueError): cache = {}
    want = {(r, n) for _, _, r, n in claims if now - cache.get(f"{r}#{n}", ["", 0])[1] > STATES_H * 3600}
    if want:
        got = ask(cfg, want)
        if got:
            cache.update({k: [v, now] for k, v in got.items()}); cf.parent.mkdir(exist_ok=True)
            tmp = cf.with_suffix(f".{os.getpid()}"); tmp.write_text(json.dumps(cache)); tmp.replace(cf)
    st = lambda r, n: cache.get(f"{r}#{n}", [""])[0]
    return [f"{f}:{i} calls {r} #{n} open, it is {st(r, n).lower()}" for f, i, r, n in claims if st(r, n) in ("CLOSED", "MERGED")], sum(not st(r, n) for _, _, r, n in claims)

def check(rows=None, coverage=True):
    out = []; marked = marks()
    for art, srcs, thread in rows or ROWS:
        row = dict(artifact=art, sources=srcs, thread=thread, ok=True, why="")
        if art == "@docs-fresh-test":
            r = subprocess.run(["node", str(p(srcs[0]))], capture_output=True, text=True, cwd=str(p("modules/dash/web")))
            row["ok"] = r.returncode == 0; row["why"] = "" if row["ok"] else "test_docs_fresh.mjs: " + " | ".join(l for l in r.stdout.splitlines() if l.startswith("FAIL"))[:300]
            out.append(row); continue
        if art == "@closed-issues":
            stale, unknown = closed_claims(srcs[0])
            row["ok"] = not stale; row["lines"] = stale
            row["why"] = f"{len(stale)} note line(s) call a closed issue open: " + "; ".join(stale[:5]) if stale else f"{unknown} claim(s) not looked up" if unknown else ""
            out.append(row); continue
        if art == "@ui-design-watch":
            try: last = json.load(open(H / ".hive/ui-design-watch.json")).get("last_run", 0)
            except (OSError, ValueError): last = 0
            row["art_t"] = last
        else:
            row["art_t"] = when(art)
            if not row["art_t"]: row.update(ok=False, why=f"artifact {art} is missing")
        m = marked.get(art) or {}
        for s in srcs:
            st = src_time(s)
            if not st: row.update(ok=False, why=row["why"] or f"source {shown(s)} is missing")
            elif row["art_t"] and st > row["art_t"] and row["ok"] and m.get("sources", {}).get(s) != sig(s):
                row.update(ok=False, why=f"source {shown(s)} changed {iso(st)}, after {art} ({iso(row['art_t'])})", stale_source=s, since=max(row["art_t"], m.get("t", 0)))
        out.append(row)
    if coverage:
        listed = {a for a, _, _ in (rows or ROWS)} | {s for _, ss, _ in (rows or ROWS) for s in ss}
        for d in COVERED_DIRS:
            for f in sorted(p(d).glob("*.md")):
                rel = str(f.relative_to(H))
                if rel not in listed:
                    out.append(dict(artifact=rel, sources=[], thread="core-docs", ok=False, why=f"{rel} is in no row of the freshness table (core/fresh.py ROWS)"))
    return out

def brief(row):
    """The keeper's brief for a stale row: names the artifact and carries the source's diff since the artifact's date."""
    if row["artifact"] == "@closed-issues":
        return ("These lines in kb/ call an issue or pull request open that has closed:\n\n" + "\n".join(row.get("lines", [])) + "\n\n"
                "For each: read the line and how the issue ended (its closing comment or PR), then correct the claim in place with the date and your name. "
                "Keep what the line records; if it was only ever true of a past day, date it. Then re-run `hive fresh` and post the row passing in this thread.")
    s = row.get("stale_source") or (row["sources"][0] if row["sources"] else "")
    t = row.get("since") or row.get("art_t") or 0
    body = diff_since(s, t) if s and not s.startswith("@") else ("commits with a Release-note: line:\n" + "\n".join(text for _, text in release_commits(t)) if s else "")
    return (f"Refresh {row['artifact']}: {row['why']}\n\nSource {shown(s)}, diff since the artifact was last changed or checked ({iso(t)}):\n\n{body}\n\n"
            f"Update the artifact to match the source change only (not a rewrite). If it needs no change, leave it alone and run "
            f"`hive fresh --checked {row['artifact']} --why \"...\"`; don't add a note to it. Then re-run `hive fresh` and post the row passing in this thread.")

def stale_count():
    try: return sum(not r["ok"] for r in check())
    except Exception: return None

def main(argv):
    if "--checked" in argv:
        arg = lambda k: next(iter(argv[argv.index(k) + 1:]), "") if k in argv else ""
        bad = mark(arg("--checked"), arg("--why"))
        print(bad or f"marked: {arg('--checked')} is ok until a source changes again"); return 2 if bad else 0
    rows = check()
    if "--json" in argv: print(json.dumps([{**r, "brief": brief(r)} if not r["ok"] else r for r in rows], indent=1))
    else:
        for r in rows: print(("ok    " if r["ok"] else "STALE ") + r["artifact"] + ("  <- " + r["why"] if r["why"] else ""))
        if "--brief" in argv:
            for r in rows:
                if not r["ok"]: print("\n--- brief for thread " + r["thread"] + " ---\n" + brief(r))
    return 1 if any(not r["ok"] for r in rows) else 0

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
