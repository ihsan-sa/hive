#!/usr/bin/env python3
"""A command that deletes the folder its own shell stands in. Claude Code refuses such a call whole, so a post or a commit in it never ran either, and its
words ("requires explicit approval") don't say why. A `cd ~` in the same call doesn't help: the folder is looked at before the call starts.
With the path in a variable it does run, and leaves the shell in a folder that is gone: the call ends as failed and the next one isn't run.
In 60 failed commands drawn at random from 27 Dec to 2 Jan, 6 were this. refuse() is called by bin/cc-prewait-hook before the call, and says the way through.
A refused call never reaches the hook that reads kb/walls.md, so a rule there can't tell it."""
import os, re

HEREDOC = re.compile(r"<<-?[ \t]*(['\"]?)([A-Za-z_][\w.-]*)\1[^\n]*\n.*?(?:\n[ \t]*\2[ \t]*(?=\n|$)|\Z)", re.S)
SAID = re.compile(r"\"[^\"]*\s[^\"]*\"|'[^']*\s[^']*'")   # quoted words, such as a commit message: not a command
START = r"(?:^|[;&|({\n]|\b(?:do|then|else))[ \t]*"
RM = re.compile(START + r"rm((?:[ \t]+(?:\"[^\"\n]*\"|'[^'\n]*'|[^\s;&|()<>]+))+)")
CD = re.compile(START + r"cd(?![\w-])")


def refuse(d, env=os.environ):
    """Why this call is sent back, or ""."""
    if d.get("tool_name") != "Bash" or not d.get("cwd"): return ""
    cmd, here = SAID.sub("said", HEREDOC.sub("\n", str((d.get("tool_input") or {}).get("command") or "")[:20000])), os.path.normpath(d["cwd"])
    for m in RM.finditer(cmd):
        words = re.findall(r"\"[^\"\n]*\"|'[^'\n]*'|\S+", m.group(1))
        if not any(re.fullmatch(r"-[a-zA-Z]*[rR][a-zA-Z]*|--recursive", w) for w in words): continue
        moved = CD.search(cmd[:m.start()])
        for w in words:
            if w.startswith("-"): continue
            raw = w.strip("\"'"); t = re.sub(r"^~(?=/|$)|\$\{?HOME\b\}?", lambda _: env.get("HOME", "~"), raw)
            named = "$" not in t
            t = re.sub(r"\$\{?TMPDIR\b\}?", lambda _: env.get("TMPDIR", "$TMPDIR"), t)
            if "$" in t or "*" in t or "`" in t or not t: continue
            if not t.startswith("/"):
                if moved: continue   # a path from a folder this can't tell
                t = os.path.join(here, t)
            if moved and not named: continue   # it runs, and the shell has left by then
            t = os.path.normpath(t)
            if here == t or here.startswith(t.rstrip("/") + "/"):
                return (f"Not run, and nothing in this call ran, a post in it included: your shell stands in {here}, which `rm` would delete here. "
                        "A `cd` in the same call comes too late. Run `cd ~` as a call of its own, then send this one again.")
    return ""
