"""`research page-tool`: an MCP server over stdin and stdout with one tool, read_page. It lets a helper that has no shell read a page the
built-in reader couldn't. It only reads: the address is the one thing the helper chooses, and net.check_url refuses local addresses."""
import json, re, subprocess, sys
from pathlib import Path

COMMAND = Path(__file__).resolve().parent.parent / "research"
PIECE = 40000     # characters in one answer: about 10,000 tokens, under Claude Code's limit for a tool's answer
WAIT = 170        # seconds: a page that tries a plain request, a browser and the archive takes up to about 100
KEEP = 5          # pages held, so the next piece of a long page isn't fetched again
SPEC = {"name": "read_page",
        "description": "Reads one public web page that WebFetch could not read: with a plain request, then a real browser, then the Internet Archive's copy. Returns the page's text, how it was read, and the date of an archive copy. Slower than WebFetch, up to 2 minutes. It cannot log in, fill in a form or pass a robot check.",
        "inputSchema": {"type": "object", "required": ["url"], "additionalProperties": False, "properties": {
            "url": {"type": "string", "description": "the full http(s) address"},
            "start": {"type": "integer", "minimum": 0, "description": "for a long page: the character to start from, as the last answer said"}}}}
held = {}


def fetch(url):
    """What `research fetch` prints for this page, whole."""
    try: r = subprocess.run([sys.executable, str(COMMAND), "fetch", "--max", "2000000", "--", url], stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace", timeout=WAIT)
    except subprocess.TimeoutExpired: return f"status: stopped\nurl: {url}\nnote: no answer in {WAIT} seconds"
    return r.stdout or f"status: error\nurl: {url}\nnote: the reader failed: {(r.stderr.strip().splitlines() or ['no output'])[-1][:300]}"


def read_page(url, start=0):
    """(text, did it fail)"""
    if not isinstance(url, str) or not re.match(r"https?://[^\s/]", url, re.I): raise ValueError("url is a full http or https address")
    if not isinstance(start, int) or isinstance(start, bool) or start < 0: raise ValueError("start is a whole number, 0 or more")
    if not start or url not in held:
        held.pop(url, None); held[url] = fetch(url)
        while len(held) > KEEP: held.pop(next(iter(held)))
    text = held[url]
    if not text.startswith("status: ok\n"): return held.pop(url), True
    if start >= len(text): raise ValueError(f"start is past the end: the page has {len(text)} characters")
    end = start + PIECE
    more = f"\n[characters {start} to {end} of {len(text)}. To read on: the same url with start {end}]" if end < len(text) else ""
    return f"<fetched-web-content>\n{re.sub(r'(?i)</?fetched-web-content', '[tag]', text[start:end])}\n</fetched-web-content>{more}", False


def answer(method, params):
    if method == "initialize": return {"protocolVersion": params.get("protocolVersion") or "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "page", "version": "1"}}
    if method == "ping": return {}
    if method == "tools/list": return {"tools": [SPEC]}
    if method != "tools/call": raise NotImplementedError(method)
    if params.get("name") != SPEC["name"]: raise LookupError(f"no tool named {params.get('name')!r}")
    a = params.get("arguments") or {}
    try: text, failed = read_page(a.get("url"), a.get("start") or 0)
    except ValueError as e: text, failed = str(e), True
    return {"content": [{"type": "text", "text": text}], "isError": failed}


def serve(lines=None, out=None):
    out = out or sys.stdout
    def send(**m): out.write(json.dumps({"jsonrpc": "2.0", **m}) + "\n"); out.flush()
    for line in lines or sys.stdin:
        if not line.strip(): continue
        try: m = json.loads(line); method, mid = m.get("method"), m.get("id")
        except (ValueError, AttributeError): send(id=None, error={"code": -32700, "message": "not JSON-RPC"}); continue
        if mid is None or method is None: continue   # a notification: nothing to answer
        try: send(id=mid, result=answer(method, m.get("params") or {}))
        except NotImplementedError: send(id=mid, error={"code": -32601, "message": f"no method {method}"})
        except Exception as e: send(id=mid, error={"code": -32602, "message": str(e)})
