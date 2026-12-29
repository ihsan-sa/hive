"""A chart, plot or mermaid block that won't draw is named before the post lands (everyday E535). In 1,700 saved replies 12 such blocks
reached the reader as "Couldn't draw this" and the agent that wrote them never heard. The chat page's own readers judge the text
(drawcheck.mjs, in node), so this can't disagree with the page. Without node, the web app or an answer in time, it says nothing."""
import json, os, re, shutil, subprocess
from pathlib import Path

CORE = Path(__file__).resolve().parent
STATE = Path(os.environ.get("HIVE_HOME") or Path.home() / ".hive")
FENCE = re.compile(r"^[ >]*(?:(?:[-*+]|\d{1,9}[.)]) +)?(?:`{3,}|~{3,}) *(?:chart|plot|mermaid)(?=\s|$)", re.M | re.I)
WAIT_S = 4   # about 0.2 s in practice; a machine too busy to answer posts unchecked

def failures(text, web=None):
    """[{n, kind, why, src}] for the blocks in text that the page can't draw; [] when there are none, or nothing here can tell."""
    if not FENCE.search(text or ""): return []
    web, node = Path(web or os.environ.get("HIVE_DRAW_WEB") or CORE.parent / "modules/dash/web"), shutil.which("node")
    if not node or not (web / "js/rich/plot.js").is_file(): return []
    try:
        r = subprocess.run([node, str(CORE / "drawcheck.mjs"), str(web), str(STATE / "drawcheck")], input=text, text=True, capture_output=True, timeout=WAIT_S)
        return json.loads(r.stdout) if r.returncode == 0 else []
    except (OSError, ValueError, subprocess.SubprocessError): return []

def plain(why):
    """Mermaid lists every token it would have taken; the line, the place and what it met are enough."""
    why = re.sub(r"\n?Expecting .*?(?:, got ('[^']*')|$)", lambda m: f"\nIt met {m[1]} there." if m[1] else "", why, flags=re.S)
    return why.strip().replace("\n", "\n    ")

def refusal(text, web=None):
    bad = failures(text, web)
    if not bad: return ""
    out = [f"hive post: nothing posted. {'A drawing' if len(bad) == 1 else f'{len(bad)} drawings'} in it won't draw: the reader would see the source and \"Couldn't draw this\"."]
    out += [f"  drawing {b['n']}, a {b['kind']} block that starts \"{b['src']}\": {plain(b['why'])}" for b in bad]
    if any(b["kind"] == "mermaid" for b in bad): out.append('  In mermaid, a label with brackets or other marks in it goes in quotes: A["hi (x)"].')
    out.append("Fix it and post again" + (" (`hive help draw` has the forms)" if (CORE / "help/draw.md").is_file() else "") + ". To show the source on purpose, use a ```text block or pass --as-written.")
    return "\n".join(out)
