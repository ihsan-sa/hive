#!/usr/bin/env python3
"""Walls: what an agent could not open, read or do for want of a tool, a key, a login or a page. Three parts:

  note()      the inbox hook calls it after each command. When the output shows a wall somebody has already found the way through, the
              agent is told that way at once, one time per run and wall. A page its web-fetch helper couldn't read is told to the agent itself. The walls are rules in RULES (~/kb/walls.md), outside core.
  hive keys     the saved keys by NAME, with what each opens and how to use it (~/kb/saved-keys.md). It never opens a key file.
  hive wall     files a wall nobody has the way through yet as an open ask with no owner (asks.jsonl, kind leftover), so `hive asks check`
              puts it in front of the keeper. The same missing thing filed again is added to the open entry.

A rule in the walls file:

    ## short-id
    cmd: REGEX      the command (or the page address) must match: reading a file that quotes an error is no wall
    when: REGEX     what the output says. `{1}` in say is its first group
    say: ...        the way through (one line)
    hit: CMD => OUTPUT     example that must fire (one or more; `hive wall --test` runs them)
    pass: CMD => OUTPUT    example that must not

A key's note: `## file-name`, then `opens:`, `use:`, optional `words:` (other words to find it by) and `where:` (its folder, if not KEY_DIRS).

Every function the hook or `hive post` calls returns "" on any error: a broken rules file never stops a tool call or a post.
"""
import datetime as dt, json, os, re, sys, time
from pathlib import Path

HOME = Path.home()
STATE = Path(os.environ.get("HIVE_WALLS_STATE") or HOME / ".hive")
RULES = Path(os.environ.get("HIVE_WALLS") or HOME / "kb" / "walls.md")
KEYS = Path(os.environ.get("HIVE_SAVED_KEYS") or HOME / "kb" / "saved-keys.md")
KEY_DIRS = [Path(p) for p in os.environ["HIVE_KEY_DIRS"].split(":")] if os.environ.get("HIVE_KEY_DIRS") else [
    HOME / ".config/hive/secrets", HOME / ".config/hive", HOME / ".config/hive/github"]
CAP = 20000     # characters of output read, half from each end: an error is at the start or the end
FIELD = re.compile(r"^(cmd|when|say|hit|pass|opens|use|words|where):\s?(.*)$")


def sections(path):
    """[{id, field: value, hit: [], pass: []}] from a `## id` + `field: value` file."""
    out, cur, fence = [], None, False
    for line in Path(path).read_text().splitlines():
        if line.startswith("```"): fence = not fence; continue
        if fence: continue
        if line.startswith("## "): cur = {"id": line[3:].strip(), "hit": [], "pass": []}; out.append(cur); continue
        m = FIELD.match(line) if cur is not None else None
        if not m: continue
        k, v = m.group(1), m.group(2).strip()
        if k in ("hit", "pass"): cur[k].append(v.replace("\\n", "\n"))
        else: cur[k] = v
    return out


def rules(path=None):
    """(rules, problems). A rule with a problem is left out."""
    good, bad = [], []
    try: got = sections(path or RULES)
    except (OSError, UnicodeDecodeError): return [], []
    for r in got:
        miss = [f for f in ("cmd", "when", "say") if not r.get(f)]
        if miss: bad.append(f"{r['id']}: missing {', '.join(miss)}"); continue
        try: r["cmd_re"], r["when_re"] = re.compile(r["cmd"]), re.compile(r["when"])
        except re.error as e: bad.append(f"{r['id']}: bad regex: {e}"); continue
        good.append(r)
    return good, bad


def find(cmd, out, rs=None):
    """[(rule, its way through)] for a command and its output."""
    if len(out) > CAP: out = out[:CAP // 2] + "\n" + out[-CAP // 2:]
    hits = []
    for r in rules()[0] if rs is None else rs:
        m = r["cmd_re"].search(cmd) and r["when_re"].search(out)
        if m: hits.append((r, r["say"].replace("{1}", (m.group(1) or "") if m.re.groups else "")))
    return hits


def text_of(payload):
    """What the tool printed, from either hook event: a string, or a dict of strings (stdout, stderr, result, error)."""
    out = []
    for v in (payload.get("tool_response"), payload.get("error")):
        if isinstance(v, str): out.append(v)
        elif isinstance(v, dict): out += [x for x in v.values() if isinstance(x, str)]
    return "\n".join(out)


READER = "web-fetch"   # the helper that reads a page for an agent. It has no shell, so a way through is no use to it
PAGE_TOOL = "mcp__page__read_page"   # its second way to read a page, when the research module's own web-fetch.md is in place
HELD = 180   # seconds a page waits before the agent is told, so the helper can try that second way first


def owed_file(name, run):
    return STATE / "walls-owed" / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(run))}"


def owe(name, run, url, hits):
    """The page helper hit these walls: keep them for the agent that started it, which can run the way through."""
    f = owed_file(name, run); f.parent.mkdir(parents=True, exist_ok=True)
    with f.open("a") as fh: fh.write("".join(json.dumps({"at": time.time(), "url": url, "rule": r["id"], "say": way}) + "\n" for r, way in hits))


def second_way():
    try: return PAGE_TOOL in (HOME / ".claude/agents" / f"{READER}.md").read_text()
    except OSError: return False


def take_owed(name, run):
    """{(rule, way): [pages]} the page helper couldn't read, each page told once a run. A page it then tried its second way isn't told:
    it was read, or `research fetch` would fail the same way."""
    f = owed_file(name, run)
    if not f.exists(): return {}
    mine = f.with_name(f"{f.name}.{os.getpid()}")
    try: f.rename(mine)   # two calls ending together: one takes it
    except OSError: return {}
    rows = [json.loads(l) for l in mine.read_text().splitlines()]; mine.unlink()
    tried = {d["url"] for d in rows if d.get("tried")}; rows = [d for d in rows if d["url"] not in tried]
    if second_way():
        young = [d for d in rows if time.time() - d.get("at", 0) < HELD]; rows = [d for d in rows if d not in young]
        if young:
            with f.open("a") as fh: fh.write("".join(json.dumps(d) + "\n" for d in young))
    told = f.with_name(f.name + ".told"); old = set(told.read_text().split("\n")) if told.exists() else set()
    out = {}
    for d in rows:
        if d["url"] in old: continue
        old.add(d["url"]); out.setdefault((d["rule"], d["say"]), []).append(d["url"])
    told.write_text("\n".join(old))
    return out


def note(name, run, payload):
    """The way through a known wall this command just hit, once per run and rule. "" otherwise. A page the web-fetch helper couldn't
    read is told to the agent that started the helper, at its next tool call, by address."""
    try:
        if not name: return ""
        tool, helper = payload.get("tool_name"), payload.get("agent_id")
        ti = payload.get("tool_input") or {}
        cmd = str(ti.get("command") or "") if tool == "Bash" else "WebFetch " + str(ti.get("url") or "") if tool == "WebFetch" else ""
        if re.search(r"\bh2 (?:post|wall)\b", cmd): return ""   # never ride on a post: its own notes matter more
        hits = find(cmd, text_of(payload)) if cmd else []
        if helper and payload.get("agent_type") == READER:
            if hits: owe(name, run, str(ti.get("url") or ""), hits)
            if tool == PAGE_TOOL and (f := owed_file(name, run)).exists():
                with f.open("a") as fh: fh.write(json.dumps({"url": str(ti.get("url") or ""), "tried": True}) + "\n")
            return ""
        say, told = [], []
        for r, way in hits:
            mark = STATE / "walls-seen" / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(run))}-{re.sub(r'[^0-9A-Za-z-]', '', r['id'])}"
            if mark.exists(): continue
            mark.parent.mkdir(parents=True, exist_ok=True); mark.touch()
            told.append(r["id"]); say.append(way)
        for (rule, way), urls in ({} if helper else take_owed(name, run)).items():
            told.append(rule); say.append("your page helper couldn't read " + ", ".join(urls[:5]) + (f" and {len(urls) - 5} more" if len(urls) > 5 else "") + ". " + way)
        if not say: return ""
        with (STATE / "walls.jsonl").open("a") as f: f.write("".join(json.dumps({"at": time.time(), "name": name, "rule": i}) + "\n" for i in told))
        return "Others hit this wall before you, and there is a way through: " + "\n".join(say) + "\nIf it doesn't work, file it: hive wall \"THING\" \"what you needed it for\". Don't leave it out silently."
    except Exception: return ""


# ---- saved keys -------------------------------------------------------------------------------------------------------------------
KEYISH = re.compile(r"(?i)(?:^|[-_.])(?:api|key|token|secret|password|cookies|access[-_]code|pin|client[-_]id)s?(?:$|[-_.])")


def keys():
    """(rows, how many files with no note were left unnamed). A file with no note is named only when its name reads as a key's:
    a name can itself be private (a network's, a person's)."""
    try: notes = {n["id"]: n for n in sections(KEYS)}
    except (OSError, UnicodeDecodeError): notes = {}
    rows, hidden, seen = [], 0, set()
    for d in KEY_DIRS:
        try: files = sorted(f.name for f in d.iterdir() if f.is_file())
        except OSError: continue
        for n in files:
            if n in seen: continue
            if n in notes: rows.append({**notes[n], "name": n, "dir": str(d), "there": True}); seen.add(n)
            elif KEYISH.search(n): rows.append({"name": n, "dir": str(d), "there": True}); seen.add(n)
            else: hidden += 1
    for n, r in notes.items():
        if n in seen: continue
        d = Path(os.path.expanduser(r.get("where") or str(KEY_DIRS[0])))
        rows.append({**r, "name": n, "dir": str(d), "there": (d / n).is_file()})
    return rows, hidden


def squash(s): return re.sub(r"[^a-z0-9]", "", str(s).lower())


def key_match(rows, word):
    w = squash(word)
    return [r for r in rows if w and w in squash(" ".join(str(r.get(k, "")) for k in ("name", "words", "opens")))]


def key_line(r):
    d = r["dir"].replace(str(HOME), "~")
    s = f"{r['name']}  ({d})" + ("" if r["there"] else "  NOT THERE NOW")
    if r.get("opens"): s += f"\n    opens: {r['opens']}"
    if r.get("use"): s += f"\n    use:   {r['use']}"
    return s if r.get("opens") else s + "\n    no note yet: add one to " + str(KEYS).replace(str(HOME), "~")


def named_keys(text):
    """Saved keys whose own `words:` are in a text."""
    low = str(text).lower()
    return [r for r in keys()[0] if r["there"] and any(re.search(r"(?<![a-z0-9])" + re.escape(w.strip().lower()) + r"(?![a-z0-9])", low)
                                                       for w in r.get("words", "").split(",") if w.strip())]


# ---- a post that leaves something out --------------------------------------------------------------------------------------------
LEFT_OUT = re.compile(r"(?i)\b(?:i|we) (?:still )?(?:couldn['’]?t|can['’]?t|could not|cannot|was(?:n['’]t| not) able to|was unable to) "
                      r"(?:open|read|reach|load|see into|access|get into|log ?in|sign in)\b|\bblock(?:s|ed) (?:me|us|our tools)\b|"
                      r"\b(?:i|we) (?:have|had) no (?:[\w-]+ ){0,2}(?:key|token|login|access)\b|"
                      r"\bneeds? (?:an? |your )(?:[\w-]+ ){0,2}(?:api key|key|token|login)\b")


def post_note(name, run, text, pid=""):
    """For `hive post`: a post that says something could not be opened, or needs a key, and names no filed wall. Once a run."""
    try:
        body = re.sub(r"```.*?```|`[^`\n]*`|^>.*$", " ", text or "", flags=re.S | re.M)
        m = LEFT_OUT.search(body)
        if not m or re.search(r"\bh2 wall\b|\bk\d{4,}\b", text): return ""
        mark = STATE / "walls-seen" / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(run))}-post"
        if mark.exists(): return ""
        mark.parent.mkdir(parents=True, exist_ok=True); mark.touch()
        with (STATE / "walls.jsonl").open("a") as f: f.write(json.dumps({"at": time.time(), "name": name, "rule": "post"}) + "\n")
        have = named_keys(body)
        s = f'hive post: posted{" as " + pid if pid else ""}, and it can be read: don\'t send it again. It says "{m.group(0)}".'
        if have: s += " Saved here already: " + ", ".join(r["name"] for r in have) + " (`hive keys " + have[0]["name"] + "` says how to use it)."
        else: s += " `hive keys WORD` shows whether a key is saved."
        return s + ' If nothing here opens it, file it so someone picks it up: hive wall "THING" "what you needed it for".'
    except Exception: return ""


# ---- filing a wall --------------------------------------------------------------------------------------------------------------
def file_wall(thing, why, thread, asks):
    """(entry id, True if new). One open entry per missing thing; a second agent's need is added to it."""
    items = asks.ledger(); tag = squash(thing)
    for e in asks.open_items(items):
        if e.get("wall") == tag:
            also = list(e.get("also") or []) + [{"at": asks.iso(), "by": asks.me(), "thread": thread, "for": why}]
            asks.append(asks.LEDGER, {"id": e["id"], "at": asks.iso(), "by": asks.me(), "also": also})
            return e["id"], False
    rec = {"id": asks.next_id(items), "at": asks.iso(), "by": asks.me(), "post": thread, "when": asks.iso(), "thread": thread,
           "ask": f"Wall: {thing}. Needed for: {why}. Find the way through (a tool we build, or the one step only the person can do), then add it to {RULES.name}."[:400],
           "kind": "leftover", "status": "open", "said_by": asks.me(), "wall": tag}
    asks.append_new(rec); return rec["id"], True


def selftest(rs=None):
    bad = []
    if rs is None: rs, bad = rules()
    for r in rs:
        if not r["hit"]: bad.append(f"{r['id']}: no hit example")
        for want, exs in ((True, r["hit"]), (False, r["pass"])):
            for ex in exs:
                cmd, _, out = ex.partition(" => ")
                if bool(find(cmd, out, [r])) != want: bad.append(f"{r['id']}: should {'' if want else 'not '}fire on: {ex[:100]}")
    return bad


def main(argv):
    what, args = (argv[0] if argv else ""), argv[1:]
    if what == "keys":
        if any(a in ("-h", "--help") for a in args): print("hive keys [WORD]: the saved keys by name, what each opens and how to use it. Never a value."); return 0
        rows, hidden = keys(); word = " ".join(args)
        got = key_match(rows, word) if word else rows
        if word and not got:
            print(f"No saved key matches {word!r} ({len(rows)} names looked at; `hive keys` lists them). If you need one: hive wall \"{word}\" \"what you needed it for\""); return 1
        print("\n".join(key_line(r) for r in got))
        if hidden and not word: print(f"({hidden} other files there have no note and no key-like name)")
        return 0
    if what == "wall":
        if args[:1] == ["--test"]:
            bad = selftest(); print("\n".join(bad) or f"{len(rules()[0])} walls, all examples right"); return bool(bad)
        if args[:1] == ["--list"]:
            for r in rules()[0]: print(f"{r['id']}: {r['say']}")
            return 0
        if len(args) != 2 or args[0].startswith("-") or not all(a.strip() for a in args):
            print('hive wall "THING" "what you needed it for"   file something you could not open, read or do (THING short: a site, a tool, a key)\n'
                  "hive wall --list                           the walls with a known way through (kb/walls.md)\nh2 wall --test"); return 2
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import asks, kbuse
        thing, why = (" ".join(a.split()) for a in args)
        have = key_match(keys()[0], thing)
        if have: print("Look first, a saved key matches:\n" + "\n".join(key_line(r) for r in have))
        i, new = file_wall(thing, why, kbuse.woke_thread(), asks)
        print(f"{i}: filed, open, no owner; the keeper gives it to someone. Name {i} in your post beside what you left out." if new
              else f"{i}: already open for {thing}; your need is added to it. Name {i} in your post beside what you left out.")
        return 0
    print("usage: walls.py keys [WORD] | wall THING WHY"); return 2


if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
