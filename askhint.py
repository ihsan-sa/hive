#!/usr/bin/env python3
"""Which page, or other thing people look at, a post is about to change or make again, by the name the person's asks call it. livectx.py --asks puts it in
an agent's first prompt, as the `hive asks about NAME` to run before the work: agents rebuilt pages without knowing what the old one had been asked to do,
and the person had to ask again.

A name is taken only from a sentence that gives work (or complains, or stands beside one that does), and only when the asks use that very name. No model.
Replay over real starts: python3 ~/projects/person-fact-recall/named_at_start.py"""
import re, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asks

KIND = r"(?:page|site|website|web ?app|app|ui|interface|dash|dashboard|panel|view|viewer|video|demo|mockup)s?"
# looked at too, and named with no word before it, but only where a new one is due
BARE = r"(?:schematic|slide|deck|presentation|poster|resume|logo|banner|diagram|whiteboard|sidebar|menu|timeline|graph|chart|report|readme|render|ui|dash|dashboard|website)s?"
AGAIN = r"(?:re-?(?:design|do|build|make|vamp|draw)(?:n|ne|ed|ing)?|redone|rebuilt|remade|redrew|overhaul(?:ed|ing)?|rework(?:ed|ing)?)"
UGLY = r"(?:cluttered|clunky|messy|confusing|ugly|horrible|terrible|unorgani[sz]ed)"
GRIPE = rf"slow|laggy|too \w+|{UGLY}|glitch\w*|looks? (?:\w+ ){{0,2}}(?:bad|off|wrong|ai)|(?:don'?t|do not) like"
ORDERS = (rf"re-?(?:think|style|structure|organi[sz]e)(?:s|d|ing)?|{AGAIN}|de-?ai\w*|updat(?:e|ed|ing)|improv(?:e|ed|ing)|chang(?:e|ed|ing)|mak(?:e|ing)|made|add(?:ed|ing)?|tag|put|build(?:ing)?|design(?:ing)?|port|polish\w*|"
          r"(?:would|wd|wud|'d) be (?:nice|good|great|cool)|should (?:be|have|show|look)|needs? to|wants?")
WORK, GRIPES = (re.compile(rf"\b(?:{x})\b", re.I) for x in (ORDERS + "|" + GRIPE, GRIPE))
# no order in these words: "make sure", the tool Claude Design, and what somebody did already
NOT_WORK = re.compile(r"\bmak(?:e|es|ing) sure\b|\bclaude design\b|\b(?:you|u|he|she|they|it|i|we|who)(?:'ve| have| had| has)?(?: just| already)* (?:added|made|changed|updated|built|rebuilt|redid|improved|put)\b", re.I)
# a question about how it goes: only a complaint in it counts
ASKS = re.compile(r"^\W*(?:(?:so|ok|okay|and|also|hey|hi|btw|but|well|now|um|just|wait) *,? +)*(?:what (?!if\b|about\b|i\b|we\b|it\b)|(?:what|how)'?s |(?:how|when|where|who|why) (?:is|are|was|were|do|does|did|can|could|should|would|will|has|have|much|many|long|far|hard)\b|which |(?:do|did|have) (?:we|you|u|i|they)\b|"
                  r"(?:is|are|does|has|was|were) |explain |tell me |(?:can|could) (?:you|u) (?:tell|explain|say|describe|summari[sz]e)\b|(?:(?:can|could) (?:you|u) )?give me an? (?:update|summary|overview|status))", re.I)
STOP = re.compile(r"^(?:\W|@\w+|ok\w*|please|and|also)*(?:pause|stop|cancel|hold off|wait|drop)\b|^\W*yes(?:, standing)?: ", re.I)   # or the person's word for one named action
ORDER = re.compile(rf"^(?:\W|@\w+|please|brief:)*(?:you )?(?:own|plan|draw|design|build|make|rewrite|{AGAIN})\b|\bthe person(?:'s)? (?:wants|asked for|asked \(|asks for|has an ask|finds|would like)\b", re.I)
TO = re.compile(r"^(?:\s*@\w+[\s,:]+)+")   # who a post is for
VIA = re.compile(r"\(from [^)\n]*\)")   # how it came in: "(from NAME at dash.example.com, web app)"
LINK = re.compile(r"/(?:files/|#(?:comms|chat)\b)")   # an address with one of these after it points at a file or a chat
PLAIN = set("own other same whole full new old live real first last next previous past current any many one each every single separate different more most good great nice better best simple clean fast slow out via can add put make run "
            "install use open show view custom user person hive hives designed redesigned draft possible like".split())   # with one of these in front it is no name
OURS = 8   # a web domain that so many asks name is one of the person's own
MIN, MAX = 3, 400   # asks about a name: fewer say too little, more are about everything
NAMES, TRIED, BRIEF, TEXT = 3, 12, 300, 8000   # names given; names looked up; how far into an agent's brief its order stands; the most of a post that is read

def domain(m): return ".".join(m[0].split("/")[-1].split(".")[-2:])   # of an asks.ADDRESS match

def own_domains(items):
    n = {}
    for e in items.values():
        for d in {domain(m) for m in asks.ADDRESS.finditer(str(e.get("ask")).lower())}: n[d] = n.get(d, 0) + 1
    return {d for d, k in n.items() if k >= OURS}

def candidates(text, items):
    """Names in the order the text has them. A wrong one does no harm: named() keeps only what the asks call by that name."""
    t = re.sub(r"[ \t]+", " ", text); low = t.lower(); out = []; sites = []; ours = None
    for m in asks.ADDRESS.finditer(low):
        if ours is None: ours = own_domains(items)
        if domain(m) not in ours or low[:m.start()][-1:] == "@" or LINK.match(low[m.end():]) or t[m.start(1):m.end(1)].isupper() or re.match(r" (?:e-?mail|account|address|login)", low[m.end():]): continue
        sites.append(m); out.append((m.start(), f"{m[1]} site"))
    for m in re.finditer(rf"(?<![\w.'-])((?:[\w'-]+ ){{1,2}})({KIND})\b(?!\.\w)", low):
        if sites and re.fullmatch(r"(?:web ?)?sites?", m[2]): continue   # its address names it better: "maps.example.com: the public results site"
        ws = m[1].split(); out += [(m.start(), " ".join(ws[i:] + [m[2]])) for i in range(len(ws))]
    for m in re.finditer(rf"(?<![\w/~.-])([\w'-]+)(?: and | or | ?[/&] ?)[\w'-]+ ({KIND})\b(?!\.\w)", low): out.append((m.start(2), f"{m[1]} {m[2]}"))   # "mobile and dash ui": the mobile ui too
    for m in re.finditer(rf"\b({KIND}) (?:in|for|of|on) (?:the|our|my) ([\w-]+)\b(?!\.\w)", low): out.append((m.start(), f"{m[2]} {m[1]}"))   # "the ui in the chat"
    if m := re.search(r"\bnew home\b(?! page)", low): out.append((m.start(), "home page"))
    for m in re.finditer(rf"\b{AGAIN} (?:(?:the|our|my|this|all|their|new|whole|every|person's) )*({BARE})\b(?!\.\w)|\b({BARE}) {AGAIN}\b|\b({BARE})\b(?: [\w'-]+){{0,6}} (?:(?:is|are|looks?|feels?|so|too|very|really|quite|pretty|just) )*{UGLY}\b(?! [a-z]*(?:s|ing)\b)", low):
        out.append((m.start(), m[1] or m[2] or m[3]))
    for m in re.finditer(rf"\b{AGAIN} (?:(?:the|our|my|this) )?([\w-]{{3,}})\b(?!\.\w)(?! (?!(?:and|or|but|with|to|so|on|in|for|from|now|again|as|using|like|asap|pls|please)\b)[a-z])|(?<![\w.'-])([\w-]{{3,}}) (?!rework){AGAIN}\b", low):
        out.append((m.start(), f"{m[1] or m[2]} site"))   # "the maps redesign"
    like = [m[0] for m in re.finditer(rf"(?<!\bi )(?<!n't )(?<!dont )(?<!not )\blike (?:(?:the|a|an) )?(?:[\w'-]+ ){{1,2}}{KIND}\b(?: (?:or|and) (?:the )?(?:[\w'-]+ ){{1,2}}{KIND}\b)*", low)]   # "smooth like the claude ui": what it should be like
    return [n for _, n in sorted(out, key=lambda x: x[0]) if not re.match(r"(?:cloudflare|github) page", n) and not any(re.search(rf"\b{re.escape(n)}\b", x) for x in like)]

def told(brief):
    """The sentences of an agent's brief that give the order, each with the one before it (its heading); "" when it asks for a ruling or an answer."""
    ss = re.split(r"(?<=[.!?]) +|\n+", brief[:BRIEF]); out = []
    if re.search(r"\bruling\b|\?\W*$", ss[0], re.I): return ""
    for i, s in enumerate(ss):
        if ORDER.search(s): out += [x for x in ss[max(0, i - 1):i + 1] if x not in out]
    return " ".join(out)

def about_work(text):
    """The sentences that are about work, each with the one before and after it."""
    ss = [x for x in re.split(r"(?<=[.!?]) +|\n+", text) if x.strip()]; on = [bool((GRIPES if ASKS.match(x) else WORK).search(NOT_WORK.sub(" ", x))) for x in ss]
    return "\n".join(x for i, x in enumerate(ss) if any(on[max(0, i - 1):i + 2]))

def called(name, ask):
    """Does the ask call something by this very name, word next to word?"""
    want, have = [asks.forms(w) for w in asks.subject(name)], [asks.forms(w) for w in asks.subject(ask)]
    return any(all(f & have[i + k] for k, f in enumerate(want)) for i in range(len(have) - len(want) + 1))

def named(text, items, agent=False):
    """[(name, how many asks are about it)], in the order the post has them. agent: the post is an agent's brief, not the person's own words."""
    text = TO.sub("", VIA.sub("", str(text or "")[:TEXT])).replace("\u2019", "'")
    if STOP.match(text): return []
    out, seen = [], set()
    for n in candidates(about_work(told(text) if agent else text), items):
        words = asks.subject(n); key = tuple(tuple(sorted(asks.forms(w))) for w in words)
        if key in seen or any(w in asks.SMALL or w in PLAIN for w in words[:-1]): continue
        if len(seen) == TRIED: break
        seen.add(key); rows = asks.about(n, items)[0]; ids = {e["id"] for e in rows}
        if MIN <= len(rows) <= MAX and any(called(n, e.get("ask")) for e in rows) and not any(ids <= r or r <= ids for _, r in out): out.append((n, ids))
    return [(n, len(r)) for n, r in out[:NAMES]]

def hint(found):
    """The lines for the first prompt, or "" with no name."""
    if not found: return ""
    each = [f"`hive asks about {chr(34) + n + chr(34) if chr(39) in n else n}` ({k} asks)" for n, k in found]
    return ("# What the person already asked for on this\n"
            f"Before you change it or make a new one, run {', '.join(each[:-1]) + ' and ' + each[-1] if each[1:] else each[0]}. {'They list' if each[1:] else 'It lists'} what the person asked for, finished asks too. "
            "Look up each other part you change as well. The new version has to do what the finished asks got the old one to do, or the person has to ask again.")
