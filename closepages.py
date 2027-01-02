#!/usr/bin/env python3
"""The pages that still call a thing open, handed to the run that reads the person's post closing it.

2027-01-02 (K290, projects/hive-meta/find-follow-by-source.md): of the person's closing posts since 15 December, six still had a page among the
first 3 `kb find` hits that called the thing open (two merged PRs, an installed reviewer, a profile that "isn't live yet", two job
applications that were a no). An agent had listed one of those applications as open nine days after the person sent the refusal. Whoever
read the closing post was never shown the page. Words are not enough to find it (`kb recall` shares words): this looks for the exact
thing, a PR number with its repo, a commit or sha, the ask's own post id, or the name in front of "said no", on a line that also says it waits.

note(posts, by_id) -> text or "". Nothing on any error, and never longer than LIMIT_S: a search must not hold up a start or a delivery.
"""
import json, os, re, subprocess
from pathlib import Path

HOME = Path.home()
LIMIT_S, MOST, NEAR = 5, 5, 130
NO = re.compile(r"(?i)\b((?:[\w&.'-]+ ){1,3}?)(?:was|is|were|are|said|says|told me|came back)(?: a| us| me)?(?: no\b(?! (?:more|longer|idea|problem|need|one))| rejected| rejection| declined)|\b((?:[\w&.'-]+ ){1,3}?)(?:rejected|declined|turned down) (?:me|us)\b")
YES = re.compile(r"(?im)^[\s`>*]*(?:yes|approved)\b[:,]\s*(.+)$")
SHORT = re.compile(r"(?i)^\W*(?:approved?|confirm(?:ed)?|yes|skip this|drop (?:it|this|all)|cancel(?:led| it| this)?|not doing (?:it|this))\W*$")
REPLY = re.compile(r"reply to message (\d\d[0-9a-f]{10})\b")
PR = re.compile(r"(?i)(?:\b([\w.-]+/[\w.-]+)\s+)?\bPR\s*#?(\d+)(?:\s+(?:on|in|of)\s+([\w.-]+/[\w.-]+))?")
SHA = re.compile(r"\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,64}\b")
STATE = re.compile(r"(?i)\bnothing (?:here )?is (?:live|installed|sent)|\bnot (?:live|installed|merged|sent) yet|\bstill open\b")   # a page's own state line, up to 2 lines off
OPEN = re.compile(r"(?i)\b(?:waits?|waiting|pending|still open|not (?:live|sent|merged|landed|installed|done|published)(?: yet)?|nothing is (?:live|installed|sent)|no answer|"
                  r"next(?: step)?:|needs? (?:your|the person's|their) (?:word|yes|go|ok)|the person's word|if they advance|invited you|ask(?:ed)? (?:the person|dec)|- \[ \])")
# records of a day, copies and test material: nobody reads them for the state of a thing, and they must not be rewritten
SKIP = ("**/evidence/**", "**/replay/**", "**/frozen/**", "**/away_posts/**", "**/round*/**", "**/*sheet*.md", "**/private/**", "**/library-outbox/**", "**/_drafts/**",
        "**/node_modules/**", "**/copy/**", "**/judge/**", "**/blind*/**", "**/simuse/**", "**/close-audits/**", "**/friction/**", "**/held-asks*")
STOP = set("the a an and or but so it its that this they them he she i we you was were is are said says told me us my our their to for of on in at yes no not "
           "also btw well ok yea yeah look already alread hive just then there what which answer".split())


def keys(post, by_id=None):
    """[(regex a line must match, words the page must hold too or None, what to call it)] for what a post of the person's closes."""
    text, out = str(post.get("text", "")), []
    m = REPLY.search(text); asked = str(post.get("reply_to") or (m[1] if m else ""))
    body = re.sub(r"^.*?web app\)\s*", "", text, flags=re.S) if m else text
    done = [l for l in YES.findall(body)]
    if SHORT.match(body) and asked:
        out.append((re.escape(asked), None, f"the ask {asked}"))
        done += YES.findall(str((by_id or {}).get(asked, {}).get("text", "")))
    for line in done:
        for repo, n, repo2 in PR.findall(line):
            r = repo or repo2
            if r: out.append((rf"(?:PR|pull)\W{{0,12}}(?:request )?#?{n}\b|/pull/{n}\b" if int(n) > 99 else re.escape(r) + r"\b", r.split("/")[1], f"{r} PR {n}"))
        for s in SHA.findall(line): out.append((s[:8], None, s[:9]))
    for a, b in NO.findall(body):
        w = [x for x in re.findall(r"[\w&'-]+", (a or b).lower()) if x not in STOP and len(x) > 2]
        if w and max(map(len, w)) > 4: out.append((r"(?i)\b" + r"\W+".join(map(re.escape, w)) + r"\b", None, " ".join(w)))
    seen = set()
    return [k for k in out if not (k[0] in seen or seen.add(k[0]))][:6]


def pages(ks, roots=None, limit=LIMIT_S):
    """[(path from home, line number, line, name)] that name one of the things and call it open. ks: [(key, closing post id)]. One search for
    them all: reading the folder is the slow part (0.5 s, several with a cold disk), not the patterns.
    --no-ignore-parent: with ~/.gitignore read from above the folders, ripgrep 15.1 came back empty in about 1 search of 4 (2027-01-02)."""
    roots = roots or [HOME / "projects", HOME / "kb"]
    try:
        r = subprocess.run(["rg", "--no-ignore-parent", "-nH", "--no-heading", "--null", "--max-filesize", "1M", "--max-columns", "3000", "-g", "*.md",
                            *(x for s in SKIP for x in ("-g", "!" + s)), *(x for (rx, _, _), _ in ks for x in ("-e", rx)), *map(str, roots)],
                           capture_output=True, text=True, errors="replace", timeout=limit)
    except (OSError, subprocess.SubprocessError): return []
    out, held = [], {}
    for l in r.stdout.splitlines():
        path, _, rest = l.partition("\0"); n, _, line = rest.partition(":")
        if not n.isdigit() or re.match(r"\s*- \[[xX~-]\]", line): continue
        if path not in held:
            try: held[path] = Path(path).read_text(errors="replace")
            except OSError: held[path] = ""
        t, at = held[path], int(n)
        beside = bool(STATE.search("\n".join(t.splitlines()[max(0, at - 3):at + 2])))
        for (rx, need, name), closing in ks:
            if closing in t or (need and need.lower() not in t.lower()): continue
            near = [line[max(0, m.start() - NEAR):m.end() + NEAR] for m in re.finditer(rx, line)]   # a goals line runs to 2,000 characters
            hit = next((x for x in near if OPEN.search(x)), near[0] if near and beside else None)
            if hit: out.append((os.path.relpath(path, HOME), at, hit.strip(), name)); break
    return sorted(out)


def note(posts, by_id=None, roots=None):
    """What to add to a delivery that holds a closing post of the person's: the lines that call the thing open, or ""."""
    try:
        ks = [(k, str(p.get("id"))) for p in posts if str(p.get("from", "")).lower() == "person" for k in keys(p, by_id)]
        got = pages(ks, roots) if ks else []
    except Exception: return ""
    if not got: return ""
    one = {}   # one line a page, and five pages: enough to act on
    for path, n, line, name in got: one.setdefault(path, (n, line))
    rows = [f"- {path}:{n}  {line[:260]}" for path, (n, line) in list(one.items())[:MOST]]
    more = f"\n({len(one) - MOST} more pages: search for the name.)" if len(one) > MOST else ""
    return ("\n\nThe person's post may close something (" + ", ".join(dict.fromkeys(g[3] for g in got)) + "). These lines of our pages read as if it is still open. When it is really closed, "
            "write the outcome, the date and the post id beside each one you may edit, before you end. A page that only records what was true that day can stay:\n" + "\n".join(rows) + more)


def board(ids, path=None, tail=40_000_000):
    """{id: post} for the few posts a reply answers, read from the board's tail."""
    ids, out = {i for i in ids if i}, {}
    if not ids: return out
    with open(path or HOME / "board.jsonl", "rb") as f:
        f.seek(max(0, f.seek(0, 2) - tail))
        for raw in f:
            if not any(i.encode() in raw for i in ids): continue
            try: p = json.loads(raw)
            except ValueError: continue
            if p.get("id") in ids: out[p["id"]] = p
    return out


def for_posts(posts):
    """note() with the posts they answer looked up; what the starter and the inbox hook call."""
    try:
        mine = [p for p in posts if str(p.get("from", "")).lower() == "person"]
        if not mine: return ""
        asked = [str(p.get("reply_to") or "") or (m[1] if (m := REPLY.search(str(p.get("text", "")))) else "") for p in mine]
        return note(mine, board(asked))
    except Exception: return ""
