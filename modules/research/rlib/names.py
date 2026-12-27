"""Organisation names on a page that lists many: by the words organisations end on, by a table's name column, or line by line in a part of the page. Candidates, not facts."""
import re
from .extract import fold

_END = r"(?:Colleges?|Universit(?:y|ies)|Institutes?|Polytechnic|Academy|Inc|LLC|L\.L\.C|Ltd|LLP|Limited|Corporation|Corp|Company|Credit Union|Cooperative|Co-operative|Foundation|Association|Society|Hospital|Health System|Authority|Commission|Council|Bank|Chamber of Commerce)"
_CAP = r"(?:(?:St|Ste|Mt|Ft|Dr|[A-Z])\.|[A-ZÀ-Þ][\w'’&-]*(?:\.(?=\w)[\w-]+)*)"
_JOIN = r"(?:(?:of|the|and|at|for|de|du|des|la)\s+|&\s+|[–/-]\s+)"
_TAIL = r"(?:\s+(?:District|System)(?:\s+of\s+" + _CAP + r"(?:\s" + _CAP + r")?)?)?(?:\s+(?:of|at)\s+(?:the\s+)?" + _CAP + r"(?:\s+" + _CAP + r"){0,2}(?:\s+(?:and|&)\s+(?:Technology|Design|Arts|Sciences?|Medicine|Health|Trades)\b)?)?"
_NAME = re.compile(r"(?<![\w'’&-])(?:(?:" + _CAP + r"\s+" + _JOIN + r"{0,2}){1,8}?(?:" + _CAP + r",\s+(?=Inc\b|LLC\b|Ltd\b|Corp\b))?" + _END + r"\b|(?:College|University|Institute|Bank)(?=\s+of\s))" + _TAIL + r"(?!\s+(?:Rankings?|Football|Search|Advice|Admissions|Fairs?|Students?|Grants?)\b)")
_LEAD = set("the a an in at when while and for with from to by of but as also both like meanwhile additionally however our your this that these those its their another other others each all some many most about visit find search paying crafting helping studying compare scholarships see view new former via under after before since until join list lists home".split())
_COUNT = set("one two three four five six seven eight nine ten".split())   # "Three Colleges", not Three Rivers College
_PLACES = set("alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming canada ontario quebec alberta manitoba saskatchewan america".split())
_GENERIC = set("community technical state college colleges university universities institute institutes company association foundation council commission society bank hospital authority the of and junior city county national local public private partner member limited online graduate best top global higher education my your find about credit union inc ltd llc corp corporation academy cooperative district system american career two four year regional liberal arts applied inside".split())
_COLUMN = re.compile(r"(?:(?:name of )?(?:the )?(?:lead |member |partner |participating |eligible )?(?:college|institution|school|university|company|organi[sz]ation|employer|carrier|firm|business|member|grantee|recipient|applicant|awardee|supplier|vendor|manufacturer|credit union|contractor|operator|proponent)s?(?: ?/ ?\w+)?(?: name)?|(?:legal |business |trade )?name)\*?$", re.I)
_NUM = re.compile(r"[\s\d.,$€£%()*+/–—-]+$|n/?a$", re.I)


def _unwrap(text):
    """One paragraph a line: a PDF's lines are cut at the page's width, so a name can stand on two of them."""
    lines = [l for l in text.split("\n") if l.strip()]
    wide = sorted(len(l) for l in lines)[len(lines) * 3 // 4] > 60 if lines else False
    out = []
    for block in re.split(r"\n\s*\n", text):
        got = ""
        for l in (x.strip() for x in block.split("\n")):
            stop = re.search(_END + r"\.?$|[.:;]$", got) and re.match(r"[^a-z(&]", l) or re.match(r"[•▪●*-]\s", l) or re.search(r"\.{4,}|\s\d+$", got)
            if got and (not wide or stop): out.append(got); got = l
            else: got = (got + " " + l).strip()
        if got: out.append(got)
    return out


def _clean(name):
    words = re.sub(r"\s+", " ", name).strip(" .,;:–-").split()
    while words and (fold(words[0]) in _LEAD or fold(words[0]) in _COUNT and re.search(r"(?:s|ies)$", words[-1]) or re.fullmatch(r"(\w+)['’]s", words[0]) and fold(words[0][:-2]) in _PLACES): words = words[1:]
    return " ".join(words)


def _pattern(lines):
    for line in lines:
        for m in _NAME.finditer(line):
            for part in re.split(r"(?:(?<=College)|(?<=ersity)|(?<=District))\s+(?:and|&)\s+(?=[A-Z])", m.group(0)):
                name = _clean(re.sub(r"^.*\sat\s+(?:the\s+)?(?=.*" + _END + r")", "", part))   # "Public Safety at Valley College" is the college
                if [w for w in re.findall(r"[^\W\d_][\w'’.-]*", name) if fold(w).strip(".") not in _GENERIC]: yield name


def _kind(cell):
    return "number" if _NUM.match(cell) else "code" if re.fullmatch(r"[A-Z]{2,3}", cell) else "text"


def _columns(text):
    """The cells under a heading such as Company, in a table read one cell a line. A row's length is the one that puts the same kind of cell under each heading, and one of them must be a number or a code: a menu is words all the way down."""
    cells = [" ".join(c.split()) for c in re.split(r"\n+", text) if c.strip() and not re.fullmatch(r"\(?est\.?\)?", c.strip(), re.I)]   # "est." beside a figure would shift the row
    kinds = [_kind(c) for c in cells]
    end = 0
    for h, cell in enumerate(cells):
        if h < end or not _COLUMN.match(cell): continue
        best = None
        for k in range(2, 16):
            row = range(h + 1, h + 1 + 6 * k)
            if h + 6 * k >= len(cells): break
            same = sum(kinds[i] == kinds[i + k] for i in range(h + k, h + 5 * k)) / (4 * k)
            first, shape = [cells[h + k * j] for j in range(1, 6)], kinds[h + k:h + 2 * k]
            if any(all(kinds[h + k * j + d] != "text" for j in range(1, 6)) for d in range(1, k)) and same >= 0.9 and len(set(first)) == 5 and all(kinds[h + k * j] != "number" and len(cells[h + k * j]) < 90 for j in range(1, 6)) and sum(kinds[h + k * j] == "text" for j in range(1, 6)) >= 3: best = k; break
        if not best: continue
        i = h + best
        while i < len(cells) and kinds[i] != "number" and len(cells[i]) < 90 and 1 + sum(a == b for a, b in zip(kinds[i + 1:i + best], shape[1:])) >= 0.7 * min(best, len(cells) - i):
            yield cells[i]
            end = i; i += best


def _part(text, after, before):
    low = text.lower()
    a = low.find(after.lower()) if after else 0
    if a < 0: raise ValueError(f"the page doesn't say {after!r}")
    a += len(after or "")
    b = low.find(before.lower(), a) if before else len(text)
    if b < 0: raise ValueError(f"the page doesn't say {before!r}" + (f" after {after!r}" if after else ""))
    return text[a:b]


def names_in(text, after=None, before=None, lines=False, only=None):
    """Every organisation the text names, once each, in the page's order. `lines` takes each short line of the part between `after` and `before` as a name, for a list whose names carry no word like College or Inc."""
    text = _part(text, after, before)
    if lines: found = [l for l in (re.sub(r"^\W*(?:\d+[.)]\s+)?", "", x).strip() for x in text.split("\n")) if l and len(l) < 90 and _kind(l) != "number" and not l.endswith((".", "?", "!", ":"))]
    else: found = [*_columns(text), *_pattern(_unwrap(text))]
    out = {}
    for n in found:
        if only and not re.search(only, n, re.I): continue
        out.setdefault(re.sub(r"\W+", " ", re.sub(r"^the\s", "", fold(n))).strip(), n)
    return list(out.values())


def log_lines(stamp, what, url, names, had=""):
    """The log's lines for one page: the page with its count, then each name the log hasn't got."""
    clean = lambda s: " ".join(str(s).replace("|", "/").split())
    seen = {fold(p[2]).strip() for p in (l.split(" | ") for l in had.split("\n")) if len(p) > 2 and p[1] == "ORG"}
    new = [n for n in map(clean, names) if fold(n) not in seen]
    return [f"{stamp} | LIST | {clean(what)} | {clean(url)} | {len(names)}"] + [f"{stamp} | ORG | {n} | {clean(url)} | seen" for n in new], new
