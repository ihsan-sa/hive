#!/usr/bin/env python3
"""Person gotchas: what the hive already learned does not work for the person (their devices, accounts, past corrections), checked
at the point of need instead of left in a note nobody thinks to search.

2026-12-12: an agent handed the person a bare `ssh -L ... USER@HOST` for their laptop. On 2026-11-05 the hive had learned that a
bare `ssh` there is an old client that cannot negotiate a key exchange, and which account the laptop's key opens; the
lesson sat in a board thread and later a kb page, and nobody looked (thread person-fact-recall). Recall on the incoming message
(`kb recall`) can't catch this kind: the person's question ("can I see the sim?") shares no word with the fact; only the answer
does ("ssh -L"). So the rules are matched against what an agent is about to post, as the person will read it: the app shows a plain
UTC or Toronto time on their own clock (localtime.py), and leaves `code` as written.

The rules live outside core, in RULES (~/kb/person-gotchas.md: the person's facts never ship with core's export). One rule:

    ## short-id
    when: REGEX        the post holds an instruction this rule is about (Python re, searched in the whole text, code included)
    unless: REGEX      optional: the post already follows the fix
    ask: REGEX         optional: a person's incoming message that should bring the fact to the agent before it answers
    fact: ...          what is true for the person (one line)
    fix: ...           what to write instead (one line)
    level: warn        optional: this rule only warns, even when hive post refuses (a rule whose regex reads prose, not a command)
    hold: to-person    optional, with level warn: still refuse when the post goes to the person themselves (to_person()), warn otherwise
    agents: skip       optional: what the post says to an agent ("@a1234 please ...", "For `a1234`: ...") is not judged by this rule. Leave it out
                       of a rule about a command or a fact: agents pass those on to the person
    learned: ...       where it was learned and missed (thread or post ids, dates)
    hit: TEXT          example post that must trigger (one or more; `hive gotchas test` runs them)
    pass: TEXT         example post that must not trigger (one or more)

Used by hive post (check before an agent's post lands in a thread the person is in; config.json "person_gotchas": "off", "warn" or
"refuse"), by the inbox hook and the starter (note(): the fact handed to an agent along with a person's message that matches `ask:`),
and by `hive gotchas list|test|check`. Every function here returns nothing on any error: a broken rules file never stops a post.
"""
import json, os, re, sys, time
from pathlib import Path

HOME = Path.home()
RULES = Path(os.environ.get("HIVE_GOTCHAS") or HOME / "kb" / "person-gotchas.md")
STATE = HOME / ".hive"
LOG = STATE / "gotchas.jsonl"
FIELDS = ("when", "unless", "ask", "level", "hold", "agents", "fact", "fix", "learned", "hit", "pass")
MULTI = ("hit", "pass")
FIELD = re.compile(r"^(" + "|".join(FIELDS) + r"):\s?(.*)$")


def parse(text):
    """The rules in a gotchas file, and the problems found (bad regex, missing field). A rule with a problem is left out."""
    rules, errs, cur = [], [], None
    def close():
        if cur is None: return
        miss = [f for f in ("when", "fact", "fix") if not cur.get(f)]
        if miss: errs.append(f"{cur['id']}: missing {', '.join(miss)}"); return
        for f in ("when", "unless", "ask"):
            if cur.get(f):
                try: cur[f + "_re"] = re.compile(cur[f])
                except re.error as e: errs.append(f"{cur['id']}: bad {f}: {e}"); return
        rules.append(cur)
    in_fence = False
    for line in text.splitlines():
        if line.startswith("```"): in_fence = not in_fence; continue
        if in_fence: continue
        if line.startswith("## "):
            close(); cur = {"id": line[3:].strip(), "hit": [], "pass": []}; continue
        if cur is None: continue
        m = FIELD.match(line)
        if not m: continue
        k, v = m.group(1), m.group(2).strip()
        if k in MULTI: cur[k].append(v.replace("\\n", "\n"))
        else: cur[k] = v
    close()
    return rules, errs


def load(path=None):
    try: return parse(Path(path or RULES).read_text())
    except (OSError, UnicodeDecodeError): return [], []


# A matched line that tells the person not to do it, quotes it as the old mistake, or reports what an agent itself ran is not an
# instruction to them (review of 2026-12-12: "Don't run `ssh USER@HOST`", "On the server I ran ssh ...", "I tested from the other box").
# Read on the line that holds the match and the line before it (a fence opener's lead-in: "The old line, which fails:").
NOT_FOR_THEM = re.compile(r"(?i)\b(?:don'?t|do not|never|instead of|not this|no longer|stop using|the old (?:line|command|one)|"
                          r"(?:which|that|it) (?:fails|failed|broke)|was wrong|wrong line|mistake|"
                          r"i (?:ran|tested|tried|checked)|we (?:ran|tested|tried))\b")
CAP = 50000   # characters read: the rules' lazy parts are bounded, and a post longer than this is a log, not an instruction
MOST = 20     # matches looked at per rule


def lead(text, at):
    """The line that holds offset `at`, and the non-fence line before it."""
    a = text.rfind("\n", 0, at) + 1; b = text.find("\n", at); line = text[a:b if b >= 0 else len(text)]
    prev = text[:max(a - 1, 0)].rstrip("\n").split("\n")
    while prev and prev[-1].lstrip().startswith("```"): prev.pop()
    return line + "\n" + (prev[-1] if prev and a else "")


# A closing line quoted whole in backticks: the keeper's briefs show "`Waiting: the sim, about 04:20 UTC`" as a line to write (12-26).
QUOTED_LINE = re.compile(r"(?i)`[ \t]*(?:next|done|blocked|needs the person|waiting|told to stop|decided):[^`\n]*`")


def quoted(text, m):
    """Whether match m sits inside a "..." or “...” quote on its line, or in a closing line quoted in backticks (QUOTED_LINE) with other
    words around it: words reported, not said (12-12: this project's own result post quoted the career phrase in a table and tripped the rule)."""
    a = text.rfind("\n", 0, m.start()) + 1; b = text.find("\n", m.end()); b = len(text) if b < 0 else b
    before, inside, after = text[a:m.start()], m.group(0).strip(), text[m.end():b]
    for q in QUOTED_LINE.finditer(text, a, b):
        if q.start() < m.start() and m.end() < q.end() and re.search(r"\w", text[a:q.start()] + text[q.end():b]): return True
    if '"' in inside or "“" in inside: return False
    return (before.count('"') % 2 == 1 and '"' in after) or (before.rfind("“") > before.rfind("”") and "”" in after)


def as_read(text, now=None):
    """The post as the person reads it: its UTC and Toronto times on their clock, as the app shows them. As written if that can't be done."""
    try:
        here = str(Path(__file__).resolve().parent)
        if here not in sys.path: sys.path.insert(0, here)
        import localtime
        return localtime.here_times(text, time.time() if now is None else now)
    except Exception: return text


# What a post says to an agent, not to the person: a paragraph or list item that opens on its @name, or on "For `a1234`:".
ONE = r"(?:[acfw][0-9a-f]{4,}|rootwarden|reviewer)"
ANY = rf"(?:{ONE}|hives|nightly|new|claude|codex|free|astra|opus|sonnet|haiku|fable)"   # words only an @ makes a name
ADDRESS = re.compile(rf"[ \t>*_#-]*(?:\d+[.)][ \t]+)?[*_]*(?:(?:@{ANY}(?![\w-]|['’]s)[*_]*(?:,?[ \t]+(?:and[ \t]+)?(?=@))?)+|"
                     rf"(?i:for you,?|(?:note[ \t]+)?(?:for|to))[ \t]+[*_]*`?@?{ONE}`?(?:(?:,|[ \t]+and)[ \t]+`?@?{ONE}`?)*(?![\w-]|['’]s)[*_]*[ \t]*[:,])")
ABOUT = re.compile(r"[ \t]+(?:is|are|was|were|has|had|will|can|does|did|says|said|[a-z]+ed)\b")   # "@a1234 finished it" is told to the person ...
YOU = re.compile(r"(?i)\b(?:you|your|please)\b")   # ... unless the paragraph turns to the agent ("@a1234 is your run done?")
ITEM = re.compile(r"[ \t]*(?:[-*+]|\d+[.)])[ \t]")
LED = re.compile(r"[ \t]*(?:[-*+][ \t]|\d+[.)][ \t]|```|>|\|)")   # what a paragraph that ends in a colon leads in to
CLOSING = re.compile(r"(?i)[ \t>*_-]*(?:done|blocked|needs the person|waiting|told to stop|decided)[*_]*:")   # they read these in the status bar


def to_agents(text):
    """A byte per character, 1 where the text is said to an agent. Not a line that names the person or closes the post, and nothing
    under a line that holds only the name ("@a1234", then the next line)."""
    said, blocks, cur, fence, pos = bytearray(len(text)), [], None, False, 0
    for line in text.split("\n"):
        if line.lstrip().startswith("```"): fence = not fence
        elif not fence and not line.strip(): cur = None; pos += len(line) + 1; continue
        elif not fence and ITEM.match(line): cur = None
        if cur is None: cur = []; blocks.append(cur)
        cur.append((pos, line)); pos += len(line) + 1
    led = None   # after an agent's paragraph that ends in a colon: the indent its list items are deeper than
    for b in blocks:
        first, whole = b[0][1], "\n".join(l for _, l in b)
        depth, colon = len(first) - len(first.lstrip()) if ITEM.match(first) else -1, whole.rstrip(" \t*_").endswith(":")
        m = ADDRESS.match(first)
        if m: mine = bool(re.search(r"\w", first[m.end():]) or first.rstrip(" \t*_").endswith(":")) and not (ABOUT.match(first, m.end()) and not YOU.search(whole))
        else: mine = led is not None and bool(LED.match(first)) and not 0 <= depth <= led
        if mine and names_them(whole): mine = False
        led = None if not mine else led if not m else depth if colon else None
        for at, line in b if mine else ():
            if not CLOSING.match(line): said[at:at + len(line)] = b"\1" * len(line)
    return said


def matches(text, rules=None, now=None, shown=True):
    """The rules with a `when` match in the text that is not on a not-for-them line (NOT_FOR_THEM), and whose `unless` is not in it. The text
    is judged as the person reads it at `now` (as_read), or as written with shown=False (a web page)."""
    if rules is None: rules = load()[0]
    text = (text or "")[:CAP]
    if shown: text = as_read(text, now)
    out, said = [], None
    for r in rules:
        try:
            if r.get("unless_re") and r["unless_re"].search(text): continue
            looked = 0
            for m in r["when_re"].finditer(text):
                if r.get("agents") == "skip":
                    if said is None: said = to_agents(text)
                    if said[m.end() - len(m.group(0).lstrip())]: continue
                looked += 1
                if looked > MOST: break
                # a rule whose own match holds the word ("they don't take students") is about that prose, so the line test is skipped
                if r.get("level") == "warn" and quoted(text, m): continue   # prose rules only: a command rule fires inside bash -lc "..."
                if NOT_FOR_THEM.search(m.group(0)) or not NOT_FOR_THEM.search(lead(text, m.start() + (1 if text[m.start():m.start() + 1] in "\n" else 0))):
                    out.append(r); break
        except Exception: pass
    return out


def asked(text, rules=None):
    """The rules whose `ask` is in a person's incoming message."""
    if rules is None: rules = load()[0]
    return [r for r in rules if r.get("ask_re") and r["ask_re"].search(text or "")]


FOR_YOU = re.compile(r"(?im)^\W{0,4}for you\b|@person\b")
FOR_AGENT = re.compile(rf"(?m)^\W{{0,4}}(?i:for you),?[ \t]+[*_]*`?@?{ONE}`?[*_]*[ \t]*(?=[:,]|$)")   # "**For you, `a1234`**"


def names_them(text):
    """Whether the text itself names the person: @person or a For you line. A backticked `@person` names them, it doesn't ping them."""
    return bool(FOR_YOU.search(re.sub(r"`[^`\n]*`", " ", FOR_AGENT.sub(" ", text or ""))))


def person_thread(thread, board, to=(), text=""):
    """Whether the person reads this post: it names them (--to person, @person, a For you: line), or the person has posted in its thread."""
    if "person" in [str(t).lstrip("@").lower() for t in to or ()]: return True
    if names_them(text): return True
    if not thread: return False
    try:
        for p in board:
            if p.get("thread") == thread and str(p.get("from", "")).lower() == "person": return True
    except Exception: return False
    return False


HOLD_WINDOW = 6 * 3600   # a person post older than this, unanswered, no longer makes the next agent post a reply to them


def to_person(thread, board, to=(), text="", who="", now=None):
    """Whether the post goes to the person, not just past them: it names them (--to person, a For you: line), or the person
    posted in this thread within HOLD_WINDOW before it. 2026-12-18..21 replay: the 3 times-rule hits that reached the person all
    came within 20 min of their post (one a result after a "taking this" reply, one a correction); the other 40 came hours or
    days after, as agents' notes in threads the person once posted in. `who` is kept for callers; it does not change the answer."""
    if "person" in [str(t).lstrip("@").lower() for t in to or ()]: return True
    if names_them(text): return True
    if not thread: return False
    try:
        from datetime import datetime
        last_p = None
        for p in board:
            if p.get("thread") == thread and str(p.get("from", "")).lower() == "person" and p.get("at"): last_p = p["at"]
        if not last_p: return False
        t = now if now is not None else time.time()
        return t - datetime.fromisoformat(last_p).timestamp() <= HOLD_WINDOW
    except Exception: return False


def say(hits, refused):
    head = ("hive post: nothing posted. This thread is the person's, and the post gives them an instruction the hive already learned "
            "does not work for them:" if refused else
            "hive post: posted, but check it: the post gives the person an instruction the hive already learned does not work for them:")
    lines = [head]
    for r in hits:
        lines.append(f"- [{r['id']}] {r['fact']}\n  Write instead: {r['fix']}" + (f"\n  (learned: {r['learned']})" if r.get("learned") else ""))
    if refused:
        lines.append("Fix the post and send it again. If the line is not for the person to run (a command for the hive's own machine, a quote of the old "
                     f"mistake), say so on its line (\"I ran\", \"don't run\") or post again with --as-written. The rules: {RULES.relative_to(HOME) if RULES.is_relative_to(HOME) else RULES}.")
    else:
        lines.append("If it was meant for them, post a corrected line now.")
    return "\n".join(lines)


def check_post(text, thread, board, to=(), mode="warn", who="", as_written=False, now=None):
    """(message, refuse) for an agent's post, or None. mode off/warn/refuse; refuse only in the person's threads and without --as-written,
    which turns a refusal into the warning (it never silences the fact: the review found it would have let every repeat through)."""
    try:
        if mode not in ("warn", "refuse"): return None
        hits = matches(text, now=now)
        if not hits: return None
        if callable(board): board = board()   # read the board only when a rule fired
        if not isinstance(board, (list, tuple)): board = list(board)   # read twice below (person_thread, to_person)
        if not person_thread(thread, board, to, text): return None
        refuse = mode == "refuse" and not as_written and (any(r.get("level") != "warn" for r in hits) or (
            any(r.get("hold") == "to-person" for r in hits) and to_person(thread, board, to, text, who, now)))
        log({"at": time.time(), "from": who, "thread": thread, "rules": [r["id"] for r in hits], "mode": mode, "as_written": as_written, "refused": refuse})
        return say(hits, refuse), refuse
    except Exception: return None


REPEAT = re.compile(r"\b(i (already|just) (told|said|showed|explained)|told you (this|that|before|already)|"
                    r"you should (have )?(remembered|known)|you should (remember|know) (this|that)( by now| already)?\s*[.!?]|you should remember\b|"
                    r"(don'?t|didn'?t) you remember|we('ve| have) (been over|done) this|(?:^|[.!?]\s+)(once|yet) again\b|"
                    r"for the (last|third|second|nth) time|how many times (do|have|must)|i keep (telling|saying)|as i (said|told you))", re.I | re.M)


def note(texts, rules=None):
    """Lines for an agent handed the person's messages `texts`: the facts whose `ask` matches, so the first answer is right, and when
    a message sounds like the person repeating a correction, an ask to file it as a rule (most repeats were never filed). "" if neither."""
    out = ""
    try:
        hits, seen = [], set()
        for t in texts:
            for r in asked(t, rules):
                if r["id"] not in seen: seen.add(r["id"]); hits.append(r)
        if hits:
            out = ("\n\nThe person's gotchas that may bear on this (kb/person-gotchas.md; hive post checks your answer against them):\n"
                   + "\n".join(f"- {r['fact']} Write instead: {r['fix']}" for r in hits[:4]))
        if any(REPEAT.search(t or "") for t in texts):
            out += ("\n\nThe person sounds like they are repeating something the hive should already know. After you answer, if it is a fact "
                    "about their devices, accounts or wishes that an agent could get wrong again, add a rule to kb/person-gotchas.md "
                    "(format at the top of core/gotchas.py; `hive gotchas test` checks it) so hive post catches the next repeat.")
    except Exception: return ""
    return out


def log(rec):
    try:
        STATE.mkdir(parents=True, exist_ok=True)
        with open(LOG, "a") as f: f.write(json.dumps(rec) + "\n")
    except OSError: pass


EXAMPLES_AT = 1797883200   # 2026-12-21 20:00 UTC: the examples read the same every night


def selftest(rules):
    """Each rule against its own hit: and pass: examples. A list of failures."""
    bad = []
    for r in rules:
        if not r["hit"]: bad.append(f"{r['id']}: no hit: example (a rule nobody has shown to fire)")
        for h in r["hit"]:
            if r not in matches(h, [r], EXAMPLES_AT): bad.append(f"{r['id']}: does not fire on its hit: {h[:80]!r}")
        for p in r["pass"]:
            if r in matches(p, [r], EXAMPLES_AT): bad.append(f"{r['id']}: fires on its pass: {p[:80]!r}")
    return bad


NIGHTLY_THREAD = "person-fact-recall"


def nightly(rules, errs, dry=False, post=None):
    """Run `test`; on a problem (exit 1 with --dry-run), post the FAIL lines to the thread so a broken rule (dropped silently at post time) is seen.
    Clean runs post nothing. `post(body)` is for tests; else `hive post --thread person-fact-recall` with the body on stdin."""
    bad = errs + selftest(rules)
    if not bad: print(f"ok: {len(rules)} rules"); return 0
    body = (f"Nightly `hive gotchas test` on {RULES}: {len(bad)} problem(s). A rule with a problem is left out of the "
            "post-time check until fixed:\n" + "\n".join("- " + b for b in bad)
            + f"\nFix the rule in the file, then `hive gotchas test` should print 0 problems.\n")
    print(body)
    if dry: return 1
    if post: post(body); return 0
    import subprocess   # 0 once posted: the unit's OnFailure alert is for a failure to post, not a second copy of this one
    hive = os.environ.get("HIVE_BIN") or str(HOME / ".local" / "bin" / "hive")
    return subprocess.run([hive, "post", "--thread", NIGHTLY_THREAD], input=body, text=True, timeout=120).returncode


def main(argv):
    cmd = argv[0] if argv else "list"
    rules, errs = load()
    if cmd == "list":
        for r in rules: print(f"{r['id']}: {r['fact']}")
        for e in errs: print("problem: " + e, file=sys.stderr)
        return 1 if errs else 0
    if cmd == "test":
        bad = errs + selftest(rules)
        for b in bad: print("FAIL " + b)
        print(f"{len(rules)} rules, {sum(len(r['hit']) + len(r['pass']) for r in rules)} examples, {len(bad)} problems")
        return 1 if bad else 0
    if cmd == "nightly":   # the hive-gotchas-test timer: test, and post any failure to the thread (silent when clean)
        return nightly(rules, errs, dry="--dry-run" in argv)
    if cmd == "check":   # hive gotchas check < post.txt: which rules a text would trip. A web page goes past the app, so its times are judged as written
        text = sys.stdin.read(); hits = matches(text, rules, shown=not re.match(r"\s*<[!a-z]", text, re.I))
        for r in hits: print(f"{r['id']}: {r['fact']}\n  Write instead: {r['fix']}")
        return 1 if hits else 0
    print("hive gotchas list | test | nightly [--dry-run] | check < text", file=sys.stderr); return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
