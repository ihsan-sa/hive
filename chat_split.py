"""An agent with a very long chat starts in half a second, not eight: the next time it wakes or carries on, its chat goes on in a small new file.

Claude Code reads a chat's whole file at each start, though it sends only what follows the last summary. Over 23..26 Dec 2026, 255 of 2,494 wakes
took 15 s or more, nearly all of them in the 84 chats of 80 MB and up. `--resume OLD --fork-session --session-id NEW` writes what follows the last
summary to NEW and leaves OLD as it is. The requests sent are the same (checked on copies of eight chats against a stub server). The start that does
it reads OLD once more; the ones after it take 0.2 to 0.5 s.

starter.start asks begin() for the new id, and only that run's record says `split_from`: OLD. The next start opens NEW if chat_of() finds the whole copy
there and a message after it. Every way this can fail ends with OLD, which nothing here writes to, and that chat is then left where it is for good.
The run that opens OLD again is told which run isn't in it and which posts that one was handed (unkept). A file that can't be read right now settles
nothing: went_on() raises, and the start is tried again later. The files of OLD's helpers get a second name in NEW's folder (helpers).
In ~/.hive/chat_split, for each move:
  NEW.json    {"from": OLD, "file": its path, "name", "at": when its newest message was written} and what the log has counted of its cost (own_cost)
  OLD.to      NEW's id, there before the start: if the log loses that start (a full disk), went_on() still finds the chat
  NEW.ok      the copy was whole, so it isn't read again
  OLD.failed  OLD.to under another name: the move came to nothing
Claude Code counts a chat's cost on from the total saved in the file it opens, so NEW's figures go on from OLD's. The record and start event of every
run in such a chat say that total, `cost_from`: from it the dash (Usage.carry) and own_cost count only what the chat cost since.

On only while ~/.hive/chat_split.json is there: {"name", "until", "share": 0..1 of the agents by a stable hash of their name, "agents": [names always in],
"mb": the size from which a chat moves (80), "tell": the agent that hears of a failure}. A start that ends in an error renames it to
chat_split.json.failed, so every agent starts as before. Not for a provider's run, the sandbox or a reviewer.

A run that carries on (after a limit, a restart, or a wait for its own command) moves too since 28 Dec 2026: agents that never slept, with chats of 1.4
to 2 GB, took up to 42 s at each of those starts. Its record holds `again`, the entry and the posts it was started from, and starter.running puts
them back if it ends before its first word."""
import datetime as dt, hashlib, json, os, re, shutil, time, uuid
from pathlib import Path

STATE = Path(os.environ.get("HOME", str(Path.home()))) / ".hive"
MB, DAY = 80, 86400
KILLED = (129, 130, 137, 143)   # how Claude Code and a shell say that a signal ended them (HUP, INT, KILL, TERM)

def folder(): return STATE / "chat_split"

def stamp(): return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"   # as a chat's own lines have it

def switch(name):
    """The switch file if this agent is in it, else None."""
    try:
        t = json.loads((STATE / "chat_split.json").read_text())
        if t.get("until") and stamp() > str(t["until"]): return None
        if name in (t.get("agents") or []): return t
        return t if int(hashlib.sha1(f"{t['name']}:{name}".encode()).hexdigest()[:8], 16) / 2**32 < float(t.get("share", 0)) else None
    except Exception: return None

def note(sid):
    """What is kept about a chat that came out of another; {} for any other chat."""
    try: n = json.loads((folder() / f"{sid}.json").read_text())
    except (OSError, ValueError): return {}
    return n if isinstance(n, dict) and n.get("from") else {}

def put(f, text): tmp = f.with_name(f".{f.name}.tmp"); tmp.write_text(text); os.replace(tmp, f)   # all of it, or on a full disk nothing

def keep(sid, n): put(folder() / f"{sid}.json", json.dumps(n))

def there(read, *a):
    """read(*a), or None if there is no such file. Any other error is raised: what can't be read right now may well be there."""
    try: return read(*a)
    except (FileNotFoundError, NotADirectoryError): return None

def chat_file(login, sid):
    """The chat's file in this login, None if it has none. Not with glob, which takes a folder it can't read for an empty one."""
    d = Path(login).expanduser() / "projects"
    return next((f for x in there(os.listdir, d) or [] if there(os.stat, f := d / x / f"{sid}.jsonl")), None)

def login_of(sid):
    """The login in which a chat came out of another, None for any other chat."""
    return str(Path(n["file"]).parents[2]) if (n := note(sid)).get("file") else None

def back(f, step=1 << 20):
    """A file's lines, the last first."""
    with open(f, "rb") as h:
        at, rest = h.seek(0, 2), b""
        while at:
            n = min(step, at); at -= n; h.seek(at); rest, *lines = (h.read(n) + rest).split(b"\n"); yield from reversed(lines)
        yield rest

def newest(f, most):
    """When the newest message that a move copies was written. It copies the last summary in the file and all that follows. None if that is over `most`
    bytes, or there is no summary: the new file would be no shorter."""
    at = ""
    for ln in back(f):
        if (most := most - len(ln) - 1) < 0: return None
        if b'"user"' not in ln and b'"assistant"' not in ln: continue
        try: e = json.loads(ln)
        except ValueError: continue
        if not isinstance(e, dict) or e.get("type") not in ("user", "assistant"): continue
        at = max(at, str(e.get("timestamp") or ""))
        if e.get("isCompactSummary") and not e.get("isSidechain"): return at

def whole(f, at):
    """Did the move get through? There must be a message from after `at` in the new file, and it must lead back, parent by parent, to the first line of the
    copy. Claude Code writes the copy in one go and works on if that fails (a full disk); what it writes later can still fit, and the past is missing."""
    up, own, seen = {}, None, set()
    with open(f, "rb") as h:
        for ln in h:
            if b'"uuid"' not in ln: continue
            try: e = json.loads(ln)
            except ValueError: continue
            if not isinstance(e, dict) or not e.get("uuid"): continue
            up.setdefault(e["uuid"], e.get("parentUuid"))
            if not own and not e.get("isSidechain") and e.get("type") in ("user", "assistant") and str(e.get("timestamp") or "") > at: own = e["uuid"]
    if not own: return False
    while own in up and own not in seen: seen.add(own); own = up[own]
    return own is None

def saved(f):
    """The cost total last saved in a chat file, from which the next run in it counts on: {"c": dollars, "mu": {model: [input, output, cache read and
    cache write tokens, dollars]}}. A run saves it as it ends; one that was killed leaves the total before it, or none in a new file: then it is 0."""
    for ln in back(f):
        if b'"cost-state"' not in ln: continue
        try: e = json.loads(ln)
        except ValueError: continue
        if isinstance(e, dict) and e.get("type") == "cost-state":
            return {"c": e.get("totalCostUSD") or 0, "mu": {m: [u.get(k) or 0 for k in ("inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens", "costUSD")]
                                                            for m, u in (e.get("modelUsage") or {}).items()}}
    return {"c": 0, "mu": {}}

def helpers(f, new):
    """The files of the chat's helpers get a second name (a hard link) in the new chat's folder, where Claude Code looks for them: without them the chat
    isn't told of a helper that was cut off, and can't write to one it had (SendMessage). What a helper goes on to write is in both folders, each line
    with the id of the chat it ran in, by which the cost (modules/cost) and `hive subagents` count it once. Claude Code writes the record of the calls
    beside them (model-calls) as a new file each time, so that stays with the old chat, whose calls it has."""
    if (h := f.with_suffix("") / "subagents").is_dir():
        shutil.copytree(h, f.with_name(new) / "subagents", copy_function=os.link, ignore=lambda _, names: {"model-calls"} & set(names))

def begin(name, old, login):
    """(new id, the old chat's file, its saved cost total) if this start should move the chat, with its notes written; else None, and it opens the old one as
    always. Not a chat that was to move before, and not if the clock was set back: the copied messages must be older than the run's own."""
    try:
        d = folder()
        if not (t := switch(name)) or (d / f"{old}.to").exists() or (d / f"{old}.failed").exists(): return None
        f = chat_file(login, old)
        if not f or (size := f.stat().st_size) < float(t.get("mb", MB)) * 1e6 or not (at := newest(f, size / 2)) or at >= stamp(): return None
        new, cost = str(uuid.uuid4()), saved(f); d.mkdir(parents=True, exist_ok=True)
        if (w := STATE / "wide" / old).exists(): shutil.copy(w, w.with_name(new))   # starter.wide_mark: it keeps its wider window
        try: helpers(f, new); keep(new, {"from": old, "file": str(f), "name": name, "at": at}); put(d / f"{old}.to", new)
        except Exception: shutil.rmtree(f.with_name(new), ignore_errors=True); raise   # only the second names, made just now
        return new, f, cost
    except Exception: return None

def got_through(old, new, login):
    """Did the move of the chat old to new get through (whole)? Raises an OSError if that can't be read right now."""
    d = folder()
    if (d / f"{old}.failed").exists(): return False
    if (d / f"{new}.ok").exists(): return True
    try: at = json.loads(there((d / f"{new}.json").read_text) or "{}").get("at")
    except (ValueError, AttributeError): return False   # a power cut can leave a note empty
    if not at or not (f := chat_file(login, new)) or not whole(f, at): return False
    try: (d / f"{new}.ok").touch()
    except OSError: pass
    return True

def chat_of(r, sid):
    """The chat to open after run r, which printed the id sid: the new one if the move got through, else the old one. The old one too if that can't be
    read right now, which gives nothing up: went_on() asks again before a start opens it."""
    old = r.get("split_from")
    if not old or sid == old: return sid
    try: return sid if got_through(old, sid, r.get("login") or "~/.claude") else old
    except Exception: return old

def went_on(sid, login):
    """The chat sid, or the one it went on in: the log may have lost the start that moved it, on another login (login_of) too, or chat_of couldn't read it.
    Asked before every start that opens a chat, as opened() then gives the move up. Raises an OSError if it can't be read right now."""
    while (to := there(lambda: (folder() / f"{sid}.to").read_text(errors="replace"))) and got_through(sid, to, login_of(to) or login): sid = to
    return sid

def spoke(out):
    """Has a run's log an answer of the model's? A limit, or an error, is an `assistant` line too, from the model <synthetic>. Codex writes an answer as an
    agent_message, and Kimi's log ends with a resume_hint once it has answered."""
    try:
        with open(out, errors="replace") as f:
            for ln in f:
                if not any(k in ln for k in ('"assistant"', '"agent_message"', "session.resume_hint")): continue
                try: e = json.loads(ln)
                except ValueError: continue
                kind = e.get("type") if isinstance(e, dict) else None
                if kind == "assistant" and (e.get("message") or {}).get("model") != "<synthetic>" or kind == "session.resume_hint" \
                        or kind == "item.completed" and (e.get("item") or {}).get("type") == "agent_message": return True
    except (OSError, TypeError): pass
    return False

def unkept(r, sid):
    """For a start that opens the chat sid after run r: a run that isn't in it, because its copy came to nothing. {"name", "at", "out": its log, "slept":
    the posts it was handed, at its start and while it ran}; None if there is none. The start says so in the prompt (unkept_note) and in its own
    record, as that run may end before its first word too: then the next one is told."""
    if not r.get("split_from") or r["split_from"] != sid: return None if not r.get("unkept") or spoke(r.get("out")) else r["unkept"]
    ps = [{k: p[k] for k in ("id", "thread") if p.get(k)} for p in r.get("slept") or []] + [{"id": i} for i in r.get("woke") or []]; batch = []
    try:
        since = int(dt.datetime.fromisoformat(r["at"]).timestamp())
        for x in (STATE / "delivered" / r["name"]).read_text().split():   # the inbox hook's list: the ids of a batch, then @ and its time
            if not x.startswith("@"): batch.append({"id": x}); continue
            if x[1:].isdigit() and int(x[1:]) >= since: ps += batch
            batch = []
    except (OSError, KeyError, TypeError, ValueError): pass
    return {**{k: r.get(k) for k in ("name", "at", "out")}, "slept": list({p["id"]: p for p in reversed(ps)}.values())[::-1]}

def unkept_note(u, name, prompt):
    """What the prompt of the run `name` says of a run that isn't in its chat. The posts that the prompt names already aren't named again."""
    ids = [p["id"] for p in u["slept"] if not re.search(rf"\b{re.escape(p['id'])}\b", prompt)]; mine = u["name"] == name
    return (f" The chat of {'your' if mine else '@' + u['name'] + chr(39) + 's'} run that began {str(u['at'])[:16].replace('T', ' ')} UTC could not be kept"
            + (", so you don't remember that run" if mine else "") + f": what it did is in {u['out']} (search it, don't read it whole)."
            + (f" It was handed {'this post' if len(ids) == 1 else 'these posts'}: {', '.join(f'`hive read --id {i}`' for i in ids)}. "
               "Read each, see in that log and in its thread what came of it, and do what is still open." if ids else "")
            + (" Shells, helpers and commands you remember starting may have ended since: check before you wait for one or run it again." if mine else ""))

def give_up(old):
    """The move of this chat, if there was one, came to nothing. A rename, as that needs no room on a full disk."""
    try: os.replace(folder() / f"{old}.to", folder() / f"{old}.failed")
    except OSError: pass

def opened(sid, login):
    """A start is about to open the chat sid as it is. So if that was to move, it came to nothing. The files it came out of are touched once a day, as Claude
    Code deletes a chat 30 days after its last write. Returns the total this run counts on from, for its record, if the chat came out of another; else None."""
    give_up(sid); n = here = note(sid)
    while n:
        try:
            if time.time() - os.stat(n["file"]).st_mtime > DAY: os.utime(n["file"])
        except (OSError, KeyError): pass
        n = note(n["from"])
    try: return saved(chat_file(login, sid)) if here else None
    except Exception: return None

def failed(r, code):
    """Run r was to move its chat and ended before its first word. After an error the move is off for everyone, and this chat stays where it was, whatever the
    new file holds. A kill says nothing against either: chat_of and opened settle it. Returns who hears that it is off, else None."""
    if (code or 0) <= 0 or code in KILLED: return None
    give_up(r["split_from"]); s = STATE / "chat_split.json"
    try: tell = json.loads(s.read_text()).get("tell") or "person"; os.replace(s, s.with_name(s.name + ".failed")); return tell
    except (OSError, ValueError): return None   # off already: another one failed first

def counted(sid, log):
    """The total to which the log has counted a chat, in Claude Code's figures (a moved chat's `end` events say its own part only); None if to none."""
    n = note(sid)
    if "last" in n: return n["last"]
    if n: return counted(n["from"], log)
    tag = sid.encode()
    for ln in back(log):
        if tag not in ln or b'"cost"' not in ln: continue
        try: e = json.loads(ln)
        except ValueError: continue
        if e.get("event") == "end" and e.get("session") == sid and isinstance(e.get("cost"), (int, float)): return e["cost"]
    return None

def own_cost(r, cost, log):
    """What the chat of run r has cost since it came out of another, for r's `end` event: what reads the log takes a chat's first total as all new. r's
    share is its total less the one it started from (cost_from); or less what the log had counted, if that is less: a summary made while the agent
    slept is in the saved total, and no log has it. For any other chat it is the total as it is."""
    n = note(r["session"])
    if not n or cost is None: return cost
    try:
        at, run = (r.get("cost_from") or {}).get("c"), [r.get("out"), r.get("pid")]   # two starts in one second share a log's name
        if n.get("run") != run: n.update(run=run, was=[n.get("own", 0.0), counted(r["session"], log)])   # the same run looked at twice counts once
        own, last = n["was"]
        n.update(own=round(own + max(0.0, cost - min(x for x in (last, at) if x is not None)), 6), last=cost)
    except (OSError, TypeError, ValueError): return None   # better none than its whole past as new: the next run's figure has it
    try: keep(r["session"], n)
    except OSError: pass
    return n["own"]

def copied(d):
    """Is this line of a chat file a copy from the chat it came out of? Its usage counts there. Claude Code leaves the old id on a copied answer."""
    return bool(d.get("requestSessionId")) and d["requestSessionId"] != d.get("sessionId")

def without_failed_moves(log):
    """The log as if no start that was to move a chat had failed, for what follows a chat from one run to the next (outcomes, progress). Such a start names the
    old chat, but the one after it opens that chat again and names nothing, or the new one after a kill. So the failed start is out, with its end, and the next
    one in the new chat says where that came from. The same list if no move failed."""
    old = {r.get("session"): r.get("split_from") for r in log if r.get("event") == "split_failed"}
    if not old: return log
    out, gone = [], set()
    for r in log:
        what, sid = r.get("event"), r.get("session")
        if what == "split_failed": continue
        if what == "start" and sid in old:
            if r.get("split_from"): gone.add((sid, r.get("pid"))); continue
            r = {**r, "split_from": old.pop(sid)}
        elif what == "end" and (sid, r.get("pid")) in gone: continue
        out.append(r)
    return out
