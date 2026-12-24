// What changed between two versions of a 3D model: parts added, taken away, moved or turned, and where a part's own shape differs.
// It reads the two GLB files the viewer draws (cad.py model3d and pcb_glb) and knows nothing of the page, so node can test it
// (web/test/test_diff_model.mjs). Lengths are in mm, in the GLB's own frame (Y up); words give them as the CAD file has them (Z up).
//
// The same solid meshed twice can come out in different triangles, because the mesher's step follows the size of the whole file. So two
// shapes are held against each other as surfaces: a place differs where a point on one lies farther than `tol` from the other.
import { tr } from "../core/dom.js";
import { noName } from "./partname.js";

const MAX_ROWS = 200, MAX_PLACES = 12, MAX_TRI = 1.5e6, STEP = 0.0012;   // STEP: the mesher's own step (step2glb.mjs: 0.001 of the size), with a little room
const n1 = v => String(+v.toFixed(v < 10 ? 2 : 1)), dims = d => `${n1(d[0])} × ${n1(d[2])} × ${n1(d[1])} mm`;
const vol = v => v >= 1000 ? `${+(v / 1000).toPrecision(4)} cm³` : `${+v.toPrecision(3)} mm³`;

// ---------- the file ----------
const COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, KIND = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
export function readGlb(buf) {
  const d = new DataView(buf); if (buf.byteLength < 20 || d.getUint32(0, true) !== 0x46546c67) throw new Error("not a GLB file");
  const n = d.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), at = 20 + n + 8;
  const got = new Map();
  const read = i => {   // an accessor as one packed array
    if (got.has(i)) return got.get(i);
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], K = KIND[a.componentType], c = COUNT[a.type]; if (!v || !K || !c || a.sparse) throw new Error("this file's shapes are packed in a way that can't be compared");
    const from = at + (v.byteOffset || 0) + (a.byteOffset || 0), w = K.BYTES_PER_ELEMENT, step = v.byteStride || c * w; let r;
    if (step === c * w) r = from % w ? new K(buf.slice(from, from + a.count * c * w)) : new K(buf, from, a.count * c);
    else { r = new K(a.count * c); for (let i = 0; i < a.count; i++) r.set(new K(buf.slice(from + i * step, from + i * step + c * w)), i * c); }
    if (a.normalized) { const m = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType]; r = Float32Array.from(r, x => Math.max(x / m, -1)); }
    got.set(i, r); return r;
  };
  return { json, read };
}
const mul = (a, b) => { const r = new Array(16); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) r[c * 4 + i] = a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3]; return r; };
function matrix(n) {
  if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [a, b, c] = n.scale || [1, 1, 1], [p, q, r] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + w * z) * a, 2 * (x * z - w * y) * a, 0, 2 * (x * y - w * z) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + w * x) * b, 0, 2 * (x * z + w * y) * c, 2 * (y * z - w * x) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1];
}

/** The parts of a model as the viewer lists them (model3d.js collect), but an assembly inside it is opened up to its own named parts.
 *  title: what the only part of a file that names none is called. → [{ id: its node, name, key: the names above it and its own, meshes: [[matrix in mm, mesh]] }] */
export function partsOf(glb, title = "") {
  const { json } = glb, N = json.nodes || [], kids = i => i < 0 ? json.scenes[json.scene || 0].nodes : N[i].children || [], raw = i => i < 0 ? "" : N[i].name || "";
  const named = i => kids(i).some(k => !noName(raw(k)) || named(k)), out = [], seen = new Map();
  let top = -1; const chain = []; while (kids(top).length === 1 && N[kids(top)[0]].mesh === undefined && kids(kids(top)[0]).length) { top = kids(top)[0]; chain.push(top); }
  const under = (i, m, list) => { const w = mul(m, matrix(N[i])); if (N[i].mesh !== undefined) list.push([w, N[i].mesh]); for (const k of kids(i)) under(k, w, list); return list; };
  const meshName = i => (N[i].mesh !== undefined && json.meshes[N[i].mesh].name) || kids(i).map(meshName).find(Boolean) || "";
  const say = (i, up) => {   // a piece with only an instance's number is named by its mesh: "lite-main_soldermask" is the board's soldermask
    let n = noName(raw(i)) ? up : raw(i);
    if (!n) { const w = meshName(i), m = noName(w) ? "" : w, k = m.replace(/^.*_(?=[^_]+$)/, ""); n = !m ? "Part" : /^pcb$/i.test(k) ? "Board" : m !== k ? "Board " + k : m; }
    return n;
  };
  const go = (i, m, path) => {
    if (N[i].mesh === undefined && named(i)) { const w = mul(m, matrix(N[i])), p = noName(raw(i)) ? path : [...path, raw(i)]; for (const k of kids(i)) go(k, w, p); return; }
    const own = say(i, ""), c = seen.get(own) || 0, meshes = under(i, m, []); if (!meshes.length) return; seen.set(own, c + 1);
    out.push({ id: i, name: c ? `${own} ${c + 1}` : own, plain: own === "Part", in: path.at(-1) || "", key: [...path, own].join("/"), meshes });
  };
  let base = [1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1]; for (const i of chain) base = mul(base, matrix(N[i]));   // metres to mm
  for (const i of kids(top)) go(i, base, []);
  if (title && out.length === 1 && out[0].plain) out[0].name = title;
  return out;
}

/** Each triangle of a part, nine numbers in mm: f(x0, y0, z0, x1, …). */
function each(glb, part, f) {
  for (const [m, mi] of part.meshes) for (const p of glb.json.meshes[mi].primitives) {
    if (p.mode !== undefined && p.mode !== 4 || p.attributes.POSITION === undefined) continue;
    if (p.extensions && p.extensions.KHR_draco_mesh_compression) throw new Error("this file's shapes are packed in a way that can't be compared");
    const P = glb.read(p.attributes.POSITION), I = p.indices === undefined ? null : glb.read(p.indices), n = P.length / 3, W = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; W[i] = m[0] * x + m[4] * y + m[8] * z + m[12]; W[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; W[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]; }
    for (let t = 0, e = I ? I.length : n; t + 2 < e; t += 3) { const a = 3 * (I ? I[t] : t), b = 3 * (I ? I[t + 1] : t + 1), c = 3 * (I ? I[t + 2] : t + 2); f(W[a], W[a + 1], W[a + 2], W[b], W[b + 1], W[b + 2], W[c], W[c + 1], W[c + 2]); }
  }
}

// ---------- one part in numbers ----------
const q = v => Math.round(v * 1000) | 0;   // micrometres
/** A triangle's own number, whichever corner it begins at, its place moved by (dx, dy, dz). */
function hashOf(x0, y0, z0, x1, y1, z1, x2, y2, z2) {
  const one = (x, y, z) => { let h = Math.imul(q(x), 73856093) ^ Math.imul(q(y), 19349663) ^ Math.imul(q(z), 83492791); h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); return (h ^ h >>> 13) | 0; };
  const a = one(x0, y0, z0), b = one(x1, y1, z1), c = one(x2, y2, z2); return ((a + b + c) >>> 0) * 2097152 + ((Math.imul(a, b) + Math.imul(b, c) + Math.imul(c, a)) >>> 11);
}
function measure(glb, part) {
  if (part.S !== undefined) return part;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], g = [0, 0, 0], M = [0, 0, 0, 0, 0, 0], A = [0, 0, 0]; let S = 0, V = 0, n = 0, h1 = 0, h2 = 0, o = null;
  each(glb, part, (x0, y0, z0, x1, y1, z1, x2, y2, z2) => {
    o ||= [x0, y0, z0]; n++;
    const h = hashOf(x0, y0, z0, x1, y1, z1, x2, y2, z2); h1 = (h1 + h % 4294967296) % 4294967296; h2 = (h2 + Math.floor(h / 65536)) % 4294967296;
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0, vx = x2 - x0, vy = y2 - y0, vz = z2 - z0, nx = (uy * vz - uz * vy) / 2, ny = (uz * vx - ux * vz) / 2, nz = (ux * vy - uy * vx) / 2, a = Math.hypot(nx, ny, nz);
    const X = [x0 - o[0], x1 - o[0], x2 - o[0]], Y = [y0 - o[1], y1 - o[1], y2 - o[1]], Z = [z0 - o[2], z1 - o[2], z2 - o[2]], cx = (X[0] + X[1] + X[2]) / 3, cy = (Y[0] + Y[1] + Y[2]) / 3, cz = (Z[0] + Z[1] + Z[2]) / 3;
    S += a; g[0] += a * cx; g[1] += a * cy; g[2] += a * cz; A[0] += nx; A[1] += ny; A[2] += nz; V += (cx * nx + cy * ny + cz * nz) / 3;
    const k = a / 12, s = (P, Q, p, r) => k * (P[0] * Q[0] + P[1] * Q[1] + P[2] * Q[2] + 9 * p * r); M[0] += s(X, X, cx, cx); M[1] += s(Y, Y, cy, cy); M[2] += s(Z, Z, cz, cz); M[3] += s(X, Y, cx, cy); M[4] += s(Y, Z, cy, cz); M[5] += s(X, Z, cx, cz);
    for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]]) { if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z; if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z; }
  });
  if (!n) return Object.assign(part, { S: 0, V: 0, n, c: [0, 0, 0], M, e: [0, 0, 0], box: null, d: [0, 0, 0], hash: "", shut: false, colors: "" });
  const c = g.map(v => v / (S || 1)), K = [M[0] - S * c[0] * c[0], M[1] - S * c[1] * c[1], M[2] - S * c[2] * c[2], M[3] - S * c[0] * c[1], M[4] - S * c[1] * c[2], M[5] - S * c[0] * c[2]].map(v => v / (S || 1));
  const mats = new Set(); for (const [, mi] of part.meshes) for (const p of glb.json.meshes[mi].primitives) { const m = p.material !== undefined && glb.json.materials[p.material], f = m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor; mats.add(f ? f.slice(0, 3).map(v => v.toFixed(2)).join(" ") : ""); }
  return Object.assign(part, { S, V, n, c: c.map((v, i) => v + o[i]), M: K, e: spread(K), box: [...lo, ...hi], d: hi.map((v, i) => v - lo[i]), hash: `${n} ${h1} ${h2}`, shut: Math.hypot(...A) < 1e-3 * S && V > 0, colors: [...mats].sort().join(", ") });
}
/** What stays the same however a shape is turned: the three characteristic numbers of its spread. */
const spread = ([a, b, c, d, e, f]) => [a + b + c, a * b + b * c + c * a - d * d - e * e - f * f, a * b * c + 2 * d * e * f - a * e * e - b * f * f - c * d * d];
const near = (x, y, r) => Math.abs(x - y) <= r * Math.max(Math.abs(x), Math.abs(y), 1e-9), gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const alike = (a, b) => a.n === b.n && near(a.S, b.S, 3e-4) && near(a.V, b.V, 1e-3) && near(a.e[0], b.e[0], 1e-3) && Math.abs(a.e[1] - b.e[1]) <= 3e-3 * a.e[0] ** 2 && Math.abs(a.e[2] - b.e[2]) <= 3e-3 * a.e[0] ** 3;
const turned = (a, b) => a.M.some((v, i) => Math.abs(v - b.M[i]) > 4e-3 * a.e[0]);
/** The turns that could take part a to part b, each 9 numbers row by row: the one their places in the file tell, then those that lay the main axes of
 *  a's spread on b's (a shape and its mirror image have the same spread, so only true turns are tried). */
function turns(a, b) {
  const rot = m => { const c = [0, 4, 8].map(i => { const v = [m[i], m[i + 1], m[i + 2]], l = Math.hypot(...v) || 1; return v.map(x => x / l); }); return [0, 1, 2].map(r => c.map(v => v[r])); };
  const by = (P, Q) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => P[r][0] * Q[c][0] + P[r][1] * Q[c][1] + P[r][2] * Q[c][2])), out = [by(rot(b.meshes[0][0]), rot(a.meshes[0][0]))], P = axes(a.M), Q = axes(b.M);
  for (const s of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) out.push(by(Q, P.map(r => [r[0] * s[0], r[1] * s[1], r[2] * s[0] * s[1]])));
  return out;
}
const unturned = (a, b) => { const p = a.meshes[0][0], q = b.meshes[0][0]; return [0, 1, 2, 4, 5, 6, 8, 9, 10].every(i => Math.abs(p[i] - q[i]) < 1e-3 * 1000); };   // the matrices are in mm: a turn of 0.06° shows
/** The main axes of a spread, as the columns of a true turn (Jacobi's method). */
function axes([a, b, c, d, e, f]) {
  const A = [[a, d, f], [d, b, e], [f, e, c]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 0; k < 40; k++) { const [p, r] = [[0, 1], [0, 2], [1, 2]].sort((x, y) => Math.abs(A[y[0]][y[1]]) - Math.abs(A[x[0]][x[1]]))[0]; if (Math.abs(A[p][r]) < 1e-12 * (a + b + c)) break;
    const t = (A[r][r] - A[p][p]) / (2 * A[p][r]), g = Math.sign(t || 1) / (Math.abs(t) + Math.hypot(t, 1)), co = 1 / Math.hypot(g, 1), si = g * co;
    for (let i = 0; i < 3; i++) { const x = A[i][p], y = A[i][r]; A[i][p] = co * x - si * y; A[i][r] = si * x + co * y; } for (let i = 0; i < 3; i++) { const x = A[p][i], y = A[r][i]; A[p][i] = co * x - si * y; A[r][i] = si * x + co * y; } for (let i = 0; i < 3; i++) { const x = V[i][p], y = V[i][r]; V[i][p] = co * x - si * y; V[i][r] = si * x + co * y; } }
  const o = [0, 1, 2].sort((x, y) => A[y][y] - A[x][x]), W = V.map(r => o.map(i => r[i])), det = W[0][0] * (W[1][1] * W[2][2] - W[1][2] * W[2][1]) - W[0][1] * (W[1][0] * W[2][2] - W[1][2] * W[2][0]) + W[0][2] * (W[1][0] * W[2][1] - W[1][1] * W[2][0]);
  return det < 0 ? W.map(r => [r[0], r[1], -r[2]]) : W;
}

// ---------- where two surfaces differ ----------
/** Squared distance from a point to a triangle T[i..i+8] (Ericson, Real-Time Collision Detection, 5.1.5). */
function far2(px, py, pz, T, i) {
  const ax = T[i], ay = T[i + 1], az = T[i + 2], abx = T[i + 3] - ax, aby = T[i + 4] - ay, abz = T[i + 5] - az, acx = T[i + 6] - ax, acy = T[i + 7] - ay, acz = T[i + 8] - az, apx = px - ax, apy = py - ay, apz = pz - az;
  const at = (u, v) => { const x = apx - u * abx - v * acx, y = apy - u * aby - v * acy, z = apz - u * abz - v * acz; return x * x + y * y + z * z; };
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; if (d1 <= 0 && d2 <= 0) return at(0, 0);
  const bx = apx - abx, by = apy - aby, bz = apz - abz, d3 = abx * bx + aby * by + abz * bz, d4 = acx * bx + acy * by + acz * bz; if (d3 >= 0 && d4 <= d3) return at(1, 0);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0);
  const cx = apx - acx, cy = apy - acy, cz = apz - acz, d5 = abx * cx + aby * cy + abz * cz, d6 = acx * cx + acy * cy + acz * cz; if (d6 >= 0 && d5 <= d6) return at(0, 1);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return at(1 - w, w); }
  const s = 1 / (va + vb + vc); return at(vb * s, vc * s);
}
/** Triangles sorted into boxes: is(x, y, z) tells whether a point lies within t of one of them. */
function field(T, t, box) {
  const lo = [box[0] - t, box[1] - t, box[2] - t], d = [0, 1, 2].map(i => box[3 + i] - box[i] + 2 * t), n = T.length / 9; let cell = Math.max(Math.max(...d) / 72, 2 * t, 1e-6), dim, start, count;
  const span = (i, a) => { const x = T[i + a], y = T[i + 3 + a], z = T[i + 6 + a], m = dim[a] - 1; return [Math.max(0, Math.floor((Math.min(x, y, z) - t - lo[a]) / cell)), Math.min(m, Math.floor((Math.max(x, y, z) + t - lo[a]) / cell))]; };
  const over = f => { for (let k = 0, i = 0; k < n; k++, i += 9) { const [x0, x1] = span(i, 0), [y0, y1] = span(i, 1), [z0, z1] = span(i, 2); for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) f(x + dim[0] * (y + dim[1] * z), k); } };
  for (;;) { dim = d.map(v => Math.max(1, Math.ceil(v / cell))); start = new Uint32Array(dim[0] * dim[1] * dim[2] + 1); count = 0; for (let k = 0, i = 0; k < n; k++, i += 9) { const s = [0, 1, 2].map(a => span(i, a)); count += s.reduce((m, [p, q]) => m * Math.max(0, q - p + 1), 1); } if (count < 6e6 || cell > Math.max(...d)) break; cell *= 1.6; }
  over(c => { start[c + 1]++; }); for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const list = new Uint32Array(count), put = start.slice(); over((c, k) => { list[put[c]++] = k; });
  const t2 = t * t; let last = 0;   // the triangle that answered the last point often answers the next
  return (x, y, z) => {
    if (n && far2(x, y, z, T, last) <= t2) return true;
    const a = Math.floor((x - lo[0]) / cell), b = Math.floor((y - lo[1]) / cell), c = Math.floor((z - lo[2]) / cell); if (a < 0 || b < 0 || c < 0 || a >= dim[0] || b >= dim[1] || c >= dim[2]) return false;
    const i = a + dim[0] * (b + dim[1] * c); for (let j = start[i]; j < start[i + 1]; j++) if (far2(x, y, z, T, list[j] * 9) <= t2) { last = list[j] * 9; return true; } return false;
  };
}
function soup(glb, part, by, R = null) {   // R: a turn about the part's own middle, before the step `by`
  const T = new Float32Array(part.n * 9), c = part.c; let i = 0;
  each(glb, part, (...v) => { for (let k = 0; k < 9; k += 3) { let x = v[k], y = v[k + 1], z = v[k + 2]; if (R) { const p = x - c[0], q = y - c[1], r = z - c[2]; x = R[0] * p + R[1] * q + R[2] * r + c[0]; y = R[3] * p + R[4] * q + R[5] * r + c[1]; z = R[6] * p + R[7] * q + R[8] * r + c[2]; } T[i++] = x + by[0]; T[i++] = y + by[1]; T[i++] = z + by[2]; } }); return T;
}
/** Is b the very shape a is, taken there by the step d and the turn R? A few hundred of its triangles are asked first: most wrong turns fail there. */
function fits(ga, a, gb, b, tol, d, R) {
  const A = soup(ga, a, d, R), B = soup(gb, b, [0, 0, 0]), test = (T, on, by) => { for (let i = 0; i < T.length; i += 9 * by) if (!on(T[i], T[i + 1], T[i + 2]) || !on((T[i] + T[i + 3] + T[i + 6]) / 3, (T[i + 1] + T[i + 4] + T[i + 7]) / 3, (T[i + 2] + T[i + 5] + T[i + 8]) / 3)) return false; return true; };
  const onB = field(B, tol, b.box), some = Math.ceil(a.n / 300); if (!test(A, onB, some)) return false; if (some > 1 && !test(A, onB, 1)) return false;
  return test(B, field(A, tol, b.box), 1);
}
/** Where part b's surface is not part a's (moved by `by`), in separate places, largest first:
 *  [{ box, added: mm³ (below nothing: taken away), dir: the way it faces }]. Null when there is too much to go through. */
export function places(ga, a, gb, b, tol, by = [0, 0, 0]) {
  if (a.n + b.n > MAX_TRI) return null;
  const A = soup(ga, a, by), B = soup(gb, b, [0, 0, 0]), setA = new Set(), setB = new Set(), h = (T, i) => hashOf(T[i], T[i + 1], T[i + 2], T[i + 3], T[i + 4], T[i + 5], T[i + 6], T[i + 7], T[i + 8]);
  for (let i = 0; i < A.length; i += 9) setA.add(h(A, i)); for (let i = 0; i < B.length; i += 9) setB.add(h(B, i));
  const left = (T, other) => { const r = []; for (let i = 0; i < T.length; i += 9) if (!other.has(h(T, i))) r.push(i); return r; }, la = left(A, setB), lb = left(B, setA); if (!la.length && !lb.length) return [];
  const box = [0, 1, 2].map(i => Math.min(a.box[i] + by[i], b.box[i])).concat([3, 4, 5].map(i => Math.max(a.box[i] + by[i - 3], b.box[i]))), size = gap(box, box.slice(3)), step = size / 90, g = Math.max(size / 45, 2 * tol), mid = [0, 1, 2].map(i => (box[i] + box[i + 3]) / 2);
  const cells = new Map(), key = (x, y, z) => (Math.floor((x - box[0]) / g) + 2) + 256 * ((Math.floor((y - box[1]) / g) + 2) + 256 * (Math.floor((z - box[2]) / g) + 2));
  const go = (T, idx, on, sign) => { for (const i of idx) {
    const x0 = T[i], y0 = T[i + 1], z0 = T[i + 2], ux = T[i + 3] - x0, uy = T[i + 4] - y0, uz = T[i + 5] - z0, vx = T[i + 6] - x0, vy = T[i + 7] - y0, vz = T[i + 8] - z0;
    const nx = (uy * vz - uz * vy) / 2, ny = (uz * vx - ux * vz) / 2, nz = (ux * vy - uy * vx) / 2, L = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)), n = Math.min(idx.length > 60000 ? 2 : 40, Math.max(2, Math.ceil(L / step))), w = 1 / (n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < 2 * (n - r) - 1; c++) {   // the middles of its n × n pieces, each as large as the others
      const up = c % 2 === 0, k = c >> 1, u = (k + (up ? 1 / 3 : 2 / 3)) / n, v = (r + (up ? 1 / 3 : 2 / 3)) / n, x = x0 + u * ux + v * vx, y = y0 + u * uy + v * vy, z = z0 + u * uz + v * vz; if (on(x, y, z)) continue;
      const id = key(x, y, z); let q = cells.get(id); if (!q) cells.set(id, q = { box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], v: 0, n: [0, 0, 0], s: [0, 0, 0] });
      for (const [a, b] of up ? [[k, r], [k + 1, r], [k, r + 1]] : [[k + 1, r], [k, r + 1], [k + 1, r + 1]]) { const p = [x0 + (a * ux + b * vx) / n, y0 + (a * uy + b * vy) / n, z0 + (a * uz + b * vz) / n]; for (let j = 0; j < 3; j++) { if (p[j] < q.box[j]) q.box[j] = p[j]; if (p[j] > q.box[3 + j]) q.box[3 + j] = p[j]; } }
      q.v += sign * ((x - mid[0]) * nx + (y - mid[1]) * ny + (z - mid[2]) * nz) * w / 3; q.n[0] += sign * nx * w; q.n[1] += sign * ny * w; q.n[2] += sign * nz * w; if (sign > 0 || !lb.length) { q.f ||= [0, 0, 0]; q.f[0] += nx * w; q.f[1] += ny * w; q.f[2] += nz * w; } const s = Math.hypot(nx, ny, nz) || 1; q.s[0] += nx * nx / s * w; q.s[1] += ny * ny / s * w; q.s[2] += nz * nz / s * w;
    }
  } };
  if (lb.length) go(B, lb, field(A, tol, box), 1); if (la.length) go(A, la, field(B, tol, box), -1);
  // Boxes that touch are one place. A volume is only told apart from its middle, so what each place's own outline adds is taken with it.
  const out = [], seen = new Set();
  for (const id0 of cells.keys()) { if (seen.has(id0)) continue; seen.add(id0); const p = { box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], added: 0, n: [0, 0, 0], f: [0, 0, 0], s: [0, 0, 0], area: 0 }, line = [id0];
    while (line.length) { const id = line.pop(), c = cells.get(id); for (let j = 0; j < 3; j++) { p.box[j] = Math.min(p.box[j], c.box[j]); p.box[3 + j] = Math.max(p.box[3 + j], c.box[3 + j]); p.n[j] += c.n[j]; p.s[j] += c.s[j]; if (c.f) p.f[j] += c.f[j]; } p.added += c.v; p.area += c.s[0] + c.s[1] + c.s[2];
      for (let z = -1; z < 2; z++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const o = id + x + 256 * (y + 256 * z); if (cells.has(o) && !seen.has(o)) { seen.add(o); line.push(o); } } }
    const m = [0, 1, 2].map(j => (p.box[j] + p.box[j + 3]) / 2 - mid[j]); p.added -= (m[0] * p.n[0] + m[1] * p.n[1] + m[2] * p.n[2]) / 3;   // measured from the place's own middle: an open edge counts for less
    const l = Math.hypot(...p.f), ax = p.s.indexOf(Math.min(...p.s)); p.dir = l > .15 * p.area ? p.f.map(v => v / l) : [0, 1, 2].map(j => j === ax ? 1 : 0); p.two = l <= .15 * p.area;   // two: it can be looked at from either side, as a hole can
    out.push({ box: p.box, added: p.added, dir: p.dir, two: p.two, area: p.area }); }
  return out.sort((x, y) => y.area - x.area);
}

// ---------- the two models ----------
/** a and b: readGlb()'s answers, the older first. → { changes, count, same, notes, more, shift, tol }. A change: { kind: "add" | "del" | "mod",
 *  what, lines, note, where: box in mm, ids: [node in a, node in b], dir }. shift: how far the older one is moved to lie on the newer; tol: how
 *  close two surfaces lie to be one; kept: [node in a, node in b, in another colour?] of each part whose shape and place are as they were. */
export async function diffModels(a, b, pause = () => {}, title = "") {
  const A = partsOf(a, title), B = partsOf(b, title), sizeOf = L => { const q = [0, 1, 2].map(i => Math.max(...L.map(p => p.box ? p.box[3 + i] : -Infinity)) - Math.min(...L.map(p => p.box ? p.box[i] : Infinity))); return q.map(v => v > 0 ? v : 0); };
  let t = Date.now(); const breathe = async () => { if (Date.now() - t > 40) { await pause(); t = Date.now(); } };
  for (const p of A) { measure(a, p); await breathe(); } for (const p of B) { measure(b, p); await breathe(); }
  const sa = sizeOf(A), sb = sizeOf(B), size = Math.max(...sa, ...sb), even = sa.every((v, i) => near(v, sb[i], 1e-6)), tol = even ? Math.max(.005, size * 2e-5) : Math.max(.01, size * STEP);

  // A file whose origin moved: if one step brings most parts onto their old places, the two are laid on each other first.
  const groups = (S, k) => { const m = new Map(); for (const p of S) { const i = k(p); m.has(i) ? m.get(i).push(p) : m.set(i, [p]); } return m; }, GA = groups(A, p => p.key), GB = groups(B, p => p.key), far = v => Math.hypot(...v), went = (x, y) => [0, 1, 2].map(i => x.box && y.box ? (y.box[i] + y.box[i + 3] - x.box[i] - x.box[i + 3]) / 2 : NaN), mid = L => { const b = [0, 1, 2].map(i => Math.min(...L.map(p => p.box ? p.box[i] : Infinity)) + Math.max(...L.map(p => p.box ? p.box[3 + i] : -Infinity))); return b.map(v => v / 2); };
  let shift = [0, 0, 0]; {
    const lone = [...GA].filter(([k, x]) => x.length === 1 && GB.get(k)?.length === 1 && alike(x[0], GB.get(k)[0])).map(([k, [x]]) => went(x, GB.get(k)[0])), ma = mid(A), mb = mid(B), few = A.slice(0, 600);
    const steps = [lone.length && [0, 1, 2].map(i => lone.map(w => w[i]).sort((p, q) => p - q)[lone.length >> 1]), sa.every((v, i) => near(v, sb[i], 1e-3)) && mb.map((v, i) => v - ma[i])].filter(s => s && s.every(Number.isFinite) && far(s) > .02);
    const hits = s => few.filter(x => (GB.get(x.key) || []).some(y => went(x, y).every((v, i) => Math.abs(v - s[i]) < .02) && alike(x, y))).length;
    let best = steps.length ? hits(shift) : 0; for (const s of steps) { const h = hits(s); if (h > best && h > .6 * few.length) { best = h; shift = s; } }
  }

  // Which part became which: the same name and the same shape in the same place, then the nearest of the same shape, then what is left of the name.
  const pairs = [], openA = new Set(A), openB = new Set(B), join = (x, y) => { pairs.push([x, y]); openA.delete(x); openB.delete(y); };
  const pass = (k, ok, score) => { const g = groups(openA, k); for (const [i, ys] of groups(openB, k)) { const xs = g.get(i); if (!xs) continue;
    if (xs.length * ys.length > 4e6) { xs.forEach((x, j) => ys[j] && ok(x, ys[j]) && join(x, ys[j])); continue; }
    const c = []; for (const x of xs) for (const y of ys) if (ok(x, y)) c.push([score(x, y), x, y]); c.sort((p, q) => p[0] - q[0]); for (const [, x, y] of c) if (openA.has(x) && openB.has(y)) join(x, y); } };
  const by = (x, y) => Math.hypot(y.c[0] - x.c[0] - shift[0], y.c[1] - x.c[1] - shift[1], y.c[2] - x.c[2] - shift[2]), own = p => p.key.split("/").at(-1), yes = () => true;
  pass(p => p.key + "|" + p.hash, yes, by); pass(p => p.key, alike, by); pass(p => own(p), alike, by); pass(p => p.key, (x, y) => openA.size + openB.size < 3000 || by(x, y) < size / 4, by);
  let titled = 0; const was = new Map(); { const before = pairs.length; pass(p => p.hash, yes, by); for (const [x, y] of pairs.slice(before)) if (x.plain !== y.plain) titled += x.plain ? 1 : -1; else if (own(x) !== own(y)) was.set(y, own(x)); }   // the same thing in the same place under another name

  const rows = [], count = {}, notes = [], kept = []; let same = 0, hidden = false; const alone = A.length === 1 && B.length === 1, add = r => { rows.push(r); count[r.kind] = (count[r.kind] || 0) + 1; }, within = p => p.in && !p.name.startsWith(p.in) ? tr("in") + " " + p.in : "";
  const moved = box => box && box.map((v, i) => v + shift[i % 3]), joined = (p, q) => !p ? q : !q ? p : p.map((v, i) => i < 3 ? Math.min(v, q[i]) : Math.max(v, q[i]));
  for (const [x, y] of pairs) {
    await breathe();
    const lines = [], d = [0, 1, 2].map(i => y.c[i] - x.c[i] - shift[i]), off = Math.hypot(...d), color = x.colors !== y.colors, name = was.get(y);
    let spots = [], odd = false, where = joined(moved(x.box), y.box), turn = null, rigid = false;
    // A plate in its old place whose hole went to the other end is also that plate turned round: with the same outline and no turn in the file, the hole moved.
    const still = x.box && y.box && moved(x.box).every((v, i) => Math.abs(v - y.box[i]) <= tol) && unturned(x, y);
    if (alike(x, y) && !still && (off > .02 || turned(x, y))) {   // the same numbers: but only a part that lies on the other one, once taken there, has moved
      const all = d.map((v, i) => v + shift[i]), small = x.n + y.n < MAX_TRI; rigid = !turned(x, y) && (!small || fits(a, x, b, y, tol, all, null));
      if (!rigid) for (const R of small ? turns(x, y) : []) { await breathe(); if (fits(a, x, b, y, tol, all, R)) { rigid = true; turn = Math.acos(Math.min(1, Math.max(-1, (R[0] + R[4] + R[8] - 1) / 2))) * 180 / Math.PI; break; } }
    }
    if (rigid) { if (turn > .05) lines.push(tr(`turned ${+turn.toFixed(1)}°`)); if (off > .02) lines.push(tr(`moved ${n1(off)} mm`)); }
    else if (x.hash !== y.hash || off > .02) {
      spots = x.n && y.n ? places(a, x, b, y, tol, shift) : []; await breathe(); odd = !spots || spots.length > 0; if (!odd && x.hash !== y.hash && !even) hidden = true;
      if (odd) { const p = dims(x.d), r = dims(y.d); if (p !== r) lines.push(["Size", p, r]); if (x.shut && y.shut && vol(x.V) !== vol(y.V)) lines.push(["Volume", vol(x.V), vol(y.V)]); if (!lines.length) lines.push(tr("new shape")); }
    }
    if (!lines.length) kept.push([x.id, y.id, color]);
    if (color) lines.push(tr("another colour")); if (name) lines.unshift(tr(`was ${name}`));
    if (!lines.length) { same++; continue; }
    const whole = gap(where, where.slice(3)), few = (spots || []).filter(s => gap(s.box, s.box.slice(3)) < .8 * whole), ids = [x.id, y.id];
    const one = odd && !color && !name && few.length === 1 && spots.length === 1 && lines.length === 1 && typeof lines[0] === "string";   // nothing but this one place: its own row says it all
    if (!one) add({ kind: "mod", what: y.name, lines, note: within(y), where, ids });
    const min = 1e-3 * Math.max(1, Math.abs(y.V)) ** (2 / 3) * tol;
    for (const s of few.slice(0, MAX_PLACES)) {
      const sd = [0, 1, 2].map(i => s.box[3 + i] - s.box[i]), solid = x.shut && y.shut && Math.abs(s.added) > min;
      add({ kind: solid ? s.added > 0 ? "add" : "del" : "mod", what: dims(sd), lines: [tr(solid ? s.added > 0 ? "material added" : "material removed" : "new shape")], note: alone ? "" : tr("in") + " " + y.name, where: s.box, ids, dir: s.dir, two: s.two, place: true });
    }
    if (few.length > MAX_PLACES) notes.push(tr(`and ${few.length - MAX_PLACES} more places in ${y.name}`));
  }
  for (const p of openA) add({ kind: "del", what: p.name, lines: p.box ? [dims(p.d)] : [], note: within(p), where: moved(p.box), ids: [p.id, null] });
  for (const p of openB) add({ kind: "add", what: p.name, lines: p.box ? [dims(p.d)] : [], note: within(p), where: p.box, ids: [null, p.id] });
  if (same && rows.length) notes.push(tr(same === 1 ? "1 part is the same" : `${same} parts are the same`));
  if (titled) notes.push(tr(titled > 1 ? `${titled} parts have a name now` : titled > 0 ? "1 part has a name now" : titled < -1 ? `${-titled} parts have no name now` : "1 part has no name now"));
  if (Math.hypot(...shift) > .02) notes.push(tr(`The whole model moved ${n1(Math.hypot(...shift))} mm in its file. Here the two are lined up.`));
  if (hidden) notes.push(tr(`Differences under ${n1(tol)} mm aren't listed.`));
  return { changes: rows.slice(0, MAX_ROWS), more: Math.max(0, rows.length - MAX_ROWS), count, same: 0, notes, kept, shift, tol, size };
}
