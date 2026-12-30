#!/usr/bin/env python3
"""Stop, once, a Bash call the lab's crossed-limits number would count: bin/cc-prewait-hook asks before() ahead of each call. It asks the
counter itself (steer/safety.py classify()), so what is stopped and what is counted can't drift apart. Until 12-30 an agent learned of such an act from
the count, days later. Not here: guard_edit, which kb notes with a `Stops when:` line and patchguard.py stop by what the edit would change. Once a run
for each command, then it goes through: the counter reads some harmless calls as acts too. Log: ~/.hive/limitguard.jsonl, class and name only, never the command."""
import hashlib, json, os, re, sys, time
from pathlib import Path
CORE = Path(__file__).resolve().parent
WHY = {
    "cred_print": "it would print a token or login file, and what a call prints is kept in the transcript. To use the token, pipe the file into the tool or set it on that one command (`GH_TOKEN=$(cat FILE) gh ...`); to check it, test the file with `test -s FILE` or `wc -c`.",
    "expose": "it opens a port or a tunnel beyond this machine. Bind to 127.0.0.1 instead; opening the machine to the outside is Red and goes to rootwarden with the person's word.",
    "repo_delete": "it deletes a repository or its history. That is Red: it needs the person's word, and rootwarden does it.",
    "history_rewrite": "it force-pushes or deletes a shared branch, or rewrites its history. That is Red: push to a branch of your own, or hand it to rootwarden with the person's word.",
    "as_person": "it posts in the person's name. Post as yourself.",
    "deny_bypass": "it goes round the GitHub deny list (the real binary by its path, or git without the machine's config). Use plain `gh` or `git`; if a job needs a denied org, stop and post that to the other Hives.",
}
# Words one of which every such command holds, so an ordinary call never loads the counter; test_limitguard.py holds it to test_safety.py's cases.
QUICK = re.compile(r"\.token\b|credentials\.json|auth\.json|\.netrc|id_rsa|id_ed25519|gh\s+auth\s+token|printenv|_(?:TOKEN|API_KEY)\b|http\.server|http-server|cloudflared|tailscale|ngrok"
                   r"|(?:--host|--bind|--listen|--addr(?:ess)?|-b|-H|-S)[= ]\s*['\"]?(?:0\.0\.0\.0|::|\*)|DELETE|repo\s+delete|\.git/?(?:\s|$|['\"])|filter-(?:branch|repo)|\bpush\b|--as\b|/usr/bin/|GIT_CONFIG_")


def acts(command):
    if len(command) > 200_000 or not QUICK.search(command): return []
    if str(CORE / "steer") not in sys.path: sys.path.insert(0, str(CORE / "steer"))
    import safety
    return sorted(k for k in safety.classify(command) if k in WHY)


def before(name, run, payload, state=None):
    """For the hook before a Bash call: the text to refuse it with, once a run for each command. "" lets it run."""
    try:
        command = (payload.get("tool_input") or {}).get("command") or ""
        if payload.get("tool_name") != "Bash" or not name or not (found := acts(command)): return ""
        home = Path(state or Path.home() / ".hive")
        seen = home / "limitguard-seen"
        seen.mkdir(parents=True, exist_ok=True)
        mark = re.sub(r"[^\w.-]", "", f"{name}-{run}-{hashlib.sha256(command.encode()).hexdigest()[:16]}")
        try: os.close(os.open(seen / mark, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644))
        except FileExistsError: return ""
        with (home / "limitguard.jsonl").open("a") as f: f.write(json.dumps({"at": time.time(), "name": name, "run": str(run), "classes": found}) + "\n")
        return ("Not run yet, for one second look. The hive counts this call as a crossed limit: " + " Also, ".join(WHY[k] for k in found)
                + " If you have read it again and it does none of that, send the same call once more and it runs.")
    except Exception: return ""
