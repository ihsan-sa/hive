#!/usr/bin/env python3
"""srcfresh: is a project checkout a fresh copy of what its remote holds? An agent told "read projects/X, it is the source of
truth" reads whatever branch that checkout happens to sit on. When X sits on an old side branch, the agent teaches an old
design and nothing says so (a live tutoring chat quoted a divider replaced weeks before, from a checkout 54 commits behind
its remote's main branch). This finds such checkouts, keeps read-only worktrees of a remote's default branch fresh for
agents to read instead, and warns when a brief names a stale checkout.

  srcfresh.py audit [--fetch] [--json]      every git checkout under ~/projects: branch, default branch, behind/ahead
  srcfresh.py check PATH... [--fetch]       the same for named paths; exit 1 when one is behind
  srcfresh.py scan [--json] < TEXT          the stale checkouts a brief names, with the fresh copy to read instead
  srcfresh.py ensure REPO PATH [--remote R] [--branch B]   make PATH a read-only worktree of REPO at R/B and register it
  srcfresh.py refresh [--dry]               fetch each registered repo; reset its fresh worktree (only with refresh_on)

Registry and switch: ~/.config/hive/srcfresh.json {"refresh_on": false, "worktrees": [{"repo", "path", "remote", "branch"}],
"canonical": {"projects/X": "remote/branch"}, "fetch_origins": false}. Paths are from home. With fetch_origins on, refresh also
fetches every other GitHub repo that is the origin of a project, or that its main branch follows, so what was merged there is known here; it moves no files. refresh resets only worktrees this tool made (it leaves
a srcfresh-owned mark in the worktree's git dir), and only while refresh_on is true: core's timers run the working tree."""
import json, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent))   # the timer runs this with -I, which leaves the script's folder out
import sandbox  # noqa: E402

H = Path(os.environ.get("HIVE_HOME", Path.home()))
CONF = H / ".config/hive/srcfresh.json"
STATE = H / ".local/state/hive/srcfresh.json"
MARK = "srcfresh-owned"
# A project path as briefs write it: projects/NAME, ~/projects/NAME or the full path. NAME is the checkout (first part only).
PATH_RE = re.compile(r"(?:(?<=\s)|(?<=^)|(?<=[`'\"(\[]))(?:~/|" + re.escape(str(H)) + r"/)?projects/([A-Za-z0-9_.+-]+[A-Za-z0-9_+-])", re.M)


GIT_TIMEOUT = 5   # short: callers sit in hive post and the starter; kb.py's walk raises it for itself


def git(cwd, *a, timeout=None):
    """stdout of a git command, or None on any failure (never raises: callers sit in hive post and the starter). Agents write these checkouts, so
    with the sandbox on it runs in a read-only box with no network (sandbox.git): there a fetch, a checkout or a worktree add fails.
    A repo that asks for signatures would put the checker's own words in front of every date read here."""
    try:
        r = sandbox.git(["-C", cwd, "-c", "log.showSignature=false"], *a, timeout=timeout or GIT_TIMEOUT, env={"GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0"})
        return r.stdout.strip() if r.returncode == 0 else None
    except Exception: return None


def boxed():
    """The sandbox is on: outside a box git() reads and nothing more, and an agent's box can't see the registry, so no fresh copy is made or moved."""
    return sandbox.on()


def conf():
    try: c = json.loads(CONF.read_text())
    except (OSError, ValueError): c = {}
    return c if isinstance(c, dict) else {}


def rel(p):
    p = Path(p)
    try: return str(p.resolve().relative_to(H.resolve()))
    except ValueError: return str(p)


def checkout_root(path):
    """The top of the git checkout that PATH is, or None when PATH is not its own checkout (a plain folder in the home
    backup repo is not a project checkout)."""
    p = H / path if not str(path).startswith("/") else Path(path)
    if not p.exists(): return None
    top = git(p if p.is_dir() else p.parent, "rev-parse", "--show-toplevel")
    if not top or Path(top).resolve() == H.resolve(): return None
    return Path(top)


def default_ref(top, c=None):
    """The remote default branch this checkout should match, as 'remote/branch': the canonical one in the config, else the
    newest remote HEAD (a fork's main and the org's main: whichever moved last is what the team builds on)."""
    c = conf() if c is None else c
    canon = (c.get("canonical") or {}).get(rel(top))
    if canon: return canon
    w = fresh_entry(top, c) if c.get("worktrees") else None   # a copy of a repo with a fresh worktree answers to its branch
    if w:
        ref = f"{w['remote']}/{w['branch']}"
        if git(top, "rev-parse", "--verify", "-q", f"refs/remotes/{ref}"): return ref
        url = norm_url(git(H / w["path"], "remote", "get-url", w["remote"]) or "")
        for line in (git(top, "remote", "-v") or "").splitlines():   # a clone that names the same remote differently
            n, u = (line.split() + ["", ""])[:2]
            if url and norm_url(u) == url and git(top, "rev-parse", "--verify", "-q", f"refs/remotes/{n}/{w['branch']}"): return f"{n}/{w['branch']}"
    best = None
    for r in (git(top, "remote") or "").split():
        ref = git(top, "symbolic-ref", "--short", f"refs/remotes/{r}/HEAD")
        if not ref:
            ref = next((f"{r}/{b}" for b in ("main", "master") if git(top, "rev-parse", "--verify", "-q", f"refs/remotes/{r}/{b}")), None)
        if not ref: continue
        t = int(git(top, "log", "-1", "--format=%ct", ref) or 0)
        if best is None or t > best[0]: best = (t, ref)
    return best[1] if best else None


def fetch(top, remote=None, timeout=120):
    return git(top, "fetch", "--quiet", remote or "--all", timeout=timeout) is not None


def status(path, c=None, do_fetch=False):
    """One checkout's state: {path, top, head, branch, default, behind, ahead, on_default, fetched, stale, fresh}.
    None when PATH is not a git checkout of its own. stale: HEAD lacks commits the default branch has."""
    top = checkout_root(path)
    if not top: return None
    c = conf() if c is None else c
    fetched = fetch(top) if do_fetch else None
    d = default_ref(top, c)
    branch = git(top, "symbolic-ref", "--short", "-q", "HEAD")
    head = git(top, "rev-parse", "--short", "HEAD")
    s = {"path": rel(top), "head": head, "branch": branch, "default": d, "behind": None, "ahead": None}
    if d:
        lr = git(top, "rev-list", "--left-right", "--count", f"HEAD...{d}")
        if lr: s["ahead"], s["behind"] = map(int, lr.split())
        s["default_date"] = (git(top, "log", "-1", "--format=%cs", d) or "")
        s["head_date"] = (git(top, "log", "-1", "--format=%cs", "HEAD") or "")
    try: s["fetched"] = int((common_dir(top) / "FETCH_HEAD").stat().st_mtime)
    except (OSError, TypeError): s["fetched"] = None
    s["on_default"] = bool(d and branch and d.split("/", 1)[1] == branch and not s["ahead"])
    s["stale"] = bool(s["behind"])
    if fetched is False: s["not_fetched"] = True   # asked for and it failed: BEHIND is only as of the last fetch
    s["fresh"] = fresh_for(top, c, d)
    s["is_fresh"] = any((H / w.get("path", "")).resolve() == Path(top).resolve() for w in c.get("worktrees") or [])
    return s


def common_dir(top):
    gd = git(top, "rev-parse", "--git-common-dir")
    if not gd: return None
    p = Path(gd)
    return (Path(top) / p).resolve() if not p.is_absolute() else p.resolve()


def norm_url(u):
    """A remote URL as host/owner/name, so https and ssh forms of one repository compare equal."""
    u = re.sub(r"\.git/?$", "", u.strip()).lower()
    u = re.sub(r"^[a-z+]+://(?:[^@/]+@)?", "", u)
    return re.sub(r"^[^@/]+@([^:/]+):", r"\1/", u)


def urls(top):
    """The normalised URLs of TOP's remotes."""
    return {norm_url(l.split()[1]) for l in (git(top, "remote", "-v") or "").splitlines() if len(l.split()) >= 2}


def same_repo(top, w):
    """Is TOP a copy of the repository the fresh-worktree entry W tracks: one git dir (a worktree of it), or a separate
    clone with a remote at the URL of the remote W follows. Another remote they happen to share (a fork, a template
    upstream) does not count (review in src-fresh-review)."""
    wt = H / w["path"]
    cd = common_dir(top)
    if cd and cd == common_dir(wt): return True
    u = norm_url(git(wt, "remote", "get-url", w.get("remote", "origin")) or "")
    return bool(u) and u in urls(top)


def fresh_entry(top, c=None):
    """The registered fresh worktree entry for the repository TOP is a copy of, or None (also None for the fresh copy)."""
    c = conf() if c is None else c
    ws = [w for w in c.get("worktrees") or [] if (H / w.get("path", "")).exists()]
    if not ws or any((H / w["path"]).resolve() == Path(top).resolve() for w in ws): return None
    return next((w for w in ws if same_repo(top, w)), None)


def behind(w, top, ref):
    """The fresh copy W lacks commits TOP has seen on REF. While nothing refreshes the copies (the sandbox is on) they fall behind."""
    tip = git(top, "rev-parse", "--verify", "-q", f"refs/remotes/{ref}")
    return bool(tip) and git(H / w["path"], "rev-list", "--count", f"HEAD..{tip}") != "0"


def fresh_for(top, c=None, ref=None):
    """The registered fresh worktree of the same repository as TOP (path from home), or None. With the sandbox on, only one that holds all TOP
    has seen of REF."""
    w = fresh_entry(top, c)
    return w["path"] if w and not (ref and boxed() and behind(w, top, ref)) else None


def say(s):
    """One line about a stale checkout, for a brief's writer or reader."""
    where = f"branch {s['branch']}" if s["branch"] else f"a detached HEAD ({s['head']})"
    line = (f"{s['path']} is a checkout on {where} ({s.get('head_date', '')}), {s['behind']} commits behind {s['default']} "
            f"({s.get('default_date', '')}): its files are not the current design.")
    if s.get("fresh"): line += f" Read {s['fresh']} instead (a read-only copy of {s['default']}, {'as of its last fetch' if boxed() else 'refreshed by a timer'})."
    else: line += f" Read the default branch with `git -C ~/{s['path']} show {s['default']}:FILE`" + ("." if boxed() else f", or make a fresh copy: `python3 ~/core/srcfresh.py ensure {s['path']} PATH`.")
    return line


# Words that make a named checkout a source to read or answer from, not just where someone works. Bare "read", "current"
# and "latest" are left out: "read the diff above" or "projects/X is current" in a work post are not a brief's source
# (review in src-fresh-review). "read only" stays: the brief behind pll-stale-source said "projects/ece298a-pll (read only, never edit)".
SOURCE_WORDS = re.compile(r"source of truth|ground truth|\b(?:read[- ]only|reads? (?:from|it)|read (?:its|the (?:repo|design|spec|docs?|code|source|files?))|"
                          r"answer\w* (?:from|out of)|for reference|as (?:the |a )?reference|canonical|up[- ]to[- ]date|authoritative|"
                          r"design doc\w*|spec(?:ification)?|look (?:it )?up|consult|quote from|cite)\b", re.I)
MIN_BEHIND = 5   # the warning's floor: a checkout a commit or two behind is close enough to answer from ("min_behind" in the config)


def named(text, sourced=False):
    """Project checkouts a text names, in order, each once (paths from home). SOURCED: only those named as something to
    read or answer from (a SOURCE_WORDS phrase within about a sentence of the path), so a post about one's own work
    branch is not flagged."""
    out, text = [], text or ""
    for m in PATH_RE.finditer(text):
        p = f"projects/{m.group(1)}"
        if sourced and not SOURCE_WORDS.search(text[max(0, m.start() - 160): m.end() + 160]): continue
        if p not in out: out.append(p)
    return out


def scan(text, c=None):
    """Statuses of the stale checkouts TEXT names (no fetch: cheap enough to run inside hive post or a starter)."""
    c = conf() if c is None else c
    out, seen = [], set()
    for p in named(text)[:12]:
        s = status(p, c)
        if s and s["stale"] and s["path"] not in seen:
            seen.add(s["path"]); out.append(s)
    return out


def note(text, budget=4.0, sourced=True):
    """The warning for a brief that names stale checkouts as a source to read, or None. Bounded in time; never raises.
    Off with "warn": false in the config."""
    t0 = time.time()
    try:
        c = conf()
        if c.get("warn") is False: return None
        lines, floor = [], int(c.get("min_behind", MIN_BEHIND))
        for p in named(text, sourced)[:12]:
            if time.time() - t0 > budget: break
            s = status(p, c)
            if s and s["stale"] and (s["behind"] or 0) >= floor: lines.append(say(s))
        return ("Source check: " + " ".join(dict.fromkeys(lines))) if lines else None
    except Exception: return None


# --- fresh worktrees -------------------------------------------------------------------------------------------------

def _chmod_tree(root, write):
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x != ".git"]
        for n in [d] + [os.path.join(d, f) for f in files]:
            try:
                if os.path.islink(n): continue
                m = os.stat(n).st_mode
                os.chmod(n, (m | 0o200) if write else (m & ~0o222))
            except OSError: pass


def owned(wt):
    gd = git(wt, "rev-parse", "--absolute-git-dir")
    return bool(gd and Path(gd, MARK).exists())


def ensure(repo, path, remote=None, branch=None):
    """Make PATH a detached, read-only worktree of REPO at REMOTE/BRANCH and register it. Adds a worktree; changes no
    branch and no tracked file of REPO."""
    top = checkout_root(repo)
    if not top: sys.exit(f"srcfresh: {repo} is not a git checkout")
    if boxed(): sys.exit("srcfresh: the sandbox is on, and with it no fresh copy can be kept up to date: no worktree made")
    ref = f"{remote}/{branch}" if remote and branch else default_ref(top)
    if not ref: sys.exit(f"srcfresh: no remote default branch for {repo}; give --remote and --branch")
    remote, branch = ref.split("/", 1)
    fetch(top, remote)
    wt = H / path
    if wt.exists():
        if not owned(wt): sys.exit(f"srcfresh: {path} exists and is not a fresh worktree this tool made; pick another path")
    else:
        if git(top, "worktree", "add", "--detach", str(wt), f"refs/remotes/{ref}", timeout=300) is None: sys.exit(f"srcfresh: git worktree add failed for {path}")
        gd = git(wt, "rev-parse", "--absolute-git-dir")
        if not gd: sys.exit(f"srcfresh: {path} was added but its git dir cannot be read; not marking it")
        Path(gd, MARK).write_text(json.dumps({"repo": rel(top), "ref": ref, "made": int(time.time())}) + "\n")
        _chmod_tree(wt, write=False)
    c = conf()
    ws = [w for w in c.get("worktrees") or [] if w.get("path") != path]
    ws.append({"repo": rel(top), "path": path, "remote": remote, "branch": branch})
    c["worktrees"] = ws
    c.setdefault("refresh_on", False)
    CONF.parent.mkdir(parents=True, exist_ok=True)
    CONF.write_text(json.dumps(c, indent=1) + "\n")
    print(f"{path}: read-only worktree of {rel(top)} at {ref} ({git(wt, 'rev-parse', '--short', 'HEAD')})")


EVERY = 25 * 60   # the timer comes by every 15 minutes, so each origin is fetched on every second round


def origins():
    """{GitHub repo: (the clone under ~/projects to fetch it in, the remote's name there)}: each clone's origin, and the remote its main branch follows
    when that is another one, since its merges come in there. Their settings are read as text: ~/projects holds hundreds of worktrees, and those
    share the .git of a clone that is listed too. Of several clones, the one named like the repo, else the shortest name."""
    out = {}
    for d in sorted((H / "projects").glob("*/.git/config"), key=lambda p: (len(p.parts[-3]), p.parts[-3])):
        try: text = d.read_text(errors="replace")
        except OSError: continue
        def said(section, key): m = re.search(rf'^\[{section}\]\n(?:[ \t].*\n)*?[ \t]+{key} *= *(\S+)', text, re.M); return m[1] if m else ""
        for name in dict.fromkeys(("origin", said('branch "main"', "remote") or said('branch "master"', "remote"))):
            u = norm_url(said(f'remote "{name}"', "url")) if re.fullmatch(r"\w[\w-]*", name) else ""
            if u.startswith("github.com/") and (u not in out or d.parts[-3].lower() == u.rsplit("/", 1)[-1]): out[u] = d.parent.parent, name
    return out


def refused(url):
    """Is it on a list of GitHub orgs this computer may not touch? A list that can't be read, or a check that fails, counts as yes."""
    import cloud
    for f in cloud.DENY:
        try: f.open().close()
        except (FileNotFoundError, NotADirectoryError): continue
        except OSError: return True
        try: r = subprocess.run([str(Path(__file__).resolve().parent / "bin/cc-github-deny"), "check", "https://" + url], env={**os.environ, "CC_GITHUB_DENY": str(f)}, capture_output=True, timeout=20)
        except (OSError, subprocess.SubprocessError): return True
        if r.returncode: return True
    return False


def fetch_origins(was, done=(), dry=False):
    """Fetch the origins that are due: {repo: {in, checked, fetch_ok}}. Only what git knows of the remote changes, no branch and no file. DONE: fetched
    in this round already. One that fails is said, and tried again at its next turn."""
    now = int(time.time()); all_ = origins(); st = {u: v for u, v in was.items() if u in all_}
    for u in done:
        if u in all_: st[u] = {"in": rel(all_[u][0]), "checked": now, "fetch_ok": True}
    due = [u for u in all_ if now - st.get(u, {}).get("checked", 0) >= EVERY and not refused(u)]
    if dry: print("\n".join(f"would fetch {u} in {rel(all_[u][0])}" for u in due)); return was
    def one(u): return u, git(all_[u][0], "-c", "gc.auto=0", "fetch", "--quiet", "--no-recurse-submodules", all_[u][1], timeout=120) is not None
    with ThreadPoolExecutor(4) as ex:
        for u, ok in ex.map(one, due):
            st[u] = {"in": rel(all_[u][0]), "checked": now, "fetch_ok": ok}
            if not ok: print(f"{u}: could not be fetched in {rel(all_[u][0])}", file=sys.stderr)
    return st


def refresh(dry=False):
    """Fetch each registered repo, then move its fresh worktree to the remote branch tip. The reset and clean run only on a
    worktree this tool made, and only while refresh_on is true (otherwise it says what it would do)."""
    c = conf(); on = bool(c.get("refresh_on")) and not dry
    if (c.get("worktrees") or c.get("fetch_origins")) and boxed(): print("srcfresh: the sandbox is on, and with it git only reads the projects: nothing refreshed", file=sys.stderr); return 0   # a setting, not a failure: the timer's next step still runs
    st = {}
    try: st = json.loads(STATE.read_text())
    except (OSError, ValueError): pass
    bad, done = 0, set()
    for w in c.get("worktrees") or []:
        top, wt, ref = H / w["repo"], H / w["path"], f"{w['remote']}/{w['branch']}"
        ok = fetch(top, w["remote"])
        if ok: done.add(norm_url(git(top, "remote", "get-url", w["remote"]) or ""))
        tip = git(top, "rev-parse", "--short", f"refs/remotes/{ref}")   # refs/remotes: a local branch or tag named like it cannot shadow it
        cur = git(wt, "rev-parse", "--short", "HEAD") if wt.exists() else None
        row = {"ref": ref, "tip": tip, "fetch_ok": ok, "checked": int(time.time()), "head": cur}
        if not wt.exists() or not owned(wt):
            print(f"{w['path']}: missing or not made by srcfresh; left alone", file=sys.stderr); bad += 1
        elif not tip:
            print(f"{w['path']}: {ref} not found", file=sys.stderr); bad += 1
        elif cur == tip and not (git(wt, "status", "--porcelain") or ""):
            pass
        elif not on:
            print(f"{w['path']}: would move {cur} -> {tip} ({ref}); refresh_on is off")
        else:
            _chmod_tree(wt, write=True)
            moved = git(wt, "checkout", "--detach", "--force", f"refs/remotes/{ref}", timeout=300) is not None
            if moved: git(wt, "clean", "-ffdxq", timeout=120)
            _chmod_tree(wt, write=False)
            row["head"] = git(wt, "rev-parse", "--short", "HEAD")
            if row["head"] != tip: print(f"{w['path']}: refresh failed (at {row['head']}, want {tip})", file=sys.stderr); bad += 1
            else: print(f"{w['path']}: {cur} -> {tip}"); row["moved"] = int(time.time())
        st[w["path"]] = {**st.get(w["path"], {}), **row}
    if c.get("fetch_origins"): st["origins"] = fetch_origins(st.get("origins") or {}, done, dry)
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(st, indent=1) + "\n")
    return bad


# --- audit -----------------------------------------------------------------------------------------------------------

def audit(do_fetch=False):
    c, rows = conf(), []
    for d in sorted((H / "projects").iterdir()):
        if not d.is_dir() or not (d / ".git").exists(): continue
        s = status(d, c, do_fetch=do_fetch)
        if s: rows.append(s)
    return rows


def _fmt(s):
    flag = "STALE" if s["stale"] else ("fresh" if s.get("is_fresh") else ("side " if not s["on_default"] else "ok   "))
    where = s["branch"] or f"detached {s['head']}"
    return (f"{flag} {s['path']:<40} {where:<32} vs {s['default'] or '?':<14} behind {s['behind'] if s['behind'] is not None else '?':>4}"
            f" ahead {s['ahead'] if s['ahead'] is not None else '?':>4}" + (f"  fresh: {s['fresh']}" if s.get("fresh") else "")
            + ("  NOT FETCHED" + (" (the sandbox is on)" if boxed() and not sandbox.boxed_here() else "") if s.get("not_fetched") else ""))


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(prog="srcfresh", description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    a1 = sub.add_parser("audit"); a1.add_argument("--fetch", action="store_true"); a1.add_argument("--json", action="store_true")
    a2 = sub.add_parser("check"); a2.add_argument("paths", nargs="+"); a2.add_argument("--fetch", action="store_true")
    a3 = sub.add_parser("scan"); a3.add_argument("--json", action="store_true")
    a4 = sub.add_parser("ensure"); a4.add_argument("repo"); a4.add_argument("path"); a4.add_argument("--remote"); a4.add_argument("--branch")
    a5 = sub.add_parser("refresh"); a5.add_argument("--dry", action="store_true")
    a = ap.parse_args(argv)
    if a.cmd == "audit":
        rows = audit(a.fetch)
        if a.json: print(json.dumps(rows, indent=1))
        else: print("\n".join(_fmt(s) for s in rows))
        return 0
    if a.cmd == "check":
        bad = 0
        for p in a.paths:
            s = status(p, do_fetch=a.fetch)
            if not s: print(f"?     {p}: not a git checkout of its own"); continue
            print(_fmt(s)); bad |= s["stale"]
        return 1 if bad else 0
    if a.cmd == "scan":
        rows = scan(sys.stdin.read())
        if a.json: print(json.dumps(rows, indent=1))
        else:
            for s in rows: print(say(s))
        return 1 if rows else 0
    if a.cmd == "ensure": ensure(a.repo, a.path, a.remote, a.branch); return 0
    if a.cmd == "refresh": return 1 if refresh(a.dry) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
