#!/usr/bin/env python3
"""hive thing: the person's work as a short list of real things (a board, a site, a trip), each with everything about it in one place.

A thing owns chats. Everything else is worked out from what agents already do, so nobody keeps it up by hand:
  asks you   the questions of its chats in needs-you.json; `now` marks one from the last two days or due within three, the rest wait inside the thing
  line       what an agent last said with `hive thing say`, else the last line of the newest `hive status` in its chats
  notes      the other status lines of its chats, each with the time it came; one newer than the person's last look is new
  asked      what the person asked there that isn't finished (asks.jsonl), and what was finished in two weeks
  picture    the pinned one, else the newest picture posted in its chats
  files      what was posted in its chats, newest first, one row per name
  who        the agents running in its chats and the files each changed in the last hour, so nobody edits over anybody

  hive thing                      the list, what needs the person first
  hive thing show THING|CHAT      one thing: line, question, who is on it and in which files, chats, files, what it is tied to
  hive thing new ID "Name" --chat C...     hive thing put CHAT... THING     hive thing name THING "Name"
  hive thing say THING "line"     what the person reads: the state of the thing in one sentence, under 90 characters
  hive thing pic THING PATH       hive thing tie A B       hive thing find WORDS

A chat in no thing is a thing of its own, so nothing can be lost by not being filed. Store: ~/things.json.

A topic (`hive focus`) is a thing too. Its chats are the ones filed under it, less any put in another thing by hand, and its line, aim and "Now" parts are its own card's. An entry in the store with
"topic": ID gives that topic a shorter name or joins it to a thing; a topic no entry names is there under its own name, so a new one can't go missing (HW Lab and hwde did until 12-29)."""
import argparse, fcntl, json, math, os, re, sqlite3, threading, time
from datetime import datetime, timezone
from pathlib import Path

import focus

HOME = Path(os.environ.get("HIVE_HOME") or Path.home())
STATE = HOME / ".hive"
STORE, BOARD, STATUS, NEEDS, RUN, TOUCHES = HOME / "things.json", HOME / "board.jsonl", STATE / "thread-status.jsonl", HOME / "needs-you.json", HOME / "run", STATE / "touches.jsonl"
FOCUS, ORDER = STATE / "focus.jsonl", HOME / "kb/priorities.md"
ASKS, OPENED, SEEN = HOME / "asks.jsonl", STATE / "thread-opened.jsonl", STATE / "things-seen.json"
TITLES = Path(os.environ.get("HIVE_MIRROR_STATE", HOME / ".local/state/hive-slack-mirror")) / "threads.db"
TAIL = 48_000_000            # about three weeks of posts; a thing older than that keeps its pinned picture and its line
PICTURE = (".png", ".jpg", ".jpeg", ".webp", ".gif")
WAITS = re.compile(r"^(waiting|blocked|needs the person|told to stop)\b", re.I)
MONTHS = {m: n for n, m in enumerate("january february march april may june july august september october november december".split(), 1)}
MON = "(" + "|".join(rf"{m[:3]}(?:{m[3:]})?" if m[3:] else m for m in MONTHS) + ")"
UNTIL = r"\b(?:by|before|(?<!closed )(?<!away )until|till|no later than|due|deadline|closes|ends|expires)\b"      # what makes a date the last day to answer: "the link from 2 December" isn't one
DAY = re.compile(UNTIL + r":?\s+(?:(?:is|on|the|end|of)\s+)*(?:\d{1,2}(?::\d\d)?\s?[ap]m\s+(?:on\s+)?)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?(?:" + MON + r" (\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)? " + MON + r")\b", re.I)
HEAD = re.compile(r"^(done|waiting|blocked|needs the person|told to stop)\s*[:.]\s*", re.I)


def ts(at):
    if isinstance(at, (int, float)): return float(at)
    try: return datetime.fromisoformat(str(at).replace("Z", "+00:00")).timestamp()
    except ValueError: return 0.0


def load(p, d):
    try: return json.loads(Path(p).read_text())
    except (OSError, ValueError): return d


class Topics:
    """What `hive focus` keeps, read once and then only where the file grew: {id: {name, chats: {chat: when filed}, aim, arc, lead, now: [line], at}}. focus.state() says more and takes a second.
    The person's own topics are the numbered lines of kb/priorities.md, so those stand even with no record in the file."""
    KINDS = re.compile(rb'"kind": "(?:focus|tag|aim|arc|lead|summary)"')

    def __init__(self): self.lock, self.src, self.t, self.of_chat, self.own = threading.Lock(), None, {}, {}, (None, {})

    def all(self):
        with self.lock:
            try: st = os.stat(FOCUS)
            except OSError: return {}
            if not self.src or self.src[0] != st.st_ino or self.src[1] > st.st_size: self.src, self.t, self.of_chat = (st.st_ino, 0), {}, {}
            if self.src[1] < st.st_size:
                off = self.src[1]
                with open(FOCUS, "rb") as f:
                    f.seek(off)
                    for ln in f:
                        if not ln.endswith(b"\n"): break
                        off += len(ln)
                        if self.KINDS.search(ln):
                            try: self.take(json.loads(ln))
                            except (ValueError, AttributeError): pass
                self.src = (st.st_ino, off)
            try: m = os.stat(ORDER).st_mtime_ns
            except OSError: m = 0
            if m != self.own[0]: self.own = (m, {f["id"]: f for f in focus.priorities(ORDER.read_text() if m else "")})
            out = {}
            for i in [*self.own[1], *(i for i in self.t if i not in self.own[1])]:
                x, o = self.t.get(i) or self.new(), self.own[1].get(i)
                if not o and not x["on"]: continue
                if x["now"] is None: x["now"] = focus.parse_summary(focus.split_lead(x["text"])[1])["now"]
                out[i] = {"name": x["name"] or (o or {}).get("name") or i, "aim": x["aim"] or (o or {}).get("aim") or "", **{k: x[k] for k in ("arc", "lead", "now", "at")}, "chats": {}}
            for c, (i, at) in self.of_chat.items():
                if i in out: out[i]["chats"][c] = at
            return out

    @staticmethod
    def new(): return {"name": "", "on": False, "aim": "", "arc": "", "lead": "", "text": "", "now": None, "at": 0}

    def take(self, r):
        k, off, text = r["kind"], bool(r.get("off")), str(r.get("text") or "").strip(); i = r.get("id") if k == "focus" else r.get("focus")
        if k == "tag":
            if off: self.of_chat.pop(r.get("thread"), None)
            elif r.get("thread"): self.of_chat[r["thread"]] = (i, ts(r.get("at")))
            return
        if not i: return
        x = self.t.setdefault(i, self.new())
        if k == "focus": x["name"], x["on"] = r.get("name") or x["name"], not off
        elif k == "summary": x["text"], x["now"] = text, None
        else: x[k] = "" if off else focus.bare_lead(i, text) if k == "lead" else text
        if k in ("lead", "summary"): x["at"] = ts(r.get("at"))


TOPICS = Topics()
GROUP = "More"                                   # where a topic nobody has given a place yet stands


def stored(): return load(STORE, {})


def things():
    """The store, with every topic's chats laid in. A chat put somewhere by hand stays there."""
    d, topics = stored(), TOPICS.all(); own = owner(d); named = {t["topic"]: i for i, t in d.items() if t.get("topic")}
    for k, x in topics.items():
        i = named.get(k) or k
        if i in d and i not in named.values(): i = f"{k}-topic"                                     # a thing of that name that isn't this topic
        t = d.setdefault(i, {"name": x["name"], "chats": [], "group": GROUP, "topic": k}); t["chats"] = [*t.get("chats", ()), *(c for c in x["chats"] if c not in own)]
        t["card"] = {**{n: x[n] for n in ("aim", "arc", "lead", "now", "at")}, "filed": x["chats"]}
    return d


def change(fn):
    """Read, change and write the store under a lock, whole or not at all."""
    with open(str(STORE) + ".lock", "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        d = stored(); out = fn(d); tmp = STORE.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False, indent=1)); tmp.replace(STORE)
        return out


def rows(path, tail, want=None):
    """The JSON lines at the end of a file; with `want` only the lines holding one of those byte strings are parsed at all."""
    try: f = open(path, "rb")
    except OSError: return
    with f:
        f.seek(max(0, os.fstat(f.fileno()).st_size - tail))
        if f.tell(): f.readline()
        for ln in f:
            if want and not (m := want.search(ln)): continue
            try: r = json.loads(ln)
            except ValueError: continue
            if isinstance(r, dict): yield r


def owner(d): return {c: i for i, t in d.items() for c in t.get("chats", ())}


def find(d, key):
    """The thing an id, a name or a chat stands for."""
    if key in d: return key
    if key in (o := owner(d)): return o[key]
    k = key.lower()
    hit = [i for i, t in d.items() if k == t["name"].lower()] or [i for i, t in d.items() if k in t["name"].lower()]
    if len(hit) == 1: return hit[0]
    raise SystemExit(f"no thing called {key!r}" if not hit else f"{key!r} could be: " + ", ".join(hit))


def runs():
    """{agent: chat} for every run whose process is still there."""
    out = {}
    for p in RUN.glob("*.json"):
        r = load(p, {})
        if r.get("pid") and Path(f"/proc/{r['pid']}").exists(): out[r.get("name", p.stem)] = r.get("thread")
    return out


class Reader:
    """The files behind the list, read once and then only where they grew. The dash keeps one for good, so a page never waits for the whole board."""
    touched = ()                                     # who changed which file in the last hour: (when, agent, path)

    def __init__(self):
        self.lock, self.at, self.chat, self.bars, self.asks = threading.RLock(), {}, {}, {}, {}

    def grown(self, path, tail=None):
        """The whole JSON lines added since the last call; the first call starts `tail` bytes before the end."""
        try: f = open(path, "rb")
        except OSError: return
        with f:
            st = os.fstat(f.fileno()); ino, off = self.at.get(path, (None, 0))
            if ino != st.st_ino or off > st.st_size:                       # a new file under the name, or one cut short: from the start again
                off = max(0, st.st_size - tail) if tail else 0
                f.seek(off)
                if off: off += len(f.readline())
            f.seek(off)
            for ln in f:
                if not ln.endswith(b"\n"): break                          # still being written: next time
                off += len(ln)
                try: r = json.loads(ln)
                except ValueError: continue
                if isinstance(r, dict): yield r
            self.at[path] = (st.st_ino, off)

    def read(self):
        for r in self.grown(BOARD, TAIL):
            c = r.get("thread")
            if not c: continue
            x, t = self.chat.setdefault(c, {"at": 0, "asked": 0, "files": {}, "said": 0}), ts(r.get("at"))
            x["at"] = max(x["at"], t)
            if r.get("from") == "person":
                x["asked"] = max(x["asked"], t); x["said"] += 1
                continue
            for f in r.get("files") or ():
                if isinstance(f, dict) and f.get("name"): x["files"][f["name"]] = {"name": f["name"], "path": f.get("path"), "size": f.get("size"), "post": r.get("id"), "chat": c, "at": t}
        for r in self.grown(STATUS):
            t, text = ts(r.get("at")), str(r.get("text") or "").strip()
            if not r.get("thread") or not text: continue
            old = self.bars.get(r["thread"], {}).get("since", {})
            ls = [ln.strip().lstrip("-*• ") for ln in text.splitlines() if ln.strip()]
            self.bars[r["thread"]] = {"at": t, "lines": ls, "since": {ln: old.get(ln, t) for ln in ls}, "by": r.get("from")}   # a line that stays word for word keeps the time it came
        for r in self.grown(ASKS):
            if not r.get("id"): continue
            e = self.asks.get(r["id"])
            if e is None: e = self.asks[r["id"]] = dict(r)
            else: e.update({k: v for k, v in r.items() if k not in ("id", "at", "by", "post", "when", "ask", "kind")})
            if r.get("status") in ("done", "dropped"): e["done_at"] = r.get("done_at") or r.get("at")
            elif r.get("status"): e.pop("done_at", None)
        for r in self.grown(OPENED, 2_000_000):
            if r.get("thread") in self.chat: self.chat[r["thread"]]["seen"] = max(self.chat[r["thread"]].get("seen", 0), ts(r.get("at")))

    def view(self, d=None, at=None, only=None):
        """Every thing with what is known about it now, what needs the person first, then what is new, then the newest."""
        with self.lock:
            self.read()
            d, at = things() if d is None else d, at or time.time()
            own, looked, live, names = owner(d), load(SEEN, {}), runs(), titles()
            v = {i: self.one(i, t, d, looked.get(i, 0), names) for i, t in d.items() if not only or i in only}
            for w in load(NEEDS, {}).get("waiting", ()):
                i = own.get(w.get("thread"))
                if i in v and (q := question(w)): v[i]["asks_you"].append(q)
            for e in self.asks.values():
                i = own.get(e.get("in") or e.get("thread")) or own.get(e.get("thread"))
                if i not in v or e.get("kind") in ("direction", "leftover"): continue
                when = ts(e.get("when") or e.get("at")); back = ts(max(e.get("put_back") or "", e.get("back_at_close") or "") or 0)   # when a check last sent it back after it was marked finished (the day-after look, the check at closing); 0: never
                if e.get("status") == "dropped":
                    if at - ts(e.get("done_at")) < 30 * 86400: v[i]["dropped"].append({"id": e["id"], "ask": e.get("ask"), "at": when, "done_at": ts(e.get("done_at")), "post": e.get("post"), "chat": e.get("thread"), "why": e.get("why") or ""})
                elif e.get("status") == "done":
                    if at - ts(e.get("done_at")) < 14 * 86400: v[i]["done"].append({"id": e["id"], "ask": e.get("ask"), "at": when, "done_at": ts(e.get("done_at")), "post": e.get("evidence"), "chat": e.get("thread"), "back": back})
                else: v[i]["open"].append({"id": e["id"], "ask": e.get("ask"), "at": when, "post": e.get("post"), "chat": e.get("thread"), "state": "you" if e.get("status") == "person" else "held" if e.get("status") == "held" else "working" if e.get("owner") in live else "open", "why": e.get("why") or e.get("ends") or "", "owner": e.get("owner"), "back": back})
            for a, c in live.items():
                if own.get(c) in v: v[own[c]]["who"][a] = {"chat": c, "files": []}
            self.touched = [e for e in (*self.touched, *((ts(r.get("t")), r.get("agent"), r["path"]) for r in self.grown(TOUCHES, 1_500_000) if r.get("path"))) if at - e[0] < 3600]
            for _, a, path in self.touched:
                i = own.get(live.get(a))
                if i in v and path not in (p := v[i]["who"][a]["files"]): p.append(path)
            for x in v.values():
                x["asks_you"] = dated(once(x["asks_you"]), at)
                x["open"].sort(key=lambda q: -q["at"]); x["done"].sort(key=lambda q: -q["done_at"]); x["dropped"].sort(key=lambda q: -q["done_at"])
                x["state"] = "needs you" if any(q["now"] for q in x["asks_you"]) else "working" if x["who"] else "waiting" if x["waits"] or x["asks_you"] else "done"
                del x["waits"]
            rank = {"needs you": 0, "working": 2, "waiting": 3, "done": 4}
            return sorted(v.values(), key=lambda x: (1 if rank[x["state"]] > 1 and x["new"] else rank[x["state"]], -x["at"]))

    def one(self, i, t, d, looked, names):
        cs = [(c, self.chat.get(c, {})) for c in t.get("chats", ())]
        seen = max([looked] + [max(x.get("seen", 0), x.get("asked", 0)) for _, x in cs])
        files = {}
        for c, x in cs:
            for n, f in x.get("files", {}).items():
                if n not in files or f["at"] > files[n]["at"]: files[n] = f
        files = sorted(files.values(), key=lambda f: -f["at"])
        bars = sorted(((self.bars[c], c) for c, _ in cs if c in self.bars), key=lambda b: -b[0]["at"])
        notes = []
        for b, c in bars[:6]:
            for ln in b["lines"][1:]:                                      # the first line says what the chat is about: the thing's name does that here
                if HEAD.match(ln) or HEAD.sub("", ln) in ("", t.get("say")): continue
                m = re.match(r"([A-Z][^:.]{1,28}): (.+)", ln)
                notes.append({"topic": m[1] if m else "", "text": m[2] if m else ln, "at": b["since"][ln], "chat": c})
        notes.sort(key=lambda n: -n["at"])
        last = bars[0][0]["lines"][-1] if bars else ""
        line, line_at = t.get("say") or "", t.get("say_at", 0)
        if not line and bars: line, line_at = short(HEAD.sub("", last)), bars[0][0]["since"][last]
        fresh = [n for n in notes if n["at"] > seen]
        return {"id": i, "name": t["name"], "pic": t.get("pic") or next((f["path"] for f in files if f["name"].lower().endswith(PICTURE)), None), "cut": bool(t.get("cut")), "with": [w for w in t.get("with", ()) if w in d], "line": line, "line_at": line_at,
                "notes": notes, "new": len(fresh) + sum(f["at"] > seen for f in files), "seen": seen, "files": files, "who": {}, "asks_you": [], "open": [], "done": [], "dropped": [], "waits": bool(WAITS.match(last)),
                "chats": sorted(({"id": c, "name": names.get(c) or c, "at": x.get("at", 0), "seen": x.get("seen", 0)} for c, x in cs), key=lambda c: -c["at"]), "at": max([x.get("at", 0) for _, x in cs] + [0])}

    def strays(self, d=None, at=None):
        """The questions asked in a chat that is in no thing, newest first: a question is never out of sight because nobody filed its chat."""
        own = owner(things() if d is None else d)
        return dated(once([q for w in load(NEEDS, {}).get("waiting", ()) if w.get("thread") and own.get(w["thread"]) is None and (q := question(w))]), at or time.time())

    def loose(self, d=None, days=14, at=None):
        """The person's chats that are in no thing yet, newest first: nothing they started is ever out of sight."""
        with self.lock:
            self.read(); own, at, names = owner(things() if d is None else d), at or time.time(), titles()
            return sorted(({"id": c, "name": names.get(c) or c, "at": x["at"]} for c, x in self.chat.items() if x["said"] and c not in own and at - x["asked"] < days * 86400 and not c.startswith("btw-") and names.get(c)), key=lambda c: -c["at"])


def question(w):
    """One row of needs-you.json as a page gets it, or None when nothing is left to answer."""
    say = w.get("say") or w.get("shown") or w.get("action")
    if w.get("stale") or not say or re.match(r"nothing (left )?to do", say, re.I): return None
    return {"say": say, "kind": w.get("answer") or "do", "options": w.get("options") or [], "post": w.get("post"), "chat": w["thread"], "at": ts(w.get("at")), "opens": w.get("opens")}


def dated(qs, at):
    """The same questions with the day each names, and whether it calls now: asked in the last two days, or due in three."""
    for q in qs: q["due"] = due(q["say"], q["at"]) or q.get("by") or 0; q["now"] = at - q["at"] < 2 * 86400 or 0 < q["due"] - at < 3 * 86400
    return qs


def due(say, at):
    """The first day a question gives to answer by, as a time (the end of that day), or 0. A date it only mentions isn't one, and neither is a day over before it was asked.
    A month already well past is next year's."""
    m = DAY.search(say or "")
    if not m: return 0
    y, mo, day = time.gmtime(at).tm_year, [k[:3] for k in MONTHS].index((m[1] or m[4])[:3].lower()) + 1, int(m[2] or m[3])
    if mo < time.gmtime(at).tm_mon - 6: y += 1
    try: t = datetime(y, mo, day, tzinfo=timezone.utc).timestamp() + 86400 + 7 * 3600
    except ValueError: return 0
    return t if t > at else 0


def last_day(text, by):
    """Whether these words give the day of `by` (a datetime) as one to answer by, in any spelling: a reader that took a date from "it costs more after 31 December" is not believed."""
    m, d = f"{by:%b}(?:{by:%B})?".replace(f"(?:{by:%b}", "(?:") if by.month != 5 else "May", by.day
    return bool(re.search(UNTIL + rf"[^.\n]{{0,40}}?(?:\b{m} {d}(?:st|nd|rd|th)?\b|\b{d}(?:st|nd|rd|th)? {m}\b|\b{by:%Y-%m-%d}\b|\b{by:%A}\b)", text or "", re.I))


def matter(q):
    """The words a question is about: two in one chat that share most of them are one question asked twice."""
    return set(words(q["say"] or ""))


def once(qs):
    """The questions of one thing, newest first, each matter once."""
    out = []
    for q in sorted(qs, key=lambda q: -q["at"]):
        m = matter(q)
        if any(o["chat"] == q["chat"] and len(m & n) >= 0.6 * min(len(m), len(n)) for o, n in out): continue
        out.append((q, m))
    return [q for q, _ in out]


def short(s, n=90):
    """A line cut at a sentence, or at a word, so it fits under a picture."""
    s = re.sub(r"[`*]", "", s).strip(); s = s[:1].upper() + s[1:]
    if len(s) <= n: return s
    m = re.match(r".{20,%d}?[.;](?=\s)" % n, s)
    return m[0].rstrip(";.") + "." if m else s[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def view(only=None, d=None, at=None): return Reader().view(d, at, only)


STOP = set("the and for you can how what this that with our are was were please need want make get got just also more like all any some them they its it's not but have has had been from into will would should could now then than there here when where which who why let see look new use using used way thing things stuff still really rlly ive i'm im dont don't cant can't did does doing done yes yeah okay thanks thank one two way too very much many good better best sure think know going give show tell keep put set add fix work works working hive agent agents chat chats post thread file files page person reply board.jsonl http https www com".split())
INDEX = STATE / "thing-words.json"


def words(s):
    """The words that carry a sentence, cut to a stem so rug and rugs, or schematic and schematics, are one."""
    out = []
    for w in re.findall(r"[a-z0-9][a-z0-9']+", re.sub(r"https?://(\S+)", lambda m: m[1].replace("/", " ").replace(".", " "), s.lower())):
        if w in STOP or len(w) < 2 or re.fullmatch(r"[0-9a-f]{8,}", w): continue
        w = re.sub(r"(ies|ing|ers|es|ed|er|s|y|e)$", "", w) if len(w) > 4 else w[:-1] if len(w) == 4 and w[-1] == "s" else w
        out.append(w[:8])
    return out


def take(chats, r):
    """One post into the index."""
    c = chats.setdefault(str(r.get("thread")), {"said": {}, "file": {}, "at": 0, "n": 0}); c["at"] = ts(r.get("at"))
    if r.get("from") == "person":
        c["n"] += 1
        for w in set(words(r.get("text", ""))): c["said"][w] = c["said"].get(w, 0) + 1
    for p in r.get("files") or ():
        for w in words(re.sub(r"[-_.]", " ", Path(str(p if isinstance(p, str) else p.get("name", ""))).stem)): c["file"][w] = 1


def index():
    """{chat: {"said": {word: posts}, "file": {word: 1}, "at": last post}} from the person's own posts and the names of what was posted. Kept in a file and topped up from
    where the board was last read, so only the first call reads all of it."""
    ix = load(INDEX, {"off": 0, "chats": {}})
    try: f = open(BOARD, "rb")
    except OSError: return ix["chats"]
    with f:
        size = os.fstat(f.fileno()).st_size
        if ix["off"] > size: ix = {"off": 0, "chats": {}}
        if size == ix["off"]: return ix["chats"]
        f.seek(ix["off"])
        for ln in f:
            if not ln.endswith(b"\n"): break
            ix["off"] += len(ln)
            if b'"from": "person"' not in ln and b'"files": [' not in ln: continue
            try: r = json.loads(ln)
            except ValueError: continue
            take(ix["chats"], r)
    tmp = INDEX.with_suffix(".tmp"); tmp.write_text(json.dumps(ix)); tmp.replace(INDEX)
    return ix["chats"]


def titles():
    """{chat: title} as the dash shows them."""
    try:
        with sqlite3.connect(f"file:{TITLES}?mode=ro", uri=True, timeout=2) as db: return {t: (s or n or "").replace("-", " ") for t, n, s in db.execute("select thread, name, short from label")}
    except sqlite3.Error: return {}


def guess(text, d=None, chats=None, names=None, now=None):
    """What a sentence is most likely about, best first: [(sure 0..1, thing or chat)]. The box shows this before anything is sent. A word counts by how few things use it, and a
    word nothing uses counts against every answer, so a new subject comes back with nothing sure."""
    d, chats, names, now = things() if d is None else d, index() if chats is None else chats, titles() if names is None else names, now or time.time()
    q, own, docs = set(words(text)), owner(d), {}
    if not q: return []
    def named(s): return set(words(s)) | set(words(re.sub(r"(?<=\w)[- ](?=\w)", "", s)))         # "Hi-Fi Lite" is hifilite too
    for i, t in d.items(): docs[i] = {"name": {w for w in q if any(w == m or len(m) > 2 and len(w) > 2 and (w.startswith(m) or m.startswith(w)) for m in named(t["name"]) | set(words(" ".join(t.get("words", ())))))}, "title": set(words(t.get("say") or "")), "said": {}, "file": set(), "at": 0, "n": 0}
    for c, x in chats.items():
        i = own.get(c, c)
        if i == c and not x["said"]: continue         # a chat the person never wrote in is an agent's own
        o = docs.setdefault(i, {"name": set(), "title": set(), "said": {}, "file": set(), "at": 0, "n": 0})
        o["n"] += x["n"]; o["title"] |= set(words(names.get(c, c if not re.fullmatch(r"[0-9a-f]{12}", c) else ""))); o["file"] |= set(x["file"]); o["at"] = max(o["at"], x["at"])
        for w in q & set(x["said"]): o["said"][w] = o["said"].get(w, 0) + x["said"][w]
    n = len(docs); has = lambda o, w: w in o["name"] or w in o["title"] or w in o["said"] or w in o["file"]
    rare = {w: math.log(1 + n / (0.5 + sum(has(o, w) for o in docs.values()))) for w in q}
    top, out, mean = sum(rare.values()), [], sum(o["n"] for o in docs.values()) / n or 1
    for i, o in docs.items():
        s = sum(r * min(1.0, (0.9 if w in o["name"] else 0) + (0.5 if w in o["title"] else 0) + 0.7 * o["said"].get(w, 0) / (o["said"].get(w, 0) + 0.4 + 0.5 * o["n"] / mean) + (0.25 if w in o["file"] else 0)) for w, r in rare.items() if has(o, w))
        if s: out.append((s / top * (0.55 + 0.45 * math.exp(-max(0, now - o["at"]) / (10 * 86400))), i))
    return sorted(out, reverse=True)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="hive thing", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", nargs="?", default="list"); ap.add_argument("args", nargs="*"); ap.add_argument("--chat", action="append", default=[]); ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv); d, x = things(), a.args
    def need(n, how):
        if len(x) < n: raise SystemExit(f"hive thing {a.do} {how}")
    if a.do == "list":
        vs = view()
        if a.json: return print(json.dumps(vs, ensure_ascii=False))
        for t in vs: print(f"{t['state']:9}  {t['id']:12} {t['name'][:28]:28}  {(t['asks_you'][0]['say'] if t['asks_you'] else t['line'])[:90]}")
    elif a.do == "show":
        need(1, "THING|CHAT"); i = find(d, x[0]); t = view({i})[0]
        if a.json: return print(json.dumps(t, ensure_ascii=False))
        print(f"{t['name']} ({i}): {t['state']}\n{t['line']}")
        for q in t["asks_you"][:3]: print(f"Waiting on the person: {q['say']} (#{q['chat']}, post {q['post']})")
        for n, w in t["who"].items(): print(f"@{n} is on it in #{w['chat']}" + (", changing " + ", ".join(w["files"][-6:]) if w["files"] else ""))
        for q in t["open"][:8]: print(f"Asked, not done ({q['id']}, {q['state']}): {q['ask'][:140]}")
        print("Chats: " + " ".join("#" + c["id"] for c in t["chats"]))
        if t["with"]: print("Tied to: " + ", ".join(d[w]["name"] for w in t["with"] if w in d))
        for f in t["files"][:12]: print(f"  {f['name']}  {f['path']}")
    elif a.do == "find":
        for s, i in guess(" ".join(x), d)[:5]: print(f"{s:.2f}  {i:14} {d[i]['name'] if i in d else titles().get(i, '')}")
    elif a.do == "new":
        need(2, 'ID "Name" --chat C')
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,30}", x[0]): raise SystemExit("an id is short: small letters, digits and -")
        if x[0] in d: raise SystemExit(f"{x[0]} is there already: {d[x[0]]['name']}")
        def f(d):
            for t in d.values(): t["chats"] = [c for c in t.get("chats", []) if c not in a.chat]
            d[x[0]] = {"name": " ".join(x[1:]), "chats": a.chat, "by": os.environ.get("HIVE_NAME", "person"), "made": time.time()}
        change(f); print(f"{x[0]}: {' '.join(x[1:])}")
    elif a.do == "put":
        need(2, "CHAT... THING"); i = find(d, x[-1])
        def f(d):
            for t in d.values(): t["chats"] = [c for c in t.get("chats", []) if c not in x[:-1]]
            d[i]["chats"] += x[:-1]
        change(f); print(f"{d[i]['name']}: {' '.join(x[:-1])}")
    elif a.do in ("name", "say", "pic", "tie"):
        need(2, "THING ..."); i, rest = find(d, x[0]), " ".join(x[1:]).strip()
        if a.do == "say" and len(rest) > 120: raise SystemExit(f"{len(rest)} characters: one sentence under 90, the way you would say it to a friend")
        if a.do == "pic" and not Path(rest).expanduser().is_file(): raise SystemExit(f"no picture at {rest}")
        def f(d):
            t = d[i]
            if a.do == "name": t["name"] = rest
            elif a.do == "say": t.update(say=rest, say_at=time.time(), say_by=os.environ.get("HIVE_NAME", "person"))
            elif a.do == "pic": t["pic"] = str(Path(rest).expanduser().resolve())
            else:
                j = find(d, rest)
                for p, q in ((i, j), (j, i)): d[p]["with"] = sorted({*d[p].get("with", []), q})
        change(f); print("ok")
    else: raise SystemExit(__doc__)


if __name__ == "__main__": main()
