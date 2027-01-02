// Ink geometry (thread 112515205dbf): the person's strokes as filled outlines whose width follows the pressure, the agents'
// marks in a hand-drawn pen (recipes from ~/designs/ink-chat/mock/hand.py, seeded so a mark looks the same on every load),
// hold-to-snap shapes, and the closed-loop test that offers Ask / Side chat. Pure functions of numbers: no DOM here.
import { W, compileExpr } from "./grammar.js";
import { mathScan } from "../rich/mathscan.js";

// A small seeded random: the same mark draws the same wobble everywhere.
export function rnd(seed) {
  let a = typeof seed === "number" ? seed >>> 0 : [...String(seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.u = (lo, hi) => lo + (hi - lo) * f();
  return f;
}
const f1 = n => (Math.round(n * 10) / 10).toString();
const P = (x, y) => f1(x) + "," + f1(y);

/** Catmull-Rom through pts, as cubic Béziers (hand.py _smooth). */
export function smooth(pts, closed) {
  if (pts.length < 2) return pts.length ? `M${P(...pts[0])} l0,0` : "";
  const q = closed ? [pts.at(-1), ...pts, pts[0], pts[1]] : [pts[0], ...pts, pts.at(-1)];
  let d = `M${P(q[1][0], q[1][1])}`;
  for (let i = 1; i < q.length - 2; i++) {
    const [p0, p1, p2, p3] = [q[i - 1], q[i], q[i + 1], q[i + 2]];
    d += ` C${P(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)} ${P(p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)} ${P(p2[0], p2[1])}`;
  }
  return d;
}
/** The rough length of a path's polyline, for the write-on dash (hand.py length). */
export function plen(d) {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number); let L = 0;
  for (let i = 2; i + 1 < n.length; i += 2) L += Math.hypot(n[i] - n[i - 2], n[i + 1] - n[i - 1]);
  return Math.round(L * 1.1) + 10;
}

// ---------- the person's strokes ----------
/** outline() of a finished stroke, worked out once: its points array is never changed in place (a move makes a new one). A page of
 *  hundreds of strokes was outlined again, all of it, at every pen lift, and writing lagged (the person, 112720500c2d). */
const DONE = new WeakMap();
const BYID = new Map();   // the same stroke come back as new arrays (sent, then fetched): its outline is not worked out again
export function outlineOf(st) {
  if (!st.p) return "";
  let d = DONE.get(st.p); if (d !== undefined) return d;
  const k = st.id && st.id + ":" + st.p.length + ":" + (st.p[0] ? st.p[0][0] + "," + st.p[0][1] + "," + st.p.at(-1)[0] : "") + ":" + (st.w || "") + (st.t || "");
  d = k && BYID.get(k);
  if (d === undefined) { d = outline(st); if (k) { BYID.set(k, d); if (BYID.size > 6000) BYID.delete(BYID.keys().next().value); } }
  DONE.set(st.p, d);
  return d;
}
/** A stroke's outline: a filled path whose width follows the pressure (a pen) or the speed (a mouse, whose pressure is flat).
 *  It is a union of pieces that all wind the same way, so the default nonzero fill can't cut holes where they overlap: strips
 *  along the stretches that bend gently, and a round nib (a circle) at both ends and at each sharp turn. The old single outline
 *  turned inside out at a corner or at the little hook where the pen lifts, and its end caps flipped into notches, so writing
 *  looked grainy, like chalk (the person, thread 12121943ae1e, 12 Dec). Coordinates are relative and to .01 of a unit, so the
 *  path is no longer than before and stays smooth at the Write page's 4× zoom. */
export function outline(st) {
  const raw = st.p || [], hl = st.t === "hl", base = st.w || (hl ? 16 : 2.8), n0 = raw.length;
  if (!n0) return "";
  // a light smoothing pass, as before: each point 60% of the way from the last one to the pen, and the pen's own last point
  const sx = [raw[0][0]], sy = [raw[0][1]], sp = [raw[0][2] ?? .5];
  for (let i = 1; i < n0; i++) { const k = sx.length - 1; sx.push(sx[k] + (raw[i][0] - sx[k]) * .6); sy.push(sy[k] + (raw[i][1] - sy[k]) * .6); sp.push(raw[i][2] ?? .5); }
  if (n0 > 1) { sx.push(raw[n0 - 1][0]); sy.push(raw[n0 - 1][1]); sp.push(raw[n0 - 1][2] ?? .5); }
  const n1 = sx.length;
  // pressure: a pen's 0 is a missing reading (the tip landing or lifting), filled from its neighbours; then the median of three,
  // which takes out a lone spike (strokes saved before this read a missing 0 as .5), and a soft blur
  let f = -1; for (let i = 0; i < n1; i++) if (sp[i] > 0) { f = i; break; }
  if (f < 0) sp.fill(.5); else for (let i = 0, last = sp[f]; i < n1; i++) { if (sp[i] > 0) last = sp[i]; else sp[i] = last; }
  const flat = sp.every(p => Math.abs(p - .5) < .01);
  const med = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  const blur = a => a.map((v, i) => (a[Math.max(0, i - 1)] + 2 * v + a[Math.min(a.length - 1, i + 1)]) / 4);
  const pr = n1 < 3 ? sp : blur(sp.map((_, i) => { const j = Math.min(n1 - 2, Math.max(1, i)); return med(sp[j - 1], sp[j], sp[j + 1]); }));
  const width = (p, v) => hl ? base / 2 : !flat ? base * (.3 + .95 * Math.min(1, p)) / 2 : base * (1.05 - Math.min(.45, v / 30)) / 2;
  // a dot: one point, or a stroke smaller than a unit
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let i = 0; i < n1; i++) { if (sx[i] < bx0) bx0 = sx[i]; if (sx[i] > bx1) bx1 = sx[i]; if (sy[i] < by0) by0 = sy[i]; if (sy[i] > by1) by1 = sy[i]; }
  if (n0 < 2 || Math.max(bx1 - bx0, by1 - by0) < 1) return circ(sx[0], sy[0], Math.max(width(pr[0], 0) * (hl ? 1 : .55), base * .5));
  // drop points closer than a quarter unit to the last one kept: a zero-length step has no direction
  const kx = [sx[0]], ky = [sy[0]], kw = [width(pr[0], 0)];
  for (let i = 1; i < n1; i++) {
    const m = kx.length - 1, v = Math.hypot(sx[i] - kx[m], sy[i] - ky[m]);
    if (v >= .25) { kx.push(sx[i]); ky.push(sy[i]); kw.push(width(pr[i], v)); }
    else if (i === n1 - 1 && m > 0) { kx[m] = sx[i]; ky[m] = sy[i]; }
  }
  if (kx.length < 2) return circ(sx[0], sy[0], Math.max(kw[0] * (hl ? 1 : .55), base * .5));
  const kv = flat && !hl ? blur(blur(kw)) : kw;   // a mouse's width comes from its speed, which jumps from one event to the next
  // long steps (a fast stroke, a mouse) are filled in along a centripetal Catmull-Rom curve, so a quick loop stays round
  const X = [kx[0]], Y = [ky[0]], R = [kv[0]], nk = kx.length;
  for (let i = 0; i < nk - 1; i++) {
    const d = Math.hypot(kx[i + 1] - kx[i], ky[i + 1] - ky[i]);
    if (d > 3) {
      const p1 = [kx[i], ky[i]], p2 = [kx[i + 1], ky[i + 1]];
      const p0 = i ? [kx[i - 1], ky[i - 1]] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
      const p3 = i + 2 < nk ? [kx[i + 2], ky[i + 2]] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      const n = Math.ceil(d / 2);
      for (let k = 1; k < n; k++) { const q = cr(p0, p1, p2, p3, k / n); X.push(q[0]); Y.push(q[1]); R.push(kv[i] + (kv[i + 1] - kv[i]) * k / n); }
    }
    X.push(kx[i + 1]); Y.push(ky[i + 1]); R.push(kv[i + 1]);
  }
  const m = X.length, seg = new Array(m).fill(0);   // seg[i]: the length of the step that ends at point i
  let S = 0; for (let i = 1; i < m; i++) { seg[i] = Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]); S += seg[i]; }
  // the nib lands a little thin and lifts a little thin, over a stretch of the stroke's length (it was over 3 points, whatever their gap)
  if (!hl) for (let i = 0, s = 0; i < m; i++) {
    s += seg[i];
    R[i] *= Math.min(.55 + .45 * Math.min(1, s / (base * 1.6)), .7 + .3 * Math.min(1, (S - s) / (base * 1.2)));
  }
  // and the width changes no faster than a third of a unit for each unit along, both ways, so no spike pinches or bulges
  for (let i = 1; i < m; i++) R[i] = Math.max(base * .1, Math.min(R[i], R[i - 1] + .35 * seg[i]));
  for (let i = m - 2; i >= 0; i--) R[i] = Math.min(R[i], R[i + 1] + .35 * seg[i + 1]);
  // where it turns sharply (past 35°, or so tight the inner edge would fold back) a strip ends, and a circle rounds the corner
  const ux = new Array(m), uy = new Array(m);   // the direction of the step that starts at point i
  for (let i = 0; i < m - 1; i++) { const d = seg[i + 1] || 1; ux[i] = (X[i + 1] - X[i]) / d; uy[i] = (Y[i + 1] - Y[i]) / d; }
  const out = new Path();
  out.circle(X[0], Y[0], R[0]);
  let a = 0;   // the first point of the strip being built
  for (let i = 1; i < m; i++) {
    let brk = i === m - 1, ox = 0, oy = 0;
    if (!brk) {
      const c = ux[i - 1] * ux[i] + uy[i - 1] * uy[i];
      const t = Math.sqrt(Math.max(0, (1 - c) / (1 + c)));   // tan of half the turn
      brk = c < .82 || R[i] * t > .5 * Math.min(seg[i], seg[i + 1]);
      if (!brk) { const bx = ux[i - 1] + ux[i], by = uy[i - 1] + uy[i], bn = Math.hypot(bx, by), k = R[i] / Math.sqrt((1 + c) / 2) / bn; ox = -by * k; oy = bx * k; }
    }
    if (brk) { out.strip(X, Y, R, ux, uy, a, i); out.circle(X[i], Y[i], R[i]); a = i; }
    else out.off[i] = [ox, oy];
  }
  return out.d;
}
/** The point at t (0..1) between p1 and p2 on a centripetal Catmull-Rom curve (Barry-Goldman): no loops or cusps at uneven gaps. */
function cr(p0, p1, p2, p3, t) {
  const k = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const t1 = k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3), T = t1 + (t2 - t1) * t;
  const L = (a, b, ta, tb) => [a[0] + (b[0] - a[0]) * (T - ta) / (tb - ta), a[1] + (b[1] - a[1]) * (T - ta) / (tb - ta)];
  const A1 = L(p0, p1, 0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  return L(L(A1, A2, 0, t2), L(A2, A3, t1, t3), t1, t2);
}
const r2 = n => Math.round(n * 100) / 100;
const nf = n => { const s = String(r2(n)); return s.startsWith("0.") ? s.slice(1) : s.startsWith("-0.") ? "-" + s.slice(2) : s; };
/** A circle, wound the same way as the strips (sweep 0). */
function circ(x, y, r) {
  const rr = Math.max(.05, r2(r)), k = nf(rr) + "," + nf(rr) + " 0 1 0 ";
  return `M${nf(x - rr)},${nf(y)}a${k}${nf(2 * rr)},0a${k}${nf(-2 * rr)},0z`;
}
/** A path built from strips and circles, in relative steps from the rounded pen position (so the rounding never drifts). */
class Path {
  constructor() { this.d = ""; this.x = 0; this.y = 0; this.off = []; }
  M(x, y) { x = r2(x); y = r2(y); this.d += "M" + nf(x) + "," + nf(y); this.x = x; this.y = y; }
  l(x, y) { x = r2(x); y = r2(y); this.d += "l" + nf(x - this.x) + "," + nf(y - this.y); this.x = x; this.y = y; }
  q(x1, y1, x, y) { x1 = r2(x1); y1 = r2(y1); x = r2(x); y = r2(y); this.d += "q" + nf(x1 - this.x) + "," + nf(y1 - this.y) + " " + nf(x - this.x) + "," + nf(y - this.y); this.x = x; this.y = y; }
  circle(x, y, r) { this.d += circ(x, y, r); }
  /** The strip from point a to point b: out along one side and back along the other, each side a quadratic B-spline through the
   *  offset points (its corners at the points, its knots half-way between), square at both ends where a circle meets it. */
  strip(X, Y, R, ux, uy, a, b) {
    const L = [], Rt = [];
    for (let i = a; i <= b; i++) {
      let ox, oy;
      if (i === a) { ox = -uy[a] * R[i]; oy = ux[a] * R[i]; }
      else if (i === b) { ox = -uy[b - 1] * R[i]; oy = ux[b - 1] * R[i]; }
      else [ox, oy] = this.off[i];
      L.push([X[i] + ox, Y[i] + oy]); Rt.push([X[i] - ox, Y[i] - oy]);
    }
    const side = s => { for (let i = 1; i < s.length - 1; i++) this.q(s[i][0], s[i][1], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2); this.l(...s.at(-1)); };
    this.M(...L[0]); side(L); this.l(...Rt.at(-1)); side(Rt.reverse()); this.d += "z";
  }
}
export function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
const pathLen = pts => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };

/** A stroke that ends where it began, round something: {x,y,w,h} of what it encloses, or null. Used for Ask / Side chat. */
export function isLoop(pts, min = 14) {
  if (pts.length < 8) return null;
  const b = bbox(pts), diag = Math.hypot(b.w, b.h), L = pathLen(pts);
  if (b.w < min || b.h < min * .6) return null;
  const gap = Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
  // closed: the ends meet (or cross) within a quarter of its size, and it went round, not back and forth
  if (gap > Math.max(min * 1.5, diag * .28) || L < diag * 1.7) return null;
  let turn = 0;
  for (let i = 2; i < pts.length; i++) {
    const a = Math.atan2(pts[i - 1][1] - pts[i - 2][1], pts[i - 1][0] - pts[i - 2][0]), c = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
    let d = c - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; turn += d;
  }
  return Math.abs(turn) > Math.PI * 1.4 ? b : null;
}

/** Hold still at the end of a stroke: the clean shape it meant (an ellipse, a box or a line) as points, or null. */
export function snapShape(pts) {
  if (pts.length < 4) return null;
  const b = bbox(pts), diag = Math.hypot(b.w, b.h); if (diag < 12) return null;
  const pr = pts.reduce((s, p) => s + (p[2] ?? .5), 0) / pts.length, L = pathLen(pts);
  const a = pts[0], z = pts.at(-1), gap = Math.hypot(a[0] - z[0], a[1] - z[1]);
  if (gap / L > .85) return { k: "line", p: [[a[0], a[1], pr], [z[0], z[1], pr]] };
  if (gap > diag * .3) return null;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 || 1, ry = b.h / 2 || 1;
  const eRes = pts.reduce((s, p) => s + Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1), 0) / pts.length;
  const bRes = pts.reduce((s, p) => s + Math.min(Math.abs(p[0] - b.x) / rx, Math.abs(p[0] - b.x - b.w) / rx, Math.abs(p[1] - b.y) / ry, Math.abs(p[1] - b.y - b.h) / ry), 0) / pts.length;
  const out = [];
  if (bRes < eRes * .8) {
    const c = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h], [b.x, b.y]];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) out.push([c[i][0] + (c[i + 1][0] - c[i][0]) * j / 8, c[i][1] + (c[i + 1][1] - c[i][1]) * j / 8, pr]);
    out.push([b.x, b.y, pr]);
    return { k: "box", p: out };
  }
  const t0 = Math.atan2(a[1] - cy, a[0] - cx);
  for (let i = 0; i <= 48; i++) { const t = t0 + 2 * Math.PI * i / 48; out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t), pr]); }
  return { k: "ellipse", p: out };
}
/** The id-th point list's nearest distance to (x,y), for the eraser. */
export function nearStroke(st, x, y, r) {
  const p = st.p || [], w = (st.w || 3) / 2 + r;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[i + 1] || a, dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)) : 0;
    if (Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y) <= w) return true;
  }
  return false;
}

// ---------- the agents' pen ----------
// e: the ring's shape, 2 an ellipse and more a squarer loop (|x/rx|^e + |y/ry|^e = 1); j: how far the hand strays, 1 the usual;
// still: the sides ringRound pulled in to the middle of a gap ("L", "R", "T", "B"), where the hand goes straight along the side
const sq = (v, e) => e === 2 ? v : Math.sign(v) * Math.abs(v) ** (2 / e);
// how much the hand strays at the point (qx, qy) of the unit ring (1: as usual, 0: not at all): a still side has a letter just past
// it and the ringed ink just inside, 2 units each way in a tight gap, so the wobble and the loop's drift stay off that side
const calm = (qx, qy, still) => {
  const f = v => Math.max(0, Math.min(1, (.92 - Math.abs(v)) / .3));
  return Math.min(still.includes(qx < 0 ? "L" : "R") ? f(qx) : 1, still.includes(qy < 0 ? "T" : "B") ? f(qy) : 1);
};
const circleP = (cx, cy, rx, ry, r, over = .18, e = 2, j = 1, still = "") => {
  // a squarer loop takes more points: the smoothing cuts the corners between sparse ones (Dec 19 bench: the 2 in "= 2"). The hand's
  // wobble stays the 14-point loop's, eased between its points, so the extra points hold the corners and add no lumps (Dec 20
  // design pass: wobbled afresh at each of 22 points, a squarer ring came out dented)
  const a0 = r.u(200, 235) * Math.PI / 180, n = e === 2 ? 14 : 22, wob = Array.from({ length: 17 }, () => r.u(-.05, .06)), pts = [];
  for (let i = 17; i < n + 3; i++) r.u(0, 1);   // as many draws as one per point took, so what the seed draws next stays put
  const at = v => wob[Math.max(0, Math.min(16, v))];
  const ease = s => { const m = Math.min(15, Math.floor(s)), f = s - m, a = at(m - 1), b = at(m), c = at(m + 1), d = at(m + 2);
    return Math.max(-.05, Math.min(.06, b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))))); };   // through the wobble's points (Catmull-Rom), and no further than they go
  for (let i = 0; i < n + 3; i++) {
    const t = a0 + 2 * Math.PI * (1 + over) * i / (n + 2), qx = sq(Math.cos(t), e), qy = sq(Math.sin(t), e), k = still ? j * calm(qx, qy, still) : j;
    const s = n === 14 ? i : i * 16 / (n + 2), w = 1 + (n === 14 ? wob[i] : ease(s)) * k + .05 * s / 14 * k; pts.push([cx + rx * w * qx, cy + ry * w * qy]);
  }
  return [smooth(pts)];
};
const boxP = (x, y, w, h, r) => {
  const j = () => r.u(-2.2, 2.2), a = [x + j(), y + j()], b = [x + w + j(), y + j()], c = [x + w + j(), y + h + j()], d = [x + j(), y + h + j()];
  return [`M${P(a[0] - 3, a[1] + 1)} Q${P((a[0] + b[0]) / 2, a[1] - 1.5)} ${P(...b)} Q${P(b[0] + 1.5, (b[1] + c[1]) / 2)} ${P(...c)} Q${P((c[0] + d[0]) / 2, c[1] + 1.5)} ${P(...d)} Q${P(d[0] - 1.5, (d[1] + a[1]) / 2)} ${P(a[0] + 2, a[1] - 2)}`];
};
const headP = (x2, y2, ang, head = 12) => { const h = [-1, 1].map(s => { const a = ang + Math.PI - s * 28 * Math.PI / 180; return [x2 + head * Math.cos(a), y2 + head * Math.sin(a)]; }); return `M${P(...h[0])} L${P(x2, y2)} L${P(...h[1])}`; };
const arrowP = (pts, bow = .12) => {
  if (pts.length > 2) { const z = pts.at(-1), y = pts.at(-2); return [smooth(pts), headP(z[0], z[1], Math.atan2(z[1] - y[1], z[0] - y[0]))]; }
  const [[x1, y1], [x2, y2]] = pts, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
  const qx = mx - dy * bow, qy = my + dx * bow;
  return [`M${P(x1, y1)} Q${P(qx, qy)} ${P(x2, y2)}`, headP(x2, y2, Math.atan2(y2 - qy, x2 - qx))];
};
/** How far a two-point arrow bows, and to which side: the usual .12 unless that runs through the person's writing, then the bow
 *  (either side, up to .32) that crosses the least of it, as a tutor's pen curves round a word on its way. A long arrow ran straight
 *  through a word between its note and its target (study bench SB-23, real answer 121023462795: through "copper"). The strokes at
 *  its two ends are what it points from and at, so they don't count. own: the person's stroke boxes. */
export function arrowBow(pts, own = [], notes = []) {
  const [[x1, y1], [x2, y2]] = pts, dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
  if ((!own.length && !notes.length) || L < 60) return .12;
  const inB = (b, x, y, g) => x > b.x - g && x < b.x + b.w + g && y > b.y - g && y < b.y + b.h + g;
  const by = b => b.x < Math.max(x1, x2) + L * .2 && b.x + b.w > Math.min(x1, x2) - L * .2 && b.y < Math.max(y1, y2) + L * .2 && b.y + b.h > Math.min(y1, y2) - L * .2;
  // the notes already on the sheet count too (sheet.js layLayer), all but the one it comes from or points into: on a phone an arrow
  // ran through the words under a ring ("times 2x") to the ring above them. A note sits closer to its target than writing does
  const nl = notes.filter(b => by(b) && !inB(b, x1, y1, 12) && !inB(b, x2, y2, 12));
  const live = [...own.filter(b => by(b) && !inB(b, x1, y1, 20) && !inB(b, x2, y2, 20)), ...nl], n = Math.max(16, Math.ceil(L / 8));
  if (!live.length) return .12;
  const cost = bow => {   // the share of the arrow's length that runs through writing (a 4-unit margin round each stroke)
    const qx = (x1 + x2) / 2 - dy * bow, qy = (y1 + y2) / 2 + dx * bow; let c = 0;
    for (let i = 1; i < n; i++) { const t = i / n, u = 1 - t, x = u * u * x1 + 2 * u * t * qx + t * t * x2, y = u * u * y1 + 2 * u * t * qy + t * t * y2; if (live.some(b => inB(b, x, y, 4))) c++; }
    return c;
  };
  let best = .12, bc = cost(.12);
  // round a note it may bow further: a note is a block the arrow has to go round, writing has gaps it can run through
  for (const b of [-.12, .22, -.22, .32, -.32, ...nl.length ? [.42, -.42] : []]) { if (!bc) break; const c = cost(b); if (c < bc) { best = b; bc = c; } }
  return best;
}
const checkP = (x, y, s = 1.25) => [`M${P(x - 9 * s, y - 2 * s)} Q${P(x - 5 * s, y + 2 * s)} ${P(x - 2 * s, y + 8 * s)} Q${P(x + 5 * s, y - 8 * s)} ${P(x + 16 * s, y - 16 * s)}`];
const crossP = (x, y, s = 1.15) => [`M${P(x - 8 * s, y - 8 * s)} Q${P(x, y - 1)} ${P(x + 8 * s, y + 9 * s)}`, `M${P(x + 8 * s, y - 9 * s)} Q${P(x + 1, y)} ${P(x - 8 * s, y + 8 * s)}`];
const underP = (x1, y, x2, r, wob = 1.6) => { const pts = []; for (let i = 0; i < 7; i++) pts.push([x1 + (x2 - x1) * i / 6, y + r.u(-wob, wob) + i / 6 * 1.5]); return [smooth(pts)]; };

// How wide a note's words are, in sheet units at size n: measured in the hand font by the page (sheet.js setMeasure), so wrapping
// and the room kept round a note fit what is drawn; half the size per letter until then.
let MEASURE = null;
export function setMeasure(f) { MEASURE = f; }
const noteW = (s, n = NOTE) => { if (MEASURE) { const v = MEASURE(s, n); if (v > 0) return v; } return s.length * n * .5; };
// ---------- maths in a note: simple TeX as the characters it stands for (z^{-1} as z⁻¹, \frac{1}{2} as ½ or 1/2, \pi as π) ----------
const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ", k: "ᵏ", t: "ᵗ", x: "ˣ", j: "ʲ", m: "ᵐ", a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", T: "ᵀ", N: "ᴺ", "*": "*", " ": " " };
const SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎", n: "ₙ", i: "ᵢ", k: "ₖ", t: "ₜ", x: "ₓ", j: "ⱼ", m: "ₘ", a: "ₐ", e: "ₑ", o: "ₒ", p: "ₚ", s: "ₛ", r: "ᵣ", " ": " " };
const SYM = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", infty: "∞", cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠",
  approx: "≈", equiv: "≡", sim: "∼", propto: "∝", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftrightarrow: "⇔", iff: "⇔", implies: "⇒", mapsto: "↦", sum: "Σ", prod: "Π", int: "∫", oint: "∮", partial: "∂", nabla: "∇", neg: "¬", lnot: "¬",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩", forall: "∀", exists: "∃", emptyset: "∅", ldots: "…", cdots: "⋯", dots: "…", angle: "∠", circ: "∘", degree: "°", star: "⋆", ast: "∗", quad: "  ", qquad: "    ", Re: "Re", Im: "Im",
  sin: "sin", cos: "cos", tan: "tan", log: "log", ln: "ln", exp: "exp", lim: "lim", max: "max", min: "min",
  // names a note drew with their backslash, like \det (five sends on one sheet, 26 Dec): upright words in TeX too
  sec: "sec", csc: "csc", cot: "cot", arcsin: "arcsin", arccos: "arccos", arctan: "arctan", sinh: "sinh", cosh: "cosh", tanh: "tanh", coth: "coth", det: "det", dim: "dim", ker: "ker", rank: "rank", tr: "tr", deg: "deg", gcd: "gcd", arg: "arg", sgn: "sgn",
  sup: "sup", inf: "inf", limsup: "lim sup", liminf: "lim inf", argmax: "arg max", argmin: "arg min", Pr: "Pr", mod: "mod", bmod: "mod", perp: "⊥", parallel: "∥", therefore: "∴", because: "∵", vdots: "⋮", ell: "ℓ", hbar: "ħ", prime: "′" };
const BB = { R: "ℝ", C: "ℂ", N: "ℕ", Z: "ℤ", Q: "ℚ" };
const FRAC = { "1/2": "½", "1/3": "⅓", "2/3": "⅔", "1/4": "¼", "3/4": "¾", "1/5": "⅕", "1/8": "⅛" };
const ARG = String.raw`\{((?:[^{}]|\{[^{}]*\})*)\}`;
const script = (body, map, mark) => { const t = body.trim(); return [...t].every(c => map[c]) ? [...t].map(c => map[c]).join("") : mark + (t.length > 1 ? "(" + t + ")" : t); };
const atom = s => /^[\w.]+$|^\(.*\)$/.test(s) ? s : "(" + s + ")";
/** TeX in a note (inside $…$, or bare commands and scripts) as plain characters; words without TeX come back as they were. */
export function texText(src) {
  let s = String(src || "");
  for (let k = 0; k < 40; k++) {   // a matrix reads as [1 2; 3 4]
    const g = s.lastIndexOf("\\matgrid{"); if (g < 0) break;
    const [d, , body, end] = gridArgs(s, g + 8);
    s = s.slice(0, g) + (GRIDL[d[0]] || "") + gridCells(body).map(r => r.join(" ")).join("; ") + (GRIDR[d[1]] || "") + s.slice(end);
  }
  if (!/[\\^_$]/.test(s)) return s;
  s = s.replace(/(?<!\\)\$\$?/g, "");   // \$ is a dollar sign, not a fence (SB-19: "\$20" drew as "\20")
  for (let i = 0; i < 4; i++) {
    const was = s;
    s = s.replace(new RegExp(String.raw`\\[dt]?frac\s*${ARG}\s*${ARG}`, "g"), (_, a, b) => FRAC[a.trim() + "/" + b.trim()] || atom(a.trim()) + "/" + atom(b.trim()))
      .replace(new RegExp(String.raw`\\sqrt\s*${ARG}`, "g"), (_, a) => "√" + atom(a.trim()))
      .replace(new RegExp(String.raw`\\(?:mathbb|Bbb)\s*${ARG}`, "g"), (_, a) => BB[a.trim()] || a)
      .replace(new RegExp(String.raw`\\(?:mathrm|text|mathbf|mathit|operatorname|textrm|textbf|mathcal)\s*${ARG}`, "g"), (_, a) => a)
      .replace(new RegExp(String.raw`\\hat\s*${ARG}`, "g"), (_, a) => a.trim() + "\u0302").replace(new RegExp(String.raw`\\(?:bar|overline)\s*${ARG}`, "g"), (_, a) => a.trim() + "\u0304").replace(new RegExp(String.raw`\\vec\s*${ARG}`, "g"), (_, a) => a.trim() + "\u20D7")
      .replace(new RegExp(String.raw`\^\s*${ARG}`, "g"), (_, a) => script(a, SUP, "^")).replace(new RegExp(String.raw`_\s*${ARG}`, "g"), (_, a) => script(a, SUB, "_"));
    if (s === was) break;
  }
  return s.replace(/\^([\w+\-−])/g, (m, c) => SUP[c] || m).replace(/_([\w])/g, (m, c) => SUB[c] || m)
    .replace(/\\(left|right|big|Big|bigg|Bigg)\b\s*/g, "").replace(/\\([{}%#&$])/g, "$1").replace(/\\,|\\;|\\!|\\ /g, " ")
    .replace(/\\([A-Za-z]+)/g, (m, w) => SYM[w] ?? m);
}

// Matrices, cases and aligned lines: \begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix} drew as that raw code. grids() turns each one into
// \matgrid{sides}{columns}{cells, rows ended by \cr} before a note is split into words, so its spaces and \\ stay inside it.
const GRIDL = { b: "[", p: "(", v: "|", V: "‖", B: "{" }, GRIDR = { b: "]", p: ")", v: "|", V: "‖", B: "}" };
const ENVS = { matrix: "..", smallmatrix: "..", bmatrix: "bb", pmatrix: "pp", vmatrix: "vv", Vmatrix: "VV", Bmatrix: "BB", cases: "B." };
const side = t => { const c = t.replace(/\\/g, ""); return { "[": "b", "]": "b", "(": "p", ")": "p", "|": "v", "{": "B", "}": "B", lbrace: "B", rbrace: "B" }[c] || "."; };
function grids(src) {
  let s = src;
  for (let k = 0; k < 40; k++) {   // the first \end closes the last \begin before it: the inner one of two goes first
    const e = s.indexOf("\\end{"), b = e < 0 ? -1 : s.lastIndexOf("\\begin{", e), e2 = s.indexOf("}", e), b2 = s.indexOf("}", b);
    if (b < 0 || e2 < 0 || b2 > e) return s;
    const env = s.slice(b + 7, b2).replace("*", ""), twice = s[b - 1] === "\\";   // twice: every backslash doubled (see unesc)
    let left = s.slice(0, twice ? b - 1 : b), right = s.slice(e2 + 1), body = s.slice(b2 + 1, twice ? e - 1 : e), sides = ENVS[env] || "..", cols = env === "cases" ? "ll" : /^align|^split/.test(env) ? "rlrlrlrl" : "";
    if (env === "array") { const m = /^\s*\{([^{}]*)\}/.exec(body); if (m) { cols = m[1].replace(/[^lcr|]/g, ""); body = body.slice(m[0].length); } }
    const l = sides === ".." && /\\left\s?([[(|.]|\\{1,2}(?:\{|lbrace))\s?$/.exec(left.slice(-20)), r = l && /^\s?\\{1,2}right\s?([\])|.]|\\{1,2}(?:\}|rbrace))/.exec(right);
    if (r) { left = left.slice(0, left.length - left.slice(-20).length + l.index).replace(/\\$/, ""); right = right.slice(r[0].length); sides = side(l[1]) + side(r[1]); }
    body = body.replace(/(\\{2,4})([A-Za-z]*)/g, (m, k, w) => k.length === 3 ? "\\cr \\" + w : k.length === 2 && twice && TEXW.has(w) ? "\\" + w : "\\cr " + w)
      .replace(/\\?hline\b/g, "").replace(/\n|\\n(?![A-Za-z])/g, " ").trim();
    s = `${left}\\matgrid{${sides}}{${cols}}{${body}}${right}`;
  }
  return s;
}
/** The three {…} of a \matgrid whose first { is at i, and where it ends. */
function gridArgs(s, i) {
  const out = [];
  for (let k = 0; k < 3; k++) { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === "\\") j++; else if (s[j] === "{") d++; else if (s[j] === "}" && !--d) break; } out.push(s.slice(i + 1, j)); i = j + 1; }
  return [...out, i];
}
function gridCells(body) {
  const rows = [[""]]; let d = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i], r = rows.at(-1);
    if (c === "\\") { if (!d && /^\\cr(?![A-Za-z])/.test(body.slice(i, i + 4))) { rows.push([""]); i += 2; } else r[r.length - 1] += c + (body[++i] ?? ""); continue; }
    if (c === "{") d++; else if (c === "}") d--;
    if (c === "&" && !d) r.push(""); else r[r.length - 1] += c;
  }
  const t = rows.map(r => r.map(c => c.trim()));
  return t.length > 1 && t.at(-1).every(c => !c) ? t.slice(0, -1) : t;   // a \\ after the last row
}

// ---------- maths in the agent's hand (the person, 1201165434bb: "render latex in a handwritten font") ----------
// A note's TeX ($…$, or bare: z^{-1}, \frac{a}{b}, \sqrt{x}) is laid out as handwriting rather than turned into tiny Unicode:
// exponents raised at 70% of the size with a real minus, fractions stacked over a drawn bar, roots with a drawn sign. The result
// is text pieces at their own x, y and size (tspans of one <text>, so the agent's PNG paints them too) and pen paths.
const MINUS = s => s.replace(/-/g, "−");
const OPC = "∫∬∮∑∏", OPW = { int: "∫", iint: "∬", oint: "∮", sum: "∑", prod: "∏" };
/** TeX to a tree: a row is [atom]; an atom is {t: "s", s} | {t: "frac", a, b} | {t: "sqrt", a} | {t: "sc", base, sup, sub}. */
function texTree(src) {
  const s = String(src).replace(/(?<!\\)\$/g, ""); let i = 0;
  const group = () => { // {…} or one token
    while (s[i] === " ") i++;
    if (s[i] === "{") { i++; const r = row("}"); i++; return r; }
    if (s[i] === "\\") { const r = []; atom(r); return r; }
    return i < s.length ? [{ t: "s", s: s[i++] }] : [];
  };
  const atom = out => {
    const c = s[i];
    if (c === "\\") {
      const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); if (!m) { i++; return; }   // a lone backslash ending the note (an agent's line cut short) is dropped: it threw, and the sheet lost the note (test_ink_tex)
      i += m[0].length; const w = m[1];
      if (w === "frac" || w === "dfrac" || w === "tfrac") { const a = group(), b = group(); out.push({ t: "frac", a, b }); return; }
      if (w === "sqrt") { while (s[i] === " ") i++; if (s[i] === "[") { const j = s.indexOf("]", i); if (j > 0) i = j + 1; } out.push({ t: "sqrt", a: group() }); return; }
      if (["text", "mathrm", "mathbf", "mathit", "operatorname", "textrm", "textbf", "mathcal", "boldsymbol"].includes(w)) { out.push(...group()); return; }
      if (w === "matgrid") { const [d, cols, body, end] = gridArgs(s, i); i = end; out.push({ t: "mat", d, cols, rows: gridCells(body).map(r => r.map(texTree)) }); return; }
      if (w === "mathbb" || w === "Bbb") { const g = group(); out.push({ t: "s", s: g.map(x => BB[x.s] || x.s || "").join("") }); return; }
      if (["left", "right", "big", "Big", "bigg", "Bigg", "displaystyle", "limits"].includes(w)) return;
      if (w === "hat" || w === "bar" || w === "overline" || w === "vec" || w === "tilde") { const g = group(); const mk = { hat: "̂", bar: "̄", overline: "̄", vec: "⃗", tilde: "̃" }[w]; out.push({ t: "s", s: g.map(x => x.s || "").join("") + mk }); return; }
      if (w === "," || w === ";" || w === ":" || w === "!" || w === " " || w === "quad") { out.push({ t: "s", s: " " }); return; }
      if ("{}%#&$_".includes(w)) { out.push({ t: "s", s: w }); return; }
      if (OPW[w]) { out.push({ t: "op", s: OPW[w], sup: null, sub: null }); return; }
      out.push({ t: "s", s: SYM[w] ?? "\\" + w }); return;
    }
    // ∫ ∮ ∑ ∏ (and Σ, Π with a limit after them) are drawn tall in the pen, their limits beside or over and under them
    if (OPC.includes(c) || ((c === "Σ" || c === "Π") && /^\s*[\^_]/.test(s.slice(i + 1)))) { out.push({ t: "op", s: c === "Σ" ? "∑" : c === "Π" ? "∏" : c, sup: null, sub: null }); i++; return; }
    if (c === "_" && (s[i + 1] === "_" || /[A-Za-z]{2}/.test(s.slice(i + 1, i + 3)))) { if (s[i + 1] !== "_") { out.push({ t: "s", s: "_" }); i++; return; } }
    if (c === "_" && s[i + 1] === "_") { let j = i; while (s[j] === "_") j++; out.push({ t: "s", s: s.slice(i, j) }); i = j; return; }   // a blank: ____
    if (c === "^" || c === "_") {
      i++; const g = group(); let last = out.at(-1);
      if (last && last.t === "op") { last[c === "^" ? "sup" : "sub"] = g; return; }
      if (!last || last.t === "frac") { last = { t: "sc", base: last ? [out.pop()] : [], sup: null, sub: null }; out.push(last); }
      else if (last.t !== "sc") { out.pop(); last = { t: "sc", base: [last], sup: null, sub: null }; out.push(last); }
      last[c === "^" ? "sup" : "sub"] = g; return;
    }
    if (c === "{") { i++; out.push(...row("}")); i++; return; }
    out.push({ t: "s", s: c }); i++;
  };
  const row = end => { const out = []; while (i < s.length && s[i] !== end) atom(out); return out; };
  // a script binds to the last character only (2z^{-1}: the z), as TeX does
  const r = row(null);
  return r;
}
const ASC = .74, DESC = .28;
/** A big operator in the pen, centred on the maths axis: ∫ and ∮ a tall slanted S with hooks (∮ with its ring), ∑ a zig-zag, ∏ a
 *  bar on two legs. Limits at 62%: beside an integral (upper by its top, lower by its foot), over and under a sum. Arcs are drawn
 *  as cubic curves: plen() reads a path's numbers as points. */
function opBox(a, n) {
  const ax = -n * .3, F = v => f1(v), paths = [], items = [], m = n * .62;
  const sup = a.sup && layRow(a.sup.map(q => q.t === "s" ? { ...q, s: MINUS(q.s) } : q), m), sub = a.sub && layRow(a.sub, m);
  const place = (b, x0, y0) => { for (const it of b.items) items.push({ ...it, x: it.x + x0, y: it.y + y0 }); for (const p of b.paths) paths.push({ ...p, x: p.x + x0, y: p.y + y0 }); };
  const ring = (cx, cy, rx, ry) => { const k = .5523; return `M${F(cx + rx)},${F(cy)} C${F(cx + rx)},${F(cy + k * ry)} ${F(cx + k * rx)},${F(cy + ry)} ${F(cx)},${F(cy + ry)} C${F(cx - k * rx)},${F(cy + ry)} ${F(cx - rx)},${F(cy + k * ry)} ${F(cx - rx)},${F(cy)} C${F(cx - rx)},${F(cy - k * ry)} ${F(cx - k * rx)},${F(cy - ry)} ${F(cx)},${F(cy - ry)} C${F(cx + k * rx)},${F(cy - ry)} ${F(cx + rx)},${F(cy - k * ry)} ${F(cx + rx)},${F(cy)}`; };
  let w, top, bot;
  if (a.s === "∑" || a.s === "∏") {
    const h = n * 1.12, sw = h * .78, T = ax - h / 2, B = ax + h / 2, lw = Math.max(sw, sup ? sup.w : 0, sub ? sub.w : 0), x0 = (lw - sw) / 2 + n * .06;
    if (a.s === "∑") paths.push({ d: `M${F(sw * .86)},${F(T + h * .07)} Q${F(sw * .9)},${F(T)} ${F(sw * .5)},${F(T + h * .01)} L${F(sw * .02)},${F(T)} L${F(sw * .5)},${F(ax + h * .01)} L${F(0)},${F(B)} L${F(sw * .55)},${F(B - h * .01)} Q${F(sw * .9)},${F(B)} ${F(sw)},${F(B - h * .09)}`, x: x0, y: 0 });
    else { paths.push({ d: `M${F(-sw * .02)},${F(T + h * .02)} Q${F(sw * .5)},${F(T - h * .015)} ${F(sw * 1.02)},${F(T)}`, x: x0, y: 0 }); paths.push({ d: `M${F(sw * .2)},${F(T)} Q${F(sw * .19)},${F(ax)} ${F(sw * .18)},${F(B)}`, x: x0, y: 0 }); paths.push({ d: `M${F(sw * .8)},${F(T)} Q${F(sw * .81)},${F(ax)} ${F(sw * .83)},${F(B)}`, x: x0, y: 0 }); }
    top = -T; bot = B;
    if (sup) { const y0 = T - n * .1 - sup.desc; place(sup, n * .06 + (lw - sup.w) / 2, y0); top = Math.max(top, sup.asc - y0); }
    if (sub) { const y0 = B + n * .1 + sub.asc; place(sub, n * .06 + (lw - sub.w) / 2, y0); bot = Math.max(bot, sub.desc + y0); }
    w = lw + n * .2;
  } else {
    const u = n * 1.42, T = ax - u / 2, B = ax + u / 2, two = a.s === "∬";
    const S = (o) => `M${F(o + u * .43)},${F(T + u * .1)} C${F(o + u * .4)},${F(T - u * .02)} ${F(o + u * .29)},${F(T - u * .01)} ${F(o + u * .27)},${F(T + u * .14)} C${F(o + u * .245)},${F(T + u * .4)} ${F(o + u * .215)},${F(B - u * .4)} ${F(o + u * .19)},${F(B - u * .14)} C${F(o + u * .17)},${F(B + u * .01)} ${F(o + u * .06)},${F(B + u * .02)} ${F(o + u * .03)},${F(B - u * .1)}`;
    paths.push({ d: S(0), x: n * .02, y: 0 }); if (two) paths.push({ d: S(u * .2), x: n * .02, y: 0 });
    if (a.s === "∮") paths.push({ d: ring(u * .23, ax, u * .15, u * .115), x: n * .02, y: 0 });
    const r = u * (two ? .64 : .44);
    top = -T + u * .02; bot = B + u * .02; w = r;
    if (sup) { const y0 = T + m * ASC - n * .04; place(sup, r + u * .05, y0); top = Math.max(top, sup.asc - y0); w = Math.max(w, r + u * .05 + sup.w); }
    if (sub) { const y0 = B - m * DESC + n * .06; place(sub, r - u * .17, y0); bot = Math.max(bot, sub.desc + y0); w = Math.max(w, r - u * .17 + sub.w); }
    w += n * .14;
  }
  return { w, asc: top, desc: bot, items, paths };
}
/** A matrix, centred on the maths axis: its cells in columns, a drawn bracket each side (d: b [], p (), v |, V ‖, B {}, . none). */
function gridBox(a, n) {
  const m = n * .9, ax = -n * .3, F = f1, items = [], paths = [], bars = [], al = [];
  for (const c of a.cols) if (c === "|") bars.push(al.length); else al.push(c);
  const cells = a.rows.map(r => r.map(c => layRow(c, m))), cw = [];
  for (const r of cells) r.forEach((c, k) => { cw[k] = Math.max(cw[k] || 0, c.w); });
  const asc = cells.map(r => Math.max(m * .62, ...r.map(c => c.asc))), desc = cells.map(r => Math.max(m * .2, ...r.map(c => c.desc))), rg = n * .2;
  const H = asc.reduce((x, y) => x + y, 0) + desc.reduce((x, y) => x + y, 0) + rg * (cells.length - 1), T = ax - H / 2 - n * .06, B = ax + H / 2 + n * .06, hw = n * .2;
  const drawn = (k, x, f) => {   // f: 1 a left side, -1 a right one
    const X = v => F(f > 0 ? v : hw - v), p = d => paths.push({ d, x, y: 0 }), bar = v => p(`M${X(v)},${F(T)} Q${X(v + n * .02)},${F(ax)} ${X(v)},${F(B)}`);
    if (k === "b") p(`M${X(hw)},${F(T)} L${X(n * .02)},${F(T + n * .02)} Q${X(0)},${F(ax)} ${X(n * .03)},${F(B)} L${X(hw)},${F(B - n * .02)}`);
    else if (k === "p") p(`M${X(hw)},${F(T)} C${X(-n * .05)},${F(T + H * .3)} ${X(-n * .05)},${F(B - H * .3)} ${X(hw)},${F(B)}`);
    else if (k === "B") p(`M${X(hw)},${F(T)} C${X(n * .02)},${F(T)} ${X(n * .16)},${F(ax - n * .04)} ${X(0)},${F(ax)} C${X(n * .16)},${F(ax + n * .04)} ${X(n * .02)},${F(B)} ${X(hw)},${F(B)}`);
    else { bar(n * .06); if (k === "V") bar(n * .16); }
  };
  let x = n * .06; if (a.d[0] !== ".") { drawn(a.d[0], x, 1); x += hw + n * .12; }
  cw.forEach((w, k) => {
    if (k) { const g = al[k - 1] === "r" && al[k] === "l" ? n * .2 : n * .6; if (bars.includes(k)) paths.push({ d: `M0,${F(T)} Q${F(n * .02)},${F(ax)} 0,${F(B)}`, x: x + g / 2, y: 0 }); x += g; }
    let y = ax - H / 2;
    cells.forEach((r, j) => {
      y += asc[j]; const c = r[k];
      if (c) { const x0 = x + (al[k] === "l" ? 0 : al[k] === "r" ? w - c.w : (w - c.w) / 2); for (const it of c.items) items.push({ ...it, x: it.x + x0, y: it.y + y }); for (const p of c.paths) paths.push({ ...p, x: p.x + x0, y: p.y + y }); }
      y += desc[j] + rg;
    });
    x += w;
  });
  if (a.d[1] !== ".") { x += n * .12; drawn(a.d[1], x, -1); x += hw; }
  return { w: x + n * .08, asc: -T + n * .04, desc: B + n * .04, items, paths };
}
/** Lay out a row at size n: {w, asc, desc, items: [{x, y, n, s}], paths: [d]} with y the baseline offset (down is +). */
function layRow(r, n) {
  let x = 0, asc = n * ASC, desc = n * DESC; const items = [], paths = [];
  const put = (b, dy = 0) => { for (const it of b.items) items.push({ ...it, x: it.x + x, y: it.y + dy }); for (const p of b.paths) paths.push({ d: p.d, x: p.x + x, y: p.y + dy }); asc = Math.max(asc, b.asc - dy); desc = Math.max(desc, b.desc + dy); x += b.w; };
  let run = "";
  const flush = () => { if (!run) return; const w = noteW(run, n) - n * .08; items.push({ x, y: 0, n, s: run }); x += w; run = ""; };   // less the measure's margin: runs inside a formula sit close
  for (const a of r) {
    if (a.t === "s") { run += a.s; continue; }
    flush();
    if (a.t === "sc") {
      const base = layRow(a.base, n); put(base);
      const m = n * .7, sup = a.sup && layRow(a.sup.map(q => q.t === "s" ? { ...q, s: MINUS(q.s) } : q), m), sub = a.sub && layRow(a.sub, m);
      // a power's foot sits below the x's top (the hand's x-height is .49), as written maths has it; raised clear of the x it read
      // as a line of its own (the person, 121219595f89)
      const x0 = x + n * .02; let w = 0;
      const up = a.base[0]?.t === "mat" ? base.asc - n * .62 : 0;   // a matrix's power stands by its top corner, its index by its foot
      if (sup) { const dy = -n * .38 - up - Math.max(0, sup.desc - m * DESC); for (const it of sup.items) items.push({ ...it, x: it.x + x0, y: it.y + dy }); for (const p of sup.paths) paths.push({ ...p, x: p.x + x0, y: p.y + dy }); asc = Math.max(asc, sup.asc - dy); w = sup.w; }
      if (sub) { const dy = n * .26 + (up && base.desc - n * .3); for (const it of sub.items) items.push({ ...it, x: it.x + x0, y: it.y + dy }); for (const p of sub.paths) paths.push({ ...p, x: p.x + x0, y: p.y + dy }); desc = Math.max(desc, sub.desc + dy); w = Math.max(w, sub.w); }
      x = x0 + w + n * .02; continue;
    }
    if (a.t === "frac") {
      const m = n * .82, A = layRow(a.a, m), B = layRow(a.b, m), w = Math.max(A.w, B.w) + n * .3, axis = -n * .3, gap = n * .12;
      const ay = axis - gap - A.desc, by = axis + gap + B.asc;
      for (const it of A.items) items.push({ ...it, x: it.x + x + (w - A.w) / 2, y: it.y + ay });
      for (const p of A.paths) paths.push({ ...p, x: p.x + x + (w - A.w) / 2, y: p.y + ay });
      for (const it of B.items) items.push({ ...it, x: it.x + x + (w - B.w) / 2, y: it.y + by });
      for (const p of B.paths) paths.push({ ...p, x: p.x + x + (w - B.w) / 2, y: p.y + by });
      paths.push({ d: `M0,0 Q${f1(w / 2)},${f1(n * .03)} ${f1(w - n * .06)},${f1(-n * .02)}`, x: x + n * .03, y: axis });
      asc = Math.max(asc, A.asc - ay); desc = Math.max(desc, B.desc + by); x += w + n * .08; continue;
    }
    if (a.t === "op" || a.t === "mat") {
      const b = a.t === "mat" ? gridBox(a, n) : opBox(a, n); for (const it of b.items) items.push({ ...it, x: it.x + x }); for (const p of b.paths) paths.push({ ...p, x: p.x + x });
      asc = Math.max(asc, b.asc); desc = Math.max(desc, b.desc); x += b.w; continue;
    }
    if (a.t === "sqrt") {
      const A = layRow(a.a, n), lead = n * .55, top = -A.asc - n * .1;
      paths.push({ d: `M0,${f1(-n * .25)} L${f1(n * .14)},${f1(-n * .32)} L${f1(n * .3)},${f1(A.desc * .6)} L${f1(lead - n * .05)},${f1(top)} L${f1(lead + A.w + n * .08)},${f1(top - n * .02)}`, x, y: 0 });
      for (const it of A.items) items.push({ ...it, x: it.x + x + lead, y: it.y }); for (const p of A.paths) paths.push({ ...p, x: p.x + x + lead, y: p.y });
      asc = Math.max(asc, -top + n * .08); desc = Math.max(desc, A.desc); x += lead + A.w + n * .14; continue;
    }
  }
  flush();
  return { w: x, asc, desc, items, paths };
}
// Unicode exponents and indices an agent typed (z⁻¹, xₙ) are laid out as scripts too: as typed they are a third of the size and
// hard to read on the board (the person, 1201165484b6: "exponents arent easily visible at all like the negatives")
const USUP = Object.fromEntries(Object.entries(SUP).filter(([k]) => k !== " " && k !== "*" && k !== "−").map(([k, v]) => [v, k])), USUB = Object.fromEntries(Object.entries(SUB).filter(([k]) => k !== " " && k !== "−").map(([k, v]) => [v, k]));
const SUPRE = new RegExp(`[${Object.keys(USUP).join("").replace(/[-\\\]^]/g, "\\$&")}]+`, "g"), SUBRE = new RegExp(`[${Object.keys(USUB).join("").replace(/[-\\\]^]/g, "\\$&")}]+`, "g");
const unscript = w => w.replace(SUPRE, m => "^{" + [...m].map(c => USUP[c]).join("") + "}").replace(SUBRE, m => "_{" + [...m].map(c => USUB[c]).join("") + "}");
// a run of underscores is a blank to fill in, not a subscript
const hasScript = w => { SUPRE.lastIndex = SUBRE.lastIndex = 0; const r = SUPRE.test(w) || SUBRE.test(w); SUPRE.lastIndex = SUBRE.lastIndex = 0; return r; };
// _ is a subscript before { or before one letter or a number that ends the word (a_n, x_10), and before a number with a capital
// after it (a formula: H_2O, C_6H_12O_6; SB-18, H_2O drew raw); snake_case is a word
const isTex = w => /[\\^∫∬∮∑∏]|\$|_(?:\{|[A-Za-z0-9](?![A-Za-z])|\d+(?![a-z]))/.test(w.replace(/_{2,}/g, "")) || hasScript(w);
// Plain maths an agent typed without TeX (the person, IMG_1093: "Q3. Evaluate ∮ e^z/(z − 1) dz" was drawn flat, its power cut off):
// a fraction with a group or a script on either side is stacked (e^z/(z − 1), 1/(s+2), V_out/V_in), and a power with a sign, more
// than one digit or (…) is raised whole (z^-1, 2^10, e^(−t/τ), e^jωt). Plain words (and/or, km/h, 12/13) and $…$ are left as written.
const FID = String.raw`(?:\\[A-Za-z]+|[A-Za-z0-9.α-ωΑ-Ω∞])+`, FPAR = String.raw`\((?:[^()]|\([^()]*\))*\)`;
const FSCR = String.raw`(?:_[A-Za-z0-9]{2,4}(?![A-Za-z0-9])|[\^_](?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[A-Za-z]+|[A-Za-z0-9α-ω]))`;
const FSIDE = `(?:${FID})?(?:${FPAR})*(?:${FSCR})*`;
const FRACRE = new RegExp(String.raw`(?<![A-Za-z0-9α-ωΑ-Ω∞.\\^_{}])(${FSIDE})/(${FSIDE})(?![(^_{])`, "g"), ONEPAR = new RegExp(`^${FPAR}$`);
const TEXARG = /\\[dt]?frac(?:\{(?:[^{}]|\{[^{}]*\})*\}){2}|\\sqrt\{(?:[^{}]|\{[^{}]*\})*\}/g;   // \frac{v_out}{v_in}: its names have the same subscripts as outside it
const NAMED = new RegExp(String.raw`(?<![A-Za-z0-9\\])((?:\\[A-Za-z]+|[A-Za-zα-ωΑ-Ω]{1,2})_(?:in|out|on|off|th|eq|oc|sc|ox|ss|cc|ee|dd|gg|cm|dm|max|min|ref|rms|avg|eff|dc|ac|sat|pd|tot|load|bias|sig|ext|int|src)|[vigrcqzy]_(?:gs|gd|ds|sb|bs|db|be|ce|cb|bc))(?![A-Za-z0-9_{])`, "gi");   // k_BT and R_1C are two things each: only known names are kept whole
const fside = t => (ONEPAR.test(t) ? t.slice(1, -1) : t).replace(/_([A-Za-z0-9]{2,4})(?![A-Za-z0-9])/g, "_{$1}");
export function flatTex(para) {
  return String(para ?? "").split(/(\$[^$]*\$)/).map((t, k) => {
    if (k % 2 || !/[\/^_]/.test(t)) return t;
    t = t.replace(/([\^_])\(((?:[^()]|\([^()]*\))*)\)/g, "$1{$2}").replace(/\^([-−+])([A-Za-z0-9α-ωΑ-Ω]+)/g, "^{$1$2}")
      .replace(/\^(\d{2,})/g, "^{$1}").replace(/(?<=[A-Za-z)\]])_(\d{2,})(?![a-z])/g, "_{$1}").replace(/(^|[^A-Za-z\\])e\^([A-Za-zα-ω]{2,})/g, "$1e^{$2}");
    for (let i = 0; i < 3; i++) {
      const was = t;
      // a word either side (a path, snake_case) is not a fraction
      t = t.replace(FRACRE, (m, a, b) => a && b && /[()^_]/.test(a + b) && ![a, b].some(x => /^[A-Za-z]{4,}$|[A-Za-z]{3,}_/.test(x)) ? `\\frac{${fside(a)}}{${fside(b)}}` : m);
      if (t === was) break;
    }
    return t.replace(TEXARG, m => m.replace(NAMED, q => q.replace(/_(.+)$/, "_{$1}")));
  }).join("");
}
const NUMB = /^[(=≈<>]*[-−+±]?\d(?:[\d.,]*\d)?$/, UNITW = /^(?:[pnuµμmkMG]?(?:Ω|ohms?|F|H|V|A|W|Hz|s|S|m|g|J|N|Pa|eV)|cm|ms|rad|rad\/s|m\/s|m\/s²|dB|K|°C|%|dollars?)[.,;:?!)]*$/;
/** The words of a paragraph, a $…$ span or a {…} group kept whole. */
function texWords(p, fits) {
  const out = []; let cur = "", depth = 0, dollar = false;
  for (const c of p) {
    if (c === "$" && !cur.endsWith("\\")) dollar = !dollar; else if (c === "{") depth++; else if (c === "}") depth = Math.max(0, depth - 1);
    if (/\s/.test(c) && !depth && !dollar) { if (cur) out.push(cur); cur = ""; } else cur += c;
  }
  if (cur) out.push(cur);
  // a number and its unit stay on one line ("2 kΩ, 3 | kΩ and 5 kΩ" read as a bare 3)
  for (let i = out.length - 1; i > 0; i--) if (NUMB.test(out[i - 1]) && UNITW.test(out[i]) && fits(out[i - 1] + " " + out[i])) out.splice(i - 1, 2, out[i - 1] + " " + out[i]);
  return out;
}
/** A note laid out: {lines: [plain text], rich: [{items, paths, w, asc, desc, base}], w, top, h}; base: each line's baseline
 *  below the first's. Words wrap at maxW; at most `most` lines. */
// a note's TeX written with doubled backslashes (\\frac, from a JSON or shell string the agent escaped twice) reads as one: it drew
// a stray backslash and the command as letters (the study bench's SB-11). Only before a command the notes know (and \\n, a newline
// escaped twice): a doubled one is also TeX's row break, and a\\b in a matrix stays a break, not a \b
const TEXW = new Set([...Object.keys(SYM), "frac", "dfrac", "tfrac", "sqrt", "mathbb", "Bbb", "mathrm", "text", "mathbf", "mathit", "operatorname",
  "textrm", "textbf", "mathcal", "hat", "bar", "overline", "vec", "left", "right", "big", "Big", "bigg", "Bigg", "begin", "end", "boxed", "displaystyle"]);
const unesc = s => String(s || "").replace(/\\\\(?=([A-Za-z]+))/g, (m, w) => TEXW.has(w) || w[0] === "n" ? "\\" : m)
  .replace(/\\\\(?=[,;:!])/g, "\\");   // \\, \\; \\: \\! (a thin space escaped twice, 10 Dec sheet a1) are spaces too, not a row break and a comma
// a money dollar ("from $20 to $30", the rules run) is a dollar sign, not a fence: a $ before a digit that chat's rule for which
// dollars are maths (rich/mathscan.js) doesn't take as one is escaped, so it draws as $ the way \$ does. $1$ and $x$ stay maths.
const cash = p => {
  if (!/(?<!\\)\$\d/.test(p)) return p;
  const fence = new Set(); for (const m of mathScan(p)) { fence.add(m.from); fence.add(m.to - 1); if (p[m.from + 1] === "$") { fence.add(m.from + 1); fence.add(m.to - 2); } }
  return p.replace(/(?<!\\)\$(?=\d)/g, (d, i) => fence.has(i) ? d : "\\$");
};
const paras = s => unesc(grids(String(s || ""))).replace(/\\n(?![a-z])/g, "\n").replace(/\\n(?=[a-z])(?!eq|abla|u\b|otin|e\b|eg\b)/g, "\n").split("\n").map(cash);
export function layNote(src, maxW = 660, n = NOTE, most = 4, fit = maxW) {
  const sp = noteW("a a", n) - noteW("aa", n), lines = [];
  for (const para of paras(src)) {
    let cur = null;
    for (let w of texWords(flatTex(para), q => noteW(q, n) <= fit)) {
      SUPRE.lastIndex = SUBRE.lastIndex = 0;
      // a short name with a short index (v_in, R_L, V_cc, x_n, τ_load, ω_ss) is a subscript; a longer word with an underscore is just a word
      // (the real sheets, 11 Dec: a Greek name was left out, so τ_load and ω_ss drew with a raw underscore)
      w = w.replace(/^([(\[]?[A-Za-zα-ωΑ-Ω]{1,2})_(\d+(?![a-z0-9_{])|[A-Za-z0-9]{1,4}(?![A-Za-z0-9_{]))/, "$1_{$2}");   // H_2O: the 2, not 2O
      const b = isTex(w) ? layRow(texTree(unscript(w)), n) : { w: noteW(w, n), asc: n * ASC, desc: n * DESC, items: [{ x: 0, y: 0, n, s: w }], paths: [] };
      b.text = isTex(w) ? texText(w) : w;
      if (cur && cur.w + sp + b.w > maxW) { lines.push(cur); cur = null; }
      if (!cur) cur = { w: 0, asc: n * ASC, desc: n * DESC, items: [], paths: [], text: "" };
      // a ∮ ∫ ∑ with no limits is drawn, with no letters: what came after a note that opened with one landed on top of it
      const x = cur.items.length || cur.paths.length ? cur.w + sp : 0, last = cur.items.at(-1);
      // plain words run on in one piece, spaces and all (the text reads whole: copy, the eraser's tests, screen readers)
      const merged = !isTex(w) && last && last.plain && cur.lastPlain;
      if (merged) last.s += " " + w;
      else { for (const it of b.items) cur.items.push({ ...it, x: it.x + x, plain: !isTex(w) }); for (const p of b.paths) cur.paths.push({ ...p, x: p.x + x }); }
      cur.lastPlain = !isTex(w);
      // a run of plain words measured as the one piece it is drawn as (word by word, each word's margin added up into a gap)
      cur.w = merged ? last.x + noteW(last.s, n) : x + b.w; cur.asc = Math.max(cur.asc, b.asc); cur.desc = Math.max(cur.desc, b.desc); cur.text += (cur.text ? " " : "") + b.text;
    }
    lines.push(cur || { w: 0, asc: n * ASC, desc: n * DESC, items: [], paths: [], text: "" });
  }
  lines.length = Math.max(1, lines.findLastIndex(l => l.items.length || l.paths.length) + 1);   // no empty lines at the end
  if (lines.length > most && fit) return layNote(src, maxW, n, most, 0);
  if (lines.length > most) { lines.length = most; const l = lines[most - 1]; l.items.push({ x: l.w, y: 0, n, s: "…" }); l.w += noteW("…", n); l.text += "…"; }
  let base = 0;
  lines.forEach((l, k) => { if (k) base += lines[k - 1].desc + l.asc + n * .13; l.base = base; });
  const w = Math.max(0, ...lines.map(l => l.w)), top = lines[0].asc, h = top + base + lines.at(-1).desc;
  return { lines: lines.map(l => l.text), rich: lines, w, top, h };
}
/** A note in the agent's hand, wrapped to maxW units: at most `most` lines (a text mark may run to 12; a label on a mark to 4).
 *  A break the agent wrote (\n, or a literal backslash n) starts a new line. */
export function wrapNote(s, maxW = 660, n = NOTE, most = 4) {
  const out = [];
  for (const para of paras(s).map(texText)) {
    const words = para.split(/\s+/).filter(Boolean);
    let cur = "";
    for (const w of words) { if (cur && noteW(cur + " " + w, n) > maxW) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; }
    out.push(cur);
  }
  while (out.length > 1 && !out.at(-1)) out.pop();
  if (out.length > most) { out.length = most; out[most - 1] = out[most - 1].replace(/\s*\S*$/, "") + "…"; }
  return out;
}
// Handwriting's small unevenness (the person, k4455: "some way of simulating handwriting with its imperfections"): each letter of
// a note sits a little off the line, tipped a few degrees, spaced a hair unevenly, and the lines run a touch uphill or down. As SVG
// per-letter rotate, dx and dy lists for one tspan. Offsets are bounded and given as steps from the letter before (SVG's dx and
// dy move the rest of the run), so nothing drifts; neighbours move together, as a hand does; the first letter stays where the
// layout put it, so maths pieces still meet. The same seed draws the same hand on every load. null: leave the text as it is
// (a combining accent or a character outside the BMP: browsers count those differently, and a tipped accent lands off its letter).
export function handJitter(str, n = NOTE, seed = 0, slope = 0) {
  const t = String(str ?? "");
  if (!t || /[\u0300-\u036F\u1AB0-\u1AFF\u20D0-\u20FF\uFE00-\uFE0F\uD800-\uDFFF]/.test(t)) return null;
  const r = rnd(seed), q = v => Math.round(v * 10) / 10, rot = [], dx = [], dy = [];
  let px = 0, py = 0, wy = r.u(-1, 1), wa = r.u(-1, 1);
  for (let i = 0; i < t.length; i++) {
    wy = wy * .55 + r.u(-1, 1) * .45; wa = wa * .35 + r.u(-1, 1) * .65;
    const ox = i ? q(r.u(-.03, .03) * n) : 0, oy = i ? q(wy * .07 * n + slope * i * n * .5) : 0;
    rot.push(f1(wa * 4.5)); dx.push(f1(ox - px)); dy.push(f1(oy - py)); px = ox; py = oy;
  }
  return { rotate: rot.join(" "), dx: dx.join(" "), dy: dy.join(" ") };
}
/** A line's slant in the hand: a small rise or fall per unit across, the same for a seed. A note's lines lean the same way, each a
 *  little differently, as one hand writes them (lines leaning towards each other read as two hands). */
export const handSlope = (seed, line = 0) => rnd("slope" + seed).u(-.008, .008) + rnd(`slope${seed}:${line}`).u(-.003, .003);
export const FAR = 20000;   // the Write page's paper has no sides: how far from the sheet ink or a mark may be, in sheet units
export const NOTE = 22;   // a note's size in sheet units

/** A ring or box aimed at part of a long line the person drew (the falling edge of a pulse, one stretch of a Bode plot): true, and then
 *  it stays the size it was written. The line's centre is far away, so the snap didn't see it and shrank the ring onto the nearest small
 *  stroke instead: an axis tick, the 1 of 10^3. The line must run through the aim and pass closer to the mark's middle than any stroke the
 *  snap would fit. A line here is a stroke over 44 both ways: a fraction bar, an axis and a letter are not. own: the stroke boxes with their points in p. */
export function lineAim(aim, own, hit) {
  const cx = aim.x + aim.w / 2, cy = aim.y + aim.h / 2;
  const near = Math.min(...hit.map(b => Math.hypot(Math.max(b.x - cx, cx - b.x - b.w, 0), Math.max(b.y - cy, cy - b.y - b.h, 0))));
  return near > 0 && own.some(b => {
    if (!b.p || b.w <= 44 || b.h <= 44 || hit.includes(b)) return false;
    for (let i = 1; i < b.p.length; i++) {
      const [x0, y0] = b.p[i - 1], dx = b.p[i][0] - x0, dy = b.p[i][1] - y0, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((cx - x0) * dx + (cy - y0) * dy) / l)) : 0, x = x0 + t * dx, y = y0 + t * dy;
      if (x >= aim.x && x <= aim.x + aim.w && y >= aim.y && y <= aim.y + aim.h && Math.hypot(x - cx, y - cy) < near) return true;
    }
    return false;
  });
}

/** A small ring or box aimed where wires or axes of a drawing meet: true, and then it stays as written. It means that place, not the
 *  strokes: the snap took in whichever of them it reached and carried the ring off the joint, onto the resistor or the arrow beside it.
 *  They meet when two straight strokes come within 4 of each other, 8 or less from the aim's middle, and one of them ends there or both
 *  are long: the line through crossed-out work runs over the middle of short strokes. It is a drawing when the strokes that touch, one
 *  after the other from there, reach over 100 both ways: letters, a fraction and a root don't. own: stroke boxes with their points in p. */
export function jointAim(aim, own) {
  if (aim.w > 64 || aim.h > 64) return false;
  const cx = aim.x + aim.w / 2, cy = aim.y + aim.h / 2, ink = own.filter(b => b.p && b.p.length > 1);
  const off = (x, y, b, d) => x < b.x - d || x > b.x + b.w + d || y < b.y - d || y > b.y + b.h + d;
  // the point of b nearest x, y
  const on = (x, y, b) => {
    let best = null;
    for (let i = 1; i < b.p.length; i++) {
      const [x0, y0] = b.p[i - 1], dx = b.p[i][0] - x0, dy = b.p[i][1] - y0, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l)) : 0, d = Math.hypot(x0 + t * dx - x, y0 + t * dy - y);
      if (!best || d < best.d) best = { d, x: x0 + t * dx, y: y0 + t * dy };
    }
    return best;
  };
  const near = (x, y, b) => !off(x, y, b, 4) && on(x, y, b).d <= 4;
  // step along a, so two ruler-straight lines of two points each are seen to cross
  const touch = (a, b) => !(a.x > b.x + b.w + 4 || b.x > a.x + a.w + 4 || a.y > b.y + b.h + 4 || b.y > a.y + a.h + 4) && a.p.some(([x, y], i) => {
    const [x0, y0] = a.p[Math.max(0, i - 1)], n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 4));
    for (let k = 1; k <= n; k++) if (near(x0 + (x - x0) * k / n, y0 + (y - y0) * k / n, b)) return true;
    return false;
  });
  const span = b => Math.hypot(b.p.at(-1)[0] - b.p[0][0], b.p.at(-1)[1] - b.p[0][1]);
  const straight = b => span(b) >= 12 && b.p.reduce((l, q, i) => l + (i ? Math.hypot(q[0] - b.p[i - 1][0], q[1] - b.p[i - 1][1]) : 0), 0) < 1.1 * span(b);
  const ends = (a, b) => [a.p[0], a.p.at(-1)].some(([x, y]) => Math.hypot(x - cx, y - cy) <= 14 && near(x, y, b));
  // the dot on a joint is left out; the stroke nearest the middle has to be one of the two, so a label beside a wire is still ringed as a label
  const at = ink.filter(b => (b.w > 6 || b.h > 6) && !off(cx, cy, b, 8)).map(b => ({ b, q: on(cx, cy, b) })).filter(o => o.q.d <= 8).sort((a, b) => a.q.d - b.q.d);
  const joint = at[0];
  if (!joint || !straight(joint.b) || !at.some(({ b, q }) => b !== joint.b && straight(b) && (near(joint.q.x, joint.q.y, b) || near(q.x, q.y, joint.b))
    && (ends(joint.b, b) || ends(b, joint.b) || (span(b) > 44 && span(joint.b) > 44)))) return false;
  const seen = new Set([joint.b]);
  let x = Infinity, y = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const a of seen) {   // a Set hands out what is added while it is walked
    x = Math.min(x, a.x); y = Math.min(y, a.y); x1 = Math.max(x1, a.x + a.w); y1 = Math.max(y1, a.y + a.h);
    if (x1 - x > 100 && y1 - y > 100) return true;
    for (const b of ink) if (!seen.has(b) && touch(a, b)) seen.add(b);
  }
  return false;
}

/** An agent mark as drawable parts: {k, paths:[d], note?:{x,y,lines}, box:{x,y,w,h}, hl?: band height}.
 *  own: the person's stroke boxes on this sheet (rough aim snaps to them within 24 units unless `exact`);
 *  find(words): the rect of printed words in sheet units, or null. h: the sheet's height (marks may reach 400 below it, or y 4000, so they can follow the person's ink past the text). */
/** z: notes drawn that much bigger (ink over a narrow message, snap.js zoomOf), so they are placed at that size. */
// marks that place their own words (a chart's caption, a part's value, a block's name): the generic label beside the mark is not added
const OWN_LABEL = new Set(["text", "graph", "stems", "axes", "zplane", "splane", "resistor", "capacitor", "inductor", "diode", "vsource", "isource", "wire", "brace", "block", "table"]);
/** A ring round the person's ink that runs through none of their other strokes (the study bench's SB-14: padded 12 across and 10 up
 *  and down, with the hand's wobble on top, it cut the letter just before the words it was aimed at, where handwriting leaves 2 to 8
 *  between letters, and the line above's subscripts, 13 away). A stroke on its line that sits mostly inside the ink it rings is
 *  part of that ink (a letter the snap's grace split). Each other stroke the ring would cut moves that side of the ring in, to the
 *  middle of the gap and never into the ink it rings; a ring squeezed that way is drawn squarer, so the ends of the words stay
 *  inside, and with a steadier hand. hits: the stroke boxes it rings; own: all of the person's. Returns {cx, cy, rx, ry, e, j} for
 *  circleP, and hits: the strokes it ended up ringing. */
export function ringFit(hits, own, aim = null) {
  hits = [...hits];
  const un = unionOf;
  const gx = (b, u) => Math.max(b.x - u.x1, u.x - b.x - b.w), gy = (b, u) => Math.max(b.y - u.y1, u.y - b.y - b.h);
  const clash = (b, u) => gx(b, u) < 4 && gy(b, u) < 3;   // too close on both axes for a ring to pass between (a bracket 3 across from its x was cut)
  const most = (b, u) => Math.max(0, Math.min(b.x + b.w, u.x1) - Math.max(b.x, u.x) + 1) * Math.max(0, Math.min(b.y + b.h, u.y1) - Math.max(b.y, u.y) + 1) > .5 * (b.w + 1) * (b.h + 1);
  const meant = b => !aim || (b.x + b.w / 2 >= aim.x && b.x + b.w / 2 <= aim.x + aim.w && b.y + b.h / 2 >= aim.y && b.y + b.h / 2 <= aim.y + aim.h);
  const dist = (a, b) => Math.hypot(Math.max(0, gx(a, { x: b.x, y: b.y, x1: b.x + b.w, y1: b.y + b.h })), Math.max(0, gy(a, { x: b.x, y: b.y, x1: b.x + b.w, y1: b.y + b.h })));
  // settle what the ring takes in: ink it can't pass without cutting is either taken in (it was aimed at, or sits inside the ringed ink, or
  // touches it on its line) or, when only the snap's grace reached it, the grace strokes that brought the ring there are let go
  let u = un(hits);
  const gone = new Set(), lw = Math.max(aim ? aim.w : 0, u.x1 - u.x) + 40, lh = Math.max(aim ? aim.h : 0, u.y1 - u.y) + 30;
  const room = b => { const v = un([...hits, b]); return v.x1 - v.x <= lw && v.y1 - v.y <= lh; };   // a ring never grows onto a whole other line
  // let go of the grace strokes nearest b until neither b nor any let go is too close to what is left. Strokes whose boxes overlap go
  // as one (a letter's strokes), and a letter with any stroke that was aimed at stays
  const tangled = (o, v) => gx(o, v) < 0 && gy(o, v) < 0, bx = o => ({ x: o.x, y: o.y, x1: o.x + o.w, y1: o.y + o.h });
  const letters = () => {
    const g = hits.map(h => [h]);
    for (let i = 0; i < g.length; i++) for (let k = g.length - 1; k > i; k--) if (g[i].some(p => g[k].some(q => tangled(p, bx(q))))) { g[i].push(...g[k]); g.splice(k, 1); k = g.length; }
    return g;
  };
  const ac = aim ? [aim.x + aim.w / 2, aim.y + aim.h / 2] : null, at = h => ac ? Math.hypot(Math.max(0, h.x - ac[0], ac[0] - h.x - h.w), Math.max(0, h.y - ac[1], ac[1] - h.y - h.h)) : 0;
  const loosen = (b, hard) => {
    const out = [b], ls = letters(), core = ls.reduce((c, L) => Math.min(...L.map(at)) < Math.min(...c.map(at)) ? L : c, ls[0] || []);
    for (const L of ls.filter(L => hard ? L !== core : !L.some(meant)).sort((p, q) => Math.min(...p.map(h => dist(h, b))) - Math.min(...q.map(h => dist(h, b))))) {
      if (!out.some(o => clash(o, un(hits)))) break;
      const rest = hits.filter(x => !L.includes(x));
      if (!rest.length) break;
      hits = rest; out.push(...L);
    }
    return out;
  };
  for (let k = 0; k < 24; k++) {
    const b = own.find(b => !hits.includes(b) && !gone.has(b) && (most(b, u) || clash(b, u)));
    if (!b) break;
    const keep = [...hits];
    if (!most(b, u) && !meant(b)) {
      let out = loosen(b), v = un(hits);
      if (!out.some(o => clash(o, v))) { out.forEach(o => gone.add(o)); u = v; continue; }
      hits = [...keep]; out = loosen(b, true); v = un(hits);   // an aimed-at letter at the edge (an = half in the aim) kept a let go too close: let the letters nearest b go, all but the core
      if (!out.some(o => clash(o, v))) { out.forEach(o => gone.add(o)); u = v; continue; }
      hits = keep;   // one let go still overlaps the ink that was aimed at (a letter of it): take b in instead, if there's room
    }
    if (room(b)) hits.push(b);
    else { gone.add(b); loosen(b, true).forEach(o => gone.add(o)); }   // too big to take in (a fraction's bar): the ring keeps to the aimed side of it
    u = un(hits);
  }
  // a side the snap's grace carried past the aim (letters none of which was aimed at) goes back to the widest gap on its line between
  // the aimed-at ink and those letters, when it beats the gap the side sits in by 2 or more (the Dec 21 nightly: ringed at "=-s" of
  // "=-sin(x^3)", the grace took in "in" and the ring's side sat in the 6 between the n and "(", where the 8 between s and i was free)
  if (aim && hits.some(meant)) for (const side of [1, -1]) {
    const onRow = (b, v) => Math.min(b.y + b.h, v.y1) - Math.max(b.y, v.y) >= .5 * Math.min(b.h, v.y1 - v.y);
    const gap = H => { const v = un(H), c = (v.x + v.x1) / 2; let g = Infinity;
      for (const b of own) if (!H.includes(b) && onRow(b, v) && (b.x + b.w / 2 - c) * side > 0) g = Math.min(g, side > 0 ? b.x - v.x1 : v.x - b.x - b.w);
      return g; };
    const m = un(hits.filter(meant)), edge = L => side > 0 ? Math.min(...L.map(h => h.x)) : -Math.max(...L.map(h => h.x + h.w));
    const past = letters().filter(L => !L.some(meant) && edge(L) >= (side > 0 ? m.x1 : -m.x) - 1).sort((p, q) => edge(p) - edge(q));
    const g0 = gap(hits);
    if (!past.length || g0 >= 8) continue;
    let best = null;
    for (let k = 0; k < past.length; k++) {   // keep the k letters nearest the aim; on a tie the ring keeps more
      const drop = new Set(past.slice(k).flat()), H = hits.filter(h => !drop.has(h)), g = gap(H);
      if (g >= (best ? best.g : Math.max(g0 + 2, 4))) best = { g, H };
    }
    if (best) hits = best.H;
  }
  return { ...ringRound(hits, own.filter(b => !hits.includes(b))), hits };
}
/** A circle aimed at clear paper, where something is missing (the "+C" after the last bracket): the aim, trimmed clear of the writing
 *  beside it; null when it is aimed at writing. Clear: no ink within 14 of its middle on its own row, and not ink on both sides inside
 *  it (that is a wide aim whose middle falls between two words). */
const beside = (g, own) => Math.min(...own.filter(b => b.y < g.y + g.h && b.y + b.h > g.y).map(b => Math.max(b.x - g.x - g.w, g.x - b.x - b.w)));   // how far the nearest writing on its row is
export function blankAim(aim, own) {
  const cx = aim.x + aim.w / 2, cy = aim.y + aim.h / 2, v = Math.max(8, aim.h / 4), y = cy - v, y1 = cy + v, pad = 6;   // 8 at least: a thin aim a few units off a minus or an = still finds it
  let l = -Infinity, r = Infinity;
  for (const b of own) {
    if (b.y > y1 || b.y + b.h < y) continue;
    if (b.x + b.w > cx - 14 && b.x < cx + 14) return null;
    if (b.x < cx) l = Math.max(l, b.x + b.w); else r = Math.min(r, b.x);
  }
  if (l > aim.x && r < aim.x + aim.w) return null;
  if (!own.length || (l === -Infinity && r === Infinity)) return null;
  const x = Math.max(aim.x, l + pad), x1 = Math.min(aim.x + aim.w, r - pad);
  return x1 - x < 16 ? null : { ...aim, x, w: x1 - x };
}

/** The characters a rough circle means: the run of whole characters on its line whose middle is nearest the mark's own. A tutor reads
 *  the middle off the strokes and gets it right to a few units, but the size it gives is its guide's own (r=20 or 90x30) whatever the
 *  term, so taking in all the ink that size reaches ringed the sign beside a term and half of the word after it (the study bench: all
 *  9 rings round the 16 of "m=2 x 16=32g" took in the x and the =). A run pays for its middle's distance from the mark's, for an end
 *  that splits letters written close together or an exponent from its base, for a sign left hanging at its end, for an = inside it, and
 *  for a width unlike the mark's. aim: the rect the mark was written with; own: the person's stroke boxes. Returns their boxes, or
 *  null, and then the ring is fitted as it was before: no line of writing there; letters over 44 tall (a drawing); more than 500
 *  strokes round the mark (shading); the mark inside a box, a frame or a pair of axes; a sentence with no sign or bracket near; a mark
 *  taller than its line; no run that fits, or only one with a long stroke of a drawing in it. */
// Where something is missing: `missing x,y` points at the spot between two characters where it belongs, a gap often only 2 to 4
// units wide. A ring there takes in a right letter, and an empty ring after a number reads as a zero ("=12" as 120), so it is a
// caret under the line, its tip in the nearest gap between two characters, before the first or after the last one. With a fraction
// bar or a line close under it, the caret hangs from above instead. With no writing beside it, it stays where it was aimed.
export function caretAt(x, y, own) {
  // a picture isn't a character: a caret on one stays where it was aimed, close under it, as writing in a photo is small; pen
  // writing on the photo still takes it, a line written under or beside the photo doesn't
  const holds = (p, u, v) => u >= p.x && u <= p.x + p.w && v >= p.y && v <= p.y + p.h, on = own.filter(b => b.pic && holds(b, x, y)).at(-1), drop = on ? 4 : 12;
  own = own.filter(b => !b.pic && (!on || holds(on, b.x + b.w / 2, b.y + b.h / 2)));
  const tall = l => { const h = l.map(b => b.h).sort((a, b) => a - b); return Math.max(12, h[Math.floor((h.length - 1) * .75)]); };
  const off = b => Math.max(0, b.y - y, y - b.y - b.h), near = own.filter(b => Math.abs(b.x + b.w / 2 - x) < 150 + b.w / 2);
  let d = Math.min(...near.map(off));
  if (!(d <= 40)) return { x, y: y + drop, u: 1, up: false };
  const joined = l => { const c = []; for (const b of [...l].sort((a, b) => a.x - b.x || a.w - b.w)) { const p = c.at(-1); if (p && p.x + p.w - b.x > .3 * Math.min(p.w, b.w)) { const y1 = Math.max(p.y + p.h, b.y + b.h); p.w = Math.max(p.x + p.w, b.x + b.w) - p.x; p.y = Math.min(p.y, b.y); p.h = y1 - p.y; } else c.push({ ...b }); } return c; };
  const level = near.filter(b => off(b) <= Math.max(d, 8)), h0 = tall(level), H = Math.min(2 * h0, tall(joined(level.filter(b => b.w < 3 * h0)))), u = Math.max(.8, Math.min(2, H / 24)), cy = d > 8 ? y + (near.some(b => off(b) === d && b.y > y) ? d + H / 2 : -d - H / 2) : y;
  const row = near.filter(b => b.y < cy + H * .5 && b.y + b.h > cy - H * .5);
  // a fraction bar or a root's roof spans other characters: a bar is no character then, a root is only its tick
  const spans = b => b.w > 1.6 * H && row.some(o => o !== b && o.w < b.w * .7 && o.x + o.w / 2 > b.x && o.x + o.w / 2 < b.x + b.w);
  const cells = row.flatMap(b => !spans(b) ? [b] : b.h < .4 * H ? [] : [{ ...b, w: H / 2 }]).sort((a, b) => a.x - b.x || a.w - b.w);
  const ch = [];
  for (const b of cells) {
    const p = ch.at(-1), over = p ? p.x1 - b.x : -1;
    if (p && over > .3 * Math.min(p.x1 - p.x, b.w)) { p.x1 = Math.max(p.x1, b.x + b.w); p.l.push(b); } else ch.push({ x: b.x, x1: b.x + b.w, l: [b] });
  }
  if (!ch.length) return { x, y: y + drop, u: 1, up: false };
  // the gaps: before the first, between neighbours, after the last; a gap with no paper in it is likelier inside a letter
  let best = null;
  for (let i = 0; i <= ch.length; i++) {
    const l = i ? ch[i - 1].x1 : -Infinity, r = i < ch.length ? ch[i].x : Infinity, side = Math.min(5 * u, (r - l) / 2);
    const at = Math.max(l + side, Math.min(r - side, x)), cost = Math.abs(at - x) + 1.5 * Math.max(0, 2 - (r - l));
    if (!best || cost < best.cost) best = { cost, at, i };
  }
  const by = joined(row.filter(b => !spans(b))).filter(b => b.h > .6 * H && b.h < 1.8 * H).sort((a, b) => Math.abs(a.x + a.w / 2 - best.at) - Math.abs(b.x + b.w / 2 - best.at)).slice(0, 5);
  const mid = (l, z) => l.length ? l.sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] : z;
  const low = mid(by.map(b => b.y + b.h), cy + H / 2), top = mid(by.map(b => b.y), cy - H / 2);
  const hit = (y0, y1) => own.filter(b => b.x < best.at + 6 * u && b.x + b.w > best.at - 6 * u && b.y < y1 && b.y + b.h > y0).reduce((n, b) => n + Math.min(y1, b.y + b.h) - Math.max(y0, b.y) + (b.h < 4 && b.w > 12 ? 4 : 1), 0);
  const under = hit(low + 3, low + 3 + 13 * u), over = hit(top - 3 - 13 * u, top - 3);
  // its feet stop 8 short of the next line of writing, so it plainly belongs to this one; at least half a caret, at most a whole one.
  // It goes above only where half a caret fits there, and a frame round the lines counts for neither side
  const reach = b => b.x < best.at + 7 * u && b.x + b.w > best.at - 7 * u && !(b.y < top - 3 && b.y + b.h > low + 3), most = 13 * u;
  const down = Math.min(most, ...own.filter(b => reach(b) && b.y + b.h / 2 > low + 3).map(b => b.y - low - 11)), rise = Math.min(most, ...own.filter(b => reach(b) && b.y + b.h / 2 < top - 3).map(b => top - 11 - b.y - b.h));
  const up = (under > 3 && over < under) || (down < most / 2 && rise >= most / 2), t = Math.max(most / 2, up ? rise : down);
  return { x: best.at, y: up ? top - 3 : low + 3, u, up, t };
}
export function pickRun(aim, own) {
  const cx = aim.x + aim.w / 2, cy = aim.y + aim.h / 2, mx = b => b.x + b.w / 2, my = b => b.y + b.h / 2, over = (v, n) => Math.max(0, v - n);
  const pct = (a, p) => a.sort((p, q) => p - q)[Math.min(a.length - 1, Math.floor(a.length * p))];
  const by = own.filter(b => b.h >= 8 && b.y - 6 < cy && b.y + b.h + 6 > cy && Math.abs(mx(b) - cx) < 220);
  if (!by.length) return null;
  const H = Math.max(12, pct(by.map(b => b.h), .75)), u = H / 24;   // a capital's height on this line
  if (H > 44) return null;   // a drawing, not writing
  own = own.filter(b => b.x < cx + 320 && b.x + b.w > cx - 320 && b.y < cy + 3.5 * H && b.y + b.h > cy - 3.5 * H);
  if (own.length > 500) return null;   // shading, not writing
  const flat = b => b.h < .3 * H && b.w > 2 * b.h && b.w > .25 * H;
  // a fraction: a bar with ink right above and below it. A mark on the bar means all of it, a mark on its top or bottom that part
  const at = (b, bar) => b !== bar && mx(b) > bar.x - 3 && mx(b) < bar.x + bar.w + 3;
  const parts = bar => [0, 1].map(low => {
    const gap = b => low ? b.y - bar.y - bar.h : bar.y - b.y - b.h, ink = own.filter(b => at(b, bar) && gap(b) > -.2 * H && gap(b) < .8 * H && Math.abs(my(b) - my(bar)) < 1.3 * H);
    // a small letter stands further off the bar than a capital; ink that runs on past the bar's ends is another line of writing
    const past = own.some(b => !at(b, bar) && b.h > .4 * H && gap(b) > -.2 * H && gap(b) < .8 * H && mx(b) > bar.x - 14 * u && mx(b) < bar.x + bar.w + 14 * u && !own.some(o => o !== bar && flat(o) && at(b, o) && Math.abs(my(o) - my(bar)) < .4 * H));
    const by = ink.filter(b => gap(b) < .45 * H), y = Math.min(...by.map(b => b.y)), y1 = Math.max(...by.map(b => b.y + b.h));
    return past ? ink.filter(b => gap(b) < .45 * H || Math.min(b.y + b.h, y1) - Math.max(b.y, y) > .5 * b.h) : ink;
  });
  const bars = own.filter(b => flat(b) && Math.abs(my(b) - cy) < 1.4 * H).map(bar => ({ bar, p: parts(bar) })).filter(f => f.p.every(p => p.some(b => !flat(b) && b.h > .4 * H)));
  // a wire, an axis, an arrow, the box round a step: more than a letter is long, and no fraction's bar
  const line = b => Math.max(b.w, b.h) > 2.2 * H && !bars.some(f => f.bar === b);
  if (own.some(b => line(b) && b.w > H && b.h > H && cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h)) return null;
  // the ink right under the aim: the run holds it, and a mark on an = beside a fraction doesn't mean the fraction
  const under = own.filter(b => cx > b.x - 1 && cx < b.x + b.w + 1 && cy > b.y - 1 && cy < b.y + b.h + 1).sort((p, q) => p.w * p.h - q.w * q.h)[0];
  const on = bars.find(f => cx > f.bar.x - 8 * u && cx < f.bar.x + f.bar.w + 8 * u && (!under || under === f.bar || f.p.flat().includes(under)));
  // the half that is meant (0 above the bar, 1 below), or -1 for the whole fraction: a low bottom pulls the fraction's own middle off its bar
  const midOf = L => { const q = unionOf(L); return (q.y + q.y1) / 2; }, half = on && Math.abs(my(on.bar) - cy) > .33 * H ? +(cy > my(on.bar)) : -1;
  const side = half >= 0 && Math.abs(midOf(on.p[half]) - cy) < Math.abs(midOf([on.bar, ...on.p.flat()]) - cy) ? half : -1;
  const near = own.filter(b => !flat(b) && b.h > .45 * H && b.h < 2.2 * H && b.y - 4 < cy && b.y + b.h + 4 > cy).sort((p, q) => Math.abs(mx(p) - cx) - Math.abs(mx(q) - cx)).slice(0, 7);
  // the line's middle: its letters', and where only fractions stand near, their bar's (their letters are above it or below it)
  const inBar = new Set(bars.flatMap(f => [f.bar, ...f.p.flat()])), loose = near.filter(b => !inBar.has(b));
  const by1 = bars.filter(f => Math.abs(my(f.bar) - cy) < .7 * H).sort((p, q) => Math.abs(mx(p.bar) - cx) - Math.abs(mx(q.bar) - cx))[0];
  const mid = side >= 0 ? pct(on.p[side].filter(b => !flat(b)).map(my), .5) : on ? my(on.bar) : by1 && (!loose.length || near.length > 1 && inBar.has(near[0]) || loose.length < 2) ? my(by1.bar) : near.length ? pct((loose.length ? loose : near).map(my), .5) : NaN;
  if (!(mid > -1e9)) return null;
  const fr = side >= 0 ? [] : bars.filter(f => Math.abs(my(f.bar) - mid) < .7 * H).map(f => [f.bar, ...f.p[0], ...f.p[1]]), inFr = new Set(fr.flat());
  const row = side >= 0 ? on.p[side] : own.filter(b => !inFr.has(b) && Math.abs(my(b) - mid) < .8 * H && b.h < 2.2 * H);
  // op: 1 a minus, 2 an =, 3 a plus; up: an exponent
  const mk = bs => {
    const q = unionOf(bs), f = bs.filter(flat), o = bs.find(b => !flat(b)), w = q.x1 - q.x, h = q.y1 - q.y;
    const op = f.length === bs.length && bs.length < 3 ? bs.length : bs.length === 2 && f.length === 1 && o.w < .4 * o.h && o.h < .85 * H && f[0].w > .55 * o.h && Math.abs(mx(o) - mx(f[0])) < .25 * f[0].w && Math.abs(my(o) - my(f[0])) < .25 * o.h ? 3 : 0;
    // One stroke from a capital's top down (the stem of a p starts lower): a bracket (br) hangs below the line's own letters or is wider than a 1, a slash (sl) is wider still
    const one = bs.length === 1 && h > .85 * H && q.y < foot - .7 * H, k = w / h, low = q.y1 > foot + .1 * H || h > 1.12 * H;
    const br = one && k < .385 && (low ? 2 : k > .245 ? 1 : 0), sl = one && h > 1.12 * H && k >= .385 && k < .62;
    return { bs, x: q.x, x1: q.x1, y: q.y, y1: q.y1, w, h, op, br, sl, dot: !op && h < .45 * H && w < .3 * H && q.y > mid, up: (q.y + q.y1) / 2 < mid - .33 * H && h < .8 * H };
  };
  const foot = pct(row.filter(b => !flat(b) && b.h > .4 * H && my(b) > mid - .33 * H).map(b => b.y + b.h), .4);   // where the line's letters stand
  const ch = [];
  for (const c of [...row.map(b => mk([b])), ...fr.map(mk)].sort((p, q) => p.x - q.x)) {
    const l = ch.at(-1), ov = l ? Math.min(l.x1, c.x1) - Math.max(l.x, c.x) : -1;
    if (l && ov > .4 * Math.max(1, Math.min(l.w, c.w)) && (l.up === c.up || (l.op === 1 || c.op === 1) && Math.min(l.y1, c.y1) - Math.max(l.y, c.y) > -2 * u)) ch[ch.length - 1] = mk([...l.bs, ...c.bs]); else ch.push(c);
  }
  if (!ch.length) return null;
  // 6, 9 and 1 come as narrow as a bracket: without the height it is one only as the other half of a sure one
  const sure = ch.some(c => c.br === 2);
  for (const c of ch) if (c.br === 1 && !sure) c.br = 0;
  // a sentence, not maths: among the seven characters nearest the aim no sign, and no bracket or slash that hangs below the line (the
  // stem of a K stands on it)
  const seven = [...ch].sort((p, q) => Math.abs((p.x + p.x1) / 2 - cx) - Math.abs((q.x + q.x1) / 2 - cx)).slice(0, 7);
  if (ch.length > 9 && !bars.length && !seven.some(c => c.op || (c.br || c.sl) && c.y1 > foot + .1 * H && c.y < foot - .9 * H)) return null;
  const free = i => !ch[i] || !ch[i + 1] || ch[i + 1].x - ch[i].x1 > 14 * u;
  // a short label on its own, "R=2": from character i
  const tag = i => ch[i + 2] && ch[i + 1].op === 2 && !ch[i].op && !ch[i + 2].op && free(i - 1) && free(i + 2);
  // a decimal point: close to a letter on both sides, where a comma has a space after it
  const pt = i => ch[i].dot && ch[i - 1] && ch[i + 1] && !ch[i - 1].op && !ch[i + 1].op && ch[i].x - ch[i - 1].x1 < 8 * u && ch[i + 1].x - ch[i].x1 < 8 * u;
  ch.forEach((c, i) => { c.pt = pt(i); }); ch.forEach(c => { if (c.pt) c.dot = false; });
  // what it costs to end a run between characters i and i + 1
  const cut = i => {
    const a = ch[i], b = ch[i + 1]; if (!a || !b) return 0;
    if (a.pt || b.pt) return 5;
    const g = (b.x - a.x1) / u, tight = g < 3 ? .5 : 0;
    return b.dot ? 0 : b.up ? 5 : a.op || b.op ? tight : Math.min(3, over(12, g) / 3) + tight;
  };
  const usual = (aim.w === 40 && aim.h === 32) || (aim.w === 90 && aim.h === 30);
  // a sign on its own: cheap for a small mark, dear for a wide one, and for a guide-sized one in the middle of a bracket the bracket is meant;
  // a size of the tutor's own that is much wider than the sign means the sum round it
  const lone = i => {
    let l = i - 1, r = i + 1; if (!usual) return aim.w > ch[i].w + 20 * u ? 4.5 : .3;
    while (l >= 0 && i - l < 5 && !ch[l].br) l--; while (r < ch.length && r - i < 5 && !ch[r].br) r++;
    return ch[l]?.br && ch[r]?.br && Math.abs((ch[l].x + ch[r].x1) / 2 - cx) < 5 * u ? 5 : aim.w === 90 ? 4.5 : .3;
  };
  const held = under ? ch.findIndex(c => c.bs.includes(under)) : -1;
  let best = null;
  for (let i = 0; i < ch.length; i++) for (let j = i, y = Infinity, y1 = -Infinity, eq = 0, br = 0, dot = false; j < ch.length; j++) {
    const a = ch[i], b = ch[j], w = b.x1 - a.x, d = Math.abs((a.x + b.x1) / 2 - cx) / u, one = i === j;
    if (w > 420) break;
    y = Math.min(y, b.y); y1 = Math.max(y1, b.y1); br += b.br ? 1 : 0;
    if (j > i + 1) { eq += ch[j - 1].op === 2 ? 1 : 0; dot ||= ch[j - 1].dot; }   // strictly inside the run
    const pair = br && br % 2 === 0, end = (k, own) => pair && own.br ? Math.min(.5, cut(k)) : cut(k);
    let c = (d < 6 ? d * d / 18 : 2 + (d - 6) * .67) + .2 * over(Math.abs((y + y1) / 2 - cy) / u, 6) + end(i - 1, a) + end(j, b);
    c += usual ? (aim.w === 90 ? .08 : .05) * over(w, aim.w) + (aim.w === 90 ? .035 : .012) * over(aim.w - 20, w) : .2 * over(w, aim.w) + .1 * over(aim.w - 20, w);
    if (one) c += a.op ? lone(i) + (i && tag(i - 1) ? 6 : 0) : a.dot || a.pt ? 3 : a.br || a.sl ? 8 : 0;
    else c += (a.op === 2 ? 5 : a.op === 3 ? 2 : a.op ? 1 : 0) + (b.op ? 4 : b.dot ? 1.5 : 0) + (dot || free(i - 1) && free(j) && usual ? 1 : 2.5) * eq + (br % 2 ? 1.5 : 0);
    c += tag(i) ? j === i + 2 ? -2.5 : one ? 1.5 : 0 : i > 1 && one && tag(i - 2) ? 1.5 : 0;
    if (held >= 0 && (held < i || held > j)) c += 4;
    if (dot && ch[i - 1]?.op === 2 && ch[j + 1]?.op === 2 || a.dot && !one) c += 6;   // "1, B" or ", B" of A=1, B=1
    if (!best || c < best.c) best = { c, i, j, h: y1 - y };
  }
  if (!best) return null;   // every run is wider than 420: a long line drawn under the writing
  // half a pair of brackets: its other half too, if that stands next to the run
  if (ch.slice(best.i, best.j + 1).filter(c => c.br).length % 2) {
    const k = [1, 2].find(k => ch[best.j + k]?.br && (k < 2 || !ch[best.j + 1].op)), l = [1, 2].find(k => ch[best.i - k]?.br && (k < 2 || !ch[best.i - 1].op));
    if (k) best.j += k; else if (l) best.i -= l;
  }
  // taller than its line: it means more than one, unless it sits square on this one
  if (aim.h > 1.9 * H && aim.h > 1.35 * best.h && (aim.h > 3.6 * H || Math.abs(cy - mid) > .35 * H)) return null;
  const run = ch.slice(best.i, best.j + 1).flatMap(c => c.bs);
  return best.c > 25 || run.some(line) ? null : run;
}
// the unit ring of shape e at n even steps round, x and y in turn, kept for the next ring: clear() looks at each point of a few
// shapes for every ring on the page, and the powers were most of what a ring cost
const RINGS = new Map();
const unitRing = (n, e) => {
  const key = n * 16 + e * 2; let q = RINGS.get(key);
  if (!q) {
    if (RINGS.size > 200) RINGS.clear();
    q = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) { const t = 2 * Math.PI * i / n; q[2 * i] = sq(Math.cos(t), e); q[2 * i + 1] = sq(Math.sin(t), e); }
    RINGS.set(key, q);
  }
  return q;
};
const GROW = [1.03, 1.06, 1.09, 1.12];   // how far ringRound grows a ring before it turns squarer
const unionOf = a => a.reduce((u, b) => ({ x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), x1: Math.max(u.x1, b.x + b.w), y1: Math.max(u.y1, b.y + b.h) }), { x: Infinity, y: Infinity, x1: -Infinity, y1: -Infinity });
/** The ring round boxes hits: their union padded 12 across and 10 up and down (8 round a tall one), with each of others it would
 *  cut moved out of its way. That side of the ring comes in to the middle of the gap, never into what it rings; a ring squeezed that
 *  way is drawn squarer, so the ends stay inside, and with a steadier hand. With room round it, a ring too tight on the ink grows
 *  by up to an eighth before each of its first steps squarer. others: the person's other strokes (ringFit), or the
 *  printed letters beside words it rings (sheet.js wordsRect's near: a ring round "sin(x²)" ran through the = before it and the +
 *  after it). tidy: hits are the characters it means (pickRun), so a neighbour that fits inside the ring is moved out of too, and one
 *  beside them moves its side and never its top or bottom (a ring round a lone minus was pressed flat onto it). Returns {cx, cy, rx,
 *  ry, e, j, still} for circleP. */
export function ringRound(hits, others = [], tidy = false) {
  const u = unionOf(hits);
  const row = (b, u) => tidy ? b.x + b.w <= u.x + 1 || b.x >= u.x1 - 1 : Math.min(b.y + b.h, u.y1) - Math.max(b.y, u.y) >= .5 * Math.min(b.h, u.y1 - u.y);   // on the ringed ink's line
  const py = u.y1 - u.y < 40 ? 10 : 8;
  let L = u.x - 12, R = u.x1 + 12, T = u.y - py, B = u.y1 + py, e = 2, j = 1, still = "", s = 1;
  // how far out a box sits on the ring at cx, cy (1: on it), at its nearest point and at its farthest corner
  const nrm = (dx, dy, g) => ((dx / g.rx) ** g.e + (dy / g.ry) ** g.e) ** (1 / g.e);
  const near = (b, g) => nrm(Math.max(0, b.x - g.cx, g.cx - b.x - b.w), Math.max(0, b.y - g.cy, g.cy - b.y - b.h), g);
  const far = (b, g) => nrm(Math.max(Math.abs(b.x - g.cx), Math.abs(b.x + b.w - g.cx)), Math.max(Math.abs(b.y - g.cy), Math.abs(b.y + b.h - g.cy)), g);
  const ring = () => ({ cx: (L + R) / 2, cy: (T + B) / 2, rx: (R - L) / 2 * s, ry: (B - T) / 2 * s, e });
  // s: how much the ring grows (below). Only the others it could ever reach count: its sides only come in, it grows only before they
  // do, and the hand strays out to 1.12, kept 2.5 off what it grows near (a ring among a page of strokes looked at each of them a few dozen times)
  { const cx = (L + R) / 2, cy = (T + B) / 2, ax = (R - L) / 2 * GROW.at(-1) * 1.12 + 2.5, ay = (B - T) / 2 * GROW.at(-1) * 1.12 + 2.5;
    others = others.filter(b => b.x <= cx + ax && b.x + b.w >= cx - ax && b.y <= cy + ay && b.y + b.h >= cy - ay); }
  // a grown ring keeps all the other strokes 2.5 off its band, as it keeps off its own ink: grown only up to the band's edge, it came
  // within a pen's width of a letter on the next line
  const room = g => !others.some(b => near({ x: b.x - 2.5, y: b.y - 2.5, w: b.w + 5, h: b.h + 5 }, g) < 1 + .12 * j);
  // the nearest the ring comes to the ink it rings, in units, as circleP draws it with the hand at its most inward (1 - .05j, less on
  // a still side); 0 if it cuts in, and 2.5 at most, all that is asked of it below. A ring whose corner only just held the ink ran
  // through that letter's corner when the hand came in (Dec 19 bench: the x in "x 16=", the n in "sin"). Ink 2.5 inside the ring's
  // innermost is skipped: the ring's points sit at least min(rx, ry) times the gap in the norm away from it
  const clear = g => {
    const n = Math.max(120, Math.ceil(2 * Math.PI * Math.max(g.rx, g.ry))), deep = 1 - .05 * j - 2.5 / Math.min(g.rx, g.ry), edge = hits.filter(b => far(b, g) > deep);
    let m = 6.25;   // squared
    const q = unitRing(n, g.e);
    for (let i = 0; i < n && m > 0 && edge.length; i++) {
      const qx = q[2 * i], qy = q[2 * i + 1], w = 1 - .05 * j * (still ? calm(qx, qy, still) : 1), x = g.cx + g.rx * w * qx, y = g.cy + g.ry * w * qy;
      for (const b of edge) { const dx = Math.max(0, b.x - x, x - b.x - b.w), dy = Math.max(0, b.y - y, y - b.y - b.h); m = Math.min(m, dx * dx + dy * dy); }
    }
    return Math.sqrt(m);
  };
  // how many of the other strokes the ring's band (where the hand strays, as below) runs through
  const cuts = g => others.filter(b => near(b, g) < 1 + .12 * j && far(b, g) > 1 - .05 * j).length;
  // the roundest shape that keeps 2.5 units off the ink it rings, or the one that keeps the most when none does (a tight gap leaves 2),
  // and that runs through no more of the other strokes than the roundest shape that holds the ink. If that one already runs through
  // one, it stays: a squarer corner reaches further into a stroke the ring can't miss (the bench's fractions). Before any side has
  // come in, a ring too tight on the ink grows first, while it runs through none of the other strokes: a wide word's corners stick
  // out of the padded ellipse, and turned squarer it read as a box (Dec 20 design pass)
  const shape = () => {
    s = 1; let hold = null; const ok = [];
    for (const v of [2, 2.5, 3, 4, 6, 8]) {
      e = v; const g = ring(), o = { e: v, clear: clear(g) };
      if (o.clear > 0) {
        o.cuts = cuts(g);
        if (!hold) { hold = o; if (o.cuts) return; }   // e stays hold's
        if (o.cuts <= hold.cuts) { ok.push(o); if (o.clear >= 2.5) return; }
      }
      if (v <= 3 && !still && !(hold && hold.cuts)) { for (s of GROW) { const g = ring(); if (clear(g) >= 2.5 && room(g)) return; } s = 1; }
    }
    if (!hold) { e = 2; return; }
    const top = Math.max(...ok.map(o => o.clear)); e = ok.find(o => o.clear >= top).e;
  };
  let fresh = false;   // the last shape() saw the sides as they are
  for (let k = 0; k < 6; k++) {
    shape();
    const g = ring(), out = 1 + .12 * j, inn = 1 - .05 * j;   // the band the hand strays in (circleP)
    let moved = false;
    for (const b of others) {
      if (near(b, g) >= out || !tidy && far(b, g) <= inn) continue;   // clear of the ring, or wholly inside it
      const was = [L, R, T, B];
      if (row(b, u)) { if (b.x + b.w / 2 < g.cx) L = Math.max(L, Math.min(u.x - 2, (b.x + b.w + u.x) / 2)); else R = Math.min(R, Math.max(u.x1 + 2, (u.x1 + b.x) / 2)); }
      else if (b.y + b.h / 2 < g.cy) T = Math.max(T, Math.min(u.y - 2, (b.y + b.h + u.y) / 2)); else B = Math.min(B, Math.max(u.y1 + 2, (u.y1 + b.y) / 2));
      if ([L, R, T, B].some((v, i) => v !== was[i])) { moved = true; j = .25; "LRTB".split("").forEach((c, i) => { if ([L, R, T, B][i] !== was[i] && !still.includes(c)) still += c; }); }
    }
    if (!moved) { fresh = true; break; }
  }
  if (!fresh) shape();
  return { ...ring(), j, still };
}

export function markParts(m, seed, own = [], find = null, h = 4000, z = 1) {
  const r = rnd(seed), k = m.k, N = (m.size ? Math.max(12, Math.min(72, m.size)) : NOTE) * z;
  let pts = (m.pts || []).map(p => [Math.max(-FAR, Math.min(W + FAR, p[0])), Math.max(-FAR, Math.min(Math.max(h + 400, 4000), p[1]))]);
  let rect = null;
  if (m.anchor && find) rect = find(m.anchor);
  if (m.anchor && !rect) return null;
  // the region the mark means, before snapping
  if (!rect) {
    const [x, y] = pts[0] || [0, 0];
    if (k === "circle") { const rx = m.w ? m.w / 2 : m.r || 36, ry = m.h ? m.h / 2 : (m.r || 36) * (m.exact && m.r ? 1 : .8); rect = { x: x - rx, y: y - ry, w: 2 * rx, h: 2 * ry }; }
    else if (k === "box" || k === "hl") rect = { x, y, w: m.w || 120, h: m.h || 36 };
    else if (k === "underline" || k === "strike") { const x2 = pts[1] ? pts[1][0] : x + (m.w || 120); rect = { x: Math.min(x, x2), y: k === "underline" ? y - 28 : y - 10, w: Math.abs(x2 - x), h: k === "underline" ? 28 : 20 }; }
  }
  // A margin tick can be hundreds of units right of its line (SB-24). Keep
  // the given height and leave exact, anchored and ambiguous marks alone.
  // The row is the strokes that cross the tick's height, with the strokes
  // that touch their band (a fraction's numerator and denominator, a dot, an
  // '=' bar) as long as they end within the row; a stroke that touches the band
  // and runs well past its end is another line, so the tick stays. No reach
  // limit: a short line far left still gets its tick (bench replay, 17 Dec).
  if (k === "check" && !m.exact && !m.anchor && pts.length === 1) {
    const [x, y] = pts[0], left = own.filter(b => b.x <= x + 20);
    const core = left.filter(b => b.y - 4 <= y && b.y + b.h + 4 >= y);
    if (core.length && !core.some(b => b.h > 64)) {
      let end = Math.max(...core.map(b => b.x + b.w));
      const top = Math.min(...core.map(b => b.y)), bot = Math.max(...core.map(b => b.y + b.h));
      for (const b of left) {
        if (core.includes(b) || b.y > bot || b.y + b.h < top) continue;
        if (b.x + b.w > end + 20) { end = Infinity; break; }
      }
      if (Number.isFinite(end) && x - end > 60) pts[0] = [end + 20, y];
    }
    pts[0] = tickSpot(...pts[0], own, m.avoid);
  }
  let fit = !!m.anchor, hits = null, aim = rect;   // fitted round something found (words or the person's ink): pad it; else draw as written
  const gap = rect && !m.exact && !m.anchor && (k === "circle" || k === "box") ? blankAim(rect, own) : null;
  let caret = null;
  if (k === "missing") caret = m.exact ? { x: pts[0][0], y: pts[0][1], u: 1, up: false } : m.anchor ? { x: rect.x + rect.w + 1, y: rect.y + rect.h + 1, u: 1, up: false } : caretAt(...pts[0], own);
  else if (gap && k === "circle" && aim.w <= 100 && aim.h <= 64 && beside(gap, own) <= 48) caret = caretAt(aim.x + aim.w / 2, aim.y + aim.h / 2, own);   // a small ring on the clear paper of a line means something missing
  if (gap) rect = gap;   // aimed at clear paper: draw it there, not round the nearest writing
  else if (rect && !m.exact && !m.anchor && ["circle", "box", "underline", "strike"].includes(k) && own.length) {
    // grace: 24 across, 8 up and down. Ruled lines are 32 apart, so 24 each way took in the line above or below a circle aimed at
    // one line and fitted the ring round both (the study bench's SB-14)
    const g = 24, gv = 8, hit = own.filter(b => b.x + b.w / 2 > rect.x - g && b.x + b.w / 2 < rect.x + rect.w + g && b.y + b.h / 2 > rect.y - gv && b.y + b.h / 2 < rect.y + rect.h + gv);
    if (hit.length && !((k === "circle" || k === "box") && (lineAim(rect, own, hit) || jointAim(rect, own)))) {
      const u = hit.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x1: Math.max(a.x1, b.x + b.w), y1: Math.max(a.y1, b.y + b.h) }), { x: Infinity, y: Infinity, x1: -Infinity, y1: -Infinity });
      const ur = { x: u.x, y: u.y, w: u.x1 - u.x, h: u.y1 - u.y };
      if (ur.w * ur.h < Math.max(rect.w * rect.h * 4, 2000)) { rect = ur; fit = true; hits = hit; }   // aimed at that ink: fit it; a mark round a lot more than it meant stays as written
    }
  }
  const run = k === "circle" && hits ? pickRun(aim, own) : null;
  let paths = [], box = rect, hl = 0, note = null, texts = null, bow = .12;
  if (caret) {
    const { x, y, u, up } = caret, s = up ? -1 : 1, t = caret.t ?? 13 * u, a = 6 * u * Math.max(.75, t / (13 * u));
    paths = [`M${P(x - a + r.u(-.6, .6), y + s * (t + r.u(-.8, .8)))} Q${P(x - a * .4, y + s * t * .5)} ${P(x, y)} Q${P(x + a * .5, y + s * t * .55)} ${P(x + a + r.u(-.6, .6), y + s * (t + r.u(-.8, .8)))}`];
    box = { x: x - a, y: up ? y - t : y, w: 2 * a, h: t };
  } else  switch (k) {
    case "circle": {
      if (run) { const g = ringRound(run, own.filter(b => !run.includes(b)), true);
        // a lone minus between close neighbours: an upright ring round it reads as a 0 ("=0 sin(x³)"), so it lies flat
        if (run.length === 1 && run[0].h <= 4 && run[0].w > 2 * run[0].h && g.ry > .75 * g.rx) g.ry = Math.max(run[0].h / 2 + 5, .75 * g.rx);
        paths = circleP(g.cx, g.cy, g.rx, g.ry, r, .18, g.e, g.j, g.still); box = { x: g.cx - g.rx, y: g.cy - g.ry, w: 2 * g.rx, h: 2 * g.ry }; break; }
      if (hits) { const g = ringFit(hits, own, aim); paths = circleP(g.cx, g.cy, g.rx, g.ry, r, .18, g.e, g.j, g.still); box = { x: g.cx - g.rx, y: g.cy - g.ry, w: 2 * g.rx, h: 2 * g.ry }; break; }
      if (m.anchor && rect.near && rect.near.length) { const g = ringRound([rect], rect.near); paths = circleP(g.cx, g.cy, g.rx, g.ry, r, .18, g.e, g.j, g.still); box = { x: g.cx - g.rx, y: g.cy - g.ry, w: 2 * g.rx, h: 2 * g.ry }; break; }   // round printed words: clear of the letters either side
      const rx = rect.w / 2 + (fit ? 12 : 0), ry = rect.h / 2 + (fit ? (rect.h < 40 ? 10 : 8) : 0); const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2; paths = m.exact && m.r && !m.w ? [roundP(cx, cy, rx)] : circleP(cx, cy, rx, ry, r); box = { x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry }; break; }
    case "box": { const p = fit ? 6 : 0; box = { x: rect.x - p, y: rect.y - p, w: rect.w + 2 * p, h: rect.h + 2 * p }; paths = boxP(box.x, box.y, box.w, box.h, r); break; }
    case "hl": { hl = Math.max(10, rect.h); paths = [`M${P(rect.x, rect.y + rect.h / 2)} L${P(rect.x + rect.w, rect.y + rect.h / 2 + r.u(-1, 1))}`]; break; }
    case "underline": { const y = rect.y + rect.h + 4; paths = underP(rect.x, y, rect.x + rect.w, r); box = { x: rect.x, y: y - 4, w: rect.w, h: 8 }; break; }
    case "strike": { const y = rect.y + rect.h / 2; paths = underP(rect.x - 4, y, rect.x + rect.w + 4, r, .8); box = { x: rect.x, y: y - 4, w: rect.w, h: 8 }; break; }
    case "arrow": case "line": {
      if (!rect && pts.length < 2) return null;
      if (m.anchor && rect) { const to = [rect.x - 6, rect.y + rect.h / 2]; pts = pts.length ? [pts[0], to] : [[rect.x - 90, rect.y + rect.h / 2 + 40], to]; }
      bow = k === "arrow" && pts.length === 2 ? (m.straight ? 0 : arrowBow(pts, own, m.avoid)) : .12;   // avoid: notes to curve round (sheet.js layLayer)
      paths = k === "arrow" ? arrowP(pts, bow) : [pts.length > 2 ? smooth(pts) : `M${P(...pts[0])} L${P(...pts[1])}`]; box = bbox(pts);
      if (k === "arrow" && pts.length === 2 && bow !== .12 && bow) {   // bowed round writing: its box takes in the bend
        const [[x1, y1], [x2, y2]] = pts, c = [(x1 + x2) / 2 - (y2 - y1) * bow / 2, (y1 + y2) / 2 + (x2 - x1) * bow / 2]; box = bbox([...pts, c]);
      }
      break;
    }
    case "check": case "cross": { const [x, y] = rect ? [rect.x + rect.w + 16, rect.y + rect.h / 2] : pts[0] || [0, 0]; paths = (k === "check" ? checkP : crossP)(x, y); box = { x: x - 12, y: y - 20, w: 34, h: 32 }; break; }
    case "path": { if (pts.length < 2) return null; paths = [smooth(pts)]; box = bbox(pts); break; }
    case "resistor": case "capacitor": case "inductor": case "diode": case "vsource": case "isource": case "wire": case "brace": {
      const g = part(k, pts, r, N, m); if (!g) return null; paths = g.paths; box = g.box; texts = g.texts; break;
    }
    case "ground": { const [x, y] = pts[0]; paths = [`M${P(x, y)} L${P(x, y + 12)}`, `M${P(x - 14, y + 12)} L${P(x + 14, y + 12)}`, `M${P(x - 9, y + 18)} L${P(x + 9, y + 18)}`, `M${P(x - 4, y + 24)} L${P(x + 4, y + 24)}`]; box = { x: x - 14, y, w: 28, h: 26 }; break; }
    case "node": { const [x, y] = pts[0], rr = 3.5; paths = [{ d: `M${P(x - rr, y)} a${rr},${rr} 0 1,0 ${2 * rr},0 a${rr},${rr} 0 1,0 ${-2 * rr},0Z`, fill: true, solid: true }]; box = { x: x - rr, y: y - rr, w: 2 * rr, h: 2 * rr }; break; }
    case "opamp": {   // x,y the middle of its body, pointing right: inputs on the left at y ∓ 16 (− on top), output on the right
      const [x, y] = pts[0], s = (m.w || 80) / 80, L = 40 * s, X = x - L, Y = 44 * s;
      paths = [`M${P(X, y - Y)} L${P(x + L, y + r.u(-.6, .6))} L${P(X, y + Y)} Z`, `M${P(X - 20 * s, y - 16 * s)} L${P(X, y - 16 * s)}`, `M${P(X - 20 * s, y + 16 * s)} L${P(X, y + 16 * s)}`, `M${P(x + L, y)} L${P(x + L + 20 * s, y)}`,
        `M${P(X + 12 * s, y - 16 * s)} L${P(X + 22 * s, y - 16 * s)}`, `M${P(X + 12 * s, y + 16 * s)} L${P(X + 22 * s, y + 16 * s)} M${P(X + 17 * s, y + 11 * s)} L${P(X + 17 * s, y + 21 * s)}`];   // − and + inside the body, clear of the input wires
      box = { x: X - 20 * s, y: y - Y, w: 2 * L + 40 * s, h: 2 * Y }; break;
    }
    case "block": {   // a box with its words inside, in the middle: one block of a block diagram
      const [x, y] = pts[0], L = m.label ? layNote(m.label, (m.w || 140) - 16, N, 3) : null, w = Math.max(m.w || 0, L ? L.w + 28 : 80), hh = Math.max(m.h || 0, L ? L.h + 22 : 50);
      paths = boxP(x, y, w, hh, r); box = { x, y, w, h: hh };
      if (L) { const tx = x + (w - L.w) / 2, ty = y + (hh - L.h) / 2 + L.top; note = { x: tx, y: ty, ...L }; }
      m = { ...m, label: null }; break;
    }
    case "table": { const g = table(m, pts[0], r, N); paths = g.paths; box = g.box; texts = g.texts; break; }
    case "dot": { const [x, y] = pts[0], rr = m.r || 4.5; paths = [{ d: `M${P(x - rr, y)} a${f1(rr)},${f1(rr)} 0 1,0 ${f1(2 * rr)},0 a${f1(rr)},${f1(rr)} 0 1,0 ${f1(-2 * rr)},0Z`, fill: true, solid: true }]; box = { x: x - rr, y: y - rr, w: 2 * rr, h: 2 * rr }; break; }
    case "image": case "embed": {   // a picture, or another block of the post (a plot, a page): drawn as HTML over the sheet (sheet.js paintEmbeds)
      const [x, y] = pts[0]; box = { x, y, w: Math.max(80, Math.min(W, m.w || (k === "image" ? 360 : 480))), h: Math.max(60, m.h || (k === "image" ? 240 : 300)) };
      return { k, paths: [], note: null, box, hl: 0, texts: null, embed: { kind: k, ref: m.label || "" } };
    }
    case "zplane": case "splane": { const g = polezero(m, pts[0], r, N); if (!g) return null; paths = g.paths; box = g.box; texts = g.texts; break; }
    case "axes": case "graph": case "stems": { const g = chart(m, pts[0], r, N); if (!g) return null; paths = g.paths; box = g.box; texts = g.texts; break; }
    case "text": {   // wrapped to the room right of x (notes grow on a narrow sheet); still too wide, moved left to fit
      let [x, y] = pts[0] || (rect ? [rect.x, rect.y + rect.h + N] : [0, 0]);
      // wrapped to the room right of x (m.w sets a narrower column), never narrower than a third of the sheet
      const room = m.w ? Math.max(N * 4, m.w) : Math.max(W / 3, W - 4 - x);
      let L = layNote(m.label, room, N, 12);
      // two to four lines are evened out (as CSS text-wrap: balance), the narrowest that keeps as many lines: a note that just
      // missed one line on a phone left "(x²)'" alone under the rest
      if (L.rich.length > 1 && L.rich.length <= 4) {
        let lo = 0, hi = L.w;
        for (let t = 0; t < 8; t++) { const mid = (lo + hi) / 2, T = layNote(m.label, mid, N, 12, room); if (T.rich.length === L.rich.length) { hi = T.w; L = T; } else lo = mid; }
      }
      const w = L.w;
      if (m.align === "center") x -= w / 2; else if (m.align === "right") x -= w;
      if (x + w > W - 4 && x < W) x = Math.max(4, W - 4 - w);
      note = { x, y, ...L }; box = { x, y: y - L.top, w, h: L.h }; break;
    }
    default: return null;
  }
  if (m.label && !OWN_LABEL.has(k)) {
    const L = layNote(m.label, m.lw || 320, N, m.lw ? 8 : 4), lw = L.w;
    let x = box.x + box.w + 10, y = box.y + Math.min(box.h, 40) / 2 + 7;
    if (caret) { x = box.x + box.w + 7; y = caret.up ? box.y + box.h - 3 : box.y + box.h + 4; }
    if (m.anchor && k !== "arrow" && k !== "line") { x = box.x; y = box.y + box.h + N; }   // on printed words: under them, not over the words after
    if (k === "arrow" && !m.straight) { const s = pts[0]; x = s[0] + (pts.at(-1)[0] >= s[0] ? -lw - 8 : 8); y = s[1] + 7; if (x < 4) { x = s[0] - 4; y = s[1] + 26; } }
    else if (k === "line" || k === "arrow") {   // a line's (or a vector's) label beside its middle, above it, not on it (a tree's branch labels sat on the branches)
      const a = pts[0], b = pts.at(-1), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      let nx = dy / L, ny = -dx / L; if (ny > 0 || (Math.abs(ny) < .2 && nx < 0)) { nx = -nx; ny = -ny; }   // the side that is up (or right)
      x = mx + nx * 12 - (nx < -.2 ? lw : nx > .2 ? 0 : lw / 2); y = my + ny * 12 + (ny > .2 ? N : 0) - 2;
    }
    if (x + lw > W - 4) { x = Math.max(4, box.x + box.w - lw); y = caret?.up ? box.y - 6 : box.y + box.h + N + 2; }
    note = { x: m.lx ?? x + (m.ldx || 0), y: m.ly ?? y + (m.ldy || 0), ...L, up: !caret ? 0 : caret.up ? 12 : 18 };   // ldx, ldy: moved to keep clear of other notes (clearLabel, below); lx, ly, lw: beside a picture (besidePic, below)
  }
  if (note) note.n = N;
  // the line styles: dashed, and a light fill inside a ring or a box
  if (m.dash) paths = paths.map(d => typeof d === "string" ? { d, dash: true } : { ...d, dash: true });
  if (m.fill && (k === "circle" || k === "box")) paths = [{ d: paths[0].d || paths[0], fill: true }, ...paths];
  if (m.both && k === "arrow" && pts.length >= 2) {   // the head at the tail points back along the curve's own start
    const a = pts[0], b = pts.length === 2 ? [(a[0] + pts[1][0]) / 2 - (pts[1][1] - a[1]) * bow, (a[1] + pts[1][1]) / 2 + (pts[1][0] - a[0]) * bow] : pts[1];
    paths.push(headP(a[0], a[1], Math.atan2(a[1] - b[1], a[0] - b[0])));
  }
  return { k, paths, note, box, hl, texts };
}

// ---------- circuits and the like: a part drawn between two points, along the line between them ----------
/** The part's own frame: u along a -> b, v across it. at(s, t) is the point s units along and t across from a. */
function frame2(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, u = [dx / L, dy / L], v = [-u[1], u[0]]; return { L, u, v, at: (s, t) => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t] }; }
const poly = (F, pts) => "M" + pts.map(([s, t]) => P(...F.at(s, t))).join(" L");
function part(k, pts, r, N, m) {
  if (k === "wire") return { paths: ["M" + pts.map(p => P(p[0] + r.u(-.4, .4), p[1] + r.u(-.4, .4))).join(" L")], box: bbox(pts) };
  const [a, b] = pts, F = frame2(a, b), L = F.L, B = Math.min(L - 8, k === "capacitor" ? 12 : k === "vsource" || k === "isource" ? 36 : 48), s0 = (L - B) / 2, s1 = s0 + B;
  const leads = [poly(F, [[0, 0], [s0, 0]]), poly(F, [[s1, 0], [L, 0]])], paths = [];
  let lab = 22;
  if (k === "resistor") { const z = [[s0, 0]]; for (let i = 1; i < 7; i++) z.push([s0 + B * i / 7, i % 2 ? -8 : 8]); z.push([s1, 0]); paths.push(poly(F, z), ...leads); }
  else if (k === "capacitor") { paths.push(...leads, poly(F, [[s0, -14], [s0, 14]]), poly(F, [[s1, -14], [s1, 14]])); lab = 26; }
  else if (k === "inductor") { let d = "M" + P(...F.at(s0, 0)); const n = 4, w = B / n; for (let i = 0; i < n; i++) { const c1 = F.at(s0 + w * i, -12), c2 = F.at(s0 + w * (i + 1), -12), e = F.at(s0 + w * (i + 1), 0); d += ` C${P(...c1)} ${P(...c2)} ${P(...e)}`; } paths.push(d, ...leads); }
  else if (k === "diode") { paths.push(...leads, poly(F, [[s0, -12], [s1, 0], [s0, 12]]) + " Z", poly(F, [[s1, -12], [s1, 12]])); }
  else if (k === "vsource" || k === "isource") {
    const c = F.at(L / 2, 0), R = B / 2; paths.push(...leads, `M${P(c[0] + R, c[1])} A${R},${R} 0 1,1 ${P(c[0] - R, c[1])} A${R},${R} 0 1,1 ${P(c[0] + R, c[1])}`);
    if (k === "vsource") paths.push(poly(F, [[L / 2 - 11, -5], [L / 2 - 11, 5]]), poly(F, [[L / 2 - 16, 0], [L / 2 - 6, 0]]), poly(F, [[L / 2 + 6, -5], [L / 2 + 6, 5]]));   // + near a, − near b
    else { paths.push(poly(F, [[L / 2 - 10, 0], [L / 2 + 10, 0]]), poly(F, [[L / 2 + 4, -5], [L / 2 + 10, 0], [L / 2 + 4, 5]])); }   // the arrow points a -> b
    lab = R + 12;
  }
  else if (k === "brace") {   // a curly brace along a -> b, its point to the right of a -> b on the page (left to right: down), the label past it
    const h = 10, q = L / 2; paths.push("M" + P(...F.at(0, 0)) + ` Q${P(...F.at(0, h))} ${P(...F.at(h, h))} L${P(...F.at(q - h, h))} Q${P(...F.at(q, h))} ${P(...F.at(q, 2 * h))} Q${P(...F.at(q, h))} ${P(...F.at(q + h, h))} L${P(...F.at(L - h, h))} Q${P(...F.at(L, h))} ${P(...F.at(L, 0))}`);
    lab = 2 * h + 8;
  }
  // the label beside the middle, on the side away from the line (above a level part, right of an upright one)
  let texts = null;
  const side = k === "brace" ? 1 : F.v[1] > .2 || (Math.abs(F.v[1]) <= .2 && F.v[0] < 0) ? -1 : 1, mid = F.at(L / 2, side * lab);
  if (m.label) { const L2 = layNote(m.label, 240, N * .85, 2), up = Math.abs(F.u[0]) > .7; texts = []; const tx = up ? mid[0] - L2.w / 2 : mid[0] + (mid[0] >= F.at(L / 2, 0)[0] ? 4 : -L2.w - 4), low = L2.rich.at(-1).base, ty = up ? (mid[1] < F.at(L / 2, 0)[1] ? mid[1] - 4 - low : mid[1] + L2.top) : mid[1] + (L2.top - low) / 2; texts.push({ ...L2, x: tx, y: ty, n: N * .85 }); }
  const ext = [a, b, F.at(L / 2, -20), F.at(L / 2, 20)];
  for (const t of texts || []) ext.push([t.x, t.y - t.top], [t.x + t.w, t.y - t.top + t.h]);   // its label too: notes keep clear of it
  return { paths, box: bbox(ext), texts };
}
/** A table: rows of cells (split at |), columns as wide as their widest cell, a line under the first row. */
function table(m, at, r, N) {
  // each cell laid out as a note is (raised exponents, stacked fractions): as plain characters a cell's z⁻¹ was a third of the size
  const [x, y] = at, n = N * .85, rows = m.rows, nc = Math.max(...rows.map(q => q.length)), pad = 12;
  const cells = rows.map(q => q.map(v => v ? layNote(v, 100000, n, 1) : null));
  const cw = []; for (let c = 0; c < nc; c++) cw.push(Math.max(30, ...cells.map(q => q[c] ? q[c].w : 0)) + 2 * pad);
  // a row is as tall as its tallest cell (a stacked fraction is taller than a word)
  const rhs = cells.map(q => Math.max(n * 1.6, ...q.map(L => L ? L.h + n * .55 : 0))), tops = []; let acc = 0; for (const v of rhs) { tops.push(acc); acc += v; }
  const WT = cw.reduce((s, v) => s + v, 0), HT = acc, texts = [], paths = [];
  paths.push(`M${P(x, y + rhs[0])} L${P(x + WT, y + rhs[0] + r.u(-.6, .6))}`);   // under the heading row
  let cx = x; for (let c = 0; c < nc - 1; c++) { cx += cw[c]; paths.push(`M${P(cx, y + 4)} L${P(cx + r.u(-.6, .6), y + HT - 4)}`); }
  if (m.box !== false) paths.push(...boxP(x, y, WT, HT, r));
  // row=2: a light band over that row (the heading row is 0), so a table's row is marked where it really is
  for (const k of m.rowsHl || []) if (k >= 0 && k < rows.length) paths.unshift({ d: `M${P(x + 3, y + tops[k] + 3)} L${P(x + WT - 3, y + tops[k] + 3)} L${P(x + WT - 3, y + tops[k] + rhs[k] - 3)} L${P(x + 3, y + tops[k] + rhs[k] - 3)} Z`, fill: true });
  cells.forEach((q, i) => { let tx = x; q.forEach((L, c) => { if (L) texts.push({ x: tx + pad, y: y + tops[i] + (rhs[i] - L.h) / 2 + L.top, lines: L.lines, rich: L.rich, n }); tx += cw[c]; }); });
  return { paths, box: { x, y, w: WT, h: HT }, texts };
}

// ---------- charts: axes, a function's graph, a stem plot ----------
/** A number as a tick label: short, with π for multiples of it. */
function tickLabel(v, pi) {
  if (Math.abs(v) < 1e-9) return "0";
  if (pi) { const q = Math.round(v / Math.PI * 2) / 2; if (Math.abs(q * Math.PI - v) < 1e-6) return (q === 1 ? "" : q === -1 ? "-" : String(q)) + "π"; }
  return String(Math.round(v * 100) / 100);
}
/** About 5 ticks a range: steps of 1, 2 or 5 times a power of ten, or of π/2 when the range is in π. */
function ticks(a, b, want = 5) {
  const span = b - a, pi = Math.abs(span / Math.PI - Math.round(span / Math.PI)) < 1e-6 && span >= Math.PI;
  let st;
  if (pi) st = Math.PI * (span / Math.PI > 6 ? 2 : span / Math.PI > 3 ? 1 : .5);
  else { const raw = span / want, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p; st = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; }
  const out = []; for (let v = Math.ceil(a / st) * st; v <= b + st * 1e-6 && out.length < 14; v += st) out.push(v);
  return { vs: out, pi };
}
/** axes, graph and stems in the box (x, y) w×h, hand-drawn like the rest: the axes cross at 0 where 0 is in range. */
function chart(m, at, r, N) {
  const [x, y] = at, k = m.k, n = Math.max(12, N * .62);
  let xr = m.xr, yr = m.yr, f = null, vals = null;
  if (k === "graph") { f = compileExpr(m.expr); if (!f) return null; xr ||= [-5, 5]; }
  if (k === "stems") { vals = m.vals; const n0 = m.from || 0; xr = [n0 - .5, n0 + vals.length - .5]; }
  xr ||= [0, 10];
  // log: the x axis in powers of ten, the formula still in the real x. x=-1..3 can only be the powers themselves
  if (m.log && !(xr = logRange(xr))) return null;
  const g = m.log ? Math.log10 : v => v, at01 = q => m.log ? 10 ** (g(xr[0]) + (g(xr[1]) - g(xr[0])) * q) : xr[0] + (xr[1] - xr[0]) * q;
  const w = m.w || (k === "stems" ? Math.min(640, 44 * (xr[1] - xr[0]) + 40) : 320), h = m.h || (k === "stems" ? 140 : 180);
  // sample the function, and set the y range from what it does when none was given
  let samp = null;
  if (f) { samp = []; for (let i = 0; i <= 160; i++) { const X = at01(i / 160), Y = f(X); samp.push([X, Number.isFinite(Y) ? Y : NaN]); } }
  if (!yr) {
    const ys = (samp ? samp.map(q => q[1]).filter(Number.isFinite) : vals || [0]).concat([0]);
    let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * .12; yr = [lo - (lo < 0 ? pad : 0), hi + pad];
    if (samp) { const s = ys.slice().sort((a, b) => a - b), q1 = s[Math.floor(s.length * .03)], q9 = s[Math.ceil(s.length * .97) - 1]; if (hi - lo > 8 * (q9 - q1 + 1e-9)) yr = [Math.min(0, q1) - (q9 - q1) * .15, Math.max(0, q9) + (q9 - q1) * .15]; }   // a pole: keep the rest readable
  }
  const X = v => x + (g(v) - g(xr[0])) / (g(xr[1]) - g(xr[0])) * w, Y = v => y + h - (v - yr[0]) / (yr[1] - yr[0]) * h;
  const zero = !m.log && yr[0] <= 0 && yr[1] >= 0, ax0 = zero ? Y(0) : y + h, ay0 = xr[0] <= 0 && xr[1] >= 0 && k !== "stems" ? X(0) : x;
  const paths = [], texts = [], nums = [];
  const axis = (x1, y1, x2, y2) => { paths.push(`M${P(x1 + r.u(-.6, .6), y1 + r.u(-.6, .6))} L${P(x2, y2)}`, headP(x2, y2, Math.atan2(y2 - y1, x2 - x1), 9)); };
  // the axis and all words end before the next plot beside this one (m.edge), and keep off the words laid before (m.near)
  const edge = Math.min(W - 4, m.edge ?? W), xe = Math.max(x + w + 4, Math.min(x + w + 14, edge)), all = () => texts.concat(m.near || []);
  axis(x - 6, ax0, xe, ax0);
  if (k !== "stems") axis(ay0, y + h + 6, ay0, y - 12);
  const lab = (s, tx, ty, size = n) => texts.push({ x: tx, y: ty, lines: [s], n: size, small: true });
  // the formula's own variable names the axis (it read "t" for any t in the formula, sqrt included)
  const xv = ((String(m.expr || "").replace(/^[^=]*=/, "").match(/(?<![A-Za-z])(t|n|r|s|f|k|θ|ω|w|x)(?![A-Za-z(])/) || [])[1]) || "x";
  const xn = m.xname || (k === "stems" ? "n" : xv === "w" ? "ω" : xv), xw = noteW(xn, n);
  let top = 16, foot = y + h + n * 1.6;
  if (m.yname) {
    const yw = noteW(m.yname, n), fits = ay0 + 10 + yw <= edge, q = Math.min(1, (edge - 8) / yw);
    lab(m.yname, fits ? ay0 + 10 : Math.max(4, edge - yw * q), fits ? y - 5 : y - 17, n * q); top = (fits ? 5 : 17) + n;
  }
  if (k === "stems") {
    const n0 = m.from || 0;
    vals.forEach((v, i) => {
      const cx = X(n0 + i), cy = Y(v), rr = Math.max(3.5, Math.min(6, w / vals.length / 7));
      if (Math.abs(cy - ax0) > rr) paths.push(`M${P(cx, ax0)} L${P(cx + r.u(-.5, .5), cy + (cy < ax0 ? rr : -rr))}`);
      paths.push(`M${P(cx - rr, cy)} a${f1(rr)},${f1(rr)} 0 1,0 ${f1(2 * rr)},0 a${f1(rr)},${f1(rr)} 0 1,0 ${f1(-2 * rr)},0`);
      lab(String(n0 + i), cx - noteW(String(n0 + i), n) / 2, ax0 + n * 1.25 + (v < 0 ? 0 : 0));
      if (m.values) lab(String(Math.round(v * 100) / 100), cx - noteW(String(Math.round(v * 100) / 100), n) / 2, cy + (v >= 0 ? -rr - 6 : rr + n + 2));
    });
  } else {
    const tx = m.log ? decades(xr, w, n) : ticks(xr[0], xr[1]), ty = ticks(yr[0], yr[1], h < 220 ? 3 : 4);   // fewer on the y axis: its numbers sit beside the curve
    for (const v of tx.vs) { if (Math.abs(v) < 1e-9 && ay0 !== x) continue; const px = X(v); paths.push(`M${P(px, ax0 - 4)} L${P(px, ax0 + 4)}`); const s = tx.log ? powLabel(v) : tickLabel(v, tx.pi); lab(s, px - noteW(s, n) / 2, ax0 + n * 1.3); }
    if (tx.small) paths.push(tx.small.map(v => `M${P(X(v), ax0 - 2)} L${P(X(v), ax0 + 2)}`).join(" "));
    for (const v of ty.vs) { if (Math.abs(v) < 1e-9 && zero) continue; const py = Y(v); paths.push(`M${P(ay0 - 4, py)} L${P(ay0 + 4, py)}`); const s = tickLabel(v, ty.pi); lab(s, ay0 - 8 - noteW(s, n), py + n * .35); nums.push([texts.at(-1), py]); }
  }
  const seen = [], cn = n * 1.15;   // where the curve runs, for the words that keep off it
  if (samp) {
    // the curve, broken where it leaves the box or runs off to a pole; a jump (a pulse's edge) is an upright line
    let run = [];
    const flush = () => { if (run.length > 1) paths.push({ d: smooth(run), main: true }); seen.push(...run); run = []; };
    for (let i = 0; i < samp.length; i++) {
      const [sx, sy] = samp[i];
      if (!Number.isFinite(sy) || sy < yr[0] - (yr[1] - yr[0]) * .02 || sy > yr[1] + (yr[1] - yr[0]) * .02) { flush(); continue; }
      const p = [X(sx), Y(sy)];
      if (run.length && Math.abs(p[1] - run.at(-1)[1]) > h * .03) {
        const j = jumpIn(f, samp[i - 1][0], sx, yr);
        if (j) { const jx = X(j.x), a = [jx, Y(j.a)], b = [jx, Y(j.b)]; run.push(a); flush(); paths.push({ d: `M${P(...a)} L${P(...b)}`, main: true }); for (let q = 0; q <= 1; q += .1) seen.push([jx, a[1] + (b[1] - a[1]) * q]); run = [b]; }
        else if (Math.abs(p[1] - run.at(-1)[1]) > h * .45) flush();
      }
      run.push(p);
    }
    flush();
  }
  const ways = [[x - 8, ax0, xe, ax0], [ay0, y - 12, ay0, y + h + 6]];
  // a number on the y axis that the curve runs through steps over the line or under it, or to the axis' other side
  for (const [t, py] of nums) {
    const tw = noteW(t.lines[0], n), rest = all().filter(q => q !== t), cut = ([tx, ty], wy) => crosses({ x: tx, y: ty - n * .8, w: tw, h: n }, rest, seen, wy);
    if (cut([t.x, t.y], [])) [t.x, t.y] = [t.x, ay0 + 8].flatMap(tx => [t.y, py - n * .2 - 5, py + n * .8 + 5].map(ty => [tx, ty])).reduce((a, b) => cut(b, [ways[0]]) < cut(a, [ways[0]]) ? b : a);
  }
  // the x axis' name: past the arrow, or where that is off the sheet or on the next plot, over or under the arrow's end
  if (x + w + 18 + xw <= edge) lab(xn, x + w + 18, ax0 + n * .35);
  else {
    const q = Math.min(1, (w + 20) / xw), tx = xe - xw * q, cut = ty => crosses({ x: tx, y: ty - n * .8, w: xw * q, h: n }, all(), seen, ways);
    const ty = [ax0 - 8, ax0 + n * 1.3, ax0 + n * 2.5].reduce((a, b) => cut(b) < cut(a) ? b : a); lab(xn, tx, ty, n * q); foot = Math.max(foot, ty + n * .3);
  }
  // points asked for on the curve (marks=[2, 20]): each sits on it by its value, with its own words or its numbers
  if (f) (m.marks || []).forEach((v, i) => {
    const fy = f(v); if (v < Math.min(...xr) || v > Math.max(...xr) || !(fy >= yr[0] - 1e-9 && fy <= yr[1] + 1e-9)) return;
    paths.push({ d: [4, 2].map(q => roundP(X(v), Y(fy), q)).join(" "), main: true });
    const s = (m.names || [])[i] || `(${pointNum(v, xr[1] - xr[0])}, ${pointNum(fy, yr[1] - yr[0])})`; lab(s, ...nameSpot(X(v), Y(fy), s, n, all(), seen, ways));
  });
  // no caption: the formula stands in for one, unless the dots carry names or the formula is written in pieces only a computer reads
  const ax = (m.xname || "").trim().split(/[\s(]/)[0], other = /^\p{L}$/u.test(ax) && !new RegExp(`(^|\\P{L})${ax === "ω" ? "[wω]" : ax}($|\\P{L})`, "u").test(m.expr || "");   // the axis says ω, the formula x
  const pieces = other || /[<>?]|\b(if|min|max)\s*\(/.test(m.expr || "");
  const s = m.nolabel ? "" : m.label || (samp && !m.names?.length && !pieces ? (/=/.test(m.expr) ? m.expr : "y = " + m.expr) : "");
  if (s) {
    // the graph's own name: top right inside it, or on the other side of the y axis, or a row or two lower, where nothing crosses it; else under it
    const cw = noteW(s, cn), free = ([tx, ty]) => tx >= x - 4 && tx + cw <= Math.min(edge, x + w + 40) && !crosses({ x: tx, y: ty - cn * .85, w: cw, h: cn * 1.1 }, all(), seen, ways);
    if (samp) {
      const at = [0, 1, 2].flatMap(q => [x + w * .55, ay0 + 12, x + w - cw, x].map(tx => [tx, y + n * (.2 + 1.2 * q)])).find(free);
      if (at) lab(s, ...at, cn);
      else { const q = Math.min(1, (W - 8) / cw); lab(s, Math.max(4, Math.min(W - 4 - cw * q, x + w / 2 - cw * q / 2)), foot += cn * .9, cn * q); foot += cn * .3; }
    } else {
      const left = Math.max(4, Math.min(x, edge - cw)), at = [[left, y - 8], [ay0 + 12, y - 8]].find(free) || [left, m.yname ? y - 8 - n * 1.3 : y - 8];
      lab(s, ...at, cn); top = Math.max(top, y - at[1] + cn * .85);
    }
  }
  return { paths, texts, box: { x: x - 30, y: y - top, w: Math.max(w + 50, m.xname && x + w + 18 + xw <= edge ? w + 48 + xw : 0), h: foot - y + top } };
}
const roundP = (x, y, q) => `M${P(x + q, y)} A${f1(q)},${f1(q)} 0 1,1 ${P(x - q, y)} A${f1(q)},${f1(q)} 0 1,1 ${P(x + q, y)}`;
const num = v => String(Math.round(v * 100) / 100).replace("-", "−");
const sup = e => String(e).replace(/[-\d]/g, c => c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[c]);
/** v to d digits, very large and very small ones with a power of ten. */
const sig = (v, d) => {
  if (!v) return "0";
  const e = Math.floor(Math.log10(Math.abs(v)) + 1e-9), q = e < -4 || e > 5 ? +(v / 10 ** e).toPrecision(d) : null;
  return (q === null ? String(+v.toPrecision(Math.max(d, e + 1))) : (q === 1 ? "" : q === -1 ? "-" : q + "·") + "10" + sup(e)).replace("-", "−");
};
const pointNum = (v, span) => Math.abs(v) < 1e-9 * span ? "0" : Math.abs(v) < .1 ? sig(v, 2) : Math.abs(v) >= 1e6 ? sig(v, 4) : num(v);
/** A log axis' range. One that starts at 0 or below is the powers themselves when they are small (-1..3); any other gets three
 *  powers of ten below its end, since a log axis has no 0. */
const logRange = ([a, b]) => a > 0 && b > 0 ? [a, b] : a >= -15 && b > a && b <= (a < 0 ? 12 : 6) ? [10 ** a, 10 ** b] : b > 0 ? [b / 1000, b] : null;
/** A log axis' ticks on w units with words of size n: powers of ten, as many as have room for their number, and 2 to 9 times each
 *  as small ones. A range with fewer than two powers in it is numbered between them. */
function decades([a, b], w, n) {
  const lo = Math.log10(a), per = w / (Math.log10(b) - lo), e0 = Math.max(-300, Math.ceil(lo - 1e-9)), e1 = Math.min(300, Math.floor(Math.log10(b) + 1e-9));
  const half = v => noteW(powLabel(v), n) / 2, at = v => (Math.log10(v) - lo) * per, inside = v => v >= a * .999 && v <= b * 1.001, pow = [];
  for (let e = e0; e <= e1; e++) pow.push(10 ** e);
  const step = Math.max(1, Math.ceil((2 * Math.max(0, ...pow.map(half)) + n * .5) / per)), vs = pow.filter((v, i) => i % step === 0);
  const between = q => { const out = []; for (let e = e0 - 1; e <= e1; e++) if (inside(q * 10 ** e)) out.push(q * 10 ** e); return out; };
  const small = step > 1 || pow.length > 10 ? pow : [2, 3, 4, 5, 6, 7, 8, 9].flatMap(between);
  if (vs.length < 2) for (const v of [5, 2, 3, 7, 4, 6, 8, 9].flatMap(between)) if (vs.every(u => Math.abs(at(u) - at(v)) >= half(u) + half(v) + n * .5)) vs.push(v);
  return vs.length < 2 ? ticks(a, b) : { vs, small, log: true };
}
function powLabel(v) {
  const e = Math.floor(Math.log10(v) + 1e-9), q = +(v / 10 ** e).toPrecision(3);
  return Math.abs(e) < 4 ? String(+v.toPrecision(3)) : (q === 1 ? "" : q + "·") + "10" + sup(e);
}
/** Where f jumps between x0 and x1, and its value on either side; null when it is only steep, or runs off to a pole there. */
function jumpIn(f, x0, x1, yr) {
  let a = x0, b = x1, fa = f(a), fb = f(b); const d0 = Math.abs(fb - fa), pad = (yr[1] - yr[0]) * .02;
  for (let i = 0; i < 40; i++) { const c = (a + b) / 2, fc = f(c); if (!Number.isFinite(fc)) return null; if (Math.abs(fc - fa) > Math.abs(fb - fc)) { b = c; fb = fc; } else { a = c; fa = fc; } }
  const ok = v => v >= yr[0] - pad && v <= yr[1] + pad;
  return Math.abs(fb - fa) > d0 * .3 && Math.abs(fb - fa) < d0 * 3 && ok(fa) && ok(fb) ? { x: (a + b) / 2, a: fa, b: fb } : null;
}
const SIZES = { graph: [320, 180], stems: [320, 140], axes: [320, 180], zplane: [260, 260], splane: [260, 260] };
export const PLOTS = new Set(Object.keys(SIZES));
/** Where the plot m must end for the next one beside it among marks: undefined when none stands to its right. */
export function chartEdge(m, marks) {
  const box = q => { const [w, h] = SIZES[q.k], [x, y] = q.pts[0]; return { x, y, w: q.w || w, h: q.h || (w === h && q.w) || h }; };
  if (!SIZES[m.k] || m.anchor || !m.pts?.length) return undefined;
  const a = box(m), ends = [];
  for (const q of marks) {
    if (q === m || !SIZES[q.k] || q.anchor || !q.pts?.length) continue;
    // numbers stand left of its y axis when that is its left side
    const b = box(q), left = q.k === "axes" || q.k === "graph" ? q.log || (q.xr || (q.k === "axes" ? [0] : [-5]))[0] >= 0 : false;
    if (b.x >= a.x + a.w * .9 && b.y < a.y + a.h && a.y < b.y + b.h) ends.push(b.x - 12 - (left ? 24 : 0));
  }
  return ends.length ? Math.min(...ends) : undefined;
}
/** How much a box of words crosses what is drawn: other words, points of a curve, straight lines [x1, y1, x2, y2] (level or upright). */
function crosses(b, texts, pts, ways) {
  let n = b.x < 2 || b.x + b.w > W - 2 ? 50 : 0;
  for (const t of texts) if (hitBox(b, { x: t.x, y: t.y - t.n * .8, w: noteW(t.lines[0], t.n), h: t.n }, 2)) n += 10;
  for (const [x, y] of pts) if (x > b.x - 3 && x < b.x + b.w + 3 && y > b.y - 3 && y < b.y + b.h + 3) n++;
  for (const [x1, y1, x2, y2] of ways) if (hitBox(b, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }, 1)) n += 6;
  return n;
}
/** Where the words s stand beside the point (px, py): the nearest place round it that crosses nothing, else the one that crosses least.
 *  over: straight above it, or below, comes first (points in a row on one line, where words to the side could belong to the next one). */
function nameSpot(px, py, s, n, texts, pts, ways, over = false) {
  const w = noteW(s, n); let best = null, low = Infinity;
  for (const d of [9, 16, 26, 40]) for (const [ux, uy] of [[1, -1], [-1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
    const x = ux > 0 ? px + d : ux < 0 ? px - d - w : px - w / 2, y = uy > 0 ? py + d * .6 + n * .8 : uy < 0 ? py - d * .6 : py + n * .3;
    const c = crosses({ x, y: y - n * .8, w, h: n }, texts, pts, ways) + d / 100 + (over && ux ? .5 : 0); if (c < low) { low = c; best = [x, y]; }
  }
  return best;
}
/** The pole-zero plot of zeros and poles ([re, im] each), in w×h with the same scale both ways: in z round the unit circle, in s
 *  about the jω axis. Every one is placed by its value and has it written beside it. */
function polezero(m, [x, y], r, N) {
  const n = Math.max(12, N * .62), z = m.k === "zplane", all = [...m.zeros || [], ...m.poles || []]; if (!all.length) return null;
  const w = m.w || 260, h = m.h || m.w || 260, re = all.map(q => q[0]).concat(z ? [-1, 1] : 0), im = Math.max(z ? 1 : 0, ...all.map(q => Math.abs(q[1])));
  const wide = Math.max(...re) - Math.min(...re) || 1, lo = Math.min(...re) - wide * .2, hi = Math.max(...re) + wide * .2, up = Math.max(im * 1.25, wide * .35);
  const k = Math.min(w / (hi - lo), h / (2 * up)), X = v => x + w / 2 + (v - (lo + hi) / 2) * k, Y = v => y + h / 2 - v * k;
  const x0 = X(lo), x1 = X(hi), y0 = Y(up), y1 = Y(-up), paths = [], texts = [], seen = [], edge = Math.min(W - 4, m.edge ?? W), xe = Math.max(x1 + 4, Math.min(x1 + 12, edge)), ways = [[x0, Y(0), xe, Y(0)], [X(0), y0 - 12, X(0), y1]];
  const lab = (s, tx, ty, size = n) => texts.push({ x: tx, y: ty, lines: [s], n: size, small: true });
  for (const [a, b, c, d] of [[x0, Y(0), xe, Y(0)], [X(0), y1, X(0), y0 - 12]]) paths.push(`M${P(a, b)} L${P(c, d)}`, headP(c, d, Math.atan2(d - b, c - a), 9));
  const rw = noteW("Re", n); if (x1 + 16 + rw <= edge) lab("Re", x1 + 16, Y(0) + n * .35); else lab("Re", xe - rw, Y(0) - 8);
  lab("Im", X(0) + 9, y0 - 6);
  if (z) {
    let d = ""; for (let a = 0; a < 48; a++) { const p = q => P(X(Math.cos(q * Math.PI / 24)), Y(Math.sin(q * Math.PI / 24))); d += `M${p(a)} A${f1(k)},${f1(k)} 0 0,0 ${p(a + .6)} `; seen.push([X(Math.cos(a * Math.PI / 24)), Y(Math.sin(a * Math.PI / 24))]); }
    paths.push(d.trim());
  }
  const scale = Math.max(...all.flat().map(Math.abs)) || 1, gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) / scale, spots = [];
  for (const [kind, list] of [["o", m.zeros || []], ["x", m.poles || []]]) for (const v of list) {
    const q = v.map(c => Math.abs(c) < 1e-9 * scale ? 0 : c), s = spots.find(s => s.kind === kind && gap(s.q, q) < 1e-6);
    s ? s.n++ : spots.push({ kind, q, n: 1 });
  }
  // two decimals, or as many more digits as it takes for no two of them to read the same and none as a whole number it isn't
  const say = (v, l) => l || Math.abs(v) >= 1e6 ? sig(v, l + 3) : num(v), value = ([a, b], l) => b ? (a ? say(a, l) + (b < 0 ? " − " : " + ") : b < 0 ? "−" : "") + (Math.abs(b) === 1 ? "" : say(Math.abs(b), l)) + "j" : say(a, l);
  const whole = (v, l) => Math.abs(v) < 100 && Math.abs(v - Math.round(v)) > 1e-9 && /^−?\d+$/.test(say(v, l));
  const level = [0, 1, 2, 3].find(l => spots.every((s, i) => !s.q.some(v => whole(v, l)) && spots.every((t, j) => j <= i || gap(s.q, t.q) < 1e-6 || value(s.q, l) !== value(t.q, l)))) ?? 4;
  for (const { kind, q: [a, b] } of spots) {
    const cx = X(a), cy = Y(b); paths.push({ d: kind === "o" ? roundP(cx, cy, 6) : `M${P(cx - 6, cy - 6)} L${P(cx + 6, cy + 6)} M${P(cx + 6, cy - 6)} L${P(cx - 6, cy + 6)}`, main: true });
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) seen.push([cx + i * 6, cy + j * 6]);
  }
  for (const { q, n: times } of spots) {
    const s = value(q, level) + (times > 1 ? ` (×${times})` : "");
    lab(s, ...nameSpot(X(q[0]), Y(q[1]), s, n, texts.concat(m.near || []), seen, ways, !q[1]));
  }
  if (z && !all.some(q => Math.hypot(q[0] - 1, q[1]) < .15)) lab("1", ...nameSpot(X(1), Y(0), "1", n, texts, seen, ways));
  let foot = y1 + 6; if (m.label) { const cn = n * 1.15, cw = noteW(m.label, cn), q = Math.min(1, (W - 8) / cw); lab(m.label, Math.max(4, Math.min(W - 4 - cw * q, (x0 + x1) / 2 - cw * q / 2)), foot += cn, cn * q); foot += cn * .3; }
  const xs = texts.flatMap(t => [t.x, t.x + noteW(t.lines[0], t.n)]), left = Math.min(x0, ...xs), top = Math.min(y0 - 12, ...texts.map(t => t.y - t.n));
  return { paths, texts, box: { x: left, y: top, w: Math.max(x1 + 12, ...xs) - left, h: foot - top } };
}

/** Write-on timing: the duration of one part in ms (900 per 600 units of path, capped at 1.6 s; a note by its letters). */
export const writeMs = d => Math.round(Math.min(1600, Math.max(220, 900 * plen(d) / 600)));
export const noteMs = lines => Math.min(1600, Math.max(300, lines.join("").length * 45));

// ---------- where words go ----------
/** Where a mark's words sit once drawn (markParts' parts): its note's box, or a chart's whole box, so notes keep off it and the
 *  eraser takes it from anywhere on it. null: no words. */
export const noteBox = p => p.note ? (p.note.rich ? { x: p.note.x, y: p.note.y - p.note.top, w: p.note.w, h: p.note.h } : { x: p.note.x, y: p.note.y - p.note.n * .9, w: p.note.w, h: p.note.lines.length * p.note.n * 1.15 })
  : p.texts ? p.box : null;
export const hitBox = (a, b, gap = 3) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
export const PARTS = new Set(["resistor", "capacitor", "inductor", "diode", "vsource", "isource", "ground", "wire", "node", "opamp"]);
/** The circuits in a layer: [top, bottom, number of its first mark, left, right] each. Parts within 40 units of each other are one circuit. */
export function circuits(marks) {
  const out = [];
  marks.forEach((m, i) => {
    if (!PARTS.has(m.k) || m.anchor || !(m.pts || []).length) return;
    const ys = m.pts.map(p => p[1]), xs = m.pts.map(p => p[0]), a = Math.min(...ys), b = Math.max(...ys), l = Math.min(...xs), e = Math.max(...xs), c = out.find(c => a <= c[1] + 40 && b >= c[0] - 40);
    if (c) { c[0] = Math.min(c[0], a); c[1] = Math.max(c[1], b); c[3] = Math.min(c[3], l); c[4] = Math.max(c[4], e); } else out.push([a, b, i, l, e]);
  });
  return out;
}
/** The points of a tick drawn at (x, y), under 3 units apart along the two bends of checkP: no line crosses it unseen. */
const tickPts = (x, y, s = 1.25) => [[[-9, -2], [-5, 2], [-2, 8], 7], [[-2, 8], [5, -8], [16, -16], 17]].flatMap(([a, b, c, n]) => Array.from({ length: n }, (_, i) => i / (n - 1)).map(t => [0, 1].map(i => (i ? y : x) + s * ((1 - t) ** 2 * a[i] + 2 * t * (1 - t) * b[i] + t * t * c[i]))));
/** Is the point within g of the line a, b to c, d? */
const nearSeg = (x, y, [a, b, c, d], g) => { const u = c - a, v = d - b, L = u * u + v * v, t = L ? Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / L)) : 0; return (x - a - t * u) ** 2 + (y - b - t * v) ** 2 < g * g; };
/** Is this stroke a line of a drawing (a wire, an axis, a fraction's bar)? Long, and not wound about like a joined-up word. */
const isLine = b => Math.max(b.w, b.h) > 45 && b.p.reduce((s, q, i) => s + (i ? Math.hypot(q[0] - b.p[i - 1][0], q[1] - b.p[i - 1][1]) : 0), 0) < 1.5 * Math.hypot(b.w, b.h);
/** Where a tick aimed at (x, y) is drawn: there, unless it would lie on a line of the person's ink (a highlighter doesn't count) or on
 *  a note (notes: their boxes). Then the nearest clear place within 40 units, right before left. On writing (short strokes, and
 *  joined-up words) it stays in its row, for by the row above or below it would be about that one; off a long line of a drawing or a note
 *  alone it may go up or down too, 20 at most. None clear: where it was aimed. On 30 Dec a tick on R_E ran across the resistor's lead, one by H(s) across the wire into it, one across the tutor's own note. */
export function tickSpot(x, y, own, notes = []) {
  const R = 40, V = 20, G = 5, x0 = x - 12 - R - G, x1 = x + 20 + R + G, y0 = y - 20 - V - G, y1 = y + 10 + V + G;
  const by = notes.filter(b => b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0), near = [];
  for (const b of own) if (b.p && !b.hl && b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0) { const line = isLine(b); for (let i = 0; i < b.p.length; i++) {
    const [a, c] = b.p[i ? i - 1 : 0], [d, e] = b.p[i];
    if (Math.min(a, d) < x1 && Math.max(a, d) > x0 && Math.min(c, e) < y1 && Math.max(c, e) > y0) near.push([a, c, d, e, line]);
  } }
  if (!near.length && !by.length) return [x, y];
  const T = tickPts(x, y);
  const hits = (dx, dy, g) => { const l = x + dx - 12 - g, r = x + dx + 20 + g, t = y + dy - 20 - g, u = y + dy + 10 + g;
    return n => (n[0] < r || n[2] < r) && (n[0] > l || n[2] > l) && (n[1] < u || n[3] < u) && (n[1] > t || n[3] > t) && T.some(q => nearSeg(q[0] + dx, q[1] + dy, n, g)); };
  const noted = (dx, dy, g) => by.some(b => T.some(q => q[0] + dx > b.x - g && q[0] + dx < b.x + b.w + g && q[1] + dy > b.y - g && q[1] + dy < b.y + b.h + g));
  const clear = (dx, dy, g) => !noted(dx, dy, g) && !near.some(hits(dx, dy, g));
  if (clear(0, 0, 2.4)) return [x, y];
  const v = near.filter(hits(0, 0, 2.4)).every(n => n[4]) ? V : 0;
  const to = []; for (let dx = -R; dx <= R; dx += 4) for (let dy = -v; dy <= v; dy += 4) if ((dx || dy) && Math.hypot(dx, dy) <= R && y + dy > 21 && x + dx > 12 && x + dx < W - 21) to.push([Math.hypot(dx < 0 ? dx * 1.4 : dx, dy * 2), dx, dy]);
  const c = to.sort((a, b) => a[0] - b[0]).find(([, dx, dy]) => clear(dx, dy, G));
  return c ? [x + c[1], y + c[2]] : [x, y];
}
/** Where the first thing a note's box b runs into ends, going down: notes already placed, or the person's strokes sent before it
 *  (a point of the stroke inside the box, not just its corners), or their pictures (anywhere on one). null: nothing there.
 *  pics false: pictures don't count (a mark's label stays by its mark, which may be on a picture). */
export function blocked(b, notes, ink, pics = true) {
  let low = null;
  for (const o of notes) if (hitBox(b, o)) low = Math.max(low ?? -Infinity, o.y + o.h);
  for (const st of ink) {
    if (st.pic && !pics) continue;
    if (!hitBox(b, st.b, 0)) continue;
    if (st.pic || st.p.some(q => q[0] > b.x - 2 && q[0] < b.x + b.w + 2 && q[1] > b.y - 2 && q[1] < b.y + b.h + 2)) low = Math.max(low ?? -Infinity, st.b.y + st.b.h);
  }
  return low;
}
/** How far a mark's words move to be clear of notes and of the person's writing: down to the first clear place; or, when that is
 *  more than about two lines lower, where they stand beside some other line and seem to be about it, along their own line to the first
 *  clear place on the right. A caret's words hang under the line already, so they go aside after half a line, and up level with it
 *  first (up). b: the words' box; n: their letter size. */
export function clearLabel(b, notes, ink, n, up = 0) {
  const low = (dx, dy, gap = 0) => blocked({ ...b, x: b.x + dx - gap, w: b.w + gap, y: b.y + dy }, notes, ink, false);
  // clear where it stands, but glued to the writing before it ("1wrong sign", 26 Dec): a little to the right
  if (low(0, 0) == null) { for (let dx = 0; dx <= 10 && b.x + dx + b.w <= W - 4; dx += 2) if (low(dx, 0, 8) == null) return { dx, dy: 0 }; return { dx: 0, dy: 0 }; }
  let dy = 0;
  for (let k = 0, l; k < 40 && (l = low(0, dy)) != null; k++) dy = l + 6 - b.y;
  if (dy <= n * (up ? .5 : 2)) {   // lower down it can be glued to a word there ("R_Ewrong terminal", 30 Dec): a little to the right again
    if (dy) for (let dx = 0; dx <= 10 && b.x + dx + b.w <= W - 4; dx += 2) if (low(dx, dy, 8) == null) return { dx, dy };
    return { dx: 0, dy };
  }
  for (const y of up ? [-up, 0] : [0]) for (let dx = 4; dx <= 260 && b.x + dx + b.w <= W - 4; dx += 4) if (low(dx, y, 8) == null) return { dx, dy: y };
  return { dx: 0, dy };
}
/** Where a node's name goes: right beside its dot, off the wires and parts that meet there. Only the nearest places are tried, for a
 *  name further off reads as another point's (a drain's "D" slid down beside the ground sign, 27 Dec). b: the name's box as first
 *  laid; at: the dot; lines: the layer's wires and parts, as [x1, y1, x2, y2]. */
export function nodeName(b, [x, y], notes, ink, lines) {
  const l = x - 8 - b.w, r = x + 8, up = y - 5 - b.h, dn = y + 5, mid = y - b.h / 2, c = x - b.w / 2;
  const on = (bx, by) => lines.some(q => segHits(q, { x: bx + 1, y: by + 1, w: b.w - 2, h: b.h - 2 }));
  let best = null;
  for (const [bx, by] of [[b.x, b.y], [r, up], [l, up], [c, up], [l, mid], [r, dn], [l, dn], [c, dn]]) {
    if (bx < 2 || bx + b.w > W - 4) continue;
    const hit = blocked({ ...b, x: bx, y: by }, notes, ink, false) != null, cost = (hit ? 2 : 0) + (on(bx, by) ? 1 : 0);
    if (!best || cost < best.cost) best = { cost, dx: bx - b.x, dy: by - b.y };
    if (!cost) break;
  }
  return best ? { dx: best.dx, dy: best.dy } : { dx: 0, dy: 0 };
}
/** Does the straight line q go through the box? */
const segHits = ([x1, y1, x2, y2], b) => {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x1, x2 - x1, b.x, b.x + b.w], [y1, y2 - y1, b.y, b.y + b.h]]) {
    if (!d) { if (p < lo || p > hi) return false; continue; }
    const a = (lo - p) / d, c = (hi - p) / d; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 <= t1;
};
/** Where a mark's words go when they would lie on the person's picture (a photo of their working): in the margin beside it, level
 *  with the mark, as a tutor writes beside a page and not across its lines; the mark itself stays on the picture. The side the mark
 *  is nearer to, wrapped to the room there and moved down to the first clear place; the other side when that saves a long way down;
 *  under the picture when it leaves no margin, unless that is so far off, or so near another picture, that nobody could tell which
 *  mark they belong to. b: the words' box as first laid; mark: the mark's box; y: the words' first baseline; n: their letter size;
 *  tail: where an arrow starts, for its words stand there. null: the words are on no picture, are only a short name, or have nowhere
 *  better: they stay by their mark. */
export function besidePic(b, mark, label, y, n, notes, ink, tail) {
  if (b.w <= n * 3) return null;   // a short name ("A", "node 2") stays beside the part it names: off in the margin nobody could tell which
  const pics = ink.filter(s => s.pic), hit = pics.filter(s => hitBox(b, s.b, 0)); if (!hit.length) return null;
  const [cx, cy] = tail || [mark.x + mark.w / 2, mark.y + mark.h / 2], on = s => cx >= s.b.x && cx <= s.b.x + s.b.w && cy >= s.b.y && cy <= s.b.y + s.b.h;
  const p = (pics.filter(on).at(-1) || hit.at(-1)).b, far = (tail ? cy : mark.y + mark.h) + 300, busy = notes.concat(mark), GAP = 10; let best = null;
  const put = (L, lw, lx, ly, cost, under) => {
    if (L.w > lw || L.lines.at(-1).endsWith("…")) return;
    const y0 = ly;
    for (let k = 0, low; k < 40 && (low = blocked({ x: lx, y: ly - L.top, w: L.w, h: L.h }, busy, ink)) != null; k++) ly = low + 6 + L.top;
    const top = ly - L.top, from = under ? p.y + p.h : cy;
    if (top + L.h > far || (!under && top > p.y + p.h)) return;   // beside, but below the photo's foot: under the next photo, not beside this one
    if (pics.some(({ b: q }) => q !== p && q.x < lx + L.w && q.x + q.w > lx && q.y < top && q.y + q.h > from)) return;   // past another photo: they would seem to be about that one
    cost += ly - y0;
    if (!best || cost < best.cost) best = { lw, lx, ly, cost };
  };
  const right = W - 4 - (p.x + p.w + GAP), left = p.x - GAP - 4;
  if (right >= n * 4) { const L = layNote(label, Math.min(right, 320), n, 8); put(L, right, p.x + p.w + GAP, y, Math.max(0, p.x + p.w - mark.x - mark.w) / 4); }
  if (left >= n * 4) { const L = layNote(label, Math.min(left, 320), n, 8); put(L, left, p.x - GAP - L.w, y, Math.max(0, mark.x - p.x) / 4); }
  const lw = Math.max(160, Math.min(320, p.w)), L = layNote(label, lw, n, 8), x = Math.max(p.x, Math.min(tail ? cx : mark.x, p.x + p.w - L.w));   // under this photo, not hanging out under the one next to it
  put(L, lw, Math.max(4, Math.min(x, W - 4 - L.w)), p.y + p.h + GAP + L.top, 200, true);
  return best && { lw: Math.min(best.lw, 320), lx: best.lx, ly: best.ly };
}
