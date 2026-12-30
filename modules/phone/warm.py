"""Keeps the service's own program code in memory while nobody is on a call.

The models are safe: they are the service's own memory and it has no swap. Its program code (Python, onnxruntime,
ctranslate2 ...) is only a copy of files on disk. When the machine is short of memory Linux drops the pages that
haven't been used for a while, and after an idle hour nearly all of them are gone. The next call then waits for the
disk before it can say hello.

So: once the models are ready, note which pages of those files are in memory (`look`), and read one byte of each every
EVERY seconds (`touch`). A page that is used that often stays; one that was dropped comes back now, not in a call.

The bytes are read by the kernel (`pwritev` into a small memory file), so a file that was unmapped since gives an error
there and not a crash here, and Python's lock is free meanwhile. Linux only.
"""
import ctypes, os, threading, time

EVERY = float(os.environ.get("PHONE_WARM_S", 10))   # seconds between two rounds; 0 turns it off
MOST = 400 << 20      # bytes: never hold more than this (a warmed-up service has about 300 MB)
PAGE = os.sysconf("SC_PAGESIZE")
BATCH = 1024          # the most pieces one pwritev takes (IOV_MAX)
_pages, _lock, _go = None, threading.Lock(), threading.Event()
LINUX = os.path.exists("/proc/self/pagemap")   # nothing here works or is needed on a Mac
_libc = ctypes.CDLL(None, use_errno=True)
if LINUX: _libc.pwritev.argtypes = [ctypes.c_int, ctypes.c_void_p, ctypes.c_int, ctypes.c_long]; _libc.pwritev.restype = ctypes.c_ssize_t


def files():
    """[(start, end, path)] for every file on disk that is mapped into this process and may be read."""
    out = []
    for line in open("/proc/self/maps"):
        f = line.rstrip("\n").split(None, 5)
        if len(f) < 6 or f[4] == "0" or f[1][0] != "r": continue
        if not f[5].startswith("/") or f[5].startswith(("/dev/", "/memfd:")) or f[5].endswith(" (deleted)"): continue
        a, b = f[0].split("-"); out.append((int(a, 16), int(b, 16), f[5]))
    return out


def present():
    """The addresses of the pages of those files that are in memory now."""
    import numpy as np
    got = []
    with open("/proc/self/pagemap", "rb", buffering=0) as pm:
        for a, b, _ in files():
            n = (b - a) // PAGE; raw = os.pread(pm.fileno(), n * 8, a // PAGE * 8)
            got.append(a + PAGE * np.flatnonzero(np.frombuffer(raw, np.uint64) >> np.uint64(63)))
    return np.concatenate(got).astype(np.uint64) if got else np.zeros(0, np.uint64)


def look():
    """Adds what is in memory now to the pages kept. Called when the models are ready and after each call, because a
    call uses code that starting up doesn't. Returns how many pages are kept."""
    global _pages
    import numpy as np
    now = present()
    with _lock:
        both = now if _pages is None else np.union1d(_pages, now)
        if len(both) * PAGE <= MOST: _pages = both
        elif _pages is None: _pages = both[:MOST // PAGE]
        return len(_pages)


def touch():
    """Reads one byte of every kept page. Returns (pages read, pages that are no longer mapped)."""
    import numpy as np
    with _lock: pages = _pages
    if pages is None or not len(pages): return 0, 0
    iov = np.ones((len(pages), 2), np.uint64); iov[:, 0] = pages   # struct iovec: address, length 1
    base, fd, i, gone = iov.ctypes.data, os.memfd_create("phone-warm"), 0, 0
    try:
        while i < len(pages):
            n = _libc.pwritev(fd, base + i * 16, min(BATCH, len(pages) - i), 0)
            if n > 0: i += n
            else: i += 1; gone += 1   # this one can't be read any more: go on with the next
    finally: os.close(fd)
    return len(pages) - gone, gone


def now():
    """Do a round straight away (a call is starting)."""
    _go.set()


def _loop(busy):
    was = False
    while True:
        _go.wait(EVERY); _go.clear()
        try:
            t = time.time(); on = busy()
            if was and not on: look()   # a call has ended: keep what it used too
            was = on; n, gone = touch(); took = time.time() - t
            if took > 1: print(f"phone: read {n} pages of program code back in {took:.1f}s", flush=True)
        except Exception as e: print(f"phone: keeping the program code in memory failed: {e!r}", flush=True); time.sleep(60)


def start(busy=lambda: False):
    """Starts the rounds. busy(): is somebody on a call?"""
    if not EVERY or not LINUX: return
    n = look(); print(f"phone: keeping {n * PAGE >> 20} MB of program code in memory", flush=True)
    threading.Thread(target=_loop, args=(busy,), daemon=True).start()
