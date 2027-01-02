"""Simulation and measurement data for the page: tables of numbers (.csv .tsv .txt .dat), Touchstone (.sNp), digital waves (.vcd) and
ngspice's .raw, as traces reduced to what a plot can show.

A file is read once, by a job of its own (cad._job), into columns of doubles in the drawing cache; each view after that reads only its own
stretch of them, so zooming into a 50 MB run costs a few ms. A stretch with more samples than the plot has room for keeps the lowest and the
highest value of each step along x, so a spike one sample wide is still there. Standard library only.

series(f, x0, x1, points, cad=, table=, pick=) -> {
  x: {name, unit, log}, range: [first, last] of the whole table, window: [x0, x1] of this answer, exact: every sample in the window is here,
  axes: [[x ...] ...], traces: [{id, name, unit, group, step, bits, dots, x: which of axes, y: [number or null ...]}],
  all: [{id, name, unit, group, min, max, last, settle}] every trace the table has (traces holds those in pick, or the first few),
  tables: [{name, n}], table: which of them this is, values: [[name, value, unit]] for a table of a single point, notes: [text]}"""
import array, csv, gzip, json, math, mmap, os, re, struct, sys, textwrap, zlib
from bisect import bisect_left, bisect_right
from collections import Counter
from datetime import datetime
from pathlib import Path

VERSION = 4
MAX_FILE = 256 * 1024 * 1024
MAX_VALUES = 40_000_000            # numbers kept of one file: 320 MB
MAX_COLS, MAX_EVENTS, MAX_RUNS = 5000, 8_000_000, 100
BLOCK = 64                         # samples to one low and high of the overview
TIMEOUT = 180
HERE = Path(__file__).resolve()
NAN = float("nan")
TEXT = (".csv", ".tsv", ".txt", ".dat")
TOUCH = re.compile(r"\.(?:s(\d{1,2})p|ts)$", re.I)


def kind(name):
    """"table", "touchstone", "vcd", "raw" or None for a file's name."""
    n = str(name).lower()
    if n.endswith(".gz"): n = n[:-3]
    return "touchstone" if TOUCH.search(n) else "vcd" if n.endswith(".vcd") else "raw" if n.endswith(".raw") else "table" if n.endswith(TEXT) else None


# ---------- units ----------
BASE = {"v": "V", "volt": "V", "volts": "V", "a": "A", "amp": "A", "amps": "A", "ampere": "A", "s": "s", "sec": "s", "second": "s", "seconds": "s", "hz": "Hz", "hertz": "Hz", "w": "W", "watt": "W", "watts": "W",
        "f": "F", "h": "H", "ohm": "Ω", "ohms": "Ω", "ω": "Ω", "c": "C", "k": "K", "j": "J", "n": "N", "pa": "Pa", "bar": "bar", "g": "g", "t": "T", "m": "m", "rad": "rad", "b": "B", "sps": "Sps", "bps": "bps"}
WHOLE = {"db": "dB", "dbm": "dBm", "dbc": "dBc", "dbv": "dBV", "dbfs": "dBFS", "dbc/hz": "dBc/Hz", "dbm/hz": "dBm/Hz", "deg": "°", "degree": "°", "degrees": "°", "°": "°", "%": "%", "pct": "%", "percent": "%", "ppm": "ppm", "rpm": "rpm",
         "degc": "°C", "°c": "°C", "min": "min", "in": "in", "lsb": "LSB", "code": "code", "px": "px"}
PREFIX = {"f": "f", "p": "p", "n": "n", "u": "µ", "µ": "µ", "μ": "µ", "m": "m", "c": "c", "k": "k", "K": "k", "M": "M", "G": "G", "g": "G", "T": "T"}
SI = {"V", "A", "s", "Hz", "W", "F", "H", "Ω", "C", "J", "N", "Pa", "m", "g", "T", "B", "Sps", "bps", "S"}


def unit(u, loose=False):
    """A unit as written, in its one form ("volts" -> "V", "mhz" -> "MHz"), or None. loose: from a column's name, where letters are often all small."""
    u = u.strip(); low = u.lower()
    if low in WHOLE: return WHOLE[low]
    if low in BASE: return BASE[low]
    if "/" in u:
        p = [unit(x) for x in u.split("/")]
        return "/".join(p) if len(p) == 2 and all(p) else None
    for b in sorted(BASE, key=len, reverse=True):
        if low.endswith(b) and len(low) == len(b) + 1:
            p = PREFIX.get(u[0]) or PREFIX.get(low[0])
            if p and loose and BASE[b] in ("Hz", "Sps", "bps", "Ω", "W") and p == "m" and u[0] == "m" and b in ("hz", "sps", "bps"): p = "M"
            return p and p + BASE[b]
    return None


def named(head):
    """A column's heading as (name, unit): "Vout (mV)", "Vout [mV]", "vout_mv", "Vout/mV"; v(out) and i(vdd) are a simulator's own names."""
    h = " ".join(str(head).split())[:80]; low = h.lower()
    m = re.fullmatch(r"([VvIi][A-Za-z]{0,2}\(.+\))\s*[\[(]([^()\[\]]{1,12})[\])]", h) or re.fullmatch(r"([VI])\s?\(([munpµk][AV])\)", h)
    if m and unit(m[2]): return m[1], unit(m[2])
    if re.fullmatch(r"[vi][a-z]{0,2}\(.+\)", low): return h, "A" if low[0] == "i" else "dB" if low.startswith("vdb") else "°" if low.startswith("vp(") else "V"
    m = re.fullmatch(r"(.+?)\s*[\[(]([^()\[\]]{1,12})[\])]", h) or re.fullmatch(r"(.+?)\s*[/,]\s*([^\s/]{1,8})", h)
    if m and unit(m[2]): return m[1].strip(), unit(m[2])
    m = re.fullmatch(r"(.+?)[_ ]([A-Za-z%]{1,5})", h)
    if m and len(m[1]) == len(m[2]) == 1 and m[1].lower() not in {"s": "t", "v": "vue", "a": "i", "w": "pq"}.get(m[2].lower(), ""): return h, ""   # x_s, T_a: a letter with its index, not seconds or amperes
    if m and m[2].lower() not in ("m", "k", "g", "t", "n", "h", "b", "j", "f") and unit(m[2], True):
        if m[2].lower() != "c": return m[1], unit(m[2], True)
        if "temp" in low: return m[1], "°C"
    if low in ("time", "t"): return h, "s" if low == "time" else ""
    if low in ("freq", "frequency"): return h, "Hz"
    return h, ""


def say(v, u=""):
    """A value in words: 3.3 mV, 1.2 GHz, 45.1 %."""
    if v is None: return "nothing"
    if u in SI and v and math.isfinite(v):
        e = max(-5, min(4, math.floor(math.log10(abs(v) * (1 + 1e-9)) / 3)))
        return "%.4g %s%s" % (v / 1000.0 ** e, "fpnµm kMGT"[e + 5].strip(), u)
    return ("%.4g %s" % (v, u)).strip()


# ---------- readers: each gives [table], a table is {name, x: (name, unit), xs: array, cols: [{name, unit, ...}], ys: [array]} ----------
class Bound:
    def __init__(self): self.left = MAX_VALUES
    def take(self, n):
        self.left -= n
        if self.left < 0: raise ValueError("this file holds over %d million numbers, more than the page keeps" % (MAX_VALUES // 1_000_000))


def opened(f):
    with open(f, "rb") as s: head = s.read(2)
    return gzip.open(f, "rb") if head == b"\x1f\x8b" else open(f, "rb")


def number(t):
    t = t.strip().strip('"')
    if not t: return NAN
    try: return float(t)
    except ValueError: pass
    if t[-1] == "%": return number(t[:-1])
    if t.lower() in ("na", "n/a", "null", "none", "-", "--"): return NAN
    raise ValueError(t)


def is_num(t):
    try: return number(t) == number(t) and "_" not in t
    except ValueError: return False


def when(t):
    t = t.strip().strip('"')
    if len(t) < 10 or not re.match(r"\d{4}-\d\d-\d\d", t): return None
    try: return datetime.fromisoformat(t).timestamp()
    except ValueError: return None


def pointed(t):
    """A number written 1.234,56 or 0,5 with its point; anything else as it is."""
    return t.replace(".", "").replace(",", ".") if re.fullmatch(r"\s*\"?[-+]?(\d{1,3}(\.\d{3})+|\d*),\d+([eE][-+]?\d+)?\"?\s*", t) else t


def fields(line, d): return next(csv.reader([line], delimiter=d)) if d and '"' in line else line.split(d)


def parted(body):
    """(the sign between the columns, whether numbers are written 0,5) of a table's lines: the reading that makes most of its fields numbers."""
    rows = body[1:][-200:] or body; best = (0, 0, 0), None, False
    for d in (",", "\t", ";", None):
        split = [fields(l, d) for l in rows]; k, times = Counter(map(len, split)).most_common(1)[0]
        if k < 2: continue
        cells = [t.strip() for r in split if len(r) == k for t in r if t.strip()]; comma = [t for t in cells if pointed(t) != t]
        # 1,234 could be a thousand too: outside a table parted by semicolons, a comma is the point only when some number can't be read that way
        dec = bool(comma) and (d == ";" or any(not re.fullmatch(r"[-+]?[1-9]\d{0,2},\d{3}", t) for t in comma)) and not any(re.fullmatch(r"[-+]?\d*\.\d+", t) and not re.fullmatch(r"[-+]?\d{1,3}\.\d{3}", t) for t in cells)
        share = sum(is_num(pointed(t) if dec else t) or when(t) is not None for t in cells) / max(1, len(cells))
        score = round(share, 2) if times * 2 > len(split) else 0, len(fields(body[0], d)) == k, times * min(k, 3)
        if best[1] is None and best[0] == (0, 0, 0) or score > best[0]: best = score, d, dec
    return best[1:]


def finite_x(xs, ys, notes):
    """Both without the rows whose x is no number to draw at (a hole, or endless)."""
    if math.isfinite(sum(xs)): return xs, ys
    on = [i for i, v in enumerate(xs) if math.isfinite(v)]
    if len(on) == len(xs): return xs, ys
    notes.append("%s left out: no place along x" % ("1 row is" if len(xs) - len(on) == 1 else "%d rows are" % (len(xs) - len(on))))
    return array.array("d", [xs[i] for i in on]), [array.array("d", [y[i] for i in on]) for y in ys]


def read_table(f, bound):
    """A table of numbers: which sign parts its columns, where its heading is and which column is x are read off the file itself."""
    with opened(f) as s:
        head = []
        for line in s:
            head.append(line)
            if len(head) >= 400: break
        enc = "utf-16" if head and head[0][:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8"
        if enc == "utf-16": raise ValueError("this table is written in UTF-16; saved again as UTF-8 it can be drawn")
        if b"\0" in b"".join(head[:50]): raise ValueError("this isn't a table of text")
        text = [l.decode("utf-8-sig" if i == 0 else "utf-8", "replace").rstrip("\r\n") for i, l in enumerate(head)]
        body = [l for l in text if l.strip() and l.lstrip()[0] not in "#%*!"]
        if not body: raise ValueError("this file holds no rows of numbers")
        d, dec = parted(body); part = (lambda l: list(map(pointed, fields(l, d)))) if dec else (lambda l: fields(l, d))
        rows = [(i, part(l)) for i, l in enumerate(text) if l.strip() and l.lstrip()[0] not in "#%*!"]
        good = lambda r: sum(map(is_num, r)) + sum(when(t) is not None for t in r[:1])
        width = Counter(len(r) for _, r in rows if good(r)).most_common(1)
        if not width: raise ValueError("this file has no column of numbers to draw")
        width = width[0][0]; most = max(good(r) for _, r in rows if len(r) == width)
        first = next(k for k, (_, r) in enumerate(rows) if len(r) == width and good(r) >= max(1, most * .5)); at = rows[first][0]
        names, units = None, [None] * width
        words = lambda r: len(r) in (width, width - 1) and not any(map(is_num, r)) and any(t.strip() for t in r)
        if first and words(rows[first - 1][1]):
            names = rows[first - 1][1]
            if first > 1 and words(rows[first - 2][1]) and all(unit(t.strip(" ()[]")) or not t.strip() for t in names): units, names = [unit(t.strip(" ()[]")) if t.strip() else None for t in names], rows[first - 2][1]   # a line of names, a line of units
        elif at and text[at - 1].lstrip()[:1] in ("#", "%"):
            c = fields(text[at - 1].lstrip("#% \t"), d); names = c if len(c) == width else None
        names = [(n.strip() or "column %d" % (i + 1)) for i, n in enumerate((names or [""] * width) + [""] * width)][:width]
        cols = [array.array("d") for _ in range(width)]; dated = [False] * width; bad = [0] * width; short = n = 0
        for j in range(width): dated[j] = when(rows[first][1][j]) is not None
        plain = not any(dated); s.seek(0)
        for i, raw in enumerate(s):
            if i < at: continue
            line = raw.decode("utf-8", "replace").strip("\r\n")
            if not line.strip() or line.lstrip()[0] in "#%*!": continue
            r = part(line)
            if len(r) != width:
                if len(r) == width + 1 and not r[-1].strip(): r = r[:-1]
                elif width == len(r) + 1: r = [*r, ""]
                else: short += 1; continue
            try:
                if not plain: raise ValueError
                v = list(map(float, r))
            except ValueError:
                v = []
                for j, t in enumerate(r):
                    if dated[j]: w = when(t); w = NAN if w is None else w
                    else:
                        try: w = number(t)
                        except ValueError: w = NAN; bad[j] += 1
                    v.append(w)
            n += 1
            if n % 4096 == 1: bound.take(4096 * width)
            for c, w in zip(cols, v): c.append(w)
    notes = ["%d lines with another number of columns are left out" % short] if short else []
    keep = [j for j in range(width) if bad[j] <= .5 * n and any(v == v for v in cols[j])]; text_cols = [names[j] for j in range(width) if bad[j] > .5 * n]
    if not keep: raise ValueError("this file has no column of numbers to draw")
    if text_cols: notes.append("not drawn, as they hold words: " + ", ".join(text_cols[:6]) + (" ..." if len(text_cols) > 6 else ""))
    x = keep[0]; xs = cols[x]; xname, xunit = named(names[x]); xunit = units[x] or xunit
    if dated[x]:
        t0 = next(v for v in xs if v == v); xs = array.array("d", [v - t0 for v in xs]); xunit = "s"; notes.append("time runs from " + datetime.fromtimestamp(t0).isoformat(" ", "seconds"))
    along = False
    if len(keep) > 1 and x == 0 and sum(map(math.isfinite, xs)) >= .9 * n:
        said = []; there, rest = finite_x(xs, cols, said); along = rising(there) is not None
        if along: xs, cols, n = there, rest, len(there); notes += said
    if not along: xs = array.array("d", range(1, n + 1)); xname, xunit, x = "row", "", None
    out, ys = [], []
    for j in keep:
        if j == x or (x is not None and cols[j] == cols[x]): continue       # ngspice's wrdata writes x again before each trace
        a, u = named(names[j]); out.append({"name": a, "unit": units[j] or u, "dots": x is None or n < 3}); ys.append(cols[j])
    return [{"name": "", "x": (xname, xunit), "xs": xs, "cols": out, "ys": ys, "notes": notes}]


def rising(xs):
    """[(start, end, +1 or -1)] stretches in which x only rises or only falls, or None when it wanders."""
    out, n, i = [], len(xs), 0
    while i < n - 1:
        j = i
        while j < n - 1 and xs[j + 1] == xs[j]: j += 1
        if j == n - 1: break
        up = xs[j + 1] > xs[j]; k = j + 1
        if up:
            while k < n - 1 and xs[k + 1] >= xs[k]: k += 1
        else:
            while k < n - 1 and xs[k + 1] <= xs[k]: k += 1
        out.append((i, k + 1, 1 if up else -1)); i = k + 1
        if len(out) > MAX_RUNS: return None
    if out and out[-1][1] < n: out[-1] = (out[-1][0], n, out[-1][2])
    again = all(d == out[0][2] and abs(xs[a] - xs[0]) <= 1e-9 * abs(xs[0]) for a, _, d in out)   # each begins where the first did: a sweep of two points, run again
    return out if out and (again or all(b - a >= 3 for a, b, _ in out)) else None


def read_touchstone(f, bound):
    """S (or Y, Z, G, H) parameters as magnitude in dB and phase in degrees, against frequency."""
    n = int(TOUCH.search(str(f).lower().removesuffix(".gz"))[1] or 0); scale, kind_, form = 1e9, "S", "MA"; swap = True; notes = []; vals = array.array("d"); fs = array.array("d"); re_, im = [], []; body = False; need = 1 + 2 * n * n; v2 = False; seen = False; stop = False
    def put(v):
        x = v[0] * scale
        if fs and x <= fs[-1]: return False
        fs.append(x)
        for i in range(n * n):
            a, b = v[1 + 2 * i], v[2 + 2 * i]
            if form == "RI": m = math.hypot(a, b); p = math.degrees(math.atan2(b, a)); m = 20 * math.log10(m) if m else NAN
            elif form == "DB": m, p = a, b
            else: m, p = (20 * math.log10(abs(a)) if a else NAN), (b if a >= 0 else b + 180)
            re_[i].append(m); im[i].append((p + 180) % 360 - 180 if p != 180 else 180.0)
        return True
    with opened(f) as s:
        for raw in s:
            line = raw.decode("latin-1").split("!")[0].strip()
            if not line or stop: continue
            if line[0] == "#":
                if seen: continue
                seen = True; o = line[1:].upper().split(); scale = next((k for u, k in (("GHZ", 1e9), ("MHZ", 1e6), ("KHZ", 1e3), ("HZ", 1)) if u in o), 1e9)
                kind_ = next((t for t in o if t in ("S", "Y", "Z", "G", "H")), "S"); form = next((t for t in o if t in ("RI", "MA", "DB")), "MA"); continue
            if line[0] == "[":
                v2 = True; k, _, v = line[1:].partition("]"); k = k.strip().lower(); v = v.strip()
                if k == "number of ports" and v.isdigit(): n = int(v); need = 1 + 2 * n * n
                elif k == "two-port data order": swap = v.upper().startswith("21")
                elif k == "matrix format" and v.upper() not in ("FULL", ""): raise ValueError("this Touchstone file holds half a matrix ([Matrix Format] %s), which isn't read yet" % v[:20])
                elif k == "network data": body = True
                elif k in ("noise data", "end"): stop = True
                continue
            if v2 and not body: continue                                    # reference impedances and the like
            if not n: raise ValueError("this Touchstone file doesn't say how many ports it has")
            if not re_: re_, im = [array.array("d") for _ in range(n * n)], [array.array("d") for _ in range(n * n)]
            try: v = array.array("d", map(float, line.split()))
            except ValueError: raise ValueError("this Touchstone file has a line that isn't numbers: " + line[:60]) from None
            if n == 2 and fs and not vals and len(v) == 5 and v[0] * scale <= fs[-1]: notes.append("the noise table isn't drawn"); break   # its frequencies begin again
            vals.extend(v)
            while len(vals) >= need:
                bound.take(need)
                if not put(vals[:need]): stop = True; notes.append("its frequencies go back after %s; what follows isn't drawn" % say(fs[-1], "Hz")); break
                del vals[:need]
    if vals and not stop: notes.append("its last line is cut short")
    if not fs: raise ValueError("this Touchstone file holds no data")
    cols, ys = [], []
    for i in range(n * n):
        r, c = divmod(i, n)
        if n == 2 and swap: r, c = c, r                                     # two ports alone are written S11 S21 S12 S22
        name = kind_ + ("%d%d" if n < 10 else "%d,%d") % (r + 1, c + 1)
        cols += [{"name": name, "unit": "dB", "key": (0, r != c, c, r)}, {"name": name + " phase", "unit": "°", "key": (1, r != c, c, r)}]; ys += [re_[i], im[i]]
    order = sorted(range(len(cols)), key=lambda i: cols[i].pop("key"))
    return [{"name": "", "x": ("frequency", "Hz"), "xs": fs, "cols": [cols[i] for i in order], "ys": [ys[i] for i in order], "notes": notes}]


TYPES = {"voltage": "V", "current": "A", "time": "s", "frequency": "Hz", "capacitance": "F", "charge": "C", "resistance": "Ω", "impedance": "Ω", "admittance": "S", "temp-sweep": "°C", "temperature": "°C", "power": "W", "phase": "°", "decibel": "dB",
         "onoise-spectrum": "V/√Hz", "inoise-spectrum": "V/√Hz", "sqrt": "", "notype": ""}


def read_raw(f, bound):
    """ngspice's raw file: one plot after another, each with its own heading, in binary or as text, real or complex."""
    out = []
    with opened(f) as s:
        if s.read(4)[1:2] == b"\0": raise ValueError("this raw file is LTspice's, which isn't read yet; its File > Export writes a text file that is")
        s.seek(0)
        while True:
            h, names, how = {}, [], None
            for raw in s:
                line = raw.decode("utf-8", "replace").rstrip("\r\n"); k, _, v = line.partition(":"); k = k.strip().lower()
                if k in ("binary", "values"): how = k; break
                if k == "variables" and not v.strip():
                    for _ in range(int(h.get("no. variables", 0))): names.append(s.readline().decode("utf-8", "replace").split())
                elif v or k: h[k] = v.strip()
                if len(h) > 200: raise ValueError("this isn't a simulator's raw file")
            if how is None:
                if not out: raise ValueError("this isn't a simulator's raw file")
                return out
            nv = len(names); want = int((h.get("no. points", "").split() or ["0"])[0]); live = want == 0; cx = "complex" in h.get("flags", "").lower(); wide = 2 if cx else 1
            if not nv or any(len(x) < 3 for x in names) or nv > MAX_COLS: raise ValueError("this raw file's list of variables can't be read" if nv <= MAX_COLS else "this raw file holds %d variables, more than the page keeps" % nv)
            cols = [array.array("d") for _ in range(nv * wide)]; got = 0
            if how == "binary":
                row = nv * wide * 8; step = max(1, (4 << 20) // row)
                while live or got < want:                                       # ngspice writes the count when it is done: until then it is 0, and the points so far run to the end of the file
                    b = s.read(row * (step if live else min(step, want - got))); k = len(b) // row
                    if not k: break
                    bound.take(k * nv * wide); a = array.array("d"); a.frombytes(b[:k * row])
                    if sys.byteorder == "big": a.byteswap()
                    for i, c in enumerate(cols): c.extend(a[i::nv * wide])
                    got += k
            else:
                i = 0; total = want * nv
                while live or i < total:
                    line = s.readline()
                    if not line or live and line[-1:] != b"\n": break
                    t = line.split()
                    if not t: continue
                    v = t[-1]
                    if cx: a, _, b = v.partition(b","); cols[2 * (i % nv)].append(float(a)); cols[2 * (i % nv) + 1].append(float(b or 0))
                    else: cols[i % nv].append(float(v))
                    i += 1
                    if i % 4096 == 1: bound.take(4096 * wide)
                got = i // nv
                for c in cols: del c[got:]
            notes = ["the run was cut short: %s of its %s points are here" % (format(got, ","), format(want, ","))] if got < want else ["the run was still going, or was stopped, when this was read: its first %s points are here" % format(got, ",")] if live and got else []
            if not got: raise ValueError("this raw file's plot %s holds no points" % h.get("plotname", ""))
            u = lambda i: TYPES.get(names[i][2].lower(), "") if names[i][2].lower() in TYPES else named(names[i][1])[1]
            heads, ys = [], []
            for i in range(1 if got > 1 else 0, nv):
                name = names[i][1]
                if not cx: heads.append({"name": name, "unit": u(i)}); ys.append(cols[i]); continue
                a, b = cols[2 * i], cols[2 * i + 1]
                m = array.array("d", [20 * math.log10(z) if z else NAN for z in map(math.hypot, a, b)]); p = array.array("d", [math.degrees(math.atan2(q, r)) for r, q in zip(a, b)])
                heads += [{"name": name, "unit": "dB"}, {"name": name + " phase", "unit": "°"}]; ys += [m, p]
            out.append({"name": h.get("plotname", ""), "x": (names[0][1], u(0)), "xs": cols[0] if got > 1 else array.array("d", [0]), "cols": heads, "ys": ys, "notes": notes})


def read_vcd(f, bound):
    """Digital waves: each signal against its own times, which are when it changed."""
    ids, names, scope = {}, [], []; tick = 1e-9; now = 0; events = 0; notes = []
    with opened(f) as s:
        words = []; word = None                                            # the heading: $keyword ... $end, over as many lines as it likes
        for raw in s:
            for t in raw.decode("latin-1").split():
                if word is None:
                    if t[0] != "$": raise ValueError("this isn't a VCD file")
                    word, words = t[1:], []
                elif t == "$end":
                    if word == "timescale":
                        m = re.fullmatch(r"(\d+)\s*([munpf]?s)", " ".join(words).strip())
                        if m: tick = int(m[1]) * {"s": 1, "ms": 1e-3, "us": 1e-6, "ns": 1e-9, "ps": 1e-12, "fs": 1e-15}[m[2]]
                    elif word == "scope": scope.append(words[-1] if words else "")
                    elif word == "upscope": scope and scope.pop()
                    elif word == "var" and len(words) >= 4:
                        kind_, size, code, name = words[0], words[1], words[2], "".join(words[3:])
                        if code not in ids and len(ids) < MAX_COLS: ids[code] = (array.array("d"), array.array("d"), kind_, int(size) if size.isdigit() else 1, ".".join([*scope, name])); names.append(code)
                    word = "end" if word == "enddefinitions" else None
                    if word == "end": break
                else: words.append(t)
            if word == "end": break
        if not ids: raise ValueError("this VCD file names no signals")
        put = {c: (v[0].append, v[1].append) for c, v in ids.items()}; code = {"0": 0.0, "1": 1.0, "h": 1.0, "H": 1.0, "l": 0.0, "L": 0.0}; get = code.get; t = 0.0
        for raw in s:
            line = raw.decode("latin-1").strip()
            if not line: continue
            c = line[0]
            if c == "#":
                try: now = int(line[1:]); t = now * tick
                except ValueError: pass
                continue
            if c in "01xXzZhHlLuUwW-": p, v = put.get(line[1:].strip()), get(c, NAN)
            elif c in "bB":
                bits, _, name = line[1:].partition(" "); p = put.get(name.strip())
                try: v = float(int(bits, 2))
                except (ValueError, OverflowError): v = NAN
            elif c in "rR":
                num, _, name = line[1:].partition(" "); p = put.get(name.strip())
                try: v = float(num)
                except ValueError: v = NAN
            else: continue                                                  # $dumpvars and its $end, comments
            if p is None: continue
            p[0](t); p[1](v); events += 1
            if events >= MAX_EVENTS: notes.append("read up to %s, where %d million changes were reached" % (say(t, "s"), MAX_EVENTS // 1_000_000)); break
    bound.take(events * 2); end = now * tick; paths = [ids[c][4].split(".") for c in names]
    cut = 0
    while all(len(p) > cut + 1 for p in paths) and len({p[cut] for p in paths}) == 1: cut += 1
    cols, ys, xs = [], [], []
    for c, p in zip(names, paths):
        x, y, k, size, _ = ids[c]
        if not len(x): continue
        if x[-1] < end: x.append(end); y.append(y[-1])                      # the last value held to the end of the run
        real = k in ("real", "realtime"); cols.append({"name": ".".join(p[cut:]), "unit": "", "step": True, "bits": 0 if real else size}); xs.append(x); ys.append(y)
    if not cols: raise ValueError("no signal changes in this VCD file")
    if any(c["bits"] > 53 for c in cols): notes.append("buses wider than 53 bits are drawn to 16 digits")
    return [{"name": "", "x": ("time", "s"), "xs": xs, "cols": cols, "ys": ys, "notes": notes}]


# ---------- the columns ----------
def split_runs(t):
    """A sweep inside a sweep starts x again: each stretch becomes traces of its own. An x that wanders gives way to the row's number."""
    xs = t["xs"]
    if type(xs) is list or len(xs) < 2: return t
    runs = rising(xs)
    if runs is None:
        t["cols"].insert(0, {"name": t["x"][0], "unit": t["x"][1]}); t["ys"].insert(0, xs); t["notes"].append("%s goes back and forth, so the rows are drawn in their order" % t["x"][0])
        t["x"] = ("row", ""); t["xs"] = array.array("d", range(1, len(xs) + 1)); return t
    if len(runs) == 1:
        if runs[0][2] < 0: t["xs"] = xs[::-1]; t["ys"] = [y[::-1] for y in t["ys"]]
        return t
    cols, ys, axes = [], [], []; cuts = [xs[a:b][::d] for a, b, d in runs]
    for c, y in zip(t["cols"], t["ys"]):
        for k, (a, b, d) in enumerate(runs): cols.append({**c, "name": "%s, run %d" % (c["name"], k + 1), "run": k}); ys.append(y[a:b][::d]); axes.append(cuts[k])
    t.update(cols=cols, ys=ys, xs=axes); t["notes"].append("%s starts again %d times: each stretch is a run of its own" % (t["x"][0], len(runs) - 1)); return t


def groups(cols):
    """Which pane each trace belongs to: its unit's; traces without one share a pane only when their sizes are alike."""
    loose = []
    for c in cols:
        if c.get("bits"): c["group"] = "digital"
        elif c["unit"]: c["group"] = c["unit"]
        else:
            big = max(abs(c["min"] or 0), abs(c["max"] or 0)); e = math.log10(big) if big else None
            k = next((i for i, g in enumerate(loose) if e is None or g is None or abs(g - e) <= 1.3), None)
            if k is None: loose.append(e); k = len(loose) - 1
            c["group"] = "#%d" % (k + 1)


def overview(y):
    """(lows, highs) of each BLOCK samples, and whether any are missing. An endless value counts as missing."""
    gaps = not math.isfinite(sum(y))
    if gaps: y[:] = array.array("d", [v if math.isfinite(v) else NAN for v in y]); gaps = any(v != v for v in y)
    lo, hi = array.array("d"), array.array("d"); n = len(y)
    for i in range(0, n, BLOCK):
        s = y[i:i + BLOCK]
        if gaps: s = [v for v in s if v == v] or [NAN]
        lo.append(min(s)); hi.append(max(s))
    return lo, hi, gaps


def settled(x, y, lo, hi, last, swing):
    """From when on y stays within 2 % of its swing round its last value, or None when it never rests (or never moved)."""
    if not swing or last is None: return None
    a, b = last - .02 * swing, last + .02 * swing; i = len(lo) - 1
    while i >= 0 and lo[i] >= a and hi[i] <= b: i -= 1
    if i < 0: return None
    k = min(len(y), (i + 1) * BLOCK) - 1
    while k >= 0 and a <= y[k] <= b: k -= 1
    if k + 1 >= len(y) or x[-1] - x[k + 1] < .1 * (x[-1] - x[0]): return None
    return x[k + 1]


def log_like(x, name):
    """Whether the points lie evenly on a logarithmic axis: an AC sweep by decades."""
    n = len(x); return n > 4 and x[0] > 0 and x[-1] / x[0] >= 10 and x[n // 2] < .5 * (x[0] + x[-1]) * .5


def columns(f, out):
    """The job: every table of f as doubles in out/cols.bin, and where each column lies."""
    k = kind(Path(f).name); bound = Bound(); tables = {"table": read_table, "touchstone": read_touchstone, "raw": read_raw, "vcd": read_vcd}[k](f, bound); at = 0; made = []
    with open(Path(out) / "cols.bin.tmp", "wb") as w:
        def put(a):
            nonlocal at
            if a.typecode != "d": a = array.array("d", a)
            w.write(a.tobytes()); at += len(a); return at - len(a)
        for t in tables:
            if type(t["xs"]) is not list and len(t["xs"]) > 1: t["xs"], t["ys"] = finite_x(t["xs"], t["ys"], t["notes"])
            if not len(t["xs"]): raise ValueError("this file's %s holds no number to draw along" % t["x"][0])
            t = split_runs(t); each = type(t["xs"]) is list; seen = {}; cols = []
            for i, (c, y) in enumerate(zip(t["cols"], t["ys"])):
                x = t["xs"][i] if each else t["xs"]
                if id(x) not in seen: seen[id(x)] = put(x)
                lo, hi, gaps = overview(y); real = [v for v in lo if v == v]; mn = min(real) if real else None; mx = max((v for v in hi if v == v), default=None)
                last = next((v for v in reversed(y) if v == v), None); step = bool(c.get("step"))
                cols.append({"id": i, "name": c["name"], "unit": c["unit"], "step": step, "bits": c.get("bits", 0), "dots": bool(c.get("dots")), "run": c.get("run", 0), "x": seen[id(x)], "o": put(y), "n": len(y), "b": put(lo), "h": put(hi), "nb": len(lo), "gaps": gaps,
                             "min": mn, "max": mx, "last": last, "settle": None if step or gaps or t["x"][1] != "s" else settled(x, y, lo, hi, last, mx - mn)})
                t["ys"][i] = None
            groups(cols); ends = [(x[0], x[-1]) for x in (t["xs"] if each else [t["xs"]])]; a, b = min(e[0] for e in ends), max(e[1] for e in ends); one = t["xs"][0] if each else t["xs"]
            made.append({"name": t["name"], "x": {"name": t["x"][0], "unit": t["x"][1], "log": not each and t["x"][1] != "s" and log_like(one, t["x"][0])}, "range": [a, b], "n": max(c["n"] for c in cols), "cols": cols, "notes": t["notes"]})
    os.replace(Path(out) / "cols.bin.tmp", Path(out) / "cols.bin")
    return {"v": VERSION, "kind": "series", "name": Path(f).name, "tables": made}


# ---------- a view ----------
class Table:
    """One file's columns, read in place."""
    def __init__(self, d, cad): self.f = cad.S.src(d / "cols.bin", d); self.m = mmap.mmap(self.f.fileno(), 0, access=mmap.ACCESS_READ); self.v = memoryview(self.m).cast("d")
    def __enter__(self): return self
    def __exit__(self, *_): self.v.release(); self.m.close(); self.f.close()

    def cuts(self, c, x0, x1, points, log=False):
        """Where the window's steps along x begin, as places in the column: [i0 ... i1]; every sample when there are few."""
        x = self.v[c["x"]:c["x"] + c["n"]]; n = c["n"]
        i0, i1 = max(0, bisect_left(x, x0) - 1), min(n, bisect_right(x, x1) + 1)      # a sample each side of the window, so the line runs on past it
        if i1 - i0 <= 2 * points: return x, i0, i1, None
        k = (x1 / x0) ** (1 / points) if log and x0 > 0 else 0; out = [i0]; at = i0
        for j in range(1, points + 1):
            at = bisect_right(x, x0 * k ** j if k else x0 + (x1 - x0) * j / points, at, i1)
            if at > out[-1]: out.append(at)
        if out[-1] < i1: out.append(i1)
        return x, i0, i1, out

    def span(self, c, a, b):
        """(lowest, highest) of samples a to b."""
        o = c["o"]
        if b - a <= 4 * BLOCK: s = self.v[o + a:o + b].tolist()
        else:
            p, q = -(-a // BLOCK), b // BLOCK; e, f = self.v[c["b"] + p:c["b"] + q].tolist(), self.v[c["h"] + p:c["h"] + q].tolist()
            s = e + f + self.v[o + a:o + p * BLOCK].tolist() + self.v[o + q * BLOCK:o + b].tolist()
        if c["gaps"]: s = [v for v in s if v == v]
        return (min(s), max(s)) if s else (NAN, NAN)


def tidy(v, digits):
    f = ("%%.%dg" % digits).__mod__
    return [None if a != a else int(a) if a.is_integer() and -1e15 < a < 1e15 else float(f(a)) for a in v]


def reduce(t, c, x, i0, i1, cuts):
    """(x, y) of one trace in a window: its samples, or the lowest and highest of each step, in the order the trace runs."""
    v, o = t.v, c["o"]
    if cuts is None: return x[i0:i1].tolist(), v[o + i0:o + i1].tolist()
    ys, xs = [], []
    for a, b in zip(cuts, cuts[1:]):
        p, q = v[o + a], v[o + b - 1]
        if b - a <= 2: ys.append(p); ys.append(q); continue
        lo, hi = t.span(c, a, b); up = p <= q
        ys.append(lo if up else hi); ys.append(hi if up else lo)
    return None, ys


def reduce_steps(t, c, x, i0, i1, cuts):
    """The same for a trace that holds its value between changes: where many changes fall in one step, its lowest, highest and the value it leaves with."""
    v, o = t.v, c["o"]; xs, ys = [], []
    for a, b in zip(cuts, cuts[1:]):
        if b - a <= 4: xs += x[a:b].tolist(); ys += v[o + a:o + b].tolist(); continue
        lo, hi = t.span(c, a, b); xs += (x[a], x[a], x[b - 1]); ys += (lo, hi, v[o + b - 1])
    return xs, ys


def first_few(cols, each=8, total=16):
    """The traces a table opens with: the names of the top level first, no more to a pane than can be told apart."""
    deep = lambda c: (c["name"].count(".") + 4 * ("#" in c["name"] or "@" in c["name"])) if c["group"] != "digital" else 0
    n, out = Counter(), []
    for c in sorted(cols, key=lambda c: (deep(c), c["id"])):
        if n[c["group"]] < (total if c["group"] == "digital" else each) and len(out) < total and len(n) <= 5: n[c["group"]] += 1; out.append(c["id"])
    return sorted(out)


def _columns(f, cad):
    from chipfile import once
    f = Path(f); k = kind(f.name)
    if k is None: raise ValueError("not data this viewer reads (.csv, .tsv, .txt, .dat, .sNp, .vcd, .raw)")
    if f.stat().st_size > MAX_FILE: raise ValueError("this file is over %d MB, more than the page reads" % (MAX_FILE >> 20))
    r = once(":sim%d" % VERSION, [f], cad, HERE, "columns", "cols.json", "file", TIMEOUT)
    return r, cad.CACHE / r["key"]


def series(f, x0=None, x1=None, points=2000, cad=None, table=None, pick=None):
    r, d = _columns(f, cad); table = next((i for i, t in enumerate(r["tables"]) if t["n"] > 1), 0) if table is None else table   # a sweep before a list of single values
    points = max(50, min(4000, int(points))); table = max(0, min(len(r["tables"]) - 1, int(table))); tab = r["tables"][table]; cols = tab["cols"]; lo, hi = tab["range"]; x = tab["x"]
    show = [i for i in dict.fromkeys(pick) if 0 <= i < len(cols)][:64] if pick is not None else first_few(cols)
    a, b = (lo if x0 is None else float(x0)), (hi if x1 is None else float(x1))
    if not (math.isfinite(a) and math.isfinite(b)) or b < a: raise ValueError("that stretch can't be drawn")
    a, b = max(lo, min(a, hi)), max(lo, min(b, hi))
    out = {"v": VERSION, "kind": "series", "key": r["key"], "name": r["name"], "x": x, "range": [lo, hi], "window": [a, b], "table": table, "tables": [{"name": t["name"] or "Table %d" % (i + 1), "n": t["n"]} for i, t in enumerate(r["tables"])],
           "n": tab["n"], "all": [{**{k: c[k] for k in ("id", "name", "unit", "group", "settle")}, **dict(zip(("min", "max", "last"), tidy([NAN if c[k] is None else c[k] for k in ("min", "max", "last")], 7)))} for c in cols], "notes": tab["notes"], "axes": [], "traces": [], "exact": True}
    if tab["n"] == 1: out["values"] = [[c["name"], *tidy([NAN if c["last"] is None else c["last"]], 7), c["unit"]] for c in cols]; return out
    with Table(d, cad) as t:
        axes, shared = {}, {}
        for i in show:
            c = cols[i]
            if c["x"] not in shared: shared[c["x"]] = t.cuts(c, a, b, points, x["log"])
            w = shared[c["x"]]; xs, ys = (reduce_steps if c["step"] and w[3] else reduce)(t, c, *w); at = c["x"] if not c["step"] or w[3] is None else ("own", i)
            if w[3]: out["exact"] = False
            if at not in axes:
                if xs is None:                                              # a step's two values stand at its first sample and half way to its last
                    xv = w[0]; xs = [v for p, q in zip(w[3], w[3][1:]) for v in ((xv[p], xv[q - 1]) if q - p <= 2 else (xv[p], xv[(p + q) // 2]))]
                axes[at] = len(out["axes"]); out["axes"].append(tidy(xs, 12))
            out["traces"].append({**{k: c[k] for k in ("id", "name", "unit", "group", "step", "bits", "dots")}, "x": axes[at], "y": tidy(ys, 7)})
        for w in shared.values(): w[0].release()
    return out


# ---------- what changed between two ----------
def apart(ta, a, tb, b, tol):
    """The first and the last x at which two traces are further apart than tol, on 400 steps of the stretch both have; None when nowhere."""
    x0, x1 = (max(t.v[c["x"]] for t, c in ((ta, a), (tb, b))), min(t.v[c["x"] + c["n"] - 1] for t, c in ((ta, a), (tb, b)))); n = 400
    if x1 <= x0: return None
    def bands(t, c):
        x = t.v[c["x"]:c["x"] + c["n"]]; out, at = [], max(0, bisect_right(x, x0) - 1)
        for j in range(1, n + 1):
            i = max(at + 1, min(c["n"], bisect_right(x, x0 + (x1 - x0) * j / n, at)))
            s = t.span(c, at, min(c["n"], i + (0 if c["step"] else 1))); out.append(s); at = i - 1
        x.release(); return out
    off = [j for j, (p, q) in enumerate(zip(bands(ta, a), bands(tb, b))) if (p[0] == p[0]) != (q[0] == q[0]) or abs(p[0] - q[0]) > tol or abs(p[1] - q[1]) > tol]
    return (x0 + (x1 - x0) * off[0] / n, x0 + (x1 - x0) * (off[-1] + 1) / n, len(off) / n) if off else None


def word(v, bits):
    """A digital signal's value as the plot writes it: 1, or 0x3F for a bus."""
    return "0x%0*X" % ((bits + 3) // 4, int(v)) if 3 < bits < 54 and v >= 0 and v == int(v) else "%g" % v


def diff(fa, fb, cad=None):
    """{changes: [{kind, what, id, table, where: [x0, x1] or None, lines: [[name, before, after]], note}], same, count, notes}: only the traces that changed."""
    (ra, da), (rb, db) = _columns(fa, cad), _columns(fb, cad); rows, same, notes = [], 0, []
    names = [t["name"] for t in ra["tables"]]; pairs = []
    for j, t in enumerate(rb["tables"]):
        i = next((i for i, n in enumerate(names) if n == t["name"]), None)
        if i is None and len(names) == len(rb["tables"]) == 1: i = 0   # one each: the same plot, whatever it is called now
        if i is None: notes.append("the plot %s is new" % (t["name"] or j + 1))
        else: names[i] = None; pairs.append((i, j))
    notes += ["the plot %s is gone" % n for n in names if n is not None]
    with Table(da, cad) as ta, Table(db, cad) as tb:
        for i, j in pairs:
            A, B = ra["tables"][i], rb["tables"][j]; x = B["x"]; old = {c["name"]: c for c in A["cols"]}
            if A["x"]["name"] != x["name"] or A["x"]["unit"] != x["unit"]: notes.append("one is drawn against %s, the other against %s" % (A["x"]["name"], x["name"]))
            elif B["n"] > 1 and any(abs(p - q) > 1e-6 * (abs(p) + abs(q)) for p, q in zip(A["range"], B["range"])): notes.append("%s runs from %s to %s, before from %s to %s" % (x["name"], *(say(v, x["unit"]) for v in (*B["range"], *A["range"]))))
            for c in B["cols"]:
                p = old.pop(c["name"], None)
                if p is None: rows.append({"kind": "add", "what": c["name"], "id": c["id"], "table": j, "where": None, "lines": [], "note": "new", "_": 9}); continue
                if None in (p["min"], c["min"]):
                    if p["min"] != c["min"]: rows.append({"kind": "mod", "what": c["name"], "id": c["id"], "table": j, "where": None, "lines": [], "note": "has values now" if p["min"] is None else "has no values now", "_": 8})
                    else: same += 1
                    continue
                if p["unit"] != c["unit"]:
                    rows.append({"kind": "mod", "what": c["name"], "id": c["id"], "table": j, "where": None, "lines": [[n, say(p[k], p["unit"]), say(c[k], c["unit"])] for n, k in (("Final value", "last"), ("Lowest", "min"), ("Highest", "max"))], "note": "in %s now, %s before" % (c["unit"] or "no unit", p["unit"] or "no unit"), "_": 7}); continue
                sp, sc = p["max"] - p["min"], c["max"] - c["min"]; size = max(sp, sc) or max(abs(p["max"]), abs(c["max"])); tol = .5 if c["bits"] else max(.005 * size, 1e-12 * max(abs(p["max"]), abs(c["max"]))); u = c["unit"]; lines = []
                for name, was, now in (("Final value", p["last"], c["last"]), ("Lowest", p["min"], c["min"]), ("Highest", p["max"], c["max"]), ("Peak to peak", sp, sc)):
                    if B["n"] == 1 and name != "Final value": continue
                    if abs(was - now) > tol: lines.append(["Value" if B["n"] == 1 else name, say(was, u), say(now, u)])
                if c["bits"] and lines: lines = [[n, word(q, c["bits"]), word(w, c["bits"])] for n, q, w in (("Final value", p["last"], c["last"]), ("Lowest", p["min"], c["min"]), ("Highest", p["max"], c["max"])) if q != w]
                long = max(A["range"][1] - A["range"][0], B["range"][1] - B["range"][0]); s, e = p["settle"], c["settle"]
                if (s is None) != (e is None) and x["unit"] == "s" and B["n"] > 1 and not c["step"]: lines.append(["Settles", *("never" if v is None else "at " + say(v, "s") for v in (s, e))]) if sp > 0 and sc > 0 and lines else None
                elif s is not None and abs(s - e) > .01 * long: lines.append(["Settles", "at " + say(s, "s"), "at " + say(e, "s")])
                off = apart(ta, p, tb, c, .5 if c["bits"] else max(4 * tol, 1e-300)) if min(p["n"], c["n"]) > 1 and A["x"]["unit"] == x["unit"] else None
                if not lines and not off: same += 1; continue
                note = "" if not off else "differs all along" if off[2] > .9 else "differs between %s and %s" % (say(off[0], x["unit"]), say(off[1], x["unit"]))
                worst = max([abs(p["last"] - c["last"]), abs(p["min"] - c["min"]), abs(p["max"] - c["max"])]) / size if size else 0
                rows.append({"kind": "mod", "what": c["name"], "id": c["id"], "table": j, "where": [*tidy(off[:2], 7)] if off else None, "lines": lines, "note": note, "_": worst})
            rows += [{"kind": "del", "what": n, "id": None, "table": j, "where": None, "lines": [], "note": "gone", "_": 9} for n in old]
    rows.sort(key=lambda r: -r.pop("_"))
    return {"v": VERSION, "kind": "seriesdiff", "changes": rows[:200], "count": len(rows), "more": max(0, len(rows) - 200), "same": same, "notes": notes}


def _reported(up, folder):
    """A board's own report of its simulations, <board>/reports/sim.json: [(an input in folder, its part of the report)]. An input is named by its path,
    written from the board or from a folder above it, with either slash. When the whole path
    leads to a file from the board, it is that one and no namesake. Only a name alone, from a run in the inputs' folder, is taken to be kicad/sims."""
    p = up / "reports/sim.json"
    if p.is_symlink() or p.parent.is_symlink() or not p.is_file() or p.stat().st_size >= 1 << 20: return None, []
    rep = json.loads(p.read_text(errors="replace")); here = folder.relative_to(up).parts; got = []
    for b in rep["testbenches"]:
        *at, n = str(b.get("cir") or "").replace("\\", "/").removeprefix("./").split("/"); at = at or ["kicad", "sims"]
        if n.endswith(".cir") and ".." not in at and tuple(at[len(at) - len(here):]) == here and (up.joinpath(*at) == folder or not up.joinpath(*at, n).is_file()): got.append((n[:-4], b))
    return rep, got


def _told(rep, n, b, row):
    """What a report says of one input: how it went, which limit it broke, then the numbers."""
    mine = [str(v["msg"]).removeprefix(f"{n}.cir: ") for v in rep.get("violations") or [] if isinstance(v, dict) and v.get("msg") and str(v.get("testbench") or "").removesuffix(".cir") == n]
    return [str(b.get("status", "")), *mine, *(row(k, v) for k, v in (b.get("measures") or {}).items())]


def results(folder, clean, top=None):
    """What simulations left as text for the inputs in a folder: {the input's name without .cir: {file, text}}, file as seen from the folder.
    Beside them are read <name>.report.json, and the part about that input in an out*.txt or result*.txt: what stands under "== <name>", or the lines that begin with its name or tell of <name>.cir.
    An input with none of those has its part of the nearest reports/sim.json above it (_reported), looked for below top and no higher than its repo.
    clean hides keys, as in the file itself: before a line is taken apart, since the words that give a key away may not stand beside it after that."""
    out = {}; row = lambda k, v: "  {0:<16} {2}".format(*clean(f"{k}: {v}").partition(": "))
    try:
        fs = sorted((e for e in os.scandir(folder) if e.is_file(follow_symlinks=False)), key=lambda e: e.name); names = {e.name[:-4] for e in fs if e.name.endswith(".cir")}
        logs = [e for e in fs if e.stat().st_size < 1 << 20 and re.fullmatch(r"(out|results?)\b.*\.txt|out_.*\.txt|.*\.report\.json", e.name, re.I)][:200] if names else []
    except OSError: return out
    for e in logs:
        try:
            t = Path(e.path).read_text(errors="replace"); got = {}
            if e.name.endswith(".json"):
                rep = json.loads(t)
                for b in rep["testbenches"]:
                    n = str(b.get("cir") or b["name"]).removesuffix(".cir"); got[n] = _told(rep, n, b, row)
            else:
                on = None
                for l in clean(t).splitlines():
                    if m := re.match(r"==+\s*(\S+)", l): on = m[1].removesuffix(".cir"); continue
                    if on in names: got.setdefault(on, []).append(l); continue
                    w = l.split(); n = next((x for x in (w[:1] + [y.rstrip(":").removesuffix(".cir") for y in w if y.rstrip(":").endswith(".cir")]) if x in names), None)
                    if not n: continue
                    a, mid, b = l.strip().removeprefix(n).partition("{") if w[0] == n and w[-1].endswith("}") else ("", "", "")   # name  words {'t90': 0.2, ...}
                    got.setdefault(n, []).extend([a.strip(), *(row(k, v) for k, v in re.findall(r"'([^']+)': ([^,}]+)", b))] if mid else [l.strip()])
        except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError): continue
        for n, ls in got.items():
            if n in names and n not in out and any(ls): out[n] = {"file": e.name, "text": clean(textwrap.dedent("\n".join(ls)))[:20000]}
    folder = below = Path(folder)
    for i, up in enumerate(folder.parents[:5], 1):   # the folder itself isn't asked: of a path that ends in it only the name is left to compare
        if not top or top not in up.parents or not names - set(out) or (below / ".git").exists(): break
        below = up
        try: rep, got = _reported(up, folder); got = [(n, _told(rep, n, b, row)) for n, b in got if n in names and n not in out]
        except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError): got = []
        for n, ls in got:
            if any(ls): out[n] = {"file": "../" * i + "reports/sim.json", "text": clean(textwrap.dedent("\n".join(ls)))[:20000]}
    return out


def main(argv):
    out = Path(argv[1])
    try: r = columns(argv[2], out)
    except (ValueError, struct.error, EOFError, gzip.BadGzipFile, zlib.error, csv.Error, LookupError, ArithmeticError) as e: r = {"error": str(e) if type(e) is ValueError and str(e)[:1].islower() and "could not convert" not in str(e) and "invalid literal" not in str(e) else "this file is damaged: it can't be read to its end"}
    (out / "job.json").write_text(json.dumps(r, separators=(",", ":")))


if __name__ == "__main__": main(sys.argv[1:])
