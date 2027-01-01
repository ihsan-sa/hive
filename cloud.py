#!/usr/bin/env python3
"""Cloud helpers: Claude Code sessions in the cloud, started for an agent and kept on its list of helpers.

  hive cloud start --title T --repo DIR [--edits yes|no] [--model M] [--effort E] [--login NAME] [--wait S] <<'BRIEF'
  hive cloud list [--agent NAME] [--all] [--json]
  hive cloud say ID <<'TEXT'
  hive cloud checked ID                  you looked at it just now
  hive cloud done ID [--failed WHY]
  hive cloud adopt ID --title T [--model M] [--effort E] [--login NAME] [--started TIME]      record one started another way

A session works on an uploaded copy of one git repo: the branch that is checked out, with its history, and with --edits yes the uncommitted
edits to its tracked files. It can't read the board, the kb or this computer.
~/.hive/cloud.jsonl has one JSON line per event, and the lines with one id add up to its row. A row doesn't know how its session
is doing: it says running until somebody marks it done, and `checked` is when somebody last looked.

Sessions start in Claude Code's auto mode, so they rarely stop to ask for permission. One that does shows it neither in its row nor in
list_events. If nothing moves, call the RemoteTrigger tool with get_run_log, under the login the session runs on: it's stuck when a
`permission prompt` line has no `tool_result` after it. `hive cloud say` doesn't free it, the message only waits in line. Somebody presses
Allow on its page, or you mark it failed and start the job again."""
import argparse, binascii, bz2, contextlib, datetime as dt, fcntl, gzip, hashlib, io, json, lzma, os, re, shlex, shutil, signal, subprocess, sys, tarfile, tempfile, time, zipfile
from pathlib import Path
from urllib.parse import unquote

HOME, CORE = Path.home(), Path(__file__).resolve().parent
RUN, ROWS, COPIES = HOME / "run", HOME / ".hive" / "cloud.jsonl", HOME / ".hive" / "cloud-up"
DENY = [HOME / ".cc/github-deny"]  # GitHub orgs this computer may not touch: bin/cc-github-deny
# The same two patterns as offsite_home.py, which isn't in the export; test_cloud.py fails when they differ.
SECRET_NAME = re.compile(r"((^|/)(\.env[^/]*|id_(rsa|ed25519|ecdsa)[^/]*|\.netrc|auth\.json|secrets?\.ya?ml|\.(aws|ssh)/.*)$|\.(pem|key|p12|pfx|token)$|(cookies|password|credentials)[^/]*$)", re.I)
SECRET = re.compile(rb"(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|sk-ant-[A-Za-z0-9_-]{30,}|sk-or-v1-[0-9a-f]{40,}|sk-proj-[A-Za-z0-9_-]{30,}"
                    rb"|xox[abprs]-[0-9][\w-]{20,}|xapp-1-[\w-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AIza[0-9A-Za-z_-]{35}"
                    rb"|K00[0-9a-zA-Z]{20,}|https://hooks\.slack\.com/services/[A-Z0-9/]+|glpat-[\w-]{20,}|npm_[A-Za-z0-9]{36}|:_authToken\s*=\s*[\w-]{8,})")
# What those two miss: more kinds of key, and a password after its name, in a login header or in an address. NAMED's groups hold the password.
# Each part begins with one of the marks: near() looks for those first, which is ten times as fast as letting re try every byte.
KEYS = re.compile(rb"(?<![A-Za-z0-9_-])(?:hf_[A-Za-z0-9]{30,}|[prs]k_live_[0-9A-Za-z]{16,}|sk-(?:svcacct|admin)-[\w-]{40,}|sk-[A-Za-z0-9]{32,}|gsk_[A-Za-z0-9]{40,}|r8_[A-Za-z0-9]{30,}"
                  rb"|ya29\.[\w-]{20,}|1//0[\w-]{30,}|GOCSPX-[\w-]{20,}|SG\.[\w-]{16,}\.[\w-]{16,}|tskey-[\w-]{16,}|whsec_[A-Za-z0-9+/]{24,}|do[opr]_v1_[0-9a-f]{40,}|shp(?:at|ca|pa|ss)_[0-9a-f]{30,}"
                  rb"|lin_api_[A-Za-z0-9]{30,}|ntn_[A-Za-z0-9]{40,}|ATATT3[\w-]{30,}|AGE-SECRET-KEY-1[A-Z0-9]{50,}|ASIA[0-9A-Z]{16}|xox[cde][.-][\w%.+/-]{20,}|pypi-AgE[\w-]{40,}|dckr_pat_[\w-]{20,}"
                  rb"|pplx-[A-Za-z0-9]{40,}|xai-[A-Za-z0-9]{40,}|tvly-[\w-]{20,}|fc-[0-9a-f]{32}|sbp_[0-9a-f]{40}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{16,})"
                  rb"|(?<=[0-9]{8}):AA[\w-]{32,}|-----BEGIN PGP[ ]PRIVATE KEY BLOCK-----|PuTTY-User-Key-File-\d|AccountKey=[A-Za-z0-9+/]{40,}")
KEY_MARKS = (b"hf_ pk_live_ rk_live_ sk_live_ sk- gsk_ r8_ ya29. 1//0 GOCSPX- SG. tskey- whsec_ doo_v1_ dop_v1_ dor_v1_ shpat_ shpca_ shppa_ shpss_ lin_api_ ntn_ ATATT3 AGE-SECRET ASIA xoxc xoxd xoxe"
             b" pypi-AgE dckr_pat_ pplx- xai- tvly- fc- sbp_ eyJ :AA -----BEGIN PuTTY-User AccountKey=").split()
NAMED = re.compile(rb"(?:passw(?:or)?d|pass(?:phrase|code)|(?<![a-z])pass|pwd|secret|token|cred(?:ential)?s?|(?:api|access|auth|secret|private|signing|encryption|master)[_-]?key)\d{0,2}"
                   rb"[\"'`\]]{0,2}[ \t]{0,20}(?::=|=>|[:=])[ \t]{0,20}(?:[\"'`]([^\"'`\s]{6,200})[\"'`]|([^\s\"'`,;(){}\[\]<>]{8,200})(?=[\s,;\"'`}]|$))"
                   rb"|\bbearer[ \t]+([\w.~+/-]{16,})|\bbasic[ \t]+([\w+/-]{8,}={0,2})|://[^\s/:@\"'<>]{0,100}:([^\s/@\"'<>]{3,200})@", re.I)
NAME_MARKS = b"pass pwd secret token cred api access auth private signing encryption master bearer basic ://".split()
# A value nobody logs in with: a made-up one, a variable, a path, a label. The last two lines are for a whole value.
DUMMY = re.compile(rb"example|change.?me|your|placeholder|redact|dummy|fake|sample|not.?a.?real|xxxx|\*\*|\.\.\.|[<>${}]|%[(sd]|^[/.~]"
                   rb"|^(?:passw(?:or)?d|pass|pwd|secret|token|key|tests?|testing|admin|root|guest|user(?:name)?|postgres|mysql|redis|none|null|string|foo|bar|foobar|hunter|letmein|qwerty|abc|x-oauth-basic)[\d!]*$"
                   rb"|^[a-z_]\w{0,40}(?:\.[a-z_]\w{0,40})+$|^(?=.*(?:passw|pwd|token|secret|key|auth|cred))[a-z]+\d?(?:[_.-][a-z]*\d{0,2})+$", re.I)
WIDE = re.compile(rb"(?:[\t\n\r -~]\0{1,3}){12,}")   # text with 2 or 4 bytes a letter
HEX = re.compile(rb"[0-9a-f]*")
PLAIN = bytes.maketrans(b"-_", b"+/")   # base64 for addresses -> the usual one
BASE64 = re.compile(rb"[A-Za-z0-9+/_-]{20,}(?:\r?\n[ \t]*[A-Za-z0-9+/_-]{20,})*(?:\r?\n[ \t]*[A-Za-z0-9+/_-]+)?")
OPEN = {b"\x1f\x8b\x08": gzip.open, b"BZh": bz2.open, b"\xfd7zXZ\0": lzma.open, b"]\0\0": lzma.open}
SHUT = (b"7z\xbc\xaf\x27\x1c", b"Rar!\x1a\x07", b"\x28\xb5\x2f\xfd", b"\x04\x22\x4d\x18", b"\x1f\x9d", b"LZIP", b"PACK\0\0\0", b"# v2 git bundle", b"# v3 git bundle")   # 7z, rar, zstd, lz4, compress, lzip, git's own
PACKED = (*OPEN, *SHUT, b"PK\3\4")
KEYED, LOCKED = "a key, a token or a password in it", "packed so that start can't look into it"
MAX_SCAN, MAX_PACKED = 10**9, 3 * 10**8   # bytes of history start will read, and of what is packed in it
MAX_EDITS = 2 * 10**8   # bytes of files with uncommitted edits: git holds those in memory to copy them
MAX_BRIEF = 100_000   # bytes: it goes to claude as one argument, and Linux stops those at 128 KiB
EFFORTS = ("low", "medium", "high", "xhigh", "max")
ID = re.compile(r"\b(?:session|cse)_[A-Za-z0-9]+")
VIEW = re.compile(r"^\s*View: https://claude\.ai/code/((?:session|cse)_[A-Za-z0-9]+)", re.M)  # the only line an id is read from
# Claude Code's two questions and the answer start picks, as whole lines. With any other wording it presses nothing.
ASK = {"Trust this folder?": "Yes, I trust this folder",
       "Upload this repository to Anthropic?": "Yes, upload it and don't ask again for this repository"}   # there is no yes for one time only
END = "[claude --cloud ended:"
KEEP_ENV = {"HOME", "PATH", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "TMPDIR", "XDG_RUNTIME_DIR", "SSL_CERT_FILE",
            "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy"}


SMALL = "Make a small repo with only the files the job needs."


def no(why): sys.exit("hive cloud: " + re.sub(r"://[^/\s]*@", "://", why))   # an address without the login in it
def now(): return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
def some(names, n=5):
    return ", ".join(p.encode(errors="backslashreplace").decode() for p in names[:n]) + (f" and {len(names) - n} more" if len(names) > n else "")
def count(n, what): return f"{n} {what}{'' if n == 1 else 's'}"


def me():
    n = os.environ.get("HIVE_NAME", "").lower()
    return n if re.fullmatch(r"[a-z0-9_-]+", n) else None


def woke_thread():
    """The thread that woke this agent, as in hive: HIVE_THREAD, else its run record."""
    if (t := os.environ.get("HIVE_THREAD")): return t
    try: r = json.loads((RUN / f"{me()}.json").read_text())
    except (OSError, ValueError): return None
    return (r.get("thread") or r.get("post")) if isinstance(r, dict) else None


# ---- the rows

def rows():
    """One row per session, oldest first. A line that isn't an event and a field that isn't text are skipped, and no file means no rows."""
    out = {}
    try: lines = ROWS.read_text(errors="replace").split("\n")   # splitlines() also cuts at a U+2028, which JSON allows inside a text
    except OSError: return []
    for l in lines:
        try: r = json.loads(l)
        except (ValueError, RecursionError): continue
        if isinstance(r, dict) and isinstance(r.get("id"), str) and r["id"]:
            out.setdefault(r["id"], {}).update((k, v) for k, v in r.items() if v is None or isinstance(v, str))
    return [{**r, "state": r.get("state") or "running"} for r in out.values()]


def rows_file():
    """The rows, open to add to."""
    try: ROWS.parent.mkdir(parents=True, exist_ok=True); return ROWS.open("a+b")
    except OSError as e: no(f"can't write to {ROWS}: {e.strerror}")


def add(f=None, /, **row):
    """Add one event. A last line that was cut off gets its end first, or it would swallow this one."""
    if not f:
        with rows_file() as f: return add(f, **row)
    end = f.seek(0, 2)
    if end: f.seek(end - 1)
    cut = end and f.read(1) != b"\n"
    f.write((b"\n" if cut else b"") + json.dumps(row).encode() + b"\n"); f.flush()


def link(sid): return f"https://claude.ai/code/{sid}"


def stamp(t):
    """An ISO time as seconds, or 0 when it isn't one or no session can have it (before 1970, after 2099). Without a zone it is this computer's."""
    try: s = dt.datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError, OverflowError, OSError): return 0
    return s if 0 < s < 4102444800 else 0


def ago(t):
    m = int(max(0, time.time() - stamp(t)) // 60)
    return "just now" if m < 1 else f"{m} min ago" if m < 90 else f"{round(m / 60)} h ago" if m < 36 * 60 else f"{round(m / 1440)} days ago"


def sid_of(text):
    m = ID.search(text)
    return m[0] if m else no(f"{text!r} is not a session id. One looks like session_01AbC, and its claude.ai/code link works too.")


def find(text):
    sid = sid_of(text)
    for r in rows():
        if r["id"] == sid: return r
    no(f"no row for {sid}. Record it first: hive cloud adopt {sid} --title T")


# ---- what start refuses

def git_env():
    """For git: no GIT_DIR of the caller's shell, which would point it at another repo, and what the repo really holds, not what `git replace` shows for it.
    It takes no lock in the repo, and downloads no big files for the copy."""
    return {**{k: v for k, v in os.environ.items() if not k.startswith("GIT_")}, "GIT_NO_REPLACE_OBJECTS": "1", "GIT_OPTIONAL_LOCKS": "0", "GIT_LFS_SKIP_SMUDGE": "1"}


def git(repo, *a, may_fail=False, **io):
    r = subprocess.run(["git", "-C", str(repo), *a], env=git_env(), **{"stdout": subprocess.PIPE, "stderr": subprocess.PIPE, **io})
    if r.returncode and not may_fail: no(f"git {a[0]} failed in {repo}: {os.fsdecode(r.stderr).strip()[-300:]}")
    return r.stdout


def zlist(out): return [os.fsdecode(p) for p in out.split(b"\0") if p]
def text_of(out): return os.fsdecode(out).strip()


def own_repo(folder):
    """The folder's full path, when it is the root of a git repo of its own and not the home folder's."""
    p, home = Path(folder).expanduser().resolve(), HOME.resolve()
    if not p.is_dir(): no(f"{folder} is not a folder.")
    if p == home or p in home.parents: no(f"{p} is the home folder or has it inside, and all of it would be uploaded. {SMALL}")
    top = text_of(git(p, "rev-parse", "--show-toplevel", may_fail=True))
    if not top or Path(top).resolve() != p:
        no(f"{p} is not the root of a git repo of its own" + (f": it is inside {top}." if top else ".") + f" {SMALL}")
    kept = (p / text_of(git(p, "rev-parse", "--git-common-dir"))).resolve()   # a worktree shares every branch of the repo it came from
    if kept.parent == home or kept.parent in home.parents: no(f"{p} is a worktree of the home folder's repo, so that repo's history would be uploaded. {SMALL}")
    if not git(p, "rev-parse", "--verify", "-q", "HEAD", may_fail=True): no(f"{p} has no commit yet, and only committed files and edits to them are uploaded. Commit first.")
    return p


def remotes(repo):
    """Every address the repo fetches from or pushes to, as it is written and as git would use it after any insteadOf."""
    names, urls = text_of(git(repo, "remote", may_fail=True)).split("\n"), []
    keys = r"^(remote\..*\.(url|pushurl)|remote\.pushdefault|branch\..*\.(remote|pushremote))$"   # the last three hold a remote's name or an address
    for entry in zlist(git(repo, "config", "-z", "--get-regexp", keys, may_fail=True)):
        u = entry.partition("\n")[2]
        if u and u not in names: urls += [u, text_of(git(repo, "ls-remote", "--get-url", u, may_fail=True))]
    for n in names:
        for push in ([], ["--push"]): urls += text_of(git(repo, "remote", "get-url", *push, "--all", n, may_fail=True)).split("\n")
    return [u for u in dict.fromkeys(urls) if u]


def came_from(repo):
    """Where else the repo says its files came from: what it was cloned or fetched from (kept after `git remote remove`), its submodules, and merge messages."""
    kept = (Path(repo) / text_of(git(repo, "rev-parse", "--git-common-dir"))).resolve(); each = [kept, *kept.glob("worktrees/*")]
    out = []
    for f in [d / "FETCH_HEAD" for d in each] + [f for d in each for f in (d / "logs").rglob("*")]:
        if not f.is_file(): continue
        for line in f.read_text(errors="replace").splitlines():
            said = line.rpartition("\t")[2]
            if f.name == "FETCH_HEAD": out.append(said.rpartition("' of ")[2])
            elif said.startswith("clone: from "): out.append(said.removeprefix("clone: from "))
            else: out += said.partition(": ")[0].split()[1:]   # `pull https://... main: Fast-forward`. After the colon come a commit's own words.
    for at in (["--file", str(Path(repo) / ".gitmodules")], ["--blob", "HEAD:.gitmodules"], []):
        out += [e.partition("\n")[2] for e in zlist(git(repo, "config", *at, "-z", "--get-regexp", r"^submodule\..*\.url$", may_fail=True))]
    for said in text_of(git(repo, "log", "--all", "HEAD", "--grep=^Merge ", "--format=%s")).split("\n"):
        if m := re.match(r"Merge pull request #\d+ from (\S+)|Merge .* of (\S+)", said): out.append(m[1] or m[2])
    return [u.strip() for u in dict.fromkeys(out) if u.strip()]


def check_remotes(repo):
    """Refuse a repo that has, or says it came from, a denied GitHub org, also when only the local repo it was cloned from does."""
    urls, todo, been = [], [repo], set()
    while todo:
        at = todo.pop(); been.add(at); here = list(dict.fromkeys(remotes(at) + came_from(at))); urls += here
        for u in here:
            u = unquote(u[7:]) if u.startswith("file://") else u
            if "\0" in u or len(u) > 4000: continue
            todo += [p for p in (Path(at, u + end).resolve() for end in ("", ".git")) if p not in been and ((p / "HEAD").is_file() or (p / ".git").exists())]
    urls = list(dict.fromkeys(urls))
    for f in DENY:   # read also when the repo names no address: a list that can't be read stops every upload
        try: f.open().close()
        except (FileNotFoundError, NotADirectoryError): continue
        except OSError as e: no(f"can't read the list of GitHub orgs this computer may not touch ({f}: {e.strerror}), so no repo can be checked against it. Nothing was uploaded.")
        for i in range(0, len(urls), 500):
            try: r = subprocess.run([str(CORE / "bin/cc-github-deny"), "check", *urls[i:i + 500]], env={**os.environ, "CC_GITHUB_DENY": str(f)}, capture_output=True, text=True)
            except OSError as e: no(f"can't check where {repo} came from against {f}: {e}")
            if r.returncode: no(f"{repo} has files from a GitHub org this computer may not touch, by its remotes or its history: {(r.stderr or r.stdout).strip() or f'the check failed ({r.returncode})'}")


# ---- the copy that goes up

def held(repo): return sum(int(l.split()[1]) for l in text_of(git(repo, "count-objects", "-v")).splitlines() if l.startswith(("size:", "size-pack:")))   # KiB


def edited(repo, base="HEAD"): return zlist(git(repo, "diff", "--name-only", "--no-renames", "--ignore-submodules", "-z", base))   # the tracked files that differ from that commit


def fill(up, repo, edits):
    """Make `up` a repo with what is checked out in `repo`: that branch with its history and, with `edits`, the uncommitted edits to its tracked
    files. The other branches, the tags, the stash, its settings and the files git doesn't track stay behind."""
    up.mkdir(parents=True, mode=0o700)
    git(up, "init", "-q", "--template=", "-b", text_of(git(repo, "symbolic-ref", "-q", "--short", "HEAD", may_fail=True)) or "checked-out")
    git(up, "fetch", "-q", "--no-tags", "--update-shallow", str(repo), "+HEAD:refs/hive/head")
    git(up, "reset", "-q", "--hard", "refs/hive/head"); git(up, "update-ref", "-d", "refs/hive/head")
    if not edits: return
    base = text_of(git(up, "rev-parse", "HEAD"))   # the commit the copy has, as somebody may commit in the repo meanwhile
    files = [repo / p for p in edited(repo, base)]
    if (size := sum(p.lstat().st_size for p in files if os.path.lexists(p))) > MAX_EDITS: no(f"{repo} has {size / 1e6:.0f} MB of uncommitted edits, too much to copy as edits. Commit them, or make a small repo with only the files the job needs.")
    with tempfile.TemporaryFile() as f:
        git(repo, "diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules", "--src-prefix=a/", "--dst-prefix=b/", base, stdout=f)
        if f.seek(0, 2): f.seek(0); git(up, "apply", "--index", "--whitespace=nowarn", stdin=f)


CLEAR = 'tmux -S "$1/s" kill-server; rm -rf -- "$1"'   # $1 is the folder of one start: the copy, and beside it launch()'s terminal
WATCH = 'read ok || flock "$1.lock" sh -c "$0" sh "$1"'   # it reads from start: an ok, or nothing at all when start is dead


@contextlib.contextmanager
def copy_of(repo, edits=False):
    """The copy that is checked and then uploaded, in a folder no agent works in, so what goes up is what was checked. It is always the same
    folder for one repo, as Claude Code remembers each folder it was told to trust. Afterwards the copy and the terminal are gone. A start that
    is killed outright can't do that itself, so a process outside its tree does."""
    if held(repo) * 1024 > MAX_SCAN: no(f"{repo} holds {held(repo) / 1e6:.1f} GB with its history, too much to check for keys. {SMALL}")
    spot = COPIES / hashlib.sha256(os.fsencode(repo)).hexdigest()[:12]
    COPIES.mkdir(parents=True, exist_ok=True, mode=0o700)
    def stop(sig, _): sys.exit(128 + sig)
    def clear(): subprocess.run(["sh", "-c", CLEAR, "sh", str(spot)], stdin=subprocess.DEVNULL, capture_output=True)
    with open(f"{spot}.lock", "w") as lock:
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: no(f"another start is uploading {repo} now. Try again when it has ended.")
        old = {s: signal.signal(s, stop) for s in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT) if signal.getsignal(s) != signal.SIG_IGN}   # under nohup a hangup stays ignored
        watch = subprocess.Popen(["setsid", "-f", "sh", "-c", WATCH, CLEAR, str(spot)], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        up = spot / "up" / repo.name
        try: clear(); fill(up, repo, edits); yield up
        finally:
            for s in old: signal.signal(s, signal.SIG_IGN)
            clear(); watch.communicate(b"ok\n")
            for s, was in old.items(): signal.signal(s, was)


def from_home(repo):
    """Whether a branch of it begins in the home folder's history: a clone of that repo, whole or cut short, wherever it lies."""
    return any(subprocess.run(["git", "-C", str(HOME), "merge-base", "--is-ancestor", root, "HEAD"], capture_output=True, env=git_env()).returncode == 0
               for root in text_of(git(repo, "rev-list", "--max-parents=0", "--all")).split())


def password(m):
    """Whether what NAMED found is one somebody could log in with, and not a made-up one, a variable or a label."""
    v, kind = m[m.lastindex], m.lastindex   # 1 in quotes, 2 without, 3 Bearer, 4 Basic, 5 in an address
    if kind == 4:   # "Basic" and then base64 of name:password, or only the word basic in a sentence
        with contextlib.suppress(ValueError): name, colon, v = binascii.a2b_base64(v).partition(b":"); return bool(colon and v.isascii() and v.strip().isalnum() + len(v) > 3 and name.isascii() and not DUMMY.search(v))
        return False
    if DUMMY.search(v): return False
    if kind == 5: return True
    return bool(re.search(rb"[A-Za-z]", v) and re.search(rb"\d", v)) and not (kind != 1 and re.fullmatch(rb"[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[A-Za-z_]*(?:passw|pwd|token|secret|key|auth|cred)\w*", v, re.I if kind == 2 else 0))


def near(rx, marks, b):
    """Every match of rx in b, by the marks its parts begin with."""
    low = b.lower() if rx.flags & re.I else b
    for mark in marks:
        i = low.find(mark)
        while i >= 0:
            if (m := rx.match(b, i)): yield m
            i = low.find(mark, i + 1)


def keyed(b): return bool(SECRET.search(b) or next(near(KEYS, KEY_MARKS, b), None) or any(map(password, near(NAMED, NAME_MARKS, b))))


def unpack(b, room):
    """What is packed in these bytes, as (name, bytes), and at most room[0] bytes of it. Any error: it is packed and can't be read."""
    def take(f):
        d = f.read(room[0] + 1); room[0] -= len(d)
        if room[0] < 0: raise ValueError("more than start reads")
        return d
    if b.startswith(SHUT): raise ValueError("no way to open it here")
    if (way := next((o for magic, o in OPEN.items() if b.startswith(magic)), None)):
        with way(io.BytesIO(b)) as f: yield "", take(f)
    elif b[257:262] == b"ustar":
        with tarfile.open(fileobj=io.BytesIO(b), mode="r:") as t:
            for m in t: yield m.name, take(t.extractfile(m)) if m.isreg() else b""
    elif (zipped := zipfile.is_zipfile(io.BytesIO(b))) or b.startswith(b"PK\3\4"):
        try: z = zipfile.ZipFile(io.BytesIO(b))
        except zipfile.BadZipFile:
            if zipped and not b.startswith(b"PK"): return   # a file that only has a zip's end mark somewhere in it
            raise
        with z:
            for i in z.infolist():
                with z.open(i) as f: yield i.filename, take(f)


def unbase(b):
    """What the base64 in these bytes holds, about 8 MB at a time. A run may begin in the middle, after a name and a dash, so a short one is read from each of its first four letters."""
    out, size = [], 0
    for m in BASE64.finditer(b):
        lines = m[0].translate(PLAIN, b"\t \r").split(b"\n")
        for run in dict.fromkeys([b"".join(lines), *lines]):
            if HEX.fullmatch(run): continue
            for skip in range(4 if len(run) < 4096 else 1):
                part = run[skip:]; part = binascii.a2b_base64((part[:-1] if len(part) % 4 == 1 else part) + b"==")   # the run came without its = signs
                if part.startswith(PACKED): yield part
                out.append(part); size += len(part)
        if size > 1 << 23: yield b"\n".join(out); out, size = [], 0
    if out: yield b"\n".join(out)


def why_not(b, room=None, deep=0, sure=True):
    """Why these bytes can't go up, or None. Looks into zip, tar, gzip, bzip2, xz, base64 and text with two or four bytes a letter, also one in another.
    sure: these bytes are a file's own, so a packed one that can't be opened counts. What base64 gives is mostly noise."""
    room = [MAX_PACKED] if room is None else room
    if keyed(b) or b"\0" in b and keyed(b"\n".join(m[0].replace(b"\0", b"") for m in WIDE.finditer(b))): return KEYED
    try:
        for name, inner in unpack(b, room):
            if SECRET_NAME.search(name): return f"{name} in it is named like a credential"
            if deep > 4: raise ValueError("packed too many times")
            if (why := why_not(inner, room, deep + 1)): return why
    except Exception:   # each of the five has errors of its own, and a broken or a locked one is as closed as one there is no tool for
        if sure: return LOCKED
    return KEYED if deep < 5 and any(why_not(part, room, deep + 1, sure=False) for part in unbase(b)) else None


def leaks(up):
    """What in the copy looks like a credential, as {path: why}: by name or by content, in the history and in the edits."""
    hits, room = {}, [MAX_PACKED]
    for where, paths in (("tracked", git(up, "ls-files", "-z")), ("in the history", git(up, "log", "--all", "--root", "-c", "--name-only", "--no-renames", "--format=", "-z"))):
        for p in zlist(paths):
            if SECRET_NAME.search(p): hits.setdefault(p, f"named like a credential, {where}")
    objs = {}   # every object that goes up -> a path to call it by, and where it is
    for l in git(up, "rev-list", "--objects", "--all").splitlines():
        sha, _, path = l.partition(b" "); objs.setdefault(sha, (os.fsdecode(path), "in the history"))
    for l in git(up, "ls-files", "-s", "-z").split(b"\0"):
        head, _, path = l.partition(b"\t")
        if head and not head.startswith(b"160000"): objs.setdefault(head.split()[1], (os.fsdecode(path), "in an edit"))
    with tempfile.TemporaryFile() as want:
        def ask(shas, *how):
            want.seek(0); want.truncate(); want.write(b"\n".join(shas) + b"\n"); want.seek(0)
            return subprocess.Popen(["git", "-C", str(up), "cat-file", "--buffer", *how], stdin=want, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=git_env())
        with ask(objs, "--batch-check=%(objectname) %(objecttype) %(objectsize)") as p: seen = [l.split() for l in p.stdout]
        if len(seen) != len(objs) or any(len(s) != 3 or s[1] == b"missing" for s in seen): no("can't read all of the repo's history, so it can't be checked for keys.")
        todo = [s[0] for s in seen if s[1] != b"tree"]
        size = sum(int(s[2]) for s in seen if s[1] != b"tree")
        if size > MAX_SCAN: no(f"the repo holds {size / 1e9:.1f} GB with its history, too much to check for keys. {SMALL}")
        with ask(todo, "--batch") as p:
            for _ in todo:
                sha, kind, n = p.stdout.readline().split(); path, where = objs[sha]
                if (why := why_not(p.stdout.read(int(n)), room)): hits.setdefault(path or f"{kind.decode()} {sha.decode()[:10]}", f"{why}, {where}")
                p.stdout.read(1)
    return hits


def logins(c):
    """The Claude logins in the config: folder -> short name."""
    names = {str(Path(k).expanduser()): v for k, v in (c.get("login_names") or {}).items()}
    return {p: names.get(p) or Path(p).name.removeprefix(".claude-").lstrip(".") for p in (str(Path(l).expanduser()) for l in c.get("logins") or [])}


def core_starter(): sys.path.insert(0, str(CORE)); import starter; return starter
def folder_of(name, have): return next((p for p, n in have.items() if name in (n, p)), None) or no(f"no login called {name}. There is {some(sorted(have.values()), 9) or 'none'}.")


def login_for(name=None, move=True):
    """(short name, folder) of the Claude login to use: the one named, else the caller's own, else the one the starter would pick.
    Refuses one that is paused or past its stop line, and names another with room unless the session can't move."""
    starter = core_starter(); c = starter.cfg(); have = logins(c)
    room = starter.pick_login(c, starter.unpaused(starter.load("usage.json", {})), (starter.load("starter.json", {}) or {}).get("limits") or {})
    room = str(Path(room).expanduser()) if room else None
    own = os.environ.get("CLAUDE_CONFIG_DIR")
    if name: path = folder_of(name, have)
    else: path = own if own in have else room or no("no login has room now. See: hive login list")
    other = f" {have[room]} has room: --login {have[room]}" if move and room in have and room != path else ""
    paused = starter.load("paused.json", [])
    if isinstance(paused, list) and path in paused: no(f"the login {have[path]} is paused.{other}")
    if starter.line_over(c, path): no(f"the login {have[path]} is past its stop line.{other}")
    return have[path], path


# ---- starting one

def clean_env(login):
    """What claude gets from this shell: no key, no token, nothing of the agent that called."""
    return {**{k: v for k, v in os.environ.items() if k in KEEP_ENV}, "CLAUDE_CONFIG_DIR": login}


def key(screen, repo):
    """The key to press for the question on the screen, or None. Enter only when the wanted answer is the selected line, and nothing
    unless the folder the question names is this repo."""
    at, q = max(((screen.rfind(q), q) for q in ASK), default=(-1, ""))
    if at < 0 or not re.search(rf"^\s*{re.escape(str(repo))}\s*$", screen, re.M): return None
    lines = [l.strip() for l in screen[at:].splitlines()]
    picked = [l[2:] for l in lines if l.startswith("❯ ")]
    if picked and picked[-1] == ASK[q]: return "Enter"
    return "Down" if picked and ASK[q] in lines else None


def launch(repo, login, title, brief, model, effort, wait, seen):
    """Run claude --cloud in a terminal of its own, answer its two questions, and call seen(id) as soon as it prints the link.
    Returns the last screen, and whether claude was still waiting for one of the two answers, as it uploads nothing before it has them.
    The terminal is a tmux server of its own, and its files lie beside the copy: copy_of stops it and removes them."""
    d = repo.parent.parent
    q = shlex.quote
    (d / "brief").write_text(brief)
    opts = f"--name={q(title)} --permission-mode=auto" + (f" --model={q(model)}" if model else "") + (f" --effort={q(effort)}" if effort else "")
    (d / "run").write_text(f"cd {q(str(repo))} || exit 1\nclaude --cloud \"$(cat {q(str(d / 'brief'))})\" {opts}\necho \"{END} $?]\"\nsleep 60\n")
    env = {**clean_env(login), "CCR_FORCE_BUNDLE": "1", "TERM": "xterm-256color"}   # always the local copy, never a clone through GitHub
    def tmux(*a): return subprocess.run(["tmux", "-S", str(d / "s"), "-f", "/dev/null", *a], env=env, capture_output=True, text=True, errors="replace")
    r = tmux("new-session", "-d", "-x", str(max(220, len(str(repo)) + 20)), "-y", "50", f"sh {q(str(d / 'run'))}")
    if r.returncode: no(f"tmux did not start: {r.stderr.strip()}")
    screen, waits, got, presses, until = "", False, None, 0, time.time() + wait
    named = set(ID.findall(brief))   # claude may draw the brief on the screen, with a View: line in it
    while time.time() < until:
        time.sleep(0.4)
        s = tmux("capture-pane", "-p", "-J").stdout
        if s.strip(): screen = s
        waits = END not in s and "enter to confirm" in s and any(q in s for q in ASK)
        if not got and (got := next((i for i in VIEW.findall(s) if i not in named), None)):
            seen(got); until = min(until, time.time() + 15)   # it ends by itself after this
        if END in s: break
        if not got and presses < 20 and (k := key(s, repo)):
            tmux("send-keys", k); presses += 1; waits = k != "Enter"; time.sleep(0.2 if waits else 1)
    return screen, waits


def words(what):
    if sys.stdin.isatty(): no(f"give the {what} on stdin: <<'EOF'")
    t = sys.stdin.read().strip()
    if not t: no(f"the {what} on stdin is empty.")
    if why_not(t.encode(), sure=False): no(f"the {what} has something in it that looks like a key, a token or a password. Take it out: the session must not get one.")
    return t


def one_line(t, flag="--title", most=120):
    t = t.strip()
    if not t or len(t) > most or not t.isprintable(): no(f"{flag} is one line of 1 to {most} characters.")
    if why_not(t.encode(), sure=False): no(f"{flag} has something in it that looks like a key, a token or a password.")
    return t


def model_name(m):
    if m and not re.fullmatch(r"[A-Za-z0-9][\w.:\[\]-]*", m): no(f"{m!r} is not a model name.")
    return m


def needs(*tools):
    for t in tools:
        if not shutil.which(t): no(f"this needs {t}, and it isn't on PATH.")


def goes_up(up, repo):
    """What the copy holds and what stays behind, a line each."""
    branch = text_of(git(up, "symbolic-ref", "--short", "HEAD")); base = text_of(git(up, "rev-parse", "HEAD")); taken = edited(up)
    yield f"Uploading from {repo}: {branch} with its {count(int(text_of(git(up, 'rev-list', '--count', 'HEAD'))), 'commit')}" + (f", and your uncommitted edits to {count(len(taken), 'tracked file')}: {some(taken, 50)}." if taken else ".")
    if held(up) > 100 * 1024 * 0.95: yield "It is near or over 100 MB, so Claude Code may send one snapshot without its history."
    others, tags = (text_of(git(repo, "for-each-ref", "--format=%(refname:short)", f"refs/{k}")).splitlines() for k in ("heads", "tags"))
    others = [b for b in others if b != branch]; left = [] if taken else edited(repo, base); loose = zlist(git(repo, "ls-files", "-o", "--directory", "-z"))
    behind = [f"{n} {what}{end if n > 1 else ''} ({some(names)})" for names, what, end in ((others, "other branch", "es"), (tags, "tag", "s")) if (n := len(names))]
    if left: behind.append(f"your uncommitted edits to {count(len(left), 'tracked file')} ({some(left)})")
    if loose: behind.append(f"what git doesn't track ({some(loose)})")
    if behind: yield f"Not uploaded: {'; '.join(behind)}."


def start(a):
    title, brief = one_line(a.title), words("brief")
    if len(brief.encode()) > MAX_BRIEF: no(f"the brief is over {MAX_BRIEF // 1000} KB. Put the long part in a file in the repo.")
    if re.fullmatch(r"\S*\b(session|cse)_\S+", brief): no("the brief is only a session id, and claude would open that session. To write to one: hive cloud say ID")
    if brief.startswith("-"): brief = "Brief:\n" + brief   # else claude reads it as an option
    model_name(a.model); needs("git", "tmux", "flock", "setsid", "claude")
    login, folder = login_for(a.login)
    repo = own_repo(a.repo); check_remotes(repo)
    if from_home(repo): no(f"{repo} is a clone of the home folder's repo, and that one is never uploaded. {SMALL}")
    if not a.edits and (e := edited(repo)): no(f"{repo} has uncommitted edits to {count(len(e), 'tracked file')}: {some(e, 50)}. Add --edits yes to upload them too, or --edits no to leave them out.")
    got = []
    def seen(sid):
        got.append(sid); print(f"Started {sid}: {title}\n{link(sid)}", flush=True)
        try: add(log, id=sid, title=title, agent=me(), thread=woke_thread(), model=a.model, effort=a.effort, repo=str(repo), login=login, started=now(), state="running", url=link(sid))
        except OSError as e: print(f"Its row was not written: {e.strerror}. Record it with hive cloud adopt {sid} --title T")
    with rows_file() as log, copy_of(repo, a.edits == "yes") as up:   # the rows are open before claude is called, so that no session starts that can't get its row
        if (bad := leaks(up)):
            no(f"{repo} has {count(len(bad), 'file')} that may hold a credential, so nothing was uploaded:\n" + "\n".join(f"  {p} ({w})" for p, w in list(bad.items())[:10])
               + ("\n  ..." if len(bad) > 10 else "") + "\nMake a new repo with only the files the job needs. A clone keeps the history.")
        print("\n".join(goes_up(up, repo)), flush=True)   # before claude is called
        screen, waits = launch(up, folder, title, brief, a.model, a.effort, a.wait, seen)
    if not got:
        tail = "\n".join("  " + l.rstrip()[:200] for l in screen.splitlines() if l.strip()).splitlines()[-12:]
        ended = END in screen
        no(("claude ended without giving a session" if ended else f"no session after {a.wait} s, so the launch was stopped") + ". Its last screen:\n" + "\n".join(tail)
           + ("" if ended else "\nThat is a question start has no answer for, so it stopped there." if "enter to confirm" in screen and not key(screen, up) else "\nA big repo needs longer: --wait 300.")
           + ("\nNothing was uploaded." if waits else "\nThe copy may have been uploaded all the same. If claude.ai/code shows the session, record it with hive cloud adopt."))
    for l in screen.splitlines():
        if "Left on this machine" in l: print(f"Claude Code says: {l.strip()}")
    print(f"It says running until you mark it: hive cloud done {got[0]} [--failed WHY]. After a look: hive cloud checked {got[0]}")


# ---- the rest

def show(a):
    """hive cloud list: the caller's sessions that are running or ended in the last day."""
    who = (a.agent or "").strip().lstrip("@").lower() or (None if a.all else me())
    rs = [r for r in rows() if (not who or r.get("agent") == who) and (a.all or r["state"] == "running" or stamp(r.get("ended")) > time.time() - 86400)]
    if a.json:
        for r in rs: print(json.dumps(r))
        return
    if not rs:
        return print(f"No cloud sessions{' of @' + who if who else ''}" + ("." if a.all else " are running or ended in the last day. All of them: hive cloud list --all"))
    for r in rs:
        bits = [f"{w} {ago(r[k])}" for w, k in (("started", "started"), ("ended", "ended"), ("last checked", "checked")) if stamp(r.get(k))]
        if not r.get("checked"): bits.append("never checked")
        bits += [r[k] for k in ("model", "login") if r.get(k)] + ([f"@{r['agent']}"] if r.get("agent") else [])
        print(f"{r['state']:<8} {r['id']}  {r.get('title') or '(no title)'}" + (f": {r['why']}" if r.get("why") else ""))
        print(f"         {', '.join(bits)}\n         {r.get('url') or link(r['id'])}")
    if any(r["state"] == "running" for r in rs):
        print("A row doesn't know how its session is doing: it says running until somebody marks it, hive cloud done ID [--failed WHY]")


def say(a):
    """Put one message into a session. claude runs in an empty folder, as it needs nothing of this computer for that, and waits for no reply."""
    text, r = words("message"), find(a.id)
    needs("claude")
    login, folder = login_for(a.login or r.get("login"), move=False)
    unsure = f"The message may be there all the same, so look before you send it again: {link(r['id'])}"
    with tempfile.TemporaryDirectory(prefix="hive-cloud-") as d:
        try: p = subprocess.run(["claude", "-p", "--cloud", r["id"], "--output-format", "json"], input=text, env={**clean_env(folder), "CLAUDE_CODE_DISABLE_FILE_MENTIONS": "1"}, cwd=d,   # an `@/path` in the message sends no file of this computer
                                capture_output=True, text=True, errors="replace", timeout=a.wait)
        except subprocess.TimeoutExpired: no(f"claude gave no answer in {a.wait} s. {unsure}")
    try: out = json.loads(p.stdout)
    except ValueError: out = None
    if not isinstance(out, dict) or not isinstance(out.get("ok"), bool):
        said = (p.stderr.strip() or p.stdout.strip() or "it printed nothing")[-500:]
        no(f"claude ended with code {p.returncode} and didn't say whether it sent the message: {said}\n{unsure}")
    if not out["ok"]:
        no(f"not sent to {r['id']} with the login {login}: {out.get('error') or 'claude gave no reason'}\nIf it runs under another login: --login NAME")
    new = {} if r["state"] == "running" else {"state": "running", "ended": None, "why": None}
    if r.get("login") != login: new["login"] = login
    if new: add(id=r["id"], **new)
    print(f"Sent to {r['id']}: {r.get('title')}\n{link(r['id'])}" + (f"\nIts row said {r['state']} and says running again." if "state" in new else ""))


def checked(a):
    r = find(a.id); add(id=r["id"], checked=now())
    print(f"Checked {r['id']} now. Its row says {r['state']}.")


def done(a):
    r, t = find(a.id), now()
    new = {"state": "done", "why": None} if a.failed is None else {"state": "failed", "why": one_line(a.failed, "--failed", 300)}
    add(id=r["id"], ended=r.get("ended") or t, checked=t, **new)
    print(f"{r['id']} says {new['state']} now. Only the row changed: a session that is still at work goes on. Its page: {link(r['id'])}")


def adopt(a):
    sid, title, t = sid_of(a.id), one_line(a.title), now()
    if (r := next((r for r in rows() if r["id"] == sid), None)): no(f"{sid} has a row already, which says {r['state']}: {r.get('title')}")
    if a.started and not 0 < stamp(a.started) <= time.time() + 60: no(f"--started {a.started!r} is not a time that has been. One looks like 2026-01-31T09:30Z.")
    have = logins(core_starter().cfg())
    login = have[folder_of(a.login, have)] if a.login else have.get(os.environ.get("CLAUDE_CONFIG_DIR"))
    began = dt.datetime.fromtimestamp(stamp(a.started), dt.timezone.utc).isoformat(timespec="seconds") if a.started else t
    add(id=sid, title=title, agent=me(), thread=woke_thread(), model=model_name(a.model), effort=a.effort, login=login, started=began, state="running", url=link(sid))
    print(f"{sid} has a row now: {title}\n{link(sid)}\nIt says running until you mark it: hive cloud done {sid} [--failed WHY]. After a look: hive cloud checked {sid}")


def main(argv=None):
    p = argparse.ArgumentParser(prog="hive cloud", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = p.add_subparsers(dest="do", required=True, metavar="start|list|say|checked|done|adopt")
    def cmd(name, fn, help): s = sp.add_parser(name, help=help); s.set_defaults(fn=fn); return s
    s = cmd("start", start, "start a session on a copy of a git repo, with the brief on stdin")
    s.add_argument("--title", required=True); s.add_argument("--repo", required=True, metavar="DIR", help="the root of a small git repo with only what the job needs")
    s.add_argument("--edits", choices=("yes", "no"), help="whether uncommitted edits to tracked files are uploaded too; start asks when there are any")
    s.add_argument("--model"); s.add_argument("--effort", choices=EFFORTS); s.add_argument("--login", metavar="NAME", help="default: your own")
    s.add_argument("--wait", type=int, default=100, metavar="S", help="seconds to wait for the session (100)")
    s = cmd("list", show, "your sessions that are running or ended in the last day")
    s.add_argument("--agent", metavar="NAME", help="another agent's"); s.add_argument("--all", action="store_true", help="of any age, and every agent's unless --agent")
    s.add_argument("--json", action="store_true", help="one JSON object per session")
    s = cmd("say", say, "send a session one message, on stdin, without waiting for its answer"); s.add_argument("id", metavar="ID")
    s.add_argument("--login", metavar="NAME", help="default: the one on its row")
    s.add_argument("--wait", type=int, default=60, metavar="S", help="seconds to wait for claude (60)")
    s = cmd("checked", checked, "you looked at a session just now"); s.add_argument("id", metavar="ID")
    s = cmd("done", done, "a session has finished, or failed; only its row changes"); s.add_argument("id", metavar="ID")
    s.add_argument("--failed", metavar="WHY")
    s = cmd("adopt", adopt, "record a session started another way"); s.add_argument("id", metavar="ID", help="or its claude.ai/code link")
    s.add_argument("--title", required=True)
    s.add_argument("--model"); s.add_argument("--effort", choices=EFFORTS); s.add_argument("--login", metavar="NAME", help="default: your own")
    s.add_argument("--started", metavar="TIME", help="such as 2026-01-31T09:30Z; default: now")
    a = p.parse_args(argv)
    if os.environ.get("HIVE_BROKER"): no("this needs a Claude login and the real ~/.hive, and a boxed agent has neither. Ask an agent outside the box.")
    a.fn(a)


if __name__ == "__main__": main()
