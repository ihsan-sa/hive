#!/usr/bin/env python3
"""When each Claude login's sign-in ends, said a week ahead: one line on the person's list, which goes by itself once they have signed in again.
Still the same sign-in on its last day: one more post, for an owner who doesn't open the app (0 of 5 outside Hives came back after a rejected login, 2026-12-25).

A usual sign-in renews itself every few hours until refreshTokenExpiresAt, about a month after it was made; a yearly one (`hive login signin NAME --year`)
has no refresh token and ends at its expiresAt. Until 2026-12-24 nothing said so and three of five logins would have ended in one week.
Reads only the dates, never a token. A login with no date (a Mac keeps its sign-in in the keychain, an API key) is never told about.

starter.py runs watch() about hourly; `hive login list` and the dash's Settings show ends_at()."""
import datetime as dt, json, os, re, secrets, sys, time
from pathlib import Path
import away, zone
from durable import append_line, write_whole

DAYS_AHEAD, DAY = 7, 86400
THREAD = "sign-in-ends"   # its own: a For you line in a thread whose status says Done counts as answered (away.view_rule)
TOLD = "login_end.json"   # {login: {"end": epoch it was told about, "post": the post that said so, "at": when, "last": the last day's post}}
TOGETHER = 1.5 * DAY       # the last day's post takes in the sign-ins that end up to this far off, so two on one day are one post
WAKING, LATE = range(8, 21), DAY / 2   # the last day's post waits for these hours of the person's day, unless less than LATE is left (the machine was off)

def ends_at(login):
    """Epoch seconds when this login's sign-in ends for good, or None when its credentials give no date."""
    try: o = json.loads((Path(login).expanduser() / ".credentials.json").read_text())["claudeAiOauth"]
    except (OSError, ValueError, KeyError, TypeError): return None
    if not isinstance(o, dict): return None
    t = o.get("refreshTokenExpiresAt") if o.get("refreshToken") else o.get("expiresAt")
    return t / 1000 if isinstance(t, (int, float)) and not isinstance(t, bool) and 0 < t < 1e15 else None

def emptied(login):
    """Has Claude ended this sign-in? Claude Code then leaves the file with both tokens empty. A one-year sign-in still has its access token, signing out by
    hand takes the entry away, and a Console sign-in's key is in .claude.json: none of those is one."""
    d = Path(login).expanduser()
    try: o = json.loads((d / ".credentials.json").read_text())["claudeAiOauth"]
    except (OSError, ValueError, KeyError, TypeError): return False
    if not isinstance(o, dict) or "accessToken" not in o or o["accessToken"] or o.get("refreshToken"): return False
    try: return not json.loads((d / ".claude.json").read_text()).get("primaryApiKey")
    except (OSError, ValueError, AttributeError): return True

ENV_SIGN_IN = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY")
def absent(login):
    """Is there no sign-in here at all? True after signing out by hand (Claude Code deletes the file, or takes its entry out), False with any kind of sign-in,
    None when that can't be read just now or the system keeps sign-ins elsewhere (a keychain)."""
    if not sys.platform.startswith("linux"): return None
    d = Path(login).expanduser()
    if not d.is_dir(): return None
    def load(name):
        try: v = json.loads((d / name).read_text())
        except FileNotFoundError: return {}
        if not isinstance(v, dict): raise ValueError(name)
        return v
    try: cred, conf, own = load(".credentials.json"), load(".claude.json"), load("settings.json")
    except (OSError, ValueError): return None
    env = own.get("env") if isinstance(own.get("env"), dict) else {}
    return not (cred.get("claudeAiOauth") or conf.get("primaryApiKey") or own.get("apiKeyHelper") or any(env.get(k) or os.environ.get(k) for k in ENV_SIGN_IN))

def day(t):
    """The end as the person's own date: "Dec 27", with the year when it isn't this one."""
    d = dt.datetime.fromtimestamp(t, zone.tz())
    return f"{d:%b} {d.day}" + (f", {d.year}" if d.year != dt.datetime.now(zone.tz()).year else "")

def week_over(resets, login, since):
    """When a signed-out login's weekly limit started over, if it did after `since`, else 0. resets: ~/.hive/usage_resets.json. Usage can't be read while
    signed out, so the last reset time Claude gave stays there (one sat unused with a new week while every other account filled, 2026-12-31)."""
    try: at = float(resets[login]["weekly"])
    except (KeyError, TypeError, ValueError): return 0
    return at if since < at <= time.time() else 0

def when(t):
    d = dt.datetime.fromtimestamp(t, zone.tz())
    return f"{d:%A, %B} {d.day}, {d.hour % 12 or 12}:{d.minute:02d} {'am' if d.hour < 12 else 'pm'} {zone.label()} time"

def words(rows, today=False, again=False):
    """The post for [(name, end)], soonest first. today: the first of them ends within a day. again: the second post, with no For you line, because the first post's still stands on the list.
    Keep the opening "Sign in again to Claude": the desktop app's notice for it opens the sign-in (hive-app lib.js SIGNIN_POST)."""
    names = [n for n, _ in rows]; all_ = " and ".join([", ".join(names[:-1]), names[-1]] if len(names) > 1 else names)
    ends = "\n".join(f"- {n}: {when(t)}" for n, t in rows)
    said = (f"Sign in again to Claude {'today' if today else 'this week'}. {'These sign-ins end' if len(rows) > 1 else 'This sign-in ends'} soon, and agents can't use the account after that:\n\n{ends}\n\n")
    return said + ("Do it in Settings › Accounts. Your agents keep working while you sign in." if again else
                   f"For you: sign in again to {all_} in Settings › Accounts, before {when(rows[0][1])}.")

def still_asked(names, board, now):
    """Which of these accounts an open For you line still asks the person to sign in again to. An agent that closed our line and asked again in its own words replaced it:
    One account's last day went by unsaid on 2026-12-26 because a line for three accounts had been closed for one that named two."""
    cut = now - 14 * DAY
    said = [r["text"].lower() for r in away.for_yous((p for p in away.lines(board) if (away.stamp(p.get("at")) or 0) >= cut), {}, {}, cut, latest_only=True)]
    return {n for n in names if any("sign in again" in t and re.search(rf"(?<![\w-]){re.escape(n.lower())}(?![\w-])", t) for t in said)}

def watch(logins, name, state, board, out=(), now=None):
    """Tells the person about each login whose sign-in ends within DAYS_AHEAD days, all of them in one post, and once more on its last day. Takes the line off
    their list when every login it named has a later end. out: logins Claude already rejects, which the starter tells about itself.
    Returns "today" or "this week", for the notice on the machine's screen, or None when it said nothing."""
    now = now or time.time(); f = Path(state) / TOLD
    try: told = json.loads(f.read_text())
    except (OSError, ValueError): told = {}
    before, ends = json.dumps(told, sort_keys=True), {l: ends_at(l) for l in logins}
    for l, r in list(told.items()):
        if l in ends and not (ends[l] and ends[l] > r["end"] + DAY): continue   # still the same sign-in. Under a day later isn't a new one
        del told[l]
        if r.get("post") and not any(x.get("post") == r["post"] for x in told.values()): away.close_for_yous([r["post"]], "starter", "signed in again, or the login was taken off")
    due = sorted(((l, t) for l, t in ends.items() if t and 0 < t - now <= DAYS_AHEAD * DAY and l not in told and l not in out), key=lambda x: x[1])
    def today(rows): return rows[0][1] - now <= DAY
    def post(rows, again=False):
        pid = dt.datetime.now().strftime("%m%d%H%M") + secrets.token_hex(2)
        append_line(board, {"id": pid, "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "from": "starter", "to": ["@person"], "thread": THREAD, "text": words([(name(l), t) for l, t in rows], today(rows), again)})
        return pid
    # told at least a day ago, not told twice, and its line not closed by an agent (the person may not want that account any more) unless another open line asks for the same
    shut = away.closed_for_yous()
    again = sorted(((l, ends[l]) for l, r in told.items() if ends.get(l) and 0 < ends[l] - now <= TOGETHER and l not in out and not r.get("last")
                    and now - r.get("at", 0) >= DAY), key=lambda x: x[1])
    if gone := {l for l, _ in again if str(told[l].get("post")) in shut}:
        asked = still_asked({name(l) for l in gone}, board, now)
        again = [x for x in again if x[0] not in gone or name(x[0]) in asked]
    said = None
    if due:
        pid, said = post(due), "today" if today(due) else "this week"
        told.update({l: {"end": t, "post": pid, "at": now} for l, t in due})
    if again and today(again) and (again[0][1] - now <= LATE or dt.datetime.fromtimestamp(now, zone.tz()).hour in WAKING):
        pid, said = post(again, again=True), "today"
        for l, _ in again: told[l]["last"] = pid
    if json.dumps(told, sort_keys=True) != before: write_whole(f, json.dumps(told))
    return said
