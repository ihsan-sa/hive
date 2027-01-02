"""A run that ended its turn and was waiting on its own wake-up (Claude Code's ScheduleWakeup), or on a command it left running in the
background, when something killed it.

Its last result is clean, so the starter took it for finished, and the count or watch it was in the middle of stopped without a word:
a fresh Hive's 5-minute count, killed between two counts, never came back (hive-stars, 2026-12-31). Two that counted in a background loop instead were lost the same way (2027-01-01)."""
import datetime as dt, json
from pathlib import Path

LATE_S = 120   # how long after its time a wake-up is still waited for
_read = {}      # output file -> ((its time, its size), what alarm() found): a sleeping run is looked at every few seconds, for up to an hour

def alarm(out):
    """The wake-up the run set itself that hasn't come yet, or that was due and never came: {"at": epoch s, "reason", "prompt"}. None when it set none, called it off, or has
    said anything since it was due. The starter must not take such a run for finished: an agent that checks once an hour is quiet far longer than done_grace_s, and the
    starter ended it after 15 minutes with nothing left to bring it back (hive-stars, 2027-01-02)."""
    try: st = Path(out).stat()
    except (OSError, TypeError): return None
    key = (st.st_mtime, st.st_size)
    if _read.get(str(out), (None,))[0] != key:
        _read.pop(str(out), None)
        while len(_read) > 200: _read.pop(next(iter(_read)))
        _read[str(out)] = (key, _last_set(out))
    a = _read[str(out)][1]
    return dict(a) if a and st.st_mtime < a["at"] - 10 else None   # 10: it may come a few seconds early

def _last_set(out):
    asked, a = {}, None
    try: f = Path(out).open(errors="replace")
    except OSError: return None
    with f:
        for l in f:
            if "ScheduleWakeup" not in l and "scheduledFor" not in l: continue
            try: e = json.loads(l)
            except ValueError: continue
            if not isinstance(e, dict) or e.get("parent_tool_use_id") or e.get("type") not in ("assistant", "user"): continue
            m = e.get("message"); c = m.get("content") if isinstance(m, dict) else None
            for b in c if isinstance(c, list) else []:
                if not isinstance(b, dict): continue
                if b.get("type") == "tool_use" and b.get("name") == "ScheduleWakeup":
                    i = b.get("input") if isinstance(b.get("input"), dict) else {}
                    if i.get("stop"): a = None
                    else: asked[b.get("id")] = i
                elif b.get("type") == "tool_result" and b.get("tool_use_id") in asked:
                    i, got = asked.pop(b["tool_use_id"]), e.get("tool_use_result")
                    at = got.get("scheduledFor") if isinstance(got, dict) else None
                    if isinstance(at, (int, float)) and at > 0: a = {"at": at / 1000, "reason": str(i.get("reason") or "")[:300], "prompt": str(i.get("prompt") or "")[:2000]}
    return a

def asleep(out, now):
    """Whether the run sleeps until a wake-up of its own that can still come."""
    a = alarm(out)
    return bool(a) and now < a["at"] + LATE_S

def lost_note(a, name, now):
    """What a run is told when it is started again and the wake-up it had set went with the old one."""
    when = dt.datetime.fromtimestamp(a["at"], dt.timezone.utc).strftime("%H:%M UTC")
    return (f" The wake-up you had set yourself for {when}{' (' + json.dumps(a['reason'], ensure_ascii=False) + ')' if a.get('reason') else ''} is gone: it ended with that run, so nothing wakes you for it. "
            + ("Its time has passed, so do what it was for now. " if now >= a["at"] else f"If you still need it, set it again before you end your turn, or use `hive remind at +{max(1, round((a['at'] - now) / 60))}m \"WHAT\" --to {name}`, which outlasts a restart. ")
            + (f"What you had told yourself to do then: {json.dumps(a['prompt'], ensure_ascii=False)}" if a.get("prompt") else ""))

def pending(out):
    """True when the output ends with the run waiting for itself: the last turn ended cleanly, and it set a wake-up or a command it started
    in the background hasn't ended. A repeating CronCreate is turned away before it is set (bin/cc-timer-hook); not read: a helper agent (starter.lost_subagents)."""
    set_, ended, shells = False, False, set()
    try: lines = Path(out).read_text(errors="replace").splitlines()
    except (OSError, TypeError): return False
    for l in lines:
        try: e = json.loads(l)
        except ValueError: continue
        if not isinstance(e, dict) or e.get("parent_tool_use_id"): continue
        if e.get("type") == "system" and e.get("subtype") == "task_started" and e.get("task_type") == "local_bash" and not e.get("owned_by_subagent"): shells.add(e.get("task_id"))
        elif e.get("type") == "system" and e.get("subtype") == "task_notification": shells.discard(e.get("task_id"))
        elif e.get("type") == "result": ended = not e.get("is_error")
        elif e.get("type") == "assistant":
            if ended: set_ = ended = False   # the next turn: the wake-up came, or a message did
            m = e.get("message"); c = m.get("content") if isinstance(m, dict) else None
            for b in c if isinstance(c, list) else []:
                if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") == "ScheduleWakeup":
                    set_ = not (b.get("input") or {}).get("stop")
    return ended and bool(set_ or shells or alarm(out))   # alarm: one set some turns ago and still to come

def killed(rc):
    """Whether the exit says a signal ended it. None: an earlier starter's run, whose exit can't be read; asleep, it had no reason to go."""
    return rc is None or rc < 0 or rc in (129, 130, 137, 143)
