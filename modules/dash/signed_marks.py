"""Which board posts carry a signature from a key root pinned, for the chat's ✓ (projects/dash-rethink/goals.md rung 12,
projects/word-shell/SIGNED-FROM-START.md). core/signed.py does the checking, exactly as `hive read` does; this only keeps the
answers so the dash doesn't re-run the elliptic-curve maths (about 5 ms a post) on every poll.

marks() answers {post id: state} for the signed posts whose state isn't "unpinned": "pinned" (the page draws ✓), "revoked" and
"bad". An unpinned key is the common case and proves nothing, so it's left out and the page draws nothing for it, as for an
unsigned post. A ✓ is evidence of who wrote a post, never a word: it lifts no limit (SIGNED-FROM-START.md, warden's point 10).

The board is read from where the last call stopped. A change to root's pin files (pins.json for this Hive, the machine's
person-keys.json) starts the count again, so a key pinned or withdrawn later shows on old posts too."""
import json, os, subprocess, sys, threading
from pathlib import Path

HOME = Path.home()
sys.path.insert(0, str(HOME / "core"))
import signed  # noqa: E402

class Marks:
    def __init__(self, board, pins=None, hive_pins=None, budget_s=2.0):
        """board: the board file. pins, hive_pins: stand-ins for signed.pins and signed.hive_pins (tests)."""
        self.board, self.budget = Path(board), budget_s
        self._pins = pins or signed.pins
        self._hive_pins = hive_pins or signed.hive_pins
        self.lock = threading.Lock()
        self.reset(None)

    def reset(self, key):
        self.key, self.off, self.first, self.out, self.todo = key, 0, {}, {}, []

    def keys(self):
        hid, hk = self._hive_pins()
        return hid, {**self._pins(), **hk}

    def apart(self):
        """The first pass over the whole board, in a program of its own: 17 s of sums for 2,260 signed posts on 2026-12-31, and inside the
        dash every page waited behind it after a restart. It gets this one's pins, and marks() reads on from its place in the board
        (and starts again if the pins have changed since). Until then marks() answers what's known. True when it worked; if not,
        nothing is kept and marks() checks it all here, as before."""
        with self.lock:
            try:
                r = subprocess.run(["nice", "-n", "5", sys.executable, "-I", os.path.abspath(__file__), "--all", str(self.board)],
                                   input=json.dumps(self.keys()), capture_output=True, text=True, timeout=300)
                if r.returncode: raise ValueError((r.stderr.strip().splitlines() or [f"exit {r.returncode}"])[-1][:200])
                d = json.loads(r.stdout); got = str(d["key"]), int(d["off"]), dict(d["first"]), dict(d["out"])
            except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as ex:
                print(f"(signatures checked in the dash itself: {type(ex).__name__}: {ex})", file=sys.stderr, flush=True)
                return False
            self.reset(None); self.key, self.off, self.first, self.out = got
            return True

    def marks(self):
        """{id: state} for the signed posts that aren't plain unpinned. Each call does at most budget_s of checking, so the first
        call after a start answers in time and later ones fill in the rest (a few seconds of polls for 2,000 signed posts)."""
        import time
        if not self.lock.acquire(blocking=False): return dict(self.out)   # another call (the dash's warm-up) is checking: answer what's known now
        try:
            hid, pinned = self.keys()
            key = json.dumps([hid, pinned], sort_keys=True)
            if key != self.key: self.reset(key)
            try:
                with self.board.open("rb") as f:
                    f.seek(self.off); chunk = f.read()
            except OSError: return dict(self.out)
            end = chunk.rfind(b"\n") + 1   # a line still being written waits for the next call
            for line in chunk[:end].splitlines():
                if b'"sig"' not in line: continue
                try: p = json.loads(line)
                except ValueError: continue
                if not isinstance(p, dict) or not p.get("sig") or not isinstance(p.get("id"), str): continue
                s = p["sig"]
                if isinstance(s, dict) and isinstance(s.get("nonce"), str): self.first.setdefault(s["nonce"], p["id"])
                self.todo.append(p)
            self.off += end
            stop = time.monotonic() + self.budget
            while self.todo and time.monotonic() < stop:
                p = self.todo.pop(0)
                st = signed.check(p, self.first, pinned, hid)["state"]
                if st not in ("unpinned", "none"): self.out[p["id"]] = st
            return dict(self.out)
        finally: self.lock.release()


if __name__ == "__main__" and sys.argv[1:2] == ["--all"]:   # apart()'s own call
    hid, pinned = json.load(sys.stdin)
    m = Marks(sys.argv[2], pins=lambda: pinned, hive_pins=lambda: (hid, {}), budget_s=float("inf")); m.marks()
    json.dump({"key": m.key, "off": m.off, "first": m.first, "out": m.out}, sys.stdout)
