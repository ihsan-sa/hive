// A 3D file as one GLB for the side panel's 3D viewer (web/js/preview/model3d.js), run by cad.py's model3d():
//   node step2glb.mjs INPUT OUTPUT.glb
// STEP/IGES/BREP are meshed by OpenCASCADE (web/vendor/occt-import-js, LGPL-2.1, run unmodified as a separate module);
// STL (binary or ASCII) and VRML 2 (KiCad's .wrl: Shapes with a Material and an IndexedFaceSet) are read here.
// Out: Y up, metres, one material per colour. Prints one JSON line {meshes, triangles} on success.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { faceColours } from "./stepcolour.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const [inp, out] = process.argv.slice(2);
if (!inp || !out) { console.error("usage: node step2glb.mjs INPUT OUTPUT.glb"); process.exit(2); }
const ext = inp.toLowerCase().split(".").pop();
const GREY = [0.58, 0.6, 0.64];
let TREE = null;   // the file's assembly tree, as occt-import-js gives it: { name, meshes: [part index], children: [..] }; null: every part at the top   // a part with no colour of its own: mid grey, so its edges read under the light

// A part: { pos: Float32Array (mm, the file's axes), nrm: Float32Array|null, groups: [{ color:[r,g,b], idx: Uint32Array }] }
async function readOcct(buf) {
  const occtimportjs = createRequire(import.meta.url)(join(HERE, "web/vendor/occt-import-js/occt-import-js.js"));
  const occt = await occtimportjs({ locateFile: f => join(HERE, "web/vendor/occt-import-js", f) });
  const fmt = ext === "iges" || ext === "igs" ? "iges" : ext === "brep" ? "brep" : "step";
  const r = occt.ReadFile(fmt, buf, { linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio", linearDeflection: 0.001, angularDeflection: 0.5 });
  if (!r || !r.success) throw new Error("OpenCASCADE couldn't read this file");
  TREE = r.root || null;
  if (fmt === "step") try { faceColours(Buffer.from(buf.buffer, buf.byteOffset, buf.length).toString("latin1"), r.meshes); } catch (e) { console.error("face colours: " + (e.message || e)); }   // the shape is right without them
  return r.meshes.map(m => {
    const idx = m.index.array, base = m.color || GREY, by = new Map();
    const faces = m.brep_faces && m.brep_faces.length ? m.brep_faces : [{ first: 0, last: idx.length / 3 - 1, color: null }];
    for (const f of faces) {
      const c = f.color || base, k = c.map(v => v.toFixed(3)).join(",");
      if (!by.has(k)) by.set(k, { color: c, tri: [] });
      const t = by.get(k).tri;
      for (let i = f.first * 3; i < (f.last + 1) * 3; i++) t.push(idx[i]);
    }
    return { name: m.name || "", pos: Float32Array.from(m.attributes.position.array), nrm: m.attributes.normal ? Float32Array.from(m.attributes.normal.array) : null,
             groups: [...by.values()].map(g => ({ color: g.color, idx: Uint32Array.from(g.tri) })) };
  });
}

function readStl(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = buf.length >= 84 ? dv.getUint32(80, true) : 0;
  const pos = [];
  if (n && 84 + n * 50 === buf.length) {
    for (let i = 0; i < n; i++) for (let v = 0; v < 3; v++) for (let a = 0; a < 3; a++) pos.push(dv.getFloat32(84 + i * 50 + 12 + v * 12 + a * 4, true));
  } else {
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g; const t = new TextDecoder().decode(buf); let m;
    while ((m = re.exec(t))) pos.push(+m[1], +m[2], +m[3]);
  }
  if (!pos.length) throw new Error("no triangles in this STL");
  return [{ pos: Float32Array.from(pos), nrm: null, groups: [{ color: GREY, idx: Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) }] }];
}

// VRML 2, as KiCad and most CAD tools write it: Shape { appearance ... Material { diffuseColor r g b } geometry IndexedFaceSet { coord Coordinate { point [..] } coordIndex [..] } }
// DEF/USE of materials is followed; transforms are not (KiCad's footprint models don't use them). Units as written (KiCad: 1 unit = 0.1 inch).
function readWrl(buf) {
  const t = new TextDecoder().decode(buf).replace(/#[^\n]*/g, "");
  const defs = new Map(), parts = [];
  const shapeRe = /\bShape\s*\{/g; let m;
  while ((m = shapeRe.exec(t))) {
    let d = 1, i = shapeRe.lastIndex;
    for (; i < t.length && d; i++) d += t[i] === "{" ? 1 : t[i] === "}" ? -1 : 0;
    const s = t.slice(shapeRe.lastIndex, i); shapeRe.lastIndex = i;
    let color = GREY;
    const md = s.match(/DEF\s+(\S+)\s+Material\s*\{([^}]*)\}/), mu = s.match(/material\s+USE\s+(\S+)/), mm = s.match(/Material\s*\{([^}]*)\}/);
    const dc = b => { const c = (b || "").match(/diffuseColor\s+(\S+)\s+(\S+)\s+(\S+)/); return c ? [+c[1], +c[2], +c[3]] : null; };
    if (md) { color = dc(md[2]) || GREY; defs.set(md[1], color); } else if (mu && defs.has(mu[1])) color = defs.get(mu[1]); else if (mm) color = dc(mm[1]) || GREY;
    const pt = s.match(/point\s*\[([^\]]*)\]/), ci = s.match(/coordIndex\s*\[([^\]]*)\]/);
    if (!pt || !ci) continue;
    const pos = Float32Array.from(pt[1].split(/[\s,]+/).filter(Boolean).map(Number)), tri = [];
    let poly = [];
    for (const x of ci[1].split(/[\s,]+/).filter(Boolean).map(Number)) {
      if (x < 0) { for (let k = 1; k + 1 < poly.length; k++) tri.push(poly[0], poly[k], poly[k + 1]); poly = []; } else poly.push(x);
    }
    for (let k = 1; k + 1 < poly.length; k++) tri.push(poly[0], poly[k], poly[k + 1]);
    if (tri.length) parts.push({ pos: pos.map(v => v * 2.54), nrm: null, groups: [{ color, idx: Uint32Array.from(tri) }] });   // 0.1 in -> mm
  }
  if (!parts.length) throw new Error("no shapes in this VRML file");
  return parts;
}

function normals(pos, groups) {
  const n = new Float32Array(pos.length);
  for (const g of groups) for (let i = 0; i < g.idx.length; i += 3) {
    const a = g.idx[i] * 3, b = g.idx[i + 1] * 3, c = g.idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const p of [a, b, c]) { n[p] += nx; n[p + 1] += ny; n[p + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

function glb(parts) {
  const chunks = [], views = [], accs = [], meshes = [], mats = [], matOf = new Map(), meshOf = new Map(); let off = 0, tris = 0;
  const push = (arr, target) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(b); const pad = (4 - b.length % 4) % 4; if (pad) chunks.push(Buffer.alloc(pad)); views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); off += b.length + pad; return views.length - 1; };
  for (const [pi, p] of parts.entries()) {
    if (!p.pos.length) continue;
    // Z up (CAD) -> Y up (glTF), mm -> m
    const P = new Float32Array(p.pos.length), N0 = p.nrm && p.nrm.length === p.pos.length ? p.nrm : normals(p.pos, p.groups), N = new Float32Array(P.length);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) {
      P[i] = p.pos[i] / 1000; P[i + 1] = p.pos[i + 2] / 1000; P[i + 2] = -p.pos[i + 1] / 1000;
      N[i] = N0[i]; N[i + 1] = N0[i + 2]; N[i + 2] = -N0[i + 1];
      for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], P[i + a]); mx[a] = Math.max(mx[a], P[i + a]); }
    }
    accs.push({ bufferView: push(P, 34962), componentType: 5126, count: P.length / 3, type: "VEC3", min: mn, max: mx }); const pa = accs.length - 1;
    accs.push({ bufferView: push(N, 34962), componentType: 5126, count: N.length / 3, type: "VEC3" }); const na = accs.length - 1;
    const prims = [];
    for (const g of p.groups) {
      if (!g.idx.length) continue;
      const k = g.color.map(v => (+v).toFixed(3)).join(",");
      if (!matOf.has(k)) { matOf.set(k, mats.length); mats.push({ pbrMetallicRoughness: { baseColorFactor: [...g.color.map(Number), 1], metallicFactor: 0.1, roughnessFactor: 0.6 }, doubleSided: true }); }
      accs.push({ bufferView: push(g.idx, 34963), componentType: 5125, count: g.idx.length, type: "SCALAR" });
      prims.push({ attributes: { POSITION: pa, NORMAL: na }, indices: accs.length - 1, material: matOf.get(k) });
      tris += g.idx.length / 3;
    }
    if (prims.length) { meshOf.set(pi, meshes.length); meshes.push({ name: p.name || undefined, primitives: prims }); }
  }
  if (!meshes.length) throw new Error("the file has no surfaces to show");
  // Nodes: the assembly tree with its names (an assembly, its sub-assemblies, its parts), so the viewer can list and pick them.
  const nodes = [];
  const leaf = pi => { const m = meshOf.get(pi); if (m === undefined) return -1; nodes.push({ name: parts[pi].name || undefined, mesh: m }); return nodes.length - 1; };
  const walk = t => {
    const kids = [...(t.meshes || []).map(leaf), ...(t.children || []).map(walk)].filter(i => i >= 0);
    if (!kids.length) return -1;
    if (kids.length === 1 && !(t.children || []).length) { const k = nodes[kids[0]]; if (!k.name && t.name) k.name = t.name; return kids[0]; }
    nodes.push({ name: t.name || undefined, children: kids }); return nodes.length - 1;
  };
  let roots;
  if (TREE) { const r = walk(TREE); roots = r < 0 ? [] : nodes[r].mesh === undefined && !nodes[r].name ? nodes[r].children : [r]; }
  else roots = parts.map((_, i) => leaf(i)).filter(i => i >= 0);
  const json = { asset: { version: "2.0", generator: "hive dash step2glb" }, scene: 0, scenes: [{ nodes: roots }],
                 nodes, meshes, materials: mats, accessors: accs, bufferViews: views, buffers: [{ byteLength: off }] };
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const bin = Buffer.concat(chunks), head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return { buf: Buffer.concat([head, jh, js, bh, bin]), meshes: meshes.length, tris };
}

try {
  const buf = new Uint8Array(readFileSync(inp));
  const parts = ext === "stl" ? readStl(buf) : ext === "wrl" || ext === "vrml" ? readWrl(buf) : await readOcct(buf);
  const g = glb(parts);
  writeFileSync(out, g.buf);
  console.log(JSON.stringify({ meshes: g.meshes, triangles: g.tris }));
} catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
