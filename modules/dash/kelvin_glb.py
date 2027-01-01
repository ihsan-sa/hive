"""A board's 3D file in less time than kicad-cli takes, laid out as kicad-cli lays out its own, so the 3D view, the comparison of two versions and the comments on
parts read it unchanged.

    python3 -I kelvin_glb.py BOARD.kicad_pcb OUT.glb --kicad KICAD-CLI [--kelvin PROGRAM] [--keep DIR] [--models DIR] [--work DIR] [--first FILE] [--no-box]

Two programs share the work. KiCad draws each kind of part (one model file at one scale) once, on a small stand-in board, and the drawing is kept in --keep: the next
board with that part has it at once. Kelvin (KiCad rewritten in Rust, github.com/hridaya423/kelvin) draws the board itself, its body, copper and print, which is where
kicad-cli spends most of its time; what it says it can't draw whole, KiCad draws, unless it can't either. This script puts each part where kicad-cli would.

The last line on stdout is JSON: missing (the model files that aren't there), missing_n (the parts drawn without one), parts, kinds, drawn (the kinds KiCad had to draw
this time), short (what Kelvin couldn't draw whole: copper, body, print), secs. It exits 1 with a line on stderr when it can't do the board: draw that one with kicad-cli.

--first: a big board's copper takes longer than all the rest together. When it is still being drawn WAIT seconds after the rest is there, the board without it goes
in this file, to look at meanwhile; at once when the board has over MUCH bytes to draw it from. OUT is the same with it or without.

Kelvin is GPL-3.0-or-later. It runs as a program of its own, and nothing of its code is in this file. Both programs run without network, write only in a folder of their
own (in --work, else beside OUT) and see none of the homes but the models: that takes bubblewrap. --no-box is for a caller that has boxed this script already."""
import argparse, hashlib, io, json, math, os, re, shutil, struct, subprocess, sys, tempfile, time, zlib
from collections import namedtuple
from contextlib import suppress
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path
import numpy as np

RUNS = {"copper": ["--no-board-body", "--include-tracks", "--include-zones"], "body": ["--include-pads", "--include-soldermask"], "print": ["--no-board-body", "--include-silkscreen"]}
LAYERS = ("copper", "pad", "via", "silkscreen", "soldermask", "PCB")   # in kicad-cli's order
LAYER = re.compile(r"_(%s)(?:_\d+)?$" % "|".join(LAYERS))
LIFT, COPPER = .05, .035   # mm: how far above the outer copper KiCad sets a part down, and that copper's height where a side has none
FORM = 3                   # raised when a kept drawing's shape changes
LOTS, LOT = 4, 24 << 20    # how many KiCads draw parts side by side, and the bytes of model files one of them takes on
MOST = 1500 << 20          # what --keep may hold; the kinds used longest ago go first
BIG = 256 << 20
ENDS = (".step", ".stp", ".stpz", ".gz", ".wrl", ".wrz", ".iges", ".igs")
SECS = 180
NEAR = 10                  # mm: how far from a shape in the print a part can sit that has a hand in it. A wrong guess costs time alone
WAIT = .5                  # seconds the copper gets once all else is drawn, before --first is written: most boards are whole by then
MUCH = 9 << 20             # bytes of board file to draw copper from. With 12 MB of it the copper came 4 to 8 s after the rest, with 6 MB 0.2 to 2.4 s: there WAIT can still spare the page a second file
AGAIN = 3 * 86400          # how long a board Kelvin couldn't draw whole goes straight to KiCad
TOOLS = Path.home() / "tools" / "hive-tools"


class Failed(RuntimeError): pass


# ---------- what the board file says ----------
STR = r'"(?:[^"\\]|\\.)*(?:"|\Z)'   # one that never closes runs to the end, or each quote after it would be tried in turn
_OPEN, _TOKEN = re.compile(STR + r'|\(\s*(footprint|module|model|embedded_files)(?=[\s"(])', re.S), re.compile(STR + r'|[()]|[^\s()"]+', re.S)
_XYZ = r"\(%s\s*\(xyz\s+([^\s()]+)\s+([^\s()]+)\s+([^\s()]+)\s*\)"
Model = namedtuple("Model", "ref x y angle back name offset scale turn files")   # one model of one part: mm and degrees; files: the embedded_files of its part


def word(w): return re.sub(r"\\(.)", r"\1", w[1:-1]) if w[:1] == '"' else w
def quoted(s): return '"%s"' % str(s).replace("\\", "\\\\").replace('"', '\\"')


def inside(t, i):
    """The words of each bracket that stands straight inside the one opening at I, as each closes; then where that one ends."""
    deep, now = 0, []
    for m in _TOKEN.finditer(t, i):
        w = m[0]
        if w == "(":
            deep += 1
            if deep == 2: now = []
        elif w == ")":
            if deep == 2: yield now
            deep -= 1
            if not deep: yield m.end(); return
        elif deep == 2: now.append(w)
    raise Failed("the board file ends in the middle of a part")


def placed(t):
    """([a Model for each one a part shows, in the file's order], the last embedded_files in the file: the board's own, with the files' contents)."""
    if re.search(r"(?m)^[ \t]*#", t): raise Failed("the board file has lines KiCad skips")   # it takes them for remarks, whatever quotes and brackets are in them
    out, part, files, at = [], None, "", 0
    for m in _OPEN.finditer(t):
        if not m[1] or m.start() < at: continue
        if m[1] == "embedded_files":
            for at in inside(t, m.start()): pass
            files = t[m.start():at]
        elif m[1] != "model":
            part = None; files = ""; got = {}
            for w in inside(t, m.start()):
                if isinstance(w, int) or not w: break
                if w[0] in ("layer", "at"): got.setdefault(w[0], w)
                elif w[0] == "property" and word(w[1]) == "Reference" or w[0] == "fp_text" and w[1] == "reference": got["ref"] = word(w[2]) if len(w) > 2 else ""
                if len(got) == 3: break
            p = [float(v) for v in got.get("at", ["at", 0, 0])[1:4] if re.match(r"[-+.\d]", str(v))]
            part = got.get("ref", ""), p[0], p[1], p[2] if len(p) > 2 else 0., word(got.get("layer", ["", "F.Cu"])[1]) == "B.Cu"
        elif part:
            for at in inside(t, m.start()): pass
            name = word(_TOKEN.match(t, re.compile(r"\s*").match(t, m.end()).end())[0]); b = re.sub(r"\(\s+", "(", re.sub(STR, '""', t[m.start():at], flags=re.S))
            if not name or re.search(r"\(hide\s+yes\s*\)|\shide[\s()]", b): continue
            def xyz(k, by=1):
                v = re.search(_XYZ % k, b); return tuple(float(x) * by for x in v.groups()) if v else None
            out.append(Model(*part, name, xyz("offset") or xyz("at", 25.4) or (0., 0., 0.), xyz("scale") or (1., 1., 1.), xyz("rotate") or (0., 0., 0.), files))
    return out, files


def turned(axis, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg)); i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]; M = np.eye(4); M[i, i] = M[j, j] = c; M[i, j], M[j, i] = -s, s; return M
def shift(x, y, z): M = np.eye(4); M[:3, 3] = x, y, z; return M


UP = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.]])   # the board's z up to the GLB's y up
def place(p, top, bottom):
    """Where KiCad puts a model, as a matrix in the GLB's axes, in metres. TOP and BOTTOM: the outer copper's height on each side, mm."""
    (ox, oy, oz), (rx, ry, rz) = p.offset, p.turn
    M = (shift(p.x, -p.y, 0) @ turned("z", p.angle) @ (turned("x", 180) if p.back else np.eye(4)) @ shift(ox, oy, oz + LIFT + (-bottom if p.back else top))
         @ turned("z", -rz) @ turned("y", -ry) @ turned("x", -rx))
    M = UP @ M @ UP.T; M[:3, 3] /= 1000; return M


def quaternion(R):
    """A turn as glTF writes it: x, y, z, w."""
    K = np.array([[R[0, 0] - R[1, 1] - R[2, 2], 0, 0, 0], [R[0, 1] + R[1, 0], R[1, 1] - R[0, 0] - R[2, 2], 0, 0], [R[0, 2] + R[2, 0], R[1, 2] + R[2, 1], R[2, 2] - R[0, 0] - R[1, 1], 0],
                  [R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1], np.trace(R)]]) / 3
    v = np.linalg.eigh(K)[1][:, -1]; v = np.where(np.abs(v) < 1e-12, 0, v); return (v * (np.sign(v[3]) or np.sign(v[np.argmax(np.abs(v))]))).tolist()


# ---------- reading a GLB ----------
class Glb:
    """A GLB as KiCad, Kelvin or this script writes it: plain triangles, places and directions as floats."""
    def __init__(self, b):
        n = struct.unpack_from("<I", b, 12)[0]; self.j, self.b, self.at = json.loads(b[20:20 + n]), b, 28 + n; self.nodes = self.j.get("nodes", [])
        self.top = [c for r in self.j["scenes"][self.j.get("scene", 0)].get("nodes", ()) for c in self.nodes[r].get("children", ())]

    def array(self, i):
        a = self.j["accessors"][i]; v = self.j["bufferViews"][a["bufferView"]]; t = np.dtype({5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]); n = {"SCALAR": 1, "VEC3": 3}[a["type"]]
        return np.ndarray((a["count"], n), t, self.b, self.at + v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride") or t.itemsize * n, t.itemsize))

    def solids(self, i):
        """[(material, places, directions, corners)] of what node I holds, one for each material; None: a part whose model has no colour."""
        x, by = self.nodes[i], {}
        if set(x) & {"matrix", "scale"}: raise Failed("a part's drawing isn't laid out the way this script knows")
        for p in self.j["meshes"][x["mesh"]]["primitives"] if "mesh" in x else ():
            if p.get("mode", 4) != 4: raise Failed("a drawing has something other than triangles")
            by.setdefault(p.get("material"), []).append((self.array(p["attributes"]["POSITION"]), self.array(p["attributes"]["NORMAL"]), self.array(p["indices"])[:, 0]))
        out = []
        for m, L in by.items():
            first = np.cumsum([0] + [len(q[0]) for q in L[:-1]])
            out.append((None if m is None else self.j["materials"][m], np.concatenate([q[0] for q in L]), np.concatenate([q[1] for q in L]), np.concatenate([q[2].astype(np.uint32) + np.uint32(k) for q, k in zip(L, first)])))
        for c in x.get("children", ()):
            if set(self.nodes[c]) & {"translation", "rotation"}: raise Failed("a part's drawing isn't laid out the way this script knows")
            out += self.solids(c)
        return out


# ---------- writing one ----------
def weld(P, N, I):
    """Corners with the same place and the same direction become one."""
    K = np.concatenate([P, N], 1) + np.float32(0); h = np.zeros(len(K), np.uint64)   # + 0: minus zero is zero
    for c in K.view(np.uint32).T: h = (h ^ c) * np.uint64(0x9E3779B97F4A7C15); h ^= h >> np.uint64(29)
    o = np.argsort(h); s = h[o]; new = np.ones(len(h), bool); np.not_equal(s[1:], s[:-1], out=new[1:])   # np.unique's own answer, in less time: it sorts so that equal ones keep their order, and all that is needed of that is each one's first
    one = np.minimum.reduceat(o, np.flatnonzero(new)) if len(o) else o; all_ = np.empty(len(h), np.intp); all_[o] = np.cumsum(new) - 1
    return (K[one, :3], K[one, 3:], all_[I].astype(np.uint32)) if (K[one[all_]] == K).all() else (P, N, I)


class Out:
    def __init__(self): self.bin, self.views, self.accs, self.meshes, self.nodes, self.mats, self.size = [], [], [], [], [{"children": []}], [], 0

    def put(self, a, target, kind, **more):
        self.views.append({"buffer": 0, "byteOffset": self.size, "byteLength": a.nbytes, "target": target}); pad = -a.nbytes % 4; self.bin += [a.tobytes(), b"\0" * pad]; self.size += a.nbytes + pad
        self.accs.append({"bufferView": len(self.views) - 1, "componentType": {"f": 5126, "H": 5123, "I": 5125}[a.dtype.char], "count": len(a), "type": kind, **more}); return len(self.accs) - 1

    def material(self, m, layer):
        """A material as kicad-cli writes it: a part's has its colour alone."""
        if m is None: return {}
        q = m["pbrMetallicRoughness"]; c = q["baseColorFactor"]
        w = {"pbrMetallicRoughness": {"baseColorFactor": c, **({k: q[k] for k in ("metallicFactor", "roughnessFactor") if k in q} if layer else {})}, "doubleSided": True, **({"alphaMode": "BLEND"} if c[3] < 1 else {})}
        if w not in self.mats: self.mats.append(w)
        return {"material": self.mats.index(w)}

    def mesh(self, name, solids, layer=None):
        prims = []
        for m, P, N, I in solids:
            I = I.astype(np.uint16) if len(P) < 65536 else I
            prims.append({"attributes": {"POSITION": self.put(P, 34962, "VEC3", min=P.min(0).tolist(), max=P.max(0).tolist()), "NORMAL": self.put(N, 34962, "VEC3")},
                          "indices": self.put(I, 34963, "SCALAR"), **self.material(m, layer)})
        self.meshes.append({"name": name, "primitives": prims}); return len(self.meshes) - 1

    def node(self, up=0, **x):
        self.nodes.append(x); self.nodes[up].setdefault("children", []).append(len(self.nodes) - 1); return len(self.nodes) - 1

    def write(self, path, **more):
        j = {"asset": {"version": "2.0", "generator": "KiCad and Kelvin, put together by kelvin_glb.py", **more}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": self.nodes, "meshes": self.meshes,
             "materials": [{"name": f"mat_{i}", **m} for i, m in enumerate(self.mats)], "accessors": self.accs, "bufferViews": self.views, "buffers": [{"byteLength": self.size}]}
        js = json.dumps(j, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<IIIII", 0x46546C67, 2, 28 + len(js) + self.size, len(js), 0x4E4F534A) + js + struct.pack("<II", self.size, 0x004E4942)); f.writelines(self.bin)


# ---------- the two programs ----------
def run(cmd, home, see, a, who):
    """CMD run to its end in HOME: without network and with every home empty but for SEE, unless the caller has seen to that. What it said."""
    env = {"HOME": str(home), "LANG": "C.UTF-8", "KICAD_CLI_NO_SPLASH": "1"}
    if not a.no_box:
        hide = [d for d in dict.fromkeys(("/home", str(Path.home()), "/tmp", "/run")) if Path(d).is_dir()]
        cmd = ["bwrap", "--ro-bind", "/", "/", "--proc", "/proc", "--dev", "/dev", *(w for d in hide for w in ("--tmpfs", d)), *(w for d in dict.fromkeys(map(str, see)) for w in ("--ro-bind", d, d)),
               "--bind", home, home, "--chdir", home, "--clearenv", "--setenv", "PATH", "/usr/bin:/bin", *(w for k, v in env.items() for w in ("--setenv", k, v)), "--unshare-net", "--unshare-pid", "--unshare-ipc", "--die-with-parent", *cmd]
    try: p = subprocess.run(list(map(str, cmd)), capture_output=True, text=True, errors="replace", timeout=SECS, env={**os.environ, **env}, cwd=home)
    except subprocess.TimeoutExpired: raise Failed(f"{who} took over {SECS} s") from None
    except OSError as e: raise Failed(str(e)) from None
    if p.returncode: raise Failed(f"{who} ended with {p.returncode}: {(p.stdout + p.stderr).strip()[-300:]}")
    return p.stdout + p.stderr


USUAL = re.compile(r"\s*|Binary GLTF file '.*' created\.|Export time \S+ s")
def recent(p):
    """Whether P was written in the last AGAIN seconds."""
    try: return 0 <= time.time() - p.stat().st_mtime < AGAIN
    except OSError: return False


FILL = re.compile(rb'\(filled_polygon\s*\(layer "([^"\\]+\.Cu)"\)\s*(?:\(island(?: yes| no)?\)\s*)?\(pts(?:\s*\(xy [-+.\deE]+ [-+.\deE]+\))*+\s*\)\s*\)')   # one filled area of copper, as KiCad writes it; one written any other way stays


def lean(kind, b):
    """The board file B without the filled copper its drawing of KIND doesn't show. Kelvin cuts every fill it reads into triangles, on the inner layers too, whatever it is to draw: on a board with 4,081 of them that is all of its time.
    Where a pad may leave its ring out on a layer it touches nothing on, the pads go by the outer fills, so those stay for the body."""
    outer = kind == "copper" or kind == "body" and re.search(rb"\(remove_unused_layers?+(?!\s+no\b)", b)
    return FILL.sub(lambda m: m[0] if outer and m[1] in (b"F.Cu", b"B.Cu") else b"", b)


WIRE, _N = "Wire self-interference check failed", r"(-?\d+(?:\.\d+)?(?:e-?\d+)?)"   # what both programs say, and then where, when they leave out a shape they can't close
SPOT = re.compile(rf"z: {_N}; bounding box: x0: {_N}; y0: {_N}; x1: {_N}; y1: {_N}")
ITEM = re.compile(rb"^\t\((footprint|segment|arc|via)\b.*?^\t\)\r?\n", re.M | re.S)   # as KiCad has written them since 8; in a file laid out another way nothing is found, and nothing left out


def spots(said): return [tuple(map(float, x)) for x in SPOT.findall(said)]


def near(b, at):
    """The board file B without its tracks, and without the parts and vias that sit over NEAR mm from each of the spots AT. A via counts: its hole goes through the print."""
    def far(m):
        if m[1] in (b"segment", b"arc"): return True
        p = re.search(rb"^\t\t\(at ([-+.\d]+) ([-+.\d]+)", m[0], re.M); return p and not any(l - NEAR < float(p[1]) < r + NEAR and t - NEAR < float(p[2]) < u + NEAR for _, l, t, r, u in at)
    return ITEM.sub(lambda m: b"" if far(m) else m[0], b)


def bare(kind, a, work):
    """One part of the bare board: [(layer's name, its solids)]. By Kelvin, or by KiCad when Kelvin has something to say about it: it ends well too when it left out a shape it couldn't close.
    A shape Kelvin leaves out of the print, KiCad mostly leaves out too, and others with it, after some seconds more. So KiCad is asked first about the parts near it alone: when it says the same of the same places, Kelvin's drawing stays.
    A board Kelvin couldn't do lately goes to KiCad at once, or each change to it would wait for both, one after the other. It is known by its file's name; a wrong guess costs time alone."""
    def by(program, see, who, cut=None):
        home = work / f"{kind}-{who}"; home.mkdir(); f, out = home / a.board.name, home / "out.glb"
        for x in (work / "board").iterdir():
            if x.name == a.board.name and cut: f.write_bytes(cut(x.read_bytes()))
            else: os.link(x, home / x.name)
        said = run([program, "pcb", "export", "glb", "--force", "--board-only", *RUNS[kind], "-o", out, f], home, see, a, f"{who}, drawing the {kind},"); return out, said
    past = a.keep / f"{hashlib.sha256(f'{kind} {a.board.name}'.encode()).hexdigest()[:32]}.short"; short = recent(past)
    if not short:
        out, said = by(a.kelvin, [a.kelvin.parent], "Kelvin", lambda b: a.cut[kind]); odd = [x for x in said.splitlines() if not USUAL.fullmatch(x)]; short = bool(odd); at = spots(said)
        if at and kind == "print" and all(x == WIRE or SPOT.fullmatch(x.strip()) for x in odd):
            with suppress(Failed, ValueError):
                theirs = spots(by(a.kicad, [kicad_home(a)], "KiCad on a piece", lambda b: near(lean(kind, b), at))[1]); short = not all(any(max(abs(p - q) for p, q in zip(s, t)) < .05 for t in theirs) for s in at)
        if short:
            with suppress(OSError): past.touch()   # nowhere to note it: Kelvin tries again next time
    if short: out, _ = by(a.kicad, [kicad_home(a)], "KiCad"); a.short.append(kind)
    g = Glb(out.read_bytes())
    with ThreadPoolExecutor(2) as ex: return list(ex.map(lambda c: (g.j["meshes"][g.nodes[c]["mesh"]].get("name", ""), [(m, *weld(*q)) for m, *q in g.solids(c)]), g.top))   # the tracks and the vias side by side


def kicad_home(a): return a.kicad.parent.parent if a.kicad.parent.name == "bin" else a.kicad.parent


Kind = namedtuple("Kind", "name scale files keep stamp")   # the model's path as KiCad is to read it, its part's embedded_files, where its drawing is kept (None: nowhere, the board brings the model inside it), and its files' times and sizes
_HEAD = """(kicad_pcb (version 20241229) (generator "pcbnew") (generator_version "9.0") (general (thickness 1.6)) (paper "A4")
 (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (25 "Edge.Cuts" user) (35 "F.Fab" user)) (net 0 "")
 (gr_rect (start 0 0) (end 9 9) (stroke (width 0.1) (type default)) (fill no) (layer "Edge.Cuts"))
"""
_PART = ' (footprint "k:K%d" (layer "F.Cu") (at 0 0) (property "Reference" "K%d" (at 0 0 0) (layer "F.Fab")) (attr smd) %s\n  (model %s (offset (xyz 0 0 0)) (scale (xyz %r %r %r)) (rotate (xyz 0 0 0))))\n'


def lot(n, kinds, files, a, work):
    """KiCad draws KINDS, each on a part of its own at 0,0: their solids, in the model's own axes, None for one it left out. Those with a place to be kept are kept."""
    home = work / f"lot{n}"; home.mkdir(); f, out = home / "lot.kicad_pcb", home / "out.glb"
    f.write_text(_HEAD + "".join(_PART % (i, i, k.files, quoted(k.name), *k.scale) for i, k in enumerate(kinds)) + ("" if kinds[0].keep else files) + ")\n", encoding="utf-8")
    see = [d for d in (kicad_home(a), a.models) if d.is_dir() and len(d.parts) > 2] + [q for k in kinds if k.keep for q in [Path(k.name)] if not q.is_relative_to(a.models)]
    run([a.kicad, "pcb", "export", "glb", "--force", "--no-board-body", "-o", out, f], home, see, a, "KiCad, drawing the parts,")
    g = Glb(out.read_bytes()); at = {g.nodes[c].get("name", ""): c for c in g.top}; got = [None] * len(kinds)
    for i, k in enumerate(kinds):
        c = at.get(f"K{i}")
        if c is None: continue
        got[i] = [(m, *weld(*q)) for m, *q in g.solids(c)]
        if k.keep and got[i] and stamp(Path(k.name)) == k.stamp:   # saved again since it was read for its name: the drawing may be of either
            o = Out(); o.node(o.node(name=Path(k.name).stem), mesh=o.mesh("", got[i])); t = k.keep.with_name(f".{k.keep.name}.{os.getpid()}.{n}")
            try: o.write(t, extras={"sum": zlib.crc32(b"".join(o.bin))}); t.replace(k.keep)
            except OSError:   # nowhere to keep it, or no room: it is drawn again next time
                with suppress(OSError): t.unlink()
    return got


def kept(p):
    """The solids kept in P, or None when there are none, or not whole."""
    try: g = Glb(p.read_bytes()); os.utime(p); return g.solids(g.top[0]) if zlib.crc32(memoryview(g.b)[g.at:]) == g.j["asset"]["extras"]["sum"] else None
    except (OSError, ValueError, LookupError, struct.error): return None


def prune(d):
    fs = []
    for p in d.iterdir():   # a drawing half written when its writer was killed is among them
        try: s = p.stat(); fs.append((s.st_mtime, s.st_size, p))
        except OSError: pass
    over = sum(s for _, s, _ in fs) - MOST
    for _, s, p in sorted(fs):
        if over <= 0: break
        p.unlink(missing_ok=True); over -= s


# ---------- the parts ----------
def words(board):
    """What the ${VARIABLES} in a model's path stand for: the project's own come before the environment's."""
    try: own = dict(json.loads(board.with_suffix(".kicad_pro").read_text(encoding="utf-8"))["text_variables"])
    except (OSError, ValueError, LookupError, TypeError): own = {}
    return {**os.environ, **own, "KIPRJMOD": board.parent}


def found(name, a):
    """The model file a board means by NAME, as KiCad finds it. None: there is none."""
    for _ in range(4): name = re.sub(r"\$[{(]?(\w+)[)}]?", lambda m: str(a.models if re.fullmatch(r"KICAD\d+_3DMODEL_DIR|KISYS3DMOD", m[1]) else a.words.get(m[1], m[0])), name)
    return next((p for d in (a.board.parent, a.models) for p in [Path(os.path.normpath(d / name.replace("\\", "/")))] if p.suffix.lower() in ENDS and p.is_file()), None)


def stamp(p): s = p.stat(); return s.st_mtime_ns, s.st_size


def kinds(where, a, files):
    """{(name, scale, files): Kind, or None when its file isn't there}. FILES: the board's own embedded_files, where KiCad looks for a model its part doesn't have inside."""
    out, sums = {}, {}; s = a.kicad.stat(); who = f"{FORM} {a.kicad} {s.st_size} {s.st_mtime_ns}"
    for p in where:
        k = p.name, p.scale, p.files if p.name.startswith("kicad-embed:") else ""
        if k in out: continue
        if p.name.startswith("kicad-embed:"): out[k] = Kind(p.name, p.scale, k[2], None, ()) if k[2] or files else None; continue
        f = found(p.name, a); out[k] = None
        if not f: continue
        was = stamp(f)
        if f not in sums:
            if f.stat().st_size > BIG: raise Failed(f"the 3D model {f.name} is too big")
            sums[f] = hashlib.sha256(f.read_bytes()).hexdigest()
        key = hashlib.sha256(repr((who, f.suffix, p.scale, sums[f])).encode()).hexdigest()[:32]; out[k] = Kind(str(f), p.scale, "", a.keep / f"{key}.glb", was)
    return out


def lots(todo):
    """TODO shared out between the KiCads: the big ones first, each to the lot that has least. Those a board carries inside it go apart from those that are kept: their
    text goes into the stand-in board, and could change what is drawn beside it."""
    size = lambda k: Path(k.name).stat().st_size + (1 << 18) if k.keep else 1 << 21; all_ = []
    for some in ([k for k in todo if k.keep], [k for k in todo if not k.keep]):
        some.sort(key=size, reverse=True); out = [[0, []] for _ in range(min(len(some), max(LOTS, sum(map(size, some)) // LOT + 1)))]
        for k in some: least = min(out, key=lambda x: x[0]); least[0] += size(k); least[1].append(k)
        all_ += [x[1] for x in out]
    return all_


last = lambda name: re.split(r"[/\\]", name)[-1]


def layout(board, where, drawn):
    """The whole file. BOARD: the bare board's layers. DRAWN: {(name, scale, files): solids or None}."""
    g = Out(); layers = [(LAYER.search(n), n, s) for n, s in board]
    if not all(m for m, _, _ in layers) or not any(m[1] == "PCB" for m, _, _ in layers): raise Failed("Kelvin's file doesn't have the layers this script knows")
    def reach(kind): P = [q[1][:, 1] for m, _, s in layers if m[1] == kind for q in s]; return (min(p.min() for p in P) * 1000., max(p.max() for p in P) * 1000.) if P else (0., 0.)
    (low, high), (under, over) = reach("PCB"), reach("copper"); top, bottom = over if over > high + 1e-4 else high + COPPER, under if under < low - 1e-4 else low - COPPER
    meshes, lost, parts = {}, {}, 0
    for p in where:
        k = p.name, p.scale, p.files if p.name.startswith("kicad-embed:") else ""
        if not drawn[k]: lost.setdefault(p.ref, []).append(last(p.name)); continue
        if k not in meshes: meshes[k] = g.mesh(Path(last(p.name)).stem, drawn[k])
        M = place(p, top, bottom); q = quaternion(M[:3, :3]); parts += 1
        g.node(g.node(name=p.ref, translation=M[:3, 3].tolist(), **({} if q[3] > 1 - 1e-12 else {"rotation": q})), name=f"=>[0:1:1:{2 * meshes[k] + 3}]", mesh=meshes[k])
    n = 2 * len(g.meshes) + 3
    for l in LAYERS:
        for m, name, s in layers:
            if m[1] == l: g.node(name=f"=>[0:1:1:{n}]", mesh=g.mesh(name, s, l)); n += 1
    return g, {"missing": sorted({x for L in lost.values() for x in L})[:40], "missing_n": len(lost), "parts": parts, "kinds": len(meshes)}


def early(out, runs, where, drawn, much=0):
    """The board without its copper, in OUT, when the copper is what everything waits for. RUNS: {part of the board: its drawing under way}. MUCH: the bytes the copper is drawn from. What goes wrong here goes wrong again where the whole board is put together, and is said there."""
    copper = runs["copper"]; rest = [r for r in runs.values() if r is not copper]; wait(rest)
    if wait([copper], WAIT if much <= MUCH else 0).done: return
    with suppress(Failed, OSError, ValueError, LookupError, struct.error):
        g, _ = layout([x for r in rest for x in r.result()], where, drawn); t = out.with_name(out.name + ".part"); g.write(t); os.replace(t, out)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0]); ap.add_argument("board", type=Path); ap.add_argument("out", type=Path); ap.add_argument("--kicad", type=Path, required=True)
    ap.add_argument("--kelvin", type=Path, default=TOOLS / "kelvin" / "bin" / "kelvin"); ap.add_argument("--keep", type=Path, default=Path.home() / ".cache" / "hive-cad" / "parts")
    ap.add_argument("--models", type=Path); ap.add_argument("--work", type=Path); ap.add_argument("--first", type=Path); ap.add_argument("--no-box", action="store_true"); a = ap.parse_args(); t0 = time.monotonic()
    a.board, a.kicad, a.kelvin, a.keep = a.board.resolve(), a.kicad.resolve(), a.kelvin.resolve(), a.keep.absolute(); a.models = (a.models or a.kicad.parent.parent / "share" / "kicad" / "3dmodels").resolve(); a.words, a.short = words(a.board), []
    try:
        for f, what in ((a.board, "board"), (a.kicad, "KiCad"), (a.kelvin, "Kelvin")):
            if not f.is_file(): raise Failed(f"no {what} at {f}")
        try: a.keep.mkdir(parents=True, exist_ok=True)
        except OSError: pass   # then nothing is kept
        with tempfile.TemporaryDirectory(dir=(a.work or a.out.parent).absolute(), prefix=".kelvin-") as w, ThreadPoolExecutor(len(RUNS)) as ex, ThreadPoolExecutor(LOTS) as px:
            w = Path(w); (w / "board").mkdir()
            for f in (a.board, a.board.with_suffix(".kicad_pro")):   # the print's ${VARIABLES} are in the second
                if f.is_file(): shutil.copyfile(f, w / "board" / f.name)
            cut = lean("copper", (w / "board" / a.board.name).read_bytes()); a.cut = {k: lean(k, cut) for k in RUNS}   # before anything starts, each from the one cut first: three at once would wait for each other, and the programs for them
            runs = [ex.submit(bare, k, a, w) for k in RUNS]; where, files = placed(io.TextIOWrapper(io.BytesIO(a.cut["print"]), encoding="utf-8", errors="replace").read())   # no part's place is in a fill
            of = kinds(where, a, files); drawn = {k: kept(v.keep) if v and v.keep else None for k, v in of.items()}
            todo = lots({v: 0 for k, v in of.items() if v and drawn[k] is None}); t1 = time.monotonic(); new = {}
            for L, got in zip(todo, px.map(lambda x: lot(*x, files, a, w), enumerate(todo))): new.update(zip(L, got))
            t2 = time.monotonic(); drawn = {k: drawn[k] or new.get(v) for k, v in of.items()}
            if a.first: early(a.first, dict(zip(RUNS, runs)), where, drawn, len(cut))
            board = [x for r in runs for x in r.result()]
        t3 = time.monotonic(); g, r = layout(board, where, drawn); g.write(a.out)
        if new:
            with suppress(OSError): prune(a.keep)   # a folder that can't be tidied is no reason to lose the drawing
    except (Failed, OSError, ValueError, LookupError, struct.error) as e: print(f"kelvin_glb: {type(e).__name__ + ': ' if not isinstance(e, Failed) else ''}{e}", file=sys.stderr); return 1
    print(json.dumps({**r, "drawn": len(new), "short": sorted(a.short), "secs": {"parts": round(t2 - t1, 2), "programs": round(t3 - t0, 2), "all": round(time.monotonic() - t0, 2)}})); return 0


if __name__ == "__main__": sys.exit(main())
