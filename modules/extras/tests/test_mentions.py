#!/usr/bin/env python3
"""The fresh readers hive-extras starts attach no file that a quoted diff or post names with `@`. A stub claude, no usage."""
import importlib.machinery, importlib.util, json, os, tempfile, types
from pathlib import Path
T = Path(tempfile.mkdtemp(prefix="extras-")); (T / "claude").write_text('#!/bin/sh\necho "$CLAUDE_CODE_DISABLE_FILE_MENTIONS" >> "$SEEN"\ncat > /dev/null\necho VOTE: yes\n'); (T / "claude").chmod(0o755)
os.environ.update(PATH=f"{T}:{os.environ['PATH']}", SEEN=str(T / "seen")); os.environ.pop("CLAUDE_CODE_DISABLE_FILE_MENTIONS", None)
ld = importlib.machinery.SourceFileLoader("extras", str(Path(__file__).resolve().parent.parent / "hive-extras"))
X = importlib.util.module_from_spec(importlib.util.spec_from_loader("extras", ld)); ld.exec_module(X); X.HOME = T
try: X.emit("see @a1234", types.SimpleNamespace(run=True, model=None))
except SystemExit as e: assert not e.code
X.cmd_tribunal(types.SimpleNamespace(step="see @a1234", others=None, run=True, seats=2, model=None))
assert (T / "seen").read_text().split() == ["1"] * 3, (T / "seen").read_text()
print("ok: one reader and two seats, none attaches a file")
