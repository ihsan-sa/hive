#!/usr/bin/env python3
"""staleclaims: find text that still states a retired fact as current. A design changes on a repo's default branch, and
the kb notes, the project docs and even comments on that branch keep the old fact. Each retired fact is one rule; the
sweep lists every line that states it without saying it is history, and can mark kb notes (never deletes, never edits a
project's files).

  staleclaims.py sweep [--json] [--rules FILE] [--mark] [--out FILE]   list hits in kb/ and on each rule's repo default branch
                                                         (--out: also write them, with the time, as JSON; the timer does this)
  staleclaims.py sources [--json]                          kb notes whose `Source: projects/X@SHA` moved on since

Rules: RULES (a JSON list) or --rules. One rule:
  {"id": "pll-tspc-div2", "repo": "projects/ece298a-pll", "pattern": "\\bTSPC\\b", "near": "", "since": "2026-11-10",
   "now": "a static master-slave /2", "current": "static master-slave"}
pattern: the retired fact (a regex, case-insensitive unless "case": true). near: optional regex that must also appear within WINDOW lines, to
scope a bare number. current: a regex the default branch must match, so a rule whose replacement is itself gone is
reported rather than trusted. A hit is history, not a claim, when a HISTORY word (replaced, until, earlier, no longer...) or
the rule's since date sits in the same sentence (which may wrap across lines; a neighbouring sentence does not count). A note opts one line out with <!-- stale-ok:ID --> on that line.

Source convention for kb notes: a line `Source: projects/X@SHA (YYYY-MM-DD)` says which commit the note was read from;
`sources` lists notes whose repo's default branch has moved past SHA, with how far, so they get re-read."""
import json, os, re, sys, time
from pathlib import Path

H = Path(os.environ.get("HIVE_HOME", Path.home()))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import plainfile, srcfresh  # noqa: E402

RULES = H / os.environ.get("STALECLAIMS_RULES", "projects/src-freshness/claims.json")
KB = H / "kb"
SKIP_KB = re.compile(r"(^|/)(_dropped|history)/")   # dropped notes and the old systems' digests are history by definition
WINDOW = 1
# Words that tell a sentence is history. Not "was", "first", "then", "before", "fixed": a current claim uses them too ("The
# first stage is a TSPC /2", "The divider, which was verified in PEX, is TSPC"; review in src-fresh-review), and a missed
# stale claim costs more than a listed history line.
HISTORY = re.compile(r"\b(had been|replac\w*|until|earlier|old|older|previous\w*|no longer|in place of|instead of|histor\w*|"
                     r"supersed\w*|retired|dropped|swapped|removed|used to|formerly|stale|outdated|was (?:a|an|the|once|still)\b)", re.I)
# A sentence end: . ! ? ; then space or line end, but not the dot of an abbreviation.
END = re.compile(r"(?<!\be\.g)(?<!\bi\.e)(?<!\bvs)(?<!\betc)(?<!\bcf)(?<!\bfig)(?<!\bno)[.!?;](?:\s|$)", re.I)
HEAD_OR_ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)]|#+)\s")
TEXT = re.compile(r"\.(md|tex|txt|rst|v|sv|py|yaml|yml|cir|sp|spice|json)$")
SOURCE = re.compile(r"^Source:\s*(?:~/)?(projects/[A-Za-z0-9_.+-]+)@([0-9a-f]{7,40})", re.M)
MARK_RE = re.compile(r"<!-- stale-claim:([\w.-]+) -->")


MAX = 16 << 20   # bytes of one note or rules file: a longer one would fill the memory


def _open(p, root=None, write=False):
    """A plain file agents can write, opened for reading (or WRITE: both), else OSError (plainfile.py)."""
    return plainfile.opened(p, root, "r+" if write else "r", "surrogateescape" if write else "ignore", MAX)


def _text(p, root=None):
    """The text of a plain file, "" when it isn't one."""
    try:
        with _open(p, root) as f: return f.read()
    except OSError: return ""


def _flat(x): return " ".join(str(x).split())   # a rule's words go into a note: never as lines of their own


def rules(path=None):
    p = Path(path) if path else RULES
    try:
        if path: r = json.loads(p.read_text())
        else:
            with _open(p) as f: r = json.load(f)
    except (OSError, ValueError) as e: sys.exit(f"staleclaims: cannot read rules {p}: {e}")
    return r if isinstance(r, list) else r.get("rules", [])


def _rx(s, case=False): return re.compile(s, 0 if case else re.I) if s else None


def hits_in(lines, rule, prose=False):
    """(line_no, line) of LINES that state RULE's retired fact as current. PROSE (kb notes): a match inside double quotes
    is a quotation of the old text (a to-do that names it), not a claim."""
    pat, near, since = _rx(rule["pattern"], rule.get("case")), _rx(rule.get("near")), rule.get("since")
    out = []
    for i, l in enumerate(lines):
        m = pat.search(l)
        if not m or f"stale-ok:{rule['id']}" in l or MARK_RE.search(l): continue
        if prose and (l[:m.start()].count('"') % 2 or l[:m.start()].count("\u201c") > l[:m.start()].count("\u201d")): continue
        if near and not near.search("\n".join(lines[max(0, i - WINDOW): i + WINDOW + 1])): continue
        sent = sentence(lines, i, m.start())
        if HISTORY.search(sent) or (since and since in sent): continue
        out.append((i + 1, l.strip()))
    return out


def sentence(lines, i, at):
    """The sentence holding column AT of line I: it may start on the line before and run on to the next one (a comment
    or a paragraph wraps), but stops at a sentence end, a blank line or a list item, so a neighbouring sentence that says
    "was" or "replaced" does not excuse this one."""
    l = lines[i]
    ends = [e.end() for e in END.finditer(l)]
    start = max([e for e in ends if e <= at], default=0)
    stop = min([e for e in ends if e > at], default=len(l))
    s = l[start:stop]
    if start == 0 and i > 0 and not HEAD_OR_ITEM.match(l):
        prev = lines[i - 1]
        if prev.strip() and not re.match(r"^\s*#", prev) and not re.search(r"[.!?;]\s*$", prev):   # a heading is not the sentence's start
            cut = [e.end() for e in END.finditer(prev)]
            s = prev[max(cut, default=0):] + " " + s
    if stop == len(l) and i + 1 < len(lines) and not re.search(r"[.!?;]\s*$", l):
        nxt = lines[i + 1]
        if nxt.strip() and not HEAD_OR_ITEM.match(nxt):
            e = END.search(nxt)
            s += " " + (nxt[:e.end()] if e else nxt)
    return s


def kb_files():
    for p in sorted(KB.rglob("*.md")):
        r = str(p.relative_to(KB))
        if not SKIP_KB.search(r): yield p


def branch_files(top, ref):
    """(path, text) of each text file on REF of the checkout TOP, read from git (no worktree needed)."""
    ls = srcfresh.git(top, "ls-tree", "-r", "--name-only", ref, timeout=30) or ""
    for f in ls.splitlines():
        if not TEXT.search(f) or re.search(r"(^|/)logs?/", f): continue   # logs are run records: dated by nature
        t = srcfresh.git(top, "show", f"{ref}:{f}", timeout=10)
        if t is not None: yield f, t


def sweep(rs, mark=False):
    """{"rules": [...], "hits": [{rule, where, file, line, text, marked}]}. where is "kb" or "repo@ref"."""
    out, checked = [], []
    kbt = {p: _text(p, KB) for p in kb_files()}
    for rule in rs:
        info = {"id": rule["id"], "repo": rule.get("repo"), "ok": True}
        top = srcfresh.checkout_root(rule["repo"]) if rule.get("repo") else None
        ref = srcfresh.default_ref(top) if top else None
        info["ref"] = ref
        if rule.get("current") and top and ref:
            found = srcfresh.git(top, "grep", "-q", "-i", "-E", rule["current"], ref, "--", timeout=30)
            if found is None: info["ok"] = False; info["why"] = f"{ref} no longer says {rule['current']!r}: check the rule before trusting it"
        checked.append(info)
        for p, t in kbt.items():
            for n, l in hits_in(t.splitlines(), rule, prose=True):
                out.append({"rule": rule["id"], "where": "kb", "file": str(p.relative_to(H)), "line": n, "text": l[:240],
                            "marked": f"<!-- stale-claim:{rule['id']} -->" in t})
        if top and ref:
            for f, t in branch_files(top, ref):
                for n, l in hits_in(t.splitlines(), rule):
                    out.append({"rule": rule["id"], "where": f"{srcfresh.rel(top)}@{ref}", "file": f, "line": n, "text": l[:240], "marked": False})
    res = {"rules": checked, "hits": out}
    if mark: res["marked_now"] = mark_kb(rs, out)
    return res


def mark_kb(rs, hits):
    """Put one note under the title of each kb file with a hit, per rule, once. Returns the files changed."""
    by = {r["id"]: r for r in rs}
    files = {}
    for h in hits:
        if h["where"] == "kb" and not h["marked"]: files.setdefault(h["file"], {}).setdefault(h["rule"], []).append(h["line"])
    done, day = [], time.strftime("%Y-%m-%d")
    for f, rmap in files.items():
        p = H / f
        try: fh = _open(p, KB, write=True)
        except OSError: continue
        with fh: _mark_one(fh, rmap, by, day)
        done.append(f)
    return done


def _mark_one(fh, rmap, by, day):
    """Put the notes for one kb file in it, through the handle that was checked."""
    lines = fh.read().splitlines(keepends=True)
    at = 1 if lines and lines[0].startswith("#") else 0
    gap = at < len(lines) and not lines[at].strip()
    k = (1 if at else 0) + len(rmap) + (0 if gap else 1)   # lines this adds above the hits: the note gives their new numbers
    notes = []
    for rid, ns in rmap.items():
        r = by[rid]
        top = srcfresh.checkout_root(r["repo"]) if r.get("repo") else None
        fresh = srcfresh.fresh_for(top) if top else None
        where = f"{fresh} (a fresh copy of {_flat(r['repo'])}'s default branch)" if fresh else f"{_flat(r.get('repo', 'the repo'))}'s default branch"
        ns = [n + k if n > at else n for n in ns]
        notes.append(f"> **Possibly stale** (sweep {day}): line{'s' if len(ns) > 1 else ''} {', '.join(map(str, ns[:6]))} "
                     f"state{'' if len(ns) > 1 else 's'} a fact retired on {_flat(r.get('since', '?'))}; now: {_flat(r.get('now', '?'))}. "
                     f"Check against {where}. <!-- stale-claim:{_flat(rid)} -->\n")
    lines[at:at] = (["\n"] if at else []) + notes + ([] if gap else ["\n"])
    fh.seek(0); fh.write("".join(lines)); fh.truncate()   # it only ever grows


def sources():
    """kb notes with a Source line whose repo's default branch has moved past the cited commit."""
    out = []
    for p in kb_files():
        t = _text(p, KB)
        for m in SOURCE.finditer(t):
            top = srcfresh.checkout_root(m.group(1))
            ref = srcfresh.default_ref(top) if top else None
            if not ref: continue
            n = srcfresh.git(top, "rev-list", "--count", f"{m.group(2)}..{ref}")
            if n is None: out.append({"file": str(p.relative_to(H)), "repo": m.group(1), "sha": m.group(2), "ref": ref, "behind": None, "why": "commit not found"})
            elif int(n): out.append({"file": str(p.relative_to(H)), "repo": m.group(1), "sha": m.group(2), "ref": ref, "behind": int(n)})
    return out


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(prog="staleclaims")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s1 = sub.add_parser("sweep"); s1.add_argument("--json", action="store_true"); s1.add_argument("--rules"); s1.add_argument("--mark", action="store_true"); s1.add_argument("--out")
    s2 = sub.add_parser("sources"); s2.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if a.cmd == "sources":
        rows = sources()
        print(json.dumps(rows, indent=1) if a.json else "\n".join(f"{r['file']}: {r['repo']}@{r['sha']} is {r['behind']} behind {r['ref']}" for r in rows))
        return 1 if rows else 0
    res = sweep(rules(a.rules), mark=a.mark)
    if a.out:
        o = Path(a.out); o.parent.mkdir(parents=True, exist_ok=True); tmp = o.with_suffix(".tmp")
        tmp.write_text(json.dumps({"at": int(time.time()), **res}, indent=1) + "\n"); tmp.replace(o)
    if a.json: print(json.dumps(res, indent=1)); return 1 if res["hits"] else 0
    for r in res["rules"]:
        if not r["ok"]: print(f"rule {r['id']}: {r['why']}")
    for h in res["hits"]:
        print(f"{h['rule']}  {h['where']:<34} {h['file']}:{h['line']}{'  (marked)' if h['marked'] else ''}  {h['text'][:150]}")
    for f in res.get("marked_now") or []: print(f"marked {f}")
    return 1 if res["hits"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
