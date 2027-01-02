"""The part models a board lacks. A copy of the board is drawn in its place, for the 3D view (cad.py pcb_glb) and the ray-traced look (pcbray.py). A part gets, the first there is of:
a model of the same file name elsewhere in the project, or in the folder of models all boards share (spare); the one that folder keeps for its footprint; a plain block of its own size.

A shared board, a fresh clone or a work copy often comes without its library's .3dshapes folder, and many a footprint names no model at all. KiCad then draws bare pads where the parts go."""
import functools, hashlib, json, os, re, shutil, sys, time
from collections import namedtuple
from pathlib import Path

_BRACKET = re.compile(r'"(?:[^"\\]|\\.)*"|[()]'); _MODEL = re.compile(r'\(model\s+(?:"((?:[^"\\]|\\.)*)"|([^\s()"\\][^\s()"]*))'); _HIDDEN = re.compile(r"\s*(?:hide\b|\(hide\s+yes\))")
_PART = re.compile(r'\(footprint\s+"((?:[^"\\]|\\.)*)"')
OWN_MODEL = re.compile(r'\(model\s+"?\$[{(]KIPRJMOD[)}]/([^"\s)]+)')   # one named by a path from the board's own folder
_SOLID = (".step", ".stp", ".STEP", ".STP")
_SKIP = {"node_modules", "venv", "__pycache__", "site-packages"}   # and every folder whose name starts with a dot: one project kept 365,000 files of Python in its .envs, and the search ran out before it got to the models
KEEP, MOST, SECS = 600, 20000, 8   # seconds a list of models is good for; folders and seconds a search may take
LENT, OLDEST = 60, 86400   # seconds an older list does while a new one is made, and the age up to which it may
_SHELF, _SPARE = {}, {}
Part = namedtuple("Part", "name no kind shows flat pads")   # a footprint: its name, its part's LCSC number, the letters of its reference (R, C), the models it names and shows, whether it stays bare when there is no model for it, and its pads {(number, x, y)} as seen from the part's own side
NONE = {}, {}   # what spare() gives where there is no such folder


def close(t, i):
    """Where the bracket that opens at I ends."""
    deep = 0
    for m in _BRACKET.finditer(t, i):
        deep += {"(": 1, ")": -1}.get(m[0], 0)
        if not deep: return m.end()
    return len(t)


def name_of(m): return re.sub(r"\\(.)", r"\1", m[1]) if m[1] is not None else m[2]
def last(name): return re.split(r"[/\\\s']", name)[-1]   # cut as cad.py cuts the names KiCad gives


def solid(name): return str(name).endswith(_SOLID)


def file(name, board, models):
    """The file a board means by NAME, as KiCad finds it; a STEP where only that lies at a WRL's place. None: there is none."""
    name = re.sub(r"\$[{(](\w+)[)}]", lambda m: str(board.parent) if m[1] == "KIPRJMOD" else str(models) if re.fullmatch(r"KICAD\d*_3DMODEL_DIR|KISYS3DMOD", m[1]) else os.environ.get(m[1], m[0]), name)
    for d in (board.parent, models):
        p = Path(os.path.normpath(d / name))
        for q in (p, *(p.with_suffix(e) for e in _SOLID if p.suffix.lower() in (".wrl", ".wrz"))):
            if q.is_file(): return q
    return None


def shelf(top):
    """{file name: path} of the models in the .3dshapes folders under TOP. The list is kept for KEEP seconds, as a page asks for it at every look; a search cut short doesn't take the place of a whole one."""
    if not shelf_old(top): return _SHELF[top][1]
    return shelve(top, *walk(top))


def shelf_old(top): return time.monotonic() - _SHELF.get(top, (-1e9,))[0] >= KEEP


def shelve(top, out, cut):
    """Keep the list OUT for TOP. CUT: the search for it was cut short."""
    if cut: out = {**out, **_SHELF.get(top, (0, {}))[1]}
    _SHELF[top] = time.monotonic(), out, time.time(); return out


def shelf_lent(top, out=None, at=0.0):
    """Let the list for TOP that is over KEEP seconds old do for LENT more, without what is gone from the disk, while a new one is made behind it. OUT, made AT: one kept on the disk, when
    none is known here. Whether there was one to lend: not one over OLDEST seconds old, which is made anew while the page waits."""
    if top in _SHELF: _, out, at = _SHELF[top]
    if out is None or not 0 <= time.time() - at < OLDEST: return False
    _SHELF[top] = time.monotonic() - KEEP + LENT, {k: v for k, v in out.items() if os.path.exists(v)}, at; return True


def shelf_kept(top):
    """(the list for TOP, when it was made), to keep on the disk. None: there is none."""
    return _SHELF[top][1:] if top in _SHELF else None


def walk(top):
    """That list as it is on the disk now, and whether the search was cut short."""
    now, out, n = time.monotonic(), {}, 0
    for d, dirs, files in os.walk(top):
        n += 1
        if n > MOST or time.monotonic() - now > SECS: return out, True
        dirs[:] = sorted(x for x in dirs if x not in _SKIP and not x.startswith("."))
        if d.endswith(".3dshapes"):
            for x in files: out.setdefault(x, Path(d) / x)
    return out, False


def _read(f):
    """The list in the file F, {} where there is none. ValueError when it is half written."""
    try: d = json.loads(f.read_text(encoding="utf-8"))
    except OSError: return {}
    if not isinstance(d, dict): raise ValueError(f.name)
    return d


_CHIP = re.compile(r"([A-Z]+)\d{4}_")   # R0402_..., LED0603_...: what the part is, then its size
_XYZ = r"\(xyz\s+(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)\s*\)"; _PUT = re.compile(rf"\((offset|scale|rotate)\s+{_XYZ}\s*\)")
def _spare_now(top):
    """The .3dshapes folders in TOP, and what changes when something in it does. (None, None): there is no such folder."""
    try: dirs = sorted(d.path for d in os.scandir(top) if d.name.endswith(".3dshapes") and d.is_dir())
    except OSError: return None, None
    return dirs, [(p, s.st_mtime_ns, s.st_size) for p in (*dirs, *(os.path.join(top, n) for n in ("donors.json", "pads.json"))) if os.path.exists(p) for s in [os.stat(p)]]


def spare_old(top): dirs, now = _spare_now(top); return dirs is not None and _SPARE.get(top, (0,))[0] != now


def spare(top, ok):
    """The folder TOP of part models all boards share: ({file name: path} of what its .3dshapes folders hold and OK lets through, {footprint: (path, where it goes, its pads or None)}). The second is
    from its donors.json, {footprint: [a (model ...) as in a board, file name]}: NAME|C123 is for one LCSC number, !NAME is drawn in place of the board's own model. Its pads.json, {footprint: [[number, x, y]]},
    says which pads that was fitted to. Read again as soon as one of them, or a folder, changes.
    Where all the numbers of a NAME have one file, the second has that under NAME| too, for a part with another number or none; where the file says what the part is and NAME doesn't (R0402_... for a 0402), under NAME|R."""
    dirs, now = _spare_now(top); had = _SPARE.get(top)
    if dirs is None: return NONE
    if had and had[0] == now: return had[1]
    try: given, pads = _read(top / "donors.json"), _read(top / "pads.json")
    except ValueError: return had[1] if had else NONE
    files, gifts = {}, {}
    for d in dirs:
        for x in sorted(os.listdir(d)):
            if x not in files and ok(Path(d) / x): files[x] = Path(d) / x
    for k, v in given.items():
        if v[1] not in files: continue
        put = {m[1]: m.groups()[1:] for m in _PUT.finditer(v[0])}; own = pads.get(k.lstrip("!").split("|")[0])
        where = "".join(f" ({w} (xyz {' '.join(put.get(w, ('1' if w == 'scale' else '0',) * 3))}))" for w in ("offset", "scale", "rotate")) + ")"
        gifts[k] = files[v[1]], where, frozenset((n, x, y) for n, x, y in own) if own else None
    kinds = {}
    for k, g in gifts.items():
        name, bar, _ = k.partition("|"); m = _CHIP.match(g[0].name)
        if bar and name not in gifts: kinds.setdefault(f"{name}|{m[1] if m and not name.upper().startswith(m[1]) else ''}", []).append(g)
    gifts.update((k, v[0]) for k, v in kinds.items() if len({g[0] for g in v}) == 1)
    _SPARE[top] = now, (files, gifts); return files, gifts


def near(name, board, models, top, ok, more=NONE):
    """The file for NAME: where the board says, else one of that name in the project (TOP; None: nowhere to look) that OK lets through, else in the shared folder (MORE, from spare). (file, whether it is a stand-in:
    KiCad and the ray tracer are given its path then, and so for a STEP at a WRL's place)."""
    f = file(name, board, models)
    if f or name.startswith("kicad-embed:"): return f, bool(f) and solid(f) and not solid(name)
    n = last(name); s = shelf(top) if top else {}; names = n, *(Path(n).stem + e for e in _SOLID)
    for x in names:
        if x in s and s[x].is_file() and ok(s[x]): return s[x], True
    return next(((more[0][x], True) for x in names if x in more[0]), (None, False))


OFF = .35   # mm a pad may lie from where the shared model's footprint has it: libraries round differently
@functools.lru_cache(4096)
def fits(a, b):
    """Whether two footprints of one name have their pads in the same places, so that a model fitted to one sits right on the other. A pad only one of them has (the one under the chip, its holes) doesn't count."""
    def by(s):
        d = {}
        for n, x, y in s: d.setdefault(n, []).append((x, y))
        return d
    a, b = by(a), by(b); both = a.keys() & b.keys()
    return bool(both) and all(any(abs(x - u) <= OFF and abs(y - v) <= OFF for u, v in many) for n in both for few, many in [sorted((a[n], b[n]), key=len)] for x, y in few)


def gift(p, more, over=False):
    """What the shared folder keeps for the part P: (file, where it goes), or None. OVER: only what goes in place of a model the board has."""
    for k in ("!" + p.name,) if over else (f"{p.name}|{p.no}", p.name, "!" + p.name, f"{p.name}|{p.kind}", p.name + "|"):
        g = more[1].get(k)
        if g and (g[2] is None or fits(p.pads, g[2])): return g[:2]
    return None


_PAD = re.compile(r'\(pad\s+(?:"(?:[^"\\]|\\.)*"|[^\s()"]+)\s+(\w+)'); _ATTR = re.compile(r"\(attr\s[^)]*\b(?:board_only|exclude_from_pos_files)\b")
_FLAT = re.compile(r"TEST_?POINT|FIDUCIAL|MOUNTING|NET-?TIE|SOLDER_?JUMPER|(?:(?<!HAND)SOLDER|WIRE)[-_]?PAD|CARD_?EDGE|PICO_EDGE|1X\d+_?CASTELLAT|CASTELLAT\w*_1X\d|PIGTAIL|ANTENNA|(?<![A-Z])PATCH(?![A-Z])|LOGO|TOOLING|^(?:TP|FID)[-_\d]", re.I)   # copper alone: nothing stands on it, or a wire
def nude(t, a, z, name):
    """Whether the footprint NAME, T[a:z], is a part to solder on that names no model at all."""
    pads = [m[1] for m in _PAD.finditer(t, a, z)]
    return len(pads) > 1 and any(p != "connect" for p in pads) and not _FLAT.search(name.split(":")[-1]) and not _ATTR.search(t, a, z)   # connect: the gold fingers of a card


_NO = re.compile(r'\(property\s+"LCSC[^"]*"\s+"(C\d+)"'); _KIND = re.compile(r'\((?:property\s+"Reference"|fp_text\s+reference)\s+"?([A-Za-z]+)'); _SIDE = re.compile(r'\(layer\s+"?([FB])\.'); _SPOT = re.compile(r'\(pad\s+"((?:[^"\\]|\\.)+)"[^()]*\(at\s+(-?[\d.]+)\s+(-?[\d.]+)')
def parts(t):
    """Each footprint of the board T: (where it starts and ends, its Part, [where the name of each model it shows starts and ends, and where that model ends])."""
    at = 0
    for p in _PART.finditer(t):
        if p.start() < at: continue
        at = close(t, p.start()); shows, names, any_ = [], [], False; m = _MODEL.search(t, p.end(), at)
        while m:
            end = close(t, m.start()); any_ = True
            if not _HIDDEN.match(t, m.end(), end): shows.append((m.start(), m.end(), end)); names.append(name_of(m))
            m = _MODEL.search(t, end, at)
        no, kind = _NO.search(t, p.end(), at), _KIND.search(t, p.end(), at); side = _SIDE.search(t, p.end(), at); up = -1 if side and side[1] == "B" else 1   # its own side comes first in it; a part on the back is kept mirrored top to bottom
        name = re.sub(r"\\(.)", r"\1", p[1]).split(":")[-1]
        yield p.start(), at, Part(name, no[1] if no else "", kind[1] if kind else "", None if any_ and not shows else tuple(names), not shows and not nude(t, p.end(), at, p[1]), frozenset((s[1], float(s[2]), up * float(s[3])) for s in _SPOT.finditer(t, p.end(), at))), shows


def needs(read):
    """What the parts of a board, READ by parts(), ask for: each kind once."""
    return {p for _, _, p, _ in read if p.shows is not None}


def pick(p, board, models, top, ok, more):
    """What is drawn for the part P: ([(file or None, whether it is a stand-in)] for each model it shows, the shared folder's (file, where it goes) or None). Neither: a plain block, unless it is flat."""
    if p.shows is None: return [], None   # its makers hid it
    over = gift(p, more, True) if p.shows else None; got = [] if over else [near(n, board, models, top, ok, more) for n in p.shows]
    return got, over or (None if any(f or n.startswith("kicad-embed:") for (f, _), n in zip(got, p.shows)) else gift(p, more))


def own_blocks(read):
    """The parts a board's makers gave a plain shape of their own in place of a model, a file named BLOCK_..."""
    return [p for _, _, p, _ in read if p.shows and all(last(n).startswith("BLOCK_") for n in p.shows)]


def plain(own, board, models, top, ok, more=NONE):
    """How many of those OWN are drawn as that shape. One that isn't there was counted as it was drawn (fill)."""
    return sum(any(f for f, _ in pick(p, board, models, top, ok, more)[0]) for p in own)


def stands(need, board, models, top, ok, more=NONE):
    """Whether FILL has something to do for a board that NEEDS that, the models it would borrow for it from the project or the shared folder, and where the latter has them go."""
    some, files, put = False, set(), set(); shared = set(more[0].values())
    for p in need:
        got, g = pick(p, board, models, top, ok, more); files |= {f for f, s in got if s and (f in shared or ok(f))}
        if g: files.add(g[0]); put.add(f"{p.name}|{p.no} {g[0].name}{g[1]}")
        some = some or bool(g) or any(s or not f and not n.startswith("kicad-embed:") for (f, s), n in zip(got, p.shows)) or not p.shows and not p.flat
    return some, files, sorted(put)


# ---------- a block for a part without a model ----------
# how tall a part of a kind stands, mm, by its footprint's or its model's name; the first that fits
_TALL = ((r"QSFP|OSFP|SFP|CAGE", 9), (r"USB|HDMI", 3.3), (r"RJ45", 13), (r"BARREL|JACK|TERMINAL|SCREW|KF128|DB128|WJ500", 10), (r"HEADER|SOCKET|HDR|CONN-TH", 8.5), (r"CONN", 4), (r"ELEC|CP_RADIAL|CAP-\w+_BD", 10), (r"BGA|LGA|CSP", 2),
         (r"QFN|SON|DFN|SC-?89|SOT-?[59]", .8), (r"QFP", 1.4), (r"SOP|SOIC|SO-?8|SOT|SC-?70", 1.2), (r"TO-?25|TO-?26|DPAK", 2.4), (r"CRYSTAL|OSC", .9), (r"IND|CHOKE|^L_", 3), (r"SMA|SMB|SMC", 2.2), (r"^R[_\d]|RES", .5), (r"^C[_\d]|CAP|LED|DIODE|^D_", .8))


def size(name, part, k):
    """A part's block in the model's own axes (mm, y up, from the footprint's middle): (x0, y0, x1, y1, height), or None when nothing says how big it is.
    PART: the footprint as cad.sexpr reads it. K: cad.py, for its readers."""
    def box(pts): return [min(x for x, _ in pts), min(y for _, y in pts), max(x for x, _ in pts), max(y for _, y in pts)] if pts else None
    def drawn(layer): return box([p for g in part if isinstance(g, list) and g and str(g[0]) in ("fp_line", "fp_rect", "fp_circle", "fp_poly", "fp_arc") and str((k.kid(g, "layer") or ["", ""])[1]).endswith(layer) for p in k._shape_pts(g)])
    at = k.kid(part, "at") or []; turn = k.num(at[3]) if len(at) > 3 else 0; pads = []
    for p in k.kids(part, "pad"):
        at, wh = k.kid(p, "at"), k.kid(p, "size")
        if not at or not wh: continue
        w, h = k.num(wh[1]) / 2, k.num(wh[2]) / 2
        if round(((k.num(at[3]) if len(at) > 3 else 0) - turn) / 90) % 2: w, h = h, w
        x, y = k.num(at[1]), k.num(at[2]); pads += [(x - w, y - h), (x + w, y + h)]
    pads, yard = box(pads), drawn(".CrtYd")
    if yard and not (pads and any(o * (y - p) < 0 for o, y, p in zip((-1, -1, 1, 1), yard, pads))): yard = [yard[0] + .25, yard[1] + .25, yard[2] - .25, yard[3] - .25]   # room round the part; one that leaves pads out is the body itself (EasyEDA)
    b = drawn(".Fab"); area = lambda q: (q[2] - q[0]) * (q[3] - q[1])
    if not b or yard and area(b) < area(yard) / 5: b = yard or b or pads   # a mark or a pin on the drawing isn't the body
    said = {a: float(v) for a, v in re.findall(r"[_-](L|W|H)(\d+(?:\.\d+)?)(?=[_x-]|$)", name)}
    m = re.search(r"(?:^|_)(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)", name)
    if m: said = dict(zip("LWH", map(float, m.groups())))
    if b and "L" in said and "W" in said:   # the body alone: the drawing can have the leads in it too
        l, w = said["L"], said["W"]; q = pads or b; cx, cy = (q[0] + q[2]) / 2, (q[1] + q[3]) / 2; bw, bh = b[2] - b[0], b[3] - b[1]
        if abs(bw - l) + abs(bh - w) > abs(bw - w) + abs(bh - l) + .01: l, w = w, l   # it lies the other way round
        b = [cx - l / 2, cy - w / 2, cx + l / 2, cy + w / 2]
    if not b or b[2] - b[0] < .05 or b[3] - b[1] < .05: return None
    x0, y0, x1, y1 = b; tall = said.get("H") or max(.3, min(next((h for rx, h in _TALL if re.search(rx, name.upper())), 1), 1.5 * min(x1 - x0, y1 - y0)))
    if not str((k.kid(part, "layer") or ["", "F.Cu"])[1]).startswith("B."): y0, y1 = -y1, -y0   # the board file has y down; a part on the back is kept mirrored already
    return tuple(round(v, 3) for v in (x0, y0, x1, y1, min(tall, 60)))


def block(b):
    """That block as VRML, in KiCad's unit for it (a tenth of an inch)."""
    x0, y0, x1, y1, h = (v / 2.54 for v in b); z = .02 / 2.54
    pts = ", ".join(f"{x:.5f} {y:.5f} {t:.5f}" for t in (z, z + h) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)))
    sides = "0, 3, 2, 1, -1, 4, 5, 6, 7, -1, 0, 1, 5, 4, -1, 1, 2, 6, 5, -1, 2, 3, 7, 6, -1, 3, 0, 4, 7, -1"
    return f"#VRML V2.0 utf8\nShape {{\n appearance Appearance {{ material Material {{ diffuseColor 0.2 0.21 0.23 specularColor 0.1 0.1 0.1 shininess 0.2 }} }}\n geometry IndexedFaceSet {{ creaseAngle 0 solid TRUE\n  coord Coordinate {{ point [ {pts} ] }}\n  coordIndex [ {sides} ] }}\n}}\n"


def _model(path): return '(model "%s"' % str(path).replace("\\", "\\\\").replace('"', '\\"')
_PLAIN = " (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))"; _SCALE = re.compile(r"\(scale\s+\(xyz[^()]*\)\s*\)")


def fill(t, board, models, top, ok, work, k, more=NONE, read=None, near=None):
    """T, the text of BOARD, written into WORK with a model for each part that has none left: (the copy, parts drawn as a block). None when every model is where the board says. READ: what parts(T) gave, if that is known.
    NEAR: the folder for the copy itself, when that isn't WORK."""
    out, at, blocks, moved, picked = [], 0, 0, False, {}
    for start, stop, p, shows in parts(t) if read is None else read:
        if p.shows is None: continue
        if p not in picked: picked[p] = pick(p, board, models, top, ok, more)   # once for parts that are alike: each file looked for lets another thread in
        (got, g), new = picked[p], None
        if g: new = _model(g[0]) + g[1]; moved = True
        elif not any(f or n.startswith("kicad-embed:") for (f, _), n in zip(got, p.shows)) and not p.flat:   # one block for the whole part, whatever its models are
            n = last(p.shows[0]) if p.shows else ""; b = size(Path(n).stem if re.search(r"[_-]L\d|\dx\d", n) else p.name, k.sexpr(t[start:stop]), k)
            if b: blocks += 1; path = work / f"block-{blocks}.wrl"; path.write_text(block(b)); new = _model(path) + _PLAIN
        if new and not shows: out += [t[at:stop - 1], new, ")"]; at = stop; continue
        for i, (a, z, end) in enumerate(shows):
            if new: out += [t[at:a], "" if i else new]; at = end
            elif got[i][0]:
                f, stand = got[i]; moved |= stand; out += [t[at:a], _model(f)]; at = z
                if solid(f) and not solid(p.shows[i]): out.append(_SCALE.sub("(scale (xyz 1 1 1))", t[at:end])); at = end   # the scale is the WRL's: a STEP has its size in mm
    if not blocks and not moved: return None
    to = (near or work) / board.name; to.write_text("".join(out) + t[at:], encoding="utf-8")
    pro = board.with_suffix(".kicad_pro")
    if pro.is_file(): shutil.copyfile(pro, to.with_suffix(".kicad_pro"))   # the print's ${VARIABLES} are in there
    return to, blocks


def gone(copy, t):
    """Whether COPY, the text fill() made of a board with the text T, names a file that isn't there any more. Names T has too aren't looked at: fill() left them as they were, and a copy with one would be made again at every look."""
    names = lambda x: {name_of(m) for m in _MODEL.finditer(x)}
    return any(not os.path.exists(n) for n in names(copy) - names(t))


# ---------- a board read by a program of its own ----------
# for cad.py _ahead
def mark(t): return hashlib.sha256(t.encode()).hexdigest()


def pack(t):
    """What the text T of a board says, as JSON can hold it. Each kind of part once."""
    kinds, at = {}, [(a, z, p, shows) for a, z, p, shows in parts(t)]
    rows = [(a, z, kinds.setdefault(p, len(kinds)), shows) for a, z, p, shows in at]
    return {"mark": mark(t), "own": sorted(set(OWN_MODEL.findall(t))), "kinds": pack_kinds(kinds), "at": rows}


def unpack(d):
    """(mark, names of its own models, what parts() gives)."""
    kinds = unpack_kinds(d["kinds"])
    return d["mark"], set(d["own"]), [(a, z, kinds[i], [tuple(s) for s in shows]) for a, z, i, shows in d["at"]]


def pack_kinds(ps): return [[*p[:5], sorted(p.pads)] for p in ps]
def unpack_kinds(l): return [Part(name, no, kind, None if shows is None else tuple(shows), flat, frozenset(map(tuple, pads))) for name, no, kind, shows, flat, pads in l]


def pack_spare(top):
    """What spare() has kept for TOP. None: nothing."""
    if top not in _SPARE: return None
    now, (files, gifts) = _SPARE[top]
    return now, {k: str(v) for k, v in files.items()}, {k: [str(f), where, sorted(pads) if pads else None] for k, (f, where, pads) in gifts.items()}


def keep_spare(top, d):
    """Keep that as spare() does, which reads the folder itself when it has changed since."""
    if d: _SPARE[top] = [tuple(x) for x in d[0]], ({k: Path(v) for k, v in d[1].items()}, {k: (Path(f), where, frozenset(map(tuple, pads)) if pads else None) for k, (f, where, pads) in d[2].items()})


def main(out, board, top, more):
    """Writes to the file OUT what the BOARD says, which models lie under TOP and what the shared folder MORE holds. An empty one isn't asked for."""
    import importlib.util
    if more: os.environ["HIVE_PART_MODELS"] = more
    s = importlib.util.spec_from_file_location("cad", Path(__file__).resolve().with_name("cad.py")); cad = importlib.util.module_from_spec(s); s.loader.exec_module(cad); r = {}
    if board: r["board"] = pack(cad.S.text(board))
    if top: files, cut = walk(Path(top)); r["shelf"] = {k: str(v) for k, v in files.items()}, cut
    if more: cad._spare(); r["spare"] = cad.B.pack_spare(cad.SPARE)
    Path(out).write_text(json.dumps(r))


if __name__ == "__main__": main(*sys.argv[1:5])
