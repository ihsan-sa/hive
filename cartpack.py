"""An order package: the files and choices for one factory cart, handed over by a sandboxed agent (`hive order pack`, goal-to-board G10a, part B of its plan).
Off unless config.json "cart-fill" is "on". Nothing here signs in, opens a browser or spends: the package waits in ~/.hive/carts/ORDER_ID, which no box
can see, until the owner presses the card's button.

The files come from an agent, so the broker never opens them itself. They are read in a box of their own (sandbox.check_argv: no network, no keys, nothing
writable), which sends back a few numbers for the card and a freshly written zip, so the factory can't unpack something the reader didn't see.
The broker's own code is pack(), read() and clear(); inside() is what runs in the box."""
import csv, fcntl, hashlib, io, json, math, os, re, shlex, shutil, stat, subprocess, sys, tempfile, threading, time, zipfile, zlib
from pathlib import Path

HOME = Path.home()
CORE, STATE = HOME / "core", HOME / ".hive"
CARTS, LEDGER = STATE / "carts", STATE / "orders.jsonl"
FILES = {"gerber": "gerber.zip", "bom": "bom.csv", "cpl": "cpl.csv"}
LOAD = ("program", "picture")      # two more when the factory loads a program: the HEX or BIN and a picture of the board. The package keeps them as one zip, with the words for the factory beside them
PROGRAM = "program.zip"
MAX_FILES, MAX_OPEN, MAX_LINE, MAX_ENTRIES, MAX_PACKS, MAX_MINE, READ_S = 20 * 2 ** 20, 150 * 2 ** 20, 2 ** 20, 60, 20, 4, 25
DESIGNS, MAX_DESIGN = ("projects", "kb", "reports/drafts", "files"), 100 * 2 ** 20     # where a board file may be (broker.ORDER_FILES), and how much of one is read
_lock, _readers = threading.Lock(), threading.BoundedSemaphore(2)

def on():
    try: return str(json.loads((CORE / "config.json").read_text()).get("cart-fill", "off")).lower() == "on"
    except (OSError, ValueError, AttributeError): return False

class Bad(Exception): pass

# ---- the choices: a fixed list, each held to a set or a pattern
# the factory's own names for them, so nothing an agent wrote can sit among the card's facts
FINISH = ("LeadFree HASL", "HASL(with lead)", "ENIG", "OSP")
VIA = ("Tented", "Untented", "Plugged", "Epoxy Filled & Capped", "Copper paste Filled & Capped")
PLAIN = re.compile(r"[ -~°µΩ±×]+")                                 # words the owner reads on the card: no line breaks, no hidden characters
def _int(lo, hi, step=1):
    return lambda v: type(v) is int and lo <= v <= hi and v % step == 0
def _is(rx): return lambda v: isinstance(v, str) and bool(rx.fullmatch(v))
def _text(n): return lambda v: isinstance(v, str) and len(v) <= n and bool(PLAIN.fullmatch(v)) and bool(v.strip())
def _say(n): return lambda v: isinstance(v, str) and len(v) <= n and v.isprintable() and bool(v.strip())   # for the owner alone, in their language: the factory never gets it
def _list(n, one): return lambda v: isinstance(v, list) and 1 <= len(v) <= n and all(one(x) for x in v)
CARD = re.compile(r"ord_[0-9a-f]{4,20}")
USD = {"US$": (1, 1), "CA$": (1.05, 2.5), "A$": (1.05, 2.5), "€": (.5, 1.2), "£": (.4, 1.1)}      # what a dollar can cost in the buy module's currencies: a rate the wrong way round is refused
OPTIONS = {
    "qty": (_int(5, 1000, 5), "a number of boards, 5 to 1000 in fives"),
    "pcbaQty": (_int(1, 1000), "how many boards to assemble, 1 up to qty"),
    "type": (lambda v: v in ("Standard", "Economic"), "Standard or Economic"),
    "side": (lambda v: v in ("Top", "Bottom", "Both"), "Top, Bottom or Both"),
    "finish": (lambda v: v in FINISH, "one of " + ", ".join(FINISH)),
    "inner": (_is(re.compile(r"(0\.5|1|2) oz")), "0.5 oz, 1 oz or 2 oz"),
    "via": (lambda v: v in VIA, "one of " + ", ".join(VIA)),
    "minVia": (_is(re.compile(r"[0-9.]{1,5}mm(/\([0-9./]{1,12}mm\))?")), "a via size as the factory's page names it, 0.3mm/(0.4/0.45mm)"),
    "stackup": (_is(re.compile(r"JLC\d{4,6}[A-Z]?-[0-9A-Z]{3,8}")), "a stackup's name, JLC04161H-7628"),
    "remark": (_text(200), "at most 200 plain characters on one line"),
    "dnp": (lambda v: _list(50, _is(re.compile(r"[A-Za-z0-9_+.-]{1,12}(,[A-Za-z0-9_+.-]{1,12})*")))(v) and sum(map(len, v)) <= 1000, "parts left off the board on purpose, a list of BOM rows' designators, [\"U15,U16\", \"R3\"]. Every other row of the BOM needs the factory's own part number, C25744, in a column headed LCSC Part #"),
    "desc": (_list(2, _text(60)), "two product description lines from the factory's list in core/cart_desc.json, the group and then a line under it"),
    "shipTo": (lambda v: _text(60)(v) and not re.search(r"\d", v), "a country, no street or postal code"),
    "asks": (_say(200), "one plain sentence for the owner on what the remark asks the factory to do, with no part numbers and no words only an engineer knows"),
    "rest": (lambda v: _list(6, lambda x: isinstance(x, dict) and set(x) == {"what", "cost", "why"} and _say(40)(x["what"]) and _say(90)(x["why"])
                             and type(x["cost"]) in (int, float) and 0 <= x["cost"] < 1e6)(v),
             "what the owner pays that the cart's total leaves out, a list of up to 6 {\"what\": \"Shipping\", \"cost\": 50, \"why\": \"the factory adds it at checkout\"}: shipping, tax and customs, "
             "and work the factory prices later such as loading the program (it lists US$15.70 an order and US$7.86 an hour, looks at the files first, and asks for the money after the order is in); each cost is your estimate, a number in the card's own currency, and the card's --total is everything together in the owner's money"),
    "after": (lambda v: v == [] or _list(4, _say(240))(v),
              "what the owner still does themself once they have paid, a list of up to 4 plain sentences in the order they do it, [] when there is nothing: such as putting the "
              "board in its case when both have come. Loading the program isn't one of them: the cart button hands it to the factory"),
    "apart": (lambda v: v == [] or _list(3, lambda x: isinstance(x, dict) and set(x) == {"what", "cost", "how", "when", "order"} and _say(40)(x["what"]) and _say(400)(x["how"]) and _say(160)(x["when"])
                              and type(x["cost"]) in (int, float) and 0 < x["cost"] < 1e6 and (x["order"] == "" or _is(CARD)(x["order"])))(v),
              "what else the owner needs for the finished thing that isn't in the card's total, a list of up to 3, [] when the total is everything: {\"what\": \"The printed case\", \"cost\": 20, \"how\": \"Upload case-base.stl and case-lid.stl, one of each. "
              "Pick black PLA.\", \"when\": \"Order it the day you pay for the board. It takes about two weeks too.\", \"order\": \"ord_...\"}. cost: all of it with its shipping and tax, in the card's own currency; the card adds it to the board's price. how: everything they choose on that shop's page, "
              "in the order the page asks for it: the files by their exact names, the material, the colour, how many of each, and what to write if it asks what the product is. Attach the files themselves to a post in the conversation, STL or STEP with one part in each, not only in a zip: that card then shows a Save button for each file named here. order: the id of its own card, made first (that card then shows how and when), \"\" when it has none"),
    "program": (lambda v: v == {} or isinstance(v, dict) and set(v) == {"file", "how", "shows"} and _is(re.compile(r"[A-Za-z0-9_][A-Za-z0-9_. -]{0,59}\.(hex|bin)", re.I | re.A))(v["file"]) and _list(8, _text(160))(v["how"]) and _say(160)(v["shows"]),
                "needed in every order: {} when the factory loads no program, else {\"file\": \"glow.bin\", \"how\": [\"Chip: U1, STM32G031K8T6.\", \"Connect ST-Link to J2: pin 1 3V3, pin 2 SWDIO, pin 3 SWCLK, pin 4 GND.\"], \"shows\": \"The small light by the plug blinks green once a second.\"}, with the HEX or BIN itself as --program "
                "and a picture of the board, its programming pins marked, as --picture. The cart button hands both to the factory; the owner writes to nobody. how: up to 8 lines in English for the factory's engineer, 160 characters each: the chip's exact part number, the connector or pads it is "
                "programmed through, pin by pin, the tool, the address a BIN goes to, and how to see that it runs. shows: one plain sentence on what the owner sees in the factory's video of the first board when the program runs right. The factory loads programs only with type Standard"),
    "arrives": (lambda v: isinstance(v, list) and len(v) == 2 and all(type(x) is int for x in v) and 1 <= v[0] < v[1] <= 180,
                "needed in every order: how many days after paying the order is at the owner's door, your estimate from soonest to latest, [14, 25]: making, putting the parts on, loading a program and shipping"),
    "usd": (lambda v: type(v) in (int, float) and 0.2 <= v <= 1e5,
            "needed in every order: what one US dollar costs today in the card's own currency, looked up and not remembered, 1.38 for a card in CA$, 1 for a card in US$. The factory's cart is in US dollars, and the card turns it into the owner's money"),
    "first": (lambda v: _is(CARD)(v), "only when the owner should order another card before the board: that card's id, one of those `apart` names, such as a part the shop has on order whose date "
              "they ask for before they pay (goal-to-board run 9). The Orders page then puts that card on top, above the board. Say why in that item's `when`"),
    "off": (_say(200), "one plain sentence for the owner on why the parts in dnp are left off and that the thing works without them"),
}
NEEDED = ("qty", "pcbaQty", "type", "side", "desc", "shipTo")    # what the factory's form would otherwise pick itself, and the owner would pay for or declare to customs

SAID = ("asks", "rest", "after", "apart", "program", "arrives", "usd", "off", "first")      # what the card tells the owner beside the cart's total and the note. Only a new package has to have them: one packed before they were there can still be filled

def told(opts, card):
    """The two prices on the card have to add up for the owner (owner test, run 4): the cart's in the factory's money, and the agent's for everything."""
    for k in SAID:
        only = {"asks": "remark", "off": "dnp", "first": "first"}.get(k)      # the first two explain another choice: without it there is nothing to say. `first` is never owed: the board goes first unless the package names another card
        if k not in opts and (not only or opts.get(only)): raise Bad(f"option {k} is missing: {OPTIONS[k][1]}")
    if opts["program"] and opts["type"] != "Standard": raise Bad("the factory loads a program only on Standard assembly: set option type to Standard, and count its price in the card's total")
    sign = re.match(r"[^\d\s]*", str(card.get("total") or ""))[0]; lo, hi = USD.get(sign, (0, 1e5))
    if not lo <= opts["usd"] <= hi: raise Bad(f"option usd is {opts['usd']:g}, and the card is in {sign}: it is what one US dollar costs in that money")
    total = re.match(r"\D*([\d,]+(?:\.\d+)?)", str(card.get("total") or "")); rest = sum(x["cost"] for x in opts["rest"])
    if total and rest >= float(total[1].replace(",", "")): raise Bad(f"option rest comes to {rest:g}, and the card's total is {card['total']}: the total has to be everything together, the cart and the rest, in the owner's money")

def linked(opts, name, oid):
    """The other orders the package names: the agent's own, still to be placed, at the price it says, since its words stand on those cards too and the card adds that price up."""
    for x in opts["apart"]:
        if not x["order"]: continue
        c = card_of(x["order"]) if x["order"] != oid and stands_for(name, maker(x["order"])) else {}
        if not c or c.get("over") or c.get("state") not in ("drafted", "quoted", "waiting"): raise Bad(f"option apart: {x['order']} isn't another card you made that still has to be ordered; make it first with `order new`, or give \"\"")
        said = [re.fullmatch(r"([^\d\s]*)([\d,]+(?:\.\d+)?)", str(t or "")) for t in (c.get("total"), card_of(oid).get("total"))]
        if not all(said) or said[0][1] != said[1][1] or abs(float(said[0][2].replace(",", "")) - x["cost"]) > 1:
            raise Bad(f"option apart: {x['what']} costs {x['cost']:g} here, and its own card says {c.get('total') or 'nothing'}: both cards need the one price, in the same money (`order move ID STATE --total X`)")
        twice = said_twice(c.get("why"), x["how"])
        if twice: raise Bad(f"option apart: {x['order']}'s own card already says \"{twice[0][:80]}\", and the page prints `how` on that card as numbered steps, so the owner would read the steps twice (goal-to-board run 8). Keep the steps in `how`, one sentence a step, and cut them from the card: `order move {x['order']} {c.get('state')} --why \"...\"` with what the steps don't say (what the price counts, when to stop and write)")

def said_twice(why, how):
    """The sentences of a card's own words that a package's `how` says again: at least four words, over two thirds of them in `how`."""
    words = lambda t: [w for w in re.findall(r"[a-z0-9]+", str(t or "").lower()) if len(w) > 2]
    has = set(words(how))
    return [s for s in re.split(r"(?<=[.!?])\s+", str(why or "").strip()) if len(words(s)) >= 4 and sum(w in has for w in words(s)) * 3 > len(words(s)) * 2]

def own_price(card):
    """The clauses of a board card's own words that give the card's own total. The page shows that total beside the shop's name and, once the cart is full, a newer one for everything."""
    bare = lambda t: re.sub(r"(?<=\d)\.00(?!\d)", "", re.sub(r"(?<=\d),(?=\d{3})", "", str(t or "")))
    was = re.fullmatch(r"([^\d\s]*)\s*(\d+(?:\.\d+)?)", bare(card.get("total")).strip())
    if not was or not was[1] and "." not in was[2]: return []      # a bare "20" may be days or boards: only the card's own currency, or cents, make it a price
    own, bare_no = rf"(?<![A-Za-z]){re.escape(was[1])}\s*", r"(?<![\d.$€£])(?<![$€£]\s)"
    sign = (rf"(?:{own}|{bare_no})" if "." in was[2] else own) if was[1] else bare_no
    return [c for c in re.split(r"(?<=[.;!?])\s+", str(card.get("why") or "").strip()) if re.search(sign + re.escape(was[2]) + r"(?![.,]?\d)", bare(c))]

def unpriced(card):
    said = own_price(card)
    if said: raise Bad(f"the card's own words say \"{said[0][:80]}\", and {card['total']} is the card's total: the card shows that by itself, and a newer total for everything once the cart is full, so the owner would read two prices for everything (goal-to-board run 8). Cut it: `order move {card.get('id')} {card.get('state')} --why \"...\"`. Give a limit to stop at in the money and at the amount the factory's checkout shows")

def listed(desc):
    """The product description is two lines from the factory's own list (cart_desc.json): a group, then a line under it. The factory's page offers nothing else, and
    the cart stops at a line it can't find. Checked when the agent makes the package, so the owner is never offered a card the cart would stop on (goal-to-board run 13)."""
    import difflib
    doc = json.loads(Path(__file__).with_name("cart_desc.json").read_text()); groups = doc["list"]; sq = lambda s: " ".join(str(s).split())
    d = [sq(x) for x in desc]
    if len(d) == 2 and d[1] in groups.get(d[0], ()): return
    low = " ".join(d).lower(); words = set(re.findall(r"[a-z]{3,}", low)) - {"code", "and", "the", "for", "board"}
    def near(g, c): return len(words & set(re.findall(r"[a-z]{3,}", f"{g} {c}".lower()))) + max(difflib.SequenceMatcher(None, x.lower(), c.lower()).ratio() for x in d) + (g == d[0]) + 5 * (c in d)
    best = sorted(((g, c) for g, cs in groups.items() for c in cs), key=lambda x: -near(*x))[:3]
    raise Bad(f"option desc: {json.dumps(desc)[:150]} isn't on the factory's list of product descriptions, and its order page takes nothing else. Give two lines spelled as the list has them, "
              f"the group and then a line under it. The nearest: {'; '.join(json.dumps(list(x)) for x in best)}. The whole list, read from the factory on {doc['read']}, is core/cart_desc.json")

def options(o):
    if not isinstance(o, dict): raise Bad("the options are one JSON object")
    for k, v in o.items():
        if k not in OPTIONS: raise Bad(f"no option {str(k)[:40]!r}; the ones there are: {', '.join(OPTIONS)}")
        if not OPTIONS[k][0](v): raise Bad(f"option {k}: {OPTIONS[k][1]}")
    for k in NEEDED:
        if k not in o: raise Bad(f"option {k} is missing: {OPTIONS[k][1]}" + ("; ask the owner, never guess it" if k == "shipTo" else ""))
    if o.get("pcbaQty", 0) > o["qty"]: raise Bad("option pcbaQty is more than qty")
    if "first" in o and o["first"] not in [x["order"] for x in o.get("apart") or []]: raise Bad(f"option first: {o['first']} isn't a card that option apart names; give the `order` of one of its items")
    return {k: o[k] for k in OPTIONS if k in o}

# ---- in the box: the files themselves
GERBER = re.compile(r"\.(g[tb][lsopa]|gp[tb]|g[dg]\d{1,2}|gd[a-z]|g\d{1,2}|gp\d{1,2}|gm\d{0,2}|gm[le]|gko|gbr|ger|pho|art|gbx|drl|xln|exc|nc|txt|tap|rou|ipc|d356)", re.I)
SIDE = re.compile(r"(^|/)(__MACOSX/|\.DS_Store$|Thumbs\.db$)|\.(gbrjob|rul|drr|extrep|rep|ldp|apr|apr_lib|json|md|pdf)$", re.I)   # what tools put beside the drawings: left out of the new zip
COPPER, OUTLINE = re.compile(r"\.(gtl|gbl|g\d{1,2}|gp\d{1,2})"), re.compile(r"\.(gko|gm\d{0,2}|gml)")
ANY = re.compile(r"\.(gbr|ger|pho|art|gbx)")                                                            # endings that don't say which layer
NAMED = re.compile(r"(^|[-_. ])(?:(?P<copper>(?:f|b|in\d{1,2})[_.]cu)|(?P<outline>edge[_.]cuts))$", re.I)                       # and KiCad's names, which do
FUNCTION = re.compile(r"TF\.FileFunction,([^*%\r\n]{0,80})")

def entries(z):
    """The zip's drawings as {name: bytes}, or Bad. Sizes are counted while reading: a header can say anything. Names are ones this can vouch for."""
    out, low, left = {}, set(), MAX_OPEN
    if len(z.infolist()) > MAX_ENTRIES: raise Bad(f"the gerber zip has more than {MAX_ENTRIES} entries")
    for i in z.infolist():
        n = i.filename; kind = stat.S_IFMT(i.external_attr >> 16); parts = n.rstrip("/").split("/")
        if len(n) > 200 or len(parts) > 3 or any(p in ("", ".", "..") for p in parts) or re.search(r"[\x00-\x1f\x7f\\:]", i.orig_filename + n): raise Bad(f"the gerber zip has a file name this can't take: {n[:80]!r}")
        if kind not in (0, stat.S_IFREG, stat.S_IFDIR if i.is_dir() else 0): raise Bad(f"{n[:80]} in the gerber zip is a link or not a plain file")
        if i.is_dir() or SIDE.search(n): continue
        n = "/".join(re.sub(r"[^A-Za-z0-9_ .()+-]|^[ .-]", "_", p) for p in parts)
        if i.flag_bits & 1: raise Bad("the gerber zip has a password")
        if i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED): raise Bad(f"{n[:80]}: an unusual kind of compression")
        if n.lower() in low: raise Bad(f"{n[:80]} is in the gerber zip twice")
        if not GERBER.fullmatch(os.path.splitext(n)[1]): raise Bad(f"{n[:80]} is not a gerber or drill file")
        with z.open(i) as f: b = f.read(left + 1)
        if len(b) > left: raise Bad(f"the gerber zip unpacks to more than {MAX_OPEN >> 20} MB")
        if b"\0" in b: raise Bad(f"{n[:80]} is not a text file, as a gerber or drill file is")
        left -= len(b); low.add(n.lower()); out[n] = b
    return out

def layers(got):
    """(how many copper layers, the outline's file or None). A factory may go by a file's ending or by what the file says it is, so the two have to agree."""
    copper, lines, odd, told = {}, [], False, set()
    for n, b in got.items():
        says = {m.strip() for m in FUNCTION.findall(b.decode("latin-1"))}; stem, e = os.path.splitext(n); e = e.lower()
        if len(says) > 1: raise Bad(f"{n[:80]} says it is two different layers")
        f = says.pop().split(",") if says else []
        kind = {"Copper": "copper", "Profile": "outline"}.get(f[0].strip(), "other") if f else ""
        m = NAMED.search(stem) if ANY.fullmatch(e) else None
        name = "copper" if COPPER.fullmatch(e) else "outline" if OUTLINE.fullmatch(e) else m.lastgroup if m else "" if ANY.fullmatch(e) else "other"
        if not kind and not name: raise Bad(f"{n[:80]} doesn't say which layer it is: export with X2 attributes, or with an ending for each layer (.gtl, .gbl, .g1, .gko)")
        if kind and name and kind != name and "copper" in (kind, name): raise Bad(f"{n[:80]} says inside that it is {f[0][:20]!r}, and its name or ending says something else")
        if name == "outline" and kind == "other" or kind == "outline" and name == "other": odd = True
        if "copper" in (kind, name):
            at = f[1].strip() if len(f) > 1 else n; told.add(len(f) > 1)
            if at in copper: raise Bad(f"{n[:80]} and {copper[at][:80]} are the same copper layer")
            copper[at] = n
        elif kind == "outline" or name == "outline" and not kind: lines.append(n)
    if not copper: raise Bad("the gerber zip has no copper layer")
    if len(told) > 1: raise Bad("some copper layers in the gerber zip say inside which layer they are and some don't: export them all the same way")
    if True in told and set(copper) != {f"L{i + 1}" for i in range(len(copper))}: raise Bad(f"the copper layers in the gerber zip say they are {', '.join(sorted(copper))[:80]}: one is missing or misnamed")
    return len(copper), lines[0] if len(lines) == 1 and not odd else None

WORD = re.compile(r"((?:G\d{1,3})*)(?:X([+-]?\d{1,12}))?(?:Y([+-]?\d{1,12}))?(?:I([+-]?\d{1,12}))?(?:J([+-]?\d{1,12}))?(?:D(\d{1,4}))?")
HARMLESS = re.compile(r"(T[FAOD]|AD|AM|LN|IN|LPD$|LMN$|LR0*(\.0*)?$|LS1(\.0*)?$|IPPOS$|IR0$|OFA0B0$|MIA0B0$|SFA1(\.0*)?B1(\.0*)?$|SRX1Y1(I0J0)?$|SR$)")

def extent(text):
    """Width and height in mm of an outline drawing; None as soon as it holds anything this doesn't fully follow, so the card never shows a guess."""
    k = scale = None; x = y = 0.0; arc = op = 0; many = ended = False; box = [math.inf, math.inf, -math.inf, -math.inf]
    def see(a, b): box[0] = min(box[0], a); box[1] = min(box[1], b); box[2] = max(box[2], a); box[3] = max(box[3], b)
    if len(text) > MAX_LINE: return None
    text = re.sub(r"[\r\n]", "", text); at = 0
    while at < len(text):
        if ended: return None if text[at:].strip() else size(box)
        if text[at] in " \t": at += 1; continue
        if text[at] == "%":
            j = text.find("%", at + 1)
            if j < 0 or text[j - 1] != "*": return None
            block = text[at + 1:j]; at = j + 1
            if block.startswith("AM") and not all(re.match(r"[0-9$]", c) for c in block[:-1].split("*")[1:]): return None   # a command hidden among a macro's shapes
            for c in [block[:2]] if block.startswith("AM") else block[:-1].split("*"):
                if c.startswith("FS"):
                    f = re.fullmatch(r"FSLAX(\d)(\d)Y(\d)(\d)", c)
                    if not f or k is not None or f[1] + f[2] != f[3] + f[4]: return None
                    k = 10.0 ** -int(f[2])
                elif c in ("MOMM", "MOIN"):
                    if scale: return None
                    scale = 25.4 if c == "MOIN" else 1.0
                elif not HARMLESS.match(c): return None
            continue
        j = text.find("*", at)
        if j < 0: return None
        c = text[at:j]; at = j + 1
        if re.match(r"G0?4(?!\d)", c):
            if "%" in c: return None
            continue
        if c in ("M02", "M2", "M00", "M0"): ended = True; continue
        w = WORD.fullmatch(c) if len(c) <= 100 else None
        if not w: return None
        for g in map(int, re.findall(r"\d+", w[1])):
            if g in (1, 2, 3): arc = g - 1
            elif g in (74, 75): many = g == 75
            elif g in (70, 71):
                if scale != (25.4 if g == 70 else 1.0): return None
            elif g not in (36, 37, 54, 55, 90): return None
        xy = w[2] is not None or w[3] is not None; ij = w[4] is not None or w[5] is not None
        if w[6]:
            d = int(w[6])
            if d == 0 or d == 3 or 3 < d < 10: return None
            if d >= 10:
                if xy or ij: return None
                continue
            op = d
        elif not xy and not ij: continue
        if not op or k is None or not scale: return None
        u = k * scale; nx, ny = int(w[2]) * u if w[2] else x, int(w[3]) * u if w[3] else y
        if op == 1:
            see(x, y); see(nx, ny)
            if arc:
                if not many: return None
                cx, cy = x + int(w[4] or 0) * u, y + int(w[5] or 0) * u; r = math.hypot(x - cx, y - cy)
                if abs(math.hypot(nx - cx, ny - cy) - r) > 0.05: return None     # its end is not on its own circle
                a, b = math.atan2(y - cy, x - cx), math.atan2(ny - cy, nx - cx)
                if arc == 1: a, b = b, a                       # clockwise is the same arc walked the other way
                if b <= a + 1e-9: b += 2 * math.pi             # same start and end: the whole circle
                for q in range(-4, 9):
                    t = q * math.pi / 2
                    if a < t < b: see(cx + r * math.cos(t), cy + r * math.sin(t))
        x, y = nx, ny
    return size(box) if ended else None

def size(box):
    w, h = box[2] - box[0], box[3] - box[1]
    return [round(w, 2), round(h, 2)] if 1 <= w <= 1000 and 1 <= h <= 1000 else None

def table(b, what, need):
    """A parts list as (its rows from the headings on, {a column's name: its place}). need is {name: the pattern that finds it}. Excel and EasyEDA write UTF-16
    with tabs or an older code page, and Altium puts a few lines above the headings; the factory gets it written anew as plain CSV."""
    if b[:4] == b"PK\3\4" or b[:4] == b"\xd0\xcf\x11\xe0": raise Bad(f"the {what} is an Excel file: save it as CSV")
    for code in ("utf-16",) if b[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252"):
        try: text = b.decode(code); break
        except UnicodeDecodeError: pass
    else: raise Bad(f"the {what} is not a CSV file")
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]", text): raise Bad(f"the {what} has characters a parts list doesn't have; save it as plain CSV")
    if code == "cp1252" and re.search(r"[^\x00-\x7f\xb0-\xb3\xb5\xb7\xd7\xae\xbc-\xbe\u2013-\u2122]|[^\x00-\x7f]{2}", text): raise Bad(f"the {what} has letters this can't read for certain: save it as UTF-8")   # GBK's Ω would turn into two others
    if not text.strip(): raise Bad(f"the {what} is empty")
    best, found = None, []
    for by in ",\t;":
        for strict in (True, False):   # not strict only to see whether these are the headings, so that the reason given is the real one
            try: rows, bad = [r for r in csv.reader(io.StringIO(text, newline=""), delimiter=by, strict=strict) if any(c.strip() for c in r)], None if strict else bad; break
            except csv.Error as x: bad, rows = x, []
        if len(rows) > 5000: raise Bad(f"the {what} has more than 5000 rows")
        for i, row in enumerate(rows[:20]):
            at = {}
            for n, rx in need.items(): at[n] = next((j for j, c in enumerate(row) if j not in at.values() and re.search(rx, c.strip(), re.I)), None)   # each its own column
            miss = [n for n, j in at.items() if j is None]
            if not miss: found.append((i, -len(row), rows[i:], at, bad)); break
            if best is None or len(miss) < best[0]: best = (len(miss), f"has no {miss[0]} column in its headings")
    if not found: raise Bad(f"the {what} {best[1] if best else f'does not read as CSV: {bad}'}")
    _, _, rows, at, bad = min(found, key=lambda x: x[:2])   # the separator whose headings come first, then the one that makes most columns of them
    if bad: raise Bad(f"the {what} does not read as CSV: {bad}")
    if len(rows) < 2: raise Bad(f"the {what} has no rows under its headings")
    for r in rows[1:]:   # a part must not go missing without a word
        if any("\n" in c.strip() or "\r" in c.strip() for c in r): raise Bad(f"the {what} has a line break inside a cell, or a quote that isn't closed, at {r[0][:40]!r}")
        if len(r) <= max(at.values()) or any(c.strip() for c in r[len(rows[0]):]): raise Bad(f"a row of the {what} doesn't fit its headings: {','.join(r)[:60]!r}")
    return rows, at

OURS = re.compile(r"(lcsc|jlc(pcb)?)( ?(part|#|no\.?|num(ber)?|pn|p/n|code|sku))*", re.I)      # a heading over the factory's own part numbers, one the cart filler reads the same way (jlc-cart, cart_fill.mjs)

def unnamed(rows, at, dnp):
    """The placed parts the BOM gives no factory part number for. The factory would choose those itself, and the owner would pay for a part nobody can vouch for."""
    col = [j for j, h in enumerate(rows[0]) if OURS.fullmatch(re.sub(r"\s+", " ", re.sub(r"[(\uff08][^)\uff09]*[)\uff09]", " ", h.replace("_", " "))).strip())]
    out = []
    for r in rows[1:]:
        refs = [d for d in re.split(r"[,;\s]+", r[at["Designator"]]) if d]; left = [d for d in refs if d not in dnp]
        if refs and not left: continue
        no = {r[j].strip().upper() for j in col if j < len(r) and r[j].strip()}
        if len(no) != 1 or not re.fullmatch(r"C[1-9]\d*", no.pop()): out += left or [r[at["Comment or part number"]].strip() or "a row with no name"]
    return out

def plain(rows):
    o = io.StringIO(newline=""); csv.writer(o, lineterminator="\n").writerows([c.strip() for c in r] for r in rows); return o.getvalue().encode()

def loads(b, name):
    """A program the factory's tool can load: a HEX whose every line adds up, or a BIN that is neither empty nor another kind of file."""
    if name.lower().endswith(".hex"):
        real = last = False      # any data that is not blank flash; the ending line
        for n, l in enumerate(b.decode("latin-1").split("\n"), 1):
            l = l.rstrip("\r")
            if not l: continue
            try: r = bytes.fromhex(l[1:]) if l[0] == ":" and re.fullmatch(r"[0-9A-Fa-f]+", l[1:]) else b""
            except ValueError: r = b""
            if len(r) < 5 or len(r) != r[0] + 5 or sum(r) % 256 or r[3] > 5 or last: raise Bad(f"the program {name} is not a whole HEX file: line {n} is wrong")
            last = r[3] == 1; real = real or r[3] == 0 and bool(r[4:-1].strip(b"\xff\0"))
        if not real or not last: raise Bad(f"the program {name} is not a whole HEX file: it has no data or no last line")
    elif not b.strip(b"\xff\0"): raise Bad(f"the program {name} is empty")
    elif b.startswith((b"\x7fELF", b"PK\3\4", b"UF2\n", b"\x1f\x8b", b"\x89PNG", b"\xff\xd8\xff", b"%PDF")) or not re.search(rb"[^\t\n\r -~]", b.removeprefix(b"\xef\xbb\xbf")): raise Bad(f"the program {name} is not a BIN: give the raw binary, or the HEX with its own ending")

def bundle(files, p, boards):
    """The zip for the factory's form: the program, the picture and what its engineer has to know."""
    loads(files["program"], p["file"]); pic = files["picture"]
    kind = "png" if pic[:8] == b"\x89PNG\r\n\x1a\n" else "jpg" if pic[:3] == b"\xff\xd8\xff" else ""
    if not kind: raise Bad("the picture of the board is not a PNG or JPG")
    said = [f"Please load the program {p['file']} into the chip on every assembled board ({boards} in all).", f"board.{kind} is a picture of the board.", "", *p["how"], "",
            "If you can't do this, or something is missing, please ask us before you make the boards."]
    return zipped({p["file"]: files["program"], f"board.{kind}": pic, "how-to-load.txt": "\r\n".join(said + [""]).encode()})

def zipped(got):
    z = io.BytesIO()
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        for n in sorted(got):
            e = zipfile.ZipInfo(n, (2000, 1, 1, 0, 0, 0)); e.compress_type = zipfile.ZIP_DEFLATED; e.external_attr = 0o100644 << 16
            zf.writestr(e, got[n])
    return z.getvalue()

def inside():
    """The box's end: a JSON line with the sizes and the dnp rows, then the files, on stdin; a JSON line, then the files written anew, on stdout."""
    i, o = sys.stdin.buffer, sys.stdout.buffer
    head = json.loads(i.readline()); files = {k: i.read(n) for k, n in head["sizes"]}; new = {}
    try:
        try: got = entries(zipfile.ZipFile(io.BytesIO(files["gerber"])))
        except (zipfile.BadZipFile, zipfile.LargeZipFile, NotImplementedError, EOFError, OSError, RuntimeError, ValueError, zlib.error): raise Bad("the gerber file is not a zip that opens") from None
        copper, line = layers(got); ref = r"designator|^ref"
        bom, at = table(files["bom"], "BOM", {"Designator": ref, "Comment or part number": r"comment|value|lcsc|jlc|part"})
        cpl, _ = table(files["cpl"], "CPL", {"Designator": ref, "Mid X": r"^((mid|center|pos)[ _-]*)?x\b|posx|^center-x", "Mid Y": r"^((mid|center|pos)[ _-]*)?y\b|posy|^center-y", "Layer": "layer|side", "Rotation": "^rot"})
        there = {d.strip() for r in bom[1:] if len(r) > at["Designator"] for d in re.split(r"[,;\s]+", r[at["Designator"]])}
        for d in ",".join(head["dnp"]).split(",") if head["dnp"] else ():
            if d not in there: raise Bad(f"option dnp: {d} is not in the BOM")
        no = unnamed(bom, at, set(",".join(head["dnp"]).split(","))) if head["new"] else []      # one packed before this was asked for can still be filled
        if no: raise Bad(f"the BOM has no factory part number for {', '.join(d[:12] for d in no[:12])}{f' and {len(no) - 12} more' if len(no) > 12 else ''}: put one number a row, like C25744, in a column headed LCSC Part #, or name the part in option dnp to leave it off the board")
        new = {"gerber": zipped(got), "bom": plain(bom), "cpl": plain(cpl)}
        if head.get("load"): new["program"] = bundle(files, *head["load"])
        out = {"layers": copper, "size": extent(got[line].decode("latin-1")) if line else None, "files": len(got), "bom": len(bom) - 1, "parts": len(cpl) - 1, "sizes": [len(b) for b in new.values()]}
    except Bad as x: out, new = {"bad": str(x)}, {}
    o.write(json.dumps(out).encode() + b"\n" + b"".join(new.values())); o.flush()

# ---- outside: the broker's end
def boxed_read(files, dnp=(), new=False, load=None):
    """(facts, the files written anew) from the reader in its box. load: (the option program, how many boards) when the two files for it are there too. What it answers is held to a shape too: it has read an agent's files."""
    import sandbox
    names, back = [*FILES, *(LOAD if load else ())], [*FILES, *(["program"] if load else [])]
    head = json.dumps({"sizes": [[k, len(files[k])] for k in names], "dnp": list(dnp), "new": new, "load": load}).encode() + b"\n"
    try: argv, env = sandbox.check_argv(f"exec python3 -I {shlex.quote(str(CORE / 'cartpack.py'))} inside")
    except OSError: raise Bad("the files can only be checked on a Hive whose sandbox works") from None
    top = 2 * MAX_FILES
    lim = ["prlimit", f"--as={2 ** 30}", f"--cpu={READ_S}", f"--fsize={top + 2 ** 16}", "--core=0", "--"]
    with tempfile.TemporaryFile() as i, tempfile.TemporaryFile() as o:
        i.write(head)
        for k in names: i.write(files[k])
        i.seek(0)
        try: r = subprocess.run([*(lim if shutil.which("prlimit") else []), *argv], stdin=i, stdout=o, stderr=subprocess.DEVNULL, env=env, cwd="/", timeout=READ_S + 5)
        except subprocess.TimeoutExpired: raise Bad("checking the files took too long") from None
        o.seek(0); line, body = o.readline(2 ** 16), o.read(top + 1)
    try: f = json.loads(line)
    except ValueError: raise Bad(f"the files could not be checked (rc {r.returncode})") from None
    if isinstance(f, dict) and isinstance(f.get("bad"), str): raise Bad(re.sub(r"[^ -~]", "?", f["bad"])[:300])
    num = lambda v, n: type(v) is int and 1 <= v <= n
    ok = (r.returncode == 0 and isinstance(f, dict) and all(num(f.get(k), n) for k, n in (("layers", 32), ("files", MAX_ENTRIES), ("bom", 5000), ("parts", 5000)))
          and (f.get("size") is None or (isinstance(f["size"], list) and len(f["size"]) == 2 and all(type(v) in (int, float) and 1 <= v <= 1000 for v in f["size"])))
          and isinstance(f.get("sizes"), list) and len(f["sizes"]) == len(back) and all(num(v, top) for v in f["sizes"]) and sum(f["sizes"]) == len(body) <= top and body[:4] == b"PK\3\4")
    if not ok: raise Bad("the files could not be checked")
    new, at = {}, 0
    for k, n in zip(back, f["sizes"]): new[k] = body[at:at + n]; at += n
    if load and new["program"][:4] != b"PK\3\4": raise Bad("the files could not be checked")
    return {k: f[k] for k in ("layers", "size", "files", "bom", "parts")}, new

def maker(oid):
    """Who made the card, from the ledger outside: its `agent` field and later movers don't count."""
    try: lines = LEDGER.read_text(errors="replace").splitlines()
    except OSError: lines = []
    for l in lines:
        try: e = json.loads(l)
        except ValueError: continue
        if isinstance(e, dict) and e.get("id") == oid: return str(e.get("by") or "")

def stands_for(name, who):
    """Whether name is `who`, or the agent that took its place when its chat got too long (the starter's "heirs", which no box can write). A successor that
    couldn't take the old card down made a second one, and the owner had two orders for the same boards (goal-to-board, run 7)."""
    if not name or not who: return False
    if name == who: return True
    try: heirs = json.loads((STATE / "starter.json").read_text()).get("heirs")
    except (OSError, ValueError, AttributeError): return False
    seen = set()
    while isinstance(heirs, dict) and isinstance(who, str) and who in heirs and who not in seen:
        seen.add(who); who = heirs[who]
        if who == name: return True
    return False

def card_of(oid):
    """The card as the Orders page has it (state, shop, over: it also ends by itself after some days), or {}: the buy module's own rules, not a copy of them."""
    try: r = subprocess.run([sys.executable, "-I", str(HOME / "modules" / "buy" / "order.py"), "show", oid], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, cwd=str(HOME))
    except (OSError, subprocess.TimeoutExpired): return {}
    try: c = json.loads(r.stdout)
    except ValueError: return {}
    return c if isinstance(c, dict) and c.get("id") == oid else {}

def waits(c): return c.get("state") == "waiting" and not c.get("over")

def packed_by(ref):
    """The maker of a packed order that `ref` can mean (`hive order` takes a part of an id too), or None. Nobody but them, or their successor, moves a card with a package on it."""
    for d in (CARTS.iterdir() if CARTS.is_dir() and len(ref) >= 4 else ()):
        if (d / "pack").is_dir() and (d.name.startswith(ref) or d.name.endswith(ref)): return maker(d.name)

def kept(k): return PROGRAM if k == "program" else FILES[k]

def sha_of(opts, files):
    """One hash for the options and the files together: what the owner's press names."""
    h = hashlib.sha256(json.dumps(opts, sort_keys=True).encode() + b"\n")
    for k in files: h.update(f"{k} {len(files[k])} {hashlib.sha256(files[k]).hexdigest()}\n".encode())
    return h.hexdigest()

def hold(oid):
    """The order's own lock, or None while a cart run has it. Close the handle to let go."""
    d = CARTS / oid; CARTS.mkdir(mode=0o700, parents=True, exist_ok=True); os.chmod(CARTS, 0o700); d.mkdir(mode=0o700, exist_ok=True)
    f = open(d / "lock", "a")
    try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB); return f
    except OSError: f.close(); return None

def clear(oid):
    """Drop an order's package and the press that named it. The caller has the lock."""
    (CARTS / oid / "press.json").unlink(missing_ok=True)
    for d in ("pack", "pack.new", "pack.old"):
        if (CARTS / oid / d).exists(): shutil.rmtree(CARTS / oid / d)

def tidy(keep):
    """Packages of orders that no longer wait go; returns the makers of the others."""
    left = []
    for d in (sorted(CARTS.iterdir()) if CARTS.is_dir() else ()):
        if d.name == keep or not (d / "pack").is_dir(): continue
        c = card_of(d.name); f = hold(d.name) if c and not waits(c) else None
        if not f: left.append(maker(d.name)); continue
        with f: clear(d.name)
    return left

def design(path):
    """One hash for the design an order's files were made from: the board file, and for a KiCad board the schematics beside it, where a part is swapped too. "" when it can't
    be read. An agent can write there, so: only in the folders every box shares, wherever its links lead, only plain files, and nothing but the hash comes back."""
    h, room = hashlib.sha256(), MAX_DESIGN
    try:
        p = (HOME / path).resolve(strict=True)
        if not any(p.is_relative_to((HOME / d).resolve()) for d in DESIGNS): return ""
        for f in [p, *(sorted(p.parent.glob("*.kicad_sch"))[:100] if p.suffix == ".kicad_pcb" else ())]:
            with open(os.open(f, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC), "rb") as o:
                if not stat.S_ISREG(os.fstat(o.fileno()).st_mode): return ""
                b = o.read(room + 1); room -= len(b)
            if room < 0: return ""
            h.update(f"{f.name!r} {hashlib.sha256(b).hexdigest()}\n".encode())
    except (OSError, ValueError, TypeError, RuntimeError): return ""
    return h.hexdigest()

def older(p):
    """Is this package (pack.json) from before the design was last changed? "changed", "gone" when there is no design to compare it with, or ""."""
    b = p.get("board"); b = b if isinstance(b, dict) else {}; now = design(b["path"]) if isinstance(b.get("path"), str) else ""
    return "" if now and now == b.get("sha") else "changed" if now else "gone"

def pack(name, oid, opts, files, board=None):
    """Check and keep one package. Returns pack.json's content; Bad with the reason otherwise."""
    if not on(): raise Bad("filling the cart is off on this Hive (config.json \"cart-fill\"); link the shop's page on the card instead")
    if not isinstance(oid, str) or not re.fullmatch(CARD, oid): raise Bad("give the order's whole id, ord_...")
    if set(files) not in (set(FILES), {*FILES, *LOAD}): raise Bad("a package is three files, the gerber zip, the BOM and the CPL, and two more with a program: --program and --picture")
    if sum(map(len, files.values())) > MAX_FILES: raise Bad(f"the files are over {MAX_FILES >> 20} MB together")
    opts = options(opts); listed(opts["desc"]); load = "program" in files
    made = design(board) if isinstance(board, str) and board else ""
    if not made: raise Bad(f"--board has to be the board file these were made from (the .kicad_pcb), in {', '.join(DESIGNS)}. With no such file, give the gerber zip there")
    if load and not opts.get("program"): raise Bad(f"there is a --program, and the option program says there is none: {OPTIONS['program'][1]}")
    if not load and opts.get("program"): raise Bad("the option program names a program: send it along, with --program FILE and --picture PNG or JPG of the board")
    def mine():
        if not stands_for(name, maker(oid)): raise Bad(f"{oid} isn't a card you made")
        c = card_of(oid)
        if not waits(c): raise Bad(f"{oid} isn't waiting for the owner (it is {c.get('state_words') or 'unknown'}); move it to waiting first")
        if not re.search(r"\bjlc", str(c.get("shop")), re.I): raise Bad(f"{oid} isn't a JLCPCB order")
    mine(); card = card_of(oid); told(opts, card); unpriced(card); linked(opts, name, oid)
    if not _readers.acquire(timeout=2 * READ_S): raise Bad("other packages are being checked; try again in a minute")
    try: facts, files = boxed_read(files, opts.get("dnp", ()), new=True, load=(opts["program"], opts["pcbaQty"]) if load else None)
    finally: _readers.release()
    with _lock:
        left = tidy(oid)
        if sum(stands_for(name, m) for m in left) >= MAX_MINE or len(left) >= MAX_PACKS: raise Bad(f"{len(left)} packages already wait for the owner; close an order first")
        lock = hold(oid)
        if not lock: raise Bad("its cart is being filled now; pack it again when that ends")
        with lock:
            mine()                                     # the check took a while
            if design(board) != made: raise Bad("the board changed while its files were being checked: export them again, then pack")
            d = CARTS / oid; new, now, old = d / "pack.new", d / "pack", d / "pack.old"
            for x in (new, old):
                if x.exists(): shutil.rmtree(x)
            p = {"id": oid, "by": maker(oid), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "sha": sha_of(opts, files), "options": opts, "board": {"path": board, "sha": made},
                 "facts": {**facts, "bytes": {k: len(b) for k, b in files.items()}}}
            new.mkdir(mode=0o700)                      # written whole beside the last one, so a full disk loses neither
            for k, b in files.items(): (new / kept(k)).write_bytes(b)
            (new / "pack.json").write_text(json.dumps(p, indent=1, ensure_ascii=False))
            (d / "press.json").unlink(missing_ok=True)
            if now.exists(): now.rename(old)
            new.rename(now)
            if old.exists(): shutil.rmtree(old)
    return p

def read(oid, sha):
    """The package as (options, {name: bytes}), read once and hashed: None unless it is the one `sha` names. The caller has the lock and uses these bytes, not the files again."""
    d = CARTS / oid / "pack"
    try:
        opts = options(json.loads((d / "pack.json").read_text())["options"]); files = {k: (d / kept(k)).read_bytes() for k in (*FILES, *(["program"] if opts.get("program") else []))}
    except (OSError, ValueError, KeyError, TypeError, Bad): return None
    return (opts, files) if sha_of(opts, files) == sha else None

if __name__ == "__main__" and sys.argv[1:] == ["inside"]: inside()
