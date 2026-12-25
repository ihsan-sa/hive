"""Chip layouts (GDSII, and OASIS through oasis.py) for the page: a .gds or .oas, packed (.gz) or not, read into its cells, layers and
placements, and what changed between two of them.

The hierarchy stays as it is in the file: a cell's shapes are written once and each placement is a transform (an array is one
placement with a count), so a tile of a hundred thousand shapes is a file of a few hundred KB. The reading runs as a job of its own
(cad._job: a memory scope, and one at a time), through this same file with python3 -I. Standard library only.

layout(f, cad) answers the index; the geometry is in the packs it names, served from the drawing cache. Lengths in the index are in
um with y up, as a layout tool shows them; in the packs they are the file's own steps (`unit` um each).

A pack is little-endian 32-bit words; `cells[].geo` says where in it things are, in words from its start:
  shapes  {l: layer index, p: pack, q, nq, v, nv, s, ns}: nq quads at q (8 int32: four corners x,y), nv outline points at v (x,y),
          ns+1 pairs at s (the first quad and the first outline point of each shape; a shape with no outline points is its one quad)
  places  {p, o, n}: n placements at o, 13 words each: cell index, x, y, columns, rows, column step x,y, row step x,y as int32,
          then a b c d as float32: a point (u, v) of the cell lands on (x + a u + b v, y + c u + d v)"""
import array, gzip, hashlib, importlib.util, json, math, os, struct, subprocess, sys, threading, time, types, zlib
from collections import Counter
from pathlib import Path

SUFFIX = tuple(n + z for z in ("", ".gz") for n in (".gds", ".gdsii", ".gds2", ".oas"))
VERSION = 6
MAX_FILE = 64 * 1024 * 1024        # the layout, unpacked
MAX_OUT = 128 * 1024 * 1024        # what the page may be asked to hold
MAX_PACK = 4 * 1024 * 1024
MAX_CELLS, MAX_TEXTS, MAX_CHANGES = 20000, 4000, 200
TIMEOUT = 240
WAIT = 45                          # how long a request waits for its turn before the page is told to ask again
AGAIN = 3600                       # a reading that ran out of time or memory is tried again after this long: the machine may have been busy
HERE = Path(__file__).resolve()
_TURN = {}                         # one layout is read at a time, and one file of simdata.py's
DAMAGED = "the layout is damaged: it can't be read to its end"

# Known processes: layer/datatype, name and colour, from the bottom of the chip up, as their KLayout set-ups have them.
# The kind says how it is drawn: a well is faint, a cut is solid, and an implant or a marker starts switched off.
PROCESS = {
    "gf180mcu": ("GlobalFoundries 180 nm", """
well   12/0 DNWELL 88cb1d, 204/0 LVPWELL 3a2888, 21/0 Nwell f9946b
imp    55/0 Dualgate c16f5c, 32/0 Nplus bf3efb, 31/0 Pplus 34c590, 49/0 SAB 67392f, 24/0 ESD d9ef03, 5/0 NAT 91d339, 62/0 Resistor 1437ff, 210/0 MVSD e29901, 11/39 MVPSD 63a2db
dev    22/0 COMP bd74bd, 30/0 Poly2 2e9521, 220/0 POLYFUSE ec7ceb
cut    33/0 Contact c86634
metal  34/0 Metal1 eddd07
cut    35/0 Via1 f5e7f1
metal  36/0 Metal2 ccf338
cut    38/0 Via2 e1d8ca
metal  42/0 Metal3 97b91b, 75/0 MIM_top b9a4fd
cut    40/0 Via3 53e2e8
metal  46/0 Metal4 80317c
cut    41/0 Via4 a7b1d1
metal  81/0 Metal5 cdc16b
cut    82/0 Via5 827e5b
metal  53/0 MetalTop b1dd9c, 37/0 Pad 72342b
fill   22/4 COMP_fill f84e38, 30/4 Poly2_fill 2d4da8, 34/4 Metal1_fill c01202, 36/4 Metal2_fill 2f93c0, 42/4 Metal3_fill 867300, 46/4 Metal4_fill e86c70, 81/4 Metal5_fill 26676b, 53/4 MetalTop_fill 60fe08
mark   22/10 COMP_label 4665c7, 30/10 Poly2_label fb1879, 34/10 Metal1_label 880f5b, 36/10 Metal2_label ff80b7, 42/10 Metal3_label ad9348, 46/10 Metal4_label 876bbe, 81/10 Metal5_label 43e12f, 53/10 MetalTop_label a6ec0e
mark   110/5 RES_mark 4a0c51, 112/1 V5_XTOR 49b403, 117/5 CAP_mark 2522b7, 166/5 MOS_CAP_mark 0c5e62, 151/5 IND_mark 99ac7e, 115/5 DIODE_mark 9f0f89, 127/5 DRC_BJT 04507b, 118/5 LVS_BJT 0e7575, 117/10 MIM_L_mark f6b1ef, 137/5 Latchup_mark 10c9d8, 167/5 GUARD_RING_mark 79d94d, 108/5 SramCore d69c01, 0/0 Boundary d9f817, 63/0 Border edeb06"""),
    "sky130": ("SkyWater 130 nm", """
well   64/18 dnwell c8ffc8, 64/44 pwell 00ffff, 64/20 nwell 00cc66
imp    94/20 psdm 9900e6, 93/44 nsdm e61f0d, 125/44 lvtn ffffff, 78/44 hvtp ffffff, 18/20 hvtr e61f0d, 11/44 ldntm 00cc66, 125/20 hvntm ffff00, 80/20 tunm 9900e6, 75/20 hvi 9900e6, 95/20 npc bf4026, 86/20 rpm 96c8ff
dev    65/20 diff 00ff00, 65/44 tap d9cc00, 66/20 poly ff0000
cut    66/44 licon1 ffffcc
metal  67/20 li1 ffe6bf
cut    67/44 mcon ccccd9
metal  68/20 met1 3a55ff
cut    68/44 via 8a3df0
metal  69/20 met2 ff00ff
cut    69/44 via2 ff8000
metal  70/20 met3 00ffff, 89/44 capm c3ccd9
cut    70/44 via3 268c6b
metal  71/20 met4 7a2cf5, 97/44 capm2 c33cd9
cut    71/44 via4 ffff00
metal  72/20 met5 d9cc00, 76/20 pad ffffcc, 74/20 rdl e61f0d
mark   64/16 nwell_pin 268c6b, 122/16 pwell_pin ffbff2, 65/16 diff_pin 268c6b, 66/16 poly_pin ff8000, 67/16 li1_pin bf4026, 68/16 met1_pin 5e00e6, 69/16 met2_pin ff00ff, 70/16 met3_pin 00ffff, 71/16 met4_pin 5e00e6, 72/16 met5_pin d9cc00
mark   64/5 nwell_label 333399, 64/59 pwell_label 9900e6, 65/6 diff_label c8ffc8, 66/5 poly_label ffafaf, 67/5 li1_label bf4026, 68/5 met1_label 96c8ff, 69/5 met2_label ffc8ff, 70/5 met3_label c8ffff, 71/5 met4_label ae7dff, 72/5 met5_label fff464
mark   82/44 pnp ff00ff, 82/20 npn 00ffff, 82/64 capacitor ffb232, 82/24 inductor d9cc00, 81/4 standardc ff00ff, 235/4 Boundary ccccd9"""),
    "sg13": ("IHP 130 nm", """
well   32/0 nBuLay 8c8ca6, 46/0 PWell ffff00, 31/0 NWell 268c6b
imp    14/0 pSD ccb899, 7/0 nSD 00cc66, 28/0 SalBlock 9900e6, 44/0 ThickGateOx ffffcc
dev    1/0 Activ 00ff00, 5/0 GatPoly bf4026
cut    6/0 Cont 00ffff
metal  8/0 Metal1 39bfff
cut    19/0 Via1 ccccff
metal  10/0 Metal2 ccccd9
cut    29/0 Via2 ff3736
metal  30/0 Metal3 d80000
cut    49/0 Via3 9ba940
metal  50/0 Metal4 93e837
cut    66/0 Via4 deac5e
metal  67/0 Metal5 dcd146, 36/0 MIM 268c6b
cut    129/0 Vmim ffe6bf, 125/0 TopVia1 ffe6bf
metal  126/0 TopMetal1 ffe6bf
cut    133/0 TopVia2 ff8000
metal  134/0 TopMetal2 ff8000
mark   9/0 Passiv e61f0d, 26/0 TRANS 00ffff, 131/0 nBuLayCut ffff00, 189/0 Boundary 9900e6"""),
}
PLAIN = ("39bfff", "f47230", "93e837", "ff80b7", "dcd146", "9887ef", "53e2e8", "eb6263", "ccccd9", "0aac23", "e24d8b", "d28e05")


def table(process):
    """{"34/0": (place from the bottom, name, colour, kind)} of a known process."""
    out = {}
    for line in PROCESS[process][1].strip().splitlines():
        kind, rest = line.split(None, 1)
        for one in rest.split(","):
            num, name, hexc = one.split()
            out.setdefault(num, (len(out), name, "#" + hexc, kind))
    return out


def process_of(names, layers):
    """Which process a layout was drawn for. The same numbers mean other layers elsewhere, so its cells' names say it first, then the layers that fit best."""
    text = Counter()
    for n in names:
        low = n.lower()
        text["gf180mcu"] += low.startswith("gf180mcu") or "gf180mcu" in low
        text["sky130"] += "sky130" in low
        text["sg13"] += low.startswith(("sg13", "ihp"))
    if text and text.most_common(1)[0][1]: return text.most_common(1)[0][0]
    fit = {p: sum(1 for l in layers if l in table(p)) for p in PROCESS}
    best = sorted(fit, key=fit.get, reverse=True)
    return best[0] if layers and fit[best[0]] >= max(4, .7 * len(layers)) and fit[best[0]] > 1.25 * fit[best[1]] else None


# ---------- reading the file ----------
def real8(b, o=0):
    """GDSII's own 8-byte number: a sign, a power of 16 and 56 bits."""
    e = b[o]; m = int.from_bytes(b[o + 1:o + 8], "big")
    return (-1 if e & 128 else 1) * m / 72057594037927936 * 16.0 ** ((e & 127) - 64)


def unpack(f):
    """The file's bytes, a .gz unpacked up to the bound."""
    with open(f, "rb") as s: head = s.read(2)
    with (gzip.open(f) if head == b"\x1f\x8b" else open(f, "rb")) as s:
        try: b = s.read(MAX_FILE + 1)
        except (EOFError, zlib.error, OSError) as e: raise ValueError("the .gz can't be unpacked: it is cut short or damaged") from e
    if len(b) > MAX_FILE: raise ValueError("this layout is over %d MB unpacked, more than the page draws" % (MAX_FILE >> 20))
    return b


class Cell:
    __slots__ = ("name", "shapes", "refs", "texts", "n", "box", "total", "depth")
    def __init__(self, name):
        self.name, self.shapes, self.refs, self.texts = name, {}, [], []   # shapes: (layer, datatype) -> list of outlines (flat tuples of x, y)
        self.n, self.box, self.total, self.depth = 0, None, 0, 0


def path_outline(p, w, kind, ext):
    """A path's outline, its corners mitred: the left side out and the right side back. None when it has no length."""
    q = [p[0]]
    for a in p[1:]:
        if a != q[-1]: q.append(a)
    if len(q) < 2 or not w: return None
    h = w / 2; e0, e1 = ext if kind == 4 else ((h, h) if kind in (1, 2) else (0, 0))
    d = []
    for (x0, y0), (x1, y1) in zip(q, q[1:]):
        l = math.hypot(x1 - x0, y1 - y0); d.append(((x1 - x0) / l, (y1 - y0) / l))
    left, right = [], []
    for i, (x, y) in enumerate(q):
        if i == 0 or i == len(q) - 1:
            (ux, uy), s = (d[0], -e0) if i == 0 else (d[-1], e1)
            x += ux * s; y += uy * s; nx, ny = -uy * h, ux * h
        else:
            (ax, ay), (bx, by) = d[i - 1], d[i]
            nx, ny = -(ay + by), ax + bx; k = nx * -by + ny * bx     # the two normals' sum, and how much of it lies along one of them
            if k < .35: nx, ny = -by * h, bx * h                       # nearly turned back on itself: a square corner, not a spike
            else: nx, ny = nx * h / k, ny * h / k
        left.append((round(x + nx), round(y + ny))); right.append((round(x - nx), round(y - ny)))
    return left, right


def read(b):
    """(um in one step, [Cell]) of a GDSII stream, or of an OASIS one."""
    unit, cells = (_oasis if b.startswith(b"%SEMI-OASIS") else _gds)(b)
    if not 1e-9 <= unit <= 1e6: raise ValueError("the layout is damaged: its step has no size")   # nan too
    return unit, cells


def _oasis(b):
    s = importlib.util.spec_from_file_location("oasis", HERE.with_name("oasis.py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    try: return m.read(b, types.SimpleNamespace(**globals()))
    except (TypeError, LookupError, ArithmeticError, struct.error) as e: raise ValueError(DAMAGED) from e   # it leans on a value the file never gave, or runs past its end


def _gds(b):
    if len(b) < 8 or b[2:4] != b"\0\2": raise ValueError("this isn't a GDSII layout")
    u16 = struct.Struct(">H").unpack_from; i16 = struct.Struct(">h").unpack_from; i32 = struct.Struct(">i").unpack_from
    five = struct.Struct(">10i").unpack_from
    cells, unit, i, end, cur = [], .001, 0, len(b), None
    kind = 0; layer = dt = width = ptype = 0; xy = (); sname = ""; text = ""; flip = mag = ang = 0; col = (1, 1); ext = [0, 0]
    while i + 4 <= end:
        n = u16(b, i)[0]; r = b[i + 2]
        if n < 4: break                         # the padding after the end
        if i + n > end: raise ValueError("the layout is cut short")
        if r == 0x10:                           # XY
            xy = five(b, i + 4) if n == 44 else struct.unpack_from(">%di" % ((n - 4) >> 2), b, i + 4)
        elif r == 0x0D: layer = u16(b, i + 4)[0]
        elif r in (0x0E, 0x16, 0x2E): dt = u16(b, i + 4)[0]
        elif r == 0x11:                         # the end of an element: put it away
            if cur is None: raise ValueError("the layout is damaged: a shape outside any cell")
            if kind in (0x08, 0x2D):
                if len(xy) >= 8:
                    cur.shapes.setdefault((layer, dt), []).append(xy[:-2] if xy[:2] == xy[-2:] else xy); cur.n += 1
            elif kind == 0x09:
                w = abs(width) if width else 0
                p = path_outline(list(zip(xy[::2], xy[1::2])), w, ptype, ext)
                if p: cur.shapes.setdefault((layer, dt), []).append(p); cur.n += 1
            elif kind in (0x0A, 0x0B) and len(xy) >= 2:
                t = math.radians(ang); c, s = math.cos(t), math.sin(t)
                if ang % 90 == 0: c, s = round(c), round(s)
                m = mag or 1; f = -1 if flip else 1
                nc, nr = col if kind == 0x0B else (1, 1)
                if len(xy) < 6: nc = nr = 1
                step = ((xy[2] - xy[0]) / max(nc, 1), (xy[3] - xy[1]) / max(nc, 1), (xy[4] - xy[0]) / max(nr, 1), (xy[5] - xy[1]) / max(nr, 1)) if kind == 0x0B and len(xy) >= 6 else (0, 0, 0, 0)
                if nc > 0 and nr > 0: cur.refs.append((sname, xy[0], xy[1], nc, nr, *(round(v) for v in step), m * c, -m * s * f, m * s, m * c * f))
            elif kind == 0x0C and len(xy) >= 2 and text: cur.texts.append((text, xy[0], xy[1], layer, dt))
            kind = 0
        elif r in (0x08, 0x09, 0x0A, 0x0B, 0x0C, 0x2D, 0x15):
            kind = r; layer = dt = width = ptype = 0; xy = (); sname = text = ""; flip = mag = ang = 0; col = (1, 1); ext = [0, 0]
        elif r == 0x0F: width = i32(b, i + 4)[0]
        elif r == 0x21: ptype = u16(b, i + 4)[0]
        elif r in (0x30, 0x31): ext[r - 0x30] = i32(b, i + 4)[0]
        elif r == 0x12: sname = b[i + 4:i + n].rstrip(b"\0").decode("latin-1")
        elif r == 0x19: text = b[i + 4:i + n].rstrip(b"\0").decode("latin-1")[:120]
        elif r == 0x1A: flip = b[i + 4] & 128
        elif r == 0x1B: mag = real8(b, i + 4)
        elif r == 0x1C: ang = real8(b, i + 4)
        elif r == 0x13: col = (i16(b, i + 4)[0], i16(b, i + 6)[0])
        elif r == 0x06:
            cur = Cell(b[i + 4:i + n].rstrip(b"\0").decode("latin-1")); cells.append(cur)
            if len(cells) > MAX_CELLS: raise ValueError("this layout has over %d cells, more than the page draws" % MAX_CELLS)
        elif r == 0x07: cur = None
        elif r == 0x03: unit = real8(b, i + 12) * 1e6
        elif r == 0x04: break
        i += n
    else:
        if i < end: raise ValueError("the layout is cut short")
    cells = [c for c in cells if not c.name.startswith("$$$")]    # a layout tool's own notes to itself, written as a cell
    if not cells: raise ValueError("this layout holds no cells")
    return unit, cells


def grow(box, x0, y0, x1, y1):
    return (x0, y0, x1, y1) if box is None else (min(box[0], x0), min(box[1], y0), max(box[2], x1), max(box[3], y1))


def ref_box(ref, b):
    """Where a placement's cell (its box b) comes to lie, the whole array."""
    _, x, y, nc, nr, ax, ay, bx, by, m0, m1, m2, m3 = ref
    xs = [m0 * u + m1 * v for u in (b[0], b[2]) for v in (b[1], b[3])]; ys = [m2 * u + m3 * v for u in (b[0], b[2]) for v in (b[1], b[3])]
    ex = (0, ax * (nc - 1), bx * (nr - 1), ax * (nc - 1) + bx * (nr - 1)); ey = (0, ay * (nc - 1), by * (nr - 1), ay * (nc - 1) + by * (nr - 1))
    return x + min(xs) + min(ex), y + min(ys) + min(ey), x + max(xs) + max(ex), y + max(ys) + max(ey)


def points(s):
    """A shape's outline as x and y lists: an outline from the file is flat, a path has its two sides."""
    if type(s[0]) is list: p = s[0] + s[1][::-1]; return [a[0] for a in p], [a[1] for a in p]
    return s[::2], s[1::2]


def tree(cells):
    """Boxes, counts and depths from the leaves up. Returns (cells by name, names placed but not in the file, order: a cell after all it holds)."""
    by, order, state, lost = {c.name: c for c in cells}, [], {}, Counter()
    for root in cells:
        stack = [(root, 0)]
        while stack:
            c, done = stack.pop()
            if done: state[c.name] = 2; order.append(c); continue
            if state.get(c.name): continue
            state[c.name] = 1; stack.append((c, 1))
            for name in {r[0] for r in c.refs}:
                k = by.get(name)
                if k is None: lost[name] += 1
                elif state.get(name) == 1: raise ValueError("the layout is damaged: the cell %s holds itself" % name[:60])
                elif not state.get(name): stack.append((k, 0))
    for c in order:
        c.refs = [r for r in c.refs if r[0] in by]; box = None; total = c.n
        for shapes in c.shapes.values():
            for s in shapes:
                xs, ys = points(s); box = grow(box, min(xs), min(ys), max(xs), max(ys))
        for r in c.refs:
            k = by[r[0]]; total += k.total * r[3] * r[4]; c.depth = max(c.depth, k.depth + 1)
            if k.box: box = grow(box, *ref_box(r, k.box))
        c.box, c.total = box, total
    return by, sorted(lost), order


def tops(cells, order):
    """The cells nothing places, the one that holds the most first."""
    placed = {r[0] for c in cells for r in c.refs}
    t = [c for c in cells if c.name not in placed] or [order[-1]]
    area = lambda c: (c.box[2] - c.box[0]) * (c.box[3] - c.box[1]) if c.box else 0
    return sorted(t, key=lambda c: (c.total, area(c)), reverse=True)


# ---------- shapes to quads ----------
def quads(xs, ys):
    """An outline cut into quads with level tops and bottoms (rectangles, for a shape with square corners): at each height a corner
    lies on, the sides are crossed and the stretches inside it kept (non-zero winding, so a hole reached by a slit stays a hole)."""
    n = len(xs); edges = []
    for i in range(n):
        x0, y0, x1, y1 = xs[i], ys[i], xs[(i + 1) % n], ys[(i + 1) % n]
        if y0 != y1: edges.append((y0, y1, x0, x1, 1) if y0 < y1 else (y1, y0, x1, x0, -1))
    edges.sort(); hs = sorted(set(ys)); out, open_, live, k = [], {}, [], 0
    for lo, hi in zip(hs, hs[1:]):
        live = [e for e in live if e[1] > lo]
        while k < len(edges) and edges[k][0] <= lo: live.append(edges[k]); k += 1
        cut = []
        for y0, y1, x0, x1, w in live:
            if x0 == x1: cut.append((x0, x0, x0, w))
            else: a = x0 + (x1 - x0) * (lo - y0) / (y1 - y0); b = x0 + (x1 - x0) * (hi - y0) / (y1 - y0); cut.append(((a + b) / 2, a, b, w))
        cut.sort(); now, wind = {}, 0
        for j, c in enumerate(cut):
            if wind == 0: start = c
            wind += c[3]
            if wind == 0 and (c[1] > start[1] or c[2] > start[2]):
                key = (start[1], start[2], c[1], c[2])
                was = open_.pop(key, None) if start[1] == start[2] and c[1] == c[2] else None
                now[key] = (was[0], hi) if was else (lo, hi)
        for (a, b, c, d), (l, h) in open_.items(): out.append((a, l, c, l, d, h, b, h))
        open_ = now
    for (a, b, c, d), (l, h) in open_.items(): out.append((a, l, c, l, d, h, b, h))
    return out


class Packs:
    """The geometry files: a new one is begun when one is full."""
    def __init__(self, out): self.out, self.now, self.all, self.size = Path(out), array.array("i"), [], 0

    def add(self, *parts):
        n = sum(len(p) for p in parts)
        if self.now and (len(self.now) + n) * 4 > MAX_PACK: self.close()
        self.size += n * 4
        if self.size > MAX_OUT: raise ValueError("this layout holds more shapes than the page can draw (over %d MB of them)" % (MAX_OUT >> 20))
        at = []
        for p in parts: at.append(len(self.now)); self.now.extend(p)
        return len(self.all), at

    def close(self):
        if not self.now: return
        if sys.byteorder == "big": self.now.byteswap()
        name = "p%d.bin" % len(self.all); (self.out / name).write_bytes(self.now.tobytes())
        self.all.append({"f": name, "size": len(self.now) * 4}); self.now = array.array("i")


def shape_words(shapes):
    """One layer of one cell as (quads, outline points, starts, how many shapes)."""
    q, v, s = array.array("i"), array.array("i"), array.array("i"); nq = nv = 0
    for one in shapes:
        s.append(nq); s.append(nv)
        if type(one[0]) is list:                          # a path: a quad to each stretch between two corners
            l, r = one
            for i in range(len(l) - 1): q.extend((*l[i], *r[i], *r[i + 1], *l[i + 1])); nq += 1
            if len(l) > 2:
                for x, y in l + r[::-1]: v.append(x); v.append(y)
                nv += 2 * len(l)
            continue
        if len(one) == 8 and ((one[0] == one[2] and one[3] == one[5] and one[4] == one[6] and one[7] == one[1]) or (one[1] == one[3] and one[2] == one[4] and one[5] == one[7] and one[6] == one[0])):
            q.extend(one); nq += 1; continue
        xs, ys = one[::2], one[1::2]
        for t in quads(xs, ys): q.extend(map(round, t)); nq += 1
        v.extend(one); nv += len(xs)
    s.append(nq); s.append(nv)
    return q, v, s, len(shapes)


def layer_list(cells):
    """[{id, name, color, kind, n}] from the bottom of the chip up, and {(layer, datatype): its place}."""
    count = Counter()
    for c in cells:
        for l, s in c.shapes.items(): count[l] += len(s)
    ids = {l: "%d/%d" % l for l in count}
    pro = process_of([c.name for c in cells], set(ids.values())); known = table(pro) if pro else {}
    plain = [l for l in sorted(count) if ids[l] not in known]
    rows = sorted((l for l in count if ids[l] in known), key=lambda l: known[ids[l]][0])
    marks = [l for l in rows if known[ids[l]][3] == "mark"]; rows = [l for l in rows if l not in marks] + plain + marks
    out = [{"id": ids[l], "name": known[ids[l]][1], "color": known[ids[l]][2], "kind": known[ids[l]][3], "n": count[l]} if ids[l] in known
           else {"id": ids[l], "name": ids[l], "color": "#" + PLAIN[plain.index(l) % len(PLAIN)], "kind": "plain", "n": count[l]} for l in rows]
    return pro, out, {l: i for i, l in enumerate(rows)}


def build(f, out):
    """The job: reads f, writes the packs into the folder out and returns the index."""
    unit, cells = read(unpack(f)); by, lost, order = tree(cells); top = tops(cells, order)
    if top[0].box is None: raise ValueError("this layout holds no shapes")
    pro, layers, place = layer_list(cells); at = {c.name: i for i, c in enumerate(cells)}; packs = Packs(out); rows = []; texts = []; cut = 0
    um = lambda b: b and [round(v * unit, 4) for v in b]
    uses = Counter({top[0].name: 1})
    for c in reversed(order):
        for r in c.refs: uses[r[0]] += uses[c.name] * r[3] * r[4]
    for i, c in enumerate(cells):
        geo = []
        for l in sorted(c.shapes, key=place.get):
            q, v, s, n = shape_words(c.shapes[l]); p, (a, b, d) = packs.add(q, v, s)
            geo.append({"l": place[l], "p": p, "q": a, "nq": len(q) // 8, "v": b, "nv": len(v) // 2, "s": d, "ns": n})
        c.shapes = {}
        row = {"name": c.name, "n": c.n, "total": c.total, "uses": uses[c.name], "depth": c.depth, "bbox": um(c.box), "geo": geo}
        if c.refs:
            w = array.array("i")
            for r in c.refs: w.extend((at[r[0]], *r[1:9])); w.frombytes(array.array("f", r[9:13]).tobytes())
            p, (o,) = packs.add(w); row["places"] = {"p": p, "o": o, "n": len(c.refs)}
        rows.append(row)
        for t, x, y, l, d in c.texts:
            if len(texts) < MAX_TEXTS: texts.append([i, t, round(x * unit, 4), round(y * unit, 4), "%d/%d" % (l, d)])
            else: cut += 1
    packs.close(); notes = []
    if lost: notes.append("%d cells are placed but aren't in this file: %s" % (len(lost), ", ".join(lost[:4]) + (" ..." if len(lost) > 4 else "")) if len(lost) > 1 else "the cell %s is placed but isn't in this file" % lost[0])
    if len(top) > 1: notes.append("the file holds %d separate layouts; the largest is shown" % len(top))
    if cut: notes.append("%d labels are left out" % cut)
    return {"v": VERSION, "kind": "layout", "name": Path(f).name, "top": top[0].name, "root": at[top[0].name], "tops": [at[c.name] for c in top[:50]], "bbox": um(top[0].box), "unit": unit,
            "process": pro and PROCESS[pro][0], "layers": layers, "cells": rows, "texts": texts, "packs": packs.all, "notes": notes}


# ---------- what changed between two layouts ----------
def canon(s):
    """A shape in one form, whatever corner and direction it was written from; a rectangle is its two corners."""
    xs, ys = points(s)
    if len(xs) == 4 and len(set(xs)) == 2 and len(set(ys)) == 2 and (xs[0] == xs[1]) != (ys[0] == ys[1]): return min(xs), min(ys), max(xs), max(ys)
    p = list(zip(xs, ys)); i = p.index(min(p)); p = p[i:] + p[:i]
    if p[1] > p[-1]: p = p[:1] + p[:0:-1]
    return tuple(v for a in p for v in a)


def shape_box(c):
    return c if len(c) == 4 else (min(c[::2]), min(c[1::2]), max(c[::2]), max(c[1::2]))


def shape_quads(c):
    return [(c[0], c[1], c[2], c[1], c[2], c[3], c[0], c[3])] if len(c) == 4 else quads(c[::2], c[1::2])


def digest(cells, order):
    """{name: a hash of all a cell draws, whatever its cells are called}. Turns every cell's shapes into Counters of canon() on the way."""
    out = {}
    for c in order:
        c.shapes = {l: Counter(map(canon, s)) for l, s in c.shapes.items()}
        h = hashlib.blake2b(digest_size=12)
        for l in sorted(c.shapes): h.update(repr((l, sorted(c.shapes[l].items()))).encode())
        h.update(repr(sorted((out[r[0]], *(round(v, 6) for v in r[1:])) for r in c.refs)).encode()); out[c.name] = h.hexdigest()
    return out


def clusters(boxes, gap, most=40):
    """Boxes nearer to each other than gap, joined; with more than `most` left, those a little further apart too, and so on."""
    while True:
        out = []
        for b in boxes:
            b = list(b)
            while True:
                hit = next((i for i, o in enumerate(out) if b[0] <= o[2] + gap and b[2] >= o[0] - gap and b[1] <= o[3] + gap and b[3] >= o[1] - gap), None)
                if hit is None: break
                o = out.pop(hit); b = [min(b[0], o[0]), min(b[1], o[1]), max(b[2], o[2]), max(b[3], o[3])]
            out.append(b)
            if len(out) > most * 4: break
        if len(out) <= most: return out
        gap = max(gap * 3, 1)


def same_area(a, b, box, budget=400000):
    """True when two sets of shapes cover the same ground inside box: one tool writes as five rectangles what another writes as one outline."""
    near = lambda shapes: [q for c in shapes if (lambda o: o[0] <= box[2] and o[2] >= box[0] and o[1] <= box[3] and o[3] >= box[1])(shape_box(c)) for q in shape_quads(c)]
    qa, qb = near(a), near(b); hs = sorted({y for q in qa + qb for y in (q[1], q[5]) if box[1] <= y <= box[3]})
    if len(hs) * (len(qa) + len(qb)) > budget: return False
    off = 1 if any(q[0] != q[6] or q[2] != q[4] for q in qa + qb) else .01   # a corner on a slant lands on the nearest step; upright edges are where they are
    def spans(qs, y):
        cut = sorted((q[0] + (q[6] - q[0]) * (y - q[1]) / (q[5] - q[1]), q[2] + (q[4] - q[2]) * (y - q[1]) / (q[5] - q[1])) for q in qs if q[1] < y < q[5]); out = []
        for l, r in cut:
            if out and l <= out[-1][1] + off: out[-1][1] = max(out[-1][1], r)
            else: out.append([l, r])
        return out
    for lo, hi in zip(hs, hs[1:]):
        x, y = spans(qa, (lo + hi) / 2), spans(qb, (lo + hi) / 2)
        if len(x) != len(y) or any(abs(p[0] - q[0]) > off or abs(p[1] - q[1]) > off for p, q in zip(x, y)): return False
    return True


def lay(m, b):
    """A cell's box where the placement m = (x, y, a, b, c, d) puts it."""
    return ref_box((None, m[0], m[1], 1, 1, 0, 0, 0, 0, *m[2:]), b)


def under(m, r):
    """The placement m of a cell, followed by r of a cell inside it."""
    x, y, a, b, c, d = m; u, v = r[1], r[2]; e, f, g, h = r[9:13]
    return x + a * u + b * v, y + c * u + d * v, a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h


def count(n, one, many): return "%s %s" % (format(n, ","), one if n == 1 else many)


def compare(fa, fb):
    """The job: what fb has that fa hasn't, and the other way round, cell by cell and layer by layer. Boxes are where they are in fb."""
    (ua, ca), (ub, cb) = read(unpack(fa)), read(unpack(fb))
    na, _, oa = tree(ca); nb, _, ob = tree(cb); ta, tb = tops(ca, oa)[0], tops(cb, ob)[0]; notes = []
    if abs(ua - ub) > 1e-9: raise ValueError("the two layouts are drawn in different steps (%g and %g um), so they can't be laid over each other" % (ua, ub))
    _, layers, place = layer_list(ca + cb); info = {l: layers[i] for l, i in place.items()}
    ha, hb = digest(ca, oa), digest(cb, ob); gap = max(1, round(1 / ua)); rows, seen = [], {}; name = lambda c: c.name[:80]
    sx = sy = 0
    if ta.box and tb.box and ta.box != tb.box and all(abs((ta.box[i + 2] - ta.box[i]) - (tb.box[i + 2] - tb.box[i])) < 2 for i in (0, 1)):
        sx, sy = tb.box[0] - ta.box[0], tb.box[1] - ta.box[1]   # the whole chip was moved in its file: that isn't a change to every shape
        if sx or sy: notes.append("the whole layout sits (%g, %g) um from where it was; what follows is apart from that" % (round(sx * ua, 4), round(sy * ua, 4)))
    def row(kind, what, boxes, note, n, **more):
        u = None
        for b in boxes: u = grow(u, *b)
        um = lambda b: [round(v * ua, 4) for v in b]
        rows.append({"kind": kind, "what": what, "where": um(u), "note": note, "n": n, "boxes": [um(b) for b in boxes[:40]], **more})
    def shapes(a, b, m, dx=0, dy=0):
        for l in sorted(set(a.shapes) | set(b.shapes), key=place.get):
            x, y = a.shapes.get(l, Counter()), b.shapes.get(l, Counter())
            if dx or dy: x = Counter({tuple(v + (dy if i & 1 else dx) for i, v in enumerate(s)): k for s, k in x.items()})
            gone, new = x - y, y - x
            if not gone and not new: continue
            boxes = clusters([shape_box(s) for s in (*gone, *new)], gap); real = [c for c in boxes if not same_area(x, y, c)]
            if not real: continue
            if len(real) < len(boxes):
                hit = lambda s: any(o[0] <= c[2] and o[2] >= c[0] and o[1] <= c[3] and o[3] >= c[1] for o in (shape_box(s),) for c in real)
                gone, new = {s: k for s, k in gone.items() if hit(s)}, {s: k for s, k in new.items() if hit(s)}
            g, w = sum(gone.values()), sum(new.values()); said = [count(w, "shape", "shapes") + " added"] * bool(w) + [(count(g, "shape", "shapes") if not w else format(g, ",")) + " taken away"] * bool(g)
            places = seen.get((a.name, b.name), 1)
            row("mod" if g and w else "add" if w else "del", "%s in %s" % (info[l]["name"], name(b)), [lay(m, c) for c in real], ", ".join(said) + (", in each of its %s places" % format(places, ",") if places > 1 else ""), g + w, layer=info[l]["id"], cell=name(b))
    def walk(a, b, m, dx=0, dy=0):
        shapes(a, b, m, dx, dy)
        at = lambda r, sx=0, sy=0: (r[1] + sx, r[2] + sy, *r[3:9], *(round(v, 6) for v in r[9:13]))
        x = Counter((ha[r[0]], *at(r, dx, dy)) for r in a.refs); y = Counter((hb[r[0]], *at(r)) for r in b.refs)
        gone, new = x - y, y - x; olds, news = [], []
        for refs, h, left, out, sh in ((a.refs, ha, dict(gone), olds, (dx, dy)), (b.refs, hb, dict(new), news, (0, 0))):
            for r in refs:
                k = (h[r[0]], *at(r, *sh))
                if left.get(k): left[k] -= 1; out.append((r[0], r[1] + sh[0], r[2] + sh[1], *r[3:]))
        spot = {}
        for r in news: spot.setdefault(at(r), []).append(r)
        moved, inside, lone = [], [], []
        for r in olds:                                                      # another cell in the very same place: look inside it
            q = spot.get(at(r))
            if q: s = q.pop(); news.remove(s); inside.append((r, s))
            else: lone.append(r)
        pool = {}
        for r in news: pool.setdefault(r[0], []).append(r)
        left = []
        for r in lone:                                                      # the same cell a little further on: it was moved
            q = pool.get(r[0])
            if not q: left.append(r); continue
            s = min(q, key=lambda s: (s[1] - r[1]) ** 2 + (s[2] - r[2]) ** 2); q.remove(s); moved.append((r, s))
        fresh = [r for q in pool.values() for r in q]; swapped = []
        for r, s in inside:
            p, q = na[r[0]], nb[s[0]]; k = (r[0], s[0])
            alike = p.box and q.box and all(abs((p.box[i + 2] - p.box[i]) - (q.box[i + 2] - q.box[i])) <= .05 * (q.box[i + 2] - q.box[i]) for i in (0, 1)) and b.name == tb.name and sum(t[0] == r[0] for t in a.refs) == 1
            if r[0] != s[0]: swapped.append((r, s))
            if k in seen or (r[0] != s[0] and not alike): continue            # one library cell for another isn't a change inside it; a block under a new name is
            seen[k] = sum(p[3] * p[4] for q, p in inside if (q[0], p[0]) == k); walk(p, q, under(m, s))
        for r, s in moved:
            if ha[r[0]] != hb[s[0]] and (r[0], s[0]) not in seen: seen[(r[0], s[0])] = 1; walk(na[r[0]], nb[s[0]], under(m, s))
        many = len(moved) + len(fresh) + len(left) + len(swapped) > 40
        box = lambda r, by: lay(m, ref_box(r, by[r[0]].box or (0, 0, 0, 0)))
        if not many:
            for r, s in swapped: row("mod", name(nb[s[0]]), [box(s, nb)], "in the place of " + name(na[r[0]]), 1, cell=name(nb[s[0]]))
            for r, s in moved: row("mod", name(nb[s[0]]), [box(s, nb)], moved_by(r, s, ua), 1, cell=name(nb[s[0]]))
            for r in fresh: row("add", name(nb[r[0]]), [box(r, nb)], "added", 1, cell=name(nb[r[0]]))
            for r in left: row("del", name(na[r[0]]), [box(r, na)], "taken away", 1, cell=name(na[r[0]]))
            return
        per = {}
        for r, s in moved: per.setdefault(s[0], ([], [], []))[2].append(box(s, nb))
        for r in fresh + [s for _, s in swapped]: per.setdefault(r[0], ([], [], []))[0].append(box(r, nb))
        for r in left + [r for r, _ in swapped]: per.setdefault(r[0], ([], [], []))[1].append(box(r, na))
        for n, (ad, de, mo) in per.items():
            said = [t for t, k in ((count(len(ad), "place", "places") + " added", ad), (format(len(de), ",") + " taken away", de), (format(len(mo), ",") + " moved", mo)) if k]
            row("mod" if mo or (ad and de) else "add" if ad else "del", n[:80], clusters(ad + de + mo, gap * 5), ", ".join(said), len(ad) + len(de) + len(mo), cell=n[:80])
    walk(ta, tb, (0, 0, 1, 0, 0, 1), sx, sy)
    rows.sort(key=lambda r: (-r["n"], r["what"])); um = lambda b: b and [round(v * ua, 4) for v in b]
    return {"v": VERSION, "kind": "layoutdiff", "changes": rows[:MAX_CHANGES], "count": len(rows), "more": max(0, len(rows) - MAX_CHANGES), "shift": [round(sx * ua, 4), round(sy * ua, 4)],
            "bbox": [um(ta.box), um(tb.box)], "notes": notes}


def moved_by(r, s, unit):
    d = [round((s[i] - r[i]) * unit, 3) for i in (1, 2)]; turned = any(abs(r[i] - s[i]) > 1e-6 for i in range(9, 13)); far = [t for t in ("%g um %s" % (abs(d[0]), "right" if d[0] > 0 else "left") if d[0] else "", "%g um %s" % (abs(d[1]), "up" if d[1] > 0 else "down") if d[1] else "") if t]
    return ("moved " + " and ".join(far) if far else "") + (" and " if far and turned else "") + ("turned" if turned else "") or "changed"


# ---------- the front ----------
class Busy(RuntimeError): pass


class _turn:
    """A lock that is waited for only so long: a slow file mustn't hold every other viewer's request."""
    def __init__(self, lock): self.lock = lock
    def __enter__(self):
        if not self.lock.acquire(timeout=WAIT): raise Busy("another big file is being read; this one opens after it. Try again in a minute")
    def __exit__(self, *_): self.lock.release()


def stamp(files): return [(s.st_size, s.st_mtime_ns, s.st_ino) for s in map(os.stat, files)]


def once(salt, files, cad, script, job_, name, what="layout", timeout=TIMEOUT, args=None):
    """The job's answer, kept in the cache folder of the files' hash: {..., key}. A refusal of the file is kept too, so it isn't tried on each open.
    An answer read while its file was being written is given, as a run that goes on is worth seeing, but not kept: it isn't what the hash says.
    args: what the job is given, when that is more than the files."""
    was = stamp(files); key = hashlib.sha256(("".join(cad._sha([f]) for f in files) + salt).encode()).hexdigest()[:24]; d = cad.CACHE / key; meta = d / name; job = d / "job.json"
    with _turn(cad._lock(key)):
        r = json.loads(cad.S.text(meta)) if meta.is_file() else None
        if r and time.time() <= r.get("until", math.inf): os.utime(d)
        else:
            d.mkdir(parents=True, exist_ok=True); job.unlink(missing_ok=True)
            with _turn(_TURN.setdefault(what, threading.Lock())):
                try: p = cad._job([sys.executable, "-I", str(script), job_, str(d), *map(str, args or files)], timeout, d)
                except cad.TooBig: r = {"error": cad.TOO_BIG, "until": time.time() + AGAIN}
                except subprocess.TimeoutExpired: r = {"error": "this %s took over %d minutes to read" % (what, timeout // 60), "until": time.time() + AGAIN}
                else:
                    if not job.is_file(): raise RuntimeError("the %s could not be read: %s" % (what, (p.stderr.strip().splitlines() or ["the reader stopped"])[-1][:200]))
                    r = json.loads(cad.S.text(job, root=d)); job.unlink()
            if stamp(files) == was: cad.S.write(meta, json.dumps(r, separators=(",", ":")))
            else: meta.unlink(missing_ok=True)
    if "error" in r: raise ValueError(r["error"])
    return {**r, "key": key}


def _check(f):
    f = Path(f)
    if not f.name.lower().endswith(SUFFIX): raise ValueError("not a chip layout this viewer reads (.gds, .oas)")
    if f.stat().st_size > MAX_FILE: raise ValueError("this layout is over %d MB, more than the page draws" % (MAX_FILE >> 20))
    return f


def layout(f, cad):
    return once(":gds%d" % VERSION, [_check(f)], cad, HERE, "layout", "layout.json")


def diff(a, b, cad):
    return once(":gdsdiff%d" % VERSION, [_check(a), _check(b)], cad, HERE, "diff", "layoutdiff.json")


def main(argv):
    out = Path(argv[1])
    try: r = build(argv[2], out) if argv[0] == "layout" else compare(argv[2], argv[3])
    except (ValueError, struct.error, LookupError, ArithmeticError) as e: r = {"error": str(e) if type(e) is ValueError else DAMAGED}
    (out / "job.json").write_text(json.dumps(r, separators=(",", ":")))


if __name__ == "__main__": main(sys.argv[1:])
