"""Names and roles on a page, and whether a page really backs a claim about someone. Pattern matching: it finds candidates and checks words on a page, and doesn't pretend to understand them."""
import collections, itertools
import re
import unicodedata
from .extract import fold, fold_at, registrable, domain_of, url_date, local_day, doc_date, catalog_date, old_document

ROLE = r"(?:(?:Senior |Associate |Assistant |Deputy |Interim |Acting |Executive |Founding |Vice |Co-?)*(?:President|Vice President|Vice Chancellor|Chancellor|Provost|Dean|Director|Chief [A-Z][a-z]+(?: [A-Z][a-z]+)* Officer|C[EOTFI]O|Chair(?:person|woman|man)?|Professor|Head|Manager|Coordinator|Superintendent|Founder|Partner|Principal|Lead|Secretary|Commissioner|Faculty|Instructor|Lecturer|Fellow|Officer|Editor|Researcher|Scientist|Engineer|Advisor|Adviser|Chief of Staff|General Counsel|Special Assistant|Comptroller|Controller|Registrar|Treasurer|Ombuds(?:person|man)?))"
_ROLE_RE = re.compile(r"\b" + ROLE + r"\b", re.I)
IROLE = f"(?i:{ROLE})"
_W = r"[A-ZÀ-Þ][\w'’-]+"
_SP = r"[ \u00a0]{1,2}(?![ \t\u00a0])"  # a name stays on one line (across lines it's a menu) and in one cell: a tab or 3 spaces is a PDF column gap, "Connection      Alex Doe"
_GAP = re.compile(r"\t+|[ \u00a0]{3,}")
_PARTICLE = r"(?:de|del|della|di|du|la|le|van|von|der|den|ter|bin|ibn|al|el|da|dos|das)"  # Alex de la Roe
NAME = rf"{_W}(?:{_SP}[A-Z]\.)*(?:{_SP}(?:{_PARTICLE}{_SP})*{_W}){{1,2}}"
_CAP_PARTICLE = r"(?:De|Del|Della|Di|Du|La|Le|Van|Von|Der|Den|Da|Dos|Das)"
LINE_NAME = NAME.replace(r"[A-Z]\.", r"[A-Z]\.?", 1).replace(f"(?:{_PARTICLE}{_SP})*", f"(?:(?:{_PARTICLE}|{_CAP_PARTICLE}){_SP})*")  # a capitalised particle too, on a line that is only a name: STC's contact block "Alex Doe"; a line or cell that is only a name may drop the initial's dot, "Sam Q Roe" (South Texas's chart); in prose "Plan B Funding" would pass
SUFFIX = r"(?:,?\s+(?:Jr\.?|Sr\.?|II|III|IV|Ph\.?\s?D\.?|Ed\.?\s?D\.?|M\.?D\.?|J\.?D\.?|MBA|M\.?S\.?|B\.?Eng\.?|M\.?Eng\.?|P\.?\s?Eng\.?|BASc|MASc|B\.?Sc\.?|M\.?Sc\.?|DBA|Esq\.?|M\.A\.|MA|M\.?Ed\.?|M\.?P\.?A\.?|MSW|Ed\.?S\.?|CPA|CMA|CFA|PMP|MPH|MFA|MSN|RN|LCSW|PHR|SPHR|SHRM-SCP|GCDF)(?!\w))*"  # whole words only: "MSEE" lost its "MS". CMA: "Alex Doe, MBA, CMA" over his post (Moraine Valley)
HONOR = r"(?:(?:Dr|Prof|Mr|Ms|Mrs|Mx)\.?\s+)?"
NOT_NAME = set("""has officially stepped steps expect compensation analysis by blvd boulevard ave avenue road rd drive highway parkway suite log copy position profile vertically integrated projects effectiveness governor senator congressman representative act acts report reports offices hub directory services resources contact contacts apply news events calendar careers staff faculty students alumni tech university college community center centre office department school institute program programs campus board foundation technology artificial intelligence data science workforce president vice dean director chief associate assistant executive senior interim the news read more contact student students services academic affairs human resources learn click home about our staff faculty new state national american united north south east west county city district education learning development innovation career careers business engineering computer health online division professional continuing leadership team trustees chancellor provost professor manager coordinator chair head email phone view all meet his her their this that these those when where with from for and page press release media event events research strategic planning economic public relations information systems digital cyber security machine ai it us january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday he she we they you read share follow privacy policy site map search menu working title property management job jobs salary posting vacancy vacancies opening openings breakfast club summit webinar webinars technical pathway pathways academy academies initiative initiatives partnerships solutions lab labs designer librarian librarians sciences trades skills service aid nursing room rooms auditorium criminal therapy assisting recruit officer officers counsel excellence access equitable success audit internal institutional advancement organizational chart police lieutenant technologies assist request info my salon grooming""".split())
_LINE_ROLE = re.compile(rf"^(?:the\s+)?(?:(?:program|project|center|centre|department|unit|division|regional|operations|office|workforce|career|academic|student|campus|site|general)[ \t]+){{0,2}}(?:{ROLE.replace('Vice |', 'Vice[ -]|')})\b", re.I)   # "Vice-President for" too, on a line of its own


# Office and abstract nouns that head a label ("Property Management", "Grants Administration"). Shape rule: a label whose every word is one of these, or ends like an abstract noun, is a heading. Nothing here is a common given name or surname.
_COMMON = set("""administrative units recent posts property management grants grant administration accounting finance financial payroll procurement purchasing facilities operations planning compliance records admissions registrar marketing communications recruiting recruitment hiring employment benefits policy policies safety risk legal audit budget budgets assets inventory transportation parking housing dining library libraries athletics counseling advising tutoring outreach engagement partnerships partnership commercialization licensing patents patent transfer entrepreneurship ventures venture incubator accelerator sponsored programs project projects intellectual rights general main front desk senior junior full part time remote staff positions application applications requirements qualifications responsibilities description summary overview details location department division unit sector industry sciences studies arts humanities""".split())
_LETTER_LABEL = set("""plan phase title section option part level type tier class grade unit building room lot area zone wing gate hall suite floor exhibit appendix schedule form model series vitamin team group fund funds funding services support project projects program programs office center centre lab labs street avenue road hall""".split())  # words that come before or after a lone letter in a label, not a name
_ABSTRACT = re.compile(r"(?:ment|tion|sion|ness|ship|ance|ence|ity|ics|ings?)s?$", re.I)


def _heading_like(toks):
    low = [t.lower() for t in toks]
    return all(t in _COMMON or (len(t) > 6 and _ABSTRACT.search(t)) for t in low)


def plausible_name(n):
    toks = [t.strip(".,'’") for t in n.split()]
    if not 2 <= len(toks) <= 4 or len(n) > 45: return False
    if _heading_like(toks): return False
    if any(len(t) == 1 and t.isupper() for t in n.split()[1:-1]) and (toks[0].lower() in _LETTER_LABEL or toks[-1].lower() in _COMMON or toks[-1].lower() in _LETTER_LABEL or (len(toks[-1]) > 6 and _ABSTRACT.search(toks[-1]))):
        return False  # a dotless initial, as a chart prints "Alex Q Doe", but "Plan B Funding", "Title V Grant", "Building C Services" are labels
    if any(t.lower() in NOT_NAME for t in toks) or n.rstrip().endswith("-"): return False  # "Alex Doe-": a PDF cell cut the name
    # BizTUCSON: capitals in the middle of a word make a brand. McDonald, DeShawn and O'Brien have just one.
    if any(re.search(r"[a-z].*[A-Z].*[A-Z]", part) for t in toks for part in re.split(r"[-'’]", t)): return False
    # CARES Act, NOVA Offices: one shouted word among ordinary ones is a label, not a name.
    shouted = [t for t in toks if len(t) > 2 and t.isupper()]
    if shouted and len(shouted) < sum(len(t) > 1 for t in toks): return False
    return sum(len(t) > 1 for t in toks) >= 2


def clean_name(n):
    n = re.sub(r"^(?:(?:Join|Meet|Welcome|Contact|Email|Call|Ask|Thank|Thanks|Congratulations|Congratulate|Featuring|Hear from|With|By|Via)\s+)+(?=[A-Z])", "", n.strip())  # "Join Alex Doe, Career Services Director, for ..."
    n = re.sub(r"^(?:Dr|Prof|Mr|Ms|Mrs|Mx)\.?\s+", "", n)
    n = re.sub(SUFFIX + "$", "", n).strip(" ,")
    return n.title() if n.isupper() else n  # BRIAN BARNETT, as some directories print it


HR_CODE = re.compile(r"[\s,(]+(?=[A-Z0-9]*(?:\d[A-Z]*){5})(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,12}\)?\s*$")  # an org chart's position code after the title: "Dean Business & Workforce Development 297FA059" (Germanna)


def drop_code(t):
    """A title without the HR position code an org chart prints after it."""
    return HR_CODE.sub("", t or "") if t else t


PHONE_TAIL = re.compile(r",?\s*\(?\d{3}\)?[ .-]?\d{3}[ .-]\d{4}(?:\s*(?:x|ext\.?)\s*\d+)?$")
def drop_phone(t):
    """A title without the phone cell a directory prints beside the post: "Interim Director, Workforce Development & Strategic Initiatives, 937-512-2220"."""
    return PHONE_TAIL.sub("", t or "").strip(" ,") if t else t


def clean_title(t):
    t = drop_code(t.split("\n")[0])
    # Where the post ends ("Special Assistant to the President" goes on past its "to"): "CEO of Nexeon, said:", "..., Dr Alex Doe, CTO" (the next person), "CEO, spearheads the ...".
    t = re.split(r"(?<![A-Z])(?<!Assist)(?<!Asst)(?<!Assoc)(?<!Exec)(?<!Coord)(?<!Dept)(?<!aka)[.;:|•]\s|\s[–—-]\s|(?<!Associates)(?<!Associate)(?<!Bachelors)(?<!Bachelor)(?<!Masters)(?<!Master)\sin\s|\s(?:said|says|who|and has|has|is|was|will|at|on)\s|(?<![Aa]ssistant)\sto\s|[\"“”(]|,\s+(?:sees|see|feels|believes|notes|adds|hopes|expects|thinks|wants|plans|looks|knows|argues|stresses)\b|,?\s(?:said|says|added|explained)\b|,\s+(?:Dr|Prof|Mr|Ms|Mrs)\.?\s|,\s+[a-z]+s\s+(?:the|a|an|its)\b|,\s+the\s+[a-z]|,\s+(?:where|which|whose|when)\b|\suntil\s|\sand\s+(?:highly|widely|also|one)\b", t)[0].strip(" ,.")
    t = re.sub(r"\b((?:co-?)?founder)\s+of\s+[a-z][a-z -]*(?:,.*)?$", r"\1", t, flags=re.I)  # "co-founder of advanced materials supplier"
    t = re.sub(r"\s+\S+@\S+.*$", "", t)  # "Interim Director jdoe@example.com": the email is no part of the post
    t = drop_phone(t)
    t = re.sub(r"(?<=[a-z])\s+(?:Ph\.?D|M\.?B\.?A|Ed\.?D|M\.?Ed|MPA|MPH|MSW|MFA|DBA|JD)\.?$", "", t)  # a degree glued on by a catalog's next line: "Interim Vice President for Lifelong Learning and Workforce Development PhD" (MWCC, twice in a review)
    if len(t) > 160: t = t[:160].rsplit(" ", 1)[0].strip(" ,")  # whole words only: a cut "Inno" read as another employer. 160, not 110: UF's "Associate Vice President for ... and Executive Director of the Career Connections Center" is 120 (a review cut it at "the Career")
    return t


# The title sits in a lookahead: a match takes only the name, so the 150-character tail can't swallow the next "Sam Roe, director ..." in the same paragraph. 150, not 90: at 90 "Alex Doe, ACCS deputy chancellor of workforce and economic development and executive director of the Alabama Training Network, said" was cut at "Netw", check() couldn't seat it, and one run dropped him from the story that held his AI quote; clean_title still ends the post at ", said" and at 160.
_PATS = [
    # An org named between the name and a lowercase post is dropped: "Alex Doe, Palm Beach State College dean of workforce education and development," (a PBSC news story).
    re.compile(rf"(?P<name>{HONOR}{NAME}){SUFFIX}\s*(?:,|\s[–—|-]\s)\s*(?:the\s+|an?\s+|[A-Z][\w&.-]*['’]s\s+|(?:[A-Z][\w&.'’-]*\s+){{0,5}}(?:College|University|Institute)\s+(?=[a-z]))?(?=(?P<title>(?:[A-Z][\w&'-]*\s+|of\s+|for\s+|and\s+){{0,3}}{IROLE}\b[^\n]{{0,150}}))"),
    # The comma after a degree is allowed: "Alex Doe, Ph.D., serves as the ... Vice Chancellor" (Alamo).
    re.compile(rf"(?P<name>{HONOR}{NAME}){SUFFIX},?\s+(?:is|was|serves as|served as|has been named|was named|was appointed|has been appointed|became|joined as)\s+(?:the\s+|an?\s+|as\s+)*(?:new\s+)?(?=(?P<title>(?:[A-Z][\w&'-]*\s+|of\s+|for\s+|and\s+){{0,3}}{IROLE}\b[^\n]{{0,150}}))"),
    re.compile(rf"(?<![A-Za-z] )(?P<title>{ROLE}(?:{_SP}(?:of|for){_SP}[A-Z][\w&'-]*(?:{_SP}(?:and{_SP})?[A-Z][\w&'-]*){{0,4}})?){_SP}(?P<name>(?:Dr\.\s+)?{NAME})\b(?!\s+(?:of|for)\b)"),
]


_LAST_FIRST = re.compile(r"([A-Z][\w'’]+(?:-[A-Z][\w'’]+)?),\s+((?:[A-Z][a-z][\w'’-]*|[A-Z]\.)(?:\s+(?:[A-Z]\.?|[A-Z][a-z][\w'’-]*))?)")  # "Doe, Jane", "Doe-Roe, Ann M", "Lee, J. R."


_PRONOUN_WORD = r"(?:she|her|hers|he|him|his|they|them|their|theirs|ze|zir|zirs|xe|xem|xyr|any|all)"
# A profile card's pronouns line between the name and the post: "Pronouns:" / "He/Him/His" (WMU's /directory/ profiles). A label, not a post or another person.
_PRONOUN_LINE = re.compile(rf"\s*(?:pronouns?\s*:?\s*)?\(?{_PRONOUN_WORD}(?:\s*/\s*{_PRONOUN_WORD})+\)?\s*|\s*pronouns?\s*:?\s*", re.I)
_STACKED_LAST_FIRST = re.compile(r"([A-Z][\w'’]+(?:[ -][A-Z][\w'’]+)?),\s+([A-Z][a-z][\w'’-]*(?:\s+(?:[A-Z]\.?|[A-Z][a-z][\w'’-]*))?)")  # a line that is only "Example Smith, Jane L": a two-word surname is fine on a line of its own
_STAFF_HEAD = re.compile(r"(?:Meet\s+(?:the|our)\s+)?([A-Z][\w&',. -]{2,60}?)\s+(?:Staff|Team|Staff Directory)")
_UNIT_LINE = re.compile(r"(?:[A-Z][\w&'.-]*\s+){1,5}(?:Center|Centre|Studio|Services|Office|Department|Division|Hub)")
_BARE_RANK = re.compile(r"(?:(?:Senior|Executive|Interim|Acting|Managing)\s+)*(?:Director|Dean|Vice President|Vice Chancellor|Head)")  # a heading line that names a unit: "MDC WORKS Career Studio", "Career Development Center"
_WRAP_TAIL = re.compile(r"([A-Z][\w&'’-]*(?:\s+(?:of\s+|for\s+|and\s+|&\s+)?[A-Z][\w&'’-]*){0,2}),\s")  # the start of a line that ends a wrapped post: "Development, Henry M. Example College"
# What shows that a long post was cut at the line's end: it stops on a joining word, or the next line opens with one or with the noun its last words wait for ("... and Workforce" / "Development, ..."). Without one of these the next line is its own: a campus and room ("Columbia Campus, Example Hall 107"), a degree ("MBA, Example University"), the department again ("Workforce Development, College & Career Pathways"). Of 493 joins over 23,611 saved pages five were real cuts, and all five show it.
_CUT_POST = re.compile(r"(?:\b(?:of|for|and|the)|&)$", re.I)
_CUT_NOUN = re.compile(r"(?:Development|Programs?|Affairs|Services|Initiatives|Partnerships|Operations|Engagement|Relations|Advancement|Management)\b")


def _cut_mid_phrase(post, tail):
    """True when `tail`, the words opening the line under `post`, finish it."""
    if _CUT_POST.search(post) or re.match(r"(?:And|Of|For)\s", tail): return True
    if fold(tail) in fold(post) and (" " in tail or fold(post).endswith(fold(tail))): return False  # the unit's name again; one word may stand earlier in the post ("Correctional Education Programs, ... Prison Education" / "Programs, ...")
    return bool(_CUT_NOUN.match(tail) or tail.startswith("Technology") and re.search(r"\b(?:Information|Instructional|Educational)$", post))


_TOWN_LINE = re.compile(r"[A-Z][\w.'’ -]{1,40},\s*(?:A[BKLRZ]|BC|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ABDEINOST]|N[BCDEHJLMSTVY]|O[HKNR]|P[AER]|QC|RI|S[CDK]|T[NX]|UT|V[AT]|W[AIVY]|YT)\.?(?:\s+[A-Z\d][\w -]{3,9})?")  # a contact card's town: "Allentown, PA", "Allentown, PA. 18101"
_ORGISH = re.compile(r"\b(?:University|College|Institute|School|Academy|Inc|LLC|Ltd|Corporation|Company|Foundation|Department|Office|Center|Centre|Services|Division)\b")
_CONTACT = re.compile(r"@|\bemail\b|\[email|^\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}$", re.I)


def _broken_post(post, under):
    """A post the page breaks over several lines, each but the last ending on a joining word: "Vice-President for" / "Academic Affairs &" / "Workforce Development" (Western Piedmont's administration page). The post as printed when it doesn't end that way, or when what is under it can't be the rest of it: a line in small letters, a table's row, another post, a contact, the next person."""
    got = post
    for l in under:
        l = l.strip()
        if not _CUT_POST.search(got): break
        if not l[:1].isupper() or _GAP.search(l) or len(l) > 60 or _LINE_ROLE.match(l) or _CONTACT.search(l) or l.endswith((".", ":", "?", "!")): return post
        if _cell_name(l)[0]: return post   # the next person
        got += " " + l
    return post if _CUT_POST.search(got) else got


def _unbroken(text):
    """The page's text with each post _broken_post can put together on one line, for the check to read as people_in read it."""
    lines = text.split("\n")
    for i, l in enumerate(lines):
        if not (_CUT_POST.search(l.strip()) and _LINE_ROLE.match(l.strip())): continue
        at = [j for j in range(i + 1, min(i + 12, len(lines))) if lines[j].strip()][:3]
        got = post = l.strip()
        whole = _broken_post(post, [lines[j] for j in at])
        for j in at:
            if got == whole: break
            got += " " + lines[j].strip(); lines[j] = ""
        lines[i] = whole
    return "\n".join(lines)


# A directory that prints the post short: "Alex Q. Doe" / "Dir, Workforce Quality & Dev", "VP Inst & Stu Svcs" (Houston CC's profile listing). Only a capitalised short rank opening a line, before a comma, a capital or the line's end, is spelled out; "dir" in prose stays.
_SHORT_RANK = re.compile(r"^([ \t\u00a0]*)((?:(?:Sr|Exec|Assoc|Asst|Interim|Senior|Executive|Associate|Assistant)\.?[ \t]+)*)(Dir|AVP|SVP|EVP|VP)\b\.?(?=,|[ \t]+[A-Z&]|[ \t]*$)")
_SHORT_WORD = {"sr": "Senior", "exec": "Executive", "assoc": "Associate", "asst": "Assistant", "dir": "Director", "avp": "Associate Vice President", "svp": "Senior Vice President", "evp": "Executive Vice President", "vp": "Vice President"}


def _rank_long(l):
    """A line whose post opens on a short rank, with the rank spelled out: "Dir, Workforce Quality & Dev" is "Director, Workforce Quality & Dev"."""
    m = _SHORT_RANK.match(l)
    if not m: return l
    pre = " ".join(_SHORT_WORD.get(w.rstrip(".").lower(), w) for w in m.group(2).split())
    return m.group(1) + (pre + " " if pre else "") + _SHORT_WORD[m.group(3).lower()] + l[m.end():]


def _unit_cell(l):
    """A line that is only a unit's name ("Workforce", "Career Services"): short words, no post, no person."""
    return len(l) <= 60 and re.match(r"[A-Z][A-Za-z&' -]+$", l) is not None and not _LINE_ROLE.match(l) and not _STACKED_LAST_FIRST.fullmatch(l) and not _cell_name(l)[0]


def _cell_name(cell, flip=False):
    """(name, interim) when a table cell is just a person: "Sam Roe, Interim", "Dr. Alex Doe,". ("", False) otherwise.
    flip: the cell sits in a staff list's name column, where "Roe, Sam" is Sam Roe (Palm Beach State)."""
    if flip and (m := _LAST_FIRST.fullmatch(cell.strip())) and m.group(2).lower() != "interim" and not re.fullmatch(SUFFIX, ", " + m.group(2)): cell = m.group(2) + " " + m.group(1)
    bare = re.sub(r",?\s*interim\b.*$", "", cell, flags=re.I).strip(" ,")
    if bare and re.fullmatch(HONOR + LINE_NAME + SUFFIX, bare) and plausible_name(clean_name(bare)): return bare, bare != cell.strip(" ,")
    return "", False


def _row_names_another(text, m):
    """A "Role Name" match inside one cell of a margin table row whose own name sits in another cell: "Vice President Growth Expan, Provost ...      Dr. Alex Doe"."""
    a = text.rfind("\n", 0, m.start()) + 1
    line = text[a:text.find("\n", a) if "\n" in text[a:] else len(text)]
    if line[:1] in " \t\u00a0": return False
    cells = _GAP.split(line.strip())
    own = clean_name(m.group("name"))
    return len(cells) >= 2 and any(_cell_name(x)[0] and clean_name(_cell_name(x)[0]) != own for x in cells)


_ROW_NAME = re.compile(HONOR + r"(?:[A-Z]\.\s+)*" + LINE_NAME + SUFFIX + r"(?:,\s*[A-Z][A-Za-z.]{1,6})*")  # a row's name cell, with a first initial or a degree SUFFIX doesn't know: "J. David Doe, CPA", "Sam Roe, PE, PS"


_UNIT_NAME = re.compile(r"(?:.*\s)?(?:Accounting|Administration|Admissions|Advising|Affairs|Aid|Arts|Athletics|Business|Campus|Communications|Counseling|Development|Education|Engineering|Enrollment|Facilities|Finance|Health|Hydraulics|Hygiene|Library|Life|Management|Marketing|Mathematics|Nursing|Operations|Payroll|Programs?|Purchasing|Radiography|Records|Relations|Resources|Safety|Sciences?|Security|Studies|Success|Technology|Training)")   # "Human Resources", "Culinary Arts": two capitals like a name, and a unit


_NO_POST = re.compile(r"['\u2019]s\b|\b(?:office|award|panel|committee|council|search)s?$", re.I)   # "Dean's Office", "Faculty Panel": opens like a post and is none


_CAPTION = re.compile(r"\bnews\b|[A-Za-z].*\b(?:19|20)\d\d$", re.I)   # "Triton College news, 2019" under a post and a name: a picture's caption, no table row


def _post_above(lines, opens, i):
    """Is the line over the name at i their post, in a row of three cells or more that opens on a post and prints each post right before its name? "Dean" / "Alex Doe" / "Room 4", "Dean" / "Alex Doe" / "Registrar" / "Sam Roe". Every name in the row has to have its post there and no post may be left over: "Faculty" / "Alex Doe" / "Dean" doesn't say. A row that opens on anything else doesn't either: "Doe, Alex" / "Instructor" / "Culinary Arts" ends on a unit that looks like a name. Nor does "Dean, Jesse", who may be a person, or a picture's caption."""
    s, e = i, i + 1
    while s and not opens[s] and i - s < 7: s -= 1
    while e < len(lines) and not opens[e] and e - i < 7: e += 1
    if i == s or not 3 <= e - s <= 6: return False
    row = [l.strip() for l in lines[s:e]]
    posts = [k for k, l in enumerate(row) if len(l) < 160 and _LINE_ROLE.match(l)]
    names = [k for k, l in enumerate(row) if k not in posts and _ROW_NAME.fullmatch(l) and not _UNIT_LINE.fullmatch(l) and not _UNIT_NAME.fullmatch(l) and _cell_name(l.split(",")[0])[0]]
    return i - s in names and posts[:1] == [0] and posts == [k - 1 for k in names] and not any(_NO_POST.search(row[k]) or re.fullmatch(r"\w+, \w+", row[k]) for k in posts) and not any(_CAPTION.search(l) for k, l in enumerate(row) if k not in posts and k not in names)


def _next_rows_post(lines, opens):
    """These lines, which start a block, print a post and then a name alone on its line: the post is that person's. "Executive Assistant" / "Alex Doe" / blank / "Dean of Nursing" / "Sam Roe": Alex's own post is none the reader knows, and the dean is Sam (Cincinnati State's directory)."""
    end = next((i for i, o in enumerate(opens) if i and o), len(lines))
    return bool(lines) and bool(_LINE_ROLE.match(lines[0])) and any(_ROW_NAME.fullmatch(l) and not _LINE_ROLE.match(l) and not _UNIT_LINE.fullmatch(l) and not _UNIT_NAME.fullmatch(l) for l in lines[1:end])


def people_in(text, ld=(), alts=None):
    """[{name, title, how}] on a page, one per name, with the longest title seen. Candidates, not facts: check() decides. With `alts` (a dict), every title seen for a name is kept there too, by fold(name), in page order: the longest can be the one check() can't seat ("Ms. Alex Doe is the Acting Dean of Workforce Development" in her bio, under the card "Alex Doe / Dean, Workforce Development": partial, so the dean was dropped while her associate and assistant deans were held; St. Petersburg)."""
    text = _plain(text)
    out = {}
    def add(name, title, how):
        name, title = clean_name(name), clean_title(title)
        if not plausible_name(name) or not _ROLE_RE.search(title): return
        k = fold(name)
        if alts is not None and title not in alts.setdefault(k, []): alts[k].append(title)
        if k not in out or len(title) > len(out[k]["title"]): out[k] = {"name": name, "title": title, "how": how}
    for p in ld: add(p["name"], p["title"], "structured")
    found = [m for pat in _PATS for m in pat.finditer(text)]
    # Where another person begins: "Sam Roe, ..." or "Dean Alex Doe". A title stops there, and one that opens on it ("Sam Roe, Dean Alex Doe, Associate Dean ...") is that person's, not this one's.
    def begins(m):  # a person really starts here: "Dean Alex Doe," counts, "Professor Diagnostic Medical Imaging Radiography" and "Faculty Success System Administrator/" don't
        if not plausible_name(clean_name(m.group("name"))): return False
        if m.start("name") < m.start("title"): return True
        return not _ROLE_RE.search(m.group("name")) and re.match(r"\s*(?:[,.;:)]|\band\b|\n|$)", text[m.end("name"):]) is not None
    starts = {}
    for m in found:
        if begins(m): starts[min(m.start("name"), m.start("title"))] = max(starts.get(min(m.start("name"), m.start("title")), 0), m.end("name"))
    for m in found:
        t0, t1 = m.span("title")
        if t0 < m.start("name"):  # "Role Name": the title is the person's own lead-in
            title = m.group("title")
        else:
            end = t0 + len(m.group("title").rstrip(" \t\n.,;:)"))
            cut = next((x for x in sorted(starts) if t0 <= x < end and not (x == t0 and starts[x] >= end)), None)  # "Director of Educational Opportunity Fund" read whole as "Role Name" is no other person
            if cut == t0: continue
            title = text[t0:cut].rstrip(" \t\n;,:|–—-") if cut else m.group("title")
            # A title the page wrapped: "dean of Career and\nTechnical Programs".
            if not cut and re.search(r"\b(?:and|of|for|&)\s*$", title):
                more = re.match(r"\s*\n[ \t]*([A-Z][^\n]{0,60})", text[t1:])
                if more: title = title.rstrip() + " " + more.group(1)
        if t0 < m.start("name") and _row_names_another(text, m): continue
        add(m.group("name"), title, "prose")
    lines, gap, blank = [], [], False
    for l in text.split("\n"):
        if l.strip(): lines.append(_rank_long(l)); gap.append(blank); blank = False
        else: blank = True
    def head_unit(l):
        m = _STAFF_HEAD.fullmatch(re.sub(r"^The\s+", "", l.strip()))
        if m and not _ROLE_RE.search(m.group(1)) and not re.search(r"\b(?:of|for|and|the|to)$", m.group(1)) and fold(m.group(1)).split()[0] not in ("our", "the", "meet", "all", "faculty", "leadership", "support", "full", "part", "administrative"): return m.group(1)
        return ""
    def menu_link(i, u):  # "Navigate Staff" beside "Navigate Student" in a portal menu is a link, not a staff list's heading: it named MDC's career studio director "Director, Navigate" (Miami Dade)
        return any(j != i and lines[j].strip() != lines[i].strip() and not head_unit(lines[j]) and re.fullmatch(re.escape(u) + r"\s+[A-Z][\w&'-]*", lines[j].strip()) for j in range(max(0, i - 8), min(len(lines), i + 9)))  # a sibling that is itself a staff heading ("Career Services Staff" twice on Boise State's page) is no menu
    def near_unit(li):  # a unit's heading a few lines over a contact block: "MDC WORKS Career Studio" / an office / a phone line / "Alex Doe" / "Director" (Miami Dade); another person's post or name above stops the look
        for j in range(li - 1, max(-1, li - 5), -1):
            l = lines[j].strip()
            if _LINE_ROLE.match(l) or re.fullmatch(HONOR + LINE_NAME + SUFFIX, l): return ""
            if len(l) <= 60 and _UNIT_LINE.fullmatch(l) and not _ROLE_RE.search(l):
                above = next((x.strip() for x in reversed(lines[max(0, j - 3):j]) if x.strip()), "")
                return "" if _LINE_ROLE.match(above) else l  # a unit under another's post is that person's: "Alex Doe" / "Director" / "Robsham Theater Arts Center" / "Sam Roe" (BC's staff page prints each unit under the post)
        return ""
    heads = [(lambda u: "" if u and menu_link(i, u) else u)(head_unit(l)) for i, l in enumerate(lines)]
    unit, units = "", []
    for h in heads: unit = h or unit; units.append(unit)  # the nearest "<Unit> Staff" heading above a line names its unit: "The Workforce Development Center Team" over a workforce head, not the "Administrative Team" under him (Cincinnati State)
    for li, (a, b, c) in enumerate(zip(lines, lines[1:], lines[2:] + [""])):
        unit = (near_unit(li) if _BARE_RANK.fullmatch(b.strip()) else "") or units[li]  # only a bare rank: "Project Manager" under a degree's "BFA ... Art Institute", a post under another's "Clerk III Box Office" took them (a recheck over six cases)
        margin, a, b, c = a[:1] not in " \t\u00a0", a.strip(), b.strip(), c.strip()
        # A PDF table row: the name is the one cell that is a name ("Connection | Alex Doe", "Sam Roe | Roe"), the post the first cell under it.
        row = _GAP.split(a)
        if margin and len(row) > 1 and any(_LINE_ROLE.match(x) for x in row): continue  # a table row that holds its own post: the line under it is the next person's
        cells = [x for x in row if re.fullmatch(HONOR + LINE_NAME + SUFFIX, x)]
        a, b = cells[0] if len(cells) == 1 else a, _GAP.split(b)[0]
        if re.fullmatch(HONOR + LINE_NAME + SUFFIX, a) and _LINE_ROLE.match(b) and li and not gap[li] and gap[li + 1] and _LINE_ROLE.match(lines[li - 1].strip()) and len(lines[li - 1].strip()) < 160:
            add(a, lines[li - 1].strip(), "directory"); continue  # "Vice President, Student Success" / "Alex Doe" / blank / "Vice President, Workforce Development" / "Sam Roe": blocks that print the post above the name; the post under it, past the blank line, is the next person's (JCCC's cabinet page)
        if re.fullmatch(HONOR + LINE_NAME + SUFFIX, a) and _post_above(lines, gap, li): add(a, lines[li - 1].strip(), "directory"); continue
        if li and not gap[li] and li + 1 < len(lines) and gap[li + 1] and _next_rows_post([l.strip() for l in lines[li + 1:li + 5]], gap[li + 1:li + 5]): continue
        if re.fullmatch(HONOR + LINE_NAME + SUFFIX, a) and _LINE_ROLE.match(b) and len(b) < 160 and "directory" not in b.lower():  # 160: UF's "Associate Vice President for ... and Executive Director of the ... Center" is 120
            # A post ending in a comma goes on to its unit on the next line, and a rank printed after the post turns round: "Director, Senior," / "Career and Professional Development Services" (ASU's profile pages).
            if b.endswith(",") and c and len(c) <= 90 and not _LINE_ROLE.match(c) and not _CONTACT.search(c) and not _cell_name(c)[0]:
                b = b.rstrip(", ") + ", " + c
                if inv := re.match(r"([^,]+),\s+(Senior|Associate|Assistant|Executive|Interim|Acting|Deputy|Managing)\s*,\s*(.+)$", b): b = f"{inv.group(2)} {inv.group(1)}, {inv.group(3)}"
            # A long post the page wrapped mid-phrase, its last words opening the next line before the employer: "Associate Dean for Industry Partnerships and Workforce" / "Development, Example College of Engineering" (a college's event PDF).
            elif len(b) >= 40 and not re.search(r"[,.;:)]$", b) and (w := _WRAP_TAIL.match(c)) and not _TOWN_LINE.fullmatch(c) and not _ORGISH.search(w.group(1)) and not _LINE_ROLE.match(c) and not _cell_name(c)[0] and _cut_mid_phrase(b, w.group(1)):
                b = b + " " + w.group(1)
            b = _broken_post(b, lines[li + 2:li + 5])
            add(a, b + (", " + unit if unit and not re.search(r"\b(?:of|for)\b|,", b) and fold(unit) not in fold(b) else ""), "directory")  # a bare post on a unit's staff list is that unit's: "Interim Executive Director" on "Continuing Education & Workforce Training Staff" (DMACC)
    # A cabinet page of boxes, each the post, the name and a link word, a blank line between boxes: "Vice Chancellor for Economic Mobility and Workforce Development" / "Alex Doe, Ph.D." / "Profile" (Alamo's administration page). The rules above want the line under the name to be a post, so they read only the boxes whose link word was missing.
    starts_at = [i for i in range(len(lines)) if i == 0 or gap[i]] + [len(lines)]
    for s0, s1 in zip(starts_at, starts_at[1:]):
        box = [l.strip() for l in lines[s0:s1]]
        if len(box) not in (2, 3) or len(box[0]) >= 160 or not _LINE_ROLE.match(box[0]): continue
        if not re.fullmatch(HONOR + LINE_NAME + SUFFIX, box[1]) or _LINE_ROLE.match(box[1]): continue
        if len(box) == 3 and not re.fullmatch(r"(?:View\s+|Read\s+|Full\s+)?(?:Profile|Bio|Biography|More|Read More|Learn More)\.?", box[2], re.I): continue
        add(box[1], box[0], "directory")
    # A directory that stacks "Last, First M", the email, then the post and its unit on lines of their own (Wake Tech's /directory/dept/ pages: "Example Smith, Jane L" / "[email protected]" / "Dean of Career Services" / "Career Services"). One run read no one there.
    rows = [l.strip() for l in lines]
    # A catalog's "Doe, Jane (2025)" prints the year the person came; a directory may print the unit between the contact lines and the post: "Roe, Sam" / phone / email / "Workforce" / "Dean of Workforce Education" (Sacramento City's catalog, NTCC's directory).
    for i, a in enumerate(rows):
        m = _STACKED_LAST_FIRST.fullmatch(re.sub(r"\s*\((?:19|20)\d{2}\)$", "", a))
        if not m or m.group(2).lower() == "interim" or re.fullmatch(SUFFIX, ", " + m.group(2)): continue  # "Alex Doe, EdD" is a name and its degree, not "Last, First" (a uky.edu event page gave "EdD Alex Doe")
        name = _cell_name(m.group(2) + " " + m.group(1))[0]
        j = i + 1
        while j < len(rows) and j <= i + 2 and _CONTACT.search(rows[j]): j += 1
        dept = ""
        if j > i + 1 and j + 1 < len(rows) and _unit_cell(rows[j]) and _LINE_ROLE.match(rows[j + 1]): dept, j = rows[j], j + 1  # only past a contact line: the unit then the post
        if not name or j >= len(rows) or not _LINE_ROLE.match(rows[j]) or len(rows[j]) >= 160: continue
        post, unit = rows[j], dept or (rows[j + 1] if j + 1 < len(rows) else "")
        if unit and _unit_cell(unit) and fold(unit) not in fold(post) and not (dept and re.search(r"\b(?:of|for)\b|,", post)): post += ", " + unit  # a unit printed before a post that already says of what is no part of it: "Director of CE and Corporate Training" under "Continuing Education & Corporate Training"
        add(name, post, "directory")
    # A catalog of labelled fields, a blank line between them: "Name Jane De Roe Doe" / "Position Dean of Workforce Development & Continuing Ed" (Elgin's administrators). The label says it is a name, so four words pass ("De" is no particle here).
    for a, b in zip(rows, rows[1:]):
        m, n = re.fullmatch(r"Name:?\s+(.+)", a), re.fullmatch(r"(?:Position|Title|Job Title):?\s+(.+)", b)
        if m and n and re.fullmatch(HONOR + rf"{_W}(?:{_SP}(?:[A-Z]\.?|{_W})){{1,3}}" + SUFFIX, m.group(1)) and _LINE_ROLE.match(n.group(1)) and len(n.group(1)) < 160: add(m.group(1), n.group(1), "directory")
    # A staff list that prints the post above the name and the email under it: "Director, Career Center" / "Alex Doe" / "jdoe@example.com", or with a unit line between, "Associate Director" / "Employer Relations" / "Sam Roe" (TCNJ). The email line is what says the post belongs to the name above it, not the name below.
    for i, a in enumerate(rows):
        if not _LINE_ROLE.match(a) or len(a) >= 160: continue
        for k in (1, 2):
            if i + k + 1 >= len(rows) or not _CONTACT.search(rows[i + k + 1]): continue
            nm, mid = rows[i + k], rows[i + 1:i + k]
            if not re.fullmatch(HONOR + LINE_NAME + SUFFIX, nm) or any(_LINE_ROLE.match(x) or len(x) >= 160 or _cell_name(x)[0] for x in mid): continue
            add(nm, a + "".join(", " + x for x in mid), "directory")
    # A table row at the margin, "Interim Associate Vice President ...      Dr. Alex Doe      Doe, Alex": post and name side by side in the first two cells. An indented row is an org chart's boxes, where the cells beside each other are different people's.
    # A staff list whose section header holds the post, "Title: Dean,      Name      Email to:" (Palm Beach State): each row under it gives the unit, then the name ("Health Sciences, LW      Dr. Alex Doe"). A header ending in a comma wants the unit after it; without one the post is whole.
    head, email, prev = None, False, ""
    for line in text.split("\n"):
        cells = _GAP.split(line.strip()) if line[:1] not in " \t\u00a0" else []
        if len(cells) == 1 and not prev.strip(): head = None  # a lone heading after a blank line ("Campus Contacts") ends the section: the rows after it are not the header's post. Blank lines and lone wrapped words ("Groves") also fall inside a section, so neither alone ends it.
        prev = line
        if any(x.lower() == "name" for x in cells[1:3]):  # the header row (`_plain` has already dropped its "Title:" label)
            first = re.sub(r"^title\s*:\s*", "", cells[0], flags=re.I)  # a header on the page's first line keeps its label
            head = first if _LINE_ROLE.match(first) else None
            email = any(x.lower().startswith("email") for x in cells[2:4])
            continue
        if head and len(cells) >= 2 and not _LINE_ROLE.match(cells[0]) and not _cell_name(cells[0])[0]:
            at = next((i for i, x in enumerate(cells[1:3], 1) if _cell_name(x, True)[0]), None)
            if at and email and not any(_LAST_FIRST.fullmatch(x.strip()) for x in cells[at:at + 2]): at = None  # under an "Email to:" header each row prints "Last, First" beside the name; a row without it ("Main Campus  Alex Doe  555-555-0100") is no longer the header's list
            if at:
                name, interim = _cell_name(cells[at], True)
                post = head.rstrip(", ") + (", " + cells[0] if head.endswith(",") else "")
                add(name, ("Interim " if interim else "") + post, "directory")
        if len(cells) >= 2:
            for a, b in (cells[:2], cells[1::-1]):
                if re.fullmatch(HONOR + LINE_NAME + SUFFIX, a) and _LINE_ROLE.match(b) and len(b) < 160: add(a, b, "directory")
            # "Controller      Finance      Alex Doe      Doe, Alex      District @ LW": the post first, a unit between, and one cell further on the only name (Palm Beach State's staff list).
            # "Chief Information Officer      Information Technology      Doe, Alex      Doe, Alex": the name column may print "Last, First", and the email column repeats it.
            # A unit cell can have a name's shape ("Information Technology"), so the first two cells are checked as people, not by shape.
            # A "Last, First" cell counts only where no cell prints the name the plain way: "Jim Doe      Doe, James" is one person.
            names = list(dict.fromkeys(clean_name(n) for n in (_cell_name(x)[0] for x in cells[2:]) if n)) or list(dict.fromkeys(clean_name(n) for n in (_cell_name(x, True)[0] for x in cells[2:]) if n))
            # The unit cell has words: "Registrar's Office      1522      105 ATLC REG      Upward Bound      4853" is a phone list of offices (Cincinnati State).
            if len(names) == 1 and _LINE_ROLE.match(cells[0]) and len(cells[0]) < 160 and not any(_cell_name(x)[0] for x in cells[:2]) and re.search(r"[A-Za-z]{2}", cells[1]) and not re.match(r"\d", cells[1]):
                post = cells[0]
                inv = re.fullmatch(r"([^,]+),\s+(Associate|Assistant|Vice|Executive|Senior|Deputy|Interim|Acting|Managing)", post)  # "Director, Associate": a list sorted by the post word. Only a rank word turns round; "Dean, Students" stays as printed, not "Students Dean"
                if inv and _ROLE_RE.fullmatch(inv.group(1)): post = inv.group(2) + " " + inv.group(1)
                if (_ROLE_RE.fullmatch(post) or len(post.split()) <= 2) and not _LINE_ROLE.match(cells[1]) and not re.fullmatch(r"[A-Z]{2,6}(?:,\s*[A-Z]{2,6})*", cells[1]): post += ", " + cells[1].rstrip(" &,-–")  # "Director      eLearning": the unit cell says director of what (not a code like "CCE")
                add(names[0], post, "directory")
    # A "Role Name" read whose name is the tail of a post the page prints whole for someone else: "Associate Vice Chancellor of Workforce Training Network" under Alex Doe gave a person "Training Network" (Alamo's NLC catalog).
    posts = [fold(v["title"]) for v in out.values()]
    for k, v in list(out.items()):
        if v["how"] == "prose" and any(fold(v["title"] + " " + v["name"]) in t for t in posts): del out[k]
    return list(out.values())


TITLE_STOP = set("a an and at for in of on the to with".split())
_PLACE_AFTER = re.compile(r"[ \t]*(?:'s[ \t]+)?(?:endowed|distinguished|professorship|fellowship|scholarship|center|centre|institute|building|hall|library|school of|college of|foundation|award|prize|lecture|fund|auditorium|stadium|boulevard|road|street|memorial)\\b".replace("\\\\b", r"\b"))
_POST_AFTER = re.compile(r"[ \t]+(?:executive director|chair|professor|fellow|scholar)\b")
_POST_BEFORE = re.compile(r"(?:\bthe|\band|/|,|\bas)[ \t]+$")


def name_regex(name):
    """Matches a name in folded text with a middle part or none: 'jane doe', 'jane q. doe', 'doe, jane'. Not 'jane and mary doe', and a middle name that differs from the claim's is another person."""
    toks = [t for t in fold(clean_name(name)).split() if t.strip(".")]
    if not toks: return re.compile(r"(?!)")
    if len(toks) < 2: return re.compile(rf"(?<![\w-]){re.escape(toks[0])}(?![\w-])")
    first, last, middles = re.escape(toks[0]), re.escape(toks[-1]), {t[0] for t in toks[1:-1]}
    edge = r"(?<!\w)(?<!\w-)"   # a dash that opens the line or follows a space is a signature's, "-Alex Doe, President"; one inside a word ("Mary-Jane Doe") isn't
    only = rf"(?=[{''.join(re.escape(c) for c in sorted(middles))}])" if middles else ""
    return re.compile(rf"{edge}{first}(?:\s+{only}(?!and\b|or\b)[\w.'-]+){{{{0,2}}}}?\s+{last}(?![\w-])|{edge}{last},\s+{first}(?![\w-])".replace("{{", "{").replace("}}", "}"))


def person_key(name):
    """One key for one person: Alex Q. Doe and Alex Doe are the same row."""
    toks = [t for t in fold(clean_name(name)).split() if len(t.strip(".")) > 1]
    return f"{toks[0]} {toks[-1]}" if len(toks) >= 2 else fold(name)


def term_regex(term):
    """A term as whole words in folded text, so AI doesn't match training or villain. A last word of 3 or more letters also takes its plural: career finds Careers, internship finds Internships, agency finds agencies (Director of Careers failed role_focus career). Short acronyms stay exact, and a short one inside an apostrophe-joined word is not it."""
    t = fold(term)
    m = re.search(r"([a-z]{3,})$", t)
    if not m: return re.compile(rf"(?<![\w])(?<!\w'){re.escape(t)}(?![\w])(?!'(?!s\b)\w)")   # not inside a name joined by apostrophes: "Alex Do'ai'ai" in a committee roster lent a career head 'AI'; "AI's" still counts
    stem = t[:-1] if t.endswith("y") and t[-2:-1] not in "aeiou" else t
    tail = "(?:y|ies)" if stem != t else ("(?:es)?" if t.endswith(("s", "x", "z", "ch", "sh")) else "s?")
    return re.compile(rf"(?<![\w]){re.escape(stem)}{tail}(?![\w])")


def named_not_person(text, name):
    """True when the name shows up here only as part of something named after someone: the Alex Doe Executive Director, Jane Doe Hall. A name with a title on the next line is a person: that's how staff pages are laid out."""
    low = fold(text)
    ms = list(name_regex(name).finditer(low))
    def named(m):
        after = low[m.end():m.end() + 40]
        if _PLACE_AFTER.match(after): return True
        return bool(_POST_AFTER.match(after) and _POST_BEFORE.search(low[max(0, m.start() - 12):m.start()]))
    return bool(ms) and all(named(m) for m in ms)


RANK = {"president", "vice", "chancellor", "senior", "associate", "assistant", "deputy", "executive", "interim", "acting"}
ABBREV = [(r"\bsr\b\.?(?=\s+(?:director|manager|vice|associate|advisor|dean|lecturer|analyst|specialist|coordinator|officer)\b)", "senior"), (r"\bavp\b", "associate vice president"), (r"\bsvp\b", "senior vice president"), (r"\bevp\b", "executive vice president"), (r"\bvp\b", "vice president"), (r"\bexec\b\.?", "executive"), (r"\bassoc\b\.?", "associate"), (r"\basst\b\.?", "assistant"), (r"\bdir\b\.?", "director"), (r"\bprof\b\.?", "professor")]


def long_form(low):
    for a, b in ABBREV: low = re.sub(a, b, low)
    return low


def _title_words(title):
    return [w for w in re.findall(r"[\w&'-]+", long_form(fold(re.sub(r"\([^)]*\)", " ", title)))) if w not in TITLE_STOP]


_ABBR = set("dr mr ms mrs mx prof st jr sr inc ltd corp co vs no dept univ sen rep gov gen lt col capt rev hon".split())
_BODY = set("academy advisory agency alliance association authority board bureau center centre college committee council department district division foundation group institute laboratory league office partnership program project school society state university".split())  # "AI Advisory Council" is capitalised and isn't a person
_PRONOUN = re.compile(r"(?:he|she|they|his|her|their)\b", re.I)
_CLAUSE = re.compile(r"[,;:()|–—]|\s-\s|\band\b|\bwith\b")
_RANK_BELOW = "assistant|associate|deputy|vice|sub|under"
_LINE_LOOSE = rf"{_W}(?:{_SP}[A-Z]\.)*(?:{_SP}(?:{_PARTICLE}{_SP})*{_W}){{{{1,5}}}}".replace("{{", "{").replace("}}", "}")


_STRUCK_LINE = re.compile(r"(?m)^[ \t]*(?<!~)(~~)(?=[^~\s])[^~\n]+(~~)(?!~)[ \t]*$")   # a whole line struck out keeps its words: without them the name below took the next person's post
_STRUCK = re.compile(r"(?:(?<![ \t])[ \t]+)?(?<!~)~~(?=[^~\s])[^~\n]+~~(?!~)")   # struck out inside a line: "Alex Doe, ~~Interim~~ Director" is the director
_BLANK_LINE = re.compile(r"(?m)^[ \t]*(?:-|\(not text\))[ \t]*$")   # a table cell with no words
_NOTE_MARK = re.compile(r"(?<=[^\W\d_][^\W\d_])(?:\^\d{1,3}(?:,\d{1,3})*|\[\d{1,3}\])+(?!\w|\.\d)")   # "Alex Doe^1, Dean" and "Alex Doe[3], Dean": the page's raised note mark, no part of the name


def _no_blank_cells(text):
    """Without the lines a wordless table cell leaves ("-", "(not text)"), one blank line in their place: they stand between a name and its post. In a table's row nothing is left in place of a cell at its end, or of a column that is blank in every row: "Dean" / "-" / "Alex Doe" is one person then. Where another row has words in that column, or there is no other row to tell, the cell may be a vacant post's name and the next one an assistant's."""
    if "\n" not in text: return text
    lines = text.split("\n")
    if not any(map(_BLANK_LINE.match, lines)): return text
    blocks, drop, vacant, n = [], set(), set(), 0
    for has, block in itertools.groupby(lines, key=lambda l: bool(l.strip(" \t"))):
        block = list(block)
        if has: blocks.append((n, block))
        n += len(block)
    tables = {}   # block: the rows it stands among, all with as many cells
    for _, run in itertools.groupby(range(len(blocks)), key=lambda b: len(blocks[b][1])):
        run = list(run)
        words = collections.Counter(k for b in run for k, l in enumerate(blocks[b][1]) if not _BLANK_LINE.match(l))   # column: rows with words in it
        top = blocks[run[0]][1]
        tables.update(dict.fromkeys(run, (run[0], len(run), words, top, not any(_LINE_ROLE.match(l.strip()) for l in top))))
    def blank_column(b, k):  # in the rows beside this one; the top one may be the headings
        first, rows, words, top, heads = tables[b]
        if b == first or not heads: return rows > 1 and not words[k]
        if re.search(r"\b(?:name|incumbent|holder|person|employee|staff)\b", top[k], re.I): return False
        return rows > 2 and words[k] == (not _BLANK_LINE.match(top[k]))
    for b, (at, block) in enumerate(blocks):
        if not any(map(_BLANK_LINE.match, block)) or sum(1 for l in block if len(l) < 160 and _LINE_ROLE.match(l.strip())) > 1: continue
        worded = [k for k, l in enumerate(block) if not _BLANK_LINE.match(l)]
        drop |= {at + k for k, l in enumerate(block) if _BLANK_LINE.match(l) and (not worded or not worded[0] < k < worded[-1] or blank_column(b, k))}
        vacant |= {at + k for k, l in enumerate(block) if k and _BLANK_LINE.match(l) and at + k not in drop and _LINE_ROLE.match(block[k - 1].strip())}   # a mark stays: the row is still one block, and the next row's post is no more the assistant's
    out, gone = [], False
    for n, l in enumerate(lines):
        if _BLANK_LINE.match(l):
            if n in drop: continue
            if n in vacant: out.append("\u00b7"); gone = False; continue
            l, gone = "", True
        if gone and not l.strip(" \t"):
            if not out or out[-1].strip(" \t"): out.append("")   # one blank line stays: it keeps a row's name from the next row's post
            continue
        out.append(l); gone = False
    return "\n".join(out)


def _plain(text):
    """Accents off as fold does, capitals kept: they are how a person or an employer shows."""
    text = _no_blank_cells(_NOTE_MARK.sub("", _STRUCK.sub("", _STRUCK_LINE.sub(lambda m: m.group(0).replace("~~", ""), text))))
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).replace("’", "'")
    return _LABEL_ALONE.sub("\n", _LABEL.sub("\n", text))


# A contact card labels the post ("Title:\n Director, Technology Transfer"): drop the label so the post sits under the name.
_LABEL = re.compile(r"\n[ \t]*(?:(?:job|current)\s+)?(?:title|position|role|designation)[ \t]*:[ \t]*(?:\n[ \t\xa0]*)?", re.I)

# A table row or definition list puts the label in its own cell ("Name" / "Jane Doe" / "Position" / "Dean"): a label alone on a line goes too.
_LABEL_ALONE = re.compile(r"\n[ \t\xa0]*(?:name|(?:(?:job|current)\s+)?(?:title|position|role|designation))[ \t]*:?[ \t\xa0]*(?=\n)", re.I)


# "Hello Prospective Student," ends a letter's greeting, not a wrapped sentence: beside a staff list, it joined the first entry (a workforce head, Pitt CC).
_GREETING = re.compile(r"(?:^|\s\s|\t)(?:Hello|Dear|Hi|Greetings)\b[^,.;:]{0,40},$")


# A table row's next cell, or a card's next line: an email, a phone or an extension never goes on with the line above ("Professor of Mathematics" / "(580) 555-0100").
_CONTACT_START = re.compile(r"[\w.+-]{1,64}(?:@|\(at\)|\[at\])[\w-]|\(\d{3}\)[ .-]?\d{3}|(?:x|ext\.?|tel|phone|fax|e-?mail)\b[ .:]*[\d(]|x\d{2,6}\b")


_NOTE_CELL = re.compile(rf"(?:(?:part|full|half)[- ]time|on (?:leave|sabbatical)|\(?{_PRONOUN_WORD}(?:\s*/\s*{_PRONOUN_WORD})+\)?)\.?", re.I)


def _own_cell(line, block):
    """A line in small letters that is a row's own cell, no end of the line above: a contact, "part-time", "on leave", "he/him", or a login made from a name in the row ("jdoe"). Anything else stays with the line above, since it can say the post is over: "Registrar" / "emeritus", "stepped down", "until 2019"."""
    if _CONTACT_START.match(line) or _NOTE_CELL.fullmatch(line): return True
    return re.fullmatch(r"[a-z][a-z0-9._-]{2,23}", line) is not None and any(line.startswith(w.lower()) or line.rstrip("0123456789").endswith(w.lower()) for l in block[:12] if l != line and not _LINE_ROLE.match(l) for w in re.findall(r"[A-Z][a-z]{2,}", l))


def _page_lines(text, starts=False):
    """Non-blank lines, with a paragraph that was wrapped by hand put back together: "dean of Career and / Technical Programs" is one line, a name over a title isn't.
    With starts, also whether each line opens a block (a blank line before it)."""
    out, first = [], []
    for block in re.split(r"\n\s*\n", _plain(text)):
        lines = [l.strip() for l in block.split("\n") if l.strip()]
        for k, line in enumerate(lines):
            if len(lines) > 1 and out and out[-1] is not None and not _GREETING.search(out[-1][-80:]) and (re.match(r"[a-z(]", line) and not _own_cell(line, lines) or re.search(r"(?:\b(?:and|or|of|the|for|in|at|to|with|said)|,)$", out[-1]) or (";" in out[-1] and not re.search(r"[.;:!?\"”)]$", out[-1]))): out[-1] += " " + line  # a caption's "Name, Post; Name, Post" list wrapped mid-post (CCAC)
            else: out.append(line); first.append(k == 0)
        out.append(None); first.append(None)
    kept = [(l, f) for l, f in zip(out, first) if l is not None]
    if starts: return [l for l, _ in kept], [f for _, f in kept]
    return [l for l, _ in kept]


def _sentences(line):
    """A line cut into sentences, not at Dr. or Inc. or an initial; an all-capital name of three letters or more ends one ("... director of Career Services at UNLV. “It's ...")."""
    out, at = [], 0
    for m in re.finditer(r"(?:(?<=[a-z0-9)])|(?<=\b[A-Z]{3})|(?<=[A-Z]{4}))[.!?]\s+(?=[A-Z\"“])", line):
        word = re.search(r"[A-Za-z]+$", line[at:m.start()])
        if word and word.group().lower() in _ABBR: continue
        out.append(line[at:m.start() + 1]); at = m.end()
    return out + [line[at:]]


def _others(seg, skip, own_words):
    """Spans of other people in this text. A run of capitalised words is cut at title and office words, so "Dean of Engineering Bob Roe" gives Bob Roe; a run that's all words of the claim's own title or org isn't a person."""
    found = []
    for m in re.finditer(_LINE_LOOSE, seg):
        run = []
        for t in list(re.finditer(r"\S+", m.group())) + [None]:
            word = t.group().strip(".,'").lower() if t else ""
            if t and word not in NOT_NAME and not _ROLE_RE.fullmatch(word):
                run.append(t)
                continue
            if len(run) >= 2:
                a, b = m.start() + run[0].start(), m.start() + run[-1].end()
                words = {w.strip(".,'").lower() for w in seg[a:b].split()}
                if plausible_name(seg[a:b]) and not (a < skip[1] and skip[0] < b) and not words <= own_words and not words & _BODY: found.append((a, b))
            run = []
    return found


def _own_part(seg, m, others):
    """The part of a sentence that can be about the person at m: not past another person, and not a title that sits against that other person."""
    start, end = 0, len(seg)
    after = [o for o in others if o[0] >= m.end()]
    if after:
        end = after[0][0]
        last = _CLAUSE.split(seg[m.end():end])[-1]
        if _ROLE_RE.search(last): end -= len(last)
    before = [o for o in others if o[1] <= m.start()]
    if before: start = m.start() - len(_CLAUSE.split(seg[before[-1][1]:m.start()])[-1])
    return seg[start:end]


def _alone(line, m):
    """Is the name all there is on this line, bar a courtesy title and letters after it?"""
    before = re.sub(r"^(?:Dr|Prof|Professor|Mr|Ms|Mrs|Mx|Sir|Dame)\.?$", "", line[:m.start()].strip(), flags=re.I)
    return not (before + re.sub(rf"^{SUFFIX}", "", line[m.end():])).strip(" ,.:-–—|")


def _names_person(line, skip_words):
    return bool(_others(line, (0, 0), skip_words))


def attached(text, name, own_words=frozenset()):
    """Every piece of the page that can be about this person: the sentence naming them up to the next person, the lines under (or else over) a name alone on its line, and a following sentence that goes on about them."""
    rx = re.compile(name_regex(name).pattern, re.I)
    toks = [t for t in fold(clean_name(name)).split() if len(t.strip(".")) > 1]
    last = re.compile(rf"\b{re.escape(toks[-1])}\b", re.I) if toks else None
    lines = _page_lines(text)
    for i, line in enumerate(lines):
        if not rx.search(line): continue
        sents = _sentences(line)
        for j, sent in enumerate(sents):
            m = rx.search(sent)
            if not m: continue
            others = _others(sent, m.span(), own_words)
            piece = [_own_part(sent, m, others)]
            for later in sents[j + 1:j + 4]:
                if _others(later, (0, 0), own_words): break
                if (later is sents[j + 1] and _PRONOUN.match(later)) or (last and last.search(later)): piece.append(later)
            if _alone(line, m):
                under = []
                for below in lines[i + 1:i + 3]:
                    if _names_person(below, own_words): break
                    under.append(below)
                if not any(_ROLE_RE.search(u) for u in under) and i and not _names_person(lines[i - 1], own_words) and not (i > 1 and _names_person(lines[i - 2], own_words)):
                    under.insert(0, lines[i - 1])
                piece += under
            yield " ".join(piece)


def _title_words_of(title, org=""):
    return {w.lower() for w in re.findall(r"[\w'-]+", _plain(f"{title} {org}"))}


def title_on(text, name, title, org=""):
    """(share of the title's words attached to the name, best quote, the higher-or-lower post the page gives instead). A role word itself must be there. A title with two posts (a; b or a / b) counts if either holds."""
    pieces = [(p, long_form(fold(p))) for p in attached(text, name, _title_words_of(title, org))]
    best, quote, below = (False, 0.0), "", ""
    for part in re.split(r"\s*[;/]\s*", title):
        words = _title_words(part)
        role = [w for w in words if _ROLE_RE.fullmatch(w) or w in RANK]
        if not words: continue
        for raw, low in pieces:
            if role and not all(re.search(rf"\b{re.escape(w)}\b", low) for w in role): continue
            share = sum(1 for w in words if re.search(rf"\b{re.escape(w)}\b", low)) / len(words)
            other = _other_rank(low, role, words)
            if (not other, share) > best or not quote:
                best, quote, below = (not other, share), " ".join(raw.split())[:300], other
    return best[1], quote, below


# A verb right after "Name, Title," says what this person did; a capitalised word there would be another employer (folded text loses case, so only known verbs and -ed words count). "also" may stand before the verb: "..., the director of facilities at UCI Health, also spoke to".
_VERB_AFTER = re.compile(r",\s*(?:also\s+)?(?:spoke|said|says|leads|runs|opened|told|wrote|added|noted|stated|explained|announced|welcomed|presented|discussed|introduced|praised|launched|led|oversees|joined|was (?:appointed|named|elected|selected|invited|honou?red|recogni[sz]ed)|is (?:a|an|the|responsible|leading)|responsible for|addresses|speaks|presents|welcomes|greets|accepts|receives|delivers|congratulates|discusses|highlights|has (?:led|been|served|worked|overseen|built|helped)|will (?:lead|serve|speak|present|oversee|join)|who (?:leads|oversees|is|has|will|serves|directs)|offers|shares|brings|explains|adds|notes|believes|serves|recalls|recalled)\b|,\s*(?:also\s+)?(?!(?:college|university|school|institute)\b)[a-z]{3,}ed\s+(?!college\b|university\b)")


_GIVEN_END = re.compile(r"\s+(?:at|with|from)\s+(?:the\s+)?[A-Z]|[,;.:()\n|–—]|\s-\s|\s+(?:who|which|whose|since|where|when)\s")  # a relative clause ends the post: "director of alumni career and professional development who joined UTAA in 2021" read its "joined" and "2021" as unit words
def title_given(text, name):
    """The post a page prints right after the person's name ("Alex Doe, Senior Associate Director of Market Readiness and Employment at the Wake Forest ..."), up to an employer, a comma or a stop; the first such with a role word, or ''."""
    rx = re.compile(name_regex(name).pattern, re.I)
    for m in rx.finditer(str(text or "")):
        rest = re.match(r"\s*,\s*(?:the\s+|our\s+)?", text[m.end():m.end() + 4])
        if not rest: continue
        seg = text[m.end() + rest.end():m.end() + rest.end() + 160]
        e = _GIVEN_END.search(seg)
        seg = " ".join((seg[:e.start()] if e else seg).split())
        if 2 < len(seg) <= 120 and _ROLE_RE.search(seg) and not _VERB_AFTER.match("," + seg): return seg
    return ""


_BEFORE_WORD = re.compile(r"(?:[A-ZÀ-Þ][\w'’&-]*|of|for|and|the|&|in)$")
def title_before(text, name):
    """The post a page prints right before the person's name, as a news story does: "Vice President and Provost of Academic Affairs and Economic Development Alex Doe, Ph.D., said" (South Texas College). The capitalised run ending at the name, from its first rank or role word, on one line; the first such with a role word, or ''."""
    rx = re.compile(name_regex(name).pattern, re.I)
    for m in rx.finditer(str(text or "")):
        line = text[:m.start()].rsplit("\n", 1)[-1][-160:]
        words = line.split()
        run = []
        for w in reversed(words):
            if not _BEFORE_WORD.match(w): break
            run.insert(0, w)
        while run and not (_ROLE_RE.fullmatch(run[0]) or run[0].lower() in RANK): run.pop(0)
        while run and run[-1].lower() in {"of", "for", "and", "the", "&", "in"}: run.pop()
        seg = " ".join(run)
        if 2 < len(seg) <= 120 and _ROLE_RE.search(seg): return seg
    return ""


def _alone_name(line):
    """A line that is just someone's name, as on a staff card."""
    m = re.fullmatch(rf"\s*{HONOR}({LINE_NAME}){SUFFIX}\s*", line)
    return bool(m) and plausible_name(m.group(1))


def _own(org, phrase):
    """Does this phrase name the organisation itself and nothing else: "Central Piedmont", "ASU", "the George Mason College of Public Health", "Purdue's".
    Every distinctive word of the org must be there, and no word that isn't the org's: "Michigan State" is not the University of Michigan,
    "Purdue Research Foundation" and "Purdue from 1998 to 2010" are not Purdue."""
    if not org: return False
    noise = ORG_NOISE - {"state"}
    org_toks = set(re.findall(r"[a-z0-9]+", fold(org)))
    words = [t for t in re.findall(r"[a-z0-9]+", fold(org_core(org))) if t not in noise]
    words = [t for t in words if t not in ("inc", "ltd", "llc", "corp", "corporation", "limited", "ltee")] or words   # "co-owners of Acme Dairy" for Acme Dairy Ltd.
    initials = "".join(t[0] for t in re.findall(r"[a-z0-9]+", fold(org)) if t not in ("the", "of", "and", "at", "for", "in"))
    for p in (fold(phrase), re.sub(r"\b(?:college|school|department|division|office|center|centre|institute|faculty) of\b.*$", "", fold(phrase))):
        toks = re.findall(r"[a-z0-9]+", re.sub(r"['’]s\b", "", p))
        if len(toks) == 1 and len(toks[0]) >= 3 and toks[0] in {initials} | org_initials(org): return True
        if toks and words and all(w in toks for w in words) and set(toks) <= org_toks | noise: return True
    return False


_SAID = r"(?:said|says|added|adds|noted|notes|explained|explains|stated|shared|shares|according to)"
# Letters after a name that are a licence or degree. A closed list: any other capitals there may be an employer ("Jane Doe, IBM, director of ...").
_CREDS = re.compile(r"^(?:,?\s*(?:Ph\.?\s?D|Ed\.?\s?D|M\.?D|P\.?E|MBA|MPH|MHA|MPA|MSEE|MSME|M\.?S|RN|CHFM|CHC|CHSP|CHESP|FASHE|SASHE|SrHE|FACHE|CEM|CEFP|CFM|PMP|AIA|FAIA|LEED(?:\s(?:AP|GA)(?:\s(?:BD|ID|O)\+[CM])?)?)\b\.?(?=\s*,))+,\s*")
_THEIR = re.compile(r"^the\s+(?:health\s+)?(?:system|hospital|college|university|organi[sz]ation|company|school|district|institution)['’]s\s+", re.I)   # "says Alex Doe, the system's chief environmental stewardship officer": the employer the story is about


_END_PHONE = re.compile(r"(?:\(?\b\d{3}\)?[ .-]?)?\b\d{3}[ .-]\d{4}$")


def _no_leaders(text, rx):
    """A printed staff list runs dots, or the unreadable marks a PDF gives for them, from the post to a phone number (a workforce head, Pitt CC): cut the name's own line at the dots.
    Only a line with both the name and a post: in "Jane Doe ..... 555-0100" over "Dean of Students ..... 555-0101" the phones are what keep two entries apart."""
    out = text.split("\n")
    for i, line in enumerate(out):
        line = line.rstrip()
        phone = _END_PHONE.search(line[-20:])
        if not phone: continue
        before = line[:len(line) - 20 + phone.start() if len(line) > 20 else phone.start()].rstrip()
        kept = before.rstrip(".\ufffd\u2026\x08 \t\xa0")
        if len(re.findall(r"[.\ufffd]|\u2026", before[len(kept):])) + 2 * before[len(kept):].count("\u2026") < 3: continue
        m = rx.search(kept)
        if m and _ROLE_RE.search(kept[m.end():]): out[i] = kept
    return "\n".join(out)


_RANK_END = re.compile(r"\b(?:assoc|asst|associate|assistant|deputy|vice|interim|acting|former|formerly|retired|then|ex)\.?\s*-?\s*$", re.I)


_PEOPLE_HEAD = re.compile(r"(?:(?:meet\s+)?(?:the|our)\s+)?(?:(?:senior|executive|company)\s+)?(?:leadership|management|leaders|people|team|executives)(?:\s+team)?", re.I)


def _posts_first(lines, i):
    """Is the name at i in a staff list that prints each post over its name? From a heading like "Leadership" the lines must run post, name, post, name for three people or more and stop after a name with no post under it. A list that prints the name first ends on a post."""
    def pair(k): return k > 0 and _alone_name(lines[k]) and len(lines[k - 1].split()) <= 8 and not _alone_name(lines[k - 1]) and not _PEOPLE_HEAD.fullmatch(lines[k - 1])
    top = end = i
    while pair(top) and top >= 2 and not _PEOPLE_HEAD.fullmatch(lines[top - 2]): top -= 2
    if not pair(top) or top < 2 or not _ROLE_RE.search(lines[top - 1]): return False   # the walk up ended somewhere other than the heading
    while end + 2 < len(lines) and pair(end + 2): end += 2
    return (end - top) // 2 >= 2 and not (end + 1 < len(lines) and _ROLE_RE.search(lines[end + 1]))


_GIVEN = r"[A-ZÀ-Þ][\w'’]+(?:-[A-ZÀ-Þ][\w'’]+)?"
_COUPLE = re.compile(rf"[\s–—-]*({_GIVEN})\s+(?:and|&|et)\s+({_GIVEN})\s+({_GIVEN}),\s+([^,;]+?)(?:(?:,|\s+(?:of|at|de))\s+(?:the\s+)?([^,;]+?))?\.?\s*")
_PLURAL_POST = re.compile(r"\b(owner|founder|president|director|partner|principal|manager|publisher|officer|chair)s\b")


def couple_slot(text, name, title, org=""):
    """(the line, the second person's full name) where two people who share a surname sign with one plural post: "- Sam and Alex Doe, Co-Owners, Mariposa Dairy Ltd." gives each of them Co-Owner. The line must hold nothing else, the post must be the claim's whole title in the plural, and a body after it must be the org."""
    want = [t for t in fold(clean_name(name)).split() if t.strip(".")]
    for line in _page_lines(text):
        m = _COUPLE.fullmatch(line)
        if not m or len(want) != 2 or fold(m.group(3)) != want[1] or want[0] not in (fold(m.group(1)), fold(m.group(2))): continue
        post = long_form(fold(m.group(4)))
        one = _PLURAL_POST.sub(r"\1", post)
        if one == post or one != long_form(fold(title)).strip(" .") or (m.group(5) and not _own(org, m.group(5))): continue
        return " ".join(line.split())[:300], f"{m.group(2)} {m.group(3)}"
    return "", ""


def french_slot(text, name, title, org=""):
    """"... avec Stéphane Brown, le président d'Euroverre": the article, the claim's whole title, then the org itself. After "de" the post could be someone else's ("le fils de ..."), so only a name that opens its sentence or follows avec, par, selon or et counts."""
    post = fold(title).strip(" .")
    if not post or not org: return ""
    rx = re.compile(name_regex(name).pattern)
    for line in _page_lines(text):
        for sent in _sentences(line):
            low = fold(sent)
            for m in rx.finditer(low):
                if not re.search(r"(?:^|\b(?:avec|par|selon|et))\s*(?:m\.|mme)?\s*$", low[:m.start()]): continue
                t = re.match(rf"\s*,?\s*(?:le|la)\s+{re.escape(post)}\s+(?:de la\s|de l'|du\s|des\s|de\s|d')\s*([^,:;!?]+?)\s*(?:[,:;!?.]|$)", low[m.end():])
                if t and _own(org, t.group(1)): return " ".join(sent.split())[:300]
    return ""


def title_slot(text, name, title, org=""):
    """A positive grammatical slot, not arbitrary words attached to a name.
    Unrecognised prose remains partial. This deliberately sacrifices recall:
    a title modifier or an unexplained continuation cannot establish a post.
    """
    rx = re.compile(name_regex(name).pattern, re.I)
    text = _no_leaders(re.sub(r" {40,}", " " * 40, text), rx)   # 20,000 spaces in a row took 4 seconds
    lines, opens = _page_lines(text, starts=True)
    # A bare post on a staff list took its unit from the heading above it ("Director/Senior Business Manager" under "The Workforce Development Center Team", Cincinnati State): the card prints the post alone.
    base, _, unit = title.rpartition(", ")
    bare_post = fold(base).strip(" .") if base and any((_STAFF_HEAD.fullmatch(re.sub(r"^The\s+", "", l.strip())) and fold(unit) in fold(l)) or (_UNIT_LINE.fullmatch(l.strip()) and fold(l.strip()) == fold(unit)) for l in text.split("\n")) else ""  # or under the unit's own heading line ("MDC WORKS Career Studio")
    def role(candidate, appt=False, exact=False):
        candidate = long_form(fold(candidate)).strip(" .")
        candidate = re.sub(r"^(?:the|a|an)\s+", "", candidate)
        if bare_post and candidate == long_form(bare_post): return True
        # "Founder, CEO" or "Co-founder and CEO": the founding is said first, the post after it.
        if not re.search(r"found", title, re.I): candidate = re.sub(r"^(?:co-?)?founder\s*(?:,|and|&)\s*", "", candidate)
        for part in re.split(r"\s*[;/]\s*", title):
            words = _title_words(part)
            if not words: continue
            # Stopwords and punctuation may vary, but the role's words stay in order.
            pat = r"[\s,&–—-]*(?:(?:of|for|the|and|at|in)\s+)*".join(re.escape(w) for w in words)
            m = re.match(pat + r"(?![\w'-])", candidate)
            if not m:
                # A second explicit post in a compound title belongs to the same name.
                prefix, sep, suffix = candidate.partition(" and ")
                if sep and _ROLE_RE.fullmatch(prefix) and role(suffix, exact=exact): return True
                continue
            tail = candidate[m.end():].strip()
            if not tail or tail == ".": return True
            if exact: continue   # nothing at all between the post and what follows it
            if re.fullmatch(r"since (?:19|20)\d\d\.?", tail): return True
            if HR_CODE.fullmatch(" " + tail.upper()): return True  # an org chart's position code after the post: "Dean Business & Workforce Development 297FA059" (Germanna)
            # A directory card's tags run on with no space after the comma: "Dean / Business & Workforce Development,Administration".
            if re.fullmatch(r",[a-z][a-z &-]{2,40}", tail): return True
            if tail.startswith(("|", "—", "–")) and "@" in tail: return True
            if _VERB_AFTER.match(tail): return True
            if re.match(r"[–—-]\s", tail) and _VERB_AFTER.match("," + tail[1:]): return True  # "Jane Doe – TCC's dean of workforce training – said"
            # An appointment sentence names the unit the post sits in: "... appointed Dean within the College of X."
            if appt and re.fullmatch(r",\s*[a-z][\w ,&'-]{2,80}\.?", tail): return True  # the unit's name continues past a comma
            if appt and re.fullmatch(r"(?:within|in|at)\s+(?:the\s+)?[\w ,&'-]{3,120}\.?", tail): return True
            # "... at Central Piedmont." / "... at the George Mason College of Public Health, was appointed ...": the place is the org itself.
            place, _, rest = tail.partition(",")
            at = re.fullmatch(r"(?:at|of|with|for)\s+(?:the\s+)?(.+?)\.?", place.strip())
            if at and (_own(org, at.group(1)) or _own(org, re.sub(r"\s+in\s+[a-z.]+(?:\s[a-z.]+)?$", "", at.group(1)))) and (not rest.strip(" .") or _VERB_AFTER.match("," + rest)): return True
            place, _, rest = tail.lstrip(",").partition(",")  # "Chief Learning Officer, Cuyahoga Community College"
            if tail.startswith(",") and _own(org, place) and len(place.split()) <= 8 and (not rest.strip(" .") or _VERB_AFTER.match("," + rest)): return True
            dot = re.fullmatch(r"[·•|]\s*(.+?)\.?", tail)   # "Founder, President & CEO · Foreseeson Technology Inc." under a speaker's name
            if dot and len(dot.group(1).split()) <= 8 and _own(org, dot.group(1)): return True
            # A title cut at 110 characters ends early: the rest of the post, then the org itself, with no comma between.
            cut = re.fullmatch(r"[\w&'’ -]{1,60}?(?:\s(?:at|of|with)\s+(?:the\s+)?([\w&'’ -]+?))?\.?", tail)
            if len(title) >= 100 and cut and cut.group(1) and _own(org, cut.group(1)): return True
            if len(title) >= 100 and org and re.fullmatch(r"[\w&'’ -]{1,60}\.?", tail) and set(re.findall(r"[a-z0-9]+", tail)) <= set(re.findall(r"[a-z0-9]+", fold(org))): return True
            # ... or just the rest of the post's own words: "... Executive Director of the Career" + " Connections Center" (UF's directory). Words that name an employer are not the post.
            if len(title) >= 100 and re.fullmatch(r"[\w&'’ -]{1,40}\.?", tail) and len(tail.split()) <= 4 and not re.search(r"\b(?:at|with|from|university|college|school|institute|inc|llc|ltd|corp|company|group|foundation|formerly|previously)\b", tail): return True
            acr = re.fullmatch(r"\(([a-z&]{2,10})\)\.?", tail)  # "Information Technology Services (ITS)": the initials of the post's last words
            if acr and "".join(w[0] for w in re.findall(r"[a-z]+", candidate[:m.end()]) if w not in ("of", "and", "the", "for"))[-len(acr.group(1).replace("&", "")):] == acr.group(1).replace("&", ""): return True
            if re.fullmatch(r",?\s*(?:at|on)\s+(?:\+?[\d(][\d ().-]{6,}\d|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)(?:\s+or\s+\S+)?\.?", tail): return True
            if org and re.fullmatch(r"(?:at|of|,)\s*" + re.escape(fold(org_core(org))) + r"(?:(?:" + _VERB_AFTER.pattern + r").*)?\.?", tail): return True
            # A short role may be followed by a department, or another role.
            extension = re.sub(r"^(?:of|for|and)\s+", "", tail)
            ws = set(re.findall(r"[\w-]+", extension))
            if tail.startswith(("of ", "for ", "and ")) and ws and ws <= POST_WORDS and not ws & {"emeritus", "emerita", "student", "member", "day"}: return True
            # "Vice President, Institutional Advancement and Workforce Development." (Middlesex): the unit after a comma, all post words, to the sentence's end.
            if re.fullmatch(r",\s*[a-z][a-z &-]{2,80}\.?", tail) and len(ws) <= 8 and ws and ws <= POST_WORDS and not ws & {"emeritus", "emerita", "student", "member", "day", "former", "retired", "assistant", "associate", "secretary"}: return True  # "Dean of Students, Executive Assistant": the dean's assistant
        return False
    toks = [t for t in fold(clean_name(name)).split() if len(t.strip(".")) > 1]
    # "She is Dean of Students." or "Doe is Dean of Students." straight after the sentence naming them.
    then = re.compile(rf"^(?:she|he|they|{re.escape(toks[-1]) if toks else 'she'})\s+(?:is|serves as|has been)\s+(.*)$", re.I)
    contact = re.compile(r"\s*(?:[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+?[\d(][\d ().-]{6,}\d)\s*$")
    def contact_line(line):
        # One item, or several on the one line: "jdoe@example.com (608) 555-0100" (Madison College's directory).
        item = r"(?:[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\[email\s*protected\]|\+?[\d(][\d ().-]{6,}\d)"
        return bool(re.fullmatch(r"\s*(?:(?:e-?mail|phone|tel|fax|contact)\b.*|" + item + r"(?:\s*[|,;/]?\s*" + item + r")*)\s*", line, re.I))  # "[email protected]": Cloudflare hides the address (Wake Tech, ASU)
    for i, line in enumerate(lines):
        # A directory row: "Jane Doe<TAB>Dean of Students<TAB>jdoe@example.com", nothing but contact cells after the post.
        if "\t" in line:
            cells = [c.strip() for c in line.split("\t") if c.strip()]
            if len(cells) > 1 and rx.search(cells[0]) and _alone(cells[0], rx.search(cells[0])) and role(cells[1]) and all(contact_line(x) for x in cells[2:]):
                return " ".join(line.split())[:300]
        sents = _sentences(line)
        for k, sent in enumerate(sents):
            m = rx.search(sent)
            if not m: continue
            if _alone(line, m) and _posts_first(lines, i):   # the post is the line above; the one below is the next person's
                if role(lines[i - 1]): return " ".join((lines[i - 1] + " " + sent).split())[:300]
                continue
            head, tail = sent[:m.start()].strip(), sent[m.end():].strip()
            # "Pictured: Jane Roe, Dean; Dr. Jane Doe, Vice President; Bob Poe, ...": a semicolon list, each entry its own slot.
            if ";" in head or re.match(r"(?:(?:Dr|Mr|Ms|Mrs|Prof)\.?\s+)?[A-Z][\w'’-]+(?:\s+[A-Z][\w.'’-]*){1,3},", tail.partition(";")[2].strip()):
                head = head.rpartition(";")[2].strip()
                tail = tail.partition(";")[0].strip()
            # '"...," said Dr. Jane Doe, Dean ...': what was quoted is not the slot; what follows "said" is.
            quoted = re.fullmatch(r"(?:.*[\"”’,]\s*)?" + _SAID + r"\s*(.*)", head, flags=re.I | re.S)
            if quoted: head = quoted.group(1).strip()
            head = re.sub(r"^(?:[—–-]+|(?:.*[\s,.])?(?:please\s+)?contact\b)\s*", "", head, flags=re.I | re.S).strip()  # "—Jane Doe, Dean", "contact Jane Doe, Dean, at ...", "visit the website or contact Jane Doe, Dean, at 555-..." (Century)
            head = re.sub(r"^(?:said\s+)?(?:Dr|Prof|Mr|Ms|Mrs)\.?$", "", head, flags=re.I).strip()
            if head.lower() == "said": head = ""
            raw = tail
            tail = re.sub(rf"^\s*{SUFFIX}", "", " " + tail).strip()  # "Sam Roe, Jr., Director, ..." (BMCC): the comma before Jr. too
            if tail != raw: tail = re.sub(r"^,\s*(?=(?:is|serves as|has been|was|currently)\b)", "", tail)  # "Alex Doe, Ph.D., serves as ..." (Alamo): no comma left before the verb
            tail = re.sub(r"^,?\s*(?:(?:Ph\.?\s?D\.?|Ed\.?\s?D\.?|MBA|M\.?D\.?),?\s*)+", "", tail, flags=re.I)
            tail = _CREDS.sub("", tail)
            if not head:
                value = re.sub(r"^(?:[,|–—-]\s*|(?:currently\s+)?(?:(?:has been|was|is) (?:appointed|named|promoted|elevated) (?:as |to )?|(?:is|serves as|has been)\s+))", "", tail, count=1, flags=re.I)
                value = _THEIR.sub("", value)
                own = re.match(r"((?:[\w&.-]+\s+){0,4}[\w&.-]+)['’]s\s+(?:\([A-Z]{2,8}\)\s+)?", value)   # the initials in brackets too: "Northcentral Technical College's (NTC) dean"
                initials = "".join(w[0] for w in re.findall(r"[a-z0-9]+", fold(org)) if w not in ("of", "the", "and", "for", "at"))
                # "CCAC's Vice President ..." / "MCC's Vice President ...": the org's own initials own the post too.
                orgpre = re.match(r"((?:[A-Z][\w&.'’-]*\s+){0,5}(?:College|University|Institute))\s+(?=[a-z])", value)  # "Alex Doe, Palm Beach State College dean of workforce education and development, has been selected" (a PBSC news story): the org's own name, then its post in lowercase
                bare_value = value[orgpre.end():] if orgpre and org and _own(org, orgpre.group(1)) and set(re.findall(r"[a-z0-9]+", fold(orgpre.group(1)))) <= set(re.findall(r"[a-z0-9]+", fold(org))) | {"the"} else ""   # tried after the whole: a title that keeps the org ("George Mason University vice president for research") still matches as printed
                if own and _own(org, own.group(1)) and (set(re.findall(r"[a-z0-9]+", fold(own.group(1)))) <= set(re.findall(r"[a-z0-9]+", fold(org))) | {"the"} or (len(initials) > 1 and fold(own.group(1)).replace(".", "") in {initials} | org_initials(org))): value = value[own.end():]
                acrpre = re.match(r"([A-Z]{3,8})\s+(?=[A-Za-z])", value)   # "said Alex Doe, NICC economic development services director.": the college's initials, then its post
                if not bare_value and acrpre and acrpre.group(1).lower() in org_initials(org): bare_value = value[acrpre.end():]
                appt = bool(re.match(r"(?:(?:has been|was|is) (?:appointed|named|promoted|elevated)\b)", tail, re.I))
                if tail and (role(value, appt) or bare_value and role(bare_value, appt)): return " ".join(sent.split())[:300]
                # "Jane Doe (Dean of Students)": the whole rest of the sentence in brackets.
                inner = re.fullmatch(r"\(([^()]*)\)\.?", tail)
                if inner and role(inner.group(1)): return " ".join(sent.split())[:300]
            # "Our Dean of Students, Jane Doe, welcomes you.": the post, then the name set off by commas, then a verb.
            lead = re.fullmatch(r"(?:our|the|its)\s+(.*?),", head, flags=re.I)
            if lead and role(lead.group(1)) and (_VERB_AFTER.match(fold(tail)) or re.match(r",\s*(?:welcomes|invites|greets|hosts|encourages)\b", tail)): return " ".join(sent.split())[:300]
            ws = head.rstrip(":").split()
            # "Assoc. / Dean of Students Jane Doe" and "said Interim" over "Dean of Students Jane Doe": the cut left the rank behind.
            if m.start() and _RANK_END.search((sents[k - 1] if k else lines[i - 1] if i else "")[-40:]): ws = []
            before = bool(ws) and any((j == 0 or _own(org, " ".join(ws[:j]))) and role(" ".join(ws[j:])) for j in range(min(5, len(ws))))
            # "said Vice President of X Jane Doe." (Clinton CC) ends at the full stop, the post right against the name: "the Dean of Students, assisted by Jane Doe." is someone else's.
            if ws and tail == "." and any((j == 0 or _own(org, " ".join(ws[:j]))) and role(" ".join(ws[j:]), exact=True) for j in range(min(5, len(ws)))): return " ".join(sent.split())[:300]
            if before and (not tail or re.fullmatch(r"(?:opened the event|spoke)\.?|\((?:pictured|left|right|cent(?:er|re)|above|below|top|bottom|front|back|middle|seated|standing)\b[^()]*\)\.?|,?\s*" + _SAID + r"\b.*|(?:" + _VERB_AFTER.pattern + ").*", tail, re.I | re.S)):
                return " ".join(sent.split())[:300]
            # A sentence with no post of its own, then "She is Dean of Students." with nobody else named between.
            if not _ROLE_RE.search(sent):
                for j in range(k + 1, min(k + 3, len(sents))):
                    later = sents[j]
                    if rx.search(later) or _others(later, (0, 0), _title_words_of(title, org)): break
                    t = then.match(later.strip())
                    if t and role(t.group(1)): return " ".join(" ".join(sents[k:j + 1]).split())[:300]
            # A name alone on its line (bar an address or phone) takes the line under it, or else the line over it,
            # but over only when nothing under it reads as another post and the line above that isn't someone else.
            bare = contact.sub("", sent)
            bare = re.sub(rf"\s*\(\s*{_PRONOUN_WORD}(?:\s*/\s*{_PRONOUN_WORD})+\s*\)\s*$", "", bare, flags=re.I)  # "Jane Doe (she/her)": the pronouns are no part of the line
            if _alone(bare, rx.search(bare) or m):
                # Blocks that print the post above the name: "Vice President, Student Success" / "Alex Doe" / blank / "Vice President, Workforce Development" / "Sam Roe". The post over the name, in its block, is theirs; the one past the blank line is the next person's (JCCC's cabinet page).
                if i and not opens[i] and (i + 1 == len(lines) or opens[i + 1]) and _LINE_ROLE.match(lines[i - 1]) and len(lines[i - 1]) < 160 and (i < 2 or opens[i - 1]):
                    # "Vice President, Student Success and Engagement/Chief Student Affairs Officer (CSAO)": two posts, either one theirs.
                    if role(lines[i - 1]) or any(role(x) for x in re.split(r"\s*/\s*", lines[i - 1]) if x): return " ".join((lines[i - 1] + " " + sent).split())[:300]
                    continue
                if _post_above(lines, opens, i):
                    if role(lines[i - 1]): return " ".join((lines[i - 1] + " " + sent).split())[:300]
                    continue
                if i and not opens[i] and i + 1 < len(lines) and opens[i + 1] and _next_rows_post(lines[i + 1:i + 5], opens[i + 1:i + 5]): continue
                nxt = i + 1
                while nxt < len(lines) and _PRONOUN_LINE.fullmatch(lines[nxt]): nxt += 1
                below = lines[nxt] if nxt < len(lines) else ""
                # A card's post may run on into its email or phone on the same line.
                post = below
                while True:
                    end = contact.search(post)
                    # A phone has at least ten digits; "1998-2004" is a term of office, not a number to ring.
                    if not end or ("@" not in end.group() and (len(re.sub(r"\D", "", end.group())) < 10 or re.fullmatch(r"\s*(?:19|20)\d\d\s*[-–]\s*(?:19|20)?\d\d\s*", end.group()))): break
                    post = post[:end.start()].rstrip(" |,;")
                if below and role(post): return " ".join((sent + " " + below).split())[:300]
                # A card splits the post over two lines: "Dean" then "Business & Workforce Development,Administration".
                two = lines[nxt + 1] if nxt + 1 < len(lines) else ""
                if below and two and not contact_line(below) and not contact_line(two) and not _alone_name(two) and len(below.split()) <= 8 and role(below + " " + two):
                    return " ".join((sent + " " + below + " " + two).split())[:300]
                # ... with the rank printed after the post: "Director, Senior," / "Career and Professional Development Services" (ASU's profile pages).
                inv = re.fullmatch(r"([^,]+),\s+(Senior|Associate|Assistant|Executive|Interim|Acting|Deputy|Managing)\s*,?", below)
                if inv and two and not contact_line(two) and not _alone_name(two) and role(f"{inv.group(2)} {inv.group(1)}, {two}"):
                    return " ".join((sent + " " + below + " " + two).split())[:300]
                # The name's own line may carry its email ("Alex Doe jdoe@example.com"): the card ends there, so the post over it is theirs (TCNJ).
                ends = not below or contact_line(below) or (bare.strip() != sent.strip() and "@" in sent)
                if ends and i and role(lines[i - 1]) and not (i > 1 and _alone_name(lines[i - 2])):
                    return " ".join((lines[i - 1] + " " + sent).split())[:300]
                # ... or over two lines, the post then its unit: "Associate Director" / "Employer Relations" / "Alex Doe jroe@example.com".
                if ends and i > 1 and not contact_line(lines[i - 1]) and not contact_line(lines[i - 2]) and len(lines[i - 1].split()) <= 8 and not _ROLE_RE.search(lines[i - 1]) and role(lines[i - 2] + ", " + lines[i - 1]) and not (i > 2 and _alone_name(lines[i - 3])):
                    return " ".join((lines[i - 2] + " " + lines[i - 1] + " " + sent).split())[:300]
    # A directory card that prints "Last, First M" on its own line, then the email, then the post (Wake Tech's /directory/dept/ pages).
    for i, line in enumerate(lines):
        lf = _STACKED_LAST_FIRST.fullmatch(line.strip())
        if not lf or not rx.fullmatch(f"{lf.group(2)} {lf.group(1)}"): continue
        rest = [x.strip() for x in lines[i + 1:i + 5]]
        while rest and contact_line(rest[0]): rest.pop(0)
        if rest and (role(rest[0]) or (len(rest) > 1 and not contact_line(rest[1]) and not _STACKED_LAST_FIRST.fullmatch(rest[1]) and role(rest[0] + ", " + rest[1]))):
            return " ".join((line + " " + " ".join(rest[:2])).split())[:300]
    return ""


def _other_rank(low, role, words):
    """The post the page really gives, when the claim's first role word only shows up as part of a different one: Assistant Director for Director, Assistant to the Dean for Dean."""
    if not role: return ""
    w = re.escape(role[0])
    prefix = rf"\b(?:(?:{_RANK_BELOW})[ -]+|(?:(?:special )?assistant|secretary|advis[eo]r) to (?:the )?)(?={w}\b)"
    uses = len(re.findall(rf"\b{w}\b", low))
    found = [m for m in re.finditer(prefix, low) if not set(m.group().replace("-", " ").split()) & set(words)]
    return (found[0].group() + role[0]).strip() if found and len(found) == uses else ""


def title_near(text, name, title, org=""):
    """(share, quote) as title_on gives them."""
    return title_on(text, name, title, org)[:2]


ORG_NOISE = set("the of and a at for in inc llc ltd corp corporation company college colleges university community institute school state district system center technical suny cuny".split())


def org_core(org):
    """The organisation itself from a label like 'Triton College (IL)' or 'Duke University Career Center'."""
    o = re.sub(r"\([^)]*\)", " ", org)
    o = re.split(r"\s[–—-]\s|,", o)[0]
    m = re.match(r"(.*?\b(?:College|University|Institute of Technology)(?:\s+of\s+[A-Z][\w-]+)?)\b", o)
    return " ".join((m.group(1) if m else o).split())


_LEGAL_FORM = re.compile(r"(?:[\s,]+(?:inc|ltd|llc|corp|corporation|limited|ltee)\b\.?)+\s*$")


def names_org(org, text):
    low = fold(text)
    if fold(org) in low or fold(org_core(org)) in low: return True
    bare = _LEGAL_FORM.sub("", fold(org_core(org)))   # a story says "Acme Dairy", not "Acme Dairy Ltd."; one word alone ("Target Corp.") could be any word
    return len(bare.split()) > 1 and bool(re.search(rf"(?<!\w){re.escape(bare)}(?!\w)", low))


def org_words(org):
    """The distinctive words of an organisation's name: 'Harper' for Harper College, 'american' for American University."""
    return [t for t in re.findall(r"[a-z0-9]+", fold(org_core(org))) if t not in ORG_NOISE] or re.findall(r"[a-z0-9]+", fold(org_core(org)))


def org_words_in(text, org):
    """Does the text name the organisation by its distinctive words? A staff newsletter says "Harper", not "Harper College"."""
    low = fold(text)
    return all(re.search(rf"\b{re.escape(w)}\b", low) for w in org_words(org))


def unit_words(title, org=""):
    """The words naming a person's unit in their title: 'workforce development' for a Vice President of Workforce Development at Temple College."""
    skip = RANK | _BODY | set(org_words(org)) | set("director dean head manager coordinator officer chief provost chair lead founding executive".split())
    return [w for w in _title_words(title) if w not in skip and len(w) > 2]


def names_unit(text, title, org=""):
    """Does the text name the person's unit: two of its words, or its one word ('Career Services' through the initiative)?"""
    words = unit_words(title, org)
    if not words: return False
    low = fold(text)
    hits = sum(bool(re.search(rf"\b{re.escape(w)}\b", low)) for w in set(words))
    return hits >= min(2, len(set(words)))


def org_near(text, name, org, window=300):
    """Is the organisation named close to the person, by the distinctive words of its name? A long page can name the college and also a panel of people from elsewhere."""
    low = fold(text)
    words = [t for t in re.findall(r"[a-z0-9]+", fold(org_core(org))) if t not in ORG_NOISE] or re.findall(r"[a-z0-9]+", fold(org_core(org)))
    # Its initials count too: High Point's blog calls its VP "HPU's vice president" (Alex Doe).
    initials = "".join(t[0] for t in re.findall(r"[a-z0-9]+", fold(org_core(org))) if t not in ("the", "of", "and", "at", "for", "in"))
    for m in name_regex(name).finditer(low):
        near = low[max(0, m.start() - window):m.end() + window]
        if all(re.search(rf"\b{re.escape(w)}\b", near) for w in words): return True
        if len(initials) >= 3 and re.search(rf"\b{initials}\b", near): return True
    return False


# Words a college post is made of. Any other capitalised word in a title is probably another employer: Intel Vice President, Chancellor of the Ohio Department.
POST_WORDS = set("""advisory board ceo cto coo cfo cso cio cmo founder co-founder cofounder chairman chairwoman non-executive adviser secretary controller head academic academics academy accreditation adult advancement advising advisor affairs ai analytics applied art arts assessment assistant associate business campus career careers center centre chair chancellor chief college colleges commerce community computer computing continuing corporate council counseling credit curriculum data dean deputy design development digital director distance district division early economic education educational elearning emerging employer employers engagement engineering enrollment enterprise entrepreneurship executive experiential extended external faculty finance founding future general global grants graduate health higher human humanities hub information initiatives innovation institute institutional instruction instructional interim internships it job jobs language leadership learning liberal library life manager management manufacturing marketing math mathematics medical officer office online operations opportunity outreach partner partners partnership partnerships planning policy president principal professional program programs provost readiness regional research resources science sciences school senior services skills social stem strategic strategy student students studies success superintendent support sustainability systems talent teaching technical technologies technology trades training transfer transformation trade trustees university vice workforce acting and at for in of on the to with""".split())


DEGREES = {"phd", "mba", "mph", "ma", "ms", "md", "edd", "jd", "dba", "cpa"}
_POST_HEAD = r"(?:(?:Senior|Executive|Associate|Assistant|Deputy|Global|Regional|National|Group)\s+)*(?:Vice President|President|Vice Chancellor|Chancellor|Director|Chief|Dean|Provost|CEO|CIO|CTO|Manager|Head)\b"
_ORG_END = r"(?:College|University|Institute|Inc|LLC|Ltd|Corp|Corporation|Company|Networks|Systems|Technologies|Foundation|Federation|Association|Society|Agency|Commission|Department|Board|Council)"


_CHIEF = r"(?:Chief\s+(?:[A-Z][\w&-]*\s+){1,3}?Officer|CEO|CTO|COO|CFO|CIO|CSO|CMO|Managing Director|(?:Co-?)?[Ff]ounder)"


def elsewhere(title, org):
    """The other employer a title names, or '': in front of the post (Intel Vice President), as its last part (director, Oracle) or after it (Chancellor of the Ohio Department of Higher Education). Words of the post itself don't count, known or not."""
    own = set(re.findall(r"[a-z0-9]+", fold(org)))
    initials = "".join(t[0] for t in re.findall(r"[a-z0-9]+", fold(org)) if t not in ("the", "of", "and", "at", "for", "in"))
    title = re.sub(r"['’]s\b", "", title)
    def caps(part): return re.findall(r"[A-Z][\w&-]*", part)
    def foreign(part):
        for w in caps(part):
            low = fold(w)
            if low not in own and low != initials and low not in POST_WORDS and low not in DEGREES and low not in ORG_NOISE: return w
        return ""
    m = re.match(rf"((?:[A-Z][\w&.-]*\s+){{1,3}}?){_POST_HEAD}", title)
    if m and not re.search(r"\bCampus\b", m.group(1)) and foreign(m.group(1)): return foreign(m.group(1))
    m = re.search(rf"\b(?:of|at|with|for)\s+(?:the\s+)?((?:[A-Z][\w&.-]*\s+){{1,4}}?{_ORG_END})\b", title)
    if m and foreign(m.group(1)): return foreign(m.group(1))
    # A chief runs a whole company, so what follows names it, whatever its name ends in: "Chief Technology Officer of UKBIC".
    m = re.search(rf"\b{_CHIEF}\s+(?:of|at)\s+(?:the\s+)?((?:[A-Z][\w&.-]*\s*){{1,4}})", title)
    if m and foreign(m.group(1)): return foreign(m.group(1))
    parts = [p.strip() for p in title.split(",")[1:] if p.strip() and fold(p.strip()) not in DEGREES]
    if parts:
        last = parts[-1]
        names_employer = re.search(rf"\b{_ORG_END}\.?$", last) or not any(fold(w) in POST_WORDS for w in re.findall(r"[A-Za-z][\w&-]*", last))
        if names_employer and foreign(last): return foreign(last)
    # Another university's acronym anywhere in the title: "director of the CSU San Marcos Career Center" filed under San Diego State.
    # Only acronyms shaped like a university's (SDSU, GMU, UCLA), not a system (CUNY): a donor-named "Magner Career Center" is a plain word and stays.
    for acr in re.findall(r"\b(?:[A-Z]{1,4}U|U[A-Z]{1,4})\b", title):
        low = acr.lower()
        if acr in UNI_ACRONYM_NOT or low in own or (initials and (initials.startswith(low) or low.startswith(initials))): continue
        return acr
    return ""


UNI_ACRONYM_NOT = {"UX", "UI", "US", "USA", "UK", "UN", "UAV", "UAS", "GUI", "EU", "ESU"}


def org_initials(org):
    """The initials a college goes by, with and without its possessive: Prince George's Community College is PGCC, not PGSCC (a workforce head, in a review)."""
    out = set()
    for o in (re.sub(r"['’]s\b", "", org or ""), org or ""):
        i = "".join(t[0] for t in re.findall(r"[a-z0-9]+", fold(o)) if t not in ("the", "of", "and", "at", "for", "in"))
        if len(i) >= 2: out.add(i)
    # A capital inside a word counts too: NorthWest Arkansas Community College is NWACC. Not after Mc, Mac, De, Du, La, Le: McHenry's is MCC.
    camel = re.sub(r"\b(?!(?:Mc|Mac|De|Du|La|Le)[A-Z])([A-Z][a-z]+)(?=[A-Z][a-z])", r"\1 ", org or "")
    if camel != (org or ""): out |= org_initials(camel)
    short = re.search(r"\(([A-Z][A-Z&]{1,7})\)", org or "")   # the short name it gives itself: "Recharge Vehicule Electrique (RVE)"
    if short: out.add(short.group(1).lower())
    return out


# A catalog's degree line under a name is not an employer: "MA, Art, U Iowa, IA", "BS Arkansas State University", "PhD, Brown University" (four rows of a review).
DEGREE_LINE = re.compile(r"(?:A\.?A|A\.?S|AAS|AAA|B\.?A|B\.?S|BSN|BSc|BFA|BBA|M\.?A|M\.?S|MSc|M\.?B\.?A|M\.?Ed|MFA|MPA|MPH|MSW|MSN|Ed\.?D|EdS|Ph\.?D|J\.?D|DBA|DNP)\.?(?:[ ,]|$)")
# An org chart's next heading names a group of posts, not a body: "Workforce Project Managers" (a workforce head, #14).
GROUP_HEADING = re.compile(r"\b(?:Managers|Directors|Coordinators|Specialists|Advisors|Advisers|Deans|Officers|Assistants|Analysts|Navigators|Coaches|Staff|Team)$")


def not_a_body(label, title, org):
    """Why a label read as another employer is none, or '': a degree line, a heading over a group of posts, the person's own unit (every word is in their title: "Career Experiences" for its director, #16), or the college's own initials."""
    label = (label or "").strip(" ,.;:|-–—")
    if DEGREE_LINE.match(label): return "degree"
    if GROUP_HEADING.search(label): return "heading"
    words = set(re.findall(r"[a-z0-9]+", fold(label))) - ORG_NOISE
    if words and words <= set(re.findall(r"[a-z0-9]+", fold(title or ""))): return "own unit"
    if fold(label).replace(" ", "") in org_initials(org): return "initials"
    return ""


GENERIC_EMPLOYER = {"organization", "organisation", "employer", "company", "webinars", "webinar", "events", "summit"}  # a heading or label, not a body


def employer_after(text, name, org, window=120):
    """The outside body the page gives right after this person's post ("Alex Doe, senior director at ASPPH"), or ''."""
    own = set(re.findall(r"[a-z0-9]+", fold(org)))
    initials = "".join(t[0] for t in re.findall(r"[a-z0-9]+", fold(org)) if t not in ("the", "of", "and", "at", "for", "in"))
    rx = re.compile(name_regex(name).pattern, re.I)
    # Accents and spacing off as fold does, but capitals kept: they are how an employer shows.
    plain = " ".join("".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).replace("’", "'").split(" "))
    plain = re.sub(r"(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)*", "; ", plain)  # "contact NAME, POST, at" an email address: where to write, not an employer, and the reading stops there (Jackson College)
    for m in rx.finditer(plain):
        tail = re.split(r"[.;:!?\n“”\"]", plain[m.end():m.end() + window + 60])[0]   # the body may run past the window: cut at it, "at the Magner" read as an outside employer where the page says "at the Magner Career Center", Brooklyn's own
        at = re.search(r"\bat\s+(?:the\s+)?([A-Z][\w&-]*(?:\s+[A-Z][\w&-]*)*)", tail)
        if not at or at.start() >= window: continue
        # "Alex Doe at the Mathematics Genealogy Project" (a reference title) gives no post, so no employer.
        if not _ROLE_RE.search(tail[:at.start()]): continue
        words = [fold(w) for w in at.group(1).split()]
        if at.group(1).lower() == initials or at.group(1).lower() in org_initials(org) or set(words) & (own - ORG_NOISE) or set(words) <= GENERIC_EMPLOYER: continue
        # "at the College", "at Downtown Campus": a place within, not another employer.
        if set(words) & {"campus", "center", "centre", "school", "office", "department"} or all(w in ORG_NOISE or w in POST_WORDS for w in words): continue
        return at.group(1)
    return ""


def employer_before(text, name, org, window=90):
    """The other employer named in front of this person's post ("Intel Corporation (Intel) Vice President of Government Relations Alex Doe"), or ''."""
    rx = re.compile(name_regex(name).pattern, re.I)
    plain = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).replace("’", "'")
    for m in rx.finditer(plain):
        seg = re.sub(r"(?:Dr|Prof|Mr|Ms|Mrs|Mx)\.?\s*$", "", plain[max(0, m.start() - window):m.start()])
        seg = re.split(r"[.;:!?,\n“”\"]", seg)[-1]
        seg = re.sub(r"\([^)]*\)\s*", "", seg)
        seg = re.sub(r"^(?:[^A-Z]*\s)?(?=[A-Z])", "", seg).strip()
        # "Request Executive Vice Chancellor Alex Doe": a sentence's first word, not an employer.
        seg = re.sub(r"^(?:Request|Invite|Contact|Meet|Ask|Email|Call|Join|Welcome|Congratulations|Thanks|Thank|Former|New|Our|The|By|With|From|When|While|Then|According|Said|Says)\s+", "", seg)
        if not seg: continue
        head = re.match(rf"((?:[A-Z][\w&.-]*\s+){{1,3}}?){_POST_HEAD}", seg)
        if not head or re.search(r"\bCampus\b", head.group(1)): continue
        other = elsewhere(seg, org)
        if other: return other
    return ""


_NOT_EMPLOYER = re.compile(r"\b(?:e-?mail|phone|tel|fax|contact|bio|biography|read more|view|profile|website|office|hours|campus|department|dept|division|college|school|center|centre|institute|program|programs|services|affairs|admissions|registrar|finance|marketing|communications|advancement|athletics|library|operations|administration|enrollment|development|education|research|studies|sciences|arts|engineering|business|law|medicine|nursing|students?|faculty|staff|board|team|committee|council|emeritus|emerita)\b", re.I)


GREETING = re.compile(r"(?:Meet|About|Contact|Email|E-mail|Message|Call|Book|Schedule|Connect with|Read more about|Learn more about|More about|View|See|Visit|Chat with)\b", re.I)
SITE_NOTICE = re.compile(r"(?:Attention|Notice|Alert|Warning|Important|Note|Reminder|Announcement|Update|Please Note)s?\s*[!:.]*", re.I)
_UNIT_OF = re.compile(r"(?:College|School|Division|Department|Office|Center|Centre|Faculty)\s+(?:of|for)\s+[A-Z]")


def own_unit(label, org):
    """On the organisation's own site, a line under a post that is shaped like one of its units: a university's "College of Natural Sciences" (UT's career leadership page), or a unit named in post words but one ("Career and Transfer Pathways", HCCC's directory)."""
    label = label.strip(" ,.;:|-–—")
    if _UNIT_OF.match(label) and re.search(r"\bUniversity\b", org) and not names_org(org, label): return True  # a college of a university; a college's own page that names "College of Charleston" is another body
    words = re.findall(r"[a-z]+", fold(label))
    return len(words) >= 3 and sum(w not in POST_WORDS for w in words) <= 1 and not re.search(r"\b(?:Inc|LLC|Ltd|Corp|Corporation|Company|Group|Bank|Partners|University|College|Institute|School)\b", label)  # "University of Ohio" under a Duke dean is another body


def employer_listed(text, name, org, official=False):
    """The other body printed straight after a person's name and post: "Alex Doe / Senior Vice President / Wabash" on three lines, or "Jane Doe, Vice President, Intel". Offices and departments of the org don't count, nor, on its own site (`official`), a line shaped like one of its units (own_unit)."""
    own = set(re.findall(r"[a-z0-9]+", fold(org))) - ORG_NOISE
    initials = "".join(t[0] for t in re.findall(r"[a-z0-9]+", fold(org)) if t not in ("the", "of", "and", "at", "for", "in"))
    rx = re.compile(name_regex(name).pattern, re.I)
    own_name = {t for t in re.findall(r"[a-z]+", fold(clean_name(name))) if len(t) > 2}
    def foreign(label):
        if label.rstrip().endswith(":") or re.search(r"\w/\w", label): return ""  # a directory field label ("Number:", Bucks's cards) or a menu entry ("Presentations/Workshops"), not a body
        label = label.strip(" ,.;:|-–—")
        words = label.split()
        if not 1 <= len(words) <= 5 or not words[0][0].isupper() or label.lower() == initials: return ""
        if DEGREE_LINE.match(label) or GROUP_HEADING.search(label) or label.lower() in org_initials(org): return ""
        if official and own_unit(label, org): return ""
        if SITE_NOTICE.fullmatch(label): return ""  # a browser banner under the last staff entry (Broward: "Attention!")
        if GREETING.match(label) or set(re.findall(r"[a-z]+", fold(label))) & own_name: return ""  # a link to the person's own profile: "Meet Alex", "Email Sam", "Sam's calendar" (Kogod staff page)
        low = set(re.findall(r"[a-z0-9]+", fold(label)))
        if low and low <= POST_WORDS | ORG_NOISE | GENERIC_EMPLOYER | {"counsel"}: return ""  # the person's own unit or second post: "Technology Transfer", "Associate General Counsel"
        if _SCHOOL.search(fold(label)) and not names_org(org, label) and not low <= POST_WORDS: return label
        if not low or low & own or _ROLE_RE.search(label) or _NOT_EMPLOYER.search(label) or re.search(r"\d|@", label) or low <= NOT_NAME | ORG_NOISE: return ""
        if (who := re.fullmatch(rf"{HONOR}({LINE_NAME})({SUFFIX})", label)) and who.group(2) and plausible_name(who.group(1)): return ""  # the next card's person, letters and all: "Bob Roe, MBA"
        return "" if plausible_name(label) and len(words) in (2, 3) and not re.search(r"\b(?:Inc|LLC|Ltd|Corp|Corporation|Company|Group|Bank|Partners)\b", label) else label
    lines = _page_lines(text)
    def card_tag(label):
        """On the organisation's own site, a word printed over every card (a button's "TOUCH") falls under the card before it too. Its first use stands over a name and under no post; a speaker's employer first shows under a post."""
        k = lines.index(label)
        return official and lines.count(label) >= 3 and k + 1 < len(lines) and _alone_name(lines[k + 1]) and not (k and _ROLE_RE.search(lines[k - 1]))
    for i, line in enumerate(lines):
        m = rx.search(line)
        if not m: continue
        if _alone(line, m) and i + 2 < len(lines) and card_tag(lines[i + 2]): continue
        if _alone(line, m) and i + 2 < len(lines) and _ROLE_RE.search(lines[i + 1]) and foreign(lines[i + 2]): return lines[i + 2]
        parts = re.split(r"\s*(?:,|\s[|–—-]\s)\s*", re.sub(rf"^{SUFFIX}", "", line[m.end():]))
        parts = [p for p in parts if p.strip()]
        if len(parts) == 2 and _ROLE_RE.search(parts[0]) and foreign(parts[1]): return parts[1]
    return ""


def same_first_name(a, b):
    """Jacqui and Jacqueline, Chris and Christopher, Jenny and Jennifer: the short form, without a pet ending (-i, -ie, -y), starts the long one. A plain cut needs 3 letters more (Dan, Daniel), so Jane and Janet, Paul and Paula stay two people."""
    if a == b: return True
    s, l = sorted((a, b), key=len)
    stem = re.sub(r"(?:ie|ey|i|y)$", "", s)
    if stem != s and len(stem) >= 3 and l.startswith(stem) and len(l) > len(s): return True
    return len(s) >= 3 and l.startswith(s) and len(l) - len(s) >= 3


def same_person(a, b):
    """Sam Roe and Sam Q. Roe: same first name, and all of the shorter name is in the longer one. The first name may be a short form of the other (Kate and Katherine Poe)."""
    x, y = ([t for t in fold(clean_name(n)).split() if len(t.strip(".")) > 1] for n in (a, b))
    if len(x) < 2 or len(y) < 2 or not same_first_name(x[0], y[0]): return False
    return set(x[1:]) <= set(y[1:]) or set(y[1:]) <= set(x[1:])


BOILERPLATE = re.compile(r"live chat|powered by|was used for|ai[- ]generated|generated (?:by|with)|chatbot|cookies?\b|this site|this website", re.I)


_EVENT = re.compile(r"(?:\b[A-Z][\w&'-]*\s+){0,4}\b(?:Symposium|Conference|Summit|Forum|Workshop|Expo|Showcase|Festival|Webinar|Colloquium|Hackathon|Pitch Competition)\b(?:\s*[:\u2013-]\s*(?:[A-Z&][\w&'-]*\s*){1,8})?")
def without_events(text):
    """Event and programme titles ("RISE Symposium: Research Innovation & Scholarship Exchange") name no one's job: blank them before looking for a signal word."""
    return _EVENT.sub(lambda m: " " * len(m.group(0)), text)

def without_boilerplate(text):
    """The text with the site's own small print taken out: "This site's live chat uses AI" says nothing about anyone there."""
    return "".join(s for s in re.split(r"(?<=[.!?\n])", text) if not BOILERPLATE.search(s))


EVENT_URL = re.compile(r"summit|conference|speakers?\b|keynote|agenda|symposium|webinar", re.I)


def _spells(label, org):
    """Is the site label built from the name's words in order, a piece of each: ufl for University of Florida, but not usf?"""
    toks = re.findall(r"[a-z0-9]+", fold(org))
    optional = {"the", "of", "and", "at", "for", "in"}
    def walk(rest, i):
        if not rest: return all(t in optional for t in toks[i:])
        if i == len(toks): return False
        if toks[i] in optional and walk(rest, i + 1): return True
        return any(toks[i].startswith(rest[:n]) and walk(rest[n:], i + 1) for n in range(len(rest), 0, -1))
    return len(label) >= 3 and walk(label, 0)


_SCHOOL = re.compile(r"\b(?:colleges?|university|institute of technology)\b")


def _rival_school(toks, org, text):
    """miami.edu is spelled like Miami University but belongs to the University of Miami; only the page can tell. True if it names a differently-shaped school of that word more than this one."""
    core = " ".join(toks)
    low = fold(text)
    own = fold(org_core(org))
    if not _SCHOOL.search(own) or len(toks) != 1: return False
    forms = re.findall(rf"\b(?:{re.escape(core)} (?:college|university|state)|(?:university|college) of {re.escape(core)})\b", low)
    rival = sum(f != own for f in forms)
    return rival > sum(f == own for f in forms)


def _rival_initials(org, initials, text):
    """msu.edu fits Mississippi State University by its letters, but the site says Michigan State University. True if the page spells those letters as another name more often than as this one."""
    own = fold(org_core(org))
    joins = {"of", "the", "and", "at", "for", "in"}
    rival = mine = 0
    for run in re.findall(r"[A-Z][\w.&'-]*(?:\s+(?:(?:of|the|and|at|for|in)\s+)*[A-Z][\w.&'-]*)+", text):
        words = run.split()
        for i in range(len(words)):
            if words[i].lower() in joins: continue
            got, j = "", i
            while j < len(words) and len(got) < len(initials):
                if words[j].lower() not in joins: got += words[j][0].lower()
                j += 1
            if got != initials: continue
            if fold(" ".join(words[i:j])).rstrip(".,") == own: mine += 1
            else: rival += 1
    return rival > mine


_SCHOOL_WORD = re.compile(r"\b(?:colleges?|university|school|institute|campus)\b")


def other_school_page(org, url, title):
    """True when a page sits on another college's or school's part of a shared domain: a subdomain (not www) that doesn't spell the org, on a domain that names only part of the org or none of it, whose title names a college or school but none of the org's words the domain doesn't spell.
    Reynolds' site was guessed as vccs.edu, Virginia's system domain, so Alex Doe on es.vccs.edu ("President's Office - Eastern Shore Community College") was filed as Reynolds'; Sam Roe on gsep.pepperdine.edu ("... Pepperdine Graduate School of Education and Psychology") was filed under Seaver College. A domain that is the whole org's (asu.edu for Arizona State University, harper.edu for Harper College) keeps every subdomain."""
    if not org or not title: return False
    host = domain_of(url)
    reg = registrable(host)
    if not host.endswith("." + reg): return False
    sub = host[:-len(reg) - 1].split(".")[-1]
    if re.fullmatch(r"www\d*", sub): return False
    label = re.sub(r"[^a-z0-9]", "", reg.split(".")[0])
    toks = re.findall(r"[a-z0-9]+", fold(org).lower())
    words = [w for w in toks if w not in ORG_NOISE and len(w) > 2]
    rest = [w for w in words if w not in label]
    if not rest or label == "".join(words): return False
    if len(rest) == len(words) and _abbrev(label, [x for x in toks if x not in ("the", "of", "and", "at", "for", "in")]): return False  # ufl.edu, asu.edu: the org's own short name, so warrington.ufl.edu is still the University of Florida's
    if any(sub == w or sub.startswith(w) or w.startswith(sub) and len(sub) >= 4 for w in words): return False  # the college's own subdomain: reynolds.vccs.edu, seaver.pepperdine.edu
    t = fold(title).lower()
    if len(rest) == len(words) and label in {x.replace("-", "") for x in re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)*", t)}: return False  # the title names the domain's owner, which spells none of the org: "School of Nursing | Tri-C" is Cuyahoga's
    return bool(_SCHOOL_WORD.search(t)) and not any(re.search(rf"\b{re.escape(w)}\b", t) for w in rest)


def _abbrev(label, toks):
    """Can the label be spelled from the starts of these words, in order, skipping some (ufl from University of Florida, asu from Arizona State University)?"""
    if not label: return True
    if not toks: return False
    t = toks[0]
    return any(_abbrev(label[i:], toks[1:]) for i in range(1, min(len(t), len(label)) + 1) if label[:i] == t[:i]) or _abbrev(label, toks[1:])


def official(org, url, domains=None, text=None, title=None):
    """Is this page the organisation's own site? Known domains win; otherwise the site's name must spell the org and, where a word in it is common, sit on an institutional domain.
    A page whose title shows it is another college's or school's part of a shared domain is never the org's (`other_school_page`)."""
    if title and other_school_page(org, url, title): return False
    host = domain_of(url)
    if domains:
        d = (domains.get(org) or domains.get(org_core(org))) if isinstance(domains, dict) else domains
        for x in ([d] if isinstance(d, str) else d or []):
            if host == x or host.endswith("." + x): return True
        # The spec named this organisation's domains, so no guess may add another: tamucc.edu is not tamu.edu.
        if d: return False
    reg = registrable(host)
    label, tld = reg.split(".")[0], reg.split(".")[-1]
    all_toks = re.findall(r"[a-z0-9]+", fold(org_core(org)))
    toks = [t for t in all_toks if t not in ORG_NOISE or t == "state"]  # ohio.edu is not Ohio State
    if not toks or toks == ["state"]: return False
    initials = "".join(t[0] for t in all_toks if t not in ("the", "of", "and", "at", "for", "in"))
    institutional = tld in ("edu", "gov", "mil", "ca") or bool(re.search(r"\.(?:edu|ac|gov)\.[a-z]{2}$", reg))
    # duke.com is not Duke University, and acme.co.uk is not Acme CC: a school takes an institutional domain, or one named in the spec.
    # Nor does a school sit on an open gTLD anyone can buy (duke.university, harvard.college): those need the domain given.
    if _SCHOOL.search(fold(org_core(org))) and ((len(tld) > 2 and not institutional) or tld in ("co", "io") or ".co." in reg): return False
    # Nor on a government's site, whose name may spell the school's: miamidade.gov is Miami-Dade County's, and Miami Dade College's is mdc.edu. A school that does sit on one is named in the spec's domains.
    if _SCHOOL.search(fold(org_core(org))) and (tld == "gov" or re.search(r"\.gov\.[a-z]{2}$", reg)): return False
    if text and _rival_school(toks, org, text): return False
    joined = "".join(toks)
    if label == joined or label == "".join(all_toks) or label + tld == joined: return True  # lina.energy
    # echiontech.com for Echion Technologies: the name and the start of its last word, on a site that says the name.
    if text and len(toks) == 2 and len(label) >= len(toks[0]) + 3 and label.startswith(toks[0]) and toks[1].startswith(label[len(toks[0]):]) and names_org(org, text): return True
    if institutional:
        if label == initials or (len(initials) >= 3 and label.startswith(initials)):
            return bool(text) and names_org(org, text) and not _rival_initials(org, initials, text)
        rest = label
        for t in toks: rest = rest.replace(t, "", 1) if t in rest else "?" * 9
        # The name's words and at most a stub: valenciacollege, wakecc; floridatech is someone else.
        if label.startswith(joined) and rest in ORG_NOISE: return True
        return bool(text) and names_org(org, text) and _spells(label, org_core(org))
    return False


STALE_DAYS = 730


_LEFT = r"(?:will\s+|to\s+|has\s+|have\s+|had\s+|officially\s+|formally\s+)*(?:step(?:s|ped|ping)?\s+down|resign(?:s|ed|ing)?\b|retire[sd]?\b|retiring\b|departed\b|has\s+left\b|left\s+the\b|passed\s+the\s+torch|announc\w*\s+(?:her|his|their)\s+(?:retirement|resignation|departure)|until\s+(?:\w+\s+){0,2}(?:19|20)\d\d)"
_LEFT_AFTER = re.compile(r"(?P<between>[^.\n]{0,90}?)\b" + _LEFT, re.I)
_LEFT_TITLE = r"(?:(?:the|its|our)\s+)?(?:former|outgoing|departing|retiring|retired|previous|past|ex-(?!officio))\s*"
_ROLE_WORDS = r"(?:[\w&'’-]+\s+){0,5}?"
_POST_IN = re.compile(r"\b(?:ceo|cto|coo|cfo|chief|president|director|chair\w*|founder|dean|head|manager|provost|chancellor|officer)\b")
_SUCCEEDS = r"(?:succeed(?:s|ed|ing)?|replac(?:es|ed|ing)|takes?\s+over\s+from|took\s+over\s+from|taking\s+over\s+from)\s+(?:\w+\s+){0,3}?"


_WRAP_END = re.compile(r"(?:^|\s)(?:of|the|and|at|in|for|to|a|an|by|with|from|as|&)$")
_HONOUR = re.compile(r"(?:(?:dr|mr|mrs|ms|prof|professor)\.?)?\s*")


_LATE = re.compile(r"\b(?:in memoriam|obituary|remembering)\b|\blate,?\s+(?:great,?\s+)?(?:(?:dr|mr|mrs|ms|prof|professor)\.?\s+)?$|\b(?:the|our|its|his|her|their)\s+late\s+(?:[a-z&'\u2019-]+\s+){0,4}(?:ceo|chief|president|director|chair\w*|founder|dean|head|manager|provost|chancellor|officer|professor)\s+$")   # "the late dean Jane Doe", not "in late 2021, Jane Doe"
_CAPPED = r"[A-Z\u00c0-\u00de][\w'\u2019.-]*"
_RANK = re.compile(r"(?:(?:Colonel|Col|General|Gen|Major|Maj|Captain|Capt|Lieutenant|Lt|Sergeant|Sgt|Admiral|Chief|Dr|Mr|Mrs|Ms|Prof|Professor)\.?\s+)+")


def _someone_elses(line, words):
    """True if the "(retired" that follows these page words is about a person named in them: 'Jane Doe, Dean, Bob Roe, Provost, Ann Poe (retired'. 'Jane Doe, Director, General Motors (retired' is Jane's own: with one person on the line, the capitals are an employer."""
    m = re.search(rf"((?:{_CAPPED}\s+){{1,3}}{_CAPPED}?[\w'\u2019])\s*[(\u2013\u2014-]\s*$", words)
    if not m or not plausible_name(_RANK.sub("", m.group(1), count=1)): return False
    before = words[:m.start()]
    if re.search(r"\b(?:with|and|by|met)\s+$", before) or re.search(r"[,;]\s*$", line): return True
    return any(plausible_name(x.group(1)) and _POST_IN.search(x.group(2).lower()) for x in re.finditer(rf"[,;]\s+({_CAPPED}(?:\s+{_CAPPED}){{1,2}}),\s+([^,;]+)", before))


def _in_a_list(text, start, tail):
    """True for "Bob Roe, Immediate Past Chair Jane Doe, Vice Chair": a name and a comma stand before the words, and the next name has a post of its own after it, so the post at `start` of the folded text is Bob's."""
    own = re.match(r"\s*,\s+([^,.;\n]*)", tail)
    if not own or not _POST_IN.search(own.group(1)): return False
    at = fold_at(text)
    m = re.search(rf"({_CAPPED}(?:\s+{_CAPPED}){{1,2}})\s*,\s+(?:[Ii]mmediate\s+)?$", text[at[max(0, start - 60)]:at[start]])
    return bool(m) and plausible_name(m.group(1))


def _fold_lines(text):
    """fold(text) with a line break kept as one, character for character. A sentence wrapped onto the next line stays joined: that line opens in lower case, with a bullet or with punctuation, or the line above ends on a word like 'of'."""
    out, last = [], ""
    for raw in (text or "").split("\n"):
        line = fold(raw)
        if not line: continue
        first = raw.strip()[0]
        if out: out.append(" " if first.islower() or first in "\u2022,;&(" or _WRAP_END.search(last) else "\n")
        out.append(line); last = line
    return "".join(out)


def departed(text, name):
    """The words on this page saying this person has left or is leaving the post, or ''. 'Jane Doe, the CEO, stepped down', 'former CEO Jane Doe', 'succeeding Jane Doe'.
    A later page may say otherwise, so this holds a row back for a person to look at, nothing more."""
    low = _fold_lines(text)
    def page_words(start, end):
        """The page's own words from there to there in the folded text, a sentence cut short ended at a whole word."""
        at, end = fold_at(text), min(end, len(low))
        if low[end:end + 1].isalnum() and low[end - 1].isalnum(): end = max(low.rfind(" ", start, end), start + 1)
        return " ".join(text[at[start]:at[end]].split())[:200].rstrip(' ,;:"”')
    for m in name_regex(name).finditer(low):
        head, tail = low[max(0, m.start() - 70):m.start()], low[m.end():m.end() + 140]
        *above, line = head.rsplit("\n", 2)[-2:] if "\n" in head else [head]   # the line above is another matter: "Past Experience" over a name in a profile
        own = re.match(r"(?:,?\s*['\u2019]\d\d)?(?:\n|\Z)", tail)   # a class year may follow the name
        alone = own and _HONOUR.fullmatch(line)
        if alone and above and above[0] in ("in memoriam", "obituary"): line = above[0] + " " + line   # a heading over the name
        if alone:   # a name alone on its line: the next line is that person's, if it opens with their post or with "Retired"
            card = _LEFT_AFTER.match(" " + tail[own.end():])
            if card and (not card.group("between").strip() or _POST_IN.search(card.group("between"))): tail = " " * own.end() + tail[own.end():]
        said = re.split(r"[.!?\n]", tail)[0]
        if _LATE.search(line) or (re.search(r"\b(?:died|passed away)\b", said) and not re.search(r"\b(?:said|says|her|his|their|whose|after|when)\b", said)):
            return " ".join((line + low[m.start():m.end()] + said).split())[:200]
        after = _LEFT_AFTER.match(tail)
        if after and re.search(r"\w\s*[(\u2013\u2014-]\s*$", after.group("between")):
            at = fold_at(text)
            if _someone_elses(line, text[at[m.end()]:at[m.end() + after.end("between")]]): after = None
        # "Jane Doe succeeded Bob Roe, who stepped down" is about Bob.
        if after and not re.search(r"\b(?:after|succeed\w*|replac\w*|from|following|when|said|says|became|joined|appointed|named)\b", after.group("between")):
            return page_words(m.start(), m.end() + max(after.end(), len(said)))   # to the sentence's end: from which post
        if re.match(r"\s*,\s*" + _LEFT_TITLE, tail):
            stop = low.find("\n", m.end() + 3, m.end() + 60)
            return page_words(m.start(), stop if stop > 0 else m.end() + 60)
        before = re.search(_LEFT_TITLE + "(" + _ROLE_WORDS + ")$", line)
        if before and re.search(r"\b(?:for|of|to|at|the|under|with)\s+(?:(?:sir|dame|lord|lady|dr|mr|mrs|ms|prof|professor)\.?\s+)?$", before.group(1)): before = None   # "former head of policy for Jane Doe"
        if before and _in_a_list(text, m.start() - len(line) + before.start(), tail): before = None
        if (before and _POST_IN.search(before.group(1))) or re.search(_SUCCEEDS + "$", line):
            return " ".join(line.split()[-8:] + [name])[:200]
    return ""


def _span(text, quote):
    """Where the quote stands on the page as (start, end), or None: its words in order with any space between, a straight apostrophe matching a curly one, and an accent the plain text dropped matching its letter. A slot quote is read from _plain's text, which straightens apostrophes and drops accents ("D'Roe's")."""
    words = str(quote or "").split()
    if not words: return None
    m = re.search(r"\s+".join(re.escape(w).replace("'", "['\u2019]") for w in words), text)
    if m: return m.start(), m.end()
    want = "".join("'" if d == "\u2019" else d for d in unicodedata.normalize("NFKD", " ".join(words)) if not unicodedata.combining(d))
    whole = {m.start(1): m for m in _STRUCK_LINE.finditer(text)}
    leave = {i for m in whole.values() for k in (1, 2) for i in range(*m.span(k))}
    leave |= {i for rx in (_STRUCK, _NOTE_MARK, _BLANK_LINE) for m in rx.finditer(text) if rx is not _STRUCK or text.index("~~", m.start()) not in whole for i in range(*m.span())}
    return _span_past(text, want, ()) or _span_past(text, want, leave)   # _plain leaves those marks out of a slot quote


def _span_past(text, want, leave):
    norm, at = [], []
    for i, c in enumerate(text):
        if i in leave: continue
        for d in unicodedata.normalize("NFKD", c):
            if unicodedata.combining(d): continue
            if d.isspace():
                if norm and norm[-1] == " ": continue
                d = " "
            norm.append("'" if d == "\u2019" else d); at.append(i)
    k = "".join(norm).find(want)
    if k < 0: return None
    return at[k], at[k + len(want) - 1] + 1


def verbatim(text, quote):
    """The quote in the page's own characters (its curly marks and accents, as the page prints them), cut back to a word's end and marked " …" when it stops inside a word: a quote cut at 300 characters ended "... and more all u". The quote unchanged when it isn't found on the page."""
    sp = _span(text, quote)
    if not sp: return quote
    s, e = sp
    if e < len(text) and text[e - 1].isalnum() and text[e].isalnum():
        k = max(text.rfind(" ", s, e), text.rfind("\n", s, e))
        if k > s: return " ".join(text[s:k].split()).rstrip(",;:") + " \u2026"
    return " ".join(text[s:e].split())


def quote_from_open(text, quote):
    """The quote widened back to its opening mark when it closes a quote it doesn't open: a name's sentence that ends a two-sentence quote ('We must move beyond ...," said Alex Doe') starts at the quote's first sentence. The nearest opening mark before it, with no closing mark between and at most 1200 characters back; the quote unchanged when it isn't found on the page as written. Doe's check_quote started mid-quote."""
    q = str(quote or "")
    curly = q.count("\u201d") > q.count("\u201c")
    straight = not curly and q.count('"') % 2 == 1 and bool(re.search(r'[,.!?]"', q))
    if not (curly or straight): return quote
    sp = _span(text, q)
    if not sp: return quote
    mark = "\u201c" if curly else '"'
    j = text.rfind(mark, max(0, sp[0] - 1200), sp[0])
    if j < 0 or (curly and "\u201d" in text[j:sp[0]]): return quote
    return " ".join(text[j:sp[1]].split())


OLD_DOC_NOTE = "the title rests on a document from "
def old_document_note(when): return f"{OLD_DOC_NOTE}{when}: no live page of the organisation read here shows the post is held now"


def team_page(page_title, org):
    """Is this the organisation's own staff page by its title, "Meet the Team | Cosm Medical"? One part is only a staff heading and another only the organisation's name. Such a page may name the company nowhere but its footer."""
    parts = [p.strip() for p in re.split(r"\s+[|–—·-]\s+", page_title or "") if p.strip()]
    return len(parts) > 1 and any(_PEOPLE_HEAD.fullmatch(p) for p in parts) and any(_own(org, p) for p in parts if not _PEOPLE_HEAD.fullmatch(p))


def check(page, name, title, org="", domains=None, claim="", today=None):
    """Does this saved page back 'name holds title at org'? Returns {status, quote, note, ...}.
    verified: on a site that looks like the org's own, the role's words are attached to the name (same sentence or the lines under it, with no other person between). A pattern match, not a reading of the page, and a page saying they held a post doesn't show they hold it today. secondary: the same on another site. partial: the name is there and the role isn't, or the page says they've left.
    not-found: the page was read and has no such name. not-a-person: the name is only part of a named post or building. blocked: unread."""
    import datetime as dt
    res = {"status": "", "quote": "", "url": page.get("url", ""), "via": page.get("via", ""), "page_date": page.get("date", "") or doc_date(page) or catalog_date(page, today) or url_date(page.get("final_url") or page.get("url", "")), "as_of": local_day(page.get("fetched_at")) or page.get("snapshot") or "", "official": False, "title_share": 0.0, "note": "", "claim_share": "", "stale": False}
    if page.get("status") != "ok":
        return dict(res, status="blocked" if page.get("status") != "refused" else "refused", note=page.get("note", ""))
    text = page["text"]
    res["official"] = bool(org) and official(org, page.get("final_url") or page["url"], domains, text, page.get("title"))
    if len([t for t in fold(clean_name(name)).split() if len(t.strip(".")) > 1]) < 2: return dict(res, status="not-found", note="that isn't a full name, so there's nothing to check")
    whole = _unbroken(text)
    couple, partner = couple_slot(whole, name, title, org)
    if not couple and not name_regex(name).search(fold(text)) and not name_regex(name).search(fold(_plain(text))): return dict(res, status="not-found", note="the page has no such name")
    if named_not_person(text, name): return dict(res, status="not-a-person", note="the name appears only as part of a named post or place")
    share, quote, other_rank = title_on(whole, name, title, org)
    res.update(title_share=round(share, 2), quote=verbatim(whole, quote_from_open(whole, quote)))
    notes = []
    if org and not names_org(org, text) and not res["official"]: notes.append("the page doesn't name the organisation")
    if res["via"] == "archive": notes.append(f"read from an archive copy dated {page.get('snapshot')}: confirm it still holds")
    today = today or dt.date.today()
    if res["page_date"]:
        try:
            if (today - dt.date.fromisoformat(res["page_date"])).days > STALE_DAYS: notes.append(f"the page is dated {res['page_date']}: may be out of date"); res["stale"] = True
        except ValueError: pass
    if (old := old_document(page, today=today)): res["stale"] = True; res["old_document"] = old; notes.append(old_document_note(old))
    if claim:
        words = [w for w in _title_words(claim) if len(w) > 3]
        if words:
            low = fold(text)
            res["claim_share"] = round(sum(1 for w in words if w in low) / len(words), 2)
            if res["claim_share"] < 0.5: notes.append("the page doesn't mention most of the claim's words")
    if claim: notes.append("a free-form claim needs a reading of the source; word overlap does not verify it")
    left = departed(text, name) or (departed(text, partner) if couple else "")   # "Sam and Alex Doe have retired" names only Alex in full
    if left:
        res["left"] = left
        return dict(res, status="partial", note="; ".join([f"the page says they left or are leaving: {left}"] + notes))
    res["note"] = "; ".join(notes)
    if org:
        other = employer_after(text, name, org) or employer_before(text, name, org) or employer_listed(text, name, org, res.get("official")) or elsewhere(title, org)
        if other and not_a_body(other, title, org): other = ""
        if other:
            res["other_employer"] = other
            return dict(res, status="partial", note="; ".join([f"the page puts them at {other}, not {org}"] + notes))
    if other_rank: return dict(res, status="partial", note="; ".join([f"the page gives a different post: {other_rank}"] + notes))
    slot = title_slot(whole, name, title, org) or couple or french_slot(whole, name, title, org)
    if share < 0.6 and not slot: return dict(res, status="partial", note="; ".join(["the name is on the page, the title isn't given as theirs"] + notes))
    if not slot: return dict(res, status="partial", note="; ".join(["no unambiguous name/title slot; read the quoted text"] + notes))
    # A page that is old, an archive copy, or silent on a claim can't stand as a held post today.
    if res["stale"] or res["via"] == "archive" or (claim and (res["claim_share"] == "" or res["claim_share"] < 0.5)): return dict(res, status="partial", note="; ".join(notes))
    res["quote"] = verbatim(whole, quote_from_open(whole, slot))
    if org and not names_org(org, text) and not res["official"]: return dict(res, status="partial")
    if org and not res["official"] and not org_near(text, partner or name, org) and not team_page(page.get("title"), org): return dict(res, status="partial", note="; ".join(["the page names the organisation, but not near this person"] + notes))
    return dict(res, status="verified" if res["official"] else "secondary")


SENT_BREAK = re.compile(r"(?<=[.!?])(?<!\b[A-Z]\.)(?<!\bDr\.)(?<!\bMr\.)(?<!\bMs\.)(?<!\bMrs\.)(?<!\bProf\.)\s+|(?<!,)\s*\n\s*(?![a-z])")   # not after a middle initial or a title, nor at a line break inside a sentence (after a comma, or before a lowercase word): "... along with Dr." and "Dr. Alex Doe\nof The University of Texas" cut a workforce head's sentence


CREDIT = re.compile(r"\((?:(?:photo|image|file|credit|courtesy)\b[^()]{0,120}|[^()/]{1,60}/[^()/]{1,60})\)\s*$", re.I)   # a photo credit, "(Spectrum News 1/Alex Doe)" or "(Photo courtesy of ...)"


def _not_prose(segs, i):
    """A heading or a photo caption, which a story's signal for someone it names elsewhere may not be: a line with no closing stop ("Planning a career in the age of AI: How new tech is changing what students choose to study", workforce head A's headline) or a line a credit follows ("Temple College's AI and Innovation Lab, paid for by Meta. (Spectrum News 1/...)", workforce head B's caption; a review)."""
    s = segs[i].strip()
    if not re.search(r"[.!?…\"”’')]$", s): return True
    return i + 1 < len(segs) and bool(CREDIT.match(segs[i + 1].strip()))


def _clip(s, limit):
    """A sentence cut to `limit` characters at a whole word, with "…" to show it goes on: a bare slice ended a career head's signal mid-word, "Empathy and Active List"."""
    s = " ".join(s.split())
    if len(s) <= limit: return s
    cut = s[:limit - 1]
    sp = cut.rfind(" ")
    return (cut[:sp] if sp > limit // 2 else cut).rstrip(" ,;:-\u2013\u2014") + "\u2026"


BYLINE = re.compile(r"\bby\s*$", re.I)


def _byline(segs, i, near):
    """True when segment i names the person only as the byline under a title: "... Workforce Development Lens by Alex Doe" (Doe's own article)."""
    s = fold(segs[i])
    m = near.search(s)
    return bool(m) and _not_prose(segs, i) and bool(BYLINE.search(s[:m.start()]))


def byline(text, near):
    """True when the page credits the person as its writer: a line with "by" just before their name ("... Lens by Alex Doe", "By Jane Doe"). A writer's own article speaks for them, sentence by sentence."""
    for ln in str(text or "").split("\n"):
        low = fold(ln)
        for m in near.finditer(low):
            if BYLINE.search(low[:m.start()]): return True
    return False


LIST_PARTS = 5
def list_item(sent, terms, blank=None, regs=None):
    """True when every mention of the terms in the sentence is one short item (five words or fewer) of a list of LIST_PARTS or more comma or semicolon parts: "seven core competencies among students, including Resilience and Adaptability, Analytical Thinking, Creative Thinking, AI & Technological Literacy, ..." names AI as one skill of seven and says nothing about it."""
    parts = re.split(r"[,;]", blank(sent) if blank else sent)
    if len(parts) < LIST_PARTS: return False
    regs = regs or [term_regex(t) for t in terms]   # compiled ones from unit_ai_sentence
    hit = [p for p in parts if any(r.search(fold(p)) for r in regs)]
    return bool(hit) and all(len(p.split()) <= 5 for p in hit)


def sentences_with(text, terms, near=None, limit=300, blank=None):
    """The first sentence with one of the terms, preferring one close to `near` (a compiled pattern on folded text). `blank` (without_events) hides words from the test but not from the sentence returned: "World Economic Forum" names no one's job, yet the stored sentence keeps it (a career head's "adopts the 's future-ready skills framework").
    With `near` and no sentence naming it, the one nearest the first that does is taken, never a heading or a photo caption: the first on the page was a headline or a caption above the story."""
    segs = SENT_BREAK.split(text)
    hits, at = [], None
    for i, s in enumerate(segs):
        low = fold(blank(s) if blank else s)
        if near is not None and at is None and near.search(fold(s)): at = i
        if any(term_regex(t).search(low) for t in terms) and len(s) > 25:
            if near is None or (near.search(low) and not _byline(segs, i, near)): return _clip(s, limit)
            hits.append(i)
    prose = [i for i in hits if not _not_prose(segs, i) or (at is not None and i == at - 1)]   # the line just above the name is their unit's label ("Artificial Intelligence Office" over "Jane Doe"), not a headline
    if not prose: return ""
    prose = [i for i in prose if not list_item(segs[i], terms, blank)] or prose   # a sentence that says it over one that only lists it: SDSU's "seven core competencies ... AI & Technological Literacy, ..." for a career head, beside "integrate AI literacy into career preparation"
    i = min(prose, key=lambda i: abs(i - at)) if at is not None else prose[0]
    return _clip(segs[i], limit)
