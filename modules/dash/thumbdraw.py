#!/usr/bin/env python3
"""One design file as one small picture for the list of designs: the whole design on its viewer's own ground, no text burnt in.
Run by thumb.py as a job of its own (a memory limit, a time limit): python3 -I thumbdraw.py IN OUT.webp
Only reads the file. Exit 0: OUT is written; 1: this file can't be drawn (why, on stderr); 3: this machine lacks numpy or PIL."""
import sys
try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont, features
    if not features.check("webp"): raise ImportError("PIL has no webp")
except ImportError as e:
    print(e, file=sys.stderr); sys.exit(3)
import collections, importlib.util, io, math, re, struct, time, zipfile
from pathlib import Path

W, H = 480, 340
T0 = time.monotonic(); SLOW = 30   # seconds after which a drawing leaves out what is still to come rather than be cut off with nothing
late = lambda: time.monotonic() - T0 > SLOW


class Bad(ValueError): pass


def beside(name):
    """cad.py, glbmerge.py or mesh2glb.py from this file's folder (python3 -I leaves the folder off the path)."""
    s = importlib.util.spec_from_file_location("thumb_" + name, Path(__file__).with_name(name + ".py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


def rgb(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
def mix(a, b, k): return tuple(round(x * (1 - k) + y * k) for x, y in zip(a, b))
def done(im): return im.convert("RGB").resize((W, H), Image.LANCZOS) if im.size != (W, H) else im.convert("RGB")


class Sheet:
    """A drawing in millimetres, y down, fitted whole into the picture; drawn n times as large and reduced at the end."""
    def __init__(self, box, ground, n=3, margin=14):
        x0, y0, x1, y1 = box; w, h = max(x1 - x0, 1e-6), max(y1 - y0, 1e-6)
        if not all(map(math.isfinite, box)) or w > 1e7 or h > 1e7: raise Bad("this drawing has no size")
        self.n = n; self.k = min((W - 2 * margin) * n / w, (H - 2 * margin) * n / h)
        self.ox, self.oy = W * n / 2 - (x0 + x1) / 2 * self.k, H * n / 2 - (y0 + y1) / 2 * self.k
        self.im = Image.new("RGB", (W * n, H * n), ground); self.d = ImageDraw.Draw(self.im)

    def at(self, p): return p[0] * self.k + self.ox, p[1] * self.k + self.oy

    def line(self, pts, w, col, least=1.0):
        """least: the thinnest it may get, in pixels of the finished picture."""
        q = [self.at(p) for p in pts]; w = max(1, round(max(w * self.k, least * self.n)))
        if len(q) > 1: self.d.line(q, fill=col, width=w)
        if w > 2:
            r = w / 2 - .5
            for x, y in q: self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)

    def poly(self, pts, col):
        if len(pts) > 2: self.d.polygon([self.at(p) for p in pts], fill=col)

    def disc(self, x, y, r, col, least=0):
        (x, y), r = self.at((x, y)), max(r * self.k, least * self.n); self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)


# ---------- KiCad ----------
COL = {"F.Cu": "#C83434", "B.Cu": "#4D7FC4", "In1.Cu": "#7FC87F", "In2.Cu": "#CE7D2C", "In3.Cu": "#4FCBCB", "In4.Cu": "#DBCF56", "F.SilkS": "#F2EDA1", "B.SilkS": "#E8B2A7", "Edge.Cuts": "#D0D2CD"}   # web/js/preview/cad.js's
BOARD, PAPER = "#001023", "#F5F4EF"


def rank(l):
    """The order cad.js stacks a board's layers in, for the ones it shows at first; None for the others."""
    m = re.fullmatch(r"In(\d+)\.Cu", l)
    return 40 - int(m[1]) / 2 if m else {"Edge.Cuts": 90, "F.Cu": 50, "B.Cu": 10, "F.SilkS": 60, "B.SilkS": 3}.get(l)


def shape(C, g):
    """A graphic as (points, line width, filled, closed), or None."""
    k = g[0].split("_")[-1]; pt = lambda n: C.xy(g, n)[:2] if C.kid(g, n) else None
    st = C.kid(g, "stroke"); w = C.num(((C.kid(st, "width") if st else C.kid(g, "width")) or [0, 0])[1])
    fl = C.kid(g, "fill"); fl = fl[1] if fl and len(fl) > 1 else "none"
    if isinstance(fl, list): fl = fl[1] if len(fl) > 1 else "none"
    full = fl not in ("none", "no")
    if k in ("line", "polyline", "poly", "curve", "bezier"):
        ps = C.kid(g, "pts"); pts = [(C.num(p[1]), C.num(p[2])) for p in C.kids(ps, "xy")] if ps else [pt("start"), pt("end")] if pt("start") and pt("end") else []
        if k in ("curve", "bezier") and len(pts) == 4:
            pts = [tuple(sum(b * p[a] for b, p in zip(((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3), pts)) for a in (0, 1)) for t in (i / 12 for i in range(13))]
        return (pts, w, full, k == "poly") if pts else None
    if k in ("rect", "rectangle") and pt("start") and pt("end"):
        (a, b), (c, d) = pt("start"), pt("end"); return [(a, b), (c, b), (c, d), (a, d)], w, full, True
    if k == "circle" and pt("center"):
        x, y = pt("center"); e = pt("end"); r = math.hypot(e[0] - x, e[1] - y) if e else C.num((C.kid(g, "radius") or [0, 0])[1])
        return [(x + r * math.cos(i * math.pi / 20), y + r * math.sin(i * math.pi / 20)) for i in range(40)], w, full, True
    if k == "arc" and pt("start") and pt("mid") and pt("end"): return C._arc_pts(pt("start"), pt("mid"), pt("end"), 16), w, full, False
    return None


def board(f):
    C = beside("cad"); root = C.sexpr(f.read_text(errors="replace")); P = C.pcb_index(root); ids = [l["id"] for l in P["layers"]]
    todo = collections.defaultdict(list)   # layer -> [(kind, points, width)]
    for x0, y0, x1, y1, w, l, *_ in P["tracks"]:
        if l >= 0: todo[ids[l]].append(("line", ((x0, y0), (x1, y1)), w))
    for z in P["zones"]:
        for l, pts in z["fill"]:
            if l >= 0: todo[ids[l]].append(("poly", pts, 0))
    def graphic(g, place):
        l = (C.kid(g, "layer") or [0, ""])[1]
        if rank(l) is None: return
        s = shape(C, g)
        if not s: return
        pts = [place(*p) for p in s[0]]
        if s[2]: todo[l].append(("poly", pts, 0))
        if s[1] or not s[2]: todo[l].append(("line", pts + pts[:1] if s[3] else pts, s[1]))
    for g in root:
        if isinstance(g, list) and g and str(g[0]).startswith("gr_"): graphic(g, lambda x, y: (x, y))
    holes = [(x, y, dr) for x, y, _, dr, *_ in P["vias"]]; cu = [i for i in ids if i.endswith(".Cu")]
    for x, y, size, _, _, ls, *_ in P["vias"]:
        r = sorted(rank(ids[l]) or 0 for l in ls if l >= 0); a, b = (r[0], r[-1]) if len(r) > 1 else (10, 50)
        for l in cu:
            if a <= (rank(l) or 0) <= b: todo[l].append(("disc", (x, y), size / 2))
    for f_, fp in zip(C.kids(root, "footprint"), P["fps"]):
        fx, fy, fr = fp["at"]; c, s = math.cos(math.radians(fr)), math.sin(math.radians(fr))
        place = lambda x, y: (fx + x * c + y * s, fy - x * s + y * c)
        for g in f_:
            if isinstance(g, list) and g and str(g[0]).startswith("fp_"): graphic(g, place)
        for n, p in zip(C.kids(f_, "pad"), fp["pads"]):
            _, x, y, w, h, r, kind, _, drill, ls = p[:10]; pts = pad(C, n, x, y, w, h, r, kind)
            for l in ls:
                for q in pts: todo[ids[l]].append(("poly", q, 0))
            if drill: holes.append((*(p[-1].get("hole", (x, y)) if isinstance(p[-1], dict) else (x, y)), drill))   # a hole need not be in the copper's middle
    if not any(todo.values()): raise Bad("nothing is drawn on this board yet")
    S = Sheet(P["edge"], BOARD)
    for l in sorted((l for l in {*todo, "Edge.Cuts"} if rank(l) is not None), key=rank):
        if l == "Edge.Cuts":
            for x, y, dr in holes: S.disc(x, y, dr / 2, BOARD)
        col = COL.get(l, "#99AAAA"); least = 1.3 if l == "Edge.Cuts" else .4
        for kind, pts, w in todo[l]:
            if kind == "poly": S.poly(pts, col)
            elif kind == "line": S.line(pts, w, col, least)
            else: S.disc(*pts, w, col, .3)
    return done(S.im)


GERBER = {"F.Cu": "F.Cu", "B.Cu": "B.Cu", "F.Silkscreen": "F.SilkS", "B.Silkscreen": "B.SilkS", "Edge.Cuts": "Edge.Cuts"}   # gerber.py's names for the layers a board shows


def gerbers(f):
    """The set in a zip (its first one), or one Gerber or drill file by itself."""
    G = beside("gerber"); zipped = f.suffix.lower() == ".zip"; some = G._list(f)[1] if zipped else []
    if zipped and not some: raise Bad("there are no Gerbers in this zip")
    layers = G.read_set([f], some[0] if some else None)[0]; cu = lambda n: GERBER.get(n, n if re.fullmatch(r"In\d+\.Cu", n) else "")
    if not layers: raise Bad("this isn't a Gerber or a drill file")
    if len(layers) > 1: layers = [L for L in layers if L.drill or cu(L.base)] or layers
    whole = [G.extent(o) for L in ([L for L in layers if L.base == "Edge.Cuts" and L.objs] or layers) for o in L.objs]
    if not whole: raise Bad("nothing is drawn in these files")
    mm = G.MM; S = Sheet((min(b[0] for b in whole) / mm, -max(b[3] for b in whole) / mm, max(b[2] for b in whole) / mm, -min(b[1] for b in whole) / mm), BOARD); ground = S.im; many = len(layers) > 1
    for L in sorted(layers, key=lambda L: 80 if L.drill else rank(cu(L.base)) or 0):
        if late(): break
        S.im = Image.new("L", ground.size, 255 if L.neg else 0); S.d = ImageDraw.Draw(S.im); least = 1.3 if L.base == "Edge.Cuts" else .4   # a mask: what a file rubs out must leave the layers under it be
        def fill(q, on, x=0, y=0):
            for i in range(0, len(q), 8): S.poly([((q[i + j] + x) / mm, -(q[i + j + 1] + y) / mm) for j in (0, 2, 4, 6)], on)
        for n, o in enumerate(L.objs):
            if n % 2000 == 1999 and late(): break
            k = o[0]; on = 255 if bool(o[G.dark_at(o)]) != bool(L.neg) else 0
            if k == "r": fill(G.sweep(o[1]), on); continue
            a, tf = (o[3], o[4]) if k == "f" else (o[5], o[6]) if k == "s" else (o[8], o[9]); r = a.size[0] / 2 / mm * (tf[2] if tf else 1) if a.kind == "C" else 0; ends = [o[1:3]] if k == "f" else [o[1:3], o[3:5]]
            if k == "s" and r: S.line([(x / mm, -y / mm) for x, y in ends], 2 * r, on, least)
            elif k != "f": fill(G.drawn(o)[0], on)
            if r and (k != "f" or len(a.size) < 2):
                for x, y in ends: S.disc(x / mm, -y / mm, r, on, .3)
            elif k == "f": fill(a.quads(tf), on, *ends[0])
        ground.paste(BOARD if L.drill and many else COL.get(cu(L.base)) or "#99AAAA", mask=S.im)
    S.im = ground; return done(ground)


def pad(C, n, x, y, w, h, r, kind):
    """A pad's copper as polygons on the board."""
    put = lambda q: [(x + dx, y + dy) for dx, dy in (C.rot(a, b, r) for a, b in q)]
    if kind == "custom":
        a = ((C.kid(C.kid(n, "options") or [], "anchor")) or [0, "rect"])[1]; out = pad(C, n, x, y, w, h, r, a if a != "custom" else "rect")
        for g in C.kid(n, "primitives") or []:
            s = shape(C, g) if isinstance(g, list) else None
            if s and len(s[0]) > 2: out.append(put(s[0]))
        return out
    q = min(w, h) / 2 if kind in ("circle", "oval") else min(w, h) * C.num((C.kid(n, "roundrect_rratio") or [0, .25])[1]) if kind == "roundrect" else 0
    a, b = w / 2 - q, h / 2 - q
    if q <= 0: return [put([(-a, -b), (a, -b), (a, b), (-a, b)])]
    return [put([(cx * a + q * math.cos(math.radians(t0 + t)), cy * b + q * math.sin(math.radians(t0 + t))) for cx, cy, t0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for t in (0, 30, 60, 90)])]


WIRE, BUS, BODY, FILL, FIELD, HIER, NC = "#009600", "#000084", "#840000", "#FFFFC2", "#006464", "#725600", "#000084"


def sheet(f):
    """A schematic sheet in KiCad's own light colours, cropped to what is on it. Words too small to read are bars."""
    C = beside("cad"); root = C.sexpr(f.read_text(errors="replace")); libs = {s[1]: s for s in C.kids(C.kid(root, "lib_symbols") or [], "symbol") if len(s) > 1}
    fills, lines, dots, words, pts_all = [], [], [], [], []
    def draw(s, xf, col, ground=None):
        pts, w, full, closed = s; q = [xf(*p) for p in pts]; pts_all.extend(q)
        if full and ground: fills.append((q, ground))
        lines.append((q + q[:1] if closed else q, w or .15, col))
    same = lambda x, y: (x, y)
    def word(t, at, eff, col, xf=None, shift=0):
        ft = C.kid(C.kid(eff or [], "font") or [], "size"); size = C.num(ft[1]) if ft else 1.27; j = C.kid(eff or [], "justify") or []
        t = str(t).replace("\\n", "\n").split("\n")[0][:80]
        if t and t != "~": words.append((t, at, size, "left" if "left" in j else "right" if "right" in j else "mid", col, shift))
    for w in C.kids(root, "wire") + C.kids(root, "bus") + C.kids(root, "bus_entry"):
        if w[0] == "bus_entry": x, y, _ = C.xy(w); sz = C.kid(w, "size") or [0, 0, 0]; q = [(x, y), (x + C.num(sz[1]), y + C.num(sz[2]))]
        else: q = [(C.num(p[1]), C.num(p[2])) for p in C.kids(C.kid(w, "pts") or [], "xy")]
        pts_all += q; lines.append((q, .15 if w[0] != "bus" else .4, WIRE if w[0] == "wire" else BUS))
    for g in root:
        if isinstance(g, list) and g and g[0] in ("polyline", "rectangle", "circle", "arc", "bezier"):
            s = shape(C, g)
            if s: draw(s, same, "#5050A0")
    for j in C.kids(root, "junction"): dots.append(C.xy(j)[:2])
    for n in C.kids(root, "no_connect"):
        x, y, _ = C.xy(n); lines += [([(x - .6, y - .6), (x + .6, y + .6)], .15, NC), ([(x - .6, y + .6), (x + .6, y - .6)], .15, NC)]
    for kind, col in (("label", "#303030"), ("global_label", BODY), ("hierarchical_label", HIER)):
        for L in C.kids(root, kind):
            x, y, r = C.xy(L); pts_all.append((x, y)); n = len(str(L[1])) * .8 + 2.2; dx, dy = {0: (1, 0), 90: (0, -1), 180: (-1, 0), 270: (0, 1)}.get(int(r) % 360, (1, 0))
            words.append((str(L[1])[:80], (x, y, r), 1.27, "left" if r % 360 in (0, 90) else "right", col, 0 if kind == "label" else 1.4))
            pts_all.append((x + dx * n, y + dy * n))
            if kind != "label":
                e = [(x, y), (x + dx * 1.2 - dy * 1, y + dy * 1.2 - dx * 1), (x + dx * n - dy * 1, y + dy * n - dx * 1), (x + dx * n + dy * 1, y + dy * n + dx * 1), (x + dx * 1.2 + dy * 1, y + dy * 1.2 + dx * 1)]
                lines.append((e + e[:1], .15, col))
    for sh in C.kids(root, "sheet"):
        x, y, _ = C.xy(sh); sz = C.kid(sh, "size") or [0, 0, 0]; draw(([(x, y), (x + C.num(sz[1]), y), (x + C.num(sz[1]), y + C.num(sz[2])), (x, y + C.num(sz[2]))], .2, True, True), same, BODY, "#FFFFFF")
        for p in C.kids(sh, "pin"): word(p[1], C.xy(p), C.kid(p, "effects"), HIER)
        for p in C.kids(sh, "property"):
            if len(p) > 2 and p[1] in ("Sheetname", "Sheet name"): word(p[2], C.xy(p), C.kid(p, "effects"), FIELD)
    for s in C.kids(root, "symbol"):
        lib = (C.kid(s, "lib_name") or C.kid(s, "lib_id") or [0, ""])[1]; d = libs.get(lib) or libs.get(lib.split(":")[-1]); unit = int(C.num((C.kid(s, "unit") or [0, 1])[1], 1))
        xf = C._sym_xf(C.xy(s), (C.kid(s, "mirror") or [0, ""])[1])
        for sub in C.kids(d or [], "symbol"):
            m = re.search(r"_(\d+)_(\d+)$", sub[1]); u, style = (int(m[1]), int(m[2])) if m else (0, 1)
            if style > 1 or u not in (0, unit): continue
            for g in sub:
                if not isinstance(g, list) or not g: continue
                if g[0] == "pin":
                    if C.kid(g, "hide") or "hide" in g: continue
                    x, y, a = C.xy(g); ln = C.num((C.kid(g, "length") or [0, 0])[1])
                    if ln: draw(([(x, y), (x + ln * math.cos(math.radians(a)), y + ln * math.sin(math.radians(a)))], .15, False, False), xf, BODY)
                elif g[0] in ("rectangle", "polyline", "circle", "arc", "bezier"):
                    q = shape(C, g)
                    if q: draw(q, xf, BODY, BODY if "outline" in str(C.kid(g, "fill")) else FILL)
        turn = C.xy(s)[2] % 180 == 90
        for p in C.kids(s, "property"):
            e = C.kid(p, "effects") or []; h = C.kid(p, "hide") or C.kid(e, "hide")
            if len(p) < 3 or "hide" in e or h and (len(h) < 2 or h[1] != "no") or p[1] not in ("Reference", "Value"): continue
            x, y, a = C.xy(p); word(p[2], (x, y, 90 if (a % 180 == 90) != turn else 0), e, FIELD)
    for t in C.kids(root, "text"): word(t[1], C.xy(t), C.kid(t, "effects"), "#2A2AA5"); pts_all.append(C.xy(t)[:2])
    if not pts_all: raise Bad("this sheet is empty")
    x0, y0, x1, y1 = C._bbox(pts_all); S = Sheet((x0 - 1, y0 - 1, x1 + 1, y1 + 1), PAPER); d = S.d
    for q, col in fills: S.poly(q, col)
    for q, w, col in lines: S.line(q, w, col, .8)
    for x, y in dots: S.disc(x, y, .5, WIRE, 1.1)
    for t, (x, y, a), size, j, col, shift in words:
        px, py = S.at((x, y)); h = size * S.k; up = a % 180 == 90; big = h >= 6 * S.n; soft = mix(rgb(PAPER), rgb(col), .5)
        fn = ImageFont.load_default(h * 1.25) if big else None; w = d.textlength(t, font=fn) if big else len(t) * h * .8; s = shift * S.k
        lo = s if j == "left" else -w - s if j == "right" else -w / 2
        if big and not up: d.text((px + lo, py), t, font=fn, fill=col, anchor="lm")
        elif not up: d.rectangle((px + lo, py - h * .32, px + lo + w, py + h * .32), fill=soft)
        else: d.rectangle((px - h * .32, py - lo - w, px + h * .32, py - lo), fill=soft)
    return done(S.im)


# ---------- chips ----------
PDK = {(21, 0): "#f9946b", (22, 0): "#bd74bd", (32, 0): "#bf3efb", (31, 0): "#34c590", (30, 0): "#2e9521", (49, 0): "#67392f", (33, 0): "#c86634", (34, 0): "#eddd07", (35, 0): "#f5e7f1", (36, 0): "#ccf338", (38, 0): "#e1d8ca", (42, 0): "#97b91b",
       (40, 0): "#53e2e8", (46, 0): "#80317c", (41, 0): "#e8a0e0", (81, 0): "#3f8fe0", (53, 0): "#e0b050",   # gf180
       (64, 20): "#5a5a30", (65, 20): "#3fa34d", (66, 20): "#d0453a", (66, 44): "#c9c9d6", (67, 20): "#8a6fd1", (67, 44): "#c9c9d6", (68, 20): "#4a86e8", (68, 44): "#c9c9d6", (69, 20): "#d46fd0", (69, 44): "#c9c9d6", (70, 20): "#38bfb0", (70, 44): "#c9c9d6", (71, 20): "#e0a040", (71, 44): "#c9c9d6", (72, 20): "#d8d060"}   # sky130
ANY = ["#4a86e8", "#e0704a", "#3fb56b", "#d46fd0", "#e0c040", "#38bfc8", "#a78bfa", "#e05070", "#9acd50", "#c98a50", "#7fa8d8", "#f0a0a0"]


def _real8(b):
    return (-1 if b[0] & 128 else 1) * int.from_bytes(b[1:8], "big") / 2 ** 56 * 16.0 ** ((b[0] & 127) - 64)


def gds_cells(d):
    """{cell: {boxes: {layer: [x0,y0,x1,y1]}, polys: {layer: [points]}, refs: [(cell, x, y, across, down, step, step, mirror, scale, angle)]}} of a GDSII stream."""
    cells, cur, el, i, end = {}, None, None, 0, len(d); u = struct.unpack_from
    while i + 4 <= end:
        n, t = u(">HB", d, i)
        if n < 4: break
        a, b = i + 4, i + n; i = b
        if t == 0x10: el is not None and el.__setitem__("xy", u(">%di" % ((b - a) // 4), d, a))
        elif t == 0x0D: el is not None and el.__setitem__("l", u(">H", d, a)[0])
        elif t in (0x0E, 0x16): el is not None and el.__setitem__("d", u(">H", d, a)[0])
        elif t in (0x08, 0x09, 0x0A, 0x0B, 0x0C, 0x2D): el = {"t": t}
        elif t == 0x0F: el is not None and el.__setitem__("w", abs(u(">i", d, a)[0]))
        elif t == 0x21: el is not None and el.__setitem__("pt", u(">h", d, a)[0])
        elif t == 0x12: el is not None and el.__setitem__("s", bytes(d[a:b]).rstrip(b"\0"))
        elif t == 0x13: el is not None and el.__setitem__("cr", u(">hh", d, a))
        elif t == 0x1A: el is not None and el.__setitem__("mir", d[a] & 128)
        elif t == 0x1B: el is not None and el.__setitem__("mag", _real8(d[a:b]))
        elif t == 0x1C: el is not None and el.__setitem__("ang", _real8(d[a:b]))
        elif t == 0x06: cur = cells[bytes(d[a:b]).rstrip(b"\0")] = {"boxes": collections.defaultdict(list), "polys": collections.defaultdict(list), "refs": []}
        elif t == 0x11 and el is not None and cur is not None:
            e, el = el, None; k, v = e["t"], e.get("xy")
            if not v: continue
            if k == 0x08:
                key = e.get("l", 0), e.get("d", 0)
                if len(v) == 10 and (v[0] == v[2] and v[3] == v[5] and v[4] == v[6] and v[7] == v[1] or v[1] == v[3] and v[2] == v[4] and v[5] == v[7] and v[6] == v[0]):
                    cur["boxes"][key].append((min(v[0], v[4]), min(v[1], v[5]), max(v[0], v[4]), max(v[1], v[5])))
                else: cur["polys"][key].append(v[:-2])
            elif k == 0x09:
                key = e.get("l", 0), e.get("d", 0); h = e.get("w", 0) / 2; last = len(v) // 2 - 2
                for j in range(last + 1):
                    x0, y0, x1, y1 = v[2 * j:2 * j + 4]; L = math.hypot(x1 - x0, y1 - y0) or 1; ux, uy = (x1 - x0) / L * h, (y1 - y0) / L * h
                    s, q = (1 if j or e.get("pt") else 0), (1 if j < last or e.get("pt") else 0); x0 -= ux * s; y0 -= uy * s; x1 += ux * q; y1 += uy * q
                    if not ux or not uy: cur["boxes"][key].append((min(x0, x1) - abs(uy), min(y0, y1) - abs(ux), max(x0, x1) + abs(uy), max(y0, y1) + abs(ux)))
                    else: cur["polys"][key].append((x0 - uy, y0 + ux, x1 - uy, y1 + ux, x1 + uy, y1 - ux, x0 + uy, y0 - ux))
            elif k in (0x0A, 0x0B) and "s" in e:
                c, r = e.get("cr", (1, 1)) if k == 0x0B else (1, 1); c, r = max(1, c), max(1, r)
                st = ((v[2] - v[0]) / c, (v[3] - v[1]) / c, (v[4] - v[0]) / r, (v[5] - v[1]) / r) if k == 0x0B and len(v) >= 6 else (0, 0, 0, 0)
                cur["refs"].append((e["s"], v[0], v[1], c, r, st[:2], st[2:], bool(e.get("mir")), e.get("mag", 1.0), e.get("ang", 0.0)))
    return cells


def oasis_cells(d):
    """The same of an OASIS file, through the reader the viewer has."""
    out = {}
    for c in beside("chipfile").read(d)[1]:
        o = out[c.name] = {"boxes": collections.defaultdict(list), "polys": collections.defaultdict(list), "refs": []}
        for key, shapes in c.shapes.items():
            for p in shapes:
                if isinstance(p[0], list): p = [v for q in (p[0], p[1][::-1]) for at in q for v in at]   # a path: its left side out, its right side back
                if len(p) == 8 and (p[0] == p[2] and p[3] == p[5] and p[4] == p[6] and p[7] == p[1] or p[1] == p[3] and p[2] == p[4] and p[5] == p[7] and p[6] == p[0]): o["boxes"][key].append((min(p[0], p[4]), min(p[1], p[5]), max(p[0], p[4]), max(p[1], p[5])))
                else: o["polys"][key].append(p)
        for n, x, y, nc, nr, ax, ay, bx, by, a, b, c_, e in c.refs: o["refs"].append((n, x, y, nc, nr, (ax, ay), (bx, by), a * e - b * c_ < 0, math.hypot(a, c_), math.degrees(math.atan2(c_, a))))
    return out


def chip(f):
    """Every layer as a mask of its own (boxes counted in as corners of a running sum, so a million cost what ten do), blended bottom to top.
    A cell smaller than a pixel is one box; nothing is laid out flat but the placements."""
    d = f.read_bytes()
    if d[:2] == b"\x1f\x8b":
        import zlib
        z = zlib.decompressobj(31); d = z.decompress(d, 512 << 20)
        if z.unconsumed_tail: raise Bad("this layout unpacks to too much to draw")
    cells = oasis_cells(d) if d.startswith(b"%SEMI-OASIS") else gds_cells(memoryview(d)); del d
    for c in cells.values():
        c["refs"] = [r for r in c["refs"] if r[0] in cells]
        c["boxes"] = {k: np.array(v, float) for k, v in c["boxes"].items()}
    order, state = [], {}   # children before the cells that place them
    for top in cells:
        st = [(top, iter({r[0] for r in cells[top]["refs"]}))] if top not in state else []; state.setdefault(top, 1)
        while st:
            n, it = st[-1]; k = next((x for x in it if x not in state), None)
            if k is None: st.pop(); state[n] = 2; order.append(n)
            else: state[k] = 1; st.append((k, iter({r[0] for r in cells[k]["refs"]})))
    def xf(r):
        a = math.radians(r[9]); c, s = round(math.cos(a), 9) * r[8], round(math.sin(a), 9) * r[8]; m = -1 if r[7] else 1
        return np.array([[c, -s * m], [s, c * m]])   # x' = x·c - y·s·m, y' = x·s + y·c·m
    ext = {}
    for n in order:
        c = cells[n]; bs = [np.array([[b[:, 0].min(), b[:, 1].min(), b[:, 2].max(), b[:, 3].max()]]) for b in c["boxes"].values() if len(b)]
        for ps in c["polys"].values(): bs += [np.array([[min(p[::2]), min(p[1::2]), max(p[::2]), max(p[1::2])]]) for p in ps]
        for r in c["refs"]:
            e = ext.get(r[0])
            if e is None: continue
            q = np.array([[e[0], e[1]], [e[2], e[1]], [e[2], e[3]], [e[0], e[3]]]) @ xf(r).T + (r[1], r[2])
            far = np.array([[a * (r[3] - 1) * r[5][0] + b * (r[4] - 1) * r[6][0], a * (r[3] - 1) * r[5][1] + b * (r[4] - 1) * r[6][1]] for a in (0, 1) for b in (0, 1)])
            q = (q[None] + far[:, None]).reshape(-1, 2); bs.append(np.concatenate([q.min(0), q.max(0)])[None])
        if bs: b = np.concatenate(bs); ext[n] = np.concatenate([b[:, :2].min(0), b[:, 2:].max(0)])
    used = {r[0] for c in cells.values() for r in c["refs"]}; tops = [n for n in cells if n not in used and n in ext] or list(ext)[-1:]
    if not tops: raise Bad("this layout has no shapes")
    top = max(tops, key=lambda n: (ext[n][2] - ext[n][0]) * (ext[n][3] - ext[n][1])); x0, y0, x1, y1 = ext[top]; ss = 2; w, h = W * ss, H * ss; m = 12 * ss
    k = min((w - 2 * m) / max(x1 - x0, 1), (h - 2 * m) / max(y1 - y0, 1)); ox, oy = w / 2 - (x0 + x1) / 2 * k, h / 2 + (y0 + y1) / 2 * k; area = (x1 - x0) * (y1 - y0) * k * k
    sums, masks, frames = {}, {}, set()
    def add(key, b):
        """Boxes in chip units, already placed, into a layer's running sum; each at least a pixel."""
        X0, X1 = b[:, 0] * k + ox, b[:, 2] * k + ox; Y0, Y1 = oy - b[:, 3] * k, oy - b[:, 1] * k
        big = (X1 - X0) * (Y1 - Y0) > .8 * area
        if big.any():   # a ring round the whole chip is a line, not a fill over everything
            frames.add(key); X0, X1, Y0, Y1 = (v[~big] for v in (X0, X1, Y0, Y1))
        a, c = np.clip(np.round(X0), 0, w - 1).astype(np.int64), np.clip(np.round(Y0), 0, h - 1).astype(np.int64)
        e, g = np.clip(np.maximum(np.round(X1), a + 1), 1, w).astype(np.int64), np.clip(np.maximum(np.round(Y1), c + 1), 1, h).astype(np.int64)
        s = sums.setdefault(key, np.zeros((h + 1) * (w + 1), np.int32)); n = w + 1
        for y, x, v in ((c, a, 1), (c, e, -1), (g, a, -1), (g, e, 1)): s += np.bincount(y * n + x, minlength=len(s)).astype(np.int32) * v
    def main_layer(n, seen=0):
        c = cells[n]
        if c["boxes"]: return max(c["boxes"], key=lambda q: len(c["boxes"][q]))
        if c["polys"]: return next(iter(c["polys"]))
        return next((main_layer(r[0], seen + 1) for r in c["refs"] if r[0] in ext and seen < 20), None)
    place = {top: [(np.eye(2), np.zeros((1, 2)))]}   # cell -> [(turn, where: (n,2))]
    count = 0
    for n in reversed(order):
        if n not in place or n not in ext: continue
        e = ext[n]
        by = collections.defaultdict(list)
        for A, t in place.pop(n): by[A.tobytes()].append(t)
        for A, t in ((np.frombuffer(q).reshape(2, 2), np.concatenate(v)) for q, v in by.items()):
            sc = math.sqrt(abs(np.linalg.det(A))) * k; count += len(t)
            def boxes(b):
                q = np.stack([b[:, [0, 1]] @ A.T, b[:, [2, 3]] @ A.T, b[:, [0, 3]] @ A.T, b[:, [2, 1]] @ A.T]); return np.concatenate([q.min(0), q.max(0)], 1)
            def put(key, b):
                b = boxes(b)
                for i in range(0, len(t), max(1, 400000 // len(b))): v = t[i:i + max(1, 400000 // len(b))]; add(key, (b[None] + np.concatenate([v, v], 1)[:, None]).reshape(-1, 4))
            if max(e[2] - e[0], e[3] - e[1]) * sc < 1.2 or count > 3_000_000 or late():
                key = main_layer(n); key is not None and put(key, e[None]); continue
            for key, b in cells[n]["boxes"].items(): put(key, b)
            for key, ps in cells[n]["polys"].items():
                tiny, rest = [], []
                for p in ps:
                    b = min(p[::2]), min(p[1::2]), max(p[::2]), max(p[1::2]); small = max(b[2] - b[0], b[3] - b[1]) * sc <= 3; (tiny if small else rest).append(b if small else p)
                if tiny: put(key, np.array(tiny, float))
                if rest:
                    if key not in masks: im = Image.new("L", (w, h)); masks[key] = (im, ImageDraw.Draw(im))
                    dr = masks[key][1]
                    for p in rest:
                        q = np.array(p, float).reshape(-1, 2) @ A.T
                        if np.prod(np.ptp(q, 0)) * k * k > .8 * area: frames.add(key); continue
                        for v in t:
                            z = q + v; dr.polygon(np.stack([z[:, 0] * k + ox, oy - z[:, 1] * k], 1).reshape(-1).tolist(), fill=255)
                        if late(): break
            for r in cells[n]["refs"]:
                if r[0] not in ext: continue
                q = np.arange(0, r[3] * r[4], max(1, r[3] * r[4] * len(t) // 3_000_000 + 1)); i, j = q % r[3], q // r[3]   # a grid of more places than the picture has dots is thinned before it is laid out
                g = np.stack([r[1] + i * r[5][0] + j * r[6][0], r[2] + i * r[5][1] + j * r[6][1]], -1).reshape(-1, 2) @ A.T
                place.setdefault(r[0], []).append((A @ xf(r), (g[None] + t[:, None]).reshape(-1, 2)))
    keys = sorted(set(sums) | set(masks)); known = sum(q in PDK for q in keys) >= max(3, len(keys) / 4); rk = list(PDK); out = np.zeros((h, w, 3), np.float32)
    if known: keys = sorted((q for q in keys if q in PDK), key=rk.index)   # the drawn layers; the marks and labels beside them say nothing at this size
    for i, q in enumerate(keys):
        on = np.zeros((h, w), bool)
        if q in sums: on = np.cumsum(np.cumsum(sums[q].reshape(h + 1, w + 1), 0), 1)[:h, :w] > 0
        if q in masks: on |= np.asarray(masks[q][0]) > 0
        out[on] = out[on] * .45 + np.array(rgb(PDK[q] if known else ANY[i % len(ANY)]), np.float32) * .55
    im = Image.fromarray(np.clip(out * 1.15, 0, 255).astype(np.uint8))
    if frames: ImageDraw.Draw(im).rectangle((x0 * k + ox, oy - y1 * k, x1 * k + ox, oy - y0 * k), outline="#5a6068", width=ss)
    return done(im)


# ---------- 3D ----------
def mesh(f):
    """(corners (n,3,3) with Y up, colours (n,3) as the GLB has them) of a GLB, STL, 3MF or OBJ."""
    ext = f.suffix.lower(); grey = (.58, .6, .64)
    if ext == ".stl":
        b = f.read_bytes(); n = struct.unpack_from("<I", b, 80)[0] if len(b) >= 84 else 0
        if n and 84 + 50 * n == len(b): t = np.frombuffer(b, np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), n, 84)["v"]
        else: t = np.array(re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", b), dtype="S24").astype(np.float32); t = t[:len(t) // 3 * 3].reshape(-1, 3, 3)
        if not len(t): raise Bad("no triangles in this STL")
        return np.stack([t[..., 0], t[..., 2], -t[..., 1]], -1), np.broadcast_to(np.array(grey, np.float32), (len(t), 3))
    T, K = [], []
    if ext != ".glb":
        for _, p, groups in beside("mesh2glb").read(f):
            p = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1).astype(np.float32)
            for c, t in groups: T.append(p[t]); K.append(np.broadcast_to(np.array(c, np.float32), (len(t), 3)))
        return np.concatenate(T), np.concatenate(K)
    G = beside("glbmerge"); j, b = G.load(f); mats = [m.get("pbrMetallicRoughness", {}).get("baseColorFactor", [1, 1, 1, 1]) for m in j.get("materials", [])]; total = 0
    def local(n):
        if "matrix" in n: return np.array(n["matrix"], float).reshape(4, 4).T
        m = np.eye(4); x, y, z, w = n.get("rotation", (0, 0, 0, 1))
        m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * n.get("scale", (1, 1, 1))
        m[:3, 3] = n.get("translation", (0, 0, 0)); return m
    sc = j.get("scenes") or [{"nodes": range(len(j.get("nodes", [])))}]; todo = [(i, np.eye(4), 0) for i in sc[j.get("scene", 0)].get("nodes", [])]; kept = {}
    while todo:
        i, m, deep = todo.pop(); n = j["nodes"][i]; m = m @ local(n)
        if deep < 64: todo += [(c, m, deep + 1) for c in n.get("children", [])]
        for p in j["meshes"][n["mesh"]]["primitives"] if "mesh" in n else []:
            c = mats[p["material"]] if "material" in p else [1, 1, 1, 1]
            if p.get("mode", 4) != 4 or len(c) > 3 and c[3] < .35: continue
            ai = p["attributes"]["POSITION"], p.get("indices")
            if ai not in kept: v = G.read(j, b, ai[0]).astype(np.float32); kept[ai] = v, G.read(j, b, ai[1]).astype(np.int64) if ai[1] is not None else np.arange(len(v))
            v, ix = kept[ai]; total += len(ix) // 3
            if total > 8_000_000: raise Bad("this model has too many triangles to draw small")
            v = v @ m[:3, :3].T.astype(np.float32) + m[:3, 3].astype(np.float32); T.append(v[ix[:len(ix) // 3 * 3]].reshape(-1, 3, 3)); K.append(np.broadcast_to(np.array(c[:3], np.float32), (len(ix) // 3, 3)))
    if not T: raise Bad("this model has no surfaces")
    return np.concatenate(T), np.concatenate(K)


def model(f):
    """The model as the 3D viewer first shows it: its corner view, its light ground, a dark line where a face turns or ends."""
    try: t, col = mesh(f)
    except ValueError as e:
        if f.suffix.lower() != ".3mf": raise
        z = zipfile.ZipFile(f)   # a sliced print has no mesh but brings the slicer's own picture of the plate
        n = next((n for n in z.namelist() if re.fullmatch(r"Metadata/(plate_1|thumbnail)\.png", n) and z.getinfo(n).file_size < 16 << 20), None)
        if not n: raise Bad(str(e)) from None
        return picture(io.BytesIO(z.read(n)), "#E9EBEE")
    ok = np.isfinite(t).all((1, 2)); t, col = t[ok], col[ok]
    if not len(t): raise Bad("this model has no surfaces")
    ss = 2; w, h = W * ss, H * ss; lo, hi = t.min((0, 1)), t.max((0, 1)); R = float(np.linalg.norm(hi - lo)) / 2 or 1; t = (t - (lo + hi) / 2) / R
    d = np.array([-.55, .75, .95]); d /= np.linalg.norm(d); r = np.cross([0, 1, 0], d); r /= np.linalg.norm(r); eye = d * 3.6   # model3d.js's HOME and its narrow lens
    B = np.stack([r, np.cross(d, r), -d], 1).astype(np.float32); q = (t - eye.astype(np.float32)) @ B; iz = 1 / q[..., 2]; X, Y = q[..., 0] * iz, -q[..., 1] * iz
    a, b, c, e = X.min(), X.max(), Y.min(), Y.max(); m = 22 * ss; k = min((w - 2 * m) / max(b - a, 1e-9), (h - 2 * m) / max(e - c, 1e-9)); X = (X - (a + b) / 2) * k + w / 2; Y = (Y - (c + e) / 2) * k + h / 2
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); l = np.linalg.norm(n, axis=1); n /= np.where(l > 0, l, 1)[:, None]; n[((eye - t[:, 0]) * n).sum(1) < 0] *= -1
    i0, i1 = float(iz.min()), float(iz.max()); zb = np.full(w * h, np.iinfo(np.uint64).max, np.uint64)
    A = (X[:, 1] - X[:, 0]) * (Y[:, 2] - Y[:, 0]) - (X[:, 2] - X[:, 0]) * (Y[:, 1] - Y[:, 0])
    top = np.clip(np.ceil(Y.min(1) - .5), 0, h).astype(np.int64); rows = np.clip(np.floor(Y.max(1) - .5), -1, h - 1).astype(np.int64) - top + 1; rows[(np.abs(A) < 1e-9) | (rows < 0)] = 0
    each = lambda n: np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)   # 0..n-1 for each n, end to end
    def fill(T):
        """The triangles T row by row: where each row enters and leaves one, then its pixels. The nearest is kept: depth in the high half of a key, the triangle in the low half."""
        i = np.repeat(T, rows[T]); py = top[i] + each(rows[T]); lo, hi = np.zeros(len(i)), np.full(len(i), float(w)); z0, zx = np.zeros(len(i)), np.zeros(len(i))
        for a, b, c in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):   # a corner's share of a point: 1 there, 0 on the far side, along the row s0 + sx * x
            D = A[i].astype(float); sx = (Y[i, b] - Y[i, c]) / D; s0 = (X[i, b].astype(float) * Y[i, c] - X[i, c].astype(float) * Y[i, b]) / D + (X[i, c] - X[i, b]) / D * (py + .5)
            z0 += s0 * iz[i, a]; zx += sx * iz[i, a]; flat = np.abs(sx) < 1e-12; x = -(s0 + 1e-4) / np.where(flat, 1, sx)
            lo = np.where(~flat & (sx > 0), np.maximum(lo, x), lo); hi = np.where(flat, np.where(s0 < -1e-4, -1, hi), np.where(sx < 0, np.minimum(hi, x), hi))
        x0 = np.ceil(lo - .5).astype(np.int64); n = np.maximum(np.minimum(np.floor(hi - .5).astype(np.int64), w - 1) - x0 + 1, 0); ends = np.cumsum(n); at = 0
        while at < len(n):   # a few million pixels at a time
            to = max(at + 1, int(np.searchsorted(ends, (ends[at - 1] if at else 0) + 2_000_000, "right"))); m = n[at:to]; r = np.repeat(np.arange(at, to), m); px = x0[r] + each(m); at = to
            z = np.clip((i1 - z0[r] - zx[r] * (px + .5)) / ((i1 - i0) or 1), 0, 1); np.minimum.at(zb, py[r] * w + px, ((z * 0xFFFFFFF0).astype(np.uint64) << np.uint64(32)) | i[r].astype(np.uint64))
            if late(): return
    T = np.nonzero(rows)[0]; ends = np.cumsum(rows[T]); at = 0
    while at < len(T) and not late(): to = max(at + 1, int(np.searchsorted(ends, (ends[at - 1] if at else 0) + 500_000, "right"))); fill(T[at:to]); at = to
    zb = zb.reshape(h, w); on = zb != np.iinfo(np.uint64).max; ids = (zb & np.uint64(0xFFFFFFFF)).astype(np.int64); ids[~on] = 0
    N = n[ids]; N[~on] = 0; z = 1 / (i1 - (zb >> np.uint64(32)).astype(np.float64) / 0xFFFFFFF0 * (i1 - i0)); z[~on] = 9
    sun = np.array([1, 2, 1.5]) / np.linalg.norm([1, 2, 1.5]); lit = .42 + .16 * N[..., 1] + .62 * np.clip(N @ sun, 0, None); lin = np.clip(col[ids] * lit[..., None], 0, 1); im = np.where(lin <= .0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-9) ** (1 / 2.4) - .055) * 255
    line = np.zeros((h, w), bool)
    for ax in (0, 1):
        s = lambda a, i, j: a[i:j] if ax == 0 else a[:, i:j]
        turn = ((s(N, 1, None) * s(N, None, -1)).sum(-1) < .8) & s(on, 1, None) & s(on, None, -1); s(line, None, -1)[turn] = True
        bend = np.abs(s(z, None, -2) - 2 * s(z, 1, -1) + s(z, 2, None)) > .03; s(line, 1, -1)[bend] = True
    im[line & on] *= .5
    yy, xx = np.mgrid[0:h, 0:w]; g = np.clip(np.hypot((xx - w / 2) / (w * .62), (yy - h * .42) / (h * .8)), 0, 1)[..., None]; c0, c1, c2 = (np.array(rgb(x), float) for x in ("#f4f5f7", "#d9dce1", "#c9cdd3"))
    ground = np.where(g < .7, c0 + (c1 - c0) * g / .7, c1 + (c2 - c1) * (g - .7) / .3); im[~on] = ground[~on]
    return done(Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)))


# ---------- data ----------
LINES = ["#2A6FDB", "#E07B1F", "#1F9D74", "#A44BB5"]


def curves(x, ys, logx=False, one=False):
    """The first few series as lines on white, between faint rules. One scale when their sizes are alike (or one is asked for), else each its own."""
    x = np.asarray(x, float); ys = [np.asarray(y, float) for y in ys]; ys = [y for y in ys if np.isfinite(y).sum() > 1]; vary = [y for y in ys if np.nanmax(np.where(np.isfinite(y), y, np.nan)) > np.nanmin(np.where(np.isfinite(y), y, np.nan))]
    ys = (vary or ys)[:4]
    if not ys: raise Bad("no numbers to draw in this file")
    if logx: x = np.log10(np.where(x > 0, x, np.nan))
    n = 3; im = Image.new("RGB", (W * n, H * n), "#FFFFFF"); d = ImageDraw.Draw(im); L, R, T, B = 22 * n, (W - 22) * n, 26 * n, (H - 26) * n
    for i in range(5): y = T + (B - T) * i / 4; d.line((L, y, R, y), fill="#E9EBEE" if i < 4 else "#C4C8CE", width=n)
    span = [(np.min(y[np.isfinite(y)]), np.max(y[np.isfinite(y)])) for y in ys]; size = [b - a for a, b in span]; lo, hi = min(a for a, _ in span), max(b for _, b in span)
    if one or hi - lo < 6 * max(min(size), 1e-300): span = [(lo, hi)] * len(ys)
    fx = np.isfinite(x)
    if not fx.any(): raise Bad("no numbers to draw in this file")
    a, b = x[fx].min(), x[fx].max(); px = L + (x - a) / ((b - a) or 1) * (R - L)
    for i in reversed(range(len(ys))):
        y = ys[i]; lo, hi = span[i]; py = B - (y - lo) / ((hi - lo) or 1) * (B - T) if hi > lo else np.full(len(y), (T + B) / 2); m = min(len(px), len(py)); q, p = px[:m], py[:m]
        if m > 6000:   # as many columns as the picture has, each with its lowest and highest
            s = np.linspace(0, m, 1501).astype(int)[:-1]; big = np.where(np.isfinite(p), p, -np.inf); small = np.where(np.isfinite(p), p, np.inf); u, v = np.minimum.reduceat(small, s), np.maximum.reduceat(big, s)
            q = np.repeat(q[s], 2); p = np.stack([u, v], 1).reshape(-1)
        ok = np.isfinite(q) & np.isfinite(p); run = []
        for good, X, Y in zip(ok, q, p):
            if good: run.append((float(X), float(Y)))
            elif run: _run(d, run, LINES[i], n); run = []
        _run(d, run, LINES[i], n)
    return done(im)


def _run(d, run, col, n):
    if len(run) > 1: d.line(run, fill=col, width=round(1.9 * n), joint="curve")
    elif run: x, y = run[0]; d.ellipse((x - 2 * n, y - 2 * n, x + 2 * n, y + 2 * n), fill=col)


def _num(s):
    try: return float(s)
    except ValueError: return math.nan


def table(f):
    with f.open("rb") as s: raw = s.read(12 << 20)
    text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig", "replace"); rows = [l for l in text.splitlines()[:200000] if l.strip() and l.lstrip()[0] not in "#%;!"]
    if len(rows) < 2: raise Bad("no rows in this file")
    probe = rows[len(rows) // 2]; sep = max(("\t", ";", ","), key=probe.count); sep = sep if sep in probe else None
    cut = [[c.strip().strip('"') for c in l.split(sep)] for l in rows]; wide = collections.Counter(map(len, cut)).most_common(1)[0][0]
    if sep == ";": cut = [[c.replace(",", ".") for c in r] for r in cut]
    a = np.array([[_num(c) for c in r] for r in cut if len(r) == wide]); a = a[np.isfinite(a).any(1)]
    if len(a) < 2: raise Bad("no numbers to draw in this file")
    good = [a[:, i] for i in range(wide) if np.isfinite(a[:, i]).mean() > .5]
    if not good: raise Bad("no numbers to draw in this file")
    x = good[0]; up = len(good) > 1 and np.isfinite(x).all() and (np.diff(x) >= 0).all() and len(np.unique(x)) > .6 * len(x); nth = up and len(x) <= 24 and (np.diff(x) == 1).mean() > .7   # 1, 2, 3...: a list of cases
    return curves(x, good[1:], (x[0] > 0 and x[-1] / x[0] > 300)) if up and not nth else sweep(good[1:] if up else good)


def sweep(cols):
    """A table with no one thing going up through all of it: runs with settings that repeat, or a list of cases. Row after row those are only zigzags.
    What came out (the last column with about as many values as any) stands over a setting: a line for each time that setting starts again, dots when
    it doesn't go in steps, and a bar for each row of a short list."""
    kinds = [len(np.unique(c[np.isfinite(c)])) for c in cols]; most = max(kinds)
    if most < 2 or len(cols) < 2 and len(cols[0]) > 24: return curves(np.arange(len(cols[0])), cols)
    k = max(i for i, n in enumerate(kinds) if n >= .5 * most); y = cols[k]; fin = y[np.isfinite(y)]
    s = len(y) // 60000 + 1
    def parts(c):   # where the setting starts again
        d = np.diff(c); way = 1 if np.nansum(d > 0) >= np.nansum(d < 0) else -1; return np.flatnonzero(~(d * way > 0)) + 1
    runs = [(i, p) for i, c in enumerate(cols) if i != k and np.isfinite(c).all() and len(c) / (len(p := parts(c)) + 1) >= 3]
    n = 3; im = Image.new("RGB", (W * n, H * n), "#FFFFFF"); d = ImageDraw.Draw(im); L, R, T, B = 22 * n, (W - 22) * n, 26 * n, (H - 26) * n
    for i in range(5): q = T + (B - T) * i / 4; d.line((L, q, R, q), fill="#E9EBEE" if i < 4 else "#C4C8CE", width=n)
    pos = fin[fin > 0]; log = len(pos) > .7 * len(fin) and fin.min() >= 0 and np.percentile(pos, 95) / np.percentile(pos, 5) > 300; f = (lambda v: np.log10(np.where(v > 0, v, np.nan))) if log else (lambda v: v)
    if len(y) <= 24 and not (runs and len(y) > 8):
        v = f(y); lo, hi = (np.nanmin(v) - .3 if log else min(0, np.nanmin(v))), max(np.nanmax(v), 0 if not log else -np.inf); at = lambda q: B - (q - lo) / ((hi - lo) or 1) * (B - T); w = (R - L) / len(v)
        for i, q in enumerate(v):
            if np.isfinite(q): a, b = sorted((at(q), at(lo if log else 0))); d.rectangle((L + w * (i + .18), a, L + w * (i + .82), max(b, a + n)), fill=LINES[0])
        return done(im)
    if runs: i, cut = min(runs, key=lambda r: len(r[1]))
    else: i, cut = max((j for j in range(len(cols)) if j != k), key=lambda j: (kinds[j] <= .5 * most, kinds[j])), []
    x = cols[i]; g = x[np.isfinite(x)]
    if g.min() > 0 and g.max() / g.min() > 300: x = np.log10(np.where(x > 0, x, np.nan))
    v = f(y); a, b, lo, hi = np.nanmin(x), np.nanmax(x), np.nanmin(v), np.nanmax(v); px, py = L + (x - a) / ((b - a) or 1) * (R - L), B - (v - lo) / ((hi - lo) or 1) * (B - T)
    if runs:
        each = np.split(np.arange(len(y)), cut); each = [each[j] for j in np.unique(np.linspace(0, len(each) - 1, min(len(each), 40)).astype(int))]; c0, c1 = np.array([168, 200, 236]), np.array([31, 84, 150])
        for j, r in enumerate(each):
            r = r[np.isfinite(px[r]) & np.isfinite(py[r])]; col = tuple((c0 + (c1 - c0) * (j / max(1, len(each) - 1))).astype(int)); _run(d, [(float(p), float(q)) for p, q in zip(px[r], py[r])], col, n)
    else:
        z = (2.4 if len(y) < 400 else 1.4) * n
        for p, q in zip(px[::s], py[::s]):
            if np.isfinite(p) and np.isfinite(q): d.ellipse((p - z, q - z, p + z, q + z), fill=LINES[0])
    return done(im)


def touchstone(f):
    n = int(f.suffix[2:-1]); fmt = "MA"; nums = []
    for l in f.read_text(errors="replace").splitlines():
        l = l.split("!", 1)[0].strip()
        if l.startswith("#"): fmt = next((w for w in l.upper().split() if w in ("DB", "MA", "RI")), "MA")
        elif l and l[0] != "[":
            v = [_num(x) for x in l.split()]
            if n == 2 and len(v) == 5: break   # a two-port's noise table comes after its S-parameters
            nums += v
    c = 1 + 2 * n * n; a = np.array(nums[:len(nums) // c * c]).reshape(-1, c)
    if len(a) < 2: raise Bad("no numbers to draw in this file")
    p, q = a[:, 1::2], a[:, 2::2]; db = p if fmt == "DB" else 20 * np.log10(np.maximum(np.hypot(p, q) if fmt == "RI" else np.abs(p), 1e-12))
    return curves(a[:, 0], [db[:, i] for i in ([0, 1] if n == 2 else [i * n for i in range(min(n, 4))])], one=True)   # what comes back and what goes through, in dB


def spice(f):
    """An ngspice or LTspice result: the plot with the most points in it."""
    b = f.read_bytes(); wide = b[:4] == b"T\0i\0"; best = None; at = 0; enc = "utf-16-le" if wide else "latin-1"; nl = "\n".encode(enc)
    def line(at):
        e = b.find(nl, at)
        while wide and e >= 0 and (e - at) % 2: e = b.find(nl, e + 1)
        e = len(b) if e < 0 else e; return b[at:e].decode(enc, "replace").strip("\r\n\0 "), e + len(nl)
    while at < len(b):
        h, names, inside = {}, [], False
        while at < len(b):
            l, at = line(at)
            if l in ("Binary:", "Values:"): break
            if inside and l: names.append(l.split()); continue
            k, _, v = l.partition(":"); h[k.strip().lower()] = v.strip(); inside = k.strip().lower() == "variables"
        else: break
        try: nv, np_ = int(h["no. variables"]), int(h["no. points"].split()[0])
        except (KeyError, ValueError, IndexError): break
        cx = "complex" in h.get("flags", "").lower()
        if nv < 1 or np_ < 0 or nv * np_ > 1 << 27: break
        if l == "Binary:":
            if cx: dt = np.dtype("<c16"), nv * 16
            elif wide and "double" not in h.get("flags", "").lower(): dt = np.dtype([("x", "<f8"), ("y", "<f4", (nv - 1,))]), 8 + 4 * (nv - 1)
            else: dt = np.dtype("<f8"), nv * 8
            np_ = min(np_, (len(b) - at) // dt[1]); r = np.frombuffer(b, np.uint8, np_ * dt[1], at); at += np_ * dt[1]
            if dt[0].fields: r = r.view(dt[0]); a = np.concatenate([np.abs(r["x"])[:, None], r["y"]], 1)
            else: a = r.view(dt[0]).reshape(np_, nv)
        else:
            v = []
            while at < len(b) and len(v) < np_ * nv:
                l, at = line(at); w = l.split()
                if w: p = w[-1].split(","); v.append(complex(_num(p[0]), _num(p[1])) if len(p) > 1 else _num(p[0]))
            np_ = len(v) // nv; a = np.array(v[:np_ * nv]).reshape(np_, nv)
        if best is None or len(a) > len(best[0]): best = a, names, cx
    if best is None or len(best[0]) < 2: raise Bad("no curves in this result")
    a, names, cx = best; x = np.real(a[:, 0]); cols = [i for i in range(1, a.shape[1])]; volts = [i for i in cols if i < len(names) and len(names[i]) > 1 and names[i][1].lower().startswith("v")]
    pick = [i for i in volts + [i for i in cols if i not in volts]][:40]; ys = [20 * np.log10(np.maximum(np.abs(a[:, i]), 1e-15)) if cx else np.asarray(a[:, i], float) for i in pick]
    return curves(x, ys, bool(x[0] > 0 and x[-1] / x[0] > 300))


def waves(f):
    """A VCD's first signals that change, one row each: a bit as a step, a number as a band that crosses where it changes."""
    names, ids, t, end, seen, size = [], {}, 0, 0, collections.defaultdict(list), 0
    with f.open(encoding="utf-8", errors="replace") as s:
        head = True
        for l in s:
            size += len(l)
            if size > 24 << 20 or late(): break
            if head:
                w = l.split()
                if len(w) > 4 and w[0] == "$var" and w[3] not in ids: ids[w[3]] = int(w[2]) if w[2].isdigit() else 1; names.append(w[3])
                elif "$enddefinitions" in l: head = False
                continue
            c = l[:1]
            if c == "#": t = int(l[1:].split()[0]) if l[1:].split() and l[1:].split()[0].isdigit() else t; end = max(end, t)
            elif c in "01xXzZ": k = l[1:].strip(); k in ids and seen[k].append((t, c.lower()))
            elif c in "bBrR":
                w = l[1:].split()
                if len(w) == 2 and w[1] in ids: seen[w[1]].append((t, w[0]))
    live = [k for k in names if len(seen[k]) > 1]; calm = [k for k in live if len(seen[k]) < 300]; busy = [k for k in live if len(seen[k]) >= 300]; rows = (busy[:max(1, 8 - len(calm))] + calm)[:8]
    if not rows or not end: raise Bad("nothing changes in this recording")
    n = 3; im = Image.new("RGB", (W * n, H * n), "#FFFFFF"); d = ImageDraw.Draw(im); L, R = 18 * n, (W - 18) * n; step = min(44, (H - 36) / len(rows)) * n; top = (H * n - step * len(rows)) / 2; X = lambda v: L + (R - L) * v / end; lw = round(1.6 * n)
    for i, k in enumerate(rows):
        hi, lo = top + step * i + step * .2, top + step * (i + 1) - step * .2; col = LINES[1 if ids[k] > 1 else 0]; ev = seen[k] + [(end, None)]; d.line((L, lo, R, lo), fill="#EEF0F2", width=n)
        for (a, v), (b, _) in zip(ev, ev[1:]):
            p, q = X(a), X(b)
            if ids[k] > 1 or v not in ("0", "1", "x", "z"):
                c = min(3 * n, (q - p) / 2); d.polygon([(p, (hi + lo) / 2), (p + c, hi), (q - c, hi), (q, (hi + lo) / 2), (q - c, lo), (p + c, lo)], fill="#FDF1E6", outline=col, width=max(1, n - 1))
            elif v in "01": y = hi if v == "1" else lo; d.line((p, y, q, y), fill=col, width=lw); _ is not None and d.line((q, hi, q, lo), fill=col, width=lw)
            else: d.rectangle((p, hi, q, lo), fill="#F3D5D5")
    return done(im)


# ---------- pictures ----------
def picture(f, ground=None):
    Image.MAX_IMAGE_PIXELS = 60_000_000
    im = Image.open(f)
    if im.width * im.height > 120_000_000: raise Bad("this picture is too big to scale down here")
    im.draft("RGB", (W * 2, H * 2)); im.seek(0); im = im.convert("RGBA") if im.mode in ("P", "LA", "PA", "RGBA") or "transparency" in im.info else im.convert("RGB")
    im.thumbnail((W * 2, H * 2), Image.BOX if im.width > W * 8 else Image.LANCZOS)
    if im.mode == "RGBA":
        a = np.asarray(im, np.float32); on = a[a[..., 3] > 128][:, :3]; pale = len(on) and on.mean() > 200; bg = Image.new("RGBA", im.size, ground or ("#20242B" if pale else "#FFFFFF")); im = Image.alpha_composite(bg, im).convert("RGB")
    k = min(W / im.width, H / im.height, 2); im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    c = [im.getpixel((x, y)) for x in (0, im.width - 1) for y in (0, im.height - 1)]; same = max(max(v) - min(v) for v in zip(*c)) < 12   # its own ground goes on to the edge, if it has one
    out = Image.new("RGB", (W, H), c[0] if same else "#FFFFFF"); out.paste(im, ((W - im.width) // 2, (H - im.height) // 2)); return out


def draw(f):
    n = f.name.lower(); e = f.suffix.lower()
    if e == ".kicad_pcb": return board(f)
    if e == ".kicad_sch": return sheet(f)
    if re.search(r"\.(gds|gdsii|gds2|oas)(\.gz)?$", n): return chip(f)
    if e in (".stl", ".glb", ".3mf", ".obj"): return model(f)
    if e == ".csv": return table(f)
    if re.fullmatch(r"\.s[1-9]\d?p", e): return touchstone(f)
    if e == ".raw": return spice(f)
    if e == ".vcd": return waves(f)
    if e in (".png", ".jpg", ".jpeg", ".webp"): return picture(f)
    if e in (".zip", ".gbr", ".gtl", ".gbl", ".gts", ".gbs", ".gto", ".gbo", ".gtp", ".gbp", ".gko", ".gm1", ".drl", ".xln"): return gerbers(f)
    raise Bad("no small picture for this kind of file")


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit("usage: thumbdraw.py IN OUT.webp")
    sys.setrecursionlimit(5000)
    try: draw(Path(sys.argv[1])).save(sys.argv[2], "WEBP", quality=82, method=4)
    except Exception as e:   # whatever a broken file does to a reader, the page shows its icon
        print(f"{e}" if isinstance(e, Bad) else f"{type(e).__name__}: {e}", file=sys.stderr); sys.exit(1)
