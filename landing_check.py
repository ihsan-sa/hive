#!/usr/bin/env python3
"""Locked code lands only with another agent's approval (the rule: core/help/core.md, "Who approves a merge"). Why: from 25 December most
approvals on modules/buy were posted by the agent that wrote the change (finding R18-5), and nothing looked.

  landing_check.py install REPO        put the git hook in REPO (guards the branch it has checked out) and name the author on each commit
  landing_check.py check REPO COMMIT   would COMMIT land? Prints what to post if not. Changes nothing.

The hook is git's reference-transaction, so a commit, a merge, a pull and a reset are all held, `--no-verify` included. It takes a post with
the line `approved: SHA`, from an agent that:
  - isn't named on a commit of the change (`Agent: NAME`), and has no edit to its files in ~/.hive/touches.jsonl, worktrees included;
  - wasn't started by one of those, directly or down a chain, and isn't named after one (`NAME-reviewer`). @reviewer (w + 4 hex) is the
    exception: its brief is the core's, whoever calls it.
SHA is the diff's sha256, or the commit when that is the only thing landing. What it can't read, it refuses. No approval needed: an exact
revert, docs and tests, and commits with a `Lands-first: why` line each (switching off, or refusing more: reviewed right after).

What it does not stop: an edit to the live files (they run before any commit), git with its hooks turned off, a changed hook, a
condition the approver puts on another line, and a post under another agent's name (hive post takes the name from HIVE_NAME). It holds an
honest agent to the rule; it isn't a wall against a dishonest one."""
import hashlib, json, os, re, subprocess, sys, time
from pathlib import Path

HOME = Path(__file__).resolve().parent.parent   # not from the environment: a variable must not point the check at another board
BOARD, LOG, TOUCHES = HOME / "board.jsonl", HOME / "log.jsonl", HOME / ".hive/touches.jsonl"
REVIEWER = re.compile(r"w[0-9a-f]{4}")   # starter.WARDEN
NO_REVIEW = re.compile(r"(^|/)(testdata/|test_[^/]*$|LICENSE$)|\.md$")
EDIT_DAYS = 30   # an edit older than this, never committed, was given up
# Only the plain line counts, with nothing after the SHA. "approved: SHA for the tests" or "approved: SHA. This doesn't cover the cap" is
# something less, and no list of words would catch them all.
YES = re.compile(r"approved\b:?\s+(?:(?:the|commit|diff|sha256|modules/[\w-]+):?\s+)*([0-9a-f]{7,64})[.!]?$", re.I)
NO = re.compile(r"(?:not|never|no longer) approved\b.*?\b([0-9a-f]{7,64})\b", re.I)

class Refuse(Exception): pass

def git(repo, *a, data=None):
    r = subprocess.run(["git", "-c", "core.quotePath=false", "-C", str(repo), *a], input=data, capture_output=True)
    if r.returncode: raise Refuse(f"git {a[0]} failed: {r.stderr.decode(errors='replace').strip()[:200]}")
    return r.stdout

def text(repo, *a): return git(repo, *a).decode(errors="replace").strip()

def diff_sha(repo, old, new): return hashlib.sha256(git(repo, "diff", "--no-ext-diff", "--no-color", "--full-index", "--binary", old, new)).hexdigest()

def lines(path, *words):
    """The JSON lines of a log that hold one of these words. A log that is missing or holds nothing readable refuses."""
    ok = False
    try:
        with open(path, "rb") as f:
            for l in f:
                if ok and not any(w in l for w in words): continue
                try: e = json.loads(l)
                except ValueError: continue
                if isinstance(e, dict):
                    ok = True
                    if any(w in l for w in words): yield e
    except OSError as e: raise Refuse(f"{path} can't be read ({e.strerror})")
    if not ok: raise Refuse(f"{path} holds nothing readable")

def named(repo, *a):
    """[(commit time, the agents its `Agent:` lines name)] for a git log."""
    out = text(repo, "log", "--format=%ct%x09%(trailers:key=Agent,valueonly,separator=%x20)", *a)
    return [(int(t), set(n.lower().split())) for t, _, n in (l.partition("\t") for l in out.splitlines())]

def ahead(repo, old, new): return text(repo, "merge-base", old, new) == old   # new only adds commits: nothing landed is dropped

def undone(repo, old, new):
    """Is this only a way back: files as an earlier commit had them, or each commit the exact reverse of one it says it reverts?"""
    if text(repo, "rev-parse", new + "^{tree}") in text(repo, "log", "--format=%T", old).split(): return True
    if not ahead(repo, old, new): return False
    for c, *up in (l.split() for l in text(repo, "rev-list", "--parents", f"{old}..{new}").splitlines()):
        m = re.search(r"This reverts commit ([0-9a-f]{40})", text(repo, "log", "-1", "--format=%B", c))
        try:
            if not m or len(up) != 1 or text(repo, "merge-base", old, m[1]) != m[1]: return False
            # the files `git revert` itself would leave, to the byte
            if text(repo, "merge-tree", "--write-tree", "--merge-base", m[1], up[0], m[1] + "^") != text(repo, "rev-parse", c + "^{tree}"): return False
        except Refuse: return False   # it names a commit that isn't here, or the revert has conflicts someone solved by hand
    return True

def editors(repo, area, files, old, new):
    """{agent: why it counts as an author} for the change old..new."""
    who, commits = {}, named(repo, f"{old}..{new}")
    for _, names in commits:
        if not names: raise Refuse("a commit in it doesn't say who wrote it. Add a line `Agent: NAME` to its message")
        for n in names: who[n] = "is named on the change as its author"
    since = {f: named(repo, old, "--", f) for f in files}
    first = None
    for e in lines(TOUCHES, b'"path"'):
        t, n, p = int(e.get("t") or 0), str(e.get("agent") or "").lower(), str(e.get("path") or "")
        first = t if first is None else min(first, t)
        f = next((f for f in files if p == f"{area}/{f}" or p.startswith(f"{area}/{f}.")), None)   # buy.py.new, moved over buy.py after
        # An edit that agent has since committed belongs to that earlier change, not to this one.
        if f and n and t > time.time() - EDIT_DAYS * 86400 and not any(t <= ct and (n in names or not names) for ct, names in since[f]):
            who.setdefault(n, f"edited {area}/{f} for it")
    if first is None or first > min(ct for ct, _ in commits): raise Refuse(f"{TOUCHES} doesn't go back to when this change was made")
    return who

def starters():
    """{agent: who started it}, from each agent's first start."""
    up = {}
    for e in lines(LOG, b'"start"'):
        if e.get("event") == "start" and e.get("name") and not e.get("resumed"): up.setdefault(str(e["name"]).lower(), str(e.get("from") or "").lower())
    return up

def barred(n, who, up):
    """Why this agent's approval doesn't count, or None."""
    if n in who: return f"{n} {who[n]}"
    if (a := next((a for a in who if re.match(re.escape(a) + r"[^a-z0-9]", n)), None)): return f"{n} is a helper of {a}, which {who[a]}"
    if n not in up: return f"there is no record of an agent {n} being started"
    if REVIEWER.fullmatch(n): return None
    seen, a = {n}, up[n]
    while a and a not in seen:
        if a in who: return f"{n} was started by {a}, which {who[a]}"
        seen.add(a); a = up.get(a)
    return None

def verdicts(shas, names):
    """{agent: (its last word on this change, the post)}: a yes to one of shas, a no to one of names. Quotes, code blocks and copies of a post
    are someone else's words."""
    said = {}
    for p in lines(BOARD, *[s[:7].encode() for s in names]):
        if p.get("relay_of"): continue
        for l in re.sub(r"```.*?(?:```|\Z)", "", str(p.get("text") or ""), flags=re.S).splitlines():
            l = re.sub(r"^(?:[-\s]|\d+\.\s)+", "", re.sub(r"[*_`]", "", l)).rstrip()
            no, yes = NO.match(l), YES.match(l)
            if no and any(s.startswith(no[1].lower()) for s in names) or yes and any(s.startswith(yes[1].lower()) for s in shas):
                said[str(p.get("from") or "").lower()] = (not no, p.get("id"))
    return said

def main_tree(repo): return Path(text(repo, "rev-parse", "--path-format=absolute", "--git-common-dir")).parent   # from a worktree too

def check(repo, old, new):
    """Raises Refuse, or returns why old..new may land."""
    root = main_tree(repo)
    try: area = root.relative_to(HOME).as_posix()
    except ValueError: raise Refuse(f"{root} isn't under {HOME}")
    if undone(repo, old, new): return "it only goes back to an earlier version"
    files = [f for f in text(repo, "diff", "--name-only", "--no-renames", old, new).splitlines() if f]
    if all(NO_REVIEW.search(f) for f in files): return "only docs and tests changed"
    why = [l.strip() for l in git(repo, "log", "--format=%(trailers:key=Lands-first,valueonly,separator=%x20)", f"{old}..{new}").decode(errors="replace").splitlines()]
    if why and all(why) and ahead(repo, old, new): return f"it says it lands first ({'; '.join(why)}). Ask @reviewer to read it now"
    full, sha = text(repo, "rev-parse", new), diff_sha(repo, old, new)
    # A commit's name stands for that commit alone, not for what is under it or what it drops. The diff's sha256 covers everything that lands.
    alone = text(repo, "log", "-1", "--format=%P", new) == text(repo, "rev-parse", old)
    who, up, no = editors(repo, area, files, old, new), starters(), []
    good = None
    for n, (yes, pid) in verdicts((full, sha) if alone else (sha,), (full, sha)).items():
        if (w := barred(n, who, up)): no.append(f"post {pid} doesn't count: {w}.")
        elif not yes: raise Refuse(f"{n} posted that it is not approved ({pid})")
        else: good = f"{n} approved it in post {pid}"
    if good: return good
    raise Refuse("\n".join(["no approval from an agent that didn't write it.", *no,
        f"Ask @reviewer to read all of `git diff {old[:12]} {full[:12]}`. If it approves, it has to post this line, with nothing else on it (the diff's sha256, the same if you commit again):\n  approved: {sha}",
        *([f"or this one (the commit):\n  approved: {full}"] if alone else [])]))

def hook(stage):
    """git's reference-transaction: `old new ref` lines on stdin. Refusing at "prepared" stops the ref from moving."""
    branch, repo = "refs/heads/" + sys.argv[3], os.getcwd()
    for l in sys.stdin.read().splitlines() if stage == "prepared" else []:
        _, new, ref = l.split(" ", 2)
        early = ref == "ORIG_HEAD" and re.fullmatch(r"merge (\S+)", os.environ.get("GIT_REFLOG_ACTION", ""))
        if ref != branch and not early: continue
        old = text(repo, "rev-parse", "--verify", branch)   # git gives zeros when it packs refs or forces one
        if early:   # a merge writes ORIG_HEAD before it changes the files, and the branch after: refuse while the live files are still the old ones
            if text(repo, "rev-parse", "--symbolic-full-name", "HEAD") != branch: continue
            new = text(repo, "rev-parse", "--verify", early[1] + "^{commit}")
            if not ahead(repo, old, new): continue   # not a fast-forward: judged when its merge commit is made
        if new == old or not new.strip("0"): continue   # packing refs; git itself won't delete the branch that is checked out
        why = check(repo, old, new)
        if not early: print(f"Locked code: landing, {why}.", file=sys.stderr)

HOOK = """#!/bin/sh
# Locked code: this branch moves only with another agent's approval (core/landing_check.py, `hive help core`).
[ "$1" = prepared ] || exit 0
exec python3 -I "{me}" hook "$1" "{branch}"
"""
NAMES = """#!/bin/sh
# Names the committing agent on each commit, for core/landing_check.py.
case "$HIVE_NAME" in ''|*[!a-z0-9]*) exit 0 ;; esac
git interpret-trailers --in-place --if-exists addIfDifferent --trailer "Agent: $HIVE_NAME" "$1"
"""

def install(repo):
    repo = main_tree(repo); d = repo / ".git/hooks"
    branch = text(repo, "symbolic-ref", "--short", "HEAD")
    for name, body in (("reference-transaction", HOOK.format(me=Path(__file__).resolve(), branch=branch)), ("commit-msg", NAMES)):
        if (d / name).exists() and (d / name).read_text() != body: sys.exit(f"{d / name} is already there and says something else: look at it first")
        d.mkdir(exist_ok=True); (d / name).write_text(body); (d / name).chmod(0o755)
    print(f"{branch} in {repo} now needs another agent's approval to move")

def main():
    a = sys.argv[1:]
    try:
        if a[:1] == ["hook"] and len(a) == 3: hook(a[1])
        elif a[:1] == ["install"] and len(a) == 2: install(a[1])
        elif a[:1] == ["check"] and len(a) == 3: print("It can land:", check(a[1], text(main_tree(a[1]), "rev-parse", "HEAD"), text(a[1], "rev-parse", "--verify", a[2] + "^{commit}")))
        else: sys.exit(__doc__)
    except Refuse as e: sys.exit(f"Locked code: not landed, {e}\nWhy: `hive help core`, \"Who approves a merge\".")

if __name__ == "__main__": main()
