#!/usr/bin/env python3
"""When each Claude login's sign-in ends, said a week ahead: one line on the person's list, which goes by itself once they have signed in again.

A usual sign-in renews itself every few hours until refreshTokenExpiresAt, about a month after it was made; a yearly one (`hive login signin NAME --year`)
has no refresh token and ends at its expiresAt. Until 2026-12-24 nothing said so and three of five logins would have ended in one week.
Reads only the dates, never a token. A login with no date (a Mac keeps its sign-in in the keychain, an API key) is never told about.

starter.py runs watch() about hourly; `hive login list` and the dash's Settings show ends_at()."""
import datetime as dt, json, secrets, time
from pathlib import Path
import away, zone
from durable import append_line, write_whole

DAYS_AHEAD, DAY = 7, 86400
THREAD = "sign-in-ends"   # its own: a For you line in a thread whose status says Done counts as answered (away.view_rule)
TOLD = "login_end.json"   # {login: {"end": epoch it was told about, "post": the post that said so}}

def ends_at(login):
    """Epoch seconds when this login's sign-in ends for good, or None when its credentials give no date."""
    try: o = json.loads((Path(login).expanduser() / ".credentials.json").read_text())["claudeAiOauth"]
    except (OSError, ValueError, KeyError, TypeError): return None
    if not isinstance(o, dict): return None
    t = o.get("refreshTokenExpiresAt") if o.get("refreshToken") else o.get("expiresAt")
    return t / 1000 if isinstance(t, (int, float)) and not isinstance(t, bool) and 0 < t < 1e15 else None

def day(t):
    """The end as the person's own date: "Dec 27", with the year when it isn't this one."""
    d = dt.datetime.fromtimestamp(t, zone.tz())
    return f"{d:%b} {d.day}" + (f", {d.year}" if d.year != dt.datetime.now(zone.tz()).year else "")

def when(t):
    d = dt.datetime.fromtimestamp(t, zone.tz())
    return f"{d:%A, %B} {d.day}, {d.hour % 12 or 12}:{d.minute:02d} {'am' if d.hour < 12 else 'pm'} {zone.label()} time"

def words(rows):
    """The post for [(name, end)], soonest first."""
    names = [n for n, _ in rows]; all_ = " and ".join([", ".join(names[:-1]), names[-1]] if len(names) > 1 else names)
    ends = "\n".join(f"- {n}: {when(t)}" for n, t in rows)
    return (f"Sign in again to Claude this week. {'These sign-ins end' if len(rows) > 1 else 'This sign-in ends'} soon, and agents can't use the account after that:\n\n{ends}\n\n"
            f"For you: sign in again to {all_} in Settings › Accounts, before {when(rows[0][1])}.")

def watch(logins, name, state, board, out=(), now=None):
    """Tells the person once about each login whose sign-in ends within DAYS_AHEAD days, all of them in one post, and takes the line off their list
    when every login it named has a later end. out: logins Claude already rejects, which the starter tells about itself. Returns the post's id, or None."""
    now = now or time.time(); f = Path(state) / TOLD
    try: told = json.loads(f.read_text())
    except (OSError, ValueError): told = {}
    before, ends = json.dumps(told, sort_keys=True), {l: ends_at(l) for l in logins}
    for l, r in list(told.items()):
        if l in ends and not (ends[l] and ends[l] > r["end"] + DAY): continue   # still the same sign-in. Under a day later isn't a new one
        del told[l]
        if r.get("post") and not any(x.get("post") == r["post"] for x in told.values()): away.close_for_yous([r["post"]], "starter", "signed in again, or the login was taken off")
    due = sorted(((l, t) for l, t in ends.items() if t and 0 < t - now <= DAYS_AHEAD * DAY and l not in told and l not in out), key=lambda x: x[1])
    pid = None
    if due:
        pid = dt.datetime.now().strftime("%m%d%H%M") + secrets.token_hex(2)
        append_line(board, {"id": pid, "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "from": "starter", "to": ["@person"], "thread": THREAD, "text": words([(name(l), t) for l, t in due])})
        told.update({l: {"end": t, "post": pid} for l, t in due})
    if json.dumps(told, sort_keys=True) != before: write_whole(f, json.dumps(told))
    return pid
