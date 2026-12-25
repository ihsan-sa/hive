#!/usr/bin/env python3
"""hive picture [--thread T] [--edit FILE] <<'X' ... X: a real picture (a photo, a painted scene, a cartoon), or an edit of one, through the owner's own
ChatGPT sign-in. The job goes to a Codex agent on that sign-in, in a thread of its own; it makes the picture with its built-in image tool and posts it
there. This waits for it and prints the file, and the agent that asked posts it in its chat, so the chat stays with that agent and the next message
("make it night") reaches it too. No sign-in, or its limit used up: nothing is sent, exit 3, and the text says to draw an SVG and why.
An agent's box never sees the ChatGPT sign-in; only the Codex agent's own box does, so the job goes to it as a post. The how-to it reads is help/pictures.md."""
import argparse, datetime as dt, json, os, re, secrets, subprocess, sys, time
from pathlib import Path

CORE = Path(__file__).resolve().parent
STATE = Path(os.environ.get("HIVE_HOME") or Path.home() / ".hive")
BOARD, RUN = Path.home() / "board.jsonl", Path.home() / "run"
MODEL, EFFORT = "luna", "low"   # 2026-12-24: the same picture took luna 42 s and terra 74 s; the picture itself comes from the image tool either way
MAX_WORDS = 4000
WAIT_S = float(os.environ.get("HIVE_PICTURE_WAIT_S") or 100)   # one call: an agent's shell stops a command at 2 minutes
GIVE_UP_S = 420   # a picture took 56 s and an edit 79 s; one held this long is waiting for something that may take hours
LATE = "the picture didn't come back in time."
SVG = "Nothing was sent. Draw it yourself as an ```svg block in your reply, and say in one line why it isn't a real picture: {why}"
NO_LOGIN = "a real picture needs a ChatGPT sign-in on a paid plan, which they can add in Settings, under Accounts."

def ready():
    """(provider name, None) for a ChatGPT sign-in that can work now, else (None, why, in words for the person)."""
    try: cfg = json.loads((CORE / "config.json").read_text()).get("providers") or {}
    except (OSError, ValueError): cfg = {}
    names = [n for n, pc in cfg.items() if isinstance(pc, dict) and pc.get("harness") == "codex" and not pc.get("paused")]
    if not names: return None, NO_LOGIN
    try: seen = json.loads((STATE / "providers.json").read_text())
    except (OSError, ValueError): seen = {}
    why = NO_LOGIN
    for n in names:
        s = seen.get(n) if isinstance(seen.get(n), dict) else None
        if s is None: return n, None   # signed in a moment ago, not looked at yet: the starter's own check has the last word
        if s.get("logged_in") is False and not str(s.get("error") or "").startswith("no reply"): continue   # no reply: a slow look, not a sign-out
        full = [w for w in s.get("windows") or [] if (w.get("used") or 0) >= (s.get("stop_pct") or 95) and not w.get("model")]   # a limit for one model isn't the plan's
        if not full: return n, None
        why = "the ChatGPT plan's limit is used up for now."
    return None, why

def job(words, edit):
    """The post the Codex agent gets. Short, because the person can open it in the chat."""
    what = "Edit the attached picture and keep everything else in it as it is" if edit else "Make this picture"
    return f"{what}, then post it here. `hive help pictures` says how.\n\n{words}"

def own_tool():
    """Is the caller a Codex agent? It has the image tool itself, and the helper reading this page must not start another helper."""
    n = os.environ.get("HIVE_NAME", "").lower()
    if not re.fullmatch(r"[a-z][0-9a-f]{4,}", n): return False
    if n[0] == "c": return True
    try: r = json.loads((RUN / f"{n}.json").read_text())
    except (OSError, ValueError): return False
    return r.get("harness") == "codex" or str(r.get("model")).startswith("codex")

def came(since, side, mine):
    """What the board holds from byte `since` on: (the job's post, the helper's answer, a new message for the caller), each None if there is none."""
    job_post = answer = news = None
    me = os.environ.get("HIVE_NAME", "").lower()
    with BOARD.open("rb") as fh:
        fh.seek(since); data = fh.read()
    for line in data.decode(errors="replace").splitlines():
        try: p = json.loads(line)
        except ValueError: continue
        if not isinstance(p, dict): continue
        who = str(p.get("from", "")).lower()
        if p.get("thread") == side:
            if job_post is None: job_post = p
            elif re.fullmatch(r"c[0-9a-f]{4,}", who): answer = p if p.get("files") or not (answer or {}).get("files") else answer
        elif mine and p.get("thread") == mine and who not in (me, "starter"): news = p
    return job_post, answer, news

def wait(side, mine, start=None):
    """Wait for the helper's picture and print what to do with it."""
    end = time.time() + WAIT_S
    try: size = BOARD.stat().st_size
    except OSError: size = 0
    back = max(0, size - 4_000_000)
    if start is not None: back = size = start
    while True:
        try: job_post, answer, _ = came(back, side, None); news = came(size, side, mine)[2]
        except OSError: job_post = answer = news = None
        if answer:
            said = str(answer.get("text") or "").strip()
            paths = [f["path"] for f in answer.get("files") or [] if isinstance(f, dict) and f.get("path")]
            if paths:
                print(f"The picture is ready: {paths[0]}\nIt shows: {said}\nPost it now with `hive post --thread {mine or 'T'} --file {paths[0]}` and one short sentence as the text, "
                      "with no file path or word about how it was made. For a later change to it: `hive picture --edit` with that file.")
                return 0
            print(f"No picture came back. The helper said:\n{said}\n\nIf that has an ```svg drawing, post it with its reason; if the request was refused, tell them so in one line."); return 3
        try: age = time.time() - dt.datetime.fromisoformat(str(job_post["at"]).replace("Z", "+00:00")).timestamp()
        except (TypeError, KeyError, ValueError): age = 0
        if age > GIVE_UP_S: print(SVG.format(why=LATE).replace("Nothing was sent. ", "")); return 3
        if news or time.time() >= end:
            print(("A new message came in your chat: read it first. " if news else "") + f"The picture is still being made. To go on waiting for it: hive picture --wait {side}")
            return 0
        time.sleep(1)

def main(argv):
    ap = argparse.ArgumentParser(prog="hive picture", description="a real picture, or an edit of one, made on the owner's ChatGPT sign-in; the description goes on stdin, and it prints the file to post")
    ap.add_argument("--thread", default=os.environ.get("HIVE_THREAD"), help="your chat (default: the one that started you)")
    ap.add_argument("--edit", metavar="FILE", help="the picture to change")
    ap.add_argument("--wait", metavar="ID", help="go on waiting for a picture already asked for")
    ap.add_argument("--check", action="store_true", help="only say whether a picture can be made now")
    a = ap.parse_args(argv)
    if a.wait: return wait(a.wait, a.thread)
    if own_tool():
        print("You can make it yourself, with your built-in image tool. `hive help pictures` says how. Nothing was sent."); return 0
    name, why = ready()
    if not name:
        print(SVG.format(why=why)); return 3
    if a.check:
        print("Ready: a picture can be made now."); return 0
    if a.edit and not (os.path.isfile(a.edit) and os.path.getsize(a.edit)): sys.exit(f"hive picture: no picture at {a.edit}. Nothing was sent.")
    words = "" if sys.stdin.isatty() else sys.stdin.read().strip()
    if not re.search(r"\w", words): sys.exit("hive picture: the description goes on stdin: hive picture <<'X', the words, then X. Nothing was sent.")
    if len(words) > MAX_WORDS: sys.exit(f"hive picture: the description is {len(words)} characters; keep it under {MAX_WORDS}. Nothing was sent.")
    words = re.sub(r"(?<!\w)@(?=\w)", "", words)   # an @name in a description would start that agent
    try: start = BOARD.stat().st_size
    except OSError: start = 0
    side = f"picture-{secrets.token_hex(3)}"
    r = subprocess.run([sys.executable, str(CORE / "hive"), "post", "--thread", side, "--to", "codex", "--model", f"{name}:{MODEL}", "--effort", EFFORT,
                        *(["--file", os.path.abspath(a.edit)] if a.edit else [])], input=job(words, a.edit), text=True, capture_output=True)
    if r.returncode:
        print((r.stderr or r.stdout).strip(), file=sys.stderr); return r.returncode
    return wait(side, a.thread, start)

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
