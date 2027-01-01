"""A run that ended its turn and was waiting on its own wake-up (Claude Code's ScheduleWakeup) when something killed it.

Its last result is clean, so the starter took it for finished, and the count or watch it was in the middle of stopped without a word:
a fresh Hive's 5-minute count, killed between two counts, never came back (hive-stars, 2026-12-31)."""
import json
from pathlib import Path

def pending(out):
    """True when the output ends with the run asleep until a wake-up it set itself: the last turn set one and then ended cleanly.
    Only ScheduleWakeup; a repeating CronCreate inside the session isn't read."""
    set_, ended = False, False
    try: lines = Path(out).read_text(errors="replace").splitlines()
    except (OSError, TypeError): return False
    for l in lines:
        try: e = json.loads(l)
        except ValueError: continue
        if not isinstance(e, dict) or e.get("parent_tool_use_id"): continue
        if e.get("type") == "result": ended = not e.get("is_error")
        elif e.get("type") == "assistant":
            if ended: set_ = ended = False   # the next turn: the wake-up came, or a message did
            m = e.get("message"); c = m.get("content") if isinstance(m, dict) else None
            for b in c if isinstance(c, list) else []:
                if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") == "ScheduleWakeup":
                    set_ = not (b.get("input") or {}).get("stop")
    return set_ and ended

def killed(rc):
    """Whether the exit says a signal ended it. None: an earlier starter's run, whose exit can't be read; asleep, it had no reason to go."""
    return rc is None or rc < 0 or rc in (129, 130, 137, 143)
