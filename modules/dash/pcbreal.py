"""What the 3D view's "Real look" (web/js/preview/reallook.js) needs beside a board's model.glb, made once per board by cad.py pcb_real:
each face as one picture (red = copper, green = open solder mask, blue = silkscreen, alpha = 255 minus the drilled holes; KiCad plots them),
the board's colours, and where its solder sits: how far each part's leads stop short of the pad's end, read from the parts' own 3D models.

    python3 -I pcbreal.py KICAD_CLI BOARD DIR NAME     (DIR holds model.glb; the pictures go beside it as NAME-top.webp and NAME-bot.webp, the rest to stdout as JSON)
"""
import importlib.util, json, math, re, shutil, struct, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

def lacking(here=lambda m: importlib.util.find_spec(m) is not None, which=shutil.which):
    """What this machine lacks for the real look, all at once and by its own packages' names, or ""."""
    gone = [i for i, ok in enumerate((here("numpy"), here("PIL"), which("pdftoppm"))) if not ok]
    if not gone: return ""
    def these(names): return " ".join(names[i] for i in gone)
    if which("apt-get"): how = "sudo apt install " + these(("python3-numpy", "python3-pil", "poppler-utils"))
    elif which("dnf"): how = "sudo dnf install " + these(("python3-numpy", "python3-pillow", "poppler-utils")) + (" (on Rocky, Alma and Red Hat, install epel-release first)" if 1 in gone else "")
    else: how = "install " + " and ".join(("NumPy", "Pillow", "Poppler")[i] for i in gone)
    return "the real look needs more programs on this machine: " + how


if (_l := lacking()): sys.exit(_l)
import numpy as np
from PIL import Image, ImageChops, ImageDraw

Image.MAX_IMAGE_PIXELS = None
LAYERS = ("F.Cu", "F.Mask", "F.SilkS", "B.Cu", "B.Mask", "B.SilkS")
MOST, FINEST = 4096, 0.01      # the pictures' longer side in pixels, and the smallest pixel in mm: a small board needs no 4096
MASKS = ("green", "red", "blue", "purple", "yellow", "white", "black")


def model(path):
    """A model.glb as KiCad writes it: (the bare board's two corners, {reference: its model's points}), in board mm with y up."""
    b = path.read_bytes(); n = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + n]); start = 28 + n; N = j["nodes"]; board, parts = [], {}

    def points(m, W):
        out = []
        for p in j["meshes"][m]["primitives"]:
            a = j["accessors"][p["attributes"]["POSITION"]]; v = j["bufferViews"][a["bufferView"]]
            P = np.ndarray((a["count"], 3), "<f4", b, start + v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride") or 12, 4))
            out.append((P.astype(float) @ W[:3, :3].T + W[:3, 3]) * 1000)
        return out

    def walk(i, W, ref, top):
        x = N[i]; M = np.eye(4)
        if "matrix" in x: M = np.array(x["matrix"], float).reshape(4, 4).T
        else:
            q = np.array(x.get("rotation", (0, 0, 0, 1)), float); a, k = q[:3], q[3]; C = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
            M[:3, :3] = (np.eye(3) + 2 * k * C + 2 * C @ C) * np.array(x.get("scale", (1, 1, 1)), float); M[:3, 3] = x.get("translation", (0, 0, 0))
        W = W @ M
        if top and x.get("children"): ref = x.get("name", "")
        if "mesh" in x:
            if ref: parts.setdefault(ref, []).extend(points(x["mesh"], W))
            elif re.search(r"_PCB(_\d+)?$", j["meshes"][x["mesh"]].get("name", "")): board.extend(points(x["mesh"], W))   # a board in pieces: _PCB_1, _PCB_2
        for c in x.get("children", ()): walk(c, W, ref, False)
    for r in j["scenes"][j.get("scene", 0)]["nodes"]:
        for c in N[r].get("children", ()): walk(c, np.eye(4), "", True)
    if not board: raise RuntimeError("the 3D model has no board in it")
    P = np.concatenate(board); return (P.min(0), P.max(0)), {k: np.concatenate(v) for k, v in parts.items()}


def faces(cad, cli, pcb, root, out, tag, x0, y0, x1, y1):
    w, h = x1 - x0, y1 - y0
    if min(w, h) <= 0: raise RuntimeError("the board has no size")
    k = min(MOST / max(w, h), 1 / FINEST); W, H = max(16, round(w * k)), max(16, round(h * k)); dpi = W / w * 25.4
    with tempfile.TemporaryDirectory(dir=out) as t:
        pdf = Path(t) / "l.pdf"
        p = subprocess.run([cli, "pcb", "export", "pdf", "--mode-multipage", "--layers", ",".join(LAYERS), "--black-and-white", "--subtract-soldermask",
                            "--drill-shape-opt", "0", "-o", str(pdf), str(pcb)], capture_output=True, text=True, timeout=240)
        if pdf.is_dir(): pdf = next(pdf.glob("*.pdf"), pdf)   # KiCad 9 takes -o for a folder
        if p.returncode or not pdf.is_file(): raise RuntimeError("KiCad couldn't plot the board: " + (p.stderr or p.stdout).strip()[-200:])

        def page(i):
            o = Path(t) / f"p{i}"
            subprocess.run(["pdftoppm", "-f", str(i + 1), "-l", str(i + 1), "-singlefile", "-gray", "-r", f"{dpi:.4f}", "-x", str(round(x0 * dpi / 25.4)), "-y", str(round(y0 * dpi / 25.4)),
                            "-W", str(W), "-H", str(H), str(pdf), str(o)], check=True, capture_output=True, timeout=240)
            im = Image.open(o.with_suffix(".pgm")); im.load()
            return ImageChops.invert(im if im.size == (W, H) else im.resize((W, H)))   # KiCad plots black ink on white paper
        with ThreadPoolExecutor(3) as ex: pages = list(ex.map(page, range(6)))
    holes = {s: Image.new("L", (W, H), 255) for s in "FB"}
    for v in cad.kids(root, "via"):
        x, y, _ = cad.xy(v); d = cad.num((cad.kid(v, "drill") or [0, 0.3])[1], 0.3); ls = (cad.kid(v, "layers") or [0])[1:]; cx, cy, r = (x - x0) * W / w, (y - y0) * H / h, d * W / w / 2
        for s in "FB":
            if not ls or f"{s}.Cu" in ls: ImageDraw.Draw(holes[s]).ellipse((cx - r, cy - r, cx + r, cy + r), fill=0)
    r = {"px": [W, H], "box": [round(v, 5) for v in (x0, y0, x1, y1)]}
    for s, name, a in (("F", "top", 0), ("B", "bot", 3)):
        r[name] = f"{tag}-{name}.webp"; Image.merge("RGBA", (*pages[a:a + 3], holes[s])).save(out / r[name], "WEBP", lossless=True, quality=20, method=1, exact=True)
    return r


def colours(cad, root):
    """The mask, print and pad finish the board's own stackup names; green, white and gold where it says nothing."""
    st = cad.kid(cad.kid(root, "setup") or [], "stackup") or []; fin = str((cad.kid(st, "copper_finish") or [0, ""])[1]).lower(); named = {}
    for x in cad.kids(st, "layer"):
        if len(x) > 1 and x[1] in ("F.Mask", "F.SilkS"): named[x[1]] = str((cad.kid(x, "color") or [0, ""])[1]).strip().lower()
    def pick(c, names, other):
        if re.fullmatch(r"#[0-9a-f]{6}([0-9a-f]{2})?", c): return c[:7]
        return next((n for n in names if n in c), other)
    mask = pick(named.get("F.Mask", ""), MASKS, "green")
    if mask == "black" and "matt" in named["F.Mask"]: mask = "matte"
    return {"mask": mask, "ink": pick(named.get("F.SilkS", ""), ("white", "black", "yellow"), "black" if mask in ("white", "yellow") else "white"),
            "finish": "hasl" if re.search(r"hasl|\bhal\b|tin|silver", fin) else "osp" if "osp" in fin else "enig"}


def solder(cad, root, parts, bot, top):
    """Every joint you can see: {"smd": [[x, y, turn, length, width, gap, height, side]], "tht": [[x, y, turn, rx, ry, pin, height, side]]}, in mm and degrees.
    An smd joint's length runs from the pad's open end towards the part; gap is how far along it the part's own lead begins. pin is the lead's share of the pad's radius."""
    smd, tht = [], []; r3 = lambda *v: [round(float(x), 3) for x in v]
    for f in cad.kids(root, "footprint"):
        ref = cad.prop(f, "Reference") or next((t[2] for t in cad.kids(f, "fp_text") if len(t) > 2 and t[1] == "reference"), ""); P = parts.get(ref)
        if P is None: continue   # no part in the picture, so nothing to solder
        fx, fy, fr = cad.xy(f); lo, hi = P.min(0), P.max(0); mid = (lo + hi) / 2; pads = []
        for p in cad.kids(f, "pad"):
            sz, ls = cad.kid(p, "size"), [str(x) for x in (cad.kid(p, "layers") or [0])[1:]]; sides, bare = ([s for s in "FB" if {f"{s}.{k}", f"*.{k}", f"F&B.{k}"} & set(ls)] for k in ("Cu", "Mask"))
            if len(p) < 5 or p[2] not in ("smd", "thru_hole") or not sz or len(sz) < 3 or not sides: continue
            x, y, a = cad.xy(p); dx, dy = cad.rot(x, y, fr); x, y, w, h = fx + dx, fy + dy, cad.num(sz[1]), cad.num(sz[2])   # a pad's own angle already has the part's in it
            if p[3] == "custom":   # its size is only the anchor: the shape is drawn beside it
                q = np.array([(-w / 2, -h / 2), (w / 2, h / 2)] + [(cad.num(c[1]), cad.num(c[2])) for g in cad.kids(cad.kid(p, "primitives") or [], "gr_poly") for c in cad.kids(cad.kid(g, "pts") or [], "xy")])
                (ax, ay), (bx, by) = q.min(0), q.max(0); dx, dy = cad.rot((ax + bx) / 2, (ay + by) / 2, a); x, y, w, h = x + dx, y + dy, bx - ax, by - ay
            dr = [cad.num(v) for v in (cad.kid(p, "drill") or [0])[1:] if isinstance(v, str) and re.fullmatch(r"[\d.]+", v)] if p[2] == "thru_hole" else []
            if min(w, h) > 0 and (dr or p[2] == "smd"): pads.append((x, y, a, w, h, dr, bare if dr else sides, any(v.endswith(".Paste") for v in ls)))
        flat = [p for p in pads if not p[5]]; pasted = any(p[7] for p in flat); area = np.median([p[3] * p[4] for p in flat]) if flat else 0
        for x, y, a, w, h, dr, sides, paste in pads:
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); X, Y = P[:, 0] - x, P[:, 2] - y; U, V = X * c - Y * s, X * s + Y * c   # the model's points along the pad's own two sides
            if dr:
                dw, dh = dr[0], dr[-1]; back = "B" if fpside(cad, f) == "F" else "F"
                if min(dw, dh) <= 0.25 or min(w - dw, h - dh) < 0.1: continue   # a stitching via, or a hole with no ring to solder
                q = (abs(U) < dw * 0.52) & (abs(V) < dh * 0.52); pin = 0.72
                if q.any(): pin = min(0.95, max(0.3, ((np.ptp(U[q]) / dw) + (np.ptp(V[q]) / dh)) / 2))
                gap = (min(w, h) - min(dw, dh) * pin) / 2; tall = min(1.05, max(0.35, gap * 1.15))
                for sd in sides:   # none where the solder mask covers the hole
                    out = (P[q, 1].max() - top if sd == "F" else bot - P[q, 1].min()) if q.any() else 0
                    tht.append(r3(x, y, a, w * 0.48, h * 0.48, min(0.9, pin * min(dw, dh) / min(w, h)), min(tall if sd == back else tall * 0.55, max(0.25, out * 0.8)), sd == "F"))
                continue
            if pasted and not paste: continue
            R = [(abs(w * c) + abs(h * s)) / 2, (abs(w * s) + abs(h * c)) / 2]
            if lo[0] < x - R[0] - 0.05 and hi[0] > x + R[0] + 0.05 and lo[2] < y - R[1] - 0.05 and hi[2] > y + R[1] + 0.05 and len(flat) > 2: continue   # wholly under its part
            other = next((p for p in flat if len(flat) == 2 and (p[0], p[1]) != (x, y)), None); to = (other[0] - x, other[1] - y) if other else (mid[0] - x, mid[2] - y)
            du, dv = to[0] * c - to[1] * s, to[0] * s + to[1] * c   # the way to the part's middle, along the pad's two sides
            wide = w >= h * 1.25 if max(w, h) >= min(w, h) * 1.25 and not other and w * h < area * 1.8 else abs(du) >= abs(dv)   # a lead lies along its pad; a big tab or a chip's end faces the middle
            L, B, S, T, sg = (w, h, U, V, 1 if du >= 0 else -1) if wide else (h, w, V, U, 1 if dv >= 0 else -1)
            S = S * sg + L / 2; q = (S > -0.05) & (S < L) & (abs(T) < B * 0.55 + 0.05); gap, tall = L * 0.35, min(w, h) * 0.22
            for sd in sides:
                Z = P[:, 1] - top if sd == "F" else bot - P[:, 1]; k = q & (Z > -0.2)
                if k.any(): gap = max(0.0, float(S[k].min())); end = float(Z[k & (S < gap + 0.06)].max()); tall = min(max(end * 0.55, min(end * 0.85, 0.3)), gap * 1.2 + 0.02, 0.5)
                turn = a + (0 if wide else -90) + (180 if sg < 0 else 0)
                smd.append(r3(x, y, turn, L, B, min(gap, L * 0.7), max(0.02, tall), sd == "F"))
    return {"smd": smd, "tht": tht}


def fpside(cad, f): return "B" if str((cad.kid(f, "layer") or [0, "F.Cu"])[1]).startswith("B.") else "F"


def main(cli, pcb, d, tag):
    s = importlib.util.spec_from_file_location("cad", Path(__file__).with_name("cad.py")); cad = importlib.util.module_from_spec(s); s.loader.exec_module(cad)
    d = Path(d); (lo, hi), parts = model(d / "model.glb"); root = cad.sexpr(Path(pcb).read_text(errors="replace"))
    return {**faces(cad, cli, pcb, root, d, tag, lo[0], lo[2], hi[0], hi[2]), **colours(cad, root), **solder(cad, root, parts, lo[1], hi[1])}


if __name__ == "__main__":
    try: print(json.dumps(main(*sys.argv[1:5]), separators=(",", ":")))
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as e: sys.exit(str(e)[-300:])
