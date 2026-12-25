"""The part models a board names that aren't where it says. A copy of the board is drawn in its place, for the 3D view (cad.py pcb_glb) and the ray-traced
look (pcbray.py): a model of the same name elsewhere in the project stands in, and a part with none gets a plain block of its own size.

A shared board, a fresh clone or a work copy often comes without its library's .3dshapes folder. KiCad then draws bare pads where the parts go."""
import os, re, shutil, time
from pathlib import Path

_BRACKET = re.compile(r'"(?:[^"\\]|\\.)*"|[()]'); _MODEL = re.compile(r'\(model\s+(?:"((?:[^"\\]|\\.)*)"|([^\s()"\\][^\s()"]*))'); _HIDDEN = re.compile(r"\s*(?:hide\b|\(hide\s+yes\))")
_PART = re.compile(r'\(footprint\s+"((?:[^"\\]|\\.)*)"')
_SOLID = (".step", ".stp", ".STEP", ".STP")
_SKIP = {".git", "node_modules", "venv", ".venv", "__pycache__", "site-packages"}
KEEP, MOST, SECS = 600, 20000, 8   # seconds a list of models is good for; folders and seconds a search may take
_SHELF = {}


def close(t, i):
    """Where the bracket that opens at I ends."""
    deep = 0
    for m in _BRACKET.finditer(t, i):
        deep += {"(": 1, ")": -1}.get(m[0], 0)
        if not deep: return m.end()
    return len(t)


def name_of(m): return re.sub(r"\\(.)", r"\1", m[1]) if m[1] is not None else m[2]
def last(name): return re.split(r"[/\\\s']", name)[-1]   # cut as cad.py cuts the names KiCad gives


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
    now = time.monotonic(); at, had = _SHELF.get(top, (-1e9, {}))
    if now - at < KEEP: return had
    out, n = {}, 0
    for d, dirs, files in os.walk(top):
        n += 1
        if n > MOST or time.monotonic() - now > SECS: out = {**out, **had}; break
        dirs[:] = sorted(x for x in dirs if x not in _SKIP)
        if d.endswith(".3dshapes"):
            for x in files: out.setdefault(x, Path(d) / x)
    _SHELF[top] = time.monotonic(), out; return out


def near(name, board, models, top, ok):
    """The file for NAME: where the board says, else one of that name in the project (TOP; None: nowhere to look) that OK lets through. (file, whether it is a stand-in)."""
    f = file(name, board, models)
    if f or not top or name.startswith("kicad-embed:"): return f, False
    n = last(name); s = shelf(top)
    for x in (n, *(Path(n).stem + e for e in _SOLID)):
        if x in s and s[x].is_file() and ok(s[x]): return s[x], True
    return None, False


_PAD = re.compile(r'\(pad\s+(?:"(?:[^"\\]|\\.)*"|[^\s()"]+)\s+(\w+)'); _ATTR = re.compile(r"\(attr\s[^)]*\b(?:board_only|exclude_from_pos_files)\b")
_FLAT = re.compile(r"TEST_?POINT|FIDUCIAL|MOUNTING|NET-?TIE|SOLDER_?JUMPER|CARD_?EDGE|ANTENNA|LOGO|TOOLING|^(?:TP|FID)[-_\d]", re.I)   # copper alone: nothing stands on it
def nude(t, a, z, name):
    """Whether the footprint NAME, T[a:z], is a part to solder on that names no model at all."""
    pads = [m[1] for m in _PAD.finditer(t, a, z)]
    return len(pads) > 1 and any(p != "connect" for p in pads) and not _FLAT.search(name.split(":")[-1]) and not _ATTR.search(t, a, z)   # connect: the gold fingers of a card


def needs(t):
    """What the parts of a board ask for: (the models they name and show, whether a part names none)."""
    names, none, at = set(), False, 0
    for p in _PART.finditer(t):
        if p.start() < at: continue
        at = close(t, p.start()); m = _MODEL.search(t, p.end(), at)
        if not m: none = none or nude(t, p.end(), at, p[1])
        while m:
            end = close(t, m.start())
            if not _HIDDEN.match(t, m.end(), end): names.add(name_of(m))
            m = _MODEL.search(t, end, at)
    return names, none


def own_blocks(t):
    """The parts a board's makers gave a plain shape of their own in place of a model, a file named BLOCK_...: the models each one shows."""
    out, at = [], 0
    for p in _PART.finditer(t):
        if p.start() < at: continue
        at = close(t, p.start()); names = []; m = _MODEL.search(t, p.end(), at)
        while m:
            end = close(t, m.start())
            if not _HIDDEN.match(t, m.end(), end): names.append(name_of(m))
            m = _MODEL.search(t, end, at)
        if names and all(last(n).startswith("BLOCK_") for n in names): out.append(names)
    return out


def stands(need, board, models, top, ok):
    """Whether FILL has something to do for a board that NEEDS that, and the models it would borrow for it."""
    names, none = need; got = [near(n, board, models, top, ok) for n in names if not n.startswith("kicad-embed:")]
    return none or any(s or not f for f, s in got), {f for f, s in got if s}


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
_PLAIN = " (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))"


def fill(t, board, models, top, ok, work, k):
    """T, the text of BOARD, written into WORK with a model for each part that has none left: (the copy, parts drawn as a block). None when every model is where the board says."""
    out, at, blocks, moved = [], 0, 0, False
    for p in _PART.finditer(t):
        if p.start() < at: continue
        stop, seen = close(t, p.start()), []; m = _MODEL.search(t, p.end(), stop)
        while m:
            end = close(t, m.start())
            if not _HIDDEN.match(t, m.end(), end): seen.append((m, end, name_of(m), *near(name_of(m), board, models, top, ok)))
            m = _MODEL.search(t, end, stop)
        if not seen and not _MODEL.search(t, p.end(), stop) and nude(t, p.end(), stop, p[1]):
            b = size(p[1].split(":")[-1], k.sexpr(t[p.start():stop]), k)
            if b: blocks += 1; path = work / f"block-{blocks}.wrl"; path.write_text(block(b)); out += [t[at:stop - 1], _model(path), _PLAIN, ")"]; at = stop
            continue
        bare = bool(seen) and not any(f or name.startswith("kicad-embed:") for _, _, name, f, _ in seen)
        for m, end, name, f, stand in seen:
            path, tail, to = f, "", m.end()
            if bare:   # one block for the whole part, whatever its models are
                bare = False; b = size(Path(last(name)).stem if re.search(r"[_-]L\d|\dx\d", name) else p[1], k.sexpr(t[p.start():stop]), k)
                if not b: continue
                blocks += 1; path, tail, to = work / f"block-{blocks}.wrl", _PLAIN, end; path.write_text(block(b))
            elif not f: continue
            moved |= stand; out += [t[at:m.start()], _model(path), tail]; at = to
    if not blocks and not moved: return None
    to = work / board.name; to.write_text("".join(out) + t[at:], encoding="utf-8")
    pro = board.with_suffix(".kicad_pro")
    if pro.is_file(): shutil.copyfile(pro, to.with_suffix(".kicad_pro"))   # the print's ${VARIABLES} are in there
    return to, blocks


def gone(copy, t):
    """Whether COPY, the text fill() made of a board with the text T, names a file that isn't there any more. Names T has too aren't looked at: fill() left them as they were, and a copy with one would be made again at every look."""
    names = lambda x: {name_of(m) for m in _MODEL.finditer(x)}
    return any(not os.path.exists(n) for n in names(copy) - names(t))
