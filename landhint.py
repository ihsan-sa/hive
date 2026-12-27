#!/usr/bin/env python3
"""A patch handed to the dash's lead that its author may put live alone. Of 108 dash patches handed over between 12-24 and 12-26, 25 fitted the
page gate and 3 of those posts named it (hive-meta R119e): nothing said so where the hand-off is written. So a post that hands one over
is told the command. Only a note: the post is on the board already, and the gate itself decides.

A patch the dash gate takes once another agent has approved it is told that too: of 18 dash Python patches handed over on 12-26 and 12-27, 8 needed only that,
and most of their posts named no gate (hive-meta R124).

Quiet where the Hive has no gate (projects/hive-meta/land_page.py, land_dash.py), for the lead's own posts, for a post that names a gate, and
when the gate's rules turn the patch down."""
import re, subprocess, sys
from pathlib import Path

PATCH = re.compile(r"(?<![\w./-])(?:~/)?(projects/[\w./+-]+\.(?:diff|patch))\b")
FILES = re.compile(r"^(?:---|\+\+\+) (?!/dev/null)(\S+)", re.M)

DASH = "heavy timeout 1800 python3 -I projects/hive-meta/land_dash.py {n} --test test_app --go --by {me} --author {me} --thread {t}"


def on_post(p, home=None):
    home = Path(home or Path.home()); meta = home / "projects/hive-meta"; page, dash = meta / "land_page.py", meta / "land_dash.py"
    text = p.get("text") or ""; names = list(dict.fromkeys(PATCH.findall(text)))
    if not names or not page.exists() or re.search(r"land_(?:page|dash)\b", text): return None
    lead = re.search(r'"--lead", default="(\w+)"', page.read_text())
    if not lead or p.get("from") == lead[1] or not (lead[1] in (p.get("to") or []) or re.search(r"(?<![`\w])@" + lead[1] + r"\b", text)): return None
    fits, read = [], []
    for n in names[:3]:
        f = home / n
        if not f.is_file(): continue
        py = any(x.endswith(".py") and "web/" not in x for x in FILES.findall(f.read_text(errors="replace")))
        gate = dash if py else page
        if not gate.exists(): continue
        r = subprocess.run([sys.executable, "-I", str(gate), str(f), "--rules", "--home", str(home)],
                           capture_output=True, text=True, timeout=15)
        if r.returncode == 0: fits.append((n, py))
        elif py and r.stdout.startswith("It needs an approval first") and (line := re.search(r"^approved [0-9a-f]{64}$", r.stdout, re.M)): read.append((n, line[0], m[0] + "\n" if (m := re.search(r"^The post also has to name .+$", r.stdout, re.M)) else ""))   # a changed test runner: the approval has to speak about it
    if not fits and not read: return None
    me = p.get("from") or "YOU"
    if not fits:
        n, line, more = read[0]
        return (f"hive post: `{n}` doesn't have to wait for {lead[1]}. Once an agent on Opus or stronger who didn't write it has read it and approved it, you can put it live yourself. "
                f"Their post has to start with this line:\n  {line}\n{more}Then, from ~:\n  {DASH.format(n=n, me=me, t=p.get('thread'))}\n"
                f"If {lead[1]} is reading it already, that approval counts too. (More: `kb find land_dash`)")
    n, py = fits[0]
    cmd = (DASH.format(n=n, me=me, t=p.get("thread")) if py else
           f"python3 -I projects/hive-meta/land_page.py {n} --drive drive_THE_TEST_THAT_COVERS_IT --go --by {me}")
    return (f"hive post: you can put `{n}` live yourself, without waiting for {lead[1]}: its rules let it through. From ~:\n  {cmd}\n"
            f"It tests the patch on a copy first. Then tell {lead[1]} in backticks that it is in. (More: `kb find {'land_dash' if py else 'land_page'}`)"
            + (f" The same goes for {', '.join('`' + x + '`' for x, _ in fits[1:])}." if fits[1:] else ""))
