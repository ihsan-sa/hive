"""The second pass (projects/everyday E420, E421): before an agent's answer lands in a conversation the person started, a fresh reader with web
tools and nothing else gets the ask and the draft, and returns the version to post. Behind config.json "second_pass" (off when absent).
Whatever goes wrong here (no claude, over the time limit, output in the wrong shape), the draft is posted as it was.
A reply that reports work (since the chat began the agent changed a file or ran something that may have: readonly.py) is posted as written, because
the reader cannot see that work; so is one with a file or a drawn page in it, and one whose run left no transcript to check.
It runs outside the sandbox, from the broker's `hive post`, so it gets no file, shell or settings: WebSearch and WebFetch only, in an empty folder."""
import datetime as dt, glob, json, os, re, subprocess, tempfile, time
from pathlib import Path

CORE = Path(__file__).resolve().parent
LIMIT_S = 103       # the box's own call to the broker gives a post 120 s
MIN_CHARS = 200     # shorter is a progress line, not an answer
SEE_S = 3           # how long to wait for the transcript to show the call that makes this post
PAGE = re.compile(r"^\s*(?:```|~~~)\s*(?:html|svg)\b", re.M | re.I)
URL = re.compile(r"https?://[^\s<>\"'`\])]+")
DEF = re.compile(r"^\[\^([\w-]+)\]:\s*(.*)$", re.M)

def key(u):
    u = re.sub(r"^https?://(www\.)?", "", u.split("#")[0].rstrip(".,;:!?*_")); return u.rstrip("/").lower()

def urls(text): return {key(u): u.rstrip(".,;:!?*_") for u in URL.findall(text)}

def opened(lines):
    """The pages the reader opened: each WebFetch whose result came back without an error."""
    asked, got = {}, set()
    for l in lines:
        try: m = json.loads(l)
        except ValueError: continue
        c = (m.get("message") or {}).get("content") if isinstance(m.get("message"), dict) else None
        for b in c if isinstance(c, list) else ():
            if b.get("type") == "tool_use" and b.get("name") == "WebFetch": asked[b.get("id")] = str((b.get("input") or {}).get("url") or "")
            if b.get("type") == "tool_result" and b.get("tool_use_id") in asked and not b.get("is_error") and "REDIRECT DETECTED" not in json.dumps(b.get("content"))[:400]:
                got.add(key(asked[b["tool_use_id"]]))
    return got

def unlink(text, bad):
    """Take out the links in `bad` (keys): a named link keeps its words, a footnote goes with its marks, a bare address goes."""
    for n, body in DEF.findall(text):
        u = urls(body)
        if u and all(k in bad for k in u):
            text = re.sub(rf"^\[\^{re.escape(n)}\]:.*\n?", "", text, flags=re.M).replace(f"[^{n}]", "")
    text = re.sub(r"\[([^\]\n]+)\]\((https?://[^\s)]+)\)", lambda m: m[1] if key(m[2]) in bad else m[0], text)
    return re.sub(r"[ \t]*[(<]?" + URL.pattern + r"[)>]?", lambda m: re.search(r"[.,;:!?]*$", m[0])[0] if key(URL.search(m[0])[0]) in bad else m[0], text)

def chat_before(posts, p):
    """(the earlier messages of this chat, the ask): the ask is the person's last message, joined to any just before it that nothing answered."""
    th = [q for q in posts if q.get("thread") == p["thread"]]
    i = max((n for n, q in enumerate(th) if q.get("from") == "person"), default=-1)
    if i < 0: return [], ""
    j = i
    while j and th[j - 1].get("from") == "person": j -= 1
    say = lambda q: re.sub(r"^\s*(?:@[\w-]+\s+)+", "", str(q.get("text", ""))).strip()
    return [("They" if q.get("from") == "person" else "Reply", say(q)) for q in th[:j]][-6:], "\n\n".join(say(q) for q in th[j:i + 1])

def wanted(p, cfg, posts):
    th = str(p.get("thread") or "")
    return bool(cfg.get("second_pass")) and not p.get("to") and len(p["text"]) >= MIN_CHARS and re.fullmatch(r"\d{8}[0-9a-f]{4}", th) and th != p["id"] \
        and any(q.get("id") == th and q.get("from") == "person" for q in posts)

def calls(files, since):
    """(every tool call since `since` as (name, input, cwd), whether a shell call with `post` in it is still running)."""
    out, open_, done = [], {}, set()
    for f in files:
        for l in open(f, errors="replace"):
            if '"tool_use"' not in l and '"tool_result"' not in l: continue
            try: m = json.loads(l)
            except ValueError: continue   # the line being written
            try: at = dt.datetime.fromisoformat(m["timestamp"])
            except (ValueError, KeyError, TypeError): at = None   # no time on it: counts as this chat's
            c = (m.get("message") or {}).get("content") if isinstance(m.get("message"), dict) else None
            for b in c if isinstance(c, list) else ():
                if b.get("type") == "tool_result": done.add(b.get("tool_use_id"))
                if b.get("type") == "tool_use" and (at is None or at >= since):
                    i = b.get("input") if isinstance(b.get("input"), dict) else {}
                    out.append((str(b.get("name")), i, str(m.get("cwd") or "")))
                    if b.get("name") == "Bash" and re.search(r"\bpost\b", str(i.get("command") or "")): open_[b.get("id")] = 1
    return out, any(k not in done for k in open_)

def leave(p, posts, home, files=()):
    """Why this reply must be posted as the agent wrote it, or "": the reader sees the ask, the chat and the draft, nothing else."""
    if files or PAGE.search(p["text"]): return "a file or page in the reply"
    th = [q for q in posts if q.get("thread") == p["thread"]]
    if any(q.get("files") for q in th): return "a file in the chat"
    first = next(q for q in th if q.get("id") == p["thread"])
    since = dt.datetime.fromisoformat(first["at"])
    import outcomes, readonly
    try: session = json.loads((home / "run" / f"{str(p['from']).lower()}.json").read_text()).get("session")
    except (OSError, ValueError): session = None
    if not session or not re.fullmatch(r"[\w-]+", str(session)): return "no transcript"
    end = time.time() + SEE_S
    while True:
        got, live = calls(outcomes.distinct(glob.glob(str(home / ".claude*" / "projects" / "*" / f"{session}.jsonl"))), since)
        why = next((w for n, i, d in got if (w := readonly.changed(n, i, d))), "")
        if why: return "work: " + why
        if live: return ""
        if time.time() > end: return "no transcript"   # another harness, or a post made some way the transcript does not show
        time.sleep(.3)

def run(p, cfg, posts, state, files=()):
    """The text to post for `p`: the reader's version, or p's own."""
    draft, t0, posts = p["text"], time.time(), list(posts)   # hive's posts() can be read once
    rec = {"at": t0, "post": p["id"], "thread": p["thread"], "how": "error", "draft": draft}
    try:
        if (why := leave(p, posts, Path(state).parent, files)): rec["how"], rec["why"] = "skipped", why[:200]; return draft
        before, ask = chat_before(posts, p)
        if not ask: rec["how"], rec["why"] = "skipped", "no ask"; return draft
        q = (CORE / "secondpass.md").read_text()
        if before: q += "\nEARLIER IN THIS CHAT (already answered; for context only):\n" + "\n\n".join(f"{w}: {t[:3000]}" for w, t in before) + "\n"
        q += f"\nASK:\n{ask}\n\nDRAFT:\n{draft}\n"
        cmd = ["claude", "-p", "--safe-mode", "--strict-mcp-config", "--model", str(cfg.get("second_pass_model") or "sonnet"), "--tools", "WebSearch,WebFetch",
               "--allowedTools", "WebSearch,WebFetch", "--output-format", "stream-json", "--verbose"]
        env = {k: v for k, v in os.environ.items() if not k.startswith("HIVE_")}
        with tempfile.TemporaryDirectory(prefix="second-pass.") as d:
            out = subprocess.run(["timeout", "-k", "3", str(cfg.get("second_pass_s") or LIMIT_S), *cmd], cwd=d, env=env, input=q, capture_output=True, text=True)
        lines = out.stdout.splitlines(); z = {}
        for l in lines[::-1]:
            try: z = json.loads(l)
            except ValueError: continue
            if z.get("type") == "result": break
            z = {}
        rec["usd"], got = z.get("total_cost_usd"), opened(lines)
        head, sep, new = str(z.get("result") or "").partition("\n=====")
        new = new.strip("=\n ")
        if out.returncode == 124: rec["how"] = "over time"; return draft
        if not sep or "MISSING" not in head or len(new) < 100: rec["how"], rec["err"] = "bad output", (out.stderr[-300:] or str(z.get("result"))[:300]); return draft
        had = urls(draft); added = {k: u for k, u in urls(new).items() if k not in had}; bad = {k for k in added if k not in got}
        text = unlink(new, bad) if bad else new
        rec.update(how="posted", missing=head.strip(), revised=new, text=text, opened=sorted(got), added=sorted(added.values()), unopened=sorted(added[k] for k in bad))
        return text.rstrip() + "\n"
    except Exception as x:
        rec["err"] = repr(x)[:300]; return draft
    finally:
        rec["secs"] = round(time.time() - t0, 1)
        try:
            with open(state / "second-pass.jsonl", "a") as f: f.write(json.dumps(rec) + "\n")
        except OSError: pass
