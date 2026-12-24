#!/usr/bin/env python3
"""A 3MF or OBJ file as one plain GLB for the 3D viewer (web/js/preview/model3d.js), the same shape step2glb.mjs writes: Y up, metres,
one material per colour, one named node per part. 3MF: its own units, components and transforms, only what its build list places.
OBJ: no units in the format, so millimetres and Z up, as an STL is read. Prints one JSON line {meshes, triangles}.
usage: python3 -I mesh2glb.py IN.3mf|IN.obj OUT.glb"""
import array, json, posixpath, re, struct, sys, zipfile
from pathlib import Path
from xml.parsers import expat
try: import numpy as np
except ImportError: sys.exit("3MF and OBJ files need numpy, which isn't installed here")

MAX_XML = 512 << 20      # what one 3MF may unpack to, all its model files together: a zip bomb stops here
MAX_TRI = 6_000_000      # after its copies are laid out: components can name each other into billions
MAX_DEEP = 32
UNIT = {"micron": 0.001, "millimeter": 1.0, "centimeter": 10.0, "inch": 25.4, "foot": 304.8, "meter": 1000.0}
GREY = (0.58, 0.6, 0.64)


class Bad(ValueError): pass


def _mat(s):
    """A 3MF transform: twelve numbers, points as rows (p' = p·M)."""
    if not s: return None
    v = [float(x) for x in s.split()]
    if len(v) != 12 or not all(abs(x) < 1e12 for x in v): raise Bad("a transform in this 3MF isn't twelve numbers")
    return np.array(v).reshape(4, 3)


def _mul(a, b):
    """First a, then b."""
    if a is None or b is None: return b if a is None else a
    m = a @ b[:3]; m[3] += b[3]; return m


def _rgb(s):
    m = re.fullmatch(r"#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?", (s or "").strip())
    return tuple(int(m[1][i:i + 2], 16) / 255 for i in (0, 2, 4)) if m else None


class _Model:
    """One .model file, read as a stream: its meshes go straight into arrays, never into a tree."""
    def __init__(self, name):
        self.name = name; self.unit = 1.0; self.objs = {}; self.build = []; self.cols = {}; self.o = None; self.grp = None

    def start(self, tag, a):
        t = tag.rsplit(" ", 1)[-1]; a = {k.rsplit(" ", 1)[-1]: v for k, v in a.items()}
        o = self.o
        if t == "vertex" and o: o["v"].extend((float(a["x"]), float(a["y"]), float(a["z"])))
        elif t == "triangle" and o:
            o["t"].extend((int(a["v1"]), int(a["v2"]), int(a["v3"])))
            if len(o["t"]) > MAX_TRI * 3: raise Bad("this 3MF has too many triangles to show")
            p = a.get("pid") or o["pid"]; q = a.get("p1") if a.get("p1") is not None else o["pi"]   # its own colour, else its object's
            o["c"].append(o["ck"].setdefault((p, q), len(o["ck"])))
        elif t == "object":
            self.o = self.objs[a["id"]] = {"n": a.get("name") or "", "v": array.array("d"), "t": array.array("q"), "c": array.array("i"), "ck": {}, "kids": [], "pid": a.get("pid"), "pi": a.get("pindex", "0"), "type": a.get("type", "model")}
        elif t == "component" and o: o["kids"].append((a.get("path"), a["objectid"], _mat(a.get("transform"))))
        elif t == "item": self.build.append((a.get("path"), a["objectid"], _mat(a.get("transform"))))
        elif t == "model": self.unit = UNIT.get(a.get("unit", "millimeter"), 1.0)
        elif t in ("basematerials", "colorgroup"): self.grp = self.cols[a["id"]] = []
        elif t == "base" and self.grp is not None: self.grp.append(_rgb(a.get("displaycolor")))
        elif t == "color" and self.grp is not None: self.grp.append(_rgb(a.get("color")))

    def end(self, tag):
        t = tag.rsplit(" ", 1)[-1]
        if t == "object": self.o = None
        elif t in ("basematerials", "colorgroup"): self.grp = None

    def color(self, pid, pi):
        try: return self.cols[pid][int(pi)] or GREY
        except (KeyError, IndexError, ValueError, TypeError): return GREY


def _no_entities(*a): raise Bad("this 3MF declares its own entities")


def read_3mf(path):
    """[(name, points in mm (n,3), [(colour, triangles (m,3))])], one per placed mesh."""
    z = zipfile.ZipFile(path); names = {n.lower(): n for n in z.namelist()}; left = [MAX_XML]; seen = {}
    def model(name):
        key = posixpath.normpath("/" + (name or "")).lstrip("/").lower()
        if key in seen: return seen[key]
        if key not in names: raise Bad("this 3MF names a part it doesn't hold")
        m = _Model(key); p = expat.ParserCreate(namespace_separator=" "); p.buffer_text = True
        p.StartElementHandler, p.EndElementHandler, p.EntityDeclHandler = m.start, m.end, _no_entities
        with z.open(names[key]) as s:
            while b := s.read(1 << 18):
                left[0] -= len(b)
                if left[0] < 0: raise Bad("this 3MF unpacks to more than %d MB" % (MAX_XML >> 20))
                p.Parse(b)
            p.Parse(b"", True)
        seen[key] = m; return m
    root = "3d/3dmodel.model"
    if "_rels/.rels" in names:
        with z.open(names["_rels/.rels"]) as s: rels = s.read(1 << 20).decode("utf-8", "replace")
        for r in re.findall(r"<[^<>]*Relationship\b[^<>]*>", rels):
            if "/3dmodel\"" in r or "/3dmodel'" in r:
                t = re.search(r"""Target\s*=\s*["']([^"']+)""", r)
                if t: root = t[1]
    top = model(root); parts, count = [], [0]
    def put(m, oid, xf, name, deep):
        o = m.objs.get(oid)
        if o is None or deep > MAX_DEEP: raise Bad("this 3MF's parts name each other in a way that can't be laid out")
        name = o["n"] or name; count[0] += 1
        if count[0] > 20000: raise Bad("this 3MF has too many parts to show")
        if o["type"] == "support": return
        if len(o["t"]):
            count.append(len(o["t"]) // 3)
            if sum(count[1:]) > MAX_TRI: raise Bad("this 3MF has too many triangles to show")
            v = np.frombuffer(o["v"], np.float64).reshape(-1, 3); t = np.frombuffer(o["t"], np.int64).reshape(-1, 3); c = np.frombuffer(o["c"], np.int32)
            if len(v) and t.min() >= 0 and t.max() < len(v):
                if xf is not None: v = v @ xf[:3] + xf[3]
                by = {}
                for (pid, pi), k in o["ck"].items(): by.setdefault(m.color(pid, pi), []).append(k)
                parts.append((name, v * top.unit, [(col, t[np.isin(c, ks)] if len(by) > 1 else t) for col, ks in by.items()]))
        for path_, kid, kx in o["kids"]: put(model(path_) if path_ else m, kid, _mul(kx, xf), name, deep + 1)
    inner = {k for o in top.objs.values() for p, k, _ in o["kids"] if not p}
    for path_, oid, xf in top.build or [(None, k, None) for k in top.objs if k not in inner]: put(model(path_) if path_ else top, oid, xf, "", 0)
    if not parts: raise Bad("no shapes in this 3MF (a sliced print holds only the printer's moves)")
    return parts


def read_obj(path):
    """The same list from a Wavefront OBJ: a part per o/g name; faces of more corners become fans."""
    v = array.array("d"); parts = {}; cur = parts.setdefault("", array.array("q")); n = 0; total = 0
    with open(path, encoding="utf-8", errors="replace") as s:
        for ln in s:
            w = ln.split(None, 1)
            if len(w) < 2: continue
            if w[0] == "v":
                x = w[1].split(); v.extend((float(x[0]), float(x[1]), float(x[2]))); n += 1
            elif w[0] == "f":
                q = [int(x.split("/", 1)[0]) for x in w[1].split("#", 1)[0].split()]; q = [i - 1 if i > 0 else n + i for i in q]
                for k in range(1, len(q) - 1): cur.extend((q[0], q[k], q[k + 1]))
                total += max(0, len(q) - 2)
                if total > MAX_TRI: raise Bad("this OBJ has too many triangles to show")
            elif w[0] in ("o", "g"):
                cur = parts.setdefault(w[1].strip(), array.array("q"))
                if len(parts) > 20000: raise Bad("this OBJ has too many parts to show")
    P = np.frombuffer(v, np.float64).reshape(-1, 3) if n else np.zeros((0, 3)); out = []
    for name, t in parts.items():
        if not len(t): continue
        t = np.frombuffer(t, np.int64).reshape(-1, 3)
        if t.min() < 0 or t.max() >= n: raise Bad("a face in this OBJ names a point that isn't there")
        u, inv = np.unique(t, return_inverse=True); out.append((name, P[u], [(GREY, inv.reshape(-1, 3))]))
    if not out: raise Bad("no faces in this OBJ")
    return out


def read(path):
    return read_3mf(path) if str(path).lower().endswith(".3mf") else read_obj(path)


def _normals(p, t):
    """Each corner's normal, the faces around it added up by area (step2glb.mjs's normals())."""
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); n = np.zeros_like(p)
    for k in range(3):
        for a in range(3): n[:, a] += np.bincount(t[:, k], f[:, a], len(p))
    l = np.linalg.norm(n, axis=1); l[l == 0] = 1; return n / l[:, None]


def write(parts, out):
    chunks, views, accs, meshes, nodes, mats, of, off, tris = [], [], [], [], [], [], {}, 0, 0
    def push(a, target, typ, ct, box=False):
        nonlocal off
        b = a.tobytes(); chunks.append(b); views.append({"buffer": 0, "byteOffset": off, "byteLength": len(b), "target": target}); off += len(b)
        accs.append({"bufferView": len(views) - 1, "componentType": ct, "count": len(a), "type": typ, **({"min": a.min(0).tolist(), "max": a.max(0).tolist()} if box else {})})
        return len(accs) - 1
    for name, p, groups in parts:
        groups = [(c, t) for c, t in groups if len(t)]
        if not groups: continue
        n = _normals(p, np.concatenate([t for _, t in groups]))
        turn = lambda a, k: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1).__mul__(k).astype("<f4")   # Z up (CAD) -> Y up (glTF), mm -> m
        P = turn(p, 0.001)
        if not np.isfinite(P).all(): raise Bad("a point in this file isn't a number")
        pa, na, prims = push(P, 34962, "VEC3", 5126, True), push(turn(n, 1.0), 34962, "VEC3", 5126), []
        for c, t in groups:
            k = tuple(round(float(x), 3) for x in c)
            if k not in of: of[k] = len(mats); mats.append({"pbrMetallicRoughness": {"baseColorFactor": [*k, 1], "metallicFactor": 0.1, "roughnessFactor": 0.6}, "doubleSided": True})
            prims.append({"attributes": {"POSITION": pa, "NORMAL": na}, "indices": push(t.astype("<u4").reshape(-1), 34963, "SCALAR", 5125), "material": of[k]}); tris += len(t)
        nm = {"name": name} if name else {}
        nodes.append({**nm, "mesh": len(meshes)}); meshes.append({**nm, "primitives": prims})
    if not meshes: raise Bad("the file has no surfaces to show")
    js = json.dumps({"asset": {"version": "2.0", "generator": "hive dash mesh2glb"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
                     "materials": mats, "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": off}]}, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    with open(out, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + off)); f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", off, 0x004E4942))
        for b in chunks: f.write(b)
    return {"meshes": len(meshes), "triangles": tris}


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit("usage: mesh2glb.py IN.3mf|IN.obj OUT.glb")
    try: print(json.dumps(write(read(Path(sys.argv[1])), sys.argv[2])))
    except (Bad, zipfile.BadZipFile, expat.ExpatError, KeyError, IndexError, ValueError, OSError) as e:
        print(f"{e}" if isinstance(e, Bad) else f"this file couldn't be read ({type(e).__name__}: {e})", file=sys.stderr); sys.exit(1)
