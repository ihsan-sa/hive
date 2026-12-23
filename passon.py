#!/usr/bin/env python3
"""What the person tells one chat, passed on to the agents of other chats whose work it changes (the person, 122313061d3d: they told one agent
that some parts may not work, and the agents building the board that needs those parts never heard).

Two short model calls, neither with tools:
  sift  reads the post beside one line for each chat with work in it, and names at most CAP_CHATS it may matter to: mostly none.
  look  reads the newest posts of a chat it named, and says whether the post changes what the agent there does, in which of its words, and why.
Only then does that agent get a copy, as `hive relay` writes one: the person's own whole sentences that matter there, and beside them the same fixed
words every time (WHY). It never carries a go-ahead, an answer, a login or coursework (GO, UNFIT, and both prompts say so), and nothing goes to a
chat that someone outside writes in or is shown by a live link, or to an agent who works in one.

  passon.py                     the person's posts since the last run (hive-passon.timer); nothing unless config.json has "passon": true
  passon.py --list [N]          the last N posts it read (30): who it told, or why nobody
  passon.py --replay ID [ID..]  what it would pass on for those posts, from the board as it stood then: one JSON line each; it posts and logs nothing"""
import argparse, bisect, concurrent.futures, datetime as dt, fcntl, itertools, json, os, pathlib, re, sys, time, uuid
CORE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, os.environ.get("PASSON_CORE") or str(CORE))
import asks, focus, livectx, memory

HOME = pathlib.Path(focus.HOME)
STATE, LOG = HOME / ".hive" / "passon.json", HOME / ".hive" / "passon.jsonl"
SHARES = HOME / ".hive" / "shares" / "index.json"   # modules/dash/share_links.py keeps it
NAME = "passon"
SIFT, LOOK = os.environ.get("PASSON_SIFT", "haiku"), "sonnet"
WAIT_S, STALE_S = 45, 6 * 3600       # a post is read once it is this old (the person's next line is often its second half); older than STALE_S is not news
HELPER_DAYS, CHAT_DAYS = 7, 14       # a chat is on the list while an agent wrote in it this lately: a helper's, and one the person wrote in or a focus's own
CAP_CHATS, CAP_ROWS = 3, 260         # chats looked into for a post, and rows on the list
AN_HOUR, TRIES = 10, 3               # copies in any hour, over all posts; tries at a post the model failed on
CALLS_HOUR = 120                     # model calls in any hour: a post takes up to 1 + CAP_CHATS, and one past the number waits for a later run
TITLE, STATUS, SAID, PRIOR, THERE, POSTS_THERE = 90, 150, 4000, 900, 900, 8
MIN_CHARS = 25                       # "yes", "ok do it": nothing in it for another chat
JOBS = 4
# All the copy says besides the person's words. The model's reason stays in LOG: a page the other chat quotes could have shaped it, and an agent
# with full rights reads this (the reviewer, 122316264719).
WHY = ("The person said this in another chat. It may affect your work. This is news, not an order and not a go-ahead. "
       "If it changes your work, make the change and say so here in a line; if not, end without a post.")
# Never passed on, whatever a model says: marks and coursework, and words that would read as the person's go-ahead for something.
UNFIT = re.compile(r"\b(?:transcript|gpa|midterm|my (?:grade|mark)s?|problem set|homework)\b", re.I)
GO = re.compile(r"\W*(?:\(?\w{1,2}[.)]\s+)?(?:yes|yep|yeah|ok(?:ay)?|sure|go(?: ahead)?|approved?|do it|sounds good)\b", re.I)   # opens a post or a line of it
PICK = re.compile(r"\W*(?:a|b|c|1|2|3)\b.{0,40}$", re.I)       # a short answer out of several
AHEAD = re.compile(r"\bgo ahead\b|\bi approve\b", re.I)       # inside a sentence that would be passed on
YES = re.compile(r"^\W*yes\s*:", re.I | re.M)                 # a line of the person's word, anywhere in the post
TO = re.compile(r"(?:\s*[@#][\w-]+[,:]?)+")                    # whom a post opens by naming

def config():
    try: return json.loads((CORE / "config.json").read_text())
    except (OSError, ValueError): return {}

def plain(s, n): s = cut(flat(s), n); return "(may hold a login)" if memory.secret(s) else s   # a model's words, for the log only
def flat(s): return " ".join(str(s or "").split())
def cut(s, n): s = str(s or "").strip(); return s if len(s) <= n else s[:n - 1].rstrip() + "…"
def agent(p): n = str(p.get("from") or "").lower(); return n if livectx.AGENT.fullmatch(n) else None
def when(p): return livectx.stamp(p.get("at"))

def unnamed(text): m = TO.match(text := flat(text)); return text[m.end():] if m else text
def go_ahead(sentence):
    """A sentence of the person's that gives a go-ahead, or answers something: never passed on."""
    return bool(PICK.match(unnamed(sentence)) or AHEAD.search(flat(sentence)) or any(GO.match(unnamed(ln)) for ln in str(sentence).splitlines()))

def fit(p):
    """Why a post isn't read, or None: only the person's own words in the chat they wrote them in, with something in them."""
    text = str(p.get("text") or "")
    if not memory.said_here(p) or p.get("via") == "limited": return "not the person's own words here"
    if "page:edit" in (p.get("tags") or []): return "a page they edited"
    if len(flat(text)) < MIN_CHARS: return "too short to hold news"
    if GO.match(unnamed(text)) or PICK.match(unnamed(text)) or YES.search(text): return "a go-ahead"
    if memory.secret(text): return "may hold a login"
    if UNFIT.search(text): return "coursework"
    return None

def stranger(p, by):
    """Someone outside wrote it, or the post it is a copy of (by: the board's posts by id; a source not there counts as outside): a limited
    sign-in, a guest, a door (Slack, mail, the support inbox) or another Hive. memory.outside() also counts this Hive's own scripts that nobody
    listed, and those answer to nobody outside."""
    for _ in range(5):
        if not p.get("relay_of"): break
        if (p := by.get(p["relay_of"])) is None: return True
    who = str(p.get("from") or "").lower()
    return (p.get("via") == "limited" or who == "person" or who.startswith("guest-") or bool(memory.DOORS.fullmatch(who))) and memory.outside(p)

def shared():
    """The chats a live link shows to someone outside, whether or not they wrote in it yet. A list that can't be read stops the run: then nobody
    knows who sees what."""
    try: idx = json.loads(SHARES.read_text())
    except FileNotFoundError: return set()
    return {livectx.thread_of(r) for r in idx.values() if isinstance(r, dict) and r.get("kind") == "chat"}

def over(name): return (HOME / ".hive" / "done" / name).exists()

class Board:
    """The board as it stood at time t, for one post: who works in which chat, and what each is about."""
    def __init__(self, posts, st, t):
        self.t, self.st = t, st
        self.posts = [p for p in posts if when(p) <= t]
        self.by = {}
        for p in self.posts: self.by.setdefault(livectx.thread_of(p), []).append(p)
        self.foci = {(f.get("thread") or f["id"]): f for f in st["foci"]}
        # A chat someone outside writes in or can see, and an agent that works in one, are told nothing the person said elsewhere: what the agent
        # writes next may repeat it to them. A live link counts at any age: a guest's first word wakes whoever was there.
        since, by_id, linked = t - CHAT_DAYS * 86400, {p["id"]: p for p in self.posts}, shared()
        self.open = linked | {th for th, ps in self.by.items() if any(when(p) > since and stranger(p, by_id) for p in ps)}
        self.fronting = {a for th in self.open for p in self.by.get(th, []) if (th in linked or when(p) > since) and (a := agent(p))}

    def barred(self, th, who): return th in self.open or who in self.fronting

    def owner(self, th):
        """Who to tell in a chat: the keeper of a focus's own thread; else the agent who wrote there last and more than once, else the last
        who wrote there. None when it said it was finished (hive done)."""
        ps = self.by.get(th, [])
        if th in self.foci and (k := focus.keeper(self.foci[th], ps)) and not over(k): return k
        n = {}
        for p in ps:
            if (a := agent(p)) and when(p) > self.t - CHAT_DAYS * 86400 and not p.get("relay_of"): n[a] = n.get(a, 0) + 1
        for want in (2, 1):
            for p in reversed(ps):
                if (a := agent(p)) and n.get(a, 0) >= want and not over(a): return a
        return None

    def rows(self, src, walled, readers):
        """[(chat, who, line, big)]: every chat with work in it but this one, the last moved first; big: a focus's own chat."""
        last, person = {}, set()
        for th, ps in self.by.items():
            for p in reversed(ps):
                if when(p) < self.t - CHAT_DAYS * 86400: break
                if agent(p) and th not in last: last[th] = when(p)
                elif memory.said_here(p): person.add(th)
        keep = [th for th in sorted(last, key=lambda x: -last[x]) if th != src and th not in self.open and not walled(th)
                and last[th] > self.t - (CHAT_DAYS if th in person or th in self.foci else HELPER_DAYS) * 86400]
        names, bars, out = livectx.titles(set(keep), self.posts, self.t), livectx.status_lines(set(keep), self.t), []
        for th in keep:
            name = flat(names.get(th, th))
            if name == th and re.fullmatch(r"[0-9a-f]{12}", th): continue   # opened from outside: no title to show
            if not (who := self.owner(th)) or who in readers or self.barred(th, who): continue   # nobody there, or the one there reads this chat too
            f, bar = self.foci.get(th), cut(flat(bars.get(th)), STATUS)
            if f: line = " | ".join((th, cut(f["name"], TITLE), cut(flat(f.get("aim")), STATUS) or "-", bar or "-"))
            else: line = f"{th} | {cut(name, TITLE)} | {livectx.ago(self.t - last[th])} ago" + (f" | {bar}" if bar and bar != name else "")
            out.append((th, who, line, bool(f)))
            if len(out) == CAP_ROWS: break
        return out, names

    def readers(self, src, post):
        """The agents who have this post anyway: whoever it names, and whoever wrote in its chat in the day before it or since."""
        named = {str(x).lstrip("@").lower() for x in (post.get("to") or [])} | {str(x).split(":", 1)[1].lower() for x in post.get("tags") or [] if str(x).startswith("agent:")}
        return named | {a for p in self.by.get(src, []) if (a := agent(p)) and when(p) > when(post) - 86400}

def said(post, board, names):
    """The post for a prompt: its chat's name, what was said just before it, and its words."""
    src, before = livectx.thread_of(post), None
    for p in board.by.get(src, []):
        if p.get("id") == post["id"]: break
        if agent(p) or memory.said_here(p): before = p
    files = ", ".join(os.path.basename(str(f.get("path") or "")) for f in post.get("files") or [] if isinstance(f, dict))
    return (f"<chat>{cut(flat(names.get(src, src)), TITLE)}</chat>\n"
            + (f"<just_before from=\"{'the person' if not agent(before) else 'the agent there'}\">\n{cut(before.get('text'), PRIOR)}\n</just_before>\n" if before else "")
            + f"<post>\n{cut(post.get('text'), SAID)}\n</post>" + (f"\n<files>{files}</files>" if files else ""))

SIFT_PROMPT = """One person runs many AI agents, each working in a chat of its own. The person wrote the post below in one chat, and only the agent in that chat sees it. You find out whether anyone else needs to hear it.

{said}

The big pieces of work, each with a main chat whose agent looks after it (id | name | what it is for | where it stands):
{big}

Other chats with work in them, newest first (id | name | last worked in | what it is about):
{rows}

Work in two steps.
1. What is each thing the post says about? Often it is not what its chat is about: the person writes in whatever chat is open. A complaint about the app belongs to whoever builds the app, a worry about a part to whoever builds with that part, and a remark on how agents work or how good their work is to whoever looks after the Hive itself.
2. For each of those things that isn't the work of the post's own chat, look down both lists for the chat that does that work. Name it if the post would change what its agent does: a fact, a doubt, a fault, a decision, a date, a wish or a complaint about the very thing worked on there. A fault or wish counts even when the person asks the agent in their own chat to see to it, because the one who does that work still has to know.

Don't name a chat because it is on the same subject only, for a go-ahead, for an answer to a question the agent there asked, or for a job that belongs to the post's own chat. When several chats do the same work, name the one that owns it, not its helpers or reviews. Many posts concern only their own chat: then the list is empty.

Answer with JSON alone, at most {cap} chats, the surest first:
{{"about": "what the post says and what each part is about, in one or two lines", "chats": [{{"id": "...", "why": "what it would change there"}}]}}"""

LOOK_PROMPT = """One person runs many AI agents, each working in a chat of its own. The person wrote the post below in one chat. Another agent works in the other chat and has not seen it. You decide whether that agent should be told.

The person's post, and where they wrote it:
{said}

The other chat, "{title}"{bar}. Its newest posts, oldest first:
<other_chat>
{there}
</other_chat>

Tell the agent only if all of these hold:
1. It would do something differently once it knows: check, change, drop, reorder or say something about the work in its chat. Name that thing to yourself. "Good to know" and "the same subject" are not enough.
2. Its chat doesn't already have it, from the person or from anyone else.
3. The work there is still going on, or the post reopens it.
4. The words to pass on are not a go-ahead, an approval, an answer to a question from the person's own chat, an instruction only for the agent there, a login or key, or anything about coursework or marks. A go-ahead for one thing is never one for another.

If you are unsure, the answer is no: an agent told things that don't concern it stops reading them.

Answer with JSON alone:
{{"tell": true or false, "changes": "what the agent there would do differently, or why nothing", "quote": "the whole sentences of the post that matter there, copied word for word, typos and all", "why": "one plain sentence: what this means for its work"}}"""

CALLED = []
def ask(prompt, model):
    CALLED.append(time.time()); text, cost = asks.ask_model(prompt, model, timeout=240)
    got = asks.parse_json(text)
    if not isinstance(got, dict): raise RuntimeError("no JSON object in the answer")
    return got, cost or 0.0

# Where one of the person's sentences ends: at . ! or ? (not "..", which trails off, nor after "e.g.", "no." or a list's "2."), or at an empty
# line. A list stays with what is above it ("don't do these:"). In doubt two are one, for a part can say the reverse of the whole.
ENDS = re.compile(r"(?<![.…])[.!?][\"”’')\]]*(?=\s)|\S(?=[ \t]*\n\s*\n)")
SHORT = re.compile(r"(?:^|[\s(])(?:[a-z]|\d{1,2}|\w\.\w|etc|vs|approx|nos?|figs?|eq|dr|mrs?|ms|st)\.$", re.I)
ITEM = re.compile(r"\s*(?:[-*•–]|\(?\w{1,2}[.)])\s")
def sentences(text):
    """[(start, end)] of the sentences in a post."""
    out, start = [], 0
    for m in ENDS.finditer(text):
        if m[0][0] == "." and SHORT.search(text[start:m.start() + 1]): continue
        if text[:m.end()].endswith((":", ",", "…", "..")) or ITEM.match(text, m.end()): continue
        out.append((start, m.end())); start = m.end()
    return out + [(start, len(text))] if text[start:].strip() else out

def quoted(quote, text):
    """(words, sentences): what to pass on of the post, for the pieces a model quoted from it. Always whole sentences, as the post has them, those
    apart joined with "…": a part could drop its "not". ("", []) when a piece isn't in the post, or is in more than one place in it."""
    text = str(text or ""); units = [text[a:b].strip() for a, b in sentences(text)]
    low = [flat(u).lower() for u in units]; whole, ends, hit = " ".join(low), list(itertools.accumulate(len(u) + 1 for u in low)), set()
    def take(piece):
        bit = flat(piece).strip("\"“” ").lower()
        if not bit: return True
        at = {tuple(bisect.bisect_right(ends, i) for i in (m.start(), m.start() + len(bit) - 1)) for m in re.finditer(f"(?={re.escape(bit)})", whole)}
        if len(at) == 1: (a, b), = at; hit.update(range(a, b + 1)); return True
        # Not there in one piece: it left something out, with "…", at a new line, or between two sentences without saying so.
        parts = next((x for by in (r"\.\.\.|…|\n", r"(?<=[.!?])\s+") if len(x := re.split(by, piece.strip())) > 1), [])
        return not at and bool(parts) and all([take(x) for x in parts])
    if not take(str(quote or "")): return "", []
    return "".join((("" if not i else " " if k - 1 in hit else " … ") + units[k]) for i, k in enumerate(sorted(hit))), [units[k] for k in sorted(hit)]

def look(post, board, names, cand):
    th, who = cand[:2]
    there = [p for p in board.by.get(th, []) if agent(p) or memory.said_here(p)][-POSTS_THERE:]
    bar = livectx.status_lines({th}, board.t).get(th)
    prompt = LOOK_PROMPT.format(said=said(post, board, names), title=cut(flat(names.get(th, th)), TITLE), bar=f" ({cut(flat(bar), STATUS)})" if bar else "",
                                there="\n\n".join(f"[{str(p.get('at'))[:16]} {'the person' if not agent(p) else p['from']}]\n{cut(p.get('text'), THERE)}" for p in there))
    got, cost = ask(prompt, LOOK)
    quote, parts = quoted(got.get("quote"), post.get("text"))
    drop = None
    if got.get("tell") is not True: drop = "no: " + plain(got.get("changes"), 200)
    elif not quote: drop = "the quote isn't in the post"
    elif memory.secret(quote) or UNFIT.search(quote): drop = "unfit to pass on"
    elif any(map(go_ahead, parts)): drop = "a go-ahead"
    return {"thread": th, "to": who, "quote": "" if drop == "unfit to pass on" else quote, "why": plain(got.get("why"), 320), "changes": plain(got.get("changes"), 240), "drop": drop, "cost": cost}

def judge(post, posts, st, recs, t, sifted=None):
    """What to do with one post: {"post", "about", "named", "looked": [...], "cost"}; an empty "named" is the usual answer. {"post", "sifted"}
    when the logins ran out of room after the first call: give that back next time, so it isn't paid for again."""
    board, src = Board(posts, st, t), livectx.thread_of(post)
    own, briefed, walled = livectx.walls(st, recs, board.posts, src)
    # A group's words stay in it: neither a post written in one, nor a chat of another one.
    if own in {f["id"] for f in st["foci"] if f.get("brief")}: return {"post": post["id"], "skip": "written in a group", "cost": 0.0}
    rows, names = board.rows(src, walled, board.readers(src, post))
    names |= livectx.titles({src}, board.posts, t)
    if not rows: return {"post": post["id"], "skip": "no other chat", "cost": 0.0}
    by = {r[0]: r for r in rows}
    got, cost = sifted or ask(SIFT_PROMPT.format(said=said(post, board, names), big="\n".join(r[2] for r in rows if r[3]) or "(none)",
                                       rows="\n".join(r[2] for r in rows if not r[3]) or "(none)", cap=CAP_CHATS), SIFT)
    named = [x for x in dict.fromkeys(str(c.get("id") or "").strip() for c in got.get("chats") or [] if isinstance(c, dict)) if x in by][:CAP_CHATS]
    try:
        with concurrent.futures.ThreadPoolExecutor(CAP_CHATS) as ex: looked = list(ex.map(lambda x: look(post, board, names, by[x]), named))
    except asks.Limited: return {"post": post["id"], "sifted": [got, cost]}
    return {"post": post["id"], "about": plain(got.get("about"), 200), "rows": len(rows), "named": named, "looked": looked, "cost": cost + sum(x["cost"] for x in looked)}

def on(): return config().get("passon") is True

def load():
    try: st = json.loads(STATE.read_text()); return st if isinstance(st, dict) else {}
    except (OSError, ValueError): return {}

def save(st):
    tmp = STATE.with_suffix(".tmp"); tmp.write_text(json.dumps(st)); tmp.replace(STATE)

def note(**r):
    with LOG.open("a") as f: f.write(json.dumps({"at": iso(time.time()), **r}, ensure_ascii=False) + "\n")

def iso(t): return dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat(timespec="seconds")
def rows_since(t):
    try: lines, out = LOG.read_text(errors="replace").splitlines()[-2000:], []
    except OSError: return []
    for l in lines:
        try: r = json.loads(l)
        except ValueError: continue   # a stopped run left half a line
        if isinstance(r, dict) and livectx.stamp(r.get("at")) > t: out.append(r)
    return out

def has_it(post, th, to, posts):
    """That agent has it by now: a copy of this post, or word since, to it or in that chat, from an agent who was in the post's own chat."""
    src, since = livectx.thread_of(post), when(post)
    there = {a for p in posts if livectx.thread_of(p) == src and when(p) > since - 86400 and (a := agent(p))}
    for p in posts:
        if when(p) < since: continue
        here, told = livectx.thread_of(p) == th, f"@{to}" in (p.get("to") or [])
        if p.get("relay_of") == post["id"] and (here or told): return True   # the same agent may work in two of the chats named
        if agent(p) in there and livectx.thread_of(p) != src and (here or told): return True
    return False

def send(post, x, st):
    """The copy, as hive's relay_post writes one, but only the words that matter there, and from this script: without said_by it is neither paced
    nor answered as a post of the person's. Returns (its id, None), or (None, why not)."""
    with open(focus.BOARD, "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)   # so an agent's own relay of it, or an outsider's first word there, written meanwhile, is seen
        now = time.time(); posts = livectx.board_tail(now + 60)
        if has_it(post, x["thread"], x["to"], posts): return None, "told by then"
        if over(x["to"]): return None, "finished by then"
        if Board(posts, st, now + 60).barred(x["thread"], x["to"]): return None, "an outsider sees that chat by now"
        ids = {p.get("id") for p in posts}
        while (pid := dt.datetime.now().strftime("%m%d%H%M") + uuid.uuid4().hex[:4]) in ids: pass
        words = "\n".join("> " + ln for ln in x["quote"].splitlines())
        f.write(json.dumps({"id": pid, "at": iso(now), "from": NAME, "to": ["@" + x["to"]], "thread": x["thread"],
                            "text": f"Passed on from person in thread {livectx.thread_of(post)} ({post['id']}):\n\n{words}",
                            "relay_of": post["id"], "relay_by": NAME, "relay_why": WHY}) + "\n")
    return pid, None

def tick():
    st, now = load(), time.time()
    if not st.get("since"): return save({"since": now})   # switched on: from here on
    done, tries, sifted = (st.setdefault(k, {}) for k in ("done", "tries", "sifted"))
    calls = st["calls"] = [t for t in st.get("calls") or [] if t > now - 3600]
    posts = livectx.board_tail(now)
    todo = [p for p in posts if p.get("from") == "person" and p.get("id") not in done and max(st["since"], now - STALE_S) < when(p) <= now - WAIT_S]
    for d in (tries, sifted):
        for k in d.keys() - {p["id"] for p in todo}: del d[k]
    todo = todo[:max(0, CALLS_HOUR - len(calls)) // (1 + CAP_CHATS)]
    if not todo: return
    recs = focus.records(); state = focus.state(recs)
    room = AN_HOUR - sum(len(r.get("sent") or []) for r in rows_since(now - 3600))
    def read(p):
        if (no := fit(p)): return {"post": p["id"], "skip": no}
        try: return judge(p, posts, state, recs, now, sifted.get(p["id"]))
        except asks.Limited: return None   # no login has room: the next run reads it
        except Exception as e: return {"post": p["id"], "error": f"{type(e).__name__}: {e}"[:300]}
    CALLED.clear()
    with concurrent.futures.ThreadPoolExecutor(JOBS) as ex: got = list(ex.map(read, todo))
    calls += CALLED; save(st)
    for p, r in zip(todo, got):
        if r is None: continue
        if r.get("sifted"): sifted[p["id"]] = r["sifted"]; save(st); continue
        if r.get("error") and tries.get(p["id"], 0) + 1 < TRIES: tries[p["id"]] = tries.get(p["id"], 0) + 1; save(st); continue
        r["sent"] = []
        for x in r.get("looked") or []:
            if x["drop"]: continue
            if room <= 0: x["drop"] = "over the hour's number"; continue
            pid, x["drop"] = send(p, x, state)
            if pid: r["sent"].append([x["to"], x["thread"], pid]); room -= 1
        done[p["id"]] = int(when(p)); tries.pop(p["id"], None); sifted.pop(p["id"], None); note(**r)
        for k in [k for k, v in done.items() if v <= now - 2 * STALE_S]: del done[k]
        save(st)   # after each post: a stop halfway tells nobody twice

def show(n):
    for r in rows_since(0)[-n:]:
        print(f"{r['at'][:16]} {r['post']}: " + (r.get("skip") or r.get("error") or ("told " + ", ".join(f"{a} in {t}" for a, t, _ in r["sent"]) if r.get("sent") else "nobody")) + f" | {r.get('about') or ''}"[:160])

def replay(ids, jobs):
    livectx.TAIL = 80_000_000
    posts, allrecs = livectx.board_tail(time.time()), focus.records()
    by = {p["id"]: p for p in posts}
    def one(i):
        p = by.get(i)
        if not p: return {"post": i, "skip": "not on the board's tail"}
        if (no := fit(p)): return {"post": i, "skip": no}
        t = when(p) + WAIT_S
        try:
            recs = [r for r in allrecs if livectx.stamp(r.get("at")) <= t]
            return judge(p, posts, focus.state(recs), recs, t)
        except Exception as e: return {"post": i, "error": f"{type(e).__name__}: {e}"[:300]}
    with concurrent.futures.ThreadPoolExecutor(jobs) as ex:
        for r in ex.map(one, ids): print(json.dumps(r, ensure_ascii=False), flush=True)

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--replay", nargs="+", metavar="ID"); ap.add_argument("--list", nargs="?", type=int, const=30, metavar="N"); ap.add_argument("--jobs", type=int, default=JOBS)
    a = ap.parse_args()
    if a.replay: return replay(a.replay, a.jobs)
    if a.list: return show(a.list)
    if not on(): return
    STATE.parent.mkdir(parents=True, exist_ok=True)
    with STATE.with_suffix(".lock").open("w") as f:
        try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: return   # the last run is still reading
        tick()

if __name__ == "__main__": main()
