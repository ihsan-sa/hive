# As the Hive's user: does the real Claude Code start here, in and out of the sandbox, and what does the app say while nobody is signed in?
# It never prints the app's key, its address or a sign-in link.
import glob, hashlib, hmac, json, os, re, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
H = Path.home(); fail = 0
sys.path.insert(0, str(H / "core"))
def say(ok, what, detail=""):
    global fail
    fail |= not ok
    print(f"RESULT {'ok  ' if ok else 'FAIL'} {what}" + (f" :: {str(detail)[-900:]}" if detail else ""), flush=True)
def note(x): print("RESULT --   " + str(x)[:900], flush=True)
def run(a, env=None, t=60):
    try: r = subprocess.run(a, env=env, capture_output=True, text=True, timeout=t, stdin=subprocess.DEVNULL); return r.returncode, (r.stdout + r.stderr).strip()
    except subprocess.TimeoutExpired: return "timeout", ""
VER = r"\d+\.\d+\.\d+ \(Claude Code\)"

rc, out = run(["claude", "--version"]); say(rc == 0 and re.search(VER, out), "claude --version as the Hive user", out)
rc, out = run(["claude", "auth", "status", "--json"]); note(f"claude auth status: exit {rc}")
say('"loggedIn": false' in out or '"loggedIn":false' in out, "claude auth status says not signed in", "" if "false" in out else out)

import sandbox as sb
rc, out = run([str(H / ".local/bin/hive"), "sandbox", "check", "--json"]); say('"works": true' in out, "hive sandbox check", "" if '"works": true' in out else out)
d = Path(tempfile.mkdtemp(dir=H)); (d / "home").mkdir(); (d / "sock").mkdir()
def boxed(argv, t=60):
    a, e = sb.wrap(argv, {"PATH": os.environ["PATH"]}, "check", d / "home", d / "sock"); return run(a, e, t)
rc, out = boxed(["claude", "--version"]); say(rc == 0 and re.search(VER, out), "claude --version inside the sandbox", out)
rc, out = boxed(["claude", "auth", "status", "--json"]); say('"loggedIn": false' in out or '"loggedIn":false' in out, "inside the sandbox it says not signed in", "" if "false" in out else out)
rc, out = boxed(["claude", "-p", "hi", "--output-format", "json"], 90); note(f"claude -p in the sandbox, not signed in: exit {rc}: {out[:300]}")

# The Hive finds Claude's process by its name when it stops an agent, and nixpkgs starts it through a wrapper that changes the name.
a, e = sb.wrap(["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], {"PATH": os.environ["PATH"]}, "check", d / "home", d / "sock")
p = subprocess.Popen(a, env=e, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
names = {}
for _ in range(16):
    time.sleep(.5)
    kids = {}
    for f in glob.glob("/proc/[0-9]*/stat"):
        try: s = open(f).read()
        except OSError: continue
        kids.setdefault(int(s.rsplit(")", 1)[1].split()[1]), []).append((int(s.split()[0]), s[s.index("(") + 1:s.rindex(")")]))
    todo = [p.pid]
    while todo:
        for q, n in kids.get(todo.pop(), []): names[q] = n; todo.append(q)
note(f"process names under a running claude: {sorted(set(names.values()))}, still running: {p.poll() is None}")
import starter
note("the installed Hive " + ("has" if hasattr(starter, "CLAUDE_COMM") else "does not have") + " the fix for Claude's process name")
known = [q for q in names if starter.is_claude(q)]
note("its command line starts with: " + repr([open(f"/proc/{q}/cmdline").read().split(chr(0))[0] for q, n in names.items() if "claude" in n]))
say(len(known) == 1, "the Hive recognises the running Claude, so it can stop it cleanly", "" if known else names)
try: os.killpg(p.pid, 9)
except OSError: pass

web = json.loads((next(H.glob(".h*/web.json"))).read_text()); port = web["port"]
ck = f"app_session_{port}=" + hmac.new(str(web["secret"]).encode(), b"session", hashlib.sha256).hexdigest()
def api(path, body=None):
    o = f"http://127.0.0.1:{port}"
    r = urllib.request.Request(o + path, data=None if body is None else json.dumps(body).encode(), headers={"Cookie": ck, "Origin": o, "Content-Type": "application/json", "X-H2-Dash": "1", "X-Hive-Dash": "1"})
    try: return json.loads(urllib.request.urlopen(r, timeout=60).read())
    except urllib.error.HTTPError as x: return {"http": x.code, "said": x.read()[:200].decode(errors="replace")}
s = api("/api/app").get("setup") or {}
note("the app's setup: " + json.dumps({k: s.get(k) for k in ("signed_in", "claude", "boxed", "starter", "logins", "api_key")}))
say(s.get("signed_in") is False and s.get("claude") is True, "the app has found Claude Code and shows it as not signed in")

# Pressing Sign in: does Claude's own sign-in start and hand the app a link? Nobody opens it.
r = api("/api/signin", {}); v = {}
for _ in range(30):
    v = api("/api/signin")
    if v.get("url") or v.get("link") or v.get("state") in ("failed", "waiting", "code"): break
    time.sleep(1)
link = next((x for x in v.values() if isinstance(x, str) and x.startswith("https://")), "")
note(f"Sign in pressed: state {v.get('state')}, a link: {link.split('/')[2] if link else 'none'}, why: {v.get('why')}, started: {r.get('state') or r}")

run([str(H / ".local/bin/hive"), "post", "--thread", "vmprobe", "@new say hello"]); time.sleep(25)
for l in (H / "board.jsonl").read_text().splitlines()[-6:]:
    x = json.loads(l); note(f"board: {x.get('from')}: {re.sub(r'http://[^ ]*', '(address)', x.get('text') or '')[:350]}")
sys.exit(fail)
