"""Does the page put the organisation somewhere other than the row does? Two organisations can share a name: a list of Ontario credit unions got the officer of a Kansas one, and the page said Kansas in plain words."""
import re, unicodedata
from . import people

_US = "Alabama AL Ala|Alaska AK|Arizona AZ Ariz|Arkansas AR Ark|California CA Calif|Colorado CO Colo|Connecticut CT Conn|Delaware DE Del|Florida FL Fla|Georgia GA Ga|Hawaii HI|Idaho ID|Illinois IL Ill|Indiana IN Ind|Iowa IA|Kansas KS Kan|Kentucky KY Ky|Louisiana LA La|Maine ME|Maryland MD Md|Massachusetts MA Mass|Michigan MI Mich|Minnesota MN Minn|Mississippi MS Miss|Missouri MO Mo|Montana MT Mont|Nebraska NE Neb|Nevada NV Nev|New Hampshire NH N.H|New Jersey NJ N.J|New Mexico NM N.M|New York NY N.Y|North Carolina NC N.C|North Dakota ND N.D|Ohio OH|Oklahoma OK Okla|Oregon OR Ore|Pennsylvania PA Pa|Rhode Island RI R.I|South Carolina SC S.C|South Dakota SD S.D|Tennessee TN Tenn|Texas TX|Utah UT|Vermont VT Vt|Virginia VA Va|Washington WA Wash|West Virginia WV W.Va|Wisconsin WI Wis|Wyoming WY Wyo|District of Columbia DC D.C"
_CA = "Ontario ON Ont|Quebec QC Que|Québec QC P.Q|British Columbia BC B.C|Alberta AB Alta|Manitoba MB Man|Saskatchewan SK Sask|Nova Scotia NS N.S|New Brunswick NB N.B|Newfoundland and Labrador NL N.L|Newfoundland NL Nfld|Prince Edward Island PE P.E.I|Yukon YT|Northwest Territories NT N.W.T|Nunavut NU"


def _table(s):
    """{a way the state is written: its code}, and the full names alone."""
    words, names = {}, {}
    for entry in s.split("|"):
        name, code, abbr = re.fullmatch(r"(.+?) ([A-Z]{2})(?: (\S+))?", entry).groups()
        names[name] = words[name] = words[code] = code
        if abbr: words[abbr] = code
    return words, names


_us, _us_names = _table(_US)
_ca, _ca_names = _table(_CA)
WORDS = {**_us, **_ca}
NAMES = {**_us_names, **_ca_names}
CODE_NAME = {c: n for n, c in reversed(list(NAMES.items()))}
_CANADA, _USA = frozenset(_ca.values()), frozenset(_us.values())
COUNTRIES = {"canada": _CANADA, "united states": _USA, "united states of america": _USA, "usa": _USA, "us": _USA, "u.s.": _USA, "u.s.a.": _USA}
COLUMNS = ("state", "province", "state_province", "province_state", "state/province", "province/state", "region", "location", "country")

_alt = lambda ws: "|".join(re.escape(w) for w in sorted(ws, key=len, reverse=True))
_CITY = r"(?:[^\W\d_][\w'’.-]*(?: |-)){0,3}[^\W\d_][\w'’.-]*"
# "Lenexa, Kansas", or a state's full name alone. Washington alone may be the capital, and "Kansas City" isn't Kansas.
_SPOT = rf"(?:(?P<city>{_CITY}), ?(?P<st>{_alt(WORDS)}|Canada)|(?P<alone>{_alt(n for n in NAMES if n != 'Washington')}))(?!\w)(?! [A-Z])"
_BASED = r"(?:headquartered|based|located)(?: in| out of| at)?(?: the)?(?: city of)?"
_LEGAL = r"(?:,? (?:inc|ltd|llc|corp|corporation|limited|co)\b\.?)?"
# What may stand between the name and "based in". A partner's or parent's place isn't the organisation's.
_GAP = r"(?: ?\([^()\n]{1,40}\))?,?(?: (?:which|that))?(?: (?:is|are))?(?: an? (?:(?!(?:owned|subsidiary|division|supplier|partner|customer|client|unit|part)\b)[a-z][a-z'’-]*,? ){1,10}| )"


def _plain(s):
    """The text without accents, letter for letter, so places in it stay where they were."""
    return "".join(unicodedata.normalize("NFKD", c)[0] if ord(c) > 127 else c for c in s or "").replace("\u00a0", " ").replace("’", "'")


def row_places(row):
    """The state and province codes the row's place columns name; empty when none can be read."""
    low = {str(k).lower().strip().replace(" ", "_"): v for k, v in row.items() if k}
    states, countries = set(), set()
    for col in COLUMNS:
        for part in re.split(r"[,;/&()|]| and ", str(low.get(col) or "")):
            part = " ".join(part.split())
            if not part: continue
            if col == "country" and part.upper() == "CA": countries |= _CANADA; continue
            code = next((c for w, c in WORDS.items() if _plain(w).lower() == _plain(part).lower().rstrip(".")), None)
            if code: states.add(code)
            else: countries |= COUNTRIES.get(part.lower(), frozenset())
    return states or countries


def org_places(text, org):
    """[(codes, the words)] for each place the text says the organisation itself is based in."""
    words = re.findall(r"[^\W_]+", people._LEGAL_FORM.sub("", people.fold(people.org_core(org))))
    if not words: return []
    name = rf"(?<!\w)(?i:{'[^A-Za-z0-9]{1,3}'.join(re.escape(w) for w in words)}{_LEGAL})(?!\w)"
    flat, out = _plain(text), []
    for pat in (rf"{name}{_GAP}(?i:{_BASED}) {_SPOT}", rf"(?i:{_BASED}) {_SPOT}(?:, (?:Canada|USA|U\.S\.))?,? {name}", rf"{_SPOT}-based {name}"):
        for m in re.finditer(pat, flat):
            st = m.group("st") or m.group("alone")
            codes = _CANADA if st == "Canada" else {WORDS[st]}
            out.append((codes, " ".join(m.group(0).split())))
    return out


def place_note(row, org, text):
    """verify's note when every place the page gives the organisation is outside the row's state, province or country, or ''."""
    want = row_places(row)
    if not (want and org and text): return ""
    found = org_places(text, org)
    if not found or any(want & set(codes) for codes, _ in found): return ""
    said = ", ".join(sorted(CODE_NAME[c] for c in want)) if len(want) < 5 else "Canada" if want == _CANADA else "the United States"
    return f"the row says {said}, and the page says \"{found[0][1][:160]}\": this may be another organisation with the same name"
