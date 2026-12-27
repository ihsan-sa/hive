"""One way to open a file in a folder agents write (~/projects, ~/kb) from outside their sandbox. An agent can leave a link there that leads to any file
of the owner's, or a pipe that a read waits on for ever. Stdlib and durable.py only; kb.py, staleclaims.py and the readers and writers of goals.md use it, and
test_linked_files.py holds them to it. Every refusal is an OSError, so a caller's `except OSError` treats such a file as one it can't read."""
import contextlib, os, secrets, stat

AGENTS = ("projects", "kb")   # sandbox.WRITABLE's folders that anything reads for its text
BIG = 32 << 20                # no plan or note is near this; a sparse file of gigabytes would fill the memory


def _inside(real, root):
    root = os.path.realpath(root)   # ROOT itself may be a link: a whole ~/projects kept on another disk
    return real == root or real.startswith(root.rstrip(os.sep) + os.sep)


def _place(fd, p):
    """Where an open file or folder really is. Asked of the open one, since the path can lead elsewhere by now."""
    return os.path.realpath(f"/proc/self/fd/{fd}" if os.path.exists("/proc/self/fd") else p)


def folder(d, root):
    """D opened as a folder that is really under ROOT. A name made, opened or replaced with dir_fd= on it stays in there, whatever the path becomes."""
    fd = os.open(d, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    if _inside(_place(fd, d), root): return fd
    os.close(fd); raise OSError(f"{d} leads out of {root}")


def make_folder(d, root):
    """makedirs(D) that never follows a link on the way down from ROOT."""
    d, root = os.path.abspath(d), os.path.abspath(root)
    if not _inside(d, root) and not d.startswith(root + os.sep): raise OSError(f"{d} is not in {root}")
    fd = folder(root, root)
    try:
        for part in filter(None, os.path.relpath(d, root).split(os.sep)):
            if part == ".": continue
            try: os.mkdir(part, dir_fd=fd)
            except FileExistsError: pass
            nxt = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd); os.close(fd); fd = nxt
    finally: os.close(fd)


def opened(p, root=None, mode="r", errors="replace", limit=None, links=False):
    """P opened as open(P, MODE) would, when it is a regular file: not a pipe, and not a link (LINKS: followed). With a ROOT its folder must really be in there,
    and no link is followed. LIMIT: refuse one of more bytes. MODE: r, rb, r+ (an existing file), a, or x (a new file only)."""
    p = os.path.abspath(p)
    flags = {"r": os.O_RDONLY, "r+": os.O_RDWR, "a": os.O_WRONLY | os.O_APPEND | os.O_CREAT, "x": os.O_WRONLY | os.O_CREAT | os.O_EXCL}[mode.replace("b", "")]
    flags |= os.O_NONBLOCK | os.O_CLOEXEC | (0 if links and not root else os.O_NOFOLLOW)
    if root:
        d = folder(os.path.dirname(p), root)
        try: fd = os.open(os.path.basename(p), flags, 0o666, dir_fd=d)
        finally: os.close(d)
    else: fd = os.open(p, flags, 0o666)
    try:
        s = os.fstat(fd)
        if not stat.S_ISREG(s.st_mode): raise OSError(f"{p} is not a plain file")
        if limit is not None and s.st_size > limit: raise OSError(f"{p} is over {limit >> 20} MB")
        return os.fdopen(fd, mode.replace("x", "w"), **({} if "b" in mode else {"errors": errors}))
    except BaseException: os.close(fd); raise


def agents_root(p, home):
    """HOME's projects or kb folder when P is in it (by its path, or by where that folder really is), else None."""
    p = os.path.abspath(p)
    for n in AGENTS:
        root = os.path.join(home, n)
        for r in (root, os.path.realpath(root)):
            if p.startswith(r.rstrip(os.sep) + os.sep): return root
    return None


def guarded(p, home):
    """The folder P must really be in, or None when links are fine. With no sandbox an agent can read the owner's files anyway, so there a link the owner made
    (a project kept on another disk) still works, and only a pipe is refused."""
    root = agents_root(p, home)
    if not root: return None
    try: import sandbox
    except ImportError: return root   # a partial copy of core can't tell: the careful answer
    return root if sandbox.on() else None


def regular(p):
    """P is a regular file itself, not a link to one. Opens nothing."""
    try: return stat.S_ISREG(os.lstat(p).st_mode)
    except (OSError, ValueError): return False


def read_text(p, home, errors="replace", head=None):
    """The text of a plan or note (HEAD: its first characters), or OSError when it isn't a plain file, or leads out of HOME's projects or kb (guarded)."""
    root = guarded(p, home)
    with opened(p, root, errors=errors, links=not root, limit=None if head else BIG) as f: return f.read(head) if head else f.read()


def write_text(p, home, text):
    """New text for a plan or note that exists, under the same rules as read_text. It is written beside the old file and swapped in, so a write that is
    cut off (a kill, a full disk) leaves the old text whole."""
    root = guarded(p, home)
    with opened(p, root, "r+", links=not root) as f: mode, real = stat.S_IMODE(os.fstat(f.fileno()).st_mode), _place(f.fileno(), p)
    d = folder(os.path.dirname(real), root or "/")   # the file's real place, so a link the owner made stays a link
    name = os.path.basename(real); tmp = f".{name}.{secrets.token_hex(4)}.tmp"
    try:
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=d), "w") as f:
            f.write(text); f.flush(); os.fchmod(f.fileno(), mode); os.fsync(f.fileno())
        os.replace(tmp, name, src_dir_fd=d, dst_dir_fd=d)
    except BaseException:
        with contextlib.suppress(OSError): os.unlink(tmp, dir_fd=d)
        raise
    finally: os.close(d)


def changing(p, home):
    """`with changing(P, HOME):` around reading a plan and writing it back, so two changes at once both stay. The lock is on the folder the file really
    is in: nothing is left beside the plan, and agents in a sandbox and out of it take the same one. durable.Busy (an OSError) after 10 seconds."""
    from durable import locked
    root = guarded(p, home)
    with opened(p, root, links=not root) as f: d = os.path.dirname(_place(f.fileno(), p))
    return locked(d)
