"""A question for the person that points at something they can't reach: a line that isn't written, steps "above" that stand nowhere, a file nobody attached.
`hive post` asks the agent for that one piece, after the post is on the board, so nothing is ever held back or lost over it. (12270145f3c9; the person:
"sometimes i have no idea what it's about", 122701195b1d.)

Only what the dash can't find by itself: modules/front/questions.py reads the chat and shows a line, link, file, picture or post it points at. So a piece that
stands in the post, or in an agent's earlier posts of the chat, asks for nothing. In doubt it stays silent.

  askgap.py --last 100     what it would have said for the last questions agents asked (posts nothing)"""
import json, os, re, sys
from pathlib import Path

HOME = Path.home()
BACK, NEAR = 60, 3          # how many earlier agent posts of the chat count; how many of the agent's own where it says "above" or "my last post"
ACT = r"(?:type|paste|send|run|copy|enter|press|say)"
CODE = re.compile(r"```(?!choose|chart|plot|svg|mermaid|csv|calc|html)\w*\n(.+?)```|(?<!`)`([^`\n]+)`(?!`)", re.S)
PATH = re.compile(r"(?<![\w/.])(?:projects|kb|modules|designs|docs|core)/[\w./+-]+\w|(?<![\w/])[\w-]+\.(?:md|pdf|png|jpe?g|svg|html|docx?|xlsx|csv|txt|zip|stl|3mf|step)\b")
URL = re.compile(r"https?://\S+|\b(?:[a-z0-9-]+\.)+(?:ca|com|cc|org|io|net|app|dev)\b/?")
THIS = re.compile(rf"\b{ACT} (?:exactly )?(?:this|these)\b(?! (?:page|site|board|unit|part|box|week|year|month|time|one$))(?:[^.?!\n`]|\.(?=\w)){{0,80}}(?::|\bline\b)", re.I)   # "paste this in the box:" has it in the same post
LOST = re.compile(r"\b(?:type|paste|run|send|open|with|in|at) (?: +(?=\w)|(?=[.,;:](?:\s|$)))", re.I | re.M)   # "on this machine, run ." or "run  to start": a shell ate the backticks and left their spaces
PLAIN = re.compile(r"[^\n:]{0,120}(?::[ *]*\S+ \S+.*|:?[ *]*\n\s*?(?: {2}|\t|>|[\"“'‘]|\w+: ).*)")   # after "this": the line itself, unmarked: on the same line, or next in quotes, indented, or as "yes: ..."
IMAGE = re.compile(r"\.(?:png|jpe?g|webp|gif|svg|heic)$", re.I)
STEPS = re.compile(r"^\s*(?:\d+[.)]|[-*•])\s+\S", re.M)
ABOVE = re.compile(r"\b(?:above|my (?:last|earlier|previous) (?:post|message)|(?:two|three|a few) posts up|attached)\b", re.I)

# what the words lean on, how to say it back to the agent, and what counts as having it
WANTS = (
    ("gap", LOST, "what stood there (a shell likely ate your backticks: post through a quoted heredoc)"),
    ("line", THIS, "the exact line to copy, in backticks"),
    ("line", re.compile(rf"\b(?!say){ACT}\b[^.?!\n`]{{0,40}}\b(?:this|that|the|one|its) (?:\w+ ){{0,3}}line\b(?! up)|\b(?:this|that|the) line (?:above|below|from)\b", re.I), "the exact line to copy, in backticks"),
    ("steps", re.compile(r"\b(?:the|my|these|those) (?:\w+ )?steps\b(?= (?:in|above|below|from|there)\b)|\bfollow the steps\b|\bdo (?:the|these|those) [^.\n]{0,20}steps\b", re.I), "the steps, numbered"),
    ("picture", re.compile(r"\b(?:the|these|those|new) (?:\w+ )?(?:pictures?|photos?|drawings?|renders?|screenshots?)\b[^.\n]{0,30}\b(?:above|below|attached)\b|\b(?:upload|look at|check) the (?:\w+ )?(?:picture|photo|drawing|render)s?\b", re.I), "the picture (`--file`)"),
    ("link", re.compile(r"\b(?:linked|the links?) (?:\w+ ){0,2}(?:above|below)\b|\b(?:open|use|press|click) (?:the|that) link\b(?! (?:it|that|they|you|in (?:the|that|your) (?:e-?mail|mail))\b)|\blink in the post\b", re.I), "the link"),
    ("text", re.compile(r"\b(?:send|paste|post|email|forward|approve) (?:\w+ ){0,3}?(?:the|that|this) (?:\w+ ){0,2}?(?:e-?mail|note|notes|comment|letter|text|reply|draft|message)\b(?! (?:box|field)\b)", re.I), "the text to send, or the path of the file it is in"),
    ("file", re.compile(r"\bthe attached (?:\w+ )?(?:file|sheet|form|pdf|page|list)\b|\b(?:print|sign|fill in|fill out|read|mark|go through|pick [^.\n]{0,30} (?:in|from)) (?:the|these|those|your)? ?(?:\w+ ){0,3}?(?:sheets?|forms?|pdfs?|pairs|list|questions|answers|contract)\b|\b(?:write|answer) the (?:\w+ )?(?:answers|questions)\b", re.I), "the file (`--file`, or its path)"),
)


def bare(text):
    """The words of a post, without its code and its choose block."""
    return CODE.sub(" ` ` ", re.sub(r"```.*?```", lambda m: m.group(0) if CODE.fullmatch(m.group(0)) else " ", str(text or ""), flags=re.S))


def holds(kind, p):
    """Does this post hold a piece of that kind?"""
    t = str(p.get("text") or ""); files = [str(f.get("name") or f.get("path") or "") if isinstance(f, dict) else str(f) for f in p.get("files") or ()]
    code = [a or b for a, b in CODE.findall(t)]
    if kind == "line": return any(" " in c.strip() and len(c.strip()) > 7 for c in code)
    if kind == "steps": return len(STEPS.findall(t)) > 1 or bool(PATH.search(t) or URL.search(t)) or bool(files)
    if kind == "picture": return any(IMAGE.search(f) for f in files) or bool(re.search(r"\.(?:png|jpe?g|svg|webp)\b|```svg|```html", t, re.I))
    if kind == "link": return bool(URL.search(t))
    if kind == "text": return bool(files or PATH.search(t)) or len(re.sub(r"\s+", " ", bare(t))) > 250 or bool(re.search(r"^>|```", t, re.M))
    return bool(files or PATH.search(t) or URL.search(t))


def missing(p, before):
    """[(kind, the words that lean on it, what to add)] for a question `p`; `before` is the chat's earlier posts, oldest first."""
    agents = [q for q in before if re.fullmatch(r"[a-z][0-9a-f]{4,}", str(q.get("from") or ""))]; said = bare(p.get("text")); out = []
    for kind, words, add in WANTS:
        m = words.search(said)
        if not m or words is not LOST and holds(kind, p) and not (kind == "text" and ABOVE.search(said)): continue
        line = said[said.rfind("\n", 0, m.start()) + 1:(said + "\n").find("\n", m.end())]
        own = [q for q in agents if q.get("from") == p.get("from")][-NEAR:] + agents[-NEAR:]
        if kind == "line" and PLAIN.match(said[m.end() - 1:]): continue
        if words not in (THIS, LOST) and any(holds(kind, q) for q in (own if ABOVE.search(line) else agents[-BACK:])): continue
        if any(k in (kind, "gap") for k, *_ in out): continue
        w = m.group(0) if words is not LOST else " ".join(said[max(0, m.start() - 60):m.start()].split("\n")[-1].split()[-5:] + [m.group(0).strip(), "…"])
        out.append((kind, re.sub(r"[\s`*]+", " ", w).strip(" ,:;."), add))
    return out


def say(p, before):
    """One short message for the agent, or None."""
    w = missing(p, before)
    if not w: return None
    what = " and ".join(dict.fromkeys(f'"{x[1]}"' for x in w[:2])); add = " and ".join(dict.fromkeys(x[2] for x in w[:2]))
    return (f"hive post: your question is posted. It says {what}, and that isn't in this conversation, so the person can't answer. Add {add}: "
            f"`hive post --thread {p['thread']} --reply-to {p['id']}`, without naming the person. It shows beside your question. Don't ask it again.")


def on_post(p, posts):
    """For hive: called once the post is on the board. Only an agent's question for the person."""
    if not any(str(x).lstrip("@") == "person" for x in p.get("to") or ()): return None
    before = []
    for q in posts:
        if q.get("id") == p["id"]: break
        if q.get("thread") == p["thread"]: before.append(q)
    return say(p, before)


def main(a):
    n = int(a[a.index("--last") + 1]) if "--last" in a else 100; chats, asked = {}, []
    for l in open(os.environ.get("HIVE_BOARD") or HOME / "board.jsonl", encoding="utf-8", errors="replace"):
        try: p = json.loads(l)
        except ValueError: continue
        if not isinstance(p, dict): continue
        c = chats.setdefault(p.get("thread"), [])
        if re.fullmatch(r"[a-z][0-9a-f]{4,}", str(p.get("from") or "")) and "@person" in (p.get("to") or ()): asked.append((p, len(c)))
        c.append(p)
    hit = 0
    for p, k in asked[-n:]:
        if (w := missing(p, chats[p["thread"]][:k])): hit += 1; print(p["id"], p["from"], [x[:2] for x in w])
    print(f"{hit} of {len(asked[-n:])} questions, {asked[-n:][0][0]['at'][:10] if asked else ''} on")


if __name__ == "__main__": main(sys.argv[1:])
