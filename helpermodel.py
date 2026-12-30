#!/usr/bin/env python3
"""helpermodel: once a run, after an agent starts a helper with the Agent tool and names no model, say that the helper took the
agent's own model and how to name one for the next. 2026-12-26: $234 of $528 of helper spend was helpers with no model named, on
Opus (improve-survey, w95c0; read with projects/improve-survey/spend_gap.py). Only for agents on Opus or Fable: on Sonnet or Haiku
an inherited model costs no more. Quiet for a fork (always its parent's model), for a kind with a model of its own (web-fetch), and
for a helper's own calls. HELPER_MODEL_SEEN moves the marks for a test."""
import os, re
from pathlib import Path

SEEN = Path(os.environ.get("HELPER_MODEL_SEEN") or Path.home() / ".hive/state/helper-model-noted")
INHERITS = ("", "general-purpose", "claude", "explore", "plan")
NOTE = ("That helper was started with no `model`, so it runs on yours ({m}). Name one on each helper after this: `haiku` for search, "
        "lookups, log reading and summaries, `sonnet` for ordinary edits and checks, `opus` for hard or risky judgment. "
        "Leave this one running; no need to reply.")

def running(payload):
    """The model of the last reply in this chat's file: a run started with no model picked has none on record (33 of 1,422 runs, 12-27 to 12-30)."""
    try:
        with open(payload.get("transcript_path") or "", "rb") as f:
            f.seek(max(0, f.seek(0, 2) - 400_000)); found = re.findall(rb'"model": ?"(claude-[a-z0-9.-]+)"', f.read())
        return found[-1].decode() if found else ""
    except OSError: return ""

def note(name, rec, payload):
    if payload.get("tool_name") not in ("Agent", "Task") or payload.get("agent_id") or not name: return ""
    i = payload.get("tool_input") or {}
    if i.get("model") or str(i.get("subagent_type") or "").lower() not in INHERITS: return ""
    m = str(rec.get("model") or running(payload)).lower()
    if not re.search("opus|fable", m): return ""
    mark = SEEN / f"{name}-{re.sub(r'[^0-9A-Za-z]', '', str(rec.get('at', '')))}"
    if mark.exists(): return ""
    mark.parent.mkdir(parents=True, exist_ok=True); mark.touch()
    return NOTE.format(m=m)
