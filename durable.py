"""Writes that a kill, a full disk or a power cut can't turn into a lost message or job (test_faults.py breaks each one on purpose).

append_line: one JSON line onto a shared log such as the board. save_json / load_json: a state file kept in two copies.
locked: hold a lock from the read of a file to its write, so two writers at once don't undo each other."""
import concurrent.futures, contextlib, fcntl, json, os, shutil, sys, time
from pathlib import Path

LOCK_WAIT_S = 10


class Busy(OSError):
    """Another program kept the lock for the whole wait. Nothing was written."""


def got_lock(fd, wait=LOCK_WAIT_S):
    """Take the lock on an open file or folder, waiting WAIT seconds at most. Whether it was got."""
    end = time.monotonic() + wait
    while True:
        try: fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB); return True
        except OSError:
            if time.monotonic() >= end: return False
            time.sleep(0.02)


@contextlib.contextmanager
def locked(path, wait=None):
    """Hold PATH's lock for the `with` block, or raise Busy: a stuck holder must not stop everyone after it. PATH is a lock file (made when
    missing) or a folder. Lock before the read, not just around the write: else the write undoes what another program wrote in between."""
    fd = os.open(path, os.O_RDONLY | (0 if os.path.isdir(path) else os.O_CREAT) | os.O_CLOEXEC, 0o666)
    try:
        if not got_lock(fd, LOCK_WAIT_S if wait is None else wait): raise Busy(f"another program has been writing here for {LOCK_WAIT_S if wait is None else wait:g} seconds, so nothing was changed. Try again in a minute")
        yield
    finally: os.close(fd)


def append_line(path, obj, wait=LOCK_WAIT_S):
    """Append obj as a line of its own, or raise. A writer that was cut off leaves half a line with no newline; the next
    line used to join it, so neither could be read and its sender was told it was posted. Here the half line is closed first. When the
    disk fills mid-write, what was written is taken back. The lock is waited for only so long: a stuck holder can't stop the starter.
    So a writer without the lock can land inside a line the disk takes in two parts, and either sender lost its post without a word
    (blind-panel-1226 R16-2). Each line is read back, and written again when it doesn't stand whole."""
    line = (json.dumps(obj) + "\n").encode()
    fd = os.open(path, os.O_RDWR | os.O_APPEND | os.O_CREAT, 0o666)
    try:
        got_lock(fd, wait)   # not got: the post goes on without it
        for _ in range(3):
            start = os.fstat(fd).st_size
            _add(fd, start, line)
            if _whole(fd, start, line): return
        raise OSError(f"{path}: the line was broken up by another writer three times")
    finally: os.close(fd)


def _add(fd, start, line):
    """Write the line at the end of the file, which is `start` bytes long, or raise having added nothing."""
    data = b"\n" + line if start and os.pread(fd, 1, start - 1) != b"\n" else line
    n = 0
    try:
        while n < len(data): n += os.write(fd, data[n:])
    except OSError:
        if n and os.fstat(fd).st_size == start + n: os.ftruncate(fd, start)   # only if nobody without the lock wrote after us
        raise


def _whole(fd, start, line):
    """Whether the line stands on its own in what was added to the file since it was `start` bytes long."""
    at = max(start - 1, 0)
    try: new = os.pread(fd, os.fstat(fd).st_size - at, at)
    except OSError: return True   # it is written; writing it again because it can't be read back would only double it
    return b"\n" + line in (new if start else b"\n" + new)


def is_post(v):
    """Whether a line of the board has the shape every reader of it counts on. A field may be missing; one that is there is text, and `to` is names."""
    if not isinstance(v, dict) or any(v.get(k) is not None and not isinstance(v[k], str) for k in ("id", "at", "from", "thread", "text")): return False
    to = v.get("to")
    return to is None or isinstance(to, str) or isinstance(to, list) and all(isinstance(t, str) for t in to)


def set_aside(path, start, chunk, kept):
    """Take the lines of `chunk` (read from byte `start` of the board) that are JSON but no post out of it, and return how many. One such line
    (`null`, a number, a post whose `to` is 5) stopped the starter at every start and `hive read` with it, until someone edited the file by hand.
    The line goes to `kept` first, then its bytes on the board become spaces, so every offset into the board still holds."""
    odd = []
    for line in chunk.split(b"\n"):
        if line.strip():
            try: v = json.loads(line)
            except ValueError: v = {}   # not JSON: every reader skips it already
            except RecursionError: v = None   # brackets thousands deep: a reader that skips a ValueError stops on this
            if not is_post(v): odd.append((start, line))
        start += len(line) + 1
    if not odd: return 0
    with open(kept, "ab") as f:
        f.write(b"".join(l + b"\n" for _, l in odd)); f.flush(); os.fsync(f.fileno())
    fd = os.open(path, os.O_RDWR)
    try:
        for at, line in odd:
            if os.pread(fd, len(line), at) == line: os.pwrite(fd, b" " * len(line), at)
    finally: os.close(fd)
    return len(odd)


def copy_of(path): return Path(f"{path}.copy")


def write_whole(path, text, sync=True):
    p = Path(path); p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f".{p.name}.tmp")
    with tmp.open("w") as f:
        f.write(text)
        if sync and not os.environ.get("HIVE_TEST_NO_FSYNC"): f.flush(); os.fsync(f.fileno())
    os.replace(tmp, p)


def write_all(texts):
    """write_whole for several files ({path: text}), flushed at the same time: the drive takes them in one go, so four cost about what one does
    (6 ms against 34, measured 2026-12-26). No file gets its name before every one is on disk, and they get them in the order given."""
    tmps = {p: p.with_name(f".{p.name}.tmp") for p in map(Path, texts)}
    def write(p, text):
        with tmps[p].open("w") as f:
            f.write(text)
            if not os.environ.get("HIVE_TEST_NO_FSYNC"): f.flush(); os.fsync(f.fileno())
    with concurrent.futures.ThreadPoolExecutor(len(tmps) or 1) as ex: list(ex.map(write, tmps, texts.values()))
    for p, tmp in tmps.items(): os.replace(tmp, p)


def save_json(path, v, indent=1):
    """The file, then its copy: whichever one a cut damages, the other is whole."""
    text = json.dumps(v, indent=indent)
    write_whole(path, text); write_whole(copy_of(path), text)


def load_json(path, default, ok=lambda v: True, missing_from_copy=False):
    """(value, how): how is "ok", "missing", "copy" (the file was damaged and its copy is used), "lost" (no whole
    copy either, so default) or "unread" (the disk gave an error on it or on its copy, which may be whole, so the caller must not write over it).
    A damaged file is kept as NAME.bad, and a good copy is put back in its place at once, so the next reader doesn't find it missing."""
    p = Path(path)
    def read(f):
        v = json.loads(Path(f).read_text())
        if not ok(v): raise ValueError("not what this file holds")
        return v
    try: return read(p), "ok"
    except FileNotFoundError:
        if not missing_from_copy or not copy_of(p).exists(): return default, "missing"
    except ValueError:
        try: shutil.copyfile(p, f"{p}.bad")
        except OSError: pass
    except OSError as e: print(f"{p.name}: {e}", file=sys.stderr); return default, "unread"
    try: v = read(copy_of(p))
    except (FileNotFoundError, ValueError): return default, "lost"
    except OSError as e: print(f"{copy_of(p).name}: {e}", file=sys.stderr); return default, "unread"   # the copy may be whole
    try: write_whole(p, json.dumps(v, indent=1))
    except OSError: pass
    return v, "copy"
