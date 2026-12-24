"""Merges each mesh's primitives that share a material into one, so a viewer issues one draw call per (mesh, material)
instead of one per primitive. Nodes, names and materials are kept; the buffer is rebuilt.
usage: python3 -I glbmerge.py IN.glb OUT.glb"""
import json, struct, sys
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}

def load(path):
    b = open(path, "rb").read()
    assert b[:4] == b"glTF"
    jl = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + jl])
    o = 20 + jl; bl = struct.unpack("<I", b[o:o + 4])[0]; bin_ = b[o + 8:o + 8 + bl]
    return j, bin_

def read(j, bin_, ai):
    a = j["accessors"][ai]; bv = j["bufferViews"][a["bufferView"]]
    dt = np.dtype(CT[a["componentType"]]); n = NC[a["type"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0); stride = bv.get("byteStride", 0)
    if stride and stride != dt.itemsize * n:
        raw = np.frombuffer(bin_, np.uint8, count=stride * (a["count"] - 1) + dt.itemsize * n, offset=off)
        return np.stack([np.frombuffer(raw[i * stride:i * stride + dt.itemsize * n].tobytes(), dt) for i in range(a["count"])])
    return np.frombuffer(bin_, dt, count=a["count"] * n, offset=off).reshape(a["count"], n) if n > 1 else np.frombuffer(bin_, dt, count=a["count"], offset=off)

def main(src, dst):
    j, bin_ = load(src)
    assert not j.get("images") and len(j.get("buffers", [])) == 1, "only plain single-buffer GLBs"
    # what this merge can't keep (strips, morph targets, compressed or sparse or integer attributes) fails here, and cad.py keeps the unmerged GLB
    assert not j.get("extensionsRequired"), "an extension is required"
    for m in j["meshes"]:
        for p in m["primitives"]:
            assert p.get("mode", 4) == 4 and not p.get("targets"), "only plain triangle lists"
            for ai in p["attributes"].values():
                a = j["accessors"][ai]; assert a["componentType"] == 5126 and "bufferView" in a and "sparse" not in a, "only float attributes"
    out = bytearray(); views, accs = [], []
    def put(arr, target, typ, ct, minmax=False):
        while len(out) % 4: out.append(0)
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": arr.nbytes, "target": target})
        out.extend(arr.tobytes())
        a = {"bufferView": len(views) - 1, "componentType": ct, "count": int(arr.shape[0]), "type": typ}
        if minmax: a["min"] = arr.min(axis=0).tolist(); a["max"] = arr.max(axis=0).tolist()
        accs.append(a); return len(accs) - 1
    before = after = 0
    for m in j["meshes"]:
        groups = {}
        for p in m["primitives"]:
            before += 1
            key = (p.get("material"), p.get("mode", 4), tuple(sorted(p["attributes"])), "indices" in p)
            groups.setdefault(key, []).append(p)
        prims = []
        for (mat, mode, attrs, has_idx), ps in groups.items():
            data = {k: [] for k in attrs}; idx = []; base = 0
            for p in ps:
                cnt = j["accessors"][p["attributes"]["POSITION"]]["count"]
                for k in attrs: data[k].append(read(j, bin_, p["attributes"][k]).astype(np.float32, copy=False))
                idx.append((read(j, bin_, p["indices"]).astype(np.uint32) if has_idx else np.arange(cnt, dtype=np.uint32)) + base)
                base += cnt
            np_ = {"attributes": {}, "mode": mode}
            for k in attrs:
                arr = np.ascontiguousarray(np.concatenate(data[k]), dtype=np.float32)
                a = j["accessors"][ps[0]["attributes"][k]]
                np_["attributes"][k] = put(arr, 34962, a["type"], 5126, minmax=(k == "POSITION"))
            ii = np.concatenate(idx)
            np_["indices"] = put(ii.astype(np.uint16) if base < 65536 else ii, 34963, "SCALAR", 5123 if base < 65536 else 5125)
            if mat is not None: np_["material"] = mat
            prims.append(np_); after += 1
        m["primitives"] = prims
    j["bufferViews"], j["accessors"] = views, accs
    while len(out) % 4: out.append(0)
    j["buffers"] = [{"byteLength": len(out)}]
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(out), 0x004E4942)); f.write(out)
    print(json.dumps({"primitives_before": before, "primitives_after": after, "meshes": len(j["meshes"])}))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
