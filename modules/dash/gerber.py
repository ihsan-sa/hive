"""Gerbers and drill files for the page: a board's fabrication set (a folder, or a .zip), read into layers of shapes in the same packs
chipfile.py makes, and what differs between two sets.

RS-274X with X2's attributes (which net, part and pin a shape belongs to), and Excellon. A file is read, never run: an aperture macro's
sums go through a small reader of its own. The reading runs as a job (cad._job) through this same file with python3 -I. Standard library only.

read_set(files) gives the layers with their shapes in nm, y up. build() writes them as cells: an aperture is a cell with a placement for each
flash; a line is one quad, and a circle at each end; a region is cut into quads. Shapes that rub out what is under them (clear polarity)
come with a step, `z`: even steps draw, odd ones rub out, and a layer is drawn step by step.

The index is chipfile.layout's with more in it: layers[] say what they are for (role, side), geo entries can have z, t (where the tags of
their shapes are) and cap (round-ended lines), places have t too; tags are [net, part, pin, what for]; holes, notes, made, job."""
import array, csv, gc, hashlib, importlib.util, io, itertools, json, math, os, re, shutil, sys, threading, zipfile, zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve()
VERSION = 6
MAX_FILE, MAX_SET, MAX_FILES, MAX_ORDER = 24 * 1024 * 1024, 96 * 1024 * 1024, 120, 100 * 1024 * 1024
MAX_OBJ = 600000                   # shapes in one file, a repeated block counted each time
MM, INCH = 1e6, 25.4e6             # nm
FINE, ROUND = 1000, 500            # nm a chord may stray from its arc: in a line or a region, and in an aperture
SLIP = 2                           # nm two points of one outline may miss each other by
MAX_LIST, MAX_INDEX = 5000, 1 << 20   # files a zip may list, and how long that list may be
NAMES = re.compile(r"\.(g[a-z0-9]{1,4}|gm\d+|gbr|ger|pho|art|drl|xln|exc|ncd|tap|txt|cmp|sol|stc|sts|plc|pls|crc|crs|drd|gbrjob)$", re.I)


class Bad(ValueError): pass


# ---------- which file is which ----------
# role, side, KiCad's name for it; from what the file says itself, else from its name
PROTEL = {"gtl": "F.Cu", "gbl": "B.Cu", "gts": "F.Mask", "gbs": "B.Mask", "gto": "F.Silkscreen", "gbo": "B.Silkscreen", "gtp": "F.Paste", "gbp": "B.Paste", "gko": "Edge.Cuts", "gm1": "Edge.Cuts", "gml": "Edge.Cuts",
          "cmp": "F.Cu", "sol": "B.Cu", "stc": "F.Mask", "sts": "B.Mask", "plc": "F.Silkscreen", "pls": "B.Silkscreen", "crc": "F.Paste", "crs": "B.Paste"}
WORDS = (("Edge.Cuts", r"edge[._ -]?cuts|outline|profile|board[._ -]?shape|dimension"), ("F.Mask", r"(f|front|top)[._ -]?(solder)?[._ -]?mask|mask[._ -]?(top|front)"), ("B.Mask", r"(b|back|bottom|bot)[._ -]?(solder)?[._ -]?mask|mask[._ -]?(bot|back)"),
         ("F.Paste", r"(f|front|top)[._ -]?(solder)?[._ -]?paste|paste[._ -]?(top|front)"), ("B.Paste", r"(b|back|bottom|bot)[._ -]?(solder)?[._ -]?paste|paste[._ -]?(bot|back)"),
         ("F.Silkscreen", r"(f|front|top)[._ -]?(silk|legend|overlay)|(silk|legend|overlay)\w*[._ -]?(top|front)"), ("B.Silkscreen", r"(b|back|bottom|bot)[._ -]?(silk|legend|overlay)|(silk|legend|overlay)\w*[._ -]?(bot|back)"),
         ("F.Cu", r"(^|[^a-z])(f|front|top)[._ -]?(cu|copper|layer)|copper[._ -]?(top|front)"), ("B.Cu", r"(^|[^a-z])(b|back|bottom|bot)[._ -]?(cu|copper|layer)|copper[._ -]?(bot|back)"))
ROLE = {"Cu": "copper", "Mask": "mask", "Paste": "paste", "Silkscreen": "silk", "Cuts": "edge"}
KICAD = re.compile(r"(?:^|[-_ .])(?:([FB]|In\d+)[._](Cu|Mask|Paste|SilkS|Silkscreen)|Edge[._]Cuts)\.\w+$", re.I)


def by_function(said):
    """A layer's name from X2's own words for it ("Copper,L2,Inr"); "" when they name none we know."""
    w = [v.strip() for v in said.split(",")]; k = w[0].lower(); top = any(v.lower() == "top" for v in w); side = "F" if top else "B" if any(v.lower() == "bot" for v in w) else ""
    if k == "copper":
        n = next((int(v[1:]) for v in w if re.fullmatch(r"L\d+", v)), 0)
        return side + ".Cu" if side else "In%d.Cu" % max(1, n - 1)
    if k == "profile": return "Edge.Cuts"
    if k in ("soldermask", "solderpaste", "paste", "legend") and side: return side + {"soldermask": ".Mask", "legend": ".Silkscreen"}.get(k, ".Paste")
    if k in ("plated", "nonplated", "mixedplating"): return "Drill"
    return ""


def by_ending(name):
    """The layer a file's name gives beyond doubt: KiCad's own ending, or an extension that stands for one layer. "" for other names."""
    m = KICAD.search(name)
    if m: return m[1].capitalize() + {"c": ".Cu", "m": ".Mask", "p": ".Paste", "s": ".Silkscreen"}[m[2][0].lower()] if m[1] else "Edge.Cuts"
    return PROTEL.get(name.lower().rpartition(".")[2], "")


def by_name(name):
    low = name.lower(); end = low.rpartition(".")[2]; sure = by_ending(name)
    if sure: return sure
    m = re.fullmatch(r"g(\d+)|gp(\d+)", end) or re.search(r"(?:^|[^a-z])in(?:ner)?[._ -]?(?:layer)?[._ -]?(\d+)(?:[._ -]?cu|[._ -]?copper)?(?=\W|$)", low)
    if m: return "In%d.Cu" % int(next(v for v in m.groups() if v))
    m = re.search(r"(?:^|[^a-z0-9])([fb])[._](crtyd|courtyard|fab|adhes(?:ive)?)(?![a-z])", low)      # as KiCad names the files of its other layers
    if m: return m[1].upper() + {"cr": ".Courtyard", "co": ".Courtyard", "fa": ".Fab", "ad": ".Adhesive"}[m[2][:2]]
    m = re.search(r"(?:^|[-_ .])(margin|user[._](\w+))\.\w+$", name, re.I)
    if m: return "User." + m[2][:1].upper() + m[2][1:] if m[2] else "Margin"
    return next((n for n, r in WORDS if re.search(r, low)), "")


def role(name): return "drill" if name.startswith("Drill") else ROLE.get(name.rpartition(".")[2], "other")
def side(name): return {"F": "top", "B": "bottom"}.get(name.partition(".")[0], "inner" if name.startswith("In") else "")


# ---------- outlines ----------
def arc(x0, y0, x1, y1, cx, cy, ccw, err):
    """Points from the one end to the other along the arc round (cx, cy), the first left out. A full turn when both ends are one place."""
    a0, a1 = math.atan2(y0 - cy, x0 - cx), math.atan2(y1 - cy, x1 - cx); r0, r1 = math.hypot(x0 - cx, y0 - cy), math.hypot(x1 - cx, y1 - cy); d = a1 - a0
    if ccw and d <= 1e-9: d += 2 * math.pi
    if not ccw and d >= -1e-9: d -= 2 * math.pi
    r = max(r0, r1); n = min(720, max(1, math.ceil(abs(d) / (2 * math.acos(max(.5, 1 - err / r)))))) if r > err else 1
    out = [(cx + (r0 + (r1 - r0) * i / n) * math.cos(a0 + d * i / n), cy + (r0 + (r1 - r0) * i / n) * math.sin(a0 + d * i / n)) for i in range(1, n)]
    return out + [(x1, y1)]


def ring(r, x=0, y=0, err=ROUND, n=None, turn=0):
    """A circle's outline, or a regular polygon's when n is given."""
    if n is None: n = min(256, max(12, 4 * math.ceil(math.pi / math.acos(max(.5, 1 - err / r)) / 4))) if r > err else 12
    return [(x + r * math.cos(turn + 2 * math.pi * i / n), y + r * math.sin(turn + 2 * math.pi * i / n)) for i in range(n)]


def area2(loops): return sum(x0 * y1 - x1 * y0 for p in loops for (x0, y0), (x1, y1) in zip(p, p[1:] + p[:1]))


def turned(p, deg):
    if not deg: return p
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    if deg % 90 == 0: c, s = round(c), round(s)
    return [(x * c - y * s, x * s + y * c) for x, y in p]


Y0, X0, Y1, X1, M, W, AFTER, WITH, SINCE, LEFT = range(10)     # a side of an outline, as sweep() keeps it


def sweep(loops):
    """Closed outlines (lists of points) as quads with level tops and bottoms, each as tall as its two sides allow: what is wound round at all
    is inside, so a hole goes round the other way. A flat list, eight numbers a quad. An outline that crosses itself is cut at every height."""
    starts, ends = {}, {}
    for p in loops:
        for (xa, ya), (xb, yb) in zip(p, p[1:] + p[:1]):
            if ya == yb: continue
            e = [ya, xa, yb, xb, 0, 1, 0, None, 0, None] if ya < yb else [yb, xb, ya, xa, 0, -1, 0, None, 0, None]
            e[M] = (e[X1] - e[X0]) / (e[Y1] - e[Y0]); starts.setdefault(e[Y0], []).append(e); ends.setdefault(e[Y1], []).append(e)
    act, out, area = [], [], 0.0

    def close(a, y):
        nonlocal area
        b, y0 = a[WITH], a[SINCE]
        if y > y0:
            p, q, r, s = a[X0] + (y0 - a[Y0]) * a[M], b[X0] + (y0 - b[Y0]) * b[M], b[X0] + (y - b[Y0]) * b[M], a[X0] + (y - a[Y0]) * a[M]
            area += (q - p + r - s) * (y - y0)
            if q - p > .5 or r - s > .5: out.extend((p, y0, q, y0, r, y, s, y))

    def where(x, y, e=None):
        """The place of the first side at x or right of it; of the side e itself when it is given."""
        lo, hi = 0, len(act)
        while lo < hi:
            m = (lo + hi) >> 1; a = act[m]
            if a[X0] + (y - a[Y0]) * a[M] < x - SLIP: lo = m + 1
            else: hi = m
        if e is None: return lo
        for i in range(lo, min(len(act), lo + 40)):
            if act[i] is e: return i
        return next(i for i, a in enumerate(act) if a is e)

    for y in sorted({*starts, *ends}):
        old, new = ends.get(y, ()), starts.get(y, ())
        if len(old) == 1 and len(new) == 1 and old[0][W] == new[0][W] and abs(old[0][X1] - new[0][X0]) <= SLIP:   # one side goes on into the next
            e, n = old[0], new[0]; i = where(e[X1], y, e); act[i] = n; n[AFTER] = e[AFTER]
            if (act[i - 1][AFTER] if i else 0) == 0: close(e, y); n[WITH] = e[WITH]; n[SINCE] = y; n[WITH][LEFT] = n
            elif e[AFTER] == 0: a = e[LEFT]; close(a, y); a[WITH] = n; a[SINCE] = y; n[LEFT] = a
            e[WITH] = e[LEFT] = None; continue
        lo, tail, was = len(act), len(act), []
        for e in old:
            i = where(e[X1], y, e); del act[i]; lo = min(lo, i); tail = min(tail, len(act) - i)
            if e[WITH] is not None: was.append(e)
        for n in sorted(new, key=lambda n: (n[X0], n[M])):
            i = where(n[X0], y)
            while i < len(act):                               # among those that pass through this very place: by where they are further up
                a = act[i]
                if a[X0] + (y - a[Y0]) * a[M] > n[X0] + SLIP: break
                h = min(a[Y1], n[Y1])
                if a[X0] + (h - a[Y0]) * a[M] > n[X0] + (h - n[Y0]) * n[M]: break
                i += 1
            act.insert(i, n); lo = min(lo, i); tail = min(tail, len(act) - i - 1)
        hi = len(act) - tail
        while lo and act[lo - 1][AFTER]: lo -= 1
        wind, i, keep = 0, lo, {}
        while i < len(act) and (i < hi or wind):
            a = act[i]; before = wind; wind += a[W]; a[AFTER] = wind
            if a[WITH] is not None: was.append(a)
            if before == 0: left = a
            elif wind == 0: keep[id(left)] = (left, a)
            i += 1
        for a in was:
            if keep.get(id(a), (0, 0))[1] is a[WITH]: del keep[id(a)]
            else: close(a, y); a[WITH] = None
        for a, b in keep.values(): a[WITH] = b; a[SINCE] = y; b[LEFT] = a
        for e in old: e[WITH] = e[LEFT] = None
    want = abs(area2(loops)); far = sum(abs(x1 - x0) + abs(y1 - y0) for p in loops for (x0, y0), (x1, y1) in zip(p, p[1:] + p[:1]))
    if abs(area - want) <= max(4 * far * SLIP, want * 1e-6): return out
    return beams([(1, loops)]) if sum(map(len, loops)) <= 4000 else out


def beams(prims):
    """The same for outlines that cross, and for pieces laid over each other in turn, each drawing (1) or rubbing out (0): prims is [(draws, loops)]."""
    es = []
    for k, (_, loops) in enumerate(prims):
        for p in loops:
            for (xa, ya), (xb, yb) in zip(p, p[1:] + p[:1]):
                if ya != yb: es.append((ya, xa, yb, xb, 1, k) if ya < yb else (yb, xb, ya, xa, -1, k))
    es.sort(); hs = {v for e in es for v in (e[0], e[2])}
    if len(es) <= 1500:
        for i, a in enumerate(es):
            for b in es[i + 1:]:
                if b[0] >= a[2]: break
                if max(a[1], a[3]) < min(b[1], b[3]) or min(a[1], a[3]) > max(b[1], b[3]): continue
                ma, mb = (a[3] - a[1]) / (a[2] - a[0]), (b[3] - b[1]) / (b[2] - b[0])
                if ma != mb:
                    y = (b[1] - b[0] * mb - a[1] + a[0] * ma) / (ma - mb)
                    if max(a[0], b[0]) < y < min(a[2], b[2]): hs.add(y)
    hs = sorted(hs); out, open_, live, k, sees = [], {}, [], 0, [d for d, _ in prims]
    for lo, hi in zip(hs, hs[1:]):
        if hi - lo < .01: continue
        live = [e for e in live if e[2] > lo]
        while k < len(es) and es[k][0] <= lo: live.append(es[k]); k += 1
        cut = []
        for e in live:
            m = (e[3] - e[1]) / (e[2] - e[0]); a = e[1] + (lo - e[0]) * m; b = e[1] + (hi - e[0]) * m; cut.append(((a + b) / 2, a, b, e[4], e[5], e))
        cut.sort(key=lambda c: c[0]); wind, on, now, start = [0] * len(prims), 0, {}, None
        for c in cut:
            wind[c[4]] += c[3]; is_on = next((sees[i] for i in range(len(prims) - 1, -1, -1) if wind[i]), 0)
            if is_on and not on: start = c
            elif on and not is_on and (c[1] - start[1] > .5 or c[2] - start[2] > .5):
                key = (id(start[5]), id(c[5])); w = open_.pop(key, None); now[key] = (w[0], w[1], w[2], c[2], start[2], hi) if w else (start[1], c[1], lo, c[2], start[2], hi)
            on = is_on
        for a, b, l, c_, d, h in open_.values(): out.extend((a, l, b, l, c_, h, d, h))
        open_ = now
    for a, b, l, c_, d, h in open_.values(): out.extend((a, l, b, l, c_, h, d, h))
    return out


# ---------- apertures ----------
class Sums:
    """A macro's arithmetic: numbers, $1, + - x / and brackets."""
    WORD = re.compile(r"\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|\$\d+|[-+xX*/()])")
    def __init__(self, text, given):
        self.t, i = [], 0; text = text.strip(); self.v = given; self.i = 0
        while i < len(text):
            m = self.WORD.match(text, i)
            if not m: raise Bad("a macro has a wrong sum: %s" % text[:40])
            self.t.append(m[1]); i = m.end()
        if len(self.t) > 400: raise Bad("a macro has a sum that is too long")
    def look(self): return self.t[self.i] if self.i < len(self.t) else ""
    def take(self): self.i += 1; return self.t[self.i - 1] if self.i <= len(self.t) else ""
    def value(self):
        v = self.plus()
        if self.look(): raise Bad("a macro has a wrong sum")
        return v
    def plus(self):
        v = self.times()
        while self.look() in ("+", "-"): v = v + self.times() if self.take() == "+" else v - self.times()
        return v
    def times(self):
        v = self.one()
        while self.look() in ("x", "X", "*", "/"):
            if self.take() == "/":
                d = self.one()
                if not d: raise Bad("a macro divides by nothing")
                v /= d
            else: v *= self.one()
        return v
    def one(self):
        w = self.take()
        if w == "-": return -self.one()
        if w == "+": return self.one()
        if w == "(":
            v = self.plus()
            if self.take() != ")": raise Bad("a macro has an open bracket")
            return v
        if w[:1] == "$": return self.v.get(int(w[1:]), 0.0)
        try: return float(w)
        except ValueError: raise Bad("a macro has a wrong sum") from None


def bar(x0, y0, x1, y1, w):
    l = math.hypot(x1 - x0, y1 - y0) or 1; nx, ny = -(y1 - y0) / l * w / 2, (x1 - x0) / l * w / 2
    return [(x0 + nx, y0 + ny), (x0 - nx, y0 - ny), (x1 - nx, y1 - ny), (x1 + nx, y1 + ny)]


def macro(body, given, k):
    """A macro's pieces, in order: [(draws, loops)], in nm."""
    v, out = {i + 1: a for i, a in enumerate(given)}, []
    for line in body:
        line = line.strip()
        if not line or line[0] == "0": continue
        m = re.match(r"\$(\d+)\s*=(.*)", line, re.S)
        if m: v[int(m[1])] = Sums(m[2], v).value(); continue
        a = [Sums(t, v).value() for t in line.split(",")]; code = int(a[0]); a = a[1:]
        if len(out) > 3000: raise Bad("a macro has too many pieces")
        a += [0.0] * (10 - len(a)); on = 1 if a[0] else 0
        if code == 1: out.append((on, [turned(ring(a[1] * k / 2, a[2] * k, a[3] * k), a[4])] if a[1] > 0 else []))
        elif code in (2, 20): out.append((on, [turned(bar(*(p * k for p in a[2:6]), a[1] * k), a[6])]))
        elif code in (21, 22):
            w, h_, x, y = (p * k for p in a[1:5])
            if code == 21: x -= w / 2; y -= h_ / 2
            out.append((on, [turned([(x, y), (x + w, y), (x + w, y + h_), (x, y + h_)], a[5])]))
        elif code == 4:
            n = int(a[1]); p = a[2:2 + 2 * n + 2]
            if n < 2 or n > 10000 or len(p) < 2 * n: raise Bad("a macro has a broken outline")
            deg = a[2 * n + 4] if len(a) > 2 * n + 4 else 0.0; out.append((on, [turned([(p[i] * k, p[i + 1] * k) for i in range(0, 2 * n, 2)], deg)]))
        elif code == 5: out.append((on, [turned(ring(a[4] * k / 2, a[2] * k, a[3] * k, n=max(3, min(12, int(a[1])))), a[5])]))
        elif code == 7:
            x, y, d, i, g, deg = a[0] * k, a[1] * k, a[2] * k, a[3] * k, a[4] * k, a[5]
            if d > 0: out += [(1, [turned(ring(d / 2, x, y), deg)]), (0, [turned(ring(i / 2, x, y), deg)] if i > 0 else []), (0, [turned(bar(x - d, y, x + d, y, g), deg)]), (0, [turned(bar(x, y - d, x, y + d, g), deg)])]
        elif code == 6:
            x, y, d, t, gap, n = a[0] * k, a[1] * k, a[2] * k, a[3] * k, a[4] * k, int(min(a[5], 50))
            for _ in range(n):
                if d <= 0: break
                i = d - 2 * t; out.append((1, [ring(d / 2, x, y)] + ([ring(i / 2, x, y)[::-1]] if i > 0 else []))); d = i - 2 * gap
            if a[6] > 0: out += [(1, [turned(bar(x - a[7] * k / 2, y, x + a[7] * k / 2, y, a[6] * k), a[8])]), (1, [turned(bar(x, y - a[7] * k / 2, x, y + a[7] * k / 2, a[6] * k), a[8])])]
        else: raise Bad("a macro has a piece of a kind (%d) that isn't in the format" % code)
    return out


def mm(v): return "%g" % round(v / MM, 3)


class Aperture:
    """What a flash prints. width: a line's, when it is drawn with this one; None for a shape no line should be drawn with."""
    __slots__ = ("kind", "size", "name", "prims", "fn", "sig")
    def __init__(self, kind, size, name, prims, fn=""):
        self.kind, self.size, self.name, self.prims, self.fn = kind, size, name, prims, fn
        self.sig = (kind, *(round(s) for s in size)) if kind != "M" else ("M", tuple((d, tuple(tuple((round(x), round(y)) for x, y in p) for p in loops)) for d, loops in prims))

    def quads(self, tf=None):
        prims = self.prims if not tf else [(d, [moved(p, tf) for p in loops]) for d, loops in self.prims]
        if all(d for d, _ in prims):
            out = []
            for _, loops in prims:
                loops = [[(round(x), round(y)) for x, y in p] for p in loops]
                if loops: out += sweep(loops)
            return out
        return beams(prims)

    def loops(self, tf=None):
        """Its outlines, for the frame round it once it is pressed; a macro has them only when it is one piece."""
        return [moved(p, tf) if tf else p for d, loops in self.prims for p in loops[:1]] if len(self.prims) == 1 else []


def moved(p, tf):
    """LM, LR and LS: mirrored, then turned, and its size changed."""
    mir, deg, k = tf; p = [((-x if "X" in mir else x) * k, (-y if "Y" in mir else y) * k) for x, y in p]
    if ("X" in mir) != ("Y" in mir): p = p[::-1]
    return turned(p, deg)


def aperture(kind, a, k, macros):
    """From %ADD10C,0.5*%: the letter and its numbers."""
    holes = lambda i: [ring(a[i] * k / 2)[::-1]] if len(a) > i and a[i] > 0 else []
    if kind in ("C", "R", "O", "P") and (not a or a[0] < 0 or (kind in "RO" and len(a) < 2)): raise Bad("an aperture has no size")
    if kind == "C":
        d = a[0] * k; return Aperture("C", [d] + [v * k for v in a[1:2]], "circle, " + mm(d) + " mm", [(1, [ring(d / 2)] + holes(1))] if d > 0 else [])
    if kind in ("R", "O"):
        w, h_ = a[0] * k, a[1] * k; name = "%s × %s mm" % (mm(w), mm(h_)); hole = holes(2)
        if kind == "R" or w == h_ == 0: return Aperture("R", [w, h_] + [v * k for v in a[2:3]], name, [(1, [[(-w / 2, -h_ / 2), (w / 2, -h_ / 2), (w / 2, h_ / 2), (-w / 2, h_ / 2)]] + hole)])
        r = min(w, h_) / 2; n = len(ring(r)) // 2; e = max(w, h_) / 2 - r; half = [(e + r * math.cos(t), r * math.sin(t)) for t in (math.pi * (i / n - .5) for i in range(n + 1))]
        p = half + [(-x, -y) for x, y in half]; p = p if w >= h_ else turned(p, 90)
        return Aperture("O", [w, h_] + [v * k for v in a[2:3]], name + ", round ends", [(1, [p] + hole)])
    if kind == "P":
        if len(a) < 2: raise Bad("an aperture has no corners")
        n = max(3, min(12, int(a[1]))); return Aperture("P", [a[0] * k, n * MM, (a[2] if len(a) > 2 else 0) * MM] + [v * k for v in a[3:4]], "%d sides, %s mm" % (n, mm(a[0] * k)), [(1, [ring(a[0] * k / 2, n=n, turn=math.radians(a[2] if len(a) > 2 else 0))] + holes(3))])
    if kind not in macros: raise Bad("an aperture uses the macro %s, which isn't in the file" % kind[:40])
    prims = macro(macros[kind], a, k); pts = [q for d, loops in prims if d for p in loops for q in p]
    w, h_ = (max(q[i] for q in pts) - min(q[i] for q in pts) for i in (0, 1)) if pts else (0, 0)
    return Aperture("M", [w, h_], "%s × %s mm" % (mm(w), mm(h_)) + (", round corners" if kind.lower().startswith("roundrect") else ""), prims)


# ---------- RS-274X ----------
# An object: ("f", x, y, aperture, tf, dark, tag), ("s", x0, y0, x1, y1, aperture, tf, dark, tag), ("a", x0, y0, x1, y1, cx, cy, ccw, aperture, tf, dark, tag), ("r", loops, dark, tag)
FAST = re.compile(r"(?:G0?([123]))?(?:X([+-]?\d+))?(?:Y([+-]?\d+))?(?:I([+-]?\d+))?(?:J([+-]?\d+))?(?:D0?([123]))?")
WORD = re.compile(r"([A-Z])([+-]?\d*\.?\d*)")
TOKEN = re.compile(r"%([^%]*)%|([^*%]*)\*")


def text_of(b): return b.decode("utf-8", "replace") if b[:3] != b"\xef\xbb\xbf" else b[3:].decode("utf-8", "replace")
def unescape(s): return re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m[1], 16)), s) if "\\u" in s else s


class Layer:
    def __init__(self, file):
        self.file, self.name, self.objs, self.tf, self.tags, self.at, self.notes, self.neg, self.aps = file, "", [], {}, [("", "", "", "")], {}, [], False, {}
        self.base, self.says, self.drill, self.plated, self.span, self.cut = "", "", False, None, None, False   # base: its layer, when a second file has that name; says: the layer by its own words; cut: it has no end mark
    def tag(self, *t):
        i = self.at.get(t)
        if i is None: i = self.at[t] = len(self.tags); self.tags.append(t)
        return i


def gerber(b, file):
    s = text_of(b).replace("\r", "").replace("\n", ""); L = Layer(file); said = L.tf
    if "%FS" not in s and "%MO" not in s and "%AD" not in s: raise Bad("not a Gerber file")
    k = unit = None; dec, whole, trail, step = 6, 4, False, False; macros, aps = {}, L.aps; L.cut = True
    x = y = 0; mode, quad, region, dark, tf = 1, False, None, True, None; ap = None; ta, to = {}, {}; tag = None; objs, blocks = L.objs, []; loop = None; mir, deg, size = "N", 0.0, 1.0; repeat = None; warned = set(); last = "1"

    def warn(t):
        if t not in warned: warned.add(t); L.notes.append(t)
    def num(t, d=None):
        if "." in t: return float(t) * unit
        n = t.lstrip("+-")
        if trail and len(n) < whole + dec: t += "0" * (whole + dec - len(n))
        return int(t) * k
    def now():
        nonlocal tag
        if tag is None: tag = L.tag(to.get(".N", ""), to.get(".C", "") or to.get(".P", "").split(",")[0], ",".join(to.get(".P", "").split(",")[1:]), (ta.get(".AperFunction", "") if region is not None else ap.fn if ap else ""))
        return tag
    def put(o):
        if len(objs) >= MAX_OBJ: raise Bad("over %s shapes, more than the page draws" % format(MAX_OBJ, ","))
        objs.append(o)
    def replay(block, dx, dy, tf2, dk):
        """A block's shapes again, somewhere else."""
        for o in block: put(shifted(o, dx, dy, tf2, dk))
    def attribute(t):
        nonlocal tag
        kind, rest = t[:2], unescape(t[2:]); name, _, val = rest.partition(","); tag = None
        if kind == "TF": said[name] = val
        elif kind == "TA": ta[name] = val
        elif kind == "TO": to[name] = val
        elif kind == "TD":
            if name: ta.pop(name, None); to.pop(name, None)
            else: ta.clear(); to.clear()

    for m in TOKEN.finditer(s):
        if m[1] is None:
            t = m[2]; q = FAST.fullmatch(t)
            if q: g, xs, ys, is_, js, d = q.groups()
            else:
                t = t.strip(); c = t[:3]
                if c in ("G04", "G4 ") or t[:2] == "G4":
                    at = t.find("#@!")
                    if at >= 0 and t[at + 3:].strip()[:2] in ("TF", "TA", "TO", "TD"): attribute(t[at + 3:].strip())
                    continue
                g = xs = ys = is_ = js = d = None
                for l, v in WORD.findall(t.replace(" ", "")):
                    if l == "G":
                        v = int(v or 0)
                        if v in (1, 2, 3): g = v
                        elif v == 36: region, loop = [], None; tag = None
                        elif v == 37:
                            if region is not None:
                                if loop and len(loop) > 2: region.append(loop)
                                loops = [p[:-1] if len(p) > 1 and p[0] == p[-1] else p for p in region]; loops = [p for p in loops if len(p) > 2]
                                for p in loops: put(("r", [p], dark, now()))      # each outline of a region is filled by itself
                            region = loop = None; tag = None
                        elif v == 74: quad = True
                        elif v == 75: quad = False
                        elif v in (70, 71): unit = INCH if v == 70 else MM; k = unit / 10 ** dec
                        elif v in (90, 91): step = v == 91
                    elif l == "X": xs = v
                    elif l == "Y": ys = v
                    elif l == "I": is_ = v
                    elif l == "J": js = v
                    elif l == "D": d = v
                    elif l == "M" and v in ("02", "2", "00", "0", "30"): d = "end"
                if d == "end": L.cut = False; break
            if g: mode = int(g)
            if d is not None and int(d) >= 10:
                ap = aps.get(int(d)); tag = None
                if ap is None: warn("it uses the aperture D%s, which isn't in the file" % d)
                d = None
            if xs is None and ys is None and d is None: continue
            if k is None: raise Bad("it doesn't say how its numbers are written")
            nx = x if not xs else (num(xs) + (x if step else 0)); ny = y if not ys else (num(ys) + (y if step else 0))
            last = d = d or last; d = int(d)      # a place with no order of its own does what the one before it did
            if d == 2:
                if region is not None:
                    if loop and len(loop) > 2: region.append(loop)
                    loop = [(round(nx), round(ny))]
            elif d == 1:
                pts = None; cx = cy = 0.0
                if mode > 1:
                    i, j = num(is_) if is_ else 0.0, num(js) if js else 0.0; cx, cy = x + i, y + j; ccw = mode == 3
                    if quad: cx, cy = quarter(x, y, nx, ny, abs(i), abs(j), ccw)
                    whole_turn = not quad and round(nx) == round(x) and round(ny) == round(y)
                    straight = (i == j == 0) or (quad and round(nx) == round(x) and round(ny) == round(y))
                if region is not None:
                    if loop is None: loop = [(round(x), round(y))]
                    if mode == 1 or straight: loop.append((round(nx), round(ny)))
                    else: loop += [(round(a), round(b_)) for a, b_ in arc(x, y, nx, ny, cx, cy, ccw, FINE)]
                elif ap is not None:
                    if mode == 1 or straight: put(("s", round(x), round(y), round(nx), round(ny), ap, tf, dark, now()))
                    else: put(("a", round(x), round(y), round(nx), round(ny), cx, cy, ccw, ap, tf, dark, now()))
            elif d == 3 and ap is not None:
                if type(ap) is list: replay(ap, round(nx), round(ny), tf, dark)
                else: put(("f", round(nx), round(ny), ap, tf, dark, now()))
            x, y = nx, ny; continue
        parts = m[1].split("*")
        for i, t in enumerate(parts):
            t = t.strip(); c = t[:2]
            if not t: continue
            if c in ("TF", "TA", "TO", "TD"): attribute(t)
            elif c == "FS":
                q = re.search(r"X(\d)(\d)", t); f = re.match(r"FS([LTD]?)([AI]?)", t)
                if not q: raise Bad("it doesn't say how its numbers are written")
                whole, dec = int(q[1]), int(q[2]); trail = f[1] == "T"; step = f[2] == "I"; unit = unit or MM; k = unit / 10 ** dec
            elif c == "MO": unit = INCH if "IN" in t else MM; k = unit / 10 ** dec
            elif c == "AM":
                if len(macros) > 5000: raise Bad("it has too many macros")
                macros[t[2:].strip()] = parts[i + 1:]; break
            elif c == "AD":
                q = re.match(r"ADD0*(\d+)([^,]+)(?:,(.*))?$", t, re.S)
                if not q: raise Bad("the aperture %s is wrong" % t[:40])
                try: a = [float(v) for v in re.split(r"[Xx]", q[3])] if q[3] and q[3].strip() else []
                except ValueError: raise Bad("the aperture %s is wrong" % t[:40]) from None
                if len(aps) > 20000: raise Bad("it has too many apertures")
                aps[int(q[1])] = n = aperture(q[2].strip(), a, unit or MM, macros); n.fn = ta.get(".AperFunction", "")
            elif c == "LP": dark = t[2:3] != "C"
            elif c in ("LM", "LR", "LS"):
                if c == "LM": mir = t[2:]
                elif c == "LR": deg = float(t[2:])
                else: size = float(t[2:])
                tf = None if mir == "N" and not deg and size == 1 else (mir, deg, size)
            elif c == "AB":
                q = re.match(r"ABD0*(\d+)", t)
                if q:
                    if len(blocks) > 8: raise Bad("its blocks are nested too deep")
                    blocks.append((int(q[1]), objs)); objs = []
                elif blocks: n, back = blocks.pop(); aps[n] = objs; objs = back
            elif c == "SR":
                if repeat:
                    (nx_, ny_, dx, dy), back = repeat; mine = objs; objs = back; repeat = None
                    for j in range(ny_):
                        for i_ in range(nx_): replay(mine, round(i_ * dx), round(j * dy), None, True)
                q = re.match(r"SRX(\d+)Y(\d+)I([\d.+-]+)J([\d.+-]+)", t)
                if q and (int(q[1]) > 1 or int(q[2]) > 1): repeat = ((min(int(q[1]), 5000), min(int(q[2]), 5000), float(q[3]) * (unit or MM), float(q[4]) * (unit or MM)), objs); objs = []
            elif c == "IP": L.neg = "NEG" in t
            elif c in ("AS", "MI", "OF", "SF", "IR"):
                if not re.fullmatch(r"ASAXBY|MIA0B0|OFA0?\.?0*B0?\.?0*|SFA1\.?0*B1\.?0*|IR0", t): warn("it uses %s, an old command that is left out here" % c)
    if repeat:
        (nx_, ny_, dx, dy), back = repeat; mine = objs; objs = back
        for j in range(ny_):
            for i_ in range(nx_): replay(mine, round(i_ * dx), round(j * dy), None, True)
    while blocks: _, objs = blocks.pop()
    return L


def quarter(x, y, nx, ny, i, j, ccw):
    """The old single-quadrant arcs: I and J have no sign, so the centre is the one of four that gives the shortest arc and fits both ends."""
    best = None
    for a in (i, -i):
        for b in (j, -j):
            cx, cy = x + a, y + b; miss = abs(math.hypot(x - cx, y - cy) - math.hypot(nx - cx, ny - cy)); d = math.atan2(ny - cy, nx - cx) - math.atan2(y - cy, x - cx); d = d if ccw else -d; d %= 2 * math.pi
            if d > math.pi / 2 + .02: miss += 1e12
            if best is None or miss < best[0]: best = (miss, cx, cy)
    return best[1:]


def joined(a, b):
    """One change of place, turn and size after another: b's, then a's."""
    if not a: return b
    if not b: return a
    mir = "".join(c for c in "XY" if (c in a[0]) != (c in b[0])) or "N"; return (mir, a[1] + (-b[1] if ("X" in a[0]) != ("Y" in a[0]) else b[1]), a[2] * b[2])


def shifted(o, dx, dy, tf, dk):
    pt = (lambda x, y: (x + dx, y + dy)) if not tf else (lambda x, y: (lambda p: (round(p[0]) + dx, round(p[1]) + dy))(moved([(x, y)], tf)[0]))
    if o[0] == "f": return ("f", *pt(o[1], o[2]), o[3], joined(tf, o[4]), o[5] == dk, o[6])
    if o[0] == "s": return ("s", *pt(o[1], o[2]), *pt(o[3], o[4]), o[5], joined(tf, o[6]), o[7] == dk, o[8])
    if o[0] == "a": c = moved([(o[5], o[6])], tf)[0] if tf else (o[5], o[6]); return ("a", *pt(o[1], o[2]), *pt(o[3], o[4]), c[0] + dx, c[1] + dy, o[7] != bool(tf and ("X" in tf[0]) != ("Y" in tf[0])), o[8], joined(tf, o[9]), o[10] == dk, o[11])
    return ("r", [[pt(x, y) for x, y in p] for p in o[1]], o[2] == dk, o[3])


# ---------- Excellon ----------
def excellon(b, file):
    s = text_of(b); L = Layer(file); lines = s.replace("\r", "\n").split("\n")
    if not any(l.strip().upper() in ("M48", "%") or re.match(r"\s*T\d+.*C[\d.]", l) for l in lines[:400]): raise Bad("not a drill file")
    unit, trail, whole, dec = INCH, False, 2, 4; tools, fns = {}, {}; tool = None; head = True; x = y = 0.0; step = False; rout = False; mode = 1; fn = ""; known = False; warned = set(); L.cut = True

    def num(t):
        if "." in t: return float(t) * unit
        n = t.lstrip("+-"); neg = -1 if t[:1] == "-" else 1
        if not n: return 0.0
        if trail and len(n) < whole + dec: n += "0" * (whole + dec - len(n))
        return neg * int(n) / 10 ** dec * unit
    def ap(): return tools.get(tool)
    def put(o):
        if len(L.objs) >= MAX_OBJ: raise Bad("over %s holes, more than the page draws" % format(MAX_OBJ, ","))
        L.objs.append(o)
    for l in lines:
        l = l.strip()
        if not l: continue
        if l[0] == ";":
            m = re.search(r"#@!\s*(T[FA])(\.?\w+),?(.*)", l)
            if m:
                if m[1] == "TF": L.tf[m[2]] = m[3].strip()
                else: fn = m[3].strip()
            m = re.search(r"(?:FILE_)?FORMAT\s*=\s*\{?(\d)[:.](\d)", l)
            if m: whole, dec = int(m[1]), int(m[2]); known = True
            m = re.search(r"TYPE\s*=\s*(NON_)?PLATED", l, re.I)
            if m: fn = "NonPlated" if m[1] else "Plated"
            continue
        u = l.upper().replace(" ", "")
        if u.startswith(("METRIC", "INCH", "M71", "M72")):
            unit = MM if u[0:3] in ("MET", "M71") else INCH
            if not known: whole, dec = (3, 3) if unit == MM else (2, 4)
            if ",LZ" in u: trail = True
            if ",TZ" in u: trail = False
            m = re.search(r",(0+)\.(0+)", u)
            if m: whole, dec = len(m[1]), len(m[2])
            continue
        m = re.match(r"T0*(\d+)(.*)$", u)
        if m and (head or "C" in m[2]):
            c = re.search(r"C(\d*\.?\d+|\d+\.)", m[2])
            if c: d = float(c[1]) * unit; tools[int(m[1])] = a = Aperture("C", [d], "hole, " + mm(d) + " mm", [(1, [ring(d / 2)])] if d > 0 else []); a.fn = fn
            if head: continue
        if u in ("%", "M95"): head = False; continue
        if u == "M48": head = True; continue
        if u[:3] in ("M30", "M00", "M02"): L.cut = False; break
        if head and u[0] not in "XYTG": continue
        if m: tool = int(m[1]) if int(m[1]) else None; rout = False; u = u[u.find("X"):] if "X" in u else ""; head = False
        if not u: continue
        g = re.match(r"G(\d+)", u); gc_ = int(g[1]) if g else None; rest = u[g.end():] if g else u
        if gc_ == 90: step = False; continue
        if gc_ == 91: step = True; continue
        if gc_ in (5, 81): rout = False
        if gc_ == 93: continue
        if gc_ in (0, 1, 2, 3): rout = True; mode = gc_
        if u[0] == "M": continue                # the tool goes down (M15) or up (M16)
        m = re.match(r"R(\d+)(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?$", rest)
        if m and ap():
            dx, dy = num(m[2] or "0"), num(m[3] or "0")
            for _ in range(min(int(m[1]), 100000)): x += dx; y += dy; put(("f", round(x), round(y), ap(), None, True, L.tag("", "", "", ap().fn)))
            continue
        m = re.match(r"(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?(?:G85(?:X([+-]?[\d.]+))?(?:Y([+-]?[\d.]+))?)?(?:A([\d.]+))?(?:I([+-]?[\d.]+))?(?:J([+-]?[\d.]+))?", rest)
        if not m or not m[0]: continue
        nx, ny = (num(m[1]) + (x if step else 0) if m[1] else x), (num(m[2]) + (y if step else 0) if m[2] else y); a = ap()
        if a is None:
            if tool is not None and tool not in warned: warned.add(tool); L.notes.append("it uses the tool T%d, which has no size in the file" % tool)
            x, y = nx, ny; continue
        t = L.tag("", "", "", a.fn)
        if "G85" in rest:
            ex, ey = num(m[3]) if m[3] else nx, num(m[4]) if m[4] else ny; put(("s", round(nx), round(ny), round(ex), round(ey), a, None, True, t)); nx, ny = ex, ey
        elif rout:
            if mode == 0: pass                    # a move with the tool up
            elif mode == 1: put(("s", round(x), round(y), round(nx), round(ny), a, None, True, t))
            else:
                if m[6] or m[7]: cx, cy = x + num(m[6] or "0"), y + num(m[7] or "0")
                else:
                    r = num(m[5] or "0"); d = math.hypot(nx - x, ny - y) or 1; h_ = math.sqrt(max(0, r * r - d * d / 4)) * (1 if mode == 3 else -1); cx, cy = (x + nx) / 2 - (ny - y) / d * h_, (y + ny) / 2 + (nx - x) / d * h_
                put(("a", round(x), round(y), round(nx), round(ny), cx, cy, mode == 3, a, None, True, t))
        else: put(("f", round(nx), round(ny), a, None, True, t))
        x, y = nx, ny
    L.name = "Drill"; return L


# ---------- a set ----------
def listed(z):
    """The files a zip lists. Its list is read whole, so how long it is gets looked at first."""
    with open(z, "rb") as f: end = zipfile._EndRecData(f)
    if end and (end[4] > MAX_LIST or end[5] > MAX_INDEX): raise Bad("%s lists over %s files, more than the page reads" % (Path(z).name[:80], format(MAX_LIST, ",")))
    with zipfile.ZipFile(z) as f: return f.infolist()


def limits(some):
    """Why these files, [(name, size)], are more than the page draws; "" when they aren't. A zip may be as big as a set, as what is in it is counted when it is opened."""
    big = next((n for n, z in some if z > (MAX_SET if n.lower().endswith(".zip") else MAX_FILE)), None)
    if big: return "%s is over %d MB, more than the page draws" % (big[:80], (MAX_SET if big.lower().endswith(".zip") else MAX_FILE) >> 20)
    if len(some) > MAX_FILES: return "this set holds over %d files, more than the page draws" % MAX_FILES
    return "this set is over %d MB, more than the page draws" % (MAX_SET >> 20) if sum(z for _, z in some) > MAX_SET else ""


def files_of(paths, folder=None):
    """[(name, bytes)] of a folder's files, a zip's, or files given one by one. A zip is read up to the bounds, and by its files' own names only;
    folder: of that folder in it alone."""
    out, sizes = [], []
    def take(name, size, read):
        if why := limits(sizes + [(name, size)]): raise Bad(why)        # by what the list says, and then by what came out
        b = read(); sizes.append((name, len(b)))
        if why := limits(sizes): raise Bad(why)
        out.append((name, b))
    for p in map(Path, paths):
        if p.is_dir():
            for f in sorted(p.iterdir()):
                if f.is_file() and not f.is_symlink() and NAMES.search(f.name): take(f.name, f.stat().st_size, f.read_bytes)
        elif zipfile.is_zipfile(p):
            some = listed(p)
            if folder is not None: own = set(of_folder([i.filename for i in some], folder)); some = [i for i in some if i.filename in own]
            with zipfile.ZipFile(p) as z:
                for i in some:
                    name = i.filename.replace("\\", "/").rpartition("/")[2]
                    if name and NAMES.search(name) and not name.startswith(".") and "__MACOSX" not in i.filename:
                        def read(i=i):
                            with z.open(i) as f: return f.read(MAX_FILE + 1)
                        take(name, i.file_size, read)
        else: take(p.name, p.stat().st_size, p.read_bytes)
    return out


ORDER = ("B.Paste", "B.Silkscreen", "B.Mask", "B.Cu", "", "F.Cu", "F.Mask", "F.Silkscreen", "F.Paste", "Drill", "Edge.Cuts")
def place(name):
    """From the bottom of the board up; what is on no side, such as a drawing of it, comes last."""
    if name.startswith("In"): return ORDER.index(""), -int(re.search(r"\d+", name)[0]), name
    base = "Drill" if name.startswith("Drill") else name
    return (ORDER.index(base), 0, name) if base in ORDER else (len(ORDER), 0, name)


def read_set(paths, folder=None):
    """([Layer] from the bottom up, the job file's words, what couldn't be read)."""
    layers, job, bad = [], {}, []
    for name, b in files_of(paths, folder):
        low = name.lower()
        if low.endswith(".gbrjob"):
            try: job = json.loads(text_of(b))
            except (ValueError, RecursionError): bad.append("%s can't be read" % name)
            continue
        text = b[:200000]
        try:
            if b"%FS" in text or b"%MO" in text or b"%AD" in text: L = gerber(b, name)
            elif b"M48" in text or low.endswith((".drl", ".xln", ".exc", ".ncd")): L = excellon(b, name)
            elif by_ending(name): raise Bad("it isn't a Gerber file")
            else: continue                          # a readme, a parts list: not a drawing
        except Bad as e: bad.append("%s can't be read: %s" % (name, e)); continue
        except (ValueError, LookupError, ArithmeticError, TypeError, RecursionError): bad.append("%s can't be read: it is damaged" % name); continue
        layers.append(L)
    said = {f.get("Path"): f.get("FileFunction", "") for f in job.get("FilesAttributes", []) if isinstance(f, dict)} if isinstance(job, dict) else {}
    drills = []
    for L in layers:
        what = L.tf.get(".FileFunction") or said.get(L.file) or ""; L.says = by_function(what)
        if L.name == "Drill" or L.says == "Drill":
            L.name = "Drill"; L.drill = True; k = what.lower(); drills.append(L)
            L.plated = False if k.startswith("nonplated") or (not k and re.search(r"npth|non[-_ ]?plated", L.file.lower())) else None if k.startswith("mixed") or not k else True
            q = re.match(r"\w+,(\d+),(\d+)", what); L.span = (int(q[1]), int(q[2])) if q else None
        else: L.name = L.says or by_name(L.file) or re.sub("^Drill", "drill", L.file.rpartition(".")[0])
    deep = max((L.span[1] for L in drills if L.span), default=0)
    if len(drills) > 1:
        for L in drills: L.name = "Drill" + (" %d-%d" % L.span if L.span and L.span != (1, deep) else "") + (", not plated" if L.plated is False else "")
    seen = Counter()
    for L in layers:
        L.base = L.name; seen[L.name] += 1
        if seen[L.name] > 1: L.name = "%s (%s)" % (L.name, L.file)
    return sorted(layers, key=lambda L: place(L.name)), job if isinstance(job, dict) else {}, bad


def extent(o):
    """The box round one shape."""
    k = o[0]
    if k == "r": xs, ys = [x for p in o[1] for x, _ in p], [y for p in o[1] for _, y in p]; return min(xs), min(ys), max(xs), max(ys)
    if k == "f": w, h_ = reach(o[3], o[4]); return o[1] - w, o[2] - h_, o[1] + w, o[2] + h_
    if k == "s": w, h_ = reach(o[5], o[6]); return min(o[1], o[3]) - w, min(o[2], o[4]) - h_, max(o[1], o[3]) + w, max(o[2], o[4]) + h_
    pts = [(o[1], o[2])] + arc(*o[1:8], FINE); w, h_ = reach(o[8], o[9]); return min(x for x, _ in pts) - w, min(y for _, y in pts) - h_, max(x for x, _ in pts) + w, max(y for _, y in pts) + h_


_REACH = {}
def reach(a, tf):
    """How far an aperture goes from its middle, each way."""
    key = (id(a), tf); r = _REACH.get(key)
    if r is None:
        pts = [q for d, loops in a.prims if d for p in loops for q in (moved(p, tf) if tf else p)]
        r = _REACH[key] = (a, max((abs(x) for x, _ in pts), default=0), max((abs(y) for _, y in pts), default=0))
    return r[1], r[2]


def hull(pts):
    pts = sorted(set(pts))
    if len(pts) < 3: return pts
    def half(ps):
        out = []
        for p in ps:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (p[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0]) <= 0: out.pop()
            out.append(p)
        return out[:-1]
    return half(pts) + half(pts[::-1])


def drawn(o):
    """A line's or a region's own quads and its outline: (flat quads, points). A round-ended straight line has no outline, and its ends are apart."""
    if o[0] == "r": return sweep(o[1]), o[1][0]
    if o[0] == "s":
        x0, y0, x1, y1, a, tf = o[1:7]
        if a.kind == "C": w = a.size[0] * (tf[2] if tf else 1); return [v for q in bar(x0, y0, x1, y1, w) for v in q] if w and (x0, y0) != (x1, y1) else [], None
        pts = [q for d, loops in a.prims if d for p in loops for q in (moved(p, tf) if tf else p)]; p = hull([(round(x + x0), round(y + y0)) for x, y in pts] + [(round(x + x1), round(y + y1)) for x, y in pts])
        return (sweep([p]) if len(p) > 2 else []), p
    x0, y0, x1, y1, cx, cy, ccw, a, tf = o[1:10]; w = (a.size[0] if a.kind in "CP" else min(a.size)) * (tf[2] if tf else 1) / 2; pts = [(x0, y0)] + arc(x0, y0, x1, y1, cx, cy, ccw, FINE); far, near, q = [], [], []
    for x, y in pts:
        d = math.hypot(x - cx, y - cy) or 1; far.append((cx + (x - cx) * (d + w) / d, cy + (y - cy) * (d + w) / d)); i = max(0, d - w); near.append((cx + (x - cx) * i / d, cy + (y - cy) * i / d))
    for i in range(len(pts) - 1): q += [*far[i], *near[i], *near[i + 1], *far[i + 1]]
    return q, far + near[::-1]


def steps(objs, boxes):
    """Each shape's step: the shapes that rub out have odd ones, and each lies over all that came before it in the same place."""
    if all(o[dark_at(o)] for o in objs): return [0] * len(objs)
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes); g = max(MM, (max(b[2] for b in boxes) - x0) / 64, (max(b[3] for b in boxes) - y0) / 64); top, out = {}, []
    for o, b in zip(objs, boxes):
        on = [(i, j) for i in range(int((b[0] - x0) // g), int((b[2] - x0) // g) + 1) for j in range(int((b[1] - y0) // g), int((b[3] - y0) // g) + 1)]
        z = max((top.get(c, -1) for c in on), default=-1); dark = o[dark_at(o)]
        if z < 0 and not dark: out.append(None); continue            # there is nothing there to rub out
        z = max(z, 0); z += (z % 2 == 0) != bool(dark); out.append(z)
        for c in on: top[c] = max(top.get(c, -1), z)
    return out


def dark_at(o): return {"f": 5, "s": 7, "a": 10, "r": 2}[o[0]]
def tool(o): return o[3] if o[0] == "f" else o[5] if o[0] == "s" else o[8] if o[0] == "a" else None


def outline(objs):
    """The board's shape from the lines round it: ([loops], where a gap is or None). The loops turn so that the board is inside and its holes are out."""
    segs, seen, loops = [], set(), []
    for o in objs:
        if o[0] == "r": loops.append(o[1][0])
        elif o[0] in "sa":
            pts = [(o[1], o[2]), (o[3], o[4])] if o[0] == "s" else [(o[1], o[2])] + [(round(x), round(y)) for x, y in arc(*o[1:8], FINE)]; key = (frozenset((pts[0], pts[-1])), pts[len(pts) // 2] if o[0] == "a" else None)
            if key in seen or (o[0] == "s" and pts[0] == pts[1]): continue
            seen.add(key); segs.append(pts)
    near = 20000; at = {}; gap = None; cell = lambda p: (round(p[0] / near), round(p[1] / near))
    for i, p in enumerate(segs):
        for e in (0, -1): at.setdefault(cell(p[e]), []).append((i, e))
    left = set(range(len(segs)))
    for i in range(len(segs)):
        if i not in left: continue
        left.discard(i); loop = list(segs[i])
        while True:
            q = loop[-1]; c = cell(q)
            if len(loop) > 2 and math.dist(q, loop[0]) <= near: loops.append(loop[:-1]); break
            best = min(((math.dist(q, segs[j][e]), j, e) for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j, e in at.get((c[0] + dx, c[1] + dy), ()) if j in left), default=None)
            if not best or best[0] > near: gap = gap or q; break
            left.discard(best[1]); loop += (segs[best[1]] if best[2] == 0 else segs[best[1]][::-1])[1:]
    loops = [p for p in loops if len(p) > 2 and abs(area2([p])) > 1e9]; out = []
    for i, p in enumerate(loops):
        deep = sum(inside(p[0], q) for j, q in enumerate(loops) if j != i); a = area2([p]); out.append(p if (a > 0) == (deep % 2 == 0) else p[::-1])
    return out, gap


def inside(p, loop):
    x, y = p; r = False
    for (x0, y0), (x1, y1) in zip(loop, loop[1:] + loop[:1]):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0): r = not r
    return r


def _chipfile():
    s = importlib.util.spec_from_file_location("chipfile", HERE.with_name("chipfile.py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


def build(paths, out, folder=None):
    """The job: reads a set, writes its packs into the folder out and returns the index."""
    layers, job, bad = read_set(paths, folder); chip = _chipfile(); packs = chip.Packs(out); cells = [{"name": "board", "n": 0, "bbox": None, "geo": []}]; tags, tag_at, root = [["", "", "", ""]], {("", "", "", ""): 0}, []; rows, notes = [], []; whole = None
    if not layers: raise Bad(bad[0] if bad else "there are no Gerbers in here")
    grow = lambda b, c: c if b is None else (min(b[0], c[0]), min(b[1], c[1]), max(b[2], c[2]), max(b[3], c[3])); um = lambda b: b and [round(v / 1000, 3) for v in b]
    edge = next((L for L in layers if L.name == "Edge.Cuts"), None); loops, gap = outline(edge.objs) if edge else ([], None)

    def cell(name, geo, box, n=1, **more): cells.append({"name": name, "n": n, "bbox": um(box), "geo": geo, **more}); return len(cells) - 1
    def shapes(l, z, some, **more):
        """[(flat quads, outline or None, tag)] as one entry of a cell."""
        q, v, s, t = array.array("i"), array.array("i"), array.array("i"), array.array("i")
        for one, pts, tag in some:
            s.extend((len(q) // 8, len(v) // 2)); q.extend(map(round, one)); t.append(tag)
            for x, y in pts or (): v.append(round(x)); v.append(round(y))
        s.extend((len(q) // 8, len(v) // 2)); p, (a, b, c, d) = packs.add(q, v, s, t)
        return {"l": l, "z": z, "p": p, "q": a, "nq": len(q) // 8, "v": b, "nv": len(v) // 2, "s": c, "ns": len(t), "t": d, **more}

    for l, L in enumerate(layers):
        names = []
        for t in L.tags:
            if t not in tag_at: tag_at[t] = len(tags); tags.append(list(t))
            names.append(tag_at[t])
        objs = L.objs; boxes = [extent(o) for o in objs]; box = None
        for b in boxes: box = grow(box, b)
        if L.neg and box:                               # the old way of writing a plane: all copper, and the file rubs out
            b = extent(("r", loops, True, 0)) if loops else box; objs = [("r", [[(b[0], b[1]), (b[2], b[1]), (b[2], b[3]), (b[0], b[3])]], True, 0)] + [(*o[:dark_at(o)], not o[dark_at(o)], *o[dark_at(o) + 1:]) for o in objs]; boxes = [b] + boxes
        by = {}
        for o, z in zip(objs, steps(objs, boxes)):
            if z is not None: by.setdefault(z, []).append(o)
        for z in sorted(by):
            lines, others, regions, flashes, ends, mine = [], [], [], {}, {}, {}
            def of(a, tf, cap=False):
                key = (a.sig, tf, cap); i = mine.get(key)
                if i is None:
                    q = a.quads(tf); p = a.loops(tf); w, h_ = reach(a, tf); i = mine[key] = cell(a.name, [shapes(l, z, [(q, p[0] if p else None, 0)])] if q else [], (-w, -h_, w, h_), **({"cap": 1} if cap else {}))
                return i
            for o in by[z]:
                k = o[0]
                if k == "f" or (k == "s" and o[1:3] == o[3:5]):
                    a, tf, t = (o[3], o[4], o[6]) if k == "f" else (o[5], o[6], o[8]); flashes.setdefault(of(a, tf), []).append((o[1], o[2], names[t])); continue
                q, pts = drawn(o)
                if k == "r": regions.append((q, pts, names[o[3]])); continue
                if not q: continue
                a, tf, t = (o[5], o[6], o[8]) if k == "s" else (o[8], o[9], o[11])
                (lines if pts is None else others).append((q, pts, names[t]))
                if a.kind == "C":
                    c = of(a, tf, True)
                    for e in (o[1:3], o[3:5]): ends.setdefault((c, *e), names[t])
            for (c, x, y), t in ends.items(): flashes.setdefault(c, []).append((x, y, t))
            geo = [shapes(l, z, some, **more) for some, more in ((regions, {"area": 1}), (others, {}), (lines, {"cap": 1})) if some]; b = None
            for o in by[z]: b = grow(b, extent(o)) if len(by) > 1 else box
            i = cell(L.name, geo, b, len(by[z])); root.append(i)
            if flashes:
                w, t, one = array.array("i"), array.array("i"), array.array("i"); one.frombytes(array.array("f", (1, 0, 0, 1)).tobytes())
                for c, some in flashes.items():
                    for x, y, tag in some: w.extend((c, x, y, 1, 1, 0, 0, 0, 0)); w.extend(one); t.append(tag)
                p, (o_, t_) = packs.add(w, t); cells[i]["places"] = {"p": p, "o": o_, "n": len(t), "t": t_}
        r = role(L.name); rows.append({"id": L.name, "name": L.name, "role": r, "side": side(L.name), "kind": r, "n": len(objs), "file": L.file, **({"plated": L.plated} if r == "drill" else {})})
        if box and r != "other": whole = grow(whole, box)
        notes += ["%s: %s" % (L.file, n) for n in L.notes]
    # the board itself, to be drawn under the rest and cut by the drill
    if loops: shape = loops; b = extent(("r", loops, True, 0))
    elif whole: b = whole; shape = [[(b[0], b[1]), (b[2], b[1]), (b[2], b[3]), (b[0], b[3])]]
    else: raise Bad("there is nothing drawn in these files")
    whole = grow(whole, b); root.append(cell("shape", [shapes(len(rows), 0, [(sweep(shape), None, 0)])], b)); rows.append({"id": "board", "name": "board", "role": "board", "side": "", "kind": "board", "n": 0, "file": edge.file if loops else ""})
    w = array.array("i")
    for i in root: w.extend((i, 0, 0, 1, 1, 0, 0, 0, 0)); w.frombytes(array.array("f", (1, 0, 0, 1)).tobytes())
    p, (o_,) = packs.add(w); cells[0]["places"] = {"p": p, "o": o_, "n": len(root)}; cells[0]["bbox"] = um(whole); packs.close()
    made = {L.file: L.tf.get(".CreationDate", "") for L in layers if L.tf.get(".CreationDate")}; spec = job.get("GeneralSpecs"); spec = spec if isinstance(spec, dict) else {}
    return {"v": VERSION, "kind": "gerbers", "name": "", "top": "board", "root": 0, "tops": [0], "bbox": um(whole), "unit": .001, "process": None, "layers": rows, "cells": cells, "texts": [], "packs": packs.all, "tags": tags,
            "size": [round((b[i + 2] - b[i]) / MM, 3) for i in (0, 1)], "holes": holes(layers), "copper": sum(L["role"] == "copper" for L in rows), "made": max(made.values(), default=""), "by": next((v.replace(",", " ") for L in layers if (v := L.tf.get(".GenerationSoftware"))), ""),
            "job": {k: spec[k] for k in ("LayerNumber", "BoardThickness", "Finish") if isinstance(spec.get(k), (int, float, str))}, "unread": bad, "lost": lost(bad), "cut": [L.file for L in layers if L.cut], "notes": missing(layers, job, spec, loops, gap, made, lost(bad)) + bad + notes}


def copper_in(a, L):
    """Whether what the tool a makes is plated: True, False, or None when neither the tool nor its file L says."""
    w = a.fn.lower(); return False if w.startswith("nonplated") else True if w.startswith("plated") else L.plated


def holes(layers):
    """[{d mm, plated, n, slots}], the smallest first."""
    c = Counter()
    for L in layers:
        for o in L.objs if L.drill else ():
            a = tool(o)
            if a: c[(round(a.size[0] / MM, 3), copper_in(a, L), o[0] != "f")] += 1
    out = {}
    for (d, p, slot), n in c.items(): r = out.setdefault((d, p), {"d": d, "plated": p, "n": 0, "slots": 0}); r["n"] += n; r["slots"] += n if slot else 0
    return sorted(out.values(), key=lambda r: (r["d"], r["plated"] is False))


def misnamed(L):
    """The layer a file is named for when it says itself that it is another one, else ""."""
    n = by_ending(L.file); return n if n and L.says and n != L.says else ""


def lost(bad):
    """The files behind read_set's list of what couldn't be read."""
    return [b.partition(" can't be read")[0] for b in bad]


def missing(layers, job, spec, loops, gap, made, unread=()):
    """What a factory would ask about: a file that isn't there, an outline that isn't closed, files made on different days."""
    has = {L.name for L in layers}; out = []; n = sum(role(h) == "copper" for h in has); files = {L.file for L in layers} | set(unread); hid = {by_name(f) for f in unread}   # hid: it is there and can't be read, which is said by itself
    if "Edge.Cuts" not in has: out += [] if "Edge.Cuts" in hid else ["There is no board outline in this set"]
    elif gap: out.append("The board outline is open at %s, %s mm" % (mm(gap[0]), mm(gap[1])))
    elif not loops: out.append("The board outline is empty")
    if not any(h.startswith("Drill") for h in has) and not any(f.lower().endswith((".drl", ".xln", ".exc", ".ncd")) for f in unread): out.append("There is no drill file in this set")
    out += ["There is no %s in this set" % h for h in ("F.Cu", "F.Mask", "B.Mask") if h not in has | hid and not (h == "B.Mask" and n < 2)]
    out += ["%s is named like %s, but it is %s inside" % (L.file, w, L.says) for L in layers if (w := misnamed(L))]
    if isinstance(spec.get("LayerNumber"), int) and n and n + sum(role(h) == "copper" for h in hid - has) != spec["LayerNumber"]: out.append("The job file says %d copper layers, and this set has %d" % (spec["LayerNumber"], n))
    gone = [f["Path"] for f in job.get("FilesAttributes", []) if isinstance(f, dict) and isinstance(f.get("Path"), str) and f["Path"] not in files]
    if gone: out.append("The job file names %s, which isn't in this set" % ", ".join(gone[:3]) if len(gone) == 1 else "The job file names %d files that aren't in this set: %s" % (len(gone), ", ".join(gone[:3])))
    days = {}
    for f, t in made.items(): days.setdefault(t[:10], []).append(f)
    if len(days) > 1:
        new = max(days); old = sorted(f for d, fs in days.items() if d != new for f in fs); out.append("%s older than the rest: %s" % ("This file is" if len(old) == 1 else "%d files are" % len(old), ", ".join(old[:3]) + (" ..." if len(old) > 3 else "")))
    return out


# ---------- what differs between two sets ----------
def key_of(o, dx=0, dy=0):
    """A shape in one form, however the file wrote it."""
    k = o[0]
    if k == "f": return "f", o[1] + dx, o[2] + dy, o[3].sig, o[4], o[5]
    if k == "s":
        a, b = sorted(((o[1] + dx, o[2] + dy), (o[3] + dx, o[4] + dy)))
        return ("f", *a, o[5].sig, o[6], o[7]) if a == b else ("s", a, b, o[5].sig, o[6], o[7])
    if k == "a": a, b = (o[1] + dx, o[2] + dy), (o[3] + dx, o[4] + dy); return "a", *((a, b, o[7]) if a <= b else (b, a, not o[7])), round((o[5] + dx) / 100), round((o[6] + dy) / 100), o[8].sig, o[9], o[10]
    p = [(x + dx, y + dy) for x, y in o[1][0]]; i = p.index(min(p)); p = p[i:] + p[:i]
    if p[1] > p[-1]: p = p[:1] + p[:0:-1]
    return "r", tuple(p), o[2]


TOL = 3000                         # nm: two edges this near each other are the same one, however each file draws them
FINER = 700                        # and this near where both files draw the same kind of shape there (nudged)
ROUNDED = 2000, 1500              # nm: how far writing a file in inches moves the edge of a shape, and a hole's middle or size
def spans(objs, quads, y, box):
    """Where a layer is covered along the height y, as [from, to] pairs in the box."""
    out = []
    for i in objs:
        dark, qs = quads[i]
        for j in range(0, len(qs), 8):
            q = qs[j:j + 8]; ys = q[1::2]
            if min(ys) > y or max(ys) < y: continue
            xs = []
            for a in range(4):
                x0, y0, x1, y1 = q[2 * a], q[2 * a + 1], q[(2 * a + 2) % 8], q[(2 * a + 3) % 8]
                if (y0 <= y) != (y1 <= y): xs.append(x0 + (x1 - x0) * (y - y0) / (y1 - y0))
            if len(xs) < 2: continue
            l, r = max(min(xs), box[0]), min(max(xs), box[2])
            if r <= l: continue
            if dark: hit = [s for s in out if s[0] <= r + 2 and s[1] >= l - 2]; out = [s for s in out if s not in hit] + [[min([l] + [s[0] for s in hit]), max([r] + [s[1] for s in hit])]]
            else: out = [t for s in out for t in ([s] if s[1] <= l or s[0] >= r else [t for t in ([s[0], l], [r, s[1]]) if t[1] > t[0]])]
    return sorted(out)


def apart(a, b):
    """What is in only one of two lists of stretches."""
    es = sorted({v for s in a + b for v in s}); out = []
    for l, r in zip(es, es[1:]):
        m = (l + r) / 2
        if any(s[0] < m < s[1] for s in a) != any(s[0] < m < s[1] for s in b):
            if out and out[-1][1] == l: out[-1][1] = r
            else: out.append([l, r])
    return out


class Grid:
    """Boxes by the squares they lie in, so that those near a place are found without asking all."""
    def __init__(self, step): self.step, self.at, self.wide = step, {}, []
    def cells(self, b): s = self.step; return int(b[0] // s), int(b[1] // s), int(b[2] // s), int(b[3] // s)
    def put(self, b, v):
        x0, y0, x1, y1 = self.cells(b)
        if (x1 - x0 + 1) * (y1 - y0 + 1) > 400: self.wide.append((b, v)); return
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1): self.at.setdefault((x, y), []).append((b, v))
    def near(self, q):
        x0, y0, x1, y1 = self.cells(q); some = {v: b for b, v in self.wide}
        if (x1 - x0 + 1) * (y1 - y0 + 1) > 4 * len(self.at): cs = self.at.values()
        else: cs = [self.at.get((x, y), ()) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
        for c in cs:
            for b, v in c: some[v] = b
        return [v for v, b in some.items() if b[0] <= q[2] and b[2] >= q[0] and b[1] <= q[3] and b[3] >= q[1]]


class Ground:
    """One layer's shapes, to be asked what they cover: the quads of a shape are made when they are first wanted."""
    def __init__(self, objs, dx, dy):
        self.objs, self.d, self.boxes, self.seen, self.quads = objs, (dx, dy), [tuple(v + (dx, dy)[i & 1] for i, v in enumerate(extent(o))) for o in objs], set(), {}; self.shapes, self.cut = Grid(MM), Grid(MM / 2)
        for i, b in enumerate(self.boxes): self.shapes.put(b, i)
    def near(self, box):
        """The quads that touch a box, in the order they are drawn: (shape, which of its quads)."""
        for i in self.shapes.near(box):
            if i in self.seen: continue
            self.seen.add(i); o = self.objs[i]; dx, dy = self.d; dark = o[dark_at(o)]
            if o[0] == "f": x, y = o[1] + dx, o[2] + dy; qs = [v + (x, y)[j & 1] for j, v in enumerate(o[3].quads(o[4]))]
            else:
                qs = [v + (dx, dy)[j & 1] for j, v in enumerate(drawn(o)[0])]; a, tf = (o[5], o[6]) if o[0] == "s" else (o[8], o[9]) if o[0] == "a" else (None, None)
                if a and a.kind == "C":
                    for x, y in (o[1:3], o[3:5]): qs += [v + (x + dx, y + dy)[j & 1] for j, v in enumerate(a.quads(tf))]
            for j in range(0, len(qs), 8): q = qs[j:j + 8]; self.quads[i, j] = (dark, q); self.cut.put((min(q[::2]), min(q[1::2]), max(q[::2]), max(q[1::2])), (i, j))
        return sorted(self.cut.near(box))


def differs(a, b, box, whole, TOL=TOL):
    """Where two layers don't cover the same ground, in the box round one shape or one edge that only one of them has: [box]. whole: one place is
    enough, and the shape's own box is given. The heights just inside and outside its two ends are among those looked at: a long edge that has
    only got longer differs nowhere else."""
    lo, hi, t = box[1], box[3], 2 * TOL + 1; h_ = hi - lo; ys = sorted([lo - t, lo + t, hi - t, hi + t] + ([lo + h_ * f for f in (.137, .262, .389, .507, .641, .763, .871)] if h_ > 4 * TOL else [])); out, run_ = [], None
    around = (box[0] - 4 * TOL, lo - 4 * TOL, box[2] + 4 * TOL, hi + 4 * TOL); na, nb = a.near(around), b.near(around)
    for y in ys:
        d = None
        for v in (y - TOL, y, y + TOL):                  # an edge a little up or down isn't a difference: it has to be there at all three heights
            e = apart(spans(na, a.quads, v, around), spans(nb, b.quads, v, around)); d = e if d is None else [[max(p[0], q[0]), min(p[1], q[1])] for p in d for q in e if min(p[1], q[1]) - max(p[0], q[0]) > 0]
            d = [s for s in d if s[1] - s[0] > 2 * TOL]
            if not d: break
        if not d: run_ = None; continue
        if whole: return [box]
        l, r = d[0][0], d[-1][1]
        if run_: run_[0], run_[2], run_[3] = min(run_[0], l), max(run_[2], r), y
        else: run_ = [l, y, r, y]; out.append(run_)
    return out


def nudged(a, b, box, i):
    """[box] when shape i of a layer, which covers the same ground as the other layer to within TOL, is there in the other one too and yet a hair wider,
    narrower or further along: a line of 0.200 mm that is 0.205 mm now. Two files that draw a thing in two ways (a pad as an area) are only that near."""
    o = a.objs[i]; far = [max(abs(u - v) for u, v in zip(box, b.boxes[j])) for j in b.shapes.near(box) if b.objs[j][0] == o[0] and bool(b.objs[j][dark_at(b.objs[j])]) == bool(o[dark_at(o)])]
    return differs(a, b, box, True, FINER) if far and ROUNDED[0] < min(far) <= 4 * TOL else []


def edges(o, dx, dy):
    """The edges of a region, each as (end, end) whichever way it was drawn."""
    p = [(x + dx, y + dy) for x, y in o[1][0]]; return [(u, v) if u <= v else (v, u) for u, v in zip(p, p[1:] + p[:1])]


CHECKS = 40000                     # places looked at in one layer; what is left over counts as changed
WHAT = {"f": ("pad", "pads"), "s": ("line", "lines"), "a": ("arc", "arcs"), "r": ("filled area", "filled areas")}
class Holes:
    """The drill files of one set that go through the same layers, as one layer: factories get plated and bare holes in one file or in two."""
    base = file = ""; neg = False; drill = True
    def __init__(self, some):
        self.name = "Drill"; self.objs, self.tags, self.of = [], [], []             # of: the file each shape is from
        for L in some:
            n = len(self.tags); self.tags += L.tags; self.of += [L] * len(L.objs)
            for o in L.objs: t = dark_at(o) + 1; self.objs.append((*o[:t], o[t] + n, *o[t + 1:]))
    def at(self, some, plated=None):
        """The name the drawing has for the file these shapes are from, or for one like it."""
        L = next((self.of[i] for i in some), None) or next((L for L in self.of if plated is None or L.plated in (None, plated)), self.of[0] if self.of else None); return L.name if L else ""


def drills(layers, told):
    """{name: Holes}: "Drill" for what goes through the whole board, "Drill 1-2" for what doesn't. All are one unless every file told how deep it goes."""
    some = [L for L in layers if L.drill]; out = {}
    deep = max([sum(role(L.name) == "copper" for L in layers)] + [L.span[1] for L in some if L.span])
    for L in some: out.setdefault("Drill %d-%d" % L.span if told and L.span != (1, deep) else "Drill", []).append(L)
    return {k: H for k, v in out.items() if (H := Holes(v)).objs}


def holes_apart(A, B, dx, dy):
    """Two sets of holes: ([(box, 0 or 1 for whose it is, which shape)] of those only one has, [which of A's] have copper in A and none in B, and the other
    way round). A hole is the same one when its middle and its size are within ROUNDED: a file in inches is rounded. A hole that is in a
    file twice is one hole."""
    lists, rest, cell = ([], []), ([], []), lambda p: (round(p[0] / TOL / 2), round(p[1] / TOL / 2))
    for k, M in enumerate((A, B)):
        x, y = (dx, dy) if k == 0 else (0, 0)
        for i, o in enumerate(M.objs):
            a = tool(o)
            if o[0] in "fs" and a.kind == "C" and o[dark_at(o)]: p = (o[1] + x, o[2] + y); lists[k].append((p, p if o[0] == "f" else (o[3] + x, o[4] + y), a.size[0], copper_in(a, M.of[i]), i))
            else: rest[k].append(i)
    near = lambda p, q: abs(p[0] - q[0]) <= ROUNDED[1] and abs(p[1] - q[1]) <= ROUNDED[1]
    ats = ({}, {})
    for at, some in zip(ats, lists):
        for h in some:
            for p in {h[0], h[1]}: at.setdefault(cell(p), []).append(h)
    def same(h, at): (p, q, d, *_), (x, y) = h, cell(h[0]); return [g for i in (-1, 0, 1) for j in (-1, 0, 1) for g in at.get((x + i, y + j), ()) if abs(g[2] - d) <= ROUNDED[1] and (near(p, g[0]) and near(q, g[1]) or near(p, g[1]) and near(q, g[0]))]
    left, copper, bare = [], [], []
    for k in (0, 1):
        for h in lists[k]:
            hit = same(h, ats[1 - k])
            if not hit: (left if h[0] == h[1] else rest[k]).append((k, h[4]) if h[0] == h[1] else h[4])
            elif k == 0 and h[3] is not None and all(g[3] is not None and g[3] != h[3] for g in hit): (copper if h[3] else bare).append(h[4])
    ga, gb = Ground(A.objs, dx, dy), Ground(B.objs, 0, 0); gs = (ga, gb)       # a slot can be one line in one file and a row of moves in the other: what counts is what they take away
    out = [(gs[k].boxes[i], k, i) for k, i in left]; todo = [(k, i) for k in (0, 1) for i in sorted(rest[k])]
    return out + [(q, k, i) for n, (k, i) in enumerate(todo) for q in (differs(ga, gb, gs[k].boxes[i], True) if n < CHECKS else [gs[k].boxes[i]])], copper, bare


def layer_apart(A, B, dx, dy):
    """What only one of two layers has: [(box, 0 or 1 for whose it is, which shape)]."""
    za, zb = ([0] * len(L.objs) if all(o[dark_at(o)] for o in A.objs) and all(o[dark_at(o)] for o in B.objs) else steps(L.objs, [extent(o) for o in L.objs]) for L in (A, B))      # with shapes that rub out, their order is part of the drawing
    ka, kb = [(key_of(o, dx, dy), z) for o, z in zip(A.objs, za)], [(key_of(o), z) for o, z in zip(B.objs, zb)]; ca, cb = Counter(ka), Counter(kb); gone, new = ca - cb, cb - ca
    if not gone and not new: return [], None
    ga, gb = Ground(A.objs, dx, dy), Ground(B.objs, 0, 0); ia, ib = [i for i, k in enumerate(ka) if k in gone], [i for i, k in enumerate(kb) if k in new]
    late = {k for k, _ in gone} & {k for k, _ in new}; ra, rb = ({i for i in x if ks[i][0] in late} for x, ks in ((ia, ka), (ib, kb)))      # in both, but drawn before what it lay over: nothing about it is new, so all of it is looked at, with what rubs it out
    for r, G_ in ((ra, ga), (rb, gb)): r |= {j for i in r for j in G_.shapes.near(G_.boxes[i]) if bool(G_.objs[j][dark_at(G_.objs[j])]) != bool(G_.objs[i][dark_at(G_.objs[i])])}
    ia, ib = sorted({*ia, *ra}), sorted({*ib, *rb})
    # What only one of them has, in small: a pour that changed at one via is looked at there, by the edges the other hasn't got.
    ea, eb = ([(i, edges(L.objs[i], *d)) for i in x if L.objs[i][0] == "r"] for L, x, d in ((A, ia, (dx, dy)), (B, ib, (0, 0)))); sa, sb = ({e for _, es in v for e in es} for v in (ea, eb)); bits = []
    for w, L, G_, x, ed, other, all_ in ((0, A, ga, ia, ea, sb, ra), (1, B, gb, ib, eb, sa, rb)):
        bits += [(G_.boxes[i], w, i, True) for i in x if L.objs[i][0] != "r"] + [((u[0], min(u[1], v[1]), v[0], max(u[1], v[1])), w, i, False) for i, es in ed for u, v in es if i in all_ or (u, v) not in other]
    look = lambda b_, w, i, one: differs(ga, gb, b_, one) or (nudged(*((gb, ga) if w else (ga, gb)), b_, i) if one else [])
    return [(q, w, i) for n, (b_, w, i, one) in enumerate(bits) for q in (look(b_, w, i, one) if n < CHECKS else [b_])], (A, B, ga, gb, ia, ib)


def places(at, chip, seen=None):
    """[(box, A's shapes, B's shapes)] from [(box, whose, which)]: what is together on the board is together here."""
    out = []
    for c in chip.clusters([q for q, _, _ in at], 100000):
        mine = [(w, i) for q, w, i in at if q[0] >= c[0] and q[2] <= c[2] and q[1] >= c[1] and q[3] <= c[3]]; sides = [{i for w, i in mine if w == k} for k in (0, 1)]
        if seen:
            A, B, ga, gb, ia, ib = seen
            for k, L, G_, x in ((0, A, ga, ia), (1, B, gb, ib)):          # a cut through a pour is a change to the pour, though only the new one has an edge there
                if not sides[k] and all((B, A)[k].objs[i][0] == "r" for i in sides[1 - k]): sides[k] = {i for i in x if L.objs[i][0] == "r" and G_.boxes[i][0] < c[2] and G_.boxes[i][2] > c[0] and G_.boxes[i][1] < c[3] and G_.boxes[i][3] > c[1]}
        out.append((c, *map(sorted, sides)))
    return out


def natural(v): return [(1, int(w), "") if w.isdigit() else (0, 0, w) for w in re.split(r"(\d+)", v)]


def compare(pa, pb, kept=False):
    """The job: what the set pb has that pa hasn't, and the other way round, layer by layer. Places are where they are in pb. A change's layer is
    its name in pa and board its name in pb, when that is another one.
    kept: pa is the set kept with a board and pb the board plotted now. A paste file that was never made is told apart then (without), as are
    layers the board hasn't got (extra). unread: files that couldn't be read, so nothing is said to be the same with one of those."""
    (la, _, bada), (lb, _, badb) = read_set(pa), read_set(pb); chip = _chipfile(); rows, notes, same, without, extra = [], [], [], [], []
    if not la or not lb: raise Bad((bada + badb + ["there are no Gerbers in here"])[0])
    told = all(L.span for L in la + lb if L.drill); a, b = ({**{L.name: L for L in v if not L.drill}, **drills(v, told)} for v in (la, lb)); dx = dy = 0
    e = [extent(("r", outline(s["Edge.Cuts"].objs)[0], True, 0)) if "Edge.Cuts" in s and outline(s["Edge.Cuts"].objs)[0] else None for s in (a, b)]
    if all(e) and all(abs((e[0][i + 2] - e[0][i]) - (e[1][i + 2] - e[1][i])) <= TOL for i in (0, 1)):
        dx, dy = e[1][0] - e[0][0], e[1][1] - e[0][1]
        if abs(dx) <= TOL and abs(dy) <= TOL: dx = dy = 0
    um = lambda q: [round(v / 1000, 3) for v in q]; box = lambda bs, x=0, y=0: (min(q[0] for q in bs) + x, min(q[1] for q in bs) + y, max(q[2] for q in bs) + x, max(q[3] for q in bs) + y)
    whole = lambda L, own: box([extent(o) for o in L.objs], *((dx, dy) if own else (0, 0)))
    first = ("copper", "drill", "edge", "mask", "paste", "silk")
    def row(kind, l, boxes, note, n, at, **more):
        base = getattr(a.get(l) or b.get(l), "base", "") or l; r = role(base); x, y = at
        rows.append(((first.index(r) if r in first else 9, [-v if isinstance(v, int) else v for v in place(base)], -n),   # what costs a board most comes first
                     {"kind": kind, "what": l, "layer": x or y, **({"board": y} if x and y and x != y else {}), "where": um(box(boxes)), "boxes": [um(q) for q in boxes[:40]], "note": note, "n": n, **more}))
    def said(A, B, xa, xb):
        na, nb = (Counter(o[0] for o in (L.objs[i] for i in x)) for L, x in ((A, xa), (B, xb))); hole = A.drill
        words = lambda n: ", ".join("%d %s" % (k, (("hole", "holes") if t == "f" else ("slot", "slots") if hole else WHAT[t])[k != 1] if hole or t != "f" else WHAT[t][k != 1]) for t, k in sorted(n.items()))
        both = na & nb; na, nb = na - both, nb - both
        if len(na + nb + both) > 1 and (na + nb + both).total() > 30:            # past that the kinds are no help
            tell = [(sum(n.values()), w) for n, w in ((both, "changed"), (nb, "added"), (na, "taken away")) if n]; return ", ".join("%s%s %s" % (format(n, ","), "" if k else " shape" + "s" * (n != 1), w) for k, (n, w) in enumerate(tell))
        return "; ".join(t for t in (words(both) + " changed" if both else "", words(nb) + " added" if nb else "", words(na) + " taken away" if na else "") if t)
    def of(A, B, xa, xb):
        parts, nets = set(), set()
        for L, x in ((A, xa), (B, xb)):
            for i in x[:2000]: o = L.objs[i]; t = L.tags[o[dark_at(o) + 1]]; parts.add(t[1]); nets.add(t[0])
        return {"parts": sorted((p for p in parts if p), key=natural)[:12], "nets": sorted((n for n in nets if n), key=natural)[:12]}
    for l in sorted({*a, *b}, key=place):
        A, B = a.get(l), b.get(l)
        if not A and B.base != l: A = a.get(B.base)            # a second file for a layer: held against the other set's one
        elif not B and A.base != l: B = b.get(A.base)
        second = A and B and (l not in a or l not in b)
        if not A or not B:
            L = A or B
            if not L.objs: continue
            if kept and L is B and role(l) == "paste": without.append(l); continue
            if kept and role(l) not in ("copper", "mask", "edge", "drill", "silk"):
                if L is A: extra.append(l or L.file)
                continue
            at = L.at(range(len(L.objs))) if L.drill else l; row("add" if L is B else "del", l, [whole(L, L is A)], "the whole layer", len(L.objs), (at, "") if L is A else ("", at), whole=True); continue
        if A.neg != B.neg and A.objs and B.objs: row("mod", l, [box([whole(A, True), whole(B, False)])], "drawn the other way round: what is copper in one is bare in the other", max(len(A.objs), len(B.objs)), (A.name, B.name), whole=True); continue
        if A.drill: at, copper, bare = holes_apart(A, B, dx, dy); seen = None
        else: at, seen = layer_apart(A, B, dx, dy); copper = bare = ()
        real = places(at, chip, seen); n = len(rows)
        together = {}                          # a part's two pads are one row, where they were and where they are too, and a layer with many rows is one
        for i, (c, xa, xb) in enumerate(real): t = of(A, B, xa, xb); g = together.setdefault(tuple(t["parts"]) or i, ([], set(), set())); g[0].append(c); g[1].update(xa); g[2].update(xb)
        gs = list(together.values())
        if len(gs) > 3: gs = [([c for g in gs for c in g[0]], set().union(*(g[1] for g in gs)), set().union(*(g[2] for g in gs)))]
        for cs, xa, xb in gs:
            xa, xb = sorted(xa), sorted(xb); copper_ = next((copper_in(tool(L.objs[i]), L.of[i]) for L, x in ((A, xa), (B, xb)) if A.drill for i in x if tool(L.objs[i])), None)
            row("mod" if xa and xb else "add" if xb else "del", l, cs, said(A, B, xa, xb), len(xa) + len(xb), (A.at(xa, copper_), B.at(xb, copper_)) if A.drill else (A.name, B.name), **of(A, B, xa, xb))
        for some, plated in ((copper, True), (bare, False)):
            if not some: continue
            bs = [tuple(v + (dx, dy)[i & 1] for i, v in enumerate(extent(A.objs[i_]))) for i_ in some]; one = len(some) == 1; w = "%d %s %s " % (len(some), "hole" if one else "holes", "is" if one else "are")
            words = (w + "plated in the files and not on the board" if plated else w + "plated on the board and not in the files") if kept else "%d %s %s" % (len(some), "hole" if one else "holes", "no longer plated" if plated else "plated now")
            row("mod", l, chip.clusters(bs, 100000), words, len(some), (A.at(some), B.at((), not plated)), **of(A, B, some, ()))
        if len(rows) == n:
            if second: notes.append("%s is a second file for %s, the same as the %s" % ((A if l in a else B).file, A.base, "board's" if kept else "other set's"))
            else: same.append(l)
    for L in la if kept else lb:               # by its name one layer and by its own words another: which of the two a factory goes by isn't known
        if L.objs and (w := misnamed(L)): row("mod", L.name, [whole(L, kept)], "%s is named like %s, but it is %s inside" % (L.file, w, L.says), len(L.objs), (L.name, "") if kept else ("", L.name), whole=True)
    if dx or dy: notes.append("One set is drawn %s, %s mm away from the other. Here they are lined up" % (mm(dx), mm(dy)))
    rows = [r for _, r in sorted(rows, key=lambda r: r[0])]
    return {"v": VERSION, "kind": "gerberdiff", "changes": rows[:200], "count": len(rows), "more": max(0, len(rows) - 200), "shift": [round(dx / 1000, 3), round(dy / 1000, 3)], "same": same, "notes": notes, "without": without, "extra": extra, "unread": bada + badb, "cut": [L.file for L in (la if kept else la + lb) if L.cut]}


LINE, DATED = re.compile(rb"[^\r\n]*[\r\n]*"), (b"CreationDate", b"Created by KiCad", b"DRILL file")   # line by line: one pattern for both goes over a long line again from each of its letters
def plain(b):
    """A file's mark without its lines that say when it was made: the same board plotted twice is the same."""
    return zlib.crc32(b"".join(l for l in LINE.findall(b) if not any(w in l for w in DATED)).replace(b"\r\n", b"\n"))


def is_note(name, b): return name.lower().endswith(".gbrjob") or name.lower().endswith(".txt") and b"M48" not in b[:200000]


def zipped(paths, packs, stem):
    """What the zips beside a set hold that the set doesn't, a sentence for each: a zip is what is sent to a factory. One with another board's
    files in it is passed over, and of those with a version in their name the newest counts, and only when none of the others is the same as the set."""
    ours = {n: b for n, b in files_of(paths)}; names = {front(n) for n in ours} - {None} | {stem.lower()}; where = Path(paths[0]).name if len(paths) == 1 and Path(paths[0]).suffix.lower() == ".zip" else "the folder"
    old, said, same = [], [], where != "the folder"; ours = {n: (plain(b), is_note(n, b)) for n, b in ours.items()}
    for p in map(Path, packs):
        name = p.name
        try: inside = {n: (plain(b), is_note(n, b)) for n, b in files_of([p])}
        except (Bad, OSError, zipfile.BadZipFile, NotImplementedError, RuntimeError, zlib.error, EOFError) as e: said.append("%s can't be opened: %s" % (name, e if isinstance(e, Bad) else "it is damaged")); continue
        copper = {front(n) for n in inside} - {None}
        if not copper:
            if re.search("gerber", name, re.I): said.append("%s has no copper layers in it" % name if any(not note for _, note in inside.values()) else "%s has no Gerbers in it" % name)
            continue
        if not (is_of(name[:-4], [stem.lower()]) or copper & names or all(ANY_BOARD.fullmatch(c) for c in copper)): continue
        other = sorted(n for n in ours if n in inside and inside[n][0] != ours[n][0]); gone, more = (sorted(n for n in x if n not in y and not x[n][1]) for x, y in ((ours, inside), (inside, ours)))
        w_ = where.replace("%", "%%"); say = lambda v, one, many: (one % v[0] if len(v) == 1 else many % (len(v), ", ".join(v[:3]) + (" ..." if len(v) > 3 else ""))) if v else ""
        words = [t for t in (say(other, "another version of %s", "other versions of %d files: %s"), say(more, "%s, which isn't in " + w_, "%d files that aren't in " + w_ + ": %s")) if t]
        text = " ".join(([name + " has " + " and ".join(words) + "."] if words else []) + ([name + " is without " + say(gone, "%s", "%d of the files in " + w_ + ": %s") + "."] if gone else [])).rstrip(".")
        if not text: same = True
        elif dated(name, stem): old.append((rank(name, stem), text))
        else: said.append(text)
    return said + ([max(old)[1]] if old and not same else [])


# ---------- the front: the set a board goes out with ----------
# Where a board's Gerbers are kept, seen from its own folder and, when that is a folder for the KiCad files alone, from the one above.
ROOMS = ("fab/gerbers", "fab/out/gerbers", "fab/out", "fab/gerber", "fab", "gerbers", "gerber", "Gerbers", "production/gerbers", "production", "manufacturing/gerbers", "manufacturing", "outputs/gerbers", "output/gerbers", "out/gerbers", "output", "out", "plots", "plot", "")
KICAD_ONLY = re.compile(r"kicad|pcb|hw|hardware|board|layout|design|cad|src|routing", re.I)
COPPER = re.compile(r"\.(gtl|gbl|cmp|sol)$|(^|[^a-z])(f|front|top|b|back|bottom|bot)[._ -]?(cu|copper|layer)", re.I)
PACK = re.compile(r"gerber|fab|jlc|pcbway|production", re.I)
DATE = re.compile(r"(?<![a-z])(?:v|r|rev|ver|version)[-_ .]?\d|(?<![a-z])rev[-_ .]?[a-z](?![a-z])|\d{4}[-_.]?\d\d[-_.]?\d\d|[-_ .(]\d{1,3}\)?$", re.I)
PAST = re.compile(r"(?<![a-z])(old|older|prev|previous|backup|bak|archive|superseded)(?![a-z])", re.I)
ANY_BOARD = re.compile(r"(?:gerbers?|fab|fabrication|pcb|board|plots?|outputs?|production|jlc(?:pcb)?|pcbway|cam)?(?:[-_ .]?v?\d+)*", re.I)     # a set's name that says nothing about whose it is
STANDARD = ("F.Mask", "B.Mask", "F.Paste", "B.Paste", "F.SilkS", "B.SilkS", "Edge.Cuts")


def front(name):
    """What a copper file's name has before the layer, in small letters: the name of the set it is of. None for the files of other layers."""
    m = KICAD.search(name)
    if m: r = name[:m.start()] if (m[2] or "").lower() == "cu" else None
    elif by_ending(name).endswith(".Cu"): r = re.sub(r"(^|[-_ .])(top|bottom|bot|front|back|f|b)([-_ .]?(layer|copper|cu))?$", "", name.rpartition(".")[0], flags=re.I)
    else: m = COPPER.search(name); r = name[:m.start()] if m else None
    return None if r is None else r.rstrip("-_ .").lower()


def starts(name, s): return name.lower().startswith(s) and not name[len(s):len(s) + 1].isalnum()


def is_of(name, stems):
    """The longest of the boards' names that stands in a zip's name as a word, or ""."""
    return max((s for s in stems if re.search(r"(?<![a-z0-9])%s(?![a-z0-9])" % re.escape(s), name.lower())), key=len, default="")


def dated(name, stem): v = name[:-4].lower().replace(stem.lower(), " "); return bool(DATE.search(v) or PAST.search(v))


def rank(name, stem):
    """How good a zip is as the one that goes out: the largest is the best."""
    old = dated(name, stem); return bool(re.search("gerber", name, re.I)), not PAST.search(name), not old, natural(name.lower()) if old else [], -len(name), name


def rooms(folder, posted=False):
    """The folders to look in, the likeliest first: [(folder, whether a set without the board's name in it may be this board's)]: True, False, or
    "above" for a folder that lies beside the board's own, where it may when no other board does."""
    j = lambda d, r: "/".join(v for v in (d, r) if v); up, _, last = folder.rpartition("/"); inside = bool(KICAD_ONLY.fullmatch(last))
    a = [(j(folder, r), True) for r in ROOMS]; b = [] if posted or not last else [(j(up, r), "above" if inside else False) for r in ROOMS if r]
    return b + a if inside else a + b


BY_DAY = re.compile(r"\d{4}([-_.]?)\d\d\1\d\d", re.A)     # a folder in the one for the factory, named by the day its files were made: fab/2026-12-30


def days(rooms_, inner):
    """rooms_ with the folders by day in them after it, the newest day first, so a set in a plain folder is still the one given. inner(folder): the folders there."""
    out = []
    for d, open_ in rooms_:
        if re.search(r"(^|/)(fab|gerbers?|production|manufacturing|outputs?)$", d, re.I):
            for n in sorted((n for n in inner(d) if BY_DAY.fullmatch(n)), key=lambda n: re.sub(r"\D", "", n), reverse=True)[:12]: out += [(d + "/" + n + r, open_) for r in ("/gerbers", "/gerber", "")]
    return rooms_ + out


def by_day(d):
    """A folder days() found: (the folder of the one for the factory it lies in, its day as digits). (None, "") for any other."""
    v = d.split("/"); v = v[:-1] if len(v) > 1 and v[-1].lower() in ("gerbers", "gerber") and BY_DAY.fullmatch(v[-2]) else v
    return ("/".join(v[:-2]), re.sub(r"\D", "", v[-1])) if len(v) > 1 and BY_DAY.fullmatch(v[-1]) and re.search(r"^(fab|gerbers?|production|manufacturing|outputs?)$", v[-2], re.I) else (None, "")


def bare(name):
    """Whether a zip may hold the bare board's files, by its name: lamp_jlc_assembly.zip says it is for the parts."""
    return bool(re.search("gerber", name, re.I)) or not (re.search("assembl|stencil|3d|step", name, re.I) or PLACING.search(name) or BUYING.search(name))


# What goes to a factory with the Gerbers, by its name: where the parts go, and what they are.
PLACING = re.compile(r"(?<![a-z])(pos|positions?|cpl|pnp|pick|placements?|centroids?|xy)(?![a-z])|\.(pos|xy)$", re.I)
BUYING = re.compile(r"(?<![a-z])(bom|parts?[-_ ]?list|bill[-_ ]of[-_ ]materials?)(?![a-z])|(?<![a-z])parts(?=\.\w+$)", re.I)
SHEET, NOTE, NETS = (re.compile(r"\.(%s)$" % e, re.I) for e in ("csv|tsv|txt|xlsx?|ods|pos|xy", "md|txt", "ipc|d356"))
SENT = re.compile(r"fab|gerber|production|manufactur|output|jlc|pcbway|assembly|^out$|^plots?$|^cam$", re.I)     # a folder for what is sent, so its notes are about that


def goes_with(name, sent):
    """What a file beside a set is for whoever orders the board: "placing", "parts", "nets" or, in a folder for what is sent, "notes". "" for any other."""
    if SHEET.search(name) and (PLACING.search(name) or BUYING.search(name)): return "placing" if PLACING.search(name) else "parts"
    return "nets" if NETS.search(name) else "notes" if sent and NOTE.search(name) else ""


USUAL = set("bom cpl pnp pos position positions pick place placement placements centroid centroids xy part parts list bill of material materials and for all full final hand assembly smt smd tht top bottom bot front back "
            "jlc jlcpcb pcbway lcsc digikey mouser fab fabrication gerber gerbers production order kicad pcb board v r rev ver version".split())     # words in such a file's name that don't say whose it is
VER, REV, DAY = re.compile(r"(?<![a-z0-9])(?:v|r|rev|ver|version)[-_ .]?(\d+(?:\.\d+)*)(?![a-z0-9])"), re.compile(r"(?<![a-z])rev[-_ .]?([a-z])(?![a-z0-9])"), re.compile(r"(?<!\d)(\d{4})[-_.]?(\d\d)[-_.]?(\d\d)(?!\d)")


def edition(name, low):
    """What a name says of the version it is of, past the board's own name: (its number or letter, its day), "" for what it doesn't say."""
    rest = name.lower().replace(low, " ", 1); own = re.match(r"[-_ .](\d{1,3})(?![a-z0-9])", name[len(low):]) if starts(name, low) else None; m = VER.search(rest) or REV.search(rest) or own; d = DAY.search(rest)
    return m[1] if m else "", "".join(d.groups()) if d else ""


def stranger(name, low, own, of):
    """Whether a file beside a set may well be another board's (mini-lamp_bom.csv, fan_bom.csv) or of another version than the set, whose edition() is `of`."""
    name = name.rpartition(".")[0].lower(); n, day = edition(name, low)
    if n != of[0] and n or day and of[1] and day != of[1]: return True
    m = re.search(r"(?<![a-z0-9])%s(?![a-z0-9])" % re.escape(low), name) if own else PLACING.search(name) or BUYING.search(name); lead = name[:m.start()].strip("-_ .") if m else ""
    return not (all(w.isdigit() or w in USUAL for w in re.findall(r"[a-z]+|\d+|[^\W\d_]+", lead)) or not own and low.endswith(lead) and not low[:-len(lead)][-1:].isalnum())


def company(got, names, stem, others):
    """([(folder, name, what it is)], [the names left out]) of the files that go with a chosen set: in its own folder, and in the one above when that is for
    what is sent or the set's own is only the Gerbers'. names(folder): the files there. Another board's aren't given, nor another version's, nor,
    where several boards share a folder, those with no name. The ones that may only seem so are told of."""
    low, d = stem.lower(), got["dir"]; up, _, last = d.rpartition("/"); theirs = [o.lower() for o in others if o.lower() != low]; out, left = [], []
    of = edition(got["names"][0][:-4] if got["names"][0].lower().endswith(".zip") else min({front(n) for n in got["names"]} - {None}, default=""), low)
    for x in [d] + ([up] if last and re.search("gerber|plot|cam", last, re.I) else []):
        a, _, b = x.rpartition("/"); sent = bool(SENT.search(a.rpartition("/")[2] if BY_DAY.fullmatch(b) else b))
        for n in sorted(names(x), key=natural):
            own = is_of(n.rpartition(".")[0], (low, *theirs))
            if n not in got["names"] and (own == low or not own and got["open"]) and (k := goes_with(n, sent)): left.append(n) if k != "notes" and stranger(n, low, own, of) else out.append((x, n, k))
    return out[:40], left[:10]


def choose(found, stem, others=(), crowd=lambda: False):
    """found: [(folder, its file names, may be unnamed: as rooms gives them)]; others: the names of the boards beside this one; crowd(): whether
    other boards lie in the folders beside its own. {dir, names, zips}: the loose files of the board's set or, with none, its zip, and the other
    zips that may be its, as (folder, name). None when there is no set. A folder shared by several boards gives only the files with this one's
    name. When it has several sets of this board, that is the one with the board's name alone, else the newest version."""
    low = stem.lower(); theirs = [o.lower() for o in others if o.lower() != low]; mine = lambda n: max((x for x in (low, *theirs) if starts(n, x)), key=len, default="") == low; crowded = None
    def free(open_):
        nonlocal crowded
        if theirs or not open_: return False
        if open_ == "above" and crowded is None: crowded = bool(crowd())
        return open_ is True or not crowded
    def loose(names, named):
        fs = [n for n in names if NAMES.search(n) and (mine(n) if named else True)]; of = {n: k for n in fs if (k := front(n)) is not None}; sets = set(of.values())
        if not named: seen = Counter(l for l, _ in {(by_name(n), k) for n, k in of.items()}); return sorted(fs) if of and max(seen.values()) < 2 and not any(k.startswith(low) for k in sets) else []      # the same layer under two names is two boards, and lamp2 isn't lamp
        good = [k for k in sets if starts(k, low) and not re.fullmatch(r"[-_ .]\d{1,3}", k[len(low):])]         # lamp-2 is as likely another board as another version
        if not good: return []
        best = low if low in good else max(good, key=natural); at = lambda n: of.get(n) or max((k for k in sets if starts(n, k)), key=len, default=None); return sorted(n for n in fs if at(n) in (best, None))
    named = lambda n: is_of(n[:-4], (low, *theirs)) == low
    may = lambda n, open_: n.lower().endswith(".zip") and (named(n) or not is_of(n[:-4], theirs) and PACK.search(n) and free(open_))
    zips = [(d, n) for d, names, open_ in found for n in sorted([n for n in names if may(n, open_)], key=lambda n: rank(n, stem), reverse=True)]
    day = lambda d: next((v for v in reversed(d.split("/")) if BY_DAY.fullmatch(v)), ""); same_day = lambda d: [z for z in zips if day(z[0]) in ("", day(d))]     # a zip of another day is an older set, not this one gone wrong
    def newer(d):
        """The zip of a later day than d's, when d is a day's folder: all files in a later day's folder are newer than these, though only a zip of them was kept. None when there is none."""
        up, t = by_day(d); late = [(v[1], z) for z in zips if up is not None and (v := by_day(z[0]))[0] == up and v[1] > t and (PACK.search(z[1]) or PACK.search(z[0])) and bare(z[1])]
        if not late: return None
        last = max(v for v, _ in late); mine_ = [z for v, z in late if v == last]; z = next((z for z in mine_ if named(z[1])), mine_[0])
        return {"dir": z[0], "names": [z[1]], "zips": [x for x in same_day(z[0]) if x != z][:8], "open": free(next(o for d, _, o in found if d == z[0]))}
    for own in (True, False):
        for d, names, open_ in found:
            if (own or free(open_)) and (g := loose(names, own)): return newer(d) or {"dir": d, "names": g, "zips": same_day(d)[:8], "open": free(open_)}
        z = next((z for z in zips if named(z[1]) == own and (PACK.search(z[1]) or PACK.search(z[0]))), None)
        if z: return {"dir": z[0], "names": [z[1]], "zips": [x for x in same_day(z[0]) if x != z][:8], "open": free(next(o for d, _, o in found if d == z[0]))}
    return None


def beside(D, folder):
    """Whether a board lies in one of the folders beside this one, or in the one they are all in. With over 60 of them it can't be told, and that is a yes."""
    up, _, own = folder.rpartition("/"); board = lambda p: any(e.name.endswith(".kicad_pcb") for e in itertools.islice(os.scandir(p), 4000))
    try: dirs = [e for e in os.scandir(D.HOME / up) if e.is_dir(follow_symlinks=False) and not e.name.startswith(".")]; r = len(dirs) > 60 or board(D.HOME / up)
    except OSError: return True
    for e in [] if r else dirs:
        try: r = r or e.name != own and board(e.path)
        except OSError: pass
    return r


def heavy(packs):
    """The names of the zips [(name, size)] that aren't looked into: over a set's size, or past two sets' together."""
    total, out = 0, []
    for n, z in packs:
        if z > MAX_SET or total + z > 2 * MAX_SET: out.append(n)
        else: total += z
    return out


def own_only(names):
    """A set's files without a placement file or a parts list that is a .txt, as a drill file may be."""
    return [n for n in names if not (n.lower().endswith(".txt") and goes_with(n, False))] or names


def fits(sizes):
    if sum(sizes) > MAX_ORDER: raise ValueError("these files are over %d MB together" % (MAX_ORDER >> 20))


def stored(rel, f, ref, rev, D, ok, real, order=""):
    """The Gerbers kept with a board, at the version asked for: {files: [their paths here], names, where, t, sig, zips: the paths of the zips beside
    them, big: those too big to look into}, or None; with bad, why they can't be drawn, there are no files. An older revision has the set as it was
    when the next one came: files are plotted once a board is done, so often in a commit of their own after it. order, "list" or "get": with what goes to a
    factory beside them too, order: [(path, what it is, when it was saved)] and left: names left out. Only "get" takes them out of git."""
    here = rel.rpartition("/")[0]; posted = rel.startswith("files/"); name = f.name; stem = f.stem; boards = lambda names: [n[:-10] for n in names if n.endswith(".kicad_pcb")]
    seen = lambda d, n: n.isprintable() and ok([v for v in (d + "/" + n).split("/") if v]); may = lambda d, n: (NAMES.search(n) or n.lower().endswith(".zip")) and seen(d, n)       # a name that isn't text can't be asked for, and one the reader may not see isn't told of
    if not ref and not rev:
        found, others = [], []
        def inner(d):
            try: return [e.name for e in itertools.islice(os.scandir(D.HOME / d), 20000) if e.is_dir(follow_symlinks=False) and seen(d, e.name)]
            except OSError: return []
        for d, open_ in days(rooms(here, posted), inner):
            try: names = [e.name for e in itertools.islice(os.scandir(D.HOME / d), 20000) if e.is_file(follow_symlinks=False)]
            except OSError: continue
            if d == here: others = boards(names)
            if names := [n for n in names if may(d, n)][:4000]: found.append((d, names, open_))
        got = choose(found, stem, others, lambda: beside(D, here))
        if not got: return None
        if order: got = {**got, "names": own_only(got["names"])}
        def stat(d, n): p = real(d + "/" + n if d else n); return (p, p.stat()) if p and p.is_file() and not p.is_symlink() else None
        sets, packs = ([x for d, n in some if (x := stat(d, n))] for some in ([(got["dir"], n) for n in got["names"]], got["zips"]))
        if not sets: return None
        bad = limits([(p.name, s.st_size) for p, s in sets]); big = heavy([(p.name, s.st_size) for p, s in packs]); more = {}
        if order:
            def there(d):
                try: return [e.name for e in itertools.islice(os.scandir(D.HOME / d), 20000) if e.is_file(follow_symlinks=False) and seen(d, e.name)]
                except OSError: return []
            with_, left = company(got, there, stem, others); all_ = [(*x, k) for d, n, k in with_ if (x := stat(d, n))]; more = {"order": [(p, k, s.st_mtime) for p, s, k in all_], "left": left}
            if order == "get": fits([s.st_size for _, s in sets] + [s.st_size for _, s, _ in all_])
        return {**more, "files": [] if bad else [p for p, _ in sets], "bad": bad, "names": [p.name for p, _ in sets], "where": got["dir"], "t": max(s.st_mtime for _, s in sets), "zips": [p for p, _ in packs if p.name not in big], "big": big,
                "sig": hashlib.sha256(repr([(str(p), s.st_size, s.st_mtime_ns) for p, s in sets + packs]).encode("utf-8", "surrogateescape")).hexdigest()[:16]}
    repo, folder, tip = D._at(f, ref); cs = D.commits(f, ref); at = tip; top = here[:len(here) - len(folder)] if folder else here + "/" if here else ""
    if rev:
        i = next((i for i, c in enumerate(cs) if D._is(c, rev)), None)
        if i is None: return None
        at = cs[i]["id"]; folder = cs[i].get("in", folder)
        if not i: at = tip
        else:
            try: before = D._git(repo, "rev-parse", "--verify", "--end-of-options", cs[i - 1]["id"] + "^1").decode().split()[0]; D._git(repo, "merge-base", "--is-ancestor", at, before); at = before
            except (RuntimeError, IndexError): pass   # the two are on different sides of a merge
    if not at: return None
    want = rooms(folder); by = {}; under = set()
    def look(*dirs):
        for e in D._git(repo, "ls-tree", "-l", "-z", "--full-tree", at, *(["--", *dirs] if dirs else [])).split(b"\0"):
            meta, _, p = e.partition(b"\t"); a = meta.split(); d, _, n = p.decode("utf-8", "surrogateescape").rpartition("/")
            if len(a) == 4 and a[1] == b"tree": under.add((d, n))
            if len(a) == 4 and a[1] == b"blob" and a[0] != b"120000" and a[3].isdigit(): by.setdefault(d, {})[n] = (a[2].decode(), int(a[3]))
    look(*[d + "/" for d, _ in want if d])
    if any(not d for d, _ in want): look()
    known = {d for d, _ in want}; want = days(want, lambda d: [n for x, n in under if x == d])
    if more_ := [d + "/" for d, _ in want if d not in known]: look(*more_)
    def crowd():
        up, _, own = folder.rpartition("/"); look(*([up + "/"] if up else [])); near = [(d + "/" if d else "") + n + "/" for d, n in under if d == up and n != own]
        if len(near) > 60 or boards(by.get(up, ())): return True
        if near: look(*near)
        return any(boards(by.get(d[:-1], ())) for d in near)
    pre = lambda d: top + (d + "/" if d else "")
    got = choose([(d, ns, o) for d, o in want if d in by and (ns := [n for n in by[d] if may(pre(d), n)][:4000])], stem, boards(by.get(folder, ())), crowd)
    if not got: return None
    if order: got = {**got, "names": own_only(got["names"])}
    blobs = {n: by[got["dir"]][n] for n in got["names"]}; key = hashlib.sha256(("gerbers\n" + "\n".join("%s\t%s" % (n, b) for n, (b, _) in sorted(blobs.items()))).encode()).hexdigest()[:24]; bad = limits([(n, z) for n, (_, z) in blobs.items()])
    d = None if bad else D._write(repo, key, blobs, sorted(blobs)[0]).parent; t = D._git(repo, "log", "-1", "--format=%ct", at, "--", ":(top,literal)" + (got["dir"] or ".")).split(); packs, marks = [], [key]
    big = heavy([(n, by[x][n][1]) for x, n in got["zips"]]); more = {}
    if order:
        def there(d):
            if d not in by: look(*([d + "/"] if d else []))
            return [n for n in by.get(d, ()) if seen(pre(d), n)]
        with_, left = company(got, there, stem, boards(by.get(folder, ())))
        if order == "get": fits([z for _, z in blobs.values()] + [by[x][n][1] for x, n, _ in with_])
        when = lambda x, n: int((D._git(repo, "log", "-1", "--format=%ct", at, "--", ":(top,literal)" + (x + "/" if x else "") + n).split() or [0])[0]) or None
        kept = lambda x, n: D._write(repo, hashlib.sha256(("gerbers\n" + n + "\t" + by[x][n][0]).encode()).hexdigest()[:24], {n: by[x][n]}, n) if order == "get" else Path(n)
        more = {"order": [(kept(x, n), k, when(x, n)) for x, n, k in with_], "left": left}
    for x, n in got["zips"]:
        id_, size = by[x][n]; marks.append(id_ + n)
        if not bad and n not in big: packs.append(D._write(repo, hashlib.sha256(("gerbers\n" + n + "\t" + id_).encode()).hexdigest()[:24], {n: (id_, size)}, n))
    return {**more, "files": [d / n for n in sorted(blobs)] if d else [], "bad": bad, "names": got["names"], "where": (top + got["dir"]).strip("/"), "t": int(t[0]) if t else None, "zips": packs, "big": big, "sig": hashlib.sha256("\n".join(marks).encode()).hexdigest()[:16]}


def plotted(f, cad, chip, extra=(), whole=False):
    """The Gerbers and the drill file KiCad makes of the board f as it is saved: their paths, kept with its other drawings. extra: layers wanted besides
    the usual ones, by the names their files have. whole: to order from, so the copper areas are filled anew when they are out of date, and
    a plot that failed in any part is an error."""
    f = Path(f)
    def make():
        if f.stat().st_size > cad.MAX_FILE: raise ValueError("the board file is too big to show")
        pro = cad._siblings(f, ".kicad_pro"); files = [f] + ([pro] if pro else []); sha = cad._sha(files); text = cad.S.text(f)
        if not text.lstrip().startswith("(kicad_pcb"): raise ValueError("this isn't a KiCad board")
        table = [(m[1], m[2] or m[1]) for m in re.finditer(r'\(\d+ "?([A-Za-z0-9_.]+)"? (?:signal|power|mixed|jumper|user)(?: "((?:[^"\\]|\\.)*)")?\)', text[:40000])]
        want = [c for c, n in table if c.endswith(".Cu") or c in STANDARD or n.replace(".", "_") in extra or c.replace(".", "_") in extra]
        if not want: raise ValueError("this board has no layers to plot")
        key = hashlib.sha256(("%s:plot%d%s:%s" % (sha, VERSION, "whole" if whole else "", ",".join(want))).encode()).hexdigest()[:24]; d = cad.CACHE / key; done = d / "plot.json"
        with chip._turn(cad._lock(key)):
            if done.is_file(): os.utime(d); return [d / n for n in json.loads(cad.S.text(done))]
            with chip._turn(chip._TURN.setdefault("plot", threading.Lock())):
                cad._look(f); tmp = d.with_name(key + ".tmp"); shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
                with ThreadPoolExecutor(2) as two:
                    ps = [two.submit(cad._run, a, tmp) for a in (["pcb", "export", "gerbers", "-o", str(tmp), "--layers", ",".join(want), *(["--check-zones"] if whole else []), str(f)], ["pcb", "export", "drill", "-o", str(tmp) + "/", "--format", "excellon", str(f)])]
                    p = [x.result() for x in ps]
            if cad._sha(files) != sha: shutil.rmtree(tmp, ignore_errors=True); raise cad.Changed()
            names = sorted(x.name for x in tmp.iterdir() if x.is_file() and not x.is_symlink() and NAMES.search(x.name))
            if whole and (any(x.returncode for x in p) or not any(n.lower().endswith(".drl") for n in names)):
                shutil.rmtree(tmp, ignore_errors=True); raise RuntimeError("KiCad couldn't make all the files: " + ((p[1] if p[1].returncode else p[0]).stderr or "one is missing").strip()[-300:])
            if not any(COPPER.search(n) for n in names) and not len(names) > 2: shutil.rmtree(tmp, ignore_errors=True); raise RuntimeError("KiCad plotted nothing: " + (p[0].stderr or p[0].stdout).strip()[-300:])
            (tmp / "plot.json").write_text(json.dumps(names)); shutil.rmtree(d, ignore_errors=True); tmp.rename(d)
            return [d / n for n in names]
    return cad._steady(make)


MAKER, SHOP = re.compile(r"(mpn|(mfr|mfg|manufacturer)[ _.]*(part[ _]?(number|num|no\.?|#)?|pn|p/n)|part[ _]?(number|no\.?))$", re.I), re.compile(r"(lcsc|jlc|jlcpcb)(?![a-z])", re.I)
PLACED = re.compile(r'"?([^",]*)"?,"?(.*?)"?,"?([^",]*)"?,(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(\w+)')   # KiCad puts a quote in a value as it is


def bought(text, cad, words={}):
    """(the parts list of a board as CSV, how many parts are in it, {part: its value}, the names that are no part's): a line for each kind of part that is
    fitted, under the headings JLCPCB reads. words: the project's own text variables."""
    lines, vals, none = {}, {}, {""}
    for p in cad.kids(cad.sexpr(text), "footprint"):
        attr = cad.kid(p, "attr") or []; ref, val = cad._value(p, "Reference"), cad._value(p, "Value")
        for q in cad.kids(p, "property"):
            if len(q) > 2 and q[1] in ("Reference", "Value"): ref, val = (q[2], val) if q[1] == "Reference" else (ref, q[2])
        for q in cad.kids(p, "fp_text"):   # KiCad 7 and older
            if len(q) > 2 and q[1] in ("reference", "value"): ref, val = (q[2], val) if q[1] == "reference" else (ref, q[2])
        ref, val = ref or "", val or ""; marks = {a for a in attr if isinstance(a, str)}; own = cad.fields(p); known = {**words, **own, "REFERENCE": ref, "VALUE": val}
        for _ in range(3): val = re.sub(r"\$\{([^{}]+)\}", lambda m: known.get(m[1], m[0]), val)[:400]
        if not ref or ref[0] == "#" or ref.startswith("REF**") or "board_only" in marks: none.add(ref); continue
        vals[ref] = val
        if {"dnp", "exclude_from_bom"} & marks or cad.kid(p, "dnp"): continue
        no = lambda rx, like=r"(?!https?:).+": next((v.strip() for k, v in own.items() if rx.match(k) and re.fullmatch(like, v.strip(), re.I)), "")
        lines.setdefault((val, str(p[1]).split(":")[-1], no(SHOP, r"C\d+"), no(MAKER)), []).append(ref)
    out = io.StringIO(); w = csv.writer(out, lineterminator="\r\n"); w.writerow(["Comment", "Designator", "Footprint", "LCSC Part #", "Manufacturer Part", "Quantity"])
    for (val, fp, lcsc, mpn), refs in sorted(lines.items(), key=lambda x: natural(min(x[1], key=natural))): refs.sort(key=natural); w.writerow([val, ",".join(refs), fp, lcsc, mpn, len(refs)])
    return out.getvalue(), sum(map(len, lines.values())), vals, none - set(vals)


def placing(text, vals={}, none=()):
    """(KiCad's position file under the headings JLCPCB reads, how many parts are in it). The places and the turns stay KiCad's own. vals, none: as bought() gives them."""
    lines = text.splitlines(); rows = []
    if not lines or lines[0].replace('"', "") != "Ref,Val,Package,PosX,PosY,Rot,Side": raise RuntimeError("KiCad's placement file isn't as expected")
    for l in filter(None, lines[1:]):
        m = PLACED.fullmatch(l)
        if not m: raise RuntimeError("a line of KiCad's placement file can't be read: " + l[:80])
        if m[1] not in none: rows.append([m[1], vals.get(m[1], m[2]), *m.groups()[2:]])
    out = io.StringIO(); w = csv.writer(out, lineterminator="\r\n"); w.writerow(["Designator", "Val", "Package", "Mid X", "Mid Y", "Rotation", "Layer"])
    w.writerows(rows)
    return out.getvalue(), len(rows)


def listed_parts(f, cad, chip):
    """{placing, parts: [a file, how many parts it has]} made from the board f as it is saved, kept with its other drawings."""
    f = Path(f)
    def make():
        if f.stat().st_size > cad.MAX_FILE: raise ValueError("the board file is too big to show")
        pro = cad._siblings(f, ".kicad_pro"); files = [f] + ([pro] if pro else []); sha = cad._sha(files); key = hashlib.sha256(("%s:order2" % sha).encode()).hexdigest()[:24]; d = cad.CACHE / key; done = d / "order.json"
        with chip._turn(cad._lock(key)):
            if not done.is_file():
                cad._look(f); tmp = d.with_name(key + ".tmp"); shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True); raw = tmp / "pos.csv"
                p = cad._run(["pcb", "export", "pos", "-o", str(raw), "--format", "csv", "--units", "mm", "--side", "both", "--exclude-dnp", str(f)], tmp)
                if p.returncode or not raw.is_file(): shutil.rmtree(tmp, ignore_errors=True); raise RuntimeError("KiCad made no placement file: " + (p.stderr or p.stdout).strip()[-300:])
                try: words = {k: v for k, v in json.loads(cad.S.text(pro))["text_variables"].items() if isinstance(v, str)} if pro else {}
                except (ValueError, KeyError, TypeError, AttributeError): words = {}
                kinds, m, vals, none = bought(cad.S.text(f), cad, words); at, n = placing(raw.read_text(encoding="utf-8", errors="replace"), vals, none)
                if cad._sha(files) != sha: shutil.rmtree(tmp, ignore_errors=True); raise cad.Changed()
                (tmp / "placement.csv").write_text(at, encoding="utf-8", newline=""); (tmp / "parts.csv").write_text(kinds, encoding="utf-8", newline=""); (tmp / "order.json").write_text(json.dumps({"placing": n, "parts": m})); shutil.rmtree(d, ignore_errors=True); tmp.rename(d)
            else: os.utime(d)
            n = json.loads(cad.S.text(done)); return {"placing": [d / "placement.csv", n["placing"]], "parts": [d / "parts.csv", n["parts"]]}
    return cad._steady(make)


TURNS = "KiCad counts a part's turns its own way and a factory may count another, so check how the parts sit in its preview before you order."


def order(rel, f, ref, rev, now, save, D, cad, chip, ok, real):
    """What a board is ordered with, at one version. now: made from the board as it is there, else the files kept with it. Without save, what there
    is: {saved: {where, t, gerbers, placing, parts, notes: names} or None}, or for now {made: how many parts}. With save {order: [(name in the zip, path or
    text)], inner: the Gerbers' own zip, set: its [paths], name}: the Gerbers are a zip within the zip, as a factory takes them on their own."""
    def clock(t):   # by the person's own clock, when ~/.hive/zone names one
        try: z = ZoneInfo((D.HOME / ".hive" / "zone").read_text().strip())
        except Exception: z = None
        return datetime.fromtimestamp(t, z)
    clean = lambda s: re.sub(r"[^A-Za-z0-9_.-]+", "_", s); day = lambda t: clock(t).strftime("%Y-%m-%d_%H%M"); stem = clean(f.stem); which = "_" + clean(rev)[:12] if rev else ""
    if now:
        g = D.at(f, rev, ref) if rev or ref else f; t = None if rev or ref else g.stat().st_mtime
        def make():
            was = cad._sha([g]); r = plotted(g, cad, chip, whole=True), listed_parts(g, cad, chip)
            if cad._sha([g]) != was: raise cad.Changed()     # a save between the two: the holes and the parts would be of two boards
            return r
        files, more = cad._steady(make); n = {k: v[1] for k, v in more.items()}
        if not save: return {"made": n}
        said = ["%s, made by KiCad from the board%s." % (f.name, " at version " + rev if rev else " as saved " + clock(t).strftime("%Y-%m-%d %H:%M") if t else ""), "",
                "%s_gerbers.zip: the Gerbers and the drill file" % stem, "%s_placement.csv: where %d parts go" % (stem, n["placing"]), "%s_parts.csv: the parts to buy, %d on a board" % (stem, n["parts"]), "",
                "Every part the board file says to fit is in these. Files saved with the board may leave some out.", "Copper areas that were out of date were filled anew.", TURNS]
        return {"name": stem + (which or "_" + day(t) if which or t else "") + "_fab.zip", "inner": stem + "_gerbers.zip", "set": files, "order": [(stem + "_placement.csv", more["placing"][0]), (stem + "_parts.csv", more["parts"][0]), ("README_download.txt", "\r\n".join(said) + "\r\n")]}
    got = stored(rel, f, ref, rev, D, ok, real, "get" if save else "list")
    if not got or got["bad"] and save:
        if save: raise D.Gone(got["bad"] if got else "no Gerbers are saved with this board")
        return {"saved": None}
    kinds = {k: [p.name for p, x, _ in got["order"] if x == k] for k in ("placing", "parts", "nets", "notes")}
    apart = [(p.name, t) for p, x, t in got["order"] if x in ("placing", "parts") and t and got["t"] and abs(t - got["t"]) > 86400]
    if not save: return {"saved": {"where": got["where"], "t": got["t"], "gerbers": len(got["names"]), "bad": got["bad"], "apart": apart, "left": got["left"], **kinds}}
    packed = len(got["files"]) == 1 and got["files"][0].suffix.lower() == ".zip"
    said = ["%s, the files saved with the board%s." % (f.name, " at version " + rev if rev else ""), "From %s%s" % (got["where"] or "the board's folder", ", saved " + clock(got["t"]).strftime("%Y-%m-%d %H:%M") if got["t"] else ""), "They may be older than the board. The Gerbers tab says whether they still match it."]
    said += [""] + ["No %s is saved with them." % w for k, w in (("placing", "placement file"), ("parts", "parts list")) if not kinds[k]] + (["Read first: " + ", ".join(kinds["notes"])] if kinds["notes"] else [])
    said += ["%s was saved at another time than the Gerbers: %s" % (n, clock(t).strftime("%Y-%m-%d %H:%M")) for n, t in apart] + (["Left out, as they may be another board's or another version's: " + ", ".join(got["left"])] if got["left"] else []) + ["", TURNS]
    inner = got["files"][0].name if packed else stem + "_gerbers.zip"; names, out = {"readme_download.txt", inner.lower()}, []
    for p, _, _ in got["order"]:
        n = next(n for i in itertools.count(1) if (n := p.name if i < 2 else "%s_%d%s" % (p.stem, i, p.suffix)).lower() not in names); names.add(n.lower()); out.append((n, p))
    return {"name": stem + (which or ("_" + day(got["t"]) if got["t"] else "")) + "_saved_fab.zip", "inner": inner, "set": got["files"], "order": out + [("README_download.txt", "\r\n".join(said).rstrip() + "\r\n")]}


def read(files, cad, chip): return chip.once(":gerber%d" % VERSION, files, cad, HERE, "layout", "gerbers.json", "Gerber set")


def view(rel, f, ref, rev, now, D, cad, chip, ok, real):
    """What the Gerbers tab draws: the set kept with the board, or with none (or now) the board plotted as it is. from: which of the two, and where it was found."""
    got = stored(rel, f, ref, rev, D, ok, real); at = {"stored": False}
    if got:
        at = {"stored": not now, "where": got["where"], "names": got["names"][:40], "t": got["t"], "sig": got["sig"], "has": True}
        if got["bad"]: at = {**at, "stored": False, "bad": got["bad"]}
        elif not now:
            try: return {**read(got["files"], cad, chip), "from": at}
            except ValueError as e: at = {**at, "stored": False, "bad": str(e)}   # it can't be drawn: the board can
    return {**read(plotted(D.at(f, rev, ref) if rev or ref else f, cad, chip), cad, chip), "from": at}


def check(rel, f, ref, rev, D, cad, chip, ok, real):
    """Whether the kept set is what the board gives today: compare()'s answer, from the set to a fresh plot. {none} when no set is kept."""
    got = stored(rel, f, ref, rev, D, ok, real)
    if not got: return {"none": True}
    if got["bad"]: raise ValueError(got["bad"])
    names = got["names"] if not got["names"][0].lower().endswith(".zip") else _inside(got["files"][0]); parts = [n.rpartition(".")[0].split("-") for n in names]
    extra = {"-".join(p[i:]) for p in parts for i in range(1, len(p))}; new = plotted(D.at(f, rev, ref) if rev or ref else f, cad, chip, sorted(extra)[:2000]); packs = got["zips"]
    r = chip.once(":gerberdiff%d:%d:%d:%s" % (VERSION, len(got["files"]), len(packs), f.stem), [*got["files"], *new, *packs], cad, HERE, "diff", "gerberdiff.json", "comparison", args=[*got["files"], "--", *new, "--", f.stem, *packs])
    return {**r, "notes": r["notes"] + ["%s is over %d MB, too big to look into" % (n, MAX_SET >> 20) for n in got["big"]], "from": {"where": got["where"], "t": got["t"], "sig": got["sig"]}}


# ---------- a set by itself: a zip of Gerbers, or a Gerber file with the ones beside it ----------
ONE = re.compile(r"\.(gbr|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm1|drl|xln)$", re.I)      # names that are a Gerber's or a drill file's and nothing else's
DRILL = re.compile(r"\.(drl|xln|exc|ncd)$|drill[^/]*(/[^/]*)?\.txt$", re.I)
MOST_SETS = 60


def parted(name): d, _, n = name.replace("\\", "/").rpartition("/"); return d, n


def folders(names):
    """The folders with a board's copper in them, of the files a zip lists. Each is a set: a zip of a whole project has one for each of its boards."""
    by = {}
    for p in names:
        d, n = parted(p)
        if n and n[0] != "." and "__MACOSX" not in p and NAMES.search(n) and not n.lower().endswith(".txt") and front(n) is not None: by.setdefault(d, set()).add(n.lower().rpartition(".")[2])
    return sorted((d for d, ends in by.items() if ends not in ({"sol"}, {"cmp"})), key=lambda d: natural(d.lower()))[:MOST_SETS]     # one of these alone is some other program's file


PLAIN = re.compile(r"(kicad[-_ ]?)?(gerbers?|fab(rication)?|production|manufacturing|outputs?|out|plots?|pcbs?|hardware|hw|boards?|files|src)([-_ ]?files)?", re.I)


def called(dirs):
    """A short name for each of a zip's sets: the last folder on its path that says whose it is, with the ones above it where two are alike."""
    own = [[w for w in ws if not PLAIN.fullmatch(w)] or ws for ws in ([w for w in d.split("/") if w] for d in dirs)]; out = []
    for i, g in enumerate(own):
        n = 1
        while n < len(g) and any(o[-n:] == g[-n:] for j, o in enumerate(own) if j != i): n += 1
        out.append("/".join(g[-n:]))
    return out


def of_folder(names, folder):
    """The files of a zip's list that are of the set in this folder. The only set in a zip may have its drill files in a folder of their own."""
    mine = [p for p in names if parted(p)[0] == folder]
    return mine if any(DRILL.search(p) for p in mine) or len(folders(names)) > 1 else mine + [p for p in names if parted(p)[0] != folder and "__MACOSX" not in p and DRILL.search(p.replace("\\", "/"))]


def together(names, name):
    """The files of a folder that make one set with this one. With several boards' files in it, those are the ones with the same board's name."""
    fs = [n for n in names if n[:1] != "." and NAMES.search(n)]; of = {n: k for n in fs if (k := front(n)) is not None}; ks = set(of.values())
    at = lambda n: of[n] if n in of else max((k for k in ks if starts(n, k)), key=len, default=""); mine = at(name)
    return sorted(n for n in fs if n == name or (at(n) == mine if len(ks) > 1 else not n.lower().endswith(".txt") or at(n) or DRILL.search(n)))


_NAMES = {}
def _list(z):
    """What a zip lists, kept while the zip stays as it is: (its files' names, the folders with a set in them)."""
    try: s = Path(z).stat(); key = str(z), s.st_size, s.st_mtime_ns; r = _NAMES.get(key)
    except OSError: return [], []
    if r is None:
        try: names = [i.filename for i in listed(z)]
        except (Bad, zipfile.BadZipFile, OSError, ValueError, NotImplementedError): names = []
        if len(_NAMES) > 200: _NAMES.clear()
        r = _NAMES[key] = [parted(n)[1] for n in names[:2000]], folders(names)
    return r
def _inside(z): return _list(z)[0]


def is_set(f, named=False):
    """Whether this file is opened as a set of Gerbers. named: go by its name, as the file itself isn't on disk."""
    return bool(ONE.search(f.name)) or f.name.lower().endswith(".zip") and (named or bool(_list(f)[1]))


def alone(rel, f, ref, rev, folder, D, cad, chip, ok, real):
    """A set opened by itself, drawn as view() does. from: {alone, sets: the zip's folders with one, and what each is called, in: the one drawn}, or {alone, names, file} for a
    file and the ones beside it. An older version of a file is drawn without the ones beside it."""
    p = D.at(f, rev, ref) if rev or ref else f
    if f.name.lower().endswith(".zip"):
        some = _list(p)[1]
        if not some: raise D.Gone("there are no Gerbers in this zip")
        at = folder if folder in some else some[0]
        return {**chip.once(":gerber%d:in:%s" % (VERSION, at), [p], cad, HERE, "layout", "gerbers.json", "Gerber set", args=["--in", at, p]), "from": {"alone": True, "sets": [{"in": d, "name": n} for d, n in zip(some, called(some))], "in": at}}
    files, here = [p], rel.rpartition("/")[0]
    if not rev and not ref:
        try: names = [e.name for e in itertools.islice(os.scandir(f.parent), 20000) if e.is_file(follow_symlinks=False)]
        except OSError: names = []
        some = [q for n in together(names, f.name) if n.isprintable() and ok([v for v in (here + "/" + n).split("/") if v]) and (q := real(here + "/" + n)) and q.is_file()]
        if f in some and not limits([(q.name, q.stat().st_size) for q in some]): files = some
    return {**read(files, cad, chip), "from": {"alone": True, "file": f.name, "names": [q.name for q in files][:40]}}


def main(argv):
    """layout OUT [--in FOLDER] PATH..., or diff OUT PATH... -- PATH... -- NAME ZIP...: the zips beside the first set, and the board's name"""
    gc.disable(); out = Path(argv[1])
    try:
        if argv[0] == "layout": r = build(argv[4:], out, argv[3]) if argv[2] == "--in" else build(argv[2:], out)
        else:
            i = argv.index("--"); a, b = argv[2:i], argv[i + 1:]; j = b.index("--"); r = compare(a, b[:j], kept=True); r["zips"] = zipped(a, b[j + 2:], b[j + 1])
    except ValueError as e: r = {"error": str(e)} if isinstance(e, Bad) or type(e) is ValueError else {"error": "these files are damaged"}
    except (LookupError, ArithmeticError, zipfile.BadZipFile, RecursionError, NotImplementedError, RuntimeError): r = {"error": "these files are damaged: they can't be read to the end"}
    (out / "job.json").write_text(json.dumps(r, separators=(",", ":")))


if __name__ == "__main__": main(sys.argv[1:])
