"""missing.py: kb lines that still say a thing is missing, named to whoever just added it.

hits(names) or for_note(text) -> [(path, line, name, sentence)]; say() words them. Read only, no model. Used by `kb file`, `hive module add` and the
web app's secret form. By hand, after writing a key file or installing a tool: python3 -I ~/core/missing.py NAME...
A hint, never a gate: a note fires only when one of its own sentences says the thing is there now (HAVE) and a kb sentence says it isn't (LACK).
"""
import glob, os, re, sys

sys.path.append(os.path.dirname(os.path.realpath(__file__)))
import plainfile  # noqa: E402
H = os.path.expanduser("~")
LACK = re.compile(r"\b(?:nothing is set up|no (?:api )?keys? (?:are|is) set|no key yet|(?:is|are|was)(?: not|n't) (?:set up|installed|wired|configured|granted|live|signed in)|not (?:installed|granted|set up|wired|built) *(?:yet|,|\.|;|\)|\(|$)|"
                  r"not (?:set up|built|wired|installed) yet|(?:doesn't|does not) exist yet|has today: no\b|no route\b|(?<=: )no (?=(?-i:[A-Z])))", re.I)
HAVE = re.compile(r"\b(?:(?:is|are|now|already|been) (?:now |already )?(?:installed|set up|live|running|granted|signed in|wired|configured|working)|works\b|installed (?:at|in|to|by|on)|went live|live since|(?:is|are) in place|passes|added|runs|listens (?:at|on)|answers)\b", re.I)
NOT = re.compile(r"\b(?:not|no|never|isn't|aren't|without|if|until|once|would|needs?|when|before|unless|can't|cannot|won't|doesn't|should|could|plan(?:ned)?)\b", re.I)
SENT = re.compile(r"(?<=[.;!?])\s+(?=[A-Z`~*\[(])|\n")
NAME = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*")
# words that name no one thing, in either form
COMMON = set("""the this that and not hive person readme github api url html json usb wifi http https gpu cpu ram ssh pdf png svg csv id ids ok pass fail missing needs settings linux python node claude
opus sonnet haiku fable toronto vancouver utc est november december monday tuesday wednesday thursday friday saturday sunday service module modules key keys secret token client access code pin public app web dash board thread kb core
google slack docker git gh pr prs ci mode home config line post posts yes todo fix rule source filed never always gotcha lesson""".split())
HERE = re.compile(r"(?:h\d|%s\d*|%s\d*)" % tuple(re.escape(re.sub(r"\d+$", "", w.lower())) or "-" for w in (os.uname().nodename.split(".")[0], os.path.basename(H))))   # this machine, its siblings, this account
def common(n): return n in COMMON or bool(HERE.fullmatch(n))

PART = re.compile(r"[.;:|]\s")
CLAUSE = re.compile(r"[.;:()|]\s|,\s|\s[-\u2013]\s|\n")
TICK = re.compile(r"`([A-Za-z][\w-]*)`")

COMMON_SHARE = 0.12

def norm(w): return w.lower().replace("-", "").replace("_", "")

def named(s, start=False):
    """The product-like words of a sentence: an inner capital, all capitals, a digit, or a capital not at its start."""
    out = {}
    for m in NAME.finditer(s):
        w = m.group(0); n = norm(w)
        if len(n) < 4 and not w.isupper() or len(n) < 3 or common(n) or w.lower() in COMMON: continue
        first = not re.search(r"\w", s[:m.start()])
        if re.search(r"[a-z][A-Z]|[A-Z]{3}", w) or (w[0].isupper() and (start or not first)): out[n] = w
    return out

def sentences(text):
    at = 0
    for m in list(SENT.finditer(text)) + [None]:
        end = m.start() if m else len(text)
        if text[at:end].strip(): yield text.count("\n", 0, at) + 1, text[at:end].strip()
        if m: at = m.end()

def subjects(s, before=""):
    """What a "missing" sentence is about: the names in the part that makes the claim. A claim with no subject of its own ("Not installed, not granted.") takes the first thing its line named."""
    out = {}
    for part in PART.split(re.sub(r"\([^()]*\)", " ", s)):
        if not LACK.search(part) and not LACK.search(": " + part): continue
        out.update({**named(part, True), **{norm(w): w for w in TICK.findall(part)}})
    if not out and LACK.match(s): out = {norm(w): w for w in TICK.findall(before)[:1]}
    return {k: v for k, v in out.items() if not common(k)}

def lacking(root=None):
    """Every kb sentence that says something is missing: (path, line, sentence, {name: as written})."""
    root = root or H
    out, seen = [], {}
    files = sorted(glob.glob(os.path.join(root, "kb", "*.md")))
    for p in files:
        try: t = plainfile.read_text(p, root)
        except OSError: continue
        for w in {norm(w) for w in NAME.findall(t)}: seen[w] = seen.get(w, 0) + 1
        if not LACK.search(t): continue
        lines = t.split("\n")
        for n, s in sentences(t):
            if LACK.search(s): out.append((os.path.relpath(p, root), n, s, subjects(s, lines[n - 1].split(s[:60])[0])))
    # a word one note in eight uses names nothing in particular
    many = {w for w, c in seen.items() if c > max(3, len(files) * COMMON_SHARE)}
    return [(p, n, s, {k: v for k, v in subj.items() if k not in many}) for p, n, s, subj in out]

def hits(names, root=None, skip=(), rows=None):
    want = {norm(n): n for n in names if len(norm(n)) > 2 and not common(norm(n))}
    out = []
    for path, line, s, subj in rows if rows is not None else (lacking(root) if want else []):
        got = sorted(want.keys() & subj.keys())
        if got and path not in skip: out.append((path, line, want[got[0]], s))
    return out

def secret_names(name):
    """telnyx-api-key -> telnyx; DIGIKEY_CLIENT_ID -> DIGIKEY."""
    return [w for w in re.split(r"[-_.]", name) if len(w) > 3 and not common(w.lower()) and not w.isdigit()]

def for_note(text, root=None, skip=(), rows=None):
    """The lines a new note proves old. Each hit's fifth field is the note's own words for it."""
    says = [c.strip() for _, s in sentences(text) for c in CLAUSE.split(s) if HAVE.search(c) and not NOT.search(c)]
    words = {}
    for c in says:
        for w in NAME.findall(c): words.setdefault(norm(w), (w, c))
    return [h + (words[norm(h[2])][1],) for h in hits([w for w, _ in words.values()], root, skip, rows)]

def say(found, most=4):
    """The hint's lines, nothing when nothing was found. Never raises for a caller: this is a tip after work that is already done."""
    if not found: return []
    out = ["the kb still says this is missing; if that is old now, correct the line:"]
    for h in found[:most]: out.append(f"  {h[0]}:{h[1]}: " + " ".join(h[3].split())[:160])
    if len(found) > most: out.append(f"  and {len(found) - most} more")
    return out

if __name__ == "__main__":
    print("\n".join(say(hits(sys.argv[1:]), 20)) or "no kb line says that is missing")
