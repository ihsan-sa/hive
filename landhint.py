#!/usr/bin/env python3
"""A patch handed to the dash's lead that its author may put live alone. Of 108 dash patches handed over between 12-24 and 12-26, 25 fitted the
page gate and 3 of those posts named it (hive-meta R119e): nothing said so where the hand-off is written. So a post that hands one over
is told the command. Only a note: the post is on the board already, and the gate itself decides.

Quiet where the Hive has no gate (projects/hive-meta/land_page.py, land_dash.py), for the lead's own posts, for a post that names a gate, and
when the gate's rules turn the patch down."""
import re, subprocess, sys
from pathlib import Path

PATCH = re.compile(r"(?<![\w./-])(?:~/)?(projects/[\w./+-]+\.(?:diff|patch))\b")
FILES = re.compile(r"^(?:---|\+\+\+) (?!/dev/null)(\S+)", re.M)


def on_post(p, home=None):
    home = Path(home or Path.home()); meta = home / "projects/hive-meta"; page, dash = meta / "land_page.py", meta / "land_dash.py"
    text = p.get("text") or ""; names = list(dict.fromkeys(PATCH.findall(text)))
    if not names or not page.exists() or re.search(r"land_(?:page|dash)\b", text): return None
    lead = re.search(r'"--lead", default="(\w+)"', page.read_text())
    if not lead or p.get("from") == lead[1] or not (lead[1] in (p.get("to") or []) or re.search(r"(?<![`\w])@" + lead[1] + r"\b", text)): return None
    fits = []
    for n in names[:3]:
        f = home / n
        if not f.is_file(): continue
        py = any(x.endswith(".py") and "web/" not in x for x in FILES.findall(f.read_text(errors="replace")))
        gate = dash if py else page
        if not gate.exists(): continue
        r = subprocess.run([sys.executable, "-I", str(gate), str(f), "--rules", "--home", str(home)],
                           capture_output=True, text=True, timeout=15)
        if r.returncode == 0: fits.append((n, py))
    if not fits: return None
    me = p.get("from") or "YOU"; n, py = fits[0]
    cmd = (f"heavy timeout 1800 python3 -I projects/hive-meta/land_dash.py {n} --test test_app --go --by {me} --author {me} --thread {p.get('thread')}" if py else
           f"python3 -I projects/hive-meta/land_page.py {n} --drive drive_THE_TEST_THAT_COVERS_IT --go --by {me}")
    return (f"hive post: you can put `{n}` live yourself, without waiting for {lead[1]}: its rules let it through. From ~:\n  {cmd}\n"
            f"It tests the patch on a copy first. Then tell {lead[1]} in backticks that it is in. (More: `kb find {'land_dash' if py else 'land_page'}`)"
            + (f" The same goes for {', '.join('`' + x + '`' for x, _ in fits[1:])}." if fits[1:] else ""))
