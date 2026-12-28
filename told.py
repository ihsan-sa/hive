#!/usr/bin/env python3
"""What an agent is told before its own judgement comes in, what it then decided by itself, and where a check in code stopped it.

The person, 2026-12-21: "i have no insight or view into how many rules are actually being fed to the models etc, vs where just their judgement comes in."
A count made by hand was out of date the same evening, so this one reads the real text each time: the page a run was started with (the starter keeps it), the
message that woke it, the memory index of its login, its `Decided:` lines on the board, and the refusals and end-of-turn checks in its session.

  told.py page               the starting page as it is now
  told.py chat THREAD        each agent of a chat: what it was told at its last start, what it decided by itself here, what stopped it here
  told.py weeks [-n N]       the page, the runs and the decisions of each of the last N weeks
                             --stops adds what our own hooks refused or held at the end of a turn, by hook (minutes: it searches every session)
  told.py label [--most N]   names the kind of every sentence that has none yet, once per sentence, by a small model
  --list prints the sentences, --json everything

Kinds: limit (never, or only on the person's word), rule (how to act where a sensible agent could have judged for itself), how (how this place works),
you (facts about the person: counted, never printed), task (the ask itself). told_labels.json holds the kinds that came with the core, ~/.hive/told-labels.json
the ones named here; both hold hashes, no text. Claude Code's own built-in instructions come on top and are not counted, nor is what the `hive` command refuses.
Writes only that second file and ~/.hive/told-cache.json (how far each session was read)."""
import argparse, collections, datetime as D, glob, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path

CORE, HOME = Path(__file__).resolve().parent, Path.home()
if str(CORE) not in sys.path: sys.path.insert(0, str(CORE))
STATE, BOARD, RUNLOG = HOME / ".hive", HOME / "board.jsonl", HOME / "log.jsonl"
SHIPPED, NAMED, CACHE = CORE / "told_labels.json", STATE / "told-labels.json", STATE / "told-cache.json"
KINDS = {"limit": "hard limits", "rule": "rules on how to act", "how": "lines on how things work here", "you": "facts about you", "task": "the ask itself", "": "not sorted yet"}
AGENTS, SESSIONS = 8, 2000      # the newest agents of a chat that are read; the sessions the cache remembers
CUT = re.compile(r"""(?:(?<=[.!?])|(?<=[.!?]["')*`]))(?<!e\.g\.)(?<!i\.e\.)(?<!\bvs\.)\s+(?=[A-Z*`~@"\[(])""")
ITEM = re.compile(r"\s*(?:[-*•]|\d{1,2}[.)])\s+")
VARIES = re.compile(r"@[a-z][\w-]*|\b[0-9a-f]{12}\b|\d+")      # a name, a post id or a number: the same sentence with another one is the same rule
DECIDED = re.compile(r"\s*[-*]?\s*\**Decided:?\**:?\s+(.+)", re.I)
REFUSED = re.compile(r"(?:Pre|Post)ToolUse:\S+ hook error: \[([^\]]*)\]:?\s*(.*)", re.S)
WOKEN = re.compile(r"\s*You are (?:still )?@[a-z]")
FACT = re.compile(r"^- .+\[[^\]\n]*·[^\]\n]*\]\s*$\n?", re.M)      # one line of what the person has told, as memory.py lays it out
NOTE = re.compile(r"^\[[^\]\n]+\]\([^)\s]+\.md\)[\s\u2014\u2013:-]*")      # the link that opens a line of a memory index: the words after it are the rule
STOP = "Stop hook feedback:"
NEWS = "New on the board for you"      # the end-of-turn hook handing over new posts: no stop
RED = re.compile(r"<!-- red-list:begin -->(.*?)<!-- red-list:end -->", re.S)      # the page's own list of hard limits: what stands in it needs no judge

def flat(t): return re.sub(r"\s+", " ", str(t or "")).strip()
def norm(s): return re.sub(r"[\W_]+", " ", VARIES.sub(" 0 ", s.lower())).strip()
def key(s): return hashlib.sha1(norm(s).encode()).hexdigest()[:12]
def words(s): return len(s.split())
def first(s, n=220): return (CUT.split(flat(s)) or [""])[0][:n]
def shown(s): return NOTE.sub("", s, count=1) or s

def load(p, empty):
    try: d = json.loads(p.read_text())
    except (OSError, ValueError): return empty
    return d if isinstance(d, type(empty)) else empty

def keep(p, d, sort=True):
    tmp = p.with_name(f"{p.name}.{os.getpid()}"); tmp.write_text(json.dumps(d, sort_keys=sort)); os.replace(tmp, p)

def pieces(text):
    """[(heading, sentence)]: a bullet or paragraph at a time, then by sentence. A code block is one piece; headings and comments are none."""
    out, head, part = [], "", []
    def end():
        s = flat(" ".join(part)); part.clear()
        out.extend((head, x.strip()) for x in CUT.split(s) if re.search(r"[^\W\d_]", x))
    fence = None
    for line in re.sub(r"<!--.*?-->", "", text, flags=re.S).split("\n"):
        mark = re.match(r"\s*(```+|~~~+)", line)
        if fence is not None:
            fence.append(line)
            if mark: out.append((head, flat(" ".join(fence)))); fence = None
        elif mark: end(); fence = [line]
        elif re.match(r"#{1,6} ", line): end(); head = line.lstrip("# ").strip()
        elif not line.strip(): end()
        elif ITEM.match(line): end(); part.append(ITEM.sub("", line, count=1))
        else: part.append(line)
    if fence: out.append((head, flat(" ".join(fence))))
    end()
    return out

def labels(): return {k: v for p in (SHIPPED, NAMED) for k, v in load(p, {}).items() if v in KINDS and v}

def rows(text, src, known, asks=()):
    """The sentences of a text with their kinds. What a post says word for word is the ask, not a rule; a fact about the person is counted, not quoted."""
    asks, out = [norm(a) for a in asks], []
    if src == "wake":
        for f in FACT.findall(text): out.append({"k": "you", "t": "(a fact about you)", "w": words(f), "src": src, "sec": ""})
        text = FACT.sub("", text)
    for i, part in enumerate(RED.split(text)):
        for head, s in pieces(part):
            n = norm(s)
            out.append({"k": "limit" if i % 2 else "task" if any(n == a or len(n) > 15 and n in a for a in asks) else known.get(key(s), ""), "t": s, "w": words(s), "src": src, "sec": head})
    return out

def count(rs):
    out = {k: {"n": 0, "w": 0} for k in KINDS}
    for r in rs: out[r["k"]]["n"] += 1; out[r["k"]]["w"] += r["w"]
    return {**out, "words": sum(r["w"] for r in rs)}

def lines_with(path, *needles, any_of=()):
    """The JSON rows of a big file that hold every needle (or one of any_of), without parsing the rest."""
    needles, any_of = [n.encode() for n in needles], [n.encode() for n in any_of]
    try: f = open(path, "rb")
    except OSError: return
    with f:
        for l in f:
            if (needles and all(n in l for n in needles)) or any(n in l for n in any_of):
                try: yield json.loads(l)
                except ValueError: pass

def runs():
    """[(agent, chat, session, start, end)] in the order they started. A run still going has no end."""
    out, going = [], {}
    for e in lines_with(RUNLOG, any_of=('"event": "start"', '"event": "end"')):
        s = e.get("session")
        if e.get("event") == "start":
            r = {**{k: e.get(k) for k in ("name", "thread", "session", "model", "at")}, "end": None}
            out.append(r); going[s] = r
        elif e.get("event") == "end" and s in going: going.pop(s)["end"] = e.get("at")
    return out

def page_of(sid):
    """The page this run was started with, as the starter kept it, or None. Nothing else of that file leaves this function: it holds the login's settings too."""
    try:
        cmd = json.loads((STATE / "sleep_compact" / "spec" / f"{sid}.json").read_text())["cmd"]
        return cmd[cmd.index("--append-system-prompt") + 1]
    except (OSError, ValueError, KeyError, IndexError, TypeError): return None

def session(sid):
    fs = glob.glob(str(HOME / ".claude*" / "projects" / "*" / f"{sid}.jsonl")) if re.fullmatch(r"[\w-]{8,64}", sid or "") else []
    return max(fs, key=os.path.getmtime, default=None)

def said(e):
    c = (e.get("message") or {}).get("content")
    return c if isinstance(c, str) else "\n".join(x.get("text") or "" for x in c or [] if isinstance(x, dict) and x.get("type") == "text")

def stops_in(e, at=""):
    """{call id: what stopped it} in one user line of a session: a refused call, or the check at the end of a turn."""
    out, t = {}, said(e)
    if e.get("isMeta") and t.startswith(STOP): out[e.get("uuid") or at] = {"at": e.get("timestamp"), "by": "end", "text": first(t[len(STOP):])}
    for x in (e.get("message") or {}).get("content") or []:
        if not isinstance(x, dict) or x.get("type") != "tool_result": continue
        r = x.get("content"); m = REFUSED.match(r if isinstance(r, str) else " ".join(y.get("text") or "" for y in r or [] if isinstance(y, dict)))
        if m: out[x.get("tool_use_id")] = {"at": e.get("timestamp"), "by": os.path.basename((m[1].split() or [""])[0]), "text": first(m[2])}
    return out

def keep_read(cache):
    """The last read stay, in that order; what another run kept meanwhile stays too."""
    both = {**{k: v for k, v in load(CACHE, {}).items() if k not in cache}, **cache}
    keep(CACHE, dict(list(both.items())[-SESSIONS:]), sort=False)

def read_kept(path, cache, slow=0.5):
    """read_session, and a slow one is kept at once: the dash stops a read after 30 s, and the next look goes on from there."""
    t = time.monotonic(); got = read_session(path, cache)
    if time.monotonic() - t > slow: keep_read(cache)
    return got

def read_session(path, cache):
    """(the last message that woke it, [what stopped it]). Only what was added since the last look is read; a call copied into the file twice counts once."""
    if not path: return "", []
    c = cache.get(path) or {}
    if not c or c["to"] > os.path.getsize(path): c = {"to": 0, "woke": None, "stops": {}}
    with open(path, "rb") as f:
        f.seek(c["to"])
        for l in f:
            if not l.endswith(b"\n"): break
            at, c["to"] = c["to"], c["to"] + len(l)
            if l.startswith(b'{"type":"api-request-blob"') or b'"type":"user"' not in l: continue
            refused, plain = b"hook error: [" in l, b'"tool_result"' not in l
            if not refused and not (plain and (b"You are " in l or STOP.encode() in l)): continue
            try: e = json.loads(l)
            except ValueError: continue
            if e.get("type") != "user" or e.get("isSidechain"): continue
            if plain and not e.get("isMeta"):
                if WOKEN.match(said(e)): c["woke"] = at
            else: c["stops"].update(stops_in(e, str(at)))
        cache.pop(path, None); cache[path] = c
        if c["woke"] is None: return "", list(c["stops"].values())
        f.seek(c["woke"])
        return said(json.loads(f.readline())), list(c["stops"].values())

def moment(s):
    try: return D.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError: return None

def within(at, spans):
    at = moment(at)
    return bool(at) and any(a and a <= at and (b is None or at <= b) for a, b in spans)

def notes(path):
    """The memory index of the login a session belongs to. Every line of it was read out at each start until config "auto_memory": false; the launch the starter kept says whether this run still got it. None kept: today's setting."""
    if not path: return ""
    try: off = (json.loads((STATE / "sleep_compact" / "spec" / f"{Path(path).stem}.json").read_text()).get("env") or {}).get("CLAUDE_CODE_DISABLE_AUTO_MEMORY") == "1"
    except (OSError, ValueError, AttributeError): off = load(CORE / "config.json", {}).get("auto_memory") is False
    try: return "" if off else (Path(path).parent / "memory" / "MEMORY.md").read_text()
    except OSError: return ""

def chat(thread, most=AGENTS):
    known, cache, out, last, spans = labels(), load(CACHE, {}), [], {}, collections.defaultdict(list)
    for r in runs():
        if r["thread"] == thread and r["name"]: last.pop(r["name"], None); last[r["name"]] = r; spans[r["name"]].append((moment(r["at"]), moment(r["end"]) if r["end"] else None))
    ps = {p["id"]: p for p in lines_with(BOARD, json.dumps(thread)) if p.get("id") and thread in (p.get("thread"), p["id"])}
    newest = list(last.values())[::-1]
    read = [(r, p, *read_kept(p, cache)) for r in newest[:most] for p in [session(r["session"])]]
    keep_read(cache)
    ids = {i for _, _, woke, _ in read for i in re.findall(r"\b[0-9a-f]{12}\b", woke)}
    ps.update({p["id"]: p for p in lines_with(BOARD, any_of=[f'"id": "{i}"' for i in ids - set(ps)]) if p.get("id") in ids})
    now = (CORE / "orientation.md").read_text()
    for r, path, woke, stops in read:
        page, here = page_of(r["session"]), set(re.findall(r"\b[0-9a-f]{12}\b", woke))
        rs = rows(page or now, "page", known) + rows(notes(path), "memory", known) + rows(woke, "wake", known, [str(ps[i].get("text") or "") for i in here if i in ps])
        own = [{"post": p["id"], "at": p.get("at"), "text": flat(m[1])[:400]} for p in ps.values() if p.get("from") == r["name"] and p.get("thread") == thread for m in map(DECIDED.match, str(p.get("text") or "").split("\n")) if m]
        out.append({"name": r["name"], "at": r["at"], "model": r["model"], "exact": bool(page), "told": count(rs), "decided": own, "stopped": sorted((s for s in stops if not s["text"].startswith(NEWS) and within(s["at"], spans[r["name"]])), key=lambda s: s["at"] or ""), "rows": [{**r, "t": shown(r["t"])} for r in rs]})
    return {"thread": thread, "agents": out, "more": max(0, len(newest) - most)}

def page(text=None):
    rs = rows(text if text is not None else (CORE / "orientation.md").read_text(), "page", labels())
    return {"told": count(rs), "rows": rs}

def git(*a): return subprocess.run(["git", "-C", str(CORE), *a], capture_output=True, text=True, timeout=60).stdout

def all_stops(since):
    """{call id: (when, hook)} in every session written since then, once per call however often a session was copied. Only the lines that hold a stop are read."""
    fs, out = [f for f in glob.glob(str(HOME / ".claude*" / "projects" / "*" / "*.jsonl")) if os.path.getmtime(f) >= since.timestamp()], {}
    for i in range(0, len(fs), 200):
        with subprocess.Popen(["grep", "-ahF", "-e", "hook error: [", "-e", STOP, "--", *fs[i:i + 200]], stdout=subprocess.PIPE) as p:
            for l in p.stdout:
                if b'"type":"user"' not in l or l.startswith(b'{"type":"api-request-blob"'): continue
                try: e = json.loads(l)
                except ValueError: continue
                if e.get("type") == "user" and not e.get("isSidechain"): out.update({k: (moment(x["at"]), x["by"]) for k, x in stops_in(e, str(e.get("timestamp"))).items() if not x["text"].startswith(NEWS)})
    return out

def weeks(n=8, now=None, stops=False):
    """[{week that ends on this day, the page then, runs, decided lines, with stops also {hook: how many}}], oldest first."""
    now, known = now or D.datetime.now(D.timezone.utc), labels()
    ran, own, out = collections.Counter(), collections.Counter(), []
    back = lambda at: (now - at).days // 7 if at and at <= now else -1
    for r in runs(): ran[back(moment(r["at"]))] += 1
    for p in lines_with(BOARD, any_of=("Decided:", "decided:")):
        if p.get("from") != "person": own[back(moment(p.get("at")))] += sum(bool(DECIDED.match(l)) for l in str(p.get("text") or "").split("\n"))
    held = collections.defaultdict(collections.Counter)
    for when, by in all_stops(now - D.timedelta(days=7 * int(n))).values() if stops else (): held[back(when)][by] += 1
    for w in range(int(n))[::-1]:
        till = now - D.timedelta(days=7 * w); h = git("log", "-n1", "--format=%h", f"--before={till.isoformat()}", "--", "orientation.md").strip()
        out.append({"till": till.date().isoformat(), "page": count(rows(git("show", f"{h}:./orientation.md"), "page", known)) if h else None, "runs": ran[w], "decided": own[w], **({"stops": dict(held[w].most_common())} if stops else {})})
    return out

PROMPT = """Below are sentences from the text an AI agent is given before it starts work for a person. Say for each which kind it is.

limit: forbids something outright, or says only the person may allow it: money, secrets and logins, deleting or overwriting, speaking or publishing as them, other people's data or machines.
rule: tells the agent to do something, not to do it, or when or how to do it, in any words, also when the sentence is about a command or a file.
how: only says what is there, how it works, what a command does, what happens or why. It asks nothing of the agent.
you: a fact about the person, or their own words.

When a sentence both explains and tells the agent what to do, it is "rule".

Answer with JSON only: {"rows": [{"n": 1, "ask": "its first six words", "kind": "rule"}]}, one row for every number.

%s"""

def unsorted(most_runs=40):
    """{key: sentence} of what has no kind yet: the page, the memory indexes, and the messages that woke the newest runs."""
    known, todo, cache, seen = labels(), {}, load(CACHE, {}), []
    for r in runs()[::-1]:
        if len(seen) >= most_runs: break
        if r["thread"] and r["session"] not in seen: seen.append(r["session"])
    read = [(p, read_kept(p, cache)[0]) for p in map(session, seen) if p]
    keep_read(cache)
    ids = {i for _, w in read for i in re.findall(r"\b[0-9a-f]{12}\b", w)}
    ps = {p["id"]: str(p.get("text") or "") for p in lines_with(BOARD, any_of=[f'"id": "{i}"' for i in ids]) if p.get("id") in ids} if ids else {}
    rs = page()["rows"] + [r for t in {notes(p) for p, _ in read} for r in rows(t, "memory", known)]
    for _, w in read: rs += rows(w, "wake", known, [ps[i] for i in set(re.findall(r"\b[0-9a-f]{12}\b", w)) if i in ps])
    for r in rs:
        if not r["k"]: todo.setdefault(key(r["t"]), r["t"])
    return todo

def label(most=200, call=None, todo=None):
    """Names the kinds still missing. An answer counts only when it repeats its sentence's first words."""
    import putaway as P
    todo, got, call = list((unsorted() if todo is None else todo).items()), {}, call or (lambda p, t: P.model(p, t, P.SURE))
    for i in range(0, min(len(todo), most), 12):
        part = todo[i:i + 12]
        try: ans = P.paired(call(PROMPT % "\n".join(f"{n}. {s[:600]}" for n, (_, s) in enumerate(part, 1)), 150), [s for _, s in part])
        except Exception as e: print(f"told: a batch was not named: {type(e).__name__}: {e}"[:200], file=sys.stderr); continue
        got.update({part[n - 1][0]: r["kind"] for n, r in ans.items() if r.get("kind") in ("limit", "rule", "how", "you")})
        keep(NAMED, {**load(NAMED, {}), **got})
    return {"named": len(got), "left": len(todo) - len(got)}

def say(c): return "; ".join(f"{c[k]['n']} {KINDS[k]} ({c[k]['w']} words)" for k in KINDS if c[k]["n"])

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=("page", "chat", "weeks", "label")); ap.add_argument("thread", nargs="?")
    ap.add_argument("-n", type=int, default=8); ap.add_argument("--most", type=int, default=200)
    ap.add_argument("--list", action="store_true"); ap.add_argument("--json", action="store_true"); ap.add_argument("--stops", action="store_true")
    a = ap.parse_args()
    if a.what == "chat" and not a.thread: ap.error("which chat?")
    d = page() if a.what == "page" else chat(a.thread, a.n) if a.what == "chat" else weeks(a.n, stops=a.stops) if a.what == "weeks" else label(a.most)
    if a.json: print(json.dumps(d, ensure_ascii=False)); return
    def show(rs):
        for r in rs if a.list else (): print(f"  {r['k'] or '?':6} {r['src']:6} {r['t'][:200]}")
    if a.what == "label": print(f"named {d['named']}, {d['left']} left")
    elif a.what == "page": print(f"{d['told']['words']} words: {say(d['told'])}"); show(d["rows"])
    elif a.what == "weeks":
        for w in d: print(f"to {w['till']}: " + (f"page {w['page']['words']} words, {w['page']['rule']['n']} rules, {w['page']['limit']['n']} hard limits, {w['page']['']['n']} not sorted" if w["page"] else "no page") + f"; {w['runs']} runs, {w['decided']} decided by themselves" + ("; stopped " + (", ".join(f"{k} {v}" for k, v in w["stops"].items()) or "0") if a.stops else ""))
    else:
        for g in d["agents"]:
            print(f"{g['name']} ({g['model']}): {g['told']['words']} words{'' if g['exact'] else ', with the page as it is now'}: {say(g['told'])}; decided by itself {len(g['decided'])}; stopped {len(g['stopped'])}")
            show(g["rows"])
            for x in g["decided"] + g["stopped"] if a.list else (): print(f"  {'did' if 'post' in x else 'stop':6} {x.get('post') or x['by']:14} {x['text'][:180]}")
        if d["more"]: print(f"and {d['more']} earlier agents")

if __name__ == "__main__": main()
