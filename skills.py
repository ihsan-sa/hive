#!/usr/bin/env python3
"""skills: learned skills, the skill-learning loop (projects/hive-meta/moving.md section 8).

A run that solved a step which keeps failing across conversations files the method as a skill, so the next run on that step
loads it instead of finding the way again. A learned skill is ~/kb/skills/NAME/SKILL.md (git-tracked by the ~ backup), linked
into the first login's skills folder as learned-NAME, which every later login shares (core/starter.py, core/sandbox.py).

Skills in the description list alone almost never load (about 36 `Skill` loads in about 11,700 transcripts over 7 days, 2026-11-18,
none of them learned), so each skill names a `trigger:` regex over a Bash command, and core/inbox.py points the run at the skill
the first time in a run a command matches. A skill loaded with the Skill tool is sent again, whole, after every shortening of that
chat for as long as the chat lives, needed or not (10 % of what a shortened chat was given back, 12-31, load.md L230). So the steps sit beside it in
STEPS.md, SKILL.md is a short note that names that file, and the pointer gives the `cat` line: read once, and gone at the next shortening. That pointer is behind config.json "skill_pointer" (off until the stop judge
has had a week of live days, so the two effects are not measured in the same week). The ask pointer (ask_pointer) does the same for
the app skills from the person's words in `hive read` output, behind config.json "skill_ask_pointer".

  hive skill file NAME   SKILL.md on stdin: frontmatter description and trigger, then the steps and a check. Replaces an older version.
  hive skill show NAME   the whole skill, head and steps, as `hive skill file` takes it back
  hive skill list        the learned skills, each with its trigger and whether it is linked
  hive skill rm NAME     remove one (the ~ backup keeps its history)
  hive skill match CMD   the skills whose trigger matches a command (what the pointer uses)
"""
import json, os, re, sys
from pathlib import Path

HOME = Path.home()
CORE = Path(__file__).resolve().parent
STORE = Path(os.environ.get("HIVE_SKILLS_STORE", HOME / "kb" / "skills"))
MAX_LINES, MAX_SKILLS, PREFIX = 60, 20, "learned-"
STUB = "The steps are in a file, so this chat doesn't carry them after every shortening. Read them now: "
TAIL = 6 << 20   # bytes from a transcript's end that surely hold what followed its last shortening
NAME = re.compile(r"[a-z0-9][a-z0-9-]{2,39}")
FRONT = re.compile(r"\A---\n(.*?)\n---\n", re.S)

def config():
    try: return json.loads((CORE / "config.json").read_text())
    except (OSError, ValueError): return {}

def pointer_on(): return config().get("skill_pointer") is True

def link_dir():
    """The first login's skills folder: the one later logins link to (HIVE_SKILLS_LINKS overrides, for tests)."""
    if (d := os.environ.get("HIVE_SKILLS_LINKS")): return Path(d)
    try: return Path(config()["logins"][0]).expanduser() / "skills"
    except (KeyError, IndexError, TypeError): return HOME / ".claude" / "skills"

def link_dirs():
    """Every login's skills folder, each real folder once: logins whose skills folder is its own (module installs make one per
    login) don't see the first login's, so a learned skill is linked into each (HIVE_SKILLS_LINKS overrides, for tests)."""
    if os.environ.get("HIVE_SKILLS_LINKS"): return [link_dir()]
    c, out, seen = config(), [], set()
    for login in c.get("logins", []) + [pc["config_dir"] for pc in (c.get("providers") or {}).values() if isinstance(pc, dict) and pc.get("config_dir")]:
        login = Path(login).expanduser()
        if not login.is_dir(): continue
        d = login / "skills"; key = d.resolve()
        if key in seen: continue
        seen.add(key); out.append(d)
    return out or [link_dir()]

def front(text):
    """The frontmatter as a dict of its plain `key: value` lines, or None if there is none."""
    m = FRONT.match(text)
    if not m: return None
    out = {}
    for line in m.group(1).splitlines():
        k, sep, v = line.partition(":")
        if sep and k.strip() and not k.startswith((" ", "\t")): out[k.strip()] = v.strip()
    return out

def check(name, text, existing):
    """Why this skill can't be filed, or None."""
    if not NAME.fullmatch(name): return f"name {name!r}: 3 to 40 of a-z, 0-9 and -, starting with a letter or digit"
    if name.startswith(PREFIX): return f"leave out the {PREFIX} prefix: it is added to the link"
    fm = front(text)
    if fm is None: return "no frontmatter: start with ---, then description: and trigger: lines, then ---"
    for k in ("description", "trigger"):
        if not fm.get(k): return f"frontmatter has no {k}:"
    try: re.compile(fm["trigger"])
    except re.error as e: return f"trigger is not a regex: {e}"
    if re.search(fm["trigger"], ""): return "trigger matches an empty command, so it would fire on everything"
    if STUB in text: return f"this is the short note, not the steps: start from `hive skill show {name}`"
    n = len(text.rstrip("\n").splitlines())
    if n > MAX_LINES: return f"{n} lines, over the cap of {MAX_LINES}: keep the method, cut the story"
    if name not in existing and len(existing) >= MAX_SKILLS: return f"{MAX_SKILLS} learned skills already: remove a stale one first (hive skill rm)"
    return None

def skills():
    """{name: frontmatter} for every learned skill in the store."""
    out = {}
    if not STORE.is_dir(): return out
    for d in sorted(STORE.iterdir()):
        f = d / "SKILL.md"
        if d.is_dir() and f.is_file():
            out[d.name] = front(f.read_text(errors="replace")) or {}
    return out

def file(name, text):
    if (why := check(name, text, skills())): return why
    fm = front(text)
    body = FRONT.sub("", text, count=1)
    head = {"name": PREFIX + name, "description": fm["description"], "trigger": fm["trigger"]}
    head.update({k: v for k, v in fm.items() if k not in head})
    d = STORE / name; d.mkdir(parents=True, exist_ok=True)
    (d / "STEPS.md").write_text(body)
    (d / "SKILL.md").write_text("---\n" + "".join(f"{k}: {v}\n" for k, v in head.items()) + f"---\n{STUB}`{cat(name)}`\n")
    for links in link_dirs():
        links.mkdir(parents=True, exist_ok=True)
        ln = links / (PREFIX + name)
        if ln.is_symlink() or ln.exists():
            if not ln.is_symlink(): return f"{ln} exists and is not a link: left alone"
            ln.unlink()
        ln.symlink_to(d)
    return None

def cat(name):
    """The line that reads a learned skill's steps."""
    f = STORE / name / "STEPS.md"
    return f"cat {'~/' + str(f.relative_to(HOME)) if f.is_relative_to(HOME) else f}"

def show(name):
    """The whole skill as it was filed, or None."""
    try: head = (STORE / name / "SKILL.md").read_text()
    except OSError: return None
    steps = STORE / name / "STEPS.md"
    return FRONT.match(head).group(0) + steps.read_text() if steps.is_file() and FRONT.match(head) else head

def carried(transcript, name):
    """Does this chat still get the skill's long text after each shortening? Loading the skill once more swaps it for the short note
    (tried on 2.1.358: 3,176 letters before, 221 after, and after a resume too). Only the transcript's end is read."""
    try:
        with open(transcript, "rb") as fh:
            fh.seek(max(0, fh.seek(0, 2) - TAIL)); last = None
            for line in fh:
                if (PREFIX + name).encode() not in line: continue
                if b'"invoked_skills"' in line: last = line
                elif STUB.encode() in line: last = None      # loaded again since: the next shortening sends the note
        att = json.loads(last)["attachment"] if last else {}
        return any(s.get("name") == PREFIX + name and STUB not in s.get("content", "") for s in att.get("skills", []))
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return False

def rm(name):
    d = STORE / name
    if not (d / "SKILL.md").is_file(): return f"no learned skill {name}"
    for links in link_dirs():
        if (ln := links / (PREFIX + name)).is_symlink(): ln.unlink()
    (d / "SKILL.md").unlink(); (d / "STEPS.md").unlink(missing_ok=True)
    try: d.rmdir()
    except OSError: pass
    return None

def match(cmd):
    """Names of the learned skills whose trigger matches this command."""
    out = []
    for n, fm in skills().items():
        try:
            if fm.get("trigger") and re.search(fm["trigger"], cmd): out.append(n)
        except re.error: pass
    return out

def pointer(payload, seen_file):
    """The line core/inbox.py adds after a Bash call whose command matches a learned skill's trigger: once per skill per run
    (names already pointed at are kept in seen_file). Empty while config.json "skill_pointer" is not true."""
    if not pointer_on() or payload.get("tool_name") != "Bash": return ""
    cmd = (payload.get("tool_input") or {}).get("command", "")
    hits = match(cmd) if cmd else []
    if not hits: return ""
    Path(seen_file).parent.mkdir(parents=True, exist_ok=True)
    try: seen = set(Path(seen_file).read_text().split())
    except OSError: seen = set()
    new = [n for n in hits if n not in seen]
    if not new: return ""
    try:
        with open(seen_file, "a") as fh: fh.write("".join(n + "\n" for n in new))
    except OSError: pass
    tr = payload.get("transcript_path") or ""
    return "\n".join(f"A learned skill covers this step ({PREFIX}{n}). Your chat carries an old long copy of it, sent again after every shortening: "
                     "load it once more with the Skill tool, which swaps in a short note, and read the file it names before you try again."
                     if tr and carried(tr, n) else
                     f"A learned skill covers this step ({PREFIX}{n}): read it with `{cat(n)}` before you try again (not with the Skill tool)." for n in new)

# The app skills (shortlist, jobs, outreach, docdesk, complaints, forms) are linked to every login but almost never load on the
# person's own asks: 0 of 13 matching asks loaded one, 11-25 to 12-02 (projects/hive-applications/MAP.md). Their runs never run a
# command a `trigger:` could match; they read the ask with `hive read`. So the ask pointer matches the person's words in what
# `hive read` printed, and names the app skill once a run. Behind config.json "skill_ask_pointer" (off by default).
# Patterns tuned on the person's 823 posts 11-25 to 12-02: 10 hit, all real buying or outreach asks.
# docdesk's everyday words were tried for a day and taken out, 2026-12-24: on 8 more of the person's own asks it scored 11.5 of 64 points
# against a plain answer (projects/hive-applications/skills-vs-plain, BAR.md). Don't widen this line without a new measurement.
ASK = {
    "shortlist": r"\b(good deal|worth (it )?(to )?buy(ing)?|should i (buy|order|get(?! rid\b| back\b| in touch\b| started\b| ready\b| on\b))|(buy|buying|purchase) (a|an|this|that|the|one)\b|kijiji|facebook marketplace|in (my|the) cart|for sale)",
    "outreach": r"\b(reach(ing)? out\b|outreach (plan|note|message|email)|should i (message|email|dm|text|contact|write to)|cold (email|note|message|dm)|follow[- ]?up (email|note|message|dm)|follow[- ]?up (with|to) (?-i:[A-Z])|(message|email|dm|note) to (?-i:[A-Z][a-z]+)|what (do|should) i (send|write|say) (to|for|in|back)|(what|how) (do|should) i (write|word|phrase) (the|my|this) (last |first )?(para|paragraph|reply|note|email|message|dm)|(reply|respond) to (him|her|them|(?-i:[A-Z][a-z]+)))",
    "jobs": r"(/careers?/|/jobs/|greenhouse\.io|lever\.co|ashbyhq\.com)|\b(cover (letter|note|paragraph)|(job|internship|role) application|application (answer|question|form)s?|(apply|applying) (to|for|at) (a |the |this )?(job|role|position|internship|program|fellowship|speedrun|(?-i:[A-Z]))|why do you want to work)\b|\b(ask(ing)? for (more than )?\$?\d+|(more than|over) \$?\d+ (an|per|a) (hour|hr)|(hourly|pay) rate|most i could (possibly )?ask|salary (expectations?|range|negotiation)|negotiat\w* (my |the |a |an )?(pay|salary|offer|rate|comp\w*)|counter.?offer)\b",
    "docdesk": r"\b(what does (this|the) (letter|email|pdf|notice|document|bill|statement) (say|mean|want)|(this|the|attached) (letter|notice|pdf|document) (from|says|asks)|read (this|the) (letter|pdf|document|notice))\b",
    "complaints": r"\b(refund (was )?(refused|denied)|claim (was )?(denied|refused|rejected)|denied my|dispute (the|a|this)|complain(t)? (to|about)|ombudsman|appeal (the|a|this) (decision|denial)|overcharged)\b",
    "forms": r"\b(fill (in|out) (this|the|a) (form|pdf)|fillable|(this|the) form (asks|wants)|tribunal form)\b",
}
# The skill's own first command, said in the pointer's line: of 17 runs reminded 12-02 to 12-16, 2 loaded the skill, and a command can
# be run without loading anything (a4319). jobs and outreach have none that works before the record or the lead list exists.
FIRST = {
    "shortlist": 'heavy --quick ~/modules/bin/shop search "WORDS"',
    "docdesk": "docdesk take PATH... --name NAME",
    "complaints": "complaints new CASE PAPERS...",
    "forms": "forms fields FORM.pdf",
    "likeme": "likeme check < letter.txt",
}
ASK_HEAD = re.compile(r"^(@\S+ )?(reply to message \w+: )?\([^)]*\) ?")
POST_HEAD = re.compile(r"^\[(\w+)\] (\S+) (\S+)(?: -> ([^(]*))? ?(?:\(thread ([\w.-]+)\))?")

# The test rounds write as person-test, so their chats get the line the person's own get (an agent asked "which kindle should i get" by
# a test round got none, and answered from two news pages, 2027-01-01).
PEOPLE = ("person", "person-test")

def ask_pointer_on(): return config().get("skill_ask_pointer") is True

# A letter pasted whole ("Hi Ricky, ... Kind regards") is an outreach job with no ask words in it: 14 of the person's 15 such posts,
# 11-01 to 12-04, were their own notes to send (the 12-02 FIS thank-you among them), and the ask patterns above caught 1 (a9e49).
LETTER = re.compile(r"(?m)^\s*(hi|hello|hey|dear) (?-i:[A-Z][a-z]+)[^\n]{0,40}\n(?s:.*)^\s*(kind regards|best regards|warm regards|regards|best|thanks|thank you|cheers|sincerely)\b[^\n]{0,20}$", re.I)

# A long letter can come cut off before its sign-off (12041732c9fe, the Atopile note, ended mid-sentence; the whole text came as a
# file 35 s later), and some end on a bare name ("Looking forward to speaking again!\nSam"). A named greeting alone on its line
# is a letter too: with LETTER it matches 22 of the person's 4085 posts 11-01 to 12-05, all of them letters (a9e49).
GREETING = re.compile(r"(?m)^\s*(hi|hello|hey|dear) (?-i:[A-Z][a-z]+)( (and|&) (?-i:[A-Z][a-z]+))?[ \t,!.\xa0]*$", re.I)

def ask_match(text):
    """The app skills whose ask pattern matches the person's words (the web app's '@x (from ...)' prefix stripped first)."""
    t = ASK_HEAD.sub("", text or "")
    hits = [n for n, r in ASK.items() if re.search(r, t, re.I)]
    # A letter the person wrote is checked with `likeme check`, not the outreach tracker: of 17 runs the pointer reached 12-02 to
    # 12-16, 2 loaded the outreach or jobs skill it named and 2 more loaded likeme (MAP.md "Gaps found by real runs", a2551).
    if "outreach" not in hits and (LETTER.search(t) or GREETING.search(t)): hits.append("likeme")
    return hits

def person_words(out, ok=None):
    """The bodies of the person's own posts in `hive read` output (header '[id] time person -> @to (thread t)', body lines indented);
    with OK, only of the posts it says yes to."""
    words, mine = [], False
    for line in (out or "").splitlines():
        if (m := POST_HEAD.match(line)):
            pid, at, who, to, thread = m.groups()
            mine = who in PEOPLE and (ok is None or ok({"id": pid, "at": at, "to": (to or "").split(), "thread": thread})); continue
        if mine: words.append(line.strip())
    return "\n".join(w for w in words if w and not w.startswith("✓ posted"))

def ocr_on(): return config().get("skill_ask_pointer_ocr") is True

OCR_CACHE = Path(os.environ.get("HIVE_OCR_CACHE", HOME / ".cache" / "hive-ocr"))
IMAGES, OCR_MAX = (".png", ".jpg", ".jpeg"), 4

def ocr(f):
    """Tesseract's text of image F (30 s cap), cached by path, size and mtime so a re-read costs nothing. Letters reach Hive as
    screenshots more often than as text: of the person's 142 images 12-02 to 12-14, 26 were letters the text pointer missed
    (projects/hive-applications/ocr_replay.py, a2551). Empty on any failure."""
    import hashlib, subprocess
    try: st = f.stat()
    except OSError: return ""
    key = OCR_CACHE / (hashlib.sha1(f"{f}|{st.st_size}|{st.st_mtime_ns}".encode()).hexdigest() + ".txt")
    try: return key.read_text()
    except OSError: pass
    try: t = subprocess.run(["tesseract", str(f), "-", "--psm", "3"], capture_output=True, text=True, timeout=30).stdout[:20000]
    except (OSError, subprocess.SubprocessError): return ""
    try: OCR_CACHE.mkdir(parents=True, exist_ok=True); key.write_text(t)
    except OSError: pass
    return t

# What the web app writes for a post that is only a file, and a post that is only somebody's name: no words of the person's own.
NO_WORDS = re.compile(r"^\s*(@\S+\s*)*(A file\.)?\s*$")

def attached(paths, typed=""):
    """The text of the person's attached .md and .txt files under ~/files (20 KB each): a letter too long for the post comes this way.
    With config "skill_ask_pointer_ocr" true, the text of up to OCR_MAX attached screenshots (the latest) too. TYPED is what they
    wrote with the files. When there is any, it says what they want, so a screenshot then counts only if it is itself a letter: one of
    this app's own phone page, sent with "still a ton of glitches", was read as an outreach job for a phrase on it (122316140006)."""
    out, imgs = [], []
    for f in paths:
        f = Path(str(f))
        if HOME / "files" not in f.parents: continue
        if f.suffix.lower() in IMAGES: imgs.append(f); continue
        if f.suffix.lower() not in (".md", ".txt"): continue
        try: out.append(f.read_text(errors="replace")[:20000])
        except OSError: pass
    if imgs and ocr_on():
        seen = [ocr(f) for f in imgs[-OCR_MAX:]]
        out += seen if NO_WORDS.match(typed) else [t for t in seen if LETTER.search(t) or GREETING.search(t)]
    return "\n".join(x for x in out if x)

def board_tail(board, tail=8 << 20):
    try:
        with open(board, "rb") as fh:
            fh.seek(0, 2); fh.seek(max(0, fh.tell() - tail)); return fh.read().decode(errors="replace").splitlines()
    except (OSError, TypeError): return []

def post_text(lines, pid):
    """The text of post PID among the board's LINES, or ""."""
    for line in reversed(lines) if pid else ():
        if pid not in line: continue
        try: p = json.loads(line)
        except ValueError: continue
        if isinstance(p, dict) and p.get("id") == pid: return str(p.get("text") or "")
    return ""

def ours(p, rec, cue, since):
    """Is the person's post P this run's ask? `hive read` prints a whole thread, so what they asked of somebody else, or days ago, stands
    in it too: 3 of the 5 runs pointed between 12-14 and 12-23 had only read such a thread, and one resumed chat was pointed 51
    times by the same old posts (122301198a90). It is when it woke the run, when the post that woke the run (CUE) names it, or when it
    came in from SINCE on and names this agent, or nobody in the run's own thread."""
    pid, to = str(p.get("id") or ""), {str(x).strip("@, ").lower() for x in p.get("to") or []} - {""}
    if pid and (pid == rec.get("post") or pid in (rec.get("joined") or []) or pid in cue): return True
    if str(p.get("at") or "")[:19] < since[:19]: return False
    return str(rec.get("name") or "").lower() in to if to else p.get("thread") == rec.get("thread")

def woke_words(rec, board, seen_file):
    """The person's post that woke this run, once a run. A fresh agent has the ask in its first message and may never run `hive read`."""
    pid = str(rec.get("post") or "")
    try:
        if not pid or "woke" in Path(seen_file).read_text().split(): return ""
    except OSError: pass
    Path(seen_file).parent.mkdir(parents=True, exist_ok=True)
    with open(seen_file, "a") as fh: fh.write("woke\n")
    return thread_words(board_tail(board), rec.get("thread"), lambda p: p.get("id") == pid)

def thread_words(lines, thread, ok):
    """The person's posts in THREAD that OK says yes to, with their attached text files, from the board's last LINES. `hive read ... |
    tail -40` cuts a long post's header off, so its words never count as the person's in the printed output (12041732c9fe, 12-04)."""
    words = []
    for line in lines if thread else ():
        if '"person' not in line or thread not in line: continue
        try: p = json.loads(line)
        except ValueError: continue
        if not isinstance(p, dict) or p.get("from") not in PEOPLE or p.get("thread") != thread or not ok(p): continue
        words.append(str(p.get("text", "")))
        words.append(attached((f.get("path", "") for f in p.get("files") or [] if isinstance(f, dict)), words[-1]))
    return "\n".join(w for w in words if w)

def ask_pointer(payload, seen_file, rec=None, board=None):
    """The line core/inbox.py adds after an `hive read` whose output holds a post of the person's that reads like an app
    skill's job: once per skill per run (seen_file, shared with pointer). Empty while config.json "skill_ask_pointer" is not true.
    With the run's record and the board, only a post that is this run's ask counts (`ours`), and those in the thread read (or the
    run's own) count whatever the read's pipe kept of them. Any other command: the post that woke the run, once."""
    if not ask_pointer_on() or payload.get("tool_name") != "Bash": return ""
    cmd = (payload.get("tool_input") or {}).get("command", "")
    read = re.search(r"\bh2 read\b", cmd)
    if not read and not (rec and board): return ""
    resp = payload.get("tool_response") or {}
    out = resp.get("stdout", "") if isinstance(resp, dict) else str(resp)
    if not read: words = woke_words(rec, board, seen_file)
    elif not (rec and board): words = person_words(out)
    else:
        m = re.search(r"--thread[ =]([\w.-]+)", cmd)
        thread = m.group(1) if m else rec.get("thread")
        try:
            import datetime as dt
            since = (dt.datetime.fromisoformat(str(rec.get("at"))) - dt.timedelta(hours=1)).isoformat()
        except (TypeError, ValueError): since = ""
        lines = board_tail(board); cue = post_text(lines, rec.get("post"))
        def ok(p): return ours(p, rec, cue, since)
        words = "\n".join(x for x in (person_words(out, ok), thread_words(lines, thread, ok)) if x)
    hits = ask_match(words)
    if not hits: return ""
    Path(seen_file).parent.mkdir(parents=True, exist_ok=True)
    try: seen = set(Path(seen_file).read_text().split())
    except OSError: seen = set()
    new = [n for n in hits if "ask:" + n not in seen]
    if not new: return ""
    try:
        with open(seen_file, "a") as fh: fh.write("".join("ask:" + n + "\n" for n in new))
    except OSError: pass
    names = " and ".join(new) if len(new) < 3 else ", ".join(new[:-1]) + " and " + new[-1]
    first = "; ".join(f"`{FIRST[n]}`" + (f" ({n})" if len(new) > 1 else "") for n in new if n in FIRST)
    return (f"The person's ask reads like a job for the {names} skill{'s' if len(new) > 1 else ''}: load "
            f"{'them' if len(new) > 1 else 'it'} with the Skill tool before you answer, unless the ask plainly isn't that."
            + (f" First command to run: {first}." if first else ""))

def main(argv):
    if not argv or argv[0] in ("-h", "--help"): print(__doc__.strip()); return 0
    verb, rest = argv[0], argv[1:]
    if verb == "list":
        ss = skills()
        if not ss: print(f"no learned skills (store {STORE}; pointer {'on' if pointer_on() else 'off'})"); return 0
        for n, fm in ss.items():
            dd = link_dirs(); ok = sum((x / (PREFIX + n)).is_symlink() for x in dd)
            print(f"{PREFIX}{n}  trigger {fm.get('trigger', '?')!r}  {'linked' if ok == len(dd) else f'linked in {ok} of {len(dd)} logins'}  {fm.get('description', '')[:80]}")
        print(f"pointer {'on' if pointer_on() else 'off'}")
        return 0
    if verb == "show" and len(rest) == 1:
        if (text := show(rest[0].removeprefix(PREFIX))) is None: print(f"hive skill show: no learned skill {rest[0]}", file=sys.stderr); return 1
        sys.stdout.write(text); return 0
    if verb == "file" and len(rest) == 1:
        why = file(rest[0], sys.stdin.read())
        if why: print(f"hive skill file: {why}", file=sys.stderr); return 1
        print(f"filed {PREFIX}{rest[0]}: {STORE / rest[0] / 'STEPS.md'}, linked in {len(link_dirs())} logins' skills folders"); return 0
    if verb == "rm" and len(rest) == 1:
        why = rm(rest[0])
        if why: print(f"hive skill rm: {why}", file=sys.stderr); return 1
        print(f"removed {PREFIX}{rest[0]}"); return 0
    if verb == "match" and rest:
        print("\n".join(match(" ".join(rest)))); return 0
    print(__doc__.strip(), file=sys.stderr); return 2

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
