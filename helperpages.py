"""A module's helper pages (agent files for Claude Code): "provides": {"agents": ["agents/NAME.md"]} in its module.json. sync() links each one into the
logins' agents/ folder. The starter runs it before every start, so an update that brings a new page needs nothing else; `hive module add` and `remove` run it too.
A page or a link the person put there is never touched. "helper_pages": false in config.json takes the modules' pages out and leaves them out."""
import json, os, re
from pathlib import Path

NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*\.md")

def wanted(modules):
    """{file name: page} the modules in this folder name. The first module by name keeps a page two of them name."""
    out = {}
    for d in sorted(Path(modules).glob("*/")):
        if d.is_symlink() and d.resolve().parent == Path(modules).resolve(): continue   # a link left for a module's old name
        try: pages = json.loads((d / "module.json").read_text())["provides"]["agents"]
        except (OSError, ValueError, KeyError, TypeError): continue
        for p in pages if isinstance(pages, list) else []:
            if not isinstance(p, str) or not NAME.fullmatch(Path(p).name) or not (d / p).is_file(): continue
            if (d / p).resolve().is_relative_to(d.resolve()): out.setdefault(Path(p).name, d / p)
    return out

def folders(logins):
    """The first login's agents/, and a later login's when it has pages of its own there. The rest are links to the first (starter.hook_inbox)."""
    all_ = [Path(l).expanduser() / "agents" for l in logins]
    return all_[:1] + [f for f in all_[1:] if f.is_dir() and not f.is_symlink() and any(f.iterdir())]

def sync(logins, modules, on=True):
    """Link what the modules name, and take away links to pages that went with their module. Returns a line for each change and each page left alone."""
    modules, want, said = Path(modules), wanted(modules) if on else {}, []
    def ours(l): return l.is_symlink() and Path(os.readlink(l)).is_relative_to(modules)
    for f in folders(logins):
        for l in sorted(f.glob("*.md")) if f.is_dir() else []:
            if ours(l) and (not on or not l.exists()) and l.name not in want: l.unlink(missing_ok=True); said.append(f"took away {l}")
        for name, page in want.items():
            l = f / name
            if l.is_symlink() and os.readlink(l) == str(page): continue
            if os.path.lexists(l) and not (ours(l) and not l.exists()): said.append(f"note: {l} was already there, so it was left alone"); continue
            f.mkdir(parents=True, exist_ok=True); l.unlink(missing_ok=True); l.symlink_to(page); said.append(f"linked {l} -> {page}")
    return said
