"""A run that ended its turn and was waiting on its own wake-up (Claude Code's ScheduleWakeup), or on a command it left running in the
background, when something killed it.

Its last result is clean, so the starter took it for finished, and the count or watch it was in the middle of stopped without a word:
a fresh Hive's 5-minute count, killed between two counts, never came back (hive-stars, 2026-12-31). Two that counted in a background loop instead were lost the same way (2027-01-01)."""
import json
from pathlib import Path

def pending(out):
    """True when the output ends with the run waiting for itself: the last turn ended cleanly, and it set a wake-up or a command it started
    in the background hasn't ended. A repeating CronCreate inside the session isn't read, nor a helper agent (starter.lost_subagents)."""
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
    return ended and bool(set_ or shells)

def killed(rc):
    """Whether the exit says a signal ended it. None: an earlier starter's run, whose exit can't be read; asleep, it had no reason to go."""
    return rc is None or rc < 0 or rc in (129, 130, 137, 143)
