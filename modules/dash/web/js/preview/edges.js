// The real edges and sides of a meshed part, for Measure (model3d.js). OpenCASCADE gives each face of a STEP file its own corners, so corners
// shared by triangles make a face, and where two faces meet is an edge. A file without that (STL, OBJ, 3MF) has its edges where its surface bends sharply.
//   shapeOf({ position, index }) → { edges, sides, sideOf }; numbers in the mesh's own units
//     edge: { kind: "line" | "circle" | "arc" | "curve", at: [[x, y, z], ...], len, r?, mid?, axis?, dir? }
//     sides: { kind: "flat" | "round" | "curved", size?: [long, short], r?, tall?, normal? }, read when asked for
// The corners of the mesh lie on the real curve, so a line's length and a circle's radius are the file's own. A "curve" is the sum of its steps.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, along = (p, d, t) => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
const SHARP = Math.cos(30 * Math.PI / 180), TURN = Math.cos(40 * Math.PI / 180);   // a round edge is drawn in steps of up to 29°

/** The circle through three points: { mid, r, axis }, or null when they lie on a line. */
function circle(a, b, c) {
  const u = sub(b, a), v = sub(c, a), n = cross(u, v), nn = dot(n, n), uu = dot(u, u), vv = dot(v, v); if (nn < 1e-10 * uu * vv) return null;
  const w = cross(n, u), z = cross(v, n), k = 1 / (2 * nn), m = [0, 1, 2].map(i => (z[i] * uu + w[i] * vv) * k);
  return { mid: [a[0] + m[0], a[1] + m[1], a[2] + m[2]], r: len(m), axis: unit(n) };
}
const straight = (p, tol) => { const d = unit(sub(p[p.length - 1], p[0])); return len(sub(p[p.length - 1], p[0])) > tol && p.every(q => len(cross(sub(q, p[0]), d)) <= tol); };
const lineOf = p => ({ kind: "line", at: [p[0], p[p.length - 1]], len: len(sub(p[p.length - 1], p[0])), dir: unit(sub(p[p.length - 1], p[0])) });
function roundOf(p, tol, closed) {
  if (p.length < 3) return null;
  const n = p.length, c = closed ? circle(p[0], p[Math.floor((n - 1) / 3)], p[Math.floor(2 * (n - 1) / 3)]) : circle(p[0], p[n >> 1], p[n - 1]); if (!c || closed && n < 7) return null;
  let turn = 0, small = Infinity, wide = 0;
  for (const q of p) { const d = sub(q, c.mid); if (Math.abs(len(d) - c.r) > tol || Math.abs(dot(d, c.axis)) > tol) return null; }
  for (let i = 1; i < n; i++) { const s = len(sub(p[i], p[i - 1])); small = Math.min(small, s); wide = Math.max(wide, s); turn += 2 * Math.asin(Math.min(1, s / 2 / c.r)); }
  if (wide > c.r * 0.8) return null;                    // a square's corners lie on a circle too
  if (n === 3 && wide - small > wide * 0.02) return null;   // any three points do; an arc's steps are of one size
  return { kind: closed ? "circle" : "arc", at: p, len: closed ? 2 * Math.PI * c.r : turn * c.r, r: c.r, mid: c.mid, axis: c.axis };
}
const curveOf = p => { let l = 0; for (let i = 1; i < p.length; i++) l += len(sub(p[i], p[i - 1])); return { kind: "curve", at: p, len: l }; };

/** One run of corners without a sharp turn → the lines and arcs it is made of, or one curve. */
function pieces(p, tol, closed) {
  if (closed) { const c = roundOf(p, tol, true); if (c) return [c]; } else if (straight(p, tol)) return [lineOf(p)];
  const c = closed ? null : roundOf(p, tol, false); if (c) return [c];
  if (closed) {   // a slot's outline: begin where a line begins, so no piece is cut in two
    let k = 0, best = 0; for (let i = 1; i < p.length; i++) { const l = len(sub(p[i], p[i - 1])); if (l > best) { best = l; k = i - 1; } }
    p = [...p.slice(k, -1), ...p.slice(0, k + 1)];
  }
  const out = []; let i = 0;
  while (i < p.length - 1) {
    let j = i + 1, got = null;
    for (let e = i + 2; e < p.length && straight(p.slice(i, e + 1), tol); e++) j = e;
    if (j === i + 1) for (let e = i + 3; e < p.length; e++) { const r = roundOf(p.slice(i, e + 1), tol, false); if (!r) break; got = r; j = e; }
    if (!got && j === i + 1) { const r = i + 2 < p.length && (i + 3 >= p.length || !roundOf(p.slice(i + 1, i + 4), tol, false)) && roundOf(p.slice(i, i + 3), tol, false); if (r) { got = r; j = i + 2; } }
    out.push(got || lineOf(p.slice(i, j + 1))); i = j;
  }
  return out.length > 12 || out.filter(e => e.kind === "line").length > out.length / 2 + 2 ? [curveOf(p)] : out;   // a free curve falls into many short lines
}

export function shapeOf({ position: P, index: I }) {
  const n = P.length / 3, tris = (I ? I.length : n) / 3 | 0, ix = I || Uint32Array.from({ length: n }, (_, i) => i), at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; }
  const big = len(sub(hi, lo)) || 1, far = Math.max(...lo.map(Math.abs), ...hi.map(Math.abs)), near = Math.max(big * 2e-6, far * 2.5e-7), tol = near * 4;
  // Corners on one spot are one corner
  const spot = new Uint32Array(n), cell = new Map(), spots = [];
  for (let i = 0; i < n; i++) {
    const p = at(i), q = p.map(v => Math.floor(v / near / 4)); let s = -1;
    look: for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const k of cell.get(`${q[0] + a},${q[1] + b},${q[2] + c}`) || []) if (len(sub(spots[k], p)) <= near) { s = k; break look; }
    if (s < 0) { s = spots.length; spots.push(p); const k = q.join(); if (cell.has(k)) cell.get(k).push(s); else cell.set(k, [s]); }
    spot[i] = s;
  }
  // Triangles that share a corner of the mesh are one side
  const up = Uint32Array.from({ length: n }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < tris; t++) { const a = root(ix[t * 3]); up[root(ix[t * 3 + 1])] = a; up[root(ix[t * 3 + 2])] = root(a); }
  const side = new Int32Array(tris), number = new Map(), normal = new Array(tris);
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [0, 1, 2].map(k => spots[spot[ix[t * 3 + k]]]), x = cross(sub(b, a), sub(c, a)); normal[t] = len(x) > near * near ? unit(x) : null;
    const r = root(ix[t * 3]); if (!number.has(r)) number.set(r, number.size); side[t] = number.get(r);
  }
    const meet = new Map();
  for (let t = 0; t < tris; t++) for (let k = 0; k < 3; k++) {
    const a = spot[ix[t * 3 + k]], b = spot[ix[t * 3 + (k + 1) % 3]]; if (a === b) continue;
    const key = a < b ? a * spots.length + b : b * spots.length + a; if (meet.has(key)) meet.get(key).push(t); else meet.set(key, [t]);
  }
  const faced = !!I && number.size <= tris * 0.6 && (number.size > 1 || [...meet.values()].some(t => t.length === 1));   // one side, and open: a side with a colour of its own
  const next = new Map(), pair = new Map(), join = (a, b) => { if (next.has(a)) next.get(a).push(b); else next.set(a, [b]); };
  for (const [key, ts] of meet) {
    const [s, t] = ts, bend = ts.length === 2 && normal[s] && normal[t] ? Math.abs(dot(normal[s], normal[t])) < SHARP || dot(normal[s], normal[t]) < 0 : false;
    if (!(ts.length !== 2 || bend || faced && side[s] !== side[t])) continue;
    const a = Math.floor(key / spots.length), b = key % spots.length; join(a, b); join(b, a);
    pair.set(key, faced ? [...new Set(ts.map(t => side[t]))].sort((x, y) => x - y).join() : "");
  }
  // Follow them from corner to corner: a run ends where three meet, where the sides beside it change, and at a sharp turn
  const keyOf = (a, b) => a < b ? a * spots.length + b : b * spots.length + a, done = new Set(), edges = [];
  const on = (a, b) => { const to = next.get(b); if (to.length !== 2) return -1; const c = to[0] === a ? to[1] : to[0]; return c !== a && pair.get(keyOf(a, b)) === pair.get(keyOf(b, c)) && dot(unit(sub(spots[b], spots[a])), unit(sub(spots[c], spots[b]))) > TURN ? c : -1; };
  for (const key of pair.keys()) {
    if (done.has(key)) continue; done.add(key); const run = [Math.floor(key / spots.length), key % spots.length]; let closed = false;
    for (let way = 0; way < 2 && !closed; way++) {
      for (;;) { const b = run[run.length - 1], c = on(run[run.length - 2], b); if (c < 0) break; const k = keyOf(b, c); if (done.has(k)) { closed = c === run[0] || run.length > 2 && c === run[1] && b === run[0]; if (closed && run[run.length - 1] !== run[0]) run.push(run[0]); break; } done.add(k); run.push(c); if (c === run[0]) { closed = true; break; } }
      if (!closed) run.reverse();
    }
    edges.push(...pieces(run.map(i => spots[i]), tol, closed));
  }

  const known = new Map();
  /** The side a triangle is on, or null when the file doesn't say where a side ends. */
  function sideOf(tri) {
    if (!faced || !(tri >= 0 && tri < tris)) return null; const s = side[tri]; if (known.has(s)) return known.get(s);
    const mine = [], pts = new Set(); for (let t = 0; t < tris; t++) if (side[t] === s) { if (normal[t]) mine.push(t); for (let k = 0; k < 3; k++) pts.add(spot[ix[t * 3 + k]]); }
    const p = [...pts].map(i => spots[i]), n0 = mine.length ? normal[mine[0]] : [0, 0, 1], spread = (d, q = p) => { let a = Infinity, b = -Infinity; for (const x of q) { const v = dot(x, d); if (v < a) a = v; if (v > b) b = v; } return b - a; };
    let out = { kind: "curved" };
    if (spread(n0) <= tol) {   // flat: its size along its longest straight edge, and across it
      let d = null, l = 0; for (const t of mine) for (let k = 0; k < 3; k++) { const a = spot[ix[t * 3 + k]], b = spot[ix[t * 3 + (k + 1) % 3]], q = pair.has(keyOf(a, b)) && sub(spots[b], spots[a]); if (q && len(q) > l) { l = len(q); d = unit(q); } }
      if (d) out = { kind: "flat", normal: n0, size: [spread(d), spread(cross(n0, d))].sort((a, b) => b - a) };
    } else {   // round: every triangle stands along one axis, and every corner is as far from it
      let axis = null, most = 0; for (const t of mine) { const c = cross(n0, normal[t]); if (len(c) > most) { most = len(c); axis = unit(c); } }
      if (axis && most > 0.05 && mine.every(t => Math.abs(dot(normal[t], axis)) < 2e-3)) {
        const flat = p.map(q => along(q, axis, -dot(q, axis))), a = flat[0]; let b = a, c = a, w = 0;
        for (const q of flat) if (len(sub(q, a)) > len(sub(b, a))) b = q; for (const q of flat) { const h = len(cross(sub(q, a), unit(sub(b, a)))); if (h > w) { w = h; c = q; } }
        const o = w > tol && circle(a, b, c); if (o && flat.every(q => Math.abs(len(sub(q, o.mid)) - o.r) <= tol * 2)) out = { kind: "round", r: o.r, tall: spread(axis), axis };
      }
    }
    known.set(s, out); return out;
  }
  return { edges, sideOf, faced };
}
