"""Keeps the service's own program code in memory while nobody is on a call.

The models are safe: they are the service's own memory and it has no swap. Its program code (Python, onnxruntime,
ctranslate2 ...) is only a copy of files on disk. When the machine is short of memory Linux drops the pages that
haven't been used for a while, and after an idle hour nearly all of them are gone. The next call then waits for the
disk before it can say hello.

So: once the models are ready, note which pages of those files are in memory (`look`) and make them the service's own
memory too (`hold`): then Linux can't drop them, because there is no swap to put them in. It is done by writing a page
over itself. The file on disk doesn't change, and the page is no longer a copy of it. Only pages the program itself
can't write are done that way; the others could change between the reading and the writing.

The rest is read, one byte of each page every EVERY seconds (`touch`). That alone was too little: on 2026-12-30, with the
disk busy and memory short, pages were gone again within 10 s and calls waited up to 24 s for them.

Both go through the kernel (`pwritev` into a small memory file, `/proc/self/mem`), so a file that was unmapped since
gives an error there and not a crash here, and Python's lock is free meanwhile. Linux only.
"""
import ctypes, os, threading, time

EVERY = float(os.environ.get("PHONE_WARM_S", 10))   # seconds between two rounds; 0 turns it off
MOST = 400 << 20      # bytes: never hold more than this (a warmed-up service has about 300 MB)
PAGE = os.sysconf("SC_PAGESIZE")
BATCH = 1024          # the most pieces one pwritev takes (IOV_MAX)
RUN = 256             # pages that hold() copies in one go
HOLD = os.environ.get("PHONE_HOLD", "1") != "0"   # 0: only touch
_pages, _lock, _go = None, threading.Lock(), threading.Event()
LINUX = os.path.exists("/proc/self/pagemap")   # nothing here works or is needed on a Mac
_libc = ctypes.CDLL(None, use_errno=True)
if LINUX: _libc.pwritev.argtypes = [ctypes.c_int, ctypes.c_void_p, ctypes.c_int, ctypes.c_long]; _libc.pwritev.restype = ctypes.c_ssize_t


def files(pid="self"):
    """[(start, end, rights)] for every file on disk that is mapped into this process (or PID) and may be read."""
    out = []
    for line in open(f"/proc/{pid}/maps"):
        f = line.rstrip("\n").split(None, 5)
        if len(f) < 6 or f[4] == "0" or f[1][0] != "r": continue
        if not f[5].startswith("/") or f[5].startswith(("/dev/", "/memfd:")) or f[5].endswith(" (deleted)"): continue
        a, b = f[0].split("-"); out.append((int(a, 16), int(b, 16), f[1]))
    return out


def _bits(pm, a, b):
    """What pagemap says of each page from A to B: bit 63 it is in memory, 61 it is a file's page and not the process's own."""
    import numpy as np
    return np.frombuffer(os.pread(pm.fileno(), (b - a) // PAGE * 8, a // PAGE * 8), np.uint64) >> np.uint64(61)


def _own(mem, pages):
    """Writes the pages at these addresses over themselves. Returns how many."""
    import numpy as np
    done = 0
    for run in np.split(pages, np.flatnonzero(np.diff(pages) != PAGE) + 1) if len(pages) else ():
        for i in range(0, len(run), RUN):
            at, n = int(run[i]), len(run[i:i + RUN]) * PAGE
            try: done += os.pwrite(mem.fileno(), os.pread(mem.fileno(), n, at), at) // PAGE
            except OSError: pass   # unmapped since, or the kernel doesn't allow it
    return done


def present():
    """The addresses of the pages of those files that are in memory now."""
    import numpy as np
    got = []
    with open("/proc/self/pagemap", "rb", buffering=0) as pm:
        for a, b, _ in files():
            got.append(a + PAGE * np.flatnonzero(_bits(pm, a, b) >= 4))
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


def hold():
    """Makes the kept pages the service's own memory, except those it could write itself. Returns how many it did now."""
    import numpy as np
    with _lock: pages = _pages
    if not HOLD or pages is None or not len(pages): return 0
    done = 0
    with open("/proc/self/mem", "r+b", buffering=0) as mem, open("/proc/self/pagemap", "rb", buffering=0) as pm:
        for a, b, rights in files():
            mine = pages[np.searchsorted(pages, a):np.searchsorted(pages, b)]
            if rights[1] == "w" or rights[3] != "p" or not len(mine): continue
            done += _own(mem, mine[_bits(pm, a, b)[(mine - np.uint64(a)) // np.uint64(PAGE)] != 4])   # 4: in memory and its own already. What fails, touch() still reads
    return done


def hold_other(pid):
    """The same for a program we started (a call's agent, phone.py): what it has in memory of its files now becomes its own. Returns how many pages.
    The kernel lets a parent do this to its child."""
    import numpy as np
    done = 0
    if not HOLD or not LINUX: return done
    try:
        with open(f"/proc/{pid}/mem", "r+b", buffering=0) as mem, open(f"/proc/{pid}/pagemap", "rb", buffering=0) as pm:
            for a, b, rights in files(pid):
                if rights[1] != "w" and rights[3] == "p": done += _own(mem, a + PAGE * np.flatnonzero(_bits(pm, a, b) == 5))   # 5: in memory, and still the file's
    except OSError: pass   # it has ended
    return done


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
            was = on; new = hold(); n, gone = touch(); took = time.time() - t
            if new >= 256 or took > 1: print(f"phone: made {new * PAGE >> 20} MB of program code its own, looked at {n * PAGE >> 20} MB, in {took:.1f}s", flush=True)
        except Exception as e: print(f"phone: keeping the program code in memory failed: {e!r}", flush=True); time.sleep(60)


def start(busy=lambda: False):
    """Starts the rounds. busy(): is somebody on a call?"""
    if not EVERY or not LINUX: return
    n = look(); print(f"phone: keeping {n * PAGE >> 20} MB of program code in memory", flush=True)
    _go.set(); threading.Thread(target=_loop, args=(busy,), daemon=True).start()
