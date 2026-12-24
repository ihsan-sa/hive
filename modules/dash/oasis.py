"""OASIS chip layouts (.oas, SEMI P39) read into the cells chipfile.py makes of a GDSII file, so all that follows is the same for both.

read(b, C) with C the chipfile module: (um in one step, [C.Cell]). An OASIS file writes only what differs from the record before it (the
"modal" values) and says a shape once with a list of the places it is repeated at. A repeated cell stays one placement where its places
make a grid; repeated shapes are written out, up to MAX_SHAPES. Properties, layer names and a tool's own records are passed over.
Standard library only; nothing in the file is run."""
import math, struct, zlib

MAGIC = b"%SEMI-OASIS\r\n"
MAX_SHAPES = 4000000
_DIR = ((1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, 1), (-1, -1), (1, -1))
_AT = {"0": (0, 0), "w": (1, 0), "h": (0, 1), "w-h": (1, -1), "h-w": (-1, 1)}
# the trapezoids known by a number, 0 to 25: their corners, x and y
_CT = [[(*_AT[x], *_AT[y]) for x, y in (p.split() for p in t.split(","))] for t in """
0 0, 0 h, w-h h, w 0 | 0 0, 0 h, w h, w-h 0 | 0 0, h h, w h, w 0 | h 0, 0 h, w h, w 0 |
0 0, h h, w-h h, w 0 | h 0, 0 h, w h, w-h 0 | 0 0, h h, w h, w-h 0 | h 0, 0 h, w-h h, w 0 |
0 0, 0 h, w h-w, w 0 | 0 0, 0 h-w, w h, w 0 | 0 0, 0 h, w h, w w | w 0, 0 w, 0 h, w h |
0 0, 0 h, w h-w, w w | w 0, 0 w, 0 h-w, w h | 0 0, 0 h-w, w h, w w | w 0, 0 w, 0 h, w h-w |
0 0, 0 h, h 0 | 0 0, 0 h, h h | 0 0, h h, h 0 | h 0, 0 h, h h |
0 0, h h, w 0 | h 0, 0 h, w h | 0 0, 0 h, w w | w 0, 0 w, w h |
0 0, 0 h, w h, w 0 | 0 0, 0 h, h h, h 0""".split("|")]


def read(b, C):
    if not b.startswith(MAGIC): raise ValueError("this isn't an OASIS layout")
    i, end, outer, room = len(MAGIC), len(b), None, C.MAX_FILE
    names, texts, cells, count = {}, {}, [], 0

    def uint():
        nonlocal i
        v = b[i]; i += 1
        if v < 128: return v
        v &= 127; s = 7
        while True:
            c = b[i]; i += 1; v |= (c & 127) << s; s += 7
            if c < 128: return v
            if s > 63: raise ValueError("the layout is damaged: a number without an end")
    def sint(): v = uint(); return -(v >> 1) if v & 1 else v >> 1
    def real(kind=None):
        nonlocal i
        t = uint() if kind is None else kind
        if t < 2: v = uint()
        elif t < 4: v = 1 / uint()
        elif t < 6: v = uint(); v /= uint()
        elif t == 6: i += 4; return struct.unpack_from("<f", b, i - 4)[0]
        elif t == 7: i += 8; return struct.unpack_from("<d", b, i - 8)[0]
        else: raise ValueError("the layout is damaged: a number of no known kind")
        return -v if t & 1 else v
    def string():
        nonlocal i
        n = uint(); i += n
        if i > end: raise ValueError("the layout is cut short")
        return b[i - n:i].decode("latin-1")
    def gdelta():
        v = uint()
        if v & 1: x = v >> 2; return (-x if v & 2 else x), sint()
        d = _DIR[v >> 1 & 7]; v >>= 4; return d[0] * v, d[1] * v
    def repeat(was):
        """(columns, rows, column step x, y, row step x, y), or a list of places from the first one."""
        t = uint()
        if t == 0:
            if was is None: raise ValueError("the layout is damaged: it repeats what wasn't said")
            return was
        if t == 1: n, m = uint() + 2, uint() + 2; return n, m, uint(), 0, 0, uint()
        if t == 2: return uint() + 2, 1, uint(), 0, 0, 0
        if t == 3: m = uint() + 2; return 1, m, 0, 0, 0, uint()
        if t == 8: n, m = uint() + 2, uint() + 2; return (n, m, *gdelta(), *gdelta())
        if t == 9: n = uint() + 2; return (n, 1, *gdelta(), 0, 0)
        if t not in (4, 5, 6, 7, 10, 11): raise ValueError("the layout is damaged: a repetition of no known kind")
        n = uint() + 1; g = uint() if t in (5, 7, 11) else 1; x = y = 0; out = [(0, 0)]
        for _ in range(n):
            if t < 6: x += uint() * g
            elif t < 8: y += uint() * g
            else: d = gdelta(); x += d[0] * g; y += d[1] * g
            out.append((x, y))
        return out
    def points(closed):
        """A list of corners from (0, 0) on; a closed outline of level and upright sides leaves its last corner out."""
        t, n = uint(), uint(); x = y = 0; out = [(0, 0)]; dx = dy = 0
        if t > 5: raise ValueError("the layout is damaged: a list of points of no known kind")
        for k in range(n):
            if t < 2:
                if k & 1 == t: x += sint()
                else: y += sint()
            elif t < 4: v = uint(); d = _DIR[v & (3 if t == 2 else 7)]; v >>= t; x += d[0] * v; y += d[1] * v
            else:
                d = gdelta()
                if t == 5: d = dx, dy = dx + d[0], dy + d[1]
                x += d[0]; y += d[1]
            out.append((x, y))
        if closed and t < 2: out.append((0, y) if t == 0 else (x, 0))
        return out
    def value():
        nonlocal i
        t = uint()
        if t < 8: real(t)
        elif t in (8, 13, 14, 15): uint()
        elif t == 9: sint()
        elif t < 13: string()
        else: raise ValueError("the layout is damaged: a property of no known kind")

    unit, cur, relative, cellno, textno = .001, None, False, [0], [0]
    px = py = gx = gy = tx = ty = 0; what = rep = None
    layer = dt = w = h = tl = tt = half = radius = trap = said = poly = line = None; e0 = e1 = 0
    def put(outline):
        """The shape at each of its places."""
        nonlocal count
        if cur is None: raise ValueError("the layout is damaged: a shape outside any cell")
        at = places(); count += len(at)
        if count > MAX_SHAPES: raise ValueError("this layout holds over %d million shapes, more than the page draws" % (MAX_SHAPES // 1000000))
        to = cur.shapes.setdefault((layer, dt), []); cur.n += len(at)
        for x, y in at:
            x += gx; y += gy
            if type(outline) is list: to.append(tuple([v for p in outline for v in (p[0] + x, p[1] + y)]))
            else: to.append(tuple([(p[0] + x, p[1] + y) for p in side] for side in outline))
    def places():
        if not again: return ((0, 0),)
        if type(rep) is list: return rep
        n, m, ax, ay, bx, by = rep
        if n * m > MAX_SHAPES: raise ValueError("this layout holds over %d million shapes, more than the page draws" % (MAX_SHAPES // 1000000))
        return [(ax * k + bx * j, ay * k + by * j) for j in range(m) for k in range(n)]

    while True:
        if i >= end:
            if outer is None: raise ValueError("the layout is cut short")
            b, i, end = outer; outer = None; continue
        r = uint()
        if r == 0: continue
        if r == 1:
            string(); steps = real()
            if not steps > 0: raise ValueError("the layout is damaged: its step has no size")
            unit = 1 / steps
            if uint() == 0: [uint() for _ in range(12)]
        elif r == 2: break
        elif r in (3, 4): s = string(); n = uint() if r == 4 else cellno[0]; cellno[0] += 1; names[n] = s
        elif r in (5, 6): s = string(); n = uint() if r == 6 else textno[0]; textno[0] += 1; texts[n] = s
        elif r in (7, 9): string()
        elif r in (8, 10): string(); uint()
        elif r in (11, 12):
            string()
            for _ in (0, 1): t = uint(); [uint() for _ in range((0, 1, 1, 1, 2)[t])]
        elif r in (13, 14):
            cur = C.Cell(uint() if r == 13 else string()); cells.append(cur); relative = False; px = py = gx = gy = tx = ty = 0
            what = rep = layer = dt = w = h = tl = tt = half = radius = trap = said = poly = line = None; e0 = e1 = 0
            if len(cells) > C.MAX_CELLS: raise ValueError("this layout has over %d cells, more than the page draws" % C.MAX_CELLS)
        elif r in (15, 16): relative = r == 16
        elif r in (17, 18):
            f = b[i]; i += 1
            if f & 128: what = uint() if f & 64 else string()
            mag, ang = (real() if f & 4 else 1, real() if f & 2 else 0) if r == 18 else (1, 90 * (f >> 1 & 3))
            if f & 32: v = sint(); px = px + v if relative else v
            if f & 16: v = sint(); py = py + v if relative else v
            if f & 8: rep = repeat(rep)
            if cur is None or what is None: raise ValueError("the layout is damaged: a placement of no cell")
            t = math.radians(ang); c, s = math.cos(t), math.sin(t)
            if ang % 90 == 0: c, s = round(c), round(s)
            m = -1 if f & 1 else 1; turn = mag * c, -mag * s * m, mag * s, mag * c * m
            if not f & 8: cur.refs.append((what, px, py, 1, 1, 0, 0, 0, 0, *turn))
            elif type(rep) is tuple: cur.refs.append((what, px, py, *rep, *turn))
            else:
                count += len(rep)
                if count > MAX_SHAPES: raise ValueError("this layout holds over %d million shapes, more than the page draws" % (MAX_SHAPES // 1000000))
                cur.refs.extend((what, px + x, py + y, 1, 1, 0, 0, 0, 0, *turn) for x, y in rep)
        elif r == 19:
            f = b[i]; i += 1
            if f & 64: said = uint() if f & 32 else string()[:120]
            if f & 1: tl = uint()
            if f & 2: tt = uint()
            if f & 16: v = sint(); tx = tx + v if relative else v
            if f & 8: v = sint(); ty = ty + v if relative else v
            again = f & 4
            if again: rep = repeat(rep)
            if cur is None: raise ValueError("the layout is damaged: a label outside any cell")
            at = places(); count += len(at)
            if count > MAX_SHAPES: raise ValueError("this layout holds over %d million shapes, more than the page draws" % (MAX_SHAPES // 1000000))
            cur.texts.extend((said, tx + x, ty + y, tl, tt) for x, y in at)
        elif 20 <= r <= 27 or r == 33:
            f = b[i]; i += 1
            if r == 33: uint()
            if f & 1: layer = uint()
            if f & 2: dt = uint()
            if r == 20:
                if f & 64: w = uint()
                if f & 32: h = uint()
                if f & 128: h = w
            elif r == 21:
                if f & 32: poly = points(True)
            elif r == 22:
                if f & 64: half = uint()
                if f & 128:
                    s = uint(); a, z = s >> 2 & 3, s & 3
                    if a: e0 = (0, half, None)[a - 1] if a < 3 else sint()
                    if z: e1 = (0, half, None)[z - 1] if z < 3 else sint()
                if f & 32: line = points(False)
            elif r in (23, 24, 25):
                if f & 64: w = uint()
                if f & 32: h = uint()
                da = sint() if r < 25 else 0; db = sint() if r != 24 else 0
            elif r == 26:
                if f & 128: trap = uint()
                if f & 64: w = uint()
                if f & 32: h = uint()
            elif r == 27:
                if f & 32: radius = uint()
            else: string()
            if f & 16: v = sint(); gx = gx + v if relative else v
            if f & 8: v = sint(); gy = gy + v if relative else v
            again = f & 4
            if again: rep = repeat(rep)
            if r == 20: put([(0, 0), (w, 0), (w, h), (0, h)])
            elif r == 21: put(poly)
            elif r == 22:
                p = C.path_outline(line, 2 * half, 4, (e0, e1))
                if p: put(p)
            elif r < 26:
                if f & 128: put([(0, max(da, 0)), (0, h + min(db, 0)), (w, h - max(db, 0)), (w, -min(da, 0))])
                else: put([(max(da, 0), h), (w + min(db, 0), h), (w - max(db, 0), 0), (-min(da, 0), 0)])
            elif r == 26:
                if trap in (16, 17, 18, 19, 25): h = w
                elif trap in (20, 21): w = 2 * h
                elif trap in (22, 23): h = 2 * w
                put([(a * w + c * h, d * w + e * h) for a, c, d, e in _CT[trap]])
            elif r == 27: put([(round(radius * math.cos(k * math.pi / 32)), round(radius * math.sin(k * math.pi / 32))) for k in range(64)])
        elif r == 28:
            f = b[i]; i += 1
            if f & 4: uint() if f & 2 else string()
            if not f & 8: n = f >> 4; [value() for _ in range(uint() if n == 15 else n)]
        elif r == 29: pass
        elif r in (30, 31): uint(); string(); r == 31 and uint()
        elif r == 32: uint(); string()
        elif r == 34:
            if outer is not None or uint() != 0: raise ValueError("the layout is packed in a way this page can't read")
            size, n = uint(), uint(); room -= size
            if room < 0: raise ValueError("this layout is over %d MB unpacked, more than the page draws" % (C.MAX_FILE >> 20))
            if i + n > end: raise ValueError("the layout is cut short")
            try: inner = zlib.decompressobj(-15).decompress(b[i:i + n], size + 1)
            except zlib.error as e: raise ValueError("the layout is damaged: a part of it can't be unpacked") from e
            if len(inner) != size: raise ValueError("the layout is damaged: a part of it has the wrong length")
            outer = b, i + n, end; b, i, end = inner, 0, size
        else: raise ValueError("the layout is damaged: it can't be read to its end")
    if not cells: raise ValueError("this layout holds no cells")
    name = lambda n: names.get(n, "cell %d" % n) if type(n) is int else n
    for c in cells:
        c.name = name(c.name); c.refs = [(name(r[0]), *r[1:]) for r in c.refs]
        c.texts = [(t if type(t) is str else texts.get(t, "")[:120], *r) for t, *r in c.texts]
    return unit, cells
