#!/usr/bin/env python3
"""Refuse a Bash call that would kill systemd: bin/cc-prewait-hook asks refuse() before every call.
Twice (2026-11-05, 2026-12-24) an agent put the pid of the user manager (`systemd --user`) in a `kill`, and every service and heavy job stopped.
The kb note only asks once and only after a `ps ... ppid`; the second time the pid was looked at and killed in the same command.
Reads the pids written out in the command. A pid that comes from a variable, `xargs` or a script is not seen."""
import re
from pathlib import Path

HEREDOC = re.compile(r"(<<-?[ \t]*(['\"]?)([A-Za-z_][\w.-]*)\2[^\n]*\n)(.*?)(\n[ \t]*\3[ \t]*(?=\n|$)|\Z)", re.S)
KILL = re.compile(r"(?:^|[;&|({\n`]|\b(?:then|do|else|command|builtin|exec|env|sudo|nice)[ \t])[ \t]*(?:/usr)?(?:/bin/)?kill[ \t]+([^;&|\n)`]*)")


def comm(pid):
    try: return Path(f"/proc/{pid}/comm").read_text().strip()
    except OSError: return ""


def targets(command):
    """The pids each written-out `kill` in this command names; -1 is every process. `kill -0` and `kill -l` stop nothing."""
    out = []
    for m in KILL.finditer(HEREDOC.sub(r"\1", command)):
        args = re.sub(r"[ \t]#.*|\d*>.*", "", m.group(1)).split()
        if not args or args[0] in ("-0", "-l", "-L"): continue
        if args[0] in ("-s", "-n"):
            if args[1:2] == ["0"]: continue
            args = args[2:]
        elif args[0] != "--" and args[0].startswith("-"): args = args[1:]
        out += [int(a) for a in (x.strip("'\"") for x in args) if re.fullmatch(r"-?\d+", a)]
    return out


def refuse(payload, comm=comm):
    """Why this call may not run, or ""."""
    if payload.get("tool_name") != "Bash": return ""
    for pid in targets(str((payload.get("tool_input") or {}).get("command") or "")):
        if pid == -1: return "Not run: `kill ... -1` signals every process of this account, all agents and services included. Name the pids you started."
        if comm(abs(pid)) == "systemd":
            return (f"Not run: pid {abs(pid)} is systemd, the manager of every service here. Killing it stops all services and other agents' jobs "
                    "(it did on 2026-11-05 and 2026-12-24). None of this command ran. Take that pid out, and look at the others with "
                    "`ps -o pid,lstart,args -p PID` in a call of its own before you kill them.")
    return ""
