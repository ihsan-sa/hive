"""Writes that a kill, a full disk or a power cut can't turn into a lost message or job (test_faults.py breaks each one on purpose).

append_line: one JSON line onto a shared log such as the board. save_json / load_json: a state file kept in two copies."""
import fcntl, json, os, shutil, sys, time
from pathlib import Path

LOCK_WAIT_S = 10


def append_line(path, obj, wait=LOCK_WAIT_S):
    """Append obj as a line of its own, or raise having added nothing. A writer that was cut off leaves half a line with no newline; the next
    line used to join it, so neither could be read and its sender was told it was posted. Here the half line is closed first. When the
    disk fills mid-write, what was written is taken back. The lock is waited for only so long: a stuck holder can't stop the starter."""
    data = (json.dumps(obj) + "\n").encode()
    fd = os.open(path, os.O_RDWR | os.O_APPEND | os.O_CREAT, 0o666)
    try:
        end = time.monotonic() + wait
        while True:
            try: fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB); break
            except OSError:
                if time.monotonic() >= end: break
                time.sleep(0.02)
        start = os.fstat(fd).st_size
        if start and os.pread(fd, 1, start - 1) != b"\n": data = b"\n" + data
        n, err = 0, None
        try:
            while n < len(data): n += os.write(fd, data[n:])
        except OSError as e: err = e
        if err:
            if n and os.fstat(fd).st_size == start + n: os.ftruncate(fd, start)   # only if nobody without the lock wrote after us
            raise err
    finally: os.close(fd)


def copy_of(path): return Path(f"{path}.copy")


def write_whole(path, text, sync=True):
    p = Path(path); p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f".{p.name}.tmp")
    with tmp.open("w") as f:
        f.write(text)
        if sync and not os.environ.get("HIVE_TEST_NO_FSYNC"): f.flush(); os.fsync(f.fileno())
    os.replace(tmp, p)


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
