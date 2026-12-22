"""Did a run change anything? `changed(tool, input, cwd)` is a reason when a tool call may have changed something outside its own scratch folder, and ""
when it plainly only looked: a search, a page fetch, a file read, the hive's own bookkeeping (post, status, title, focus). Anything not recognised counts
as a change, so a caller that must not touch a report of finished work (secondpass.py) errs towards leaving it alone. It reads shell the simple way
(no parser): good enough to say "only looked", never a guard against a hostile command."""
import re

LOOK_TOOLS = {"Read", "Grep", "Glob", "LS", "WebSearch", "WebFetch", "ToolSearch", "TodoWrite", "Skill", "BashOutput", "TaskOutput"}
LOOK_AGENTS = {"Explore", "Plan", "web-fetch"}   # helpers with no way to edit a file
LOOK = set("""awk base64 basename bc cal cat cd column comm cut date df diff dirname du echo egrep exit export expr false fgrep file fold free grep head hostname
 iconv id jq less local ls md5sum nl nproc od paste pdfinfo pdftotext printf pwd read readlink realpath return rg seq sed sha256sum sleep sort stat strings tac tail test tr
 true type uname uniq uptime wait wc which whoami xxd yes [ [[ : break continue fi done esac curl find python3 python""".split())
OWN = {"post", "read", "search", "who", "status", "rename", "focus", "asks", "help", "me", "find", "log", "progress", "--help"}   # the hive's own bookkeeping
KB = {"find", "open", "read", "search", "--help"}
SCRATCH_ONLY = {"cp", "mv", "mkdir", "rm", "touch", "tee", "unzip", "tar", "gunzip", "mktemp", "pdftoppm"}   # fine inside a scratch folder
PY_WRITES = re.compile(r"""open\([^)\n]*,\s*(?:mode\s*=\s*)?['"][rb]*[wax+]|write_(?:text|bytes)|\.(?:save|savefig|to_csv|to_excel|unlink|rename|replace_file|mkdir|touch)\(|subprocess|os\.(?:system|popen|remove|rename|replace|unlink|mkdir|makedirs|exec|spawn)|shutil|sqlite3|smtplib|urlretrieve|requests\.(?:post|put|patch|delete)|method\s*=|data\s*=|\bexec\(|__import__""")
CURL_SENDS = re.compile(r"(?:^|\s)(?:-[a-zA-Z]*[dFTOJ]|--(?:data|form|json|upload-file|remote-name|url-query)\S*)(?=\s|$|=|Q)")
HEREDOC = re.compile(r"<<-?\s*(['\"]?)(\w+)\1([^\n]*)\n(.*?)(?:\n[ \t]*\2(?=\n|$|\))|\Z)", re.S)
KEYWORD = re.compile(r"^(?:do|then|else|elif|if|while|until|time|command|!|\{|\}|\(|\)|\w+\s*\(\)\s*\{?|timeout\s+(?:-\S+\s+(?:\d+\s+)?)?\d+[smh]?|(?:[A-Za-z_]\w*=(?:\S*)))(?=\s|$|[({])\s*|^[({!]\s*")

def scratch(path, cwd, names):
    path = path.strip("\"'")
    if path.startswith(("/tmp/", "$TMPDIR", "${TMPDIR")) or path == "/tmp": return ".." not in path
    if (m := re.match(r"\$\{?(\w+)", path)): return m[1] in names and ".." not in path
    return not path.startswith(("/", "~", "$")) and ".." not in path and cwd

def shell(cmd, cwd=""):
    """The first thing in this command that may change something, or ""."""
    bodies = []
    def doc(m): bodies.append(m[4]); return " " + m[3]
    s = HEREDOC.sub(doc, cmd.replace("\\\n", " "))
    raw = s
    s = re.sub(r"\$'(?:\\.|[^'\\])*'|'[^']*'", "Q", s)
    def dq(m):   # a quoted word with no space keeps its text, so a quoted path is still a path
        inner = m[0][1:-1]
        subs = re.findall(r"\$\(([^()]*(?:\([^()]*\)[^()]*)*)\)|`([^`]*)`", inner)
        return (inner if re.fullmatch(r"[\w./${}~-]+", inner) else "Q") + "".join(f" ; {a or b} ; " for a, b in subs)
    s = re.sub(r'"(?:\\.|[^"\\])*"', dq, s)
    s = re.sub(r"(^|\s)#[^\n]*", r"\1", s)
    names = set(re.findall(r"(\w+)=\$\(\s*mktemp\b[^)]*\)", s)) | set(re.findall(r"(\w+)=(?:/tmp/|\$\{?TMPDIR)\S*", s))
    s = re.sub(r"\$\(\(.*?\)\)", "0", s); s = re.sub(r"\$\(|<\(|`", " ; ", s)
    here = bool(cwd.startswith("/tmp/") or "/.cache/" in cwd)
    funcs = set(re.findall(r"(\w+)\s*\(\)\s*\{", s))
    for part in re.split(r"\|\||&&|\|&|(?<![<>&\d])&(?![>&\d])|[;|\n]", s):
        for t in re.findall(r"(?:&|\d)?>{1,2}\|?\s*(&?[^\s;|&)]+)", part):
            if not (re.fullmatch(r"&\d|&-|/dev/(?:null|stdout|stderr)", t) or scratch(t, here, names)): return f"writes {t[:60]}"
        part = re.sub(r"(?:&|\d)?[<>]{1,2}\|?\s*&?[^\s;|&)]+", " ", part).strip()
        while (m := KEYWORD.match(part)) and m[0]: part = part[m.end():]
        w = part.strip(" )}").split()
        if not w or w[0] in ("for", "case", "select", "function", "in") or w[0] in funcs: continue
        if w[0] == "xargs":
            w = w[1:]
            while w and (w[0].startswith("-") or w[0].isdigit() or w[0] in ("{}", "Q")): w = w[1:]
            if not w: continue
        c = w[0].rsplit("/", 1)[-1]; rest = " " + " ".join(w[1:])
        if c in ("hive", "hive"):
            if len(w) > 1 and w[1] not in OWN: return f"{c} {w[1]}"
        elif c == "kb":
            if len(w) > 1 and w[1] not in KB: return f"kb {w[1]}"
        elif c in SCRATCH_ONLY:
            args = [x for x in w[1:] if not x.startswith("-")]
            if c == "cp": args = args[-1:]
            if c != "mktemp" and not all(scratch(x, here, names) for x in args): return part[:60]
        elif c not in LOOK: return part[:60]
        elif c == "cd": here = len(w) > 1 and bool(scratch(w[1], here, names))
        elif c == "sed" and re.search(r"\s(?:-[a-zA-Z]*i|--in-place)", rest): return part[:60]
        elif c == "find" and re.search(r"\s-(?:delete|exec|ok|fprint|fls)", rest): return part[:60]
        elif c == "curl":
            if CURL_SENDS.search(rest) or re.search(r"\s(?:-X|--request)[\s=]*(?!GET\b|HEAD\b)\S", rest): return part[:60]
            if any(t != "/dev/null" and t != "-" and not scratch(t, here, names) for t in re.findall(r"\s(?:-[a-zA-Z]*o|--output)[\s=]*(\S+)", rest)): return part[:60]
        elif c in ("python3", "python"):
            if not re.search(r"\s-c\b", rest) and not (bodies and (len([x for x in w[1:] if x != "-I"]) == 0 or "-" in w)) and "Q" not in w and len(w) > 1 and w[-1] not in ("-V", "--version"): return part[:60]
            if PY_WRITES.search(raw) or any(PY_WRITES.search(b) for b in bodies): return "python that may write"
        elif c == "awk" and re.search(r"system\(|print[^'\n]*>", raw): return part[:60]
    return ""

def changed(tool, inp, cwd=""):
    """Why this tool call may have changed something, or ""."""
    if tool == "Bash": return shell(str(inp.get("command") or ""), str(cwd or ""))
    if tool in ("Agent", "Task"): return "" if inp.get("subagent_type") in LOOK_AGENTS else "a helper"
    return "" if tool in LOOK_TOOLS else tool
