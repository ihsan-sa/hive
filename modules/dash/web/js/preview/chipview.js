// A chip layout, drawn from the index and the packs chipfile.py makes: every cell's shapes stand once in the graphics memory and are drawn
// for all of its places in one go, so a tile of a hundred thousand shapes pans freely. Below it is WebGL 2, on black in both themes as layout
// tools have it; names, marks and changes are a second canvas over it. cad.js lends the element and owns the bars, the layer list and
// measuring. Places are in um with y up, as in the file; boxes are [x0, y0, x1, y1].
import { h, tr } from "../core/dom.js";
import { splitBar } from "./splitbar.js";
import { pinLayer } from "./plotview.js";
import { snap } from "./snap.js";

const DEL = "#FF5147", ADD = "#29C7F5", SAME = "#4A5F7B", MOD = "#F2A600", MARK = "#FFFFFF";
const ALPHA = { well: .16, imp: .2, dev: .55, cut: .92, metal: .5, fill: .22, mark: .18, plain: .45 };
const TINY = 2.5;      // px: a cell smaller than this is drawn as its box
const SLOP = 4;        // px a press may wander and still be a press

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
/** A layer's own colour, made light enough to be seen on black. */
export function lift(c) {
  let v = rgb(c); const y = .3 * v[0] + .59 * v[1] + .11 * v[2];
  if (y < .34) { const k = (.34 - y) / (1 - y); v = v.map(x => x + (1 - x) * k); }
  return "#" + v.map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}
/** A library cell without its library: gf180mcu_fd_sc_mcu7t5v0__inv_1 is inv_1. */
export const shortCell = n => { const i = n.lastIndexOf("__"); return i > 0 && i < n.length - 2 ? n.slice(i + 2) : n; };

const VERT = `#version 300 es
layout(location=0) in ivec2 p; layout(location=1) in vec4 m; layout(location=2) in vec2 t; uniform vec4 v;
void main(){ vec2 q = vec2(p); gl_Position = vec4((vec2(dot(m.xy, q), dot(m.zw, q)) + t) * v.xy + v.zw, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision mediump float; uniform vec4 c; out vec4 o; void main(){ o = c; }`;

function program(gl) {
  const p = gl.createProgram();
  for (const [k, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || "shader");
  return { p, v: gl.getUniformLocation(p, "v"), c: gl.getUniformLocation(p, "c") };
}

/** One layout: its packs, and which of its cells a view needs, where. */
function scene(d, load, changed) {
  const n = d.cells.length, boxes = d.cells.map(c => c.bbox && c.bbox.map(v => Math.round(v / d.unit))), S = { d, unit: d.unit, words: [], floats: [], bufs: [], inst: Array.from({ length: n }, () => []), used: [], tiny: d.layers.map(() => []), names: [], texts: new Map(), shift: [0, 0], boxes };
  for (const t of d.texts || []) { const l = S.texts.get(t[0]) || []; l.push(t); S.texts.set(t[0], l); }
  // The layers a cell shows, its children's among them: what its box is painted in while it is too small to draw.
  const has = new Array(n).fill(null);
  S.ready = Promise.all(d.packs.map((p, i) => Promise.resolve(load(p.f, d)).then(b => { S.words[i] = new Int32Array(b); S.floats[i] = new Float32Array(b); changed(S, i); })));
  const layersOf = i => {
    if (has[i]) return has[i];
    const c = d.cells[i], out = new Set((c.geo || []).map(g => g.l)); has[i] = [];
    if (c.places) { const w = S.words[c.places.p]; if (!w) { has[i] = null; return [...out]; } for (let k = 0, o = c.places.o; k < c.places.n; k++, o += 13) for (const l of layersOf(w[o])) out.add(l); }
    return has[i] = [...out].sort((a, b) => b - a);
  };
  /** Walks the cells in the view [x0..y1] (file steps), k px to a step: fills inst (a b c d x y per place, seen from the origin ox, oy), tiny and names. */
  S.walk = (x0, y0, x1, y1, k, ox, oy, on) => {
    for (const i of S.used) S.inst[i].length = 0;
    for (const t of S.tiny) t.length = 0;
    S.used.length = 0; S.names.length = 0;
    const speck = (i, a, b, c, e) => { let m = 0; for (const l of layersOf(i)) if (on[l]) { S.tiny[l].push(c - a, 0, 0, e - b, a - ox, b - oy); if (++m === 2) break; } };
    const go = (i, a, b, c, e, x, y, deep) => {
      const q = boxes[i]; if (!q) return;
      const l = x + Math.min(a * q[0], a * q[2]) + Math.min(b * q[1], b * q[3]), r = x + Math.max(a * q[0], a * q[2]) + Math.max(b * q[1], b * q[3]), t = y + Math.min(c * q[0], c * q[2]) + Math.min(e * q[1], e * q[3]), u = y + Math.max(c * q[0], c * q[2]) + Math.max(e * q[1], e * q[3]);
      if (r < x0 || l > x1 || u < y0 || t > y1) return;
      if (deep && Math.max(r - l, u - t) * k < TINY) return speck(i, l, t, r, u);
      const list = S.inst[i], cell = d.cells[i]; if (!list.length) S.used.push(i);
      list.push(a, b, c, e, x - ox, y - oy);
      if (deep && deep < 6 && (r - l) * k > 44 && (u - t) * k > 15) S.names.push([i, l, t, r, u, deep]);
      const p = cell.places, w = p && S.words[p.p]; if (!w) return;
      const f = S.floats[p.p];
      for (let j = 0, o = p.o; j < p.n; j++, o += 13) {
        const ch = w[o], px = w[o + 1], py = w[o + 2], nc = w[o + 3], nr = w[o + 4], A = f[o + 9], B = f[o + 10], C = f[o + 11], D = f[o + 12], a2 = a * A + b * C, b2 = a * B + b * D, c2 = c * A + e * C, e2 = c * B + e * D, X = x + a * px + b * py, Y = y + c * px + e * py;
        if (nc * nr === 1) { go(ch, a2, b2, c2, e2, X, Y, deep + 1); continue; }
        const v = boxes[ch]; if (!v) continue;
        // An array: only its columns and rows in the view, or its one box when its cells are specks.
        const cx = a * w[o + 5] + b * w[o + 6], cy = c * w[o + 5] + e * w[o + 6], rx = a * w[o + 7] + b * w[o + 8], ry = c * w[o + 7] + e * w[o + 8];
        const L = Math.min(a2 * v[0], a2 * v[2]) + Math.min(b2 * v[1], b2 * v[3]), R = Math.max(a2 * v[0], a2 * v[2]) + Math.max(b2 * v[1], b2 * v[3]), T = Math.min(c2 * v[0], c2 * v[2]) + Math.min(e2 * v[1], e2 * v[3]), U = Math.max(c2 * v[0], c2 * v[2]) + Math.max(e2 * v[1], e2 * v[3]);
        const sx = Math.min(0, (nc - 1) * cx) + Math.min(0, (nr - 1) * rx), ex = Math.max(0, (nc - 1) * cx) + Math.max(0, (nr - 1) * rx), sy = Math.min(0, (nc - 1) * cy) + Math.min(0, (nr - 1) * ry), ey = Math.max(0, (nc - 1) * cy) + Math.max(0, (nr - 1) * ry);
        if (X + R + ex < x0 || X + L + sx > x1 || Y + U + ey < y0 || Y + T + sy > y1) continue;
        if (Math.max(R - L, U - T) * k < TINY) { speck(ch, X + L + sx, Y + T + sy, X + R + ex, Y + U + ey); continue; }
        const span = (s, lo, hi, m) => { if (!s) return [0, m - 1]; const p1 = lo / s, p2 = hi / s; return [Math.max(0, Math.floor(Math.min(p1, p2))), Math.min(m - 1, Math.ceil(Math.max(p1, p2)))]; };
        const flat = Math.abs(cy) < .5 && Math.abs(rx) < .5, turned = Math.abs(cx) < .5 && Math.abs(ry) < .5;
        const [i0, i1] = flat ? span(cx, x0 - X - R, x1 - X - L, nc) : turned ? span(cy, y0 - Y - U, y1 - Y - T, nc) : [0, nc - 1], [j0, j1] = flat ? span(ry, y0 - Y - U, y1 - Y - T, nr) : turned ? span(rx, x0 - X - R, x1 - X - L, nr) : [0, nr - 1];
        for (let g = i0; g <= i1; g++) for (let q2 = j0; q2 <= j1; q2++) go(ch, a2, b2, c2, e2, X + g * cx + q2 * rx, Y + g * cy + q2 * ry, deep + 1);
      }
    };
    go(d.root, 1, 0, 0, 1, S.shift[0] / d.unit, S.shift[1] / d.unit, 0);
  };
  /** What lies under a point (um): shapes on the layers that are on, the uppermost first, and the cells round it from the outside in.
   *  least: leave out what is smaller than this, cells and shapes. */
  S.under = (at, tol, on, least = 0) => {
    const X = (at[0] - S.shift[0]) / d.unit, Y = (at[1] - S.shift[1]) / d.unit, tl = tol / d.unit, hits = []; let cells = [];
    const world = (m, x, y) => [(m[4] + m[0] * x + m[1] * y) * d.unit + S.shift[0], (m[5] + m[2] * x + m[3] * y) * d.unit + S.shift[1]];
    const boxed = pts => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
    const go = (i, m, path) => {
      const q = boxes[i], det = m[0] * m[3] - m[1] * m[2]; if (!q || !det) return;
      const dx = X - m[4], dy = Y - m[5], x = (m[3] * dx - m[1] * dy) / det, y = (m[0] * dy - m[2] * dx) / det, t = tl / Math.sqrt(Math.abs(det));
      if (x < q[0] - t || x > q[2] + t || y < q[1] - t || y > q[3] + t) return;
      const c = d.cells[i], here = [...path, { name: c.name, box: boxed([world(m, q[0], q[1]), world(m, q[2], q[1]), world(m, q[2], q[3]), world(m, q[0], q[3])]) }], own = here.at(-1).box; if (least && Math.max(own[2] - own[0], own[3] - own[1]) < least) return; if (here.length > cells.length && x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3]) cells = here;
      for (const g of c.geo || []) {
        const w = S.words[g.p]; if (!on[g.l] || !w) continue;
        for (let k = 0, o = g.q; k < g.nq; k++, o += 8) {
          const y0 = w[o + 1], y1 = w[o + 5]; if (y < y0 - t || y > y1 + t) continue;
          const f = y1 > y0 ? Math.max(0, Math.min(1, (y - y0) / (y1 - y0))) : 0; if (x < w[o] + (w[o + 6] - w[o]) * f - t || x > w[o + 2] + (w[o + 4] - w[o + 2]) * f + t) continue;
          let a = 0, b = g.ns - 1; while (a < b) { const mid = a + b + 1 >> 1; if (w[g.s + 2 * mid] <= k) a = mid; else b = mid - 1; }   // the shape this piece is of
          const v0 = w[g.s + 2 * a + 1], v1 = w[g.s + 2 * a + 3], pts = []; if (hits.some(e => e.g === g && e.a === a && e.m === m)) continue;
          if (v1 > v0) for (let j = v0; j < v1; j++) pts.push(world(m, w[g.v + 2 * j], w[g.v + 2 * j + 1])); else for (let j = 0; j < 8; j += 2) pts.push(world(m, w[o + j], w[o + j + 1]));
          const bb = boxed(pts); if (least && Math.max(bb[2] - bb[0], bb[3] - bb[1]) < least) continue; hits.push({ g, a, m, l: g.l, poly: pts, box: bb, size: (bb[2] - bb[0]) * (bb[3] - bb[1]), path: here });
        }
      }
      const p = c.places, w = p && S.words[p.p]; if (!w) return;
      const f = S.floats[p.p];
      for (let j = 0, o = p.o; j < p.n; j++, o += 13) {
        const e = [f[o + 9], f[o + 10], f[o + 11], f[o + 12]], mm = [m[0] * e[0] + m[1] * e[2], m[0] * e[1] + m[1] * e[3], m[2] * e[0] + m[3] * e[2], m[2] * e[1] + m[3] * e[3]], v = boxes[w[o]]; if (!v) continue;
        const nc = w[o + 3], nr = w[o + 4], cx = w[o + 5], cy = w[o + 6], rx = w[o + 7], ry = w[o + 8], det2 = cx * ry - cy * rx;
        let c0 = 0, c1 = nc - 1, r0 = 0, r1 = nr - 1;
        if (nc * nr > 1 && det2) {   // which column and row the point can be in: the cell's box laid back on the grid
          const us = [], vs = []; for (const [bx, by] of [[v[0], v[1]], [v[2], v[1]], [v[2], v[3]], [v[0], v[3]]]) { const ux = x - w[o + 1] - (e[0] * bx + e[1] * by), uy = y - w[o + 2] - (e[2] * bx + e[3] * by); us.push((ux * ry - uy * rx) / det2); vs.push((uy * cx - ux * cy) / det2); }
          c0 = Math.max(0, Math.floor(Math.min(...us) - .01)); c1 = Math.min(nc - 1, Math.ceil(Math.max(...us) + .01)); r0 = Math.max(0, Math.floor(Math.min(...vs) - .01)); r1 = Math.min(nr - 1, Math.ceil(Math.max(...vs) + .01));
        }
        for (let g = c0; g <= c1; g++) for (let r = r0; r <= r1; r++) { const px = w[o + 1] + g * cx + r * rx, py = w[o + 2] + g * cy + r * ry; go(w[o], [...mm, m[4] + m[0] * px + m[1] * py, m[5] + m[2] * px + m[3] * py], here); }
      }
    };
    go(d.root, [1, 0, 0, 1, 0, 0], []);
    hits.sort((a, b) => b.l - a.l || a.size - b.size); return { hits, cells };
  };
  /** Every place of the cells of these names, as boxes in um; at most `most`. */
  S.placesOf = (names, most = 400) => {
    const want = new Set(names), holds = new Map(), out = [], u = d.unit;
    const has2 = i => { if (holds.has(i)) return holds.get(i); const c = d.cells[i]; let y = want.has(c.name) || want.has(shortCell(c.name)); const w = c.places && S.words[c.places.p]; if (w) for (let k = 0, o = c.places.o; !y && k < c.places.n; k++, o += 13) y = has2(w[o]); holds.set(i, y); return y; };
    const go = (i, a, b, c, e, x, y) => {
      if (out.length >= most || !has2(i)) return;
      const q = boxes[i], cell = d.cells[i];
      if (q && (want.has(cell.name) || want.has(shortCell(cell.name)))) { const xs = [a * q[0], a * q[2]], ys = [c * q[0], c * q[2]], xt = [b * q[1], b * q[3]], yt = [e * q[1], e * q[3]]; out.push([(x + Math.min(...xs) + Math.min(...xt)) * u + S.shift[0], (y + Math.min(...ys) + Math.min(...yt)) * u + S.shift[1], (x + Math.max(...xs) + Math.max(...xt)) * u + S.shift[0], (y + Math.max(...ys) + Math.max(...yt)) * u + S.shift[1]]); return; }
      const p = cell.places, w = p && S.words[p.p]; if (!w) return; const f = S.floats[p.p];
      for (let j = 0, o = p.o; j < p.n; j++, o += 13) { const A = f[o + 9], B = f[o + 10], C = f[o + 11], D = f[o + 12]; if (!has2(w[o])) continue;
        for (let g = 0; g < w[o + 3] && out.length < most; g++) for (let r = 0; r < w[o + 4] && out.length < most; r++) { const px = w[o + 1] + g * w[o + 5] + r * w[o + 7], py = w[o + 2] + g * w[o + 6] + r * w[o + 8]; go(w[o], a * A + b * C, a * B + b * D, c * A + e * C, c * B + e * D, x + a * px + b * py, y + c * px + e * py); } }
    };
    go(d.root, 1, 0, 0, 1, 0, 0); return out;
  };
  return S;
}

/** data: chipfile.layout's answer. load(file, data) gives a pack's bytes (an ArrayBuffer, or a promise of one). onpick(hit, or null and
 *  where) after a press, onview(state) as the view moves, onpoint(place, or null) as a mouse moves over it, covered() → what hides the drawing [from the right, from the foot, from the top]. The rest is in the object it returns; `ready` settles when the packs are here.
 *  recipe: something other than a chip that is made of the same cells and packs, and draws and finds them its own way (gerberdraw.js). */
export function mount(el, { data, load, onpick, onview, onpoint, low, covered = () => [0, 0, 0], recipe = null } = {}) {
  const ground = recipe ? recipe.ground : "#000000", side = () => recipe && recipe.flip ? recipe.flip() : 1;   // side: -1 while the drawing is seen from behind, mirrored
  const cv = h("canvas", { class: "ev-gl", "aria-hidden": "true" }), top = h("canvas", { class: "ev-top", tabindex: "0", role: "application", "aria-roledescription": tr(recipe ? recipe.role : "chip layout"), "aria-label": `${data.name || data.top}. ${tr("Arrow keys move, plus and minus zoom, 0 shows all, Enter tells what is in the middle.")}` });
  for (const c of [cv, top]) c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  top.style.cssText += ";touch-action:none;cursor:grab;outline-offset:-2px";
  const box = h("div", { class: "ev-chip" }, cv, top); box.style.cssText = "position:absolute;inset:0;overflow:hidden;background:" + ground + ";color:#fff"; el.append(box);
  if (getComputedStyle(el).position === "static") el.style.position = "relative";
  const gl = cv.getContext("webgl2", { antialias: true, stencil: true, alpha: false, powerPreference: "high-performance" }), g2 = top.getContext("2d");
  if (!gl) { const p = h("p", { class: "ev-none", role: "status" }, recipe ? recipe.none : "This browser can't draw a chip: it has no WebGL 2, or it is switched off."); p.style.cssText = "position:absolute;inset:0;display:grid;place-items:center;margin:0;padding:24px;text-align:center"; box.append(p); }
  let W = 1, H = 1, dpr = 1, prog, quadIx, quadN = 0, unitBuf, instBuf, lost = false, dead = false, raf = 0, anim = 0, to = null;
  let v = { x: 0, y: 0, k: 1 }, fitted = true, mode = "", split = .5, marks = [], changes = [], sel = null, last = null, over = false;
  const drawn = [], A = () => drawn[1] || null, B = scene(data, load, arrived); drawn.push(B);
  let lays = [];   // the layers of both layouts, from the bottom up: { id, name, color, kind, n, on, at: [index in B, index in A] }

  function arrived(S, i) { if (dead) return; if (gl && !lost) upload(S, i); need(); }
  function upload(S, i) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, S.words[i], gl.STATIC_DRAW); S.bufs[i] = b;
    let most = 0; for (const c of S.d.cells) for (const g of c.geo || []) if (g.p === i && g.nq > most) most = g.nq;
    if (most > quadN) { const ix = new Uint32Array(most * 6); for (let q = 0; q < most; q++) ix.set([4 * q, 4 * q + 1, 4 * q + 2, 4 * q, 4 * q + 2, 4 * q + 3], 6 * q); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); quadN = most; }
  }
  function start() {
    prog = program(gl); quadN = 1; quadIx = gl.createBuffer(); gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    unitBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, unitBuf); gl.bufferData(gl.ARRAY_BUFFER, new Int32Array([0, 0, 1, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
    instBuf = gl.createBuffer(); for (const a of [0, 1, 2]) gl.enableVertexAttribArray(a); gl.vertexAttribDivisor(1, 1); gl.vertexAttribDivisor(2, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.STENCIL_TEST); gl.enable(gl.SCISSOR_TEST);
    for (const S of drawn) { S.places = null; S.words.forEach((w, i) => upload(S, i)); for (const c of S.d.cells) for (const g of c.geo || []) g.line = null; }
    recipe?.init(gl, quadIx);
  }
  cv.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true; }); cv.addEventListener("webglcontextrestored", () => { lost = false; start(); need(); });

  // ---- layers ----
  function join() {
    const was = new Map(lays.map(l => [l.id, l.on])), out = data.layers.map((l, i) => ({ ...l, at: [i, -1] }));
    A()?.d.layers.forEach((l, i) => {
      const o = out.find(o => o.id === l.id); if (o) { o.at[1] = i; o.n = Math.max(o.n, l.n); return; }
      const below = A().d.layers.slice(0, i).reverse().map(p => out.findIndex(o => o.id === p.id)).find(j => j >= 0); out.splice(below == null ? 0 : below + 1, 0, { ...l, at: [-1, i] });
    });
    lays = out.map(l => ({ ...l, color: lift(l.color), on: was.get(l.id) ?? !["imp", "mark"].includes(l.kind) }));
  }
  const onOf = k => { const S = drawn[k], on = S.d.layers.map(() => false); for (const l of lays) if (l.on && l.at[k] >= 0) on[l.at[k]] = true; return on; };

  // ---- places on the screen ----
  /** Where each layout is drawn: { S, k, x, w, clip: [from, to] }. The newer one is last. */
  const panes = () => !A() ? [{ k: 0, x: 0, w: W, clip: [0, W] }] : mode === "side" ? [{ k: 1, x: 0, w: W / 2, clip: [0, W / 2 - 1] }, { k: 0, x: W / 2, w: W / 2, clip: [W / 2 + 1, W] }] : mode === "slide" ? [{ k: 1, x: 0, w: W, clip: [0, W * split] }, { k: 0, x: 0, w: W, clip: [W * split, W] }] : [{ k: 0, x: 0, w: W, clip: [0, W] }];
  const paneAt = px => panes().find(p => px >= p.clip[0] && px <= p.clip[1]) || panes().at(-1);
  const project = (at, p = panes().at(-1)) => [p.x + p.w / 2 + side() * (at[0] - v.x) * v.k, H / 2 - (at[1] - v.y) * v.k];
  const unproject = (q, p = paneAt(q[0])) => [v.x + side() * (q[0] - p.x - p.w / 2) / v.k, v.y - (q[1] - H / 2) / v.k];
  const whole = () => { let b = data.bbox; if (A()) { const o = A().d.bbox, s = A().shift; b = [Math.min(b[0], o[0] + s[0]), Math.min(b[1], o[1] + s[1]), Math.max(b[2], o[2] + s[0]), Math.max(b[3], o[3] + s[1])]; } return b; };
  const around = (b, pad = .06) => { const w = panes().at(-1).w, k = Math.min(w / Math.max(1e-6, b[2] - b[0]), H / Math.max(1e-6, b[3] - b[1])) * (1 - 2 * pad); return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, k }; };
  /** The same in what an open drawer leaves free. */
  const clear = b => { const [r, d, t = 0] = covered(), w = panes().at(-1).w, n = around(b), k = n.k * Math.min((w - r) / w, (H - d - t) / H); return { k, x: n.x + side() * r / 2 / k, y: n.y + (t - d) / 2 / k }; };
  const bounds = () => { const f = around(whole()).k; return [f / 8, recipe ? Math.max(f * 4, recipe.closest) : Math.max(f * 4, 400 / Math.max(.001, data.unit * 100))]; };
  function put(n, tell = true) {
    const b = whole(), [k0, k1] = bounds(), k = Math.max(k0, Math.min(k1, n.k)), [r, d, t = 0] = covered(), m = side(); v = { k, x: Math.max(b[0] - (m < 0 ? r / 2 / k : 0), Math.min(b[2] + (m > 0 ? r / 2 / k : 0), n.x)), y: Math.max(b[1] - d / 2 / k, Math.min(b[3] + t / 2 / k, n.y)) };
    need(); if (tell) onview?.({ ...v });
  }
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
  const halt = () => { cancelAnimationFrame(anim); to = null; }, land = () => { const n = to; halt(); if (n) put(n); };   // land: be where a flight was going, before the size or the panes change
  function fly(n) {
    halt(); if (still()) return put(n); to = n;
    const a = { ...v }, t0 = performance.now(), step = t => { const f = Math.min(1, Math.max(0, (t - t0) / 220)), e = 1 - (1 - f) ** 3; put({ x: a.x + (n.x - a.x) * e, y: a.y + (n.y - a.y) * e, k: a.k * (n.k / a.k) ** e }); if (f < 1 && !dead) anim = requestAnimationFrame(step); else to = null; };
    anim = requestAnimationFrame(step);
  }
  const zoom = (k, at) => { halt(); fitted = false; const p = at ? paneAt(at[0]) : panes().at(-1), q = at || [p.x + p.w / 2, H / 2], u = unproject(q, p), [k0, k1] = bounds(), n = Math.max(k0, Math.min(k1, v.k * k)); put({ k: n, x: u[0] - side() * (q[0] - p.x - p.w / 2) / n, y: u[1] + (q[1] - H / 2) / n }); };
  const move = (dx, dy) => { halt(); fitted = false; put({ k: v.k, x: v.x - side() * dx / v.k, y: v.y + dy / v.k }); };

  // ---- drawing ----
  const need = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); };
  function resize() {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
    land(); W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [cv, top]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    if (fitted) v = clear(whole()); need();
  }
  /** What covers the drawing changed: one that shows the whole layout goes on doing so. */
  const settle = () => { if (fitted && W) fly(clear(whole())); else need(); };
  function set(S, x, w, clip) {
    const k = v.k * S.unit, ox = Math.round(v.x / S.unit), oy = Math.round(v.y / S.unit), hw = w / 2 / k, hh = H / 2 / k, mid = x + w / 2, x0 = v.x / S.unit + (clip[0] - mid) / k, x1 = v.x / S.unit + (clip[1] - mid) / k, y = v.y / S.unit;
    S.walk(x0, y - hh, x1, y + hh, k, ox, oy, onOf(drawn.indexOf(S)));
    // One buffer of places for the whole frame; each cell's stretch of it is S.from[cell].
    let n = 0; for (const i of S.used) n += S.inst[i].length; for (const t of S.tiny) n += t.length;
    const f = new Float32Array(n + 6); let o = 0; S.from = new Map(); S.by = S.d.layers.map(() => []);
    for (const i of S.used) { f.set(S.inst[i], o); S.from.set(i, o); o += S.inst[i].length; for (const g of S.d.cells[i].geo || []) if (S.bufs[g.p]) S.by[g.l].push([i, g]); }
    S.tinyFrom = S.tiny.map(t => { f.set(t, o); o += t.length; return o - t.length; }); S.full = o; f.set([2 * hw + 4, 0, 0, 2 * hh + 4, v.x / S.unit - hw - 2 - ox, y - hh - 2 - oy], o);   // the last one covers the view
    S.places ||= gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, S.places); gl.bufferData(gl.ARRAY_BUFFER, f, gl.STREAM_DRAW);
    S.v = [2 * k / W, 2 * k / H, (2 * mid / W - 1) + (ox * S.unit - v.x) * v.k * 2 / W, (oy * S.unit - v.y) * v.k * 2 / H];
    gl.uniform4fv(prog.v, S.v); gl.scissor(Math.round(clip[0] * dpr), 0, Math.round((clip[1] - clip[0]) * dpr), cv.height);
  }
  const at = (S, o) => { gl.bindBuffer(gl.ARRAY_BUFFER, S.places); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, o * 4); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 24, o * 4 + 16); };
  const from = (b, o) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribIPointer(0, 2, gl.INT, 0, o * 4); };
  const ink = (c, a) => { const [r, g, b] = rgb(c); gl.uniform4f(prog.c, r * a, g * a, b * a, a); };
  function fill(S, l) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx);
    for (const [i, g] of S.by[l]) { from(S.bufs[g.p], g.q); at(S, S.from.get(i)); gl.drawElementsInstanced(gl.TRIANGLES, g.nq * 6, gl.UNSIGNED_INT, 0, S.inst[i].length / 6); }
    if (S.tiny[l].length) { from(unitBuf, 0); at(S, S.tinyFrom[l]); gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0, S.tiny[l].length / 6); }
  }
  const flood = S => { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx); from(unitBuf, 0); at(S, S.full); gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0, 1); };
  function edges(S, l) {
    for (const [i, g] of S.by[l]) {
      if (!g.line) {   // made the first time it is wanted: the rectangles' edges, then the other outlines'
        const w = S.words[g.p], a = [], b = [];
        for (let s = 0; s < g.ns; s++) { const q = 4 * w[g.s + 2 * s], v0 = w[g.s + 2 * s + 1], v1 = w[g.s + 2 * s + 3]; if (v0 === v1) a.push(q, q + 1, q + 1, q + 2, q + 2, q + 3, q + 3, q); else for (let p = v0; p < v1; p++) b.push(p, p + 1 < v1 ? p + 1 : v0); }
        g.line = { b: gl.createBuffer(), n: a.length, m: b.length }; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.line.b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(a.concat(b)), gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.line.b); const n = S.inst[i].length / 6; at(S, S.from.get(i));
      if (g.line.n) { from(S.bufs[g.p], g.q); gl.drawElementsInstanced(gl.LINES, g.line.n, gl.UNSIGNED_INT, 0, n); }
      if (g.line.m) { from(S.bufs[g.p], g.v); gl.drawElementsInstanced(gl.LINES, g.line.m, gl.UNSIGNED_INT, 4 * g.line.n, n); }
    }
  }
  /** A layout in its layers' colours. The stencil lets a layer paint each point once, so shapes of one layer that overlap look like one. */
  function plain(S, k) {
    let ref = 0; const line = Math.max(0, Math.min(1, (v.k - 4) / 10));
    for (const l of lays) {
      if (!l.on || l.at[k] < 0) continue;
      if (++ref > 255) { gl.clear(gl.STENCIL_BUFFER_BIT); ref = 1; }
      gl.stencilFunc(gl.NOTEQUAL, ref, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); ink(l.color, ALPHA[l.kind] ?? .45); fill(S, l.at[k]);
      if (line && l.kind !== "cut") { gl.stencilFunc(gl.ALWAYS, ref, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); ink(l.color, line * (l.kind === "well" || l.kind === "mark" ? .5 : .95)); edges(S, l.at[k]); }
    }
  }
  /** Both at once: what they share in grey, then over it what only the older has in red and only the newer in blue. The stencil holds who covers a point. */
  function both() {
    for (const pass of [[[3, SAME, .75]], [[1, DEL, .85], [2, ADD, .85]]]) for (const l of lays) {
      if (!l.on || (pass[0][0] === 3 && l.at.includes(-1))) continue;
      gl.clear(gl.STENCIL_BUFFER_BIT); gl.colorMask(false, false, false, false); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      for (const [S, k, bit] of [[A(), 1, 1], [B, 0, 2]]) if (l.at[k] >= 0) { gl.uniform4fv(prog.v, S.v); gl.stencilMask(bit); gl.stencilFunc(gl.ALWAYS, bit, 255); fill(S, l.at[k]); }
      gl.stencilMask(255); gl.colorMask(true, true, true, true); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.uniform4fv(prog.v, B.v);
      for (const [want, c, a] of pass) { gl.stencilFunc(gl.EQUAL, want, 255); ink(c, a * (l.kind === "well" || l.kind === "fill" ? .4 : 1)); flood(B); }
    }
  }
  function draw() {
    raf = 0; if (dead || !gl || lost) return;
    gl.viewport(0, 0, cv.width, cv.height); gl.scissor(0, 0, cv.width, cv.height); gl.stencilMask(255); gl.clearColor(...rgb(ground), 1); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.useProgram(prog.p);
    const ps = panes();
    if (recipe) for (const p of ps) { const on = onOf(p.k); recipe.draw({ S: drawn[p.k], v, W, H, dpr, p, on: i => on[i], height: cv.height }); }
    else if (A() && mode === "over") { set(A(), 0, W, [0, W]); set(B, 0, W, [0, W]); both(); }
    else for (const p of ps) { set(drawn[p.k], p.x, p.w, p.clip); gl.clear(gl.STENCIL_BUFFER_BIT); plain(drawn[p.k], p.k); }
    paint(ps); pinned.place(q => { const p = ps.at(-1), at = project(q, p); return at[0] >= p.clip[0] && at[0] <= p.clip[1] && at[1] >= 0 && at[1] <= H ? at : null; });
  }
  function paint(ps) {
    const c = g2; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.textBaseline = "middle"; const font = getComputedStyle(el).getPropertyValue("--font") || "system-ui, sans-serif";
    for (const p of ps) {
      const S = drawn[p.k]; c.save(); c.beginPath(); c.rect(p.clip[0], 0, p.clip[1] - p.clip[0], H); c.clip();
      const framed = (q, p) => { const a = project([q[0], q[3]], p), b = project([q[2], q[1]], p); return [Math.min(a[0], b[0]), a[1], Math.max(a[0], b[0]), b[1]]; };
      const taken = [], free = (x, y, w, t) => !taken.some(o => x < o[0] + o[2] && x + w > o[0] && y < o[1] + o[3] && y + t > o[1]) && taken.push([x, y, w, t]);
      const say = (t, x, y, ink, size) => { c.font = `${size}px ${font}`; c.lineWidth = 3; c.lineJoin = "round"; c.strokeStyle = "rgba(0,0,0,.8)"; c.strokeText(t, x, y); c.fillStyle = ink; c.fillText(t, x, y); };
      // The labels in the file: pins and nets, where the layer they name is on.
      const lit = new Set(lays.filter(l => l.on).map(l => l.id.split("/")[0])); let n = 0; c.font = `11px ${font}`;
      for (const i of S.used) for (const t of S.texts.get(i) || []) {
        if (n > 90 || !lit.has(t[4].split("/")[0]) || (i !== S.d.root && v.k < 14)) continue;
        const l = S.inst[i]; for (let o = 0; o < l.length && n < 90; o += 6) { const u = t[2] / S.unit, w = t[3] / S.unit, q = project([(l[o] * u + l[o + 1] * w + l[o + 4] + Math.round(v.x / S.unit)) * S.unit, (l[o + 2] * u + l[o + 3] * w + l[o + 5] + Math.round(v.y / S.unit)) * S.unit], p), wide = c.measureText(t[1]).width, left = q[0] + 6 + wide > p.clip[1] && q[0] - 6 - wide > p.clip[0]; if (q[0] < p.clip[0] - 5 || q[0] > p.clip[1] || q[1] < 0 || q[1] > H || !free(left ? q[0] - wide - 12 : q[0] - 2, q[1] - 7, wide + 14, 14)) continue; c.fillStyle = "#fff"; c.fillRect(q[0] - 1, q[1] - 1, 2, 2); say(t[1], left ? q[0] - 4 - wide : q[0] + 4, q[1], "#fff", 11); n++; }
      }
      // The names of the cells that have room for one, the outer ones first.
      n = 0; for (const [i, x0, y0, x1, y1, deep] of S.names.sort((a, b) => a[5] - b[5] || (b[3] - b[1]) * (b[4] - b[2]) - (a[3] - a[1]) * (a[4] - a[2])).slice(0, 600)) {
        const a = project([x0 * S.unit, y1 * S.unit], p), b = project([x1 * S.unit, y0 * S.unit], p), name = shortCell(S.d.cells[i].name); c.font = `11px ${font}`; const wide = c.measureText(name).width, x = Math.max(a[0], p.clip[0]) + 4, y = Math.max(a[1], 0) + 9;
        if (x + wide > b[0] - 3 || y + 6 > b[1] || !free(x, y - 7, wide, 14)) continue;
        c.strokeStyle = "rgba(255,255,255,.28)"; c.lineWidth = 1; c.strokeRect(a[0] + .5, a[1] + .5, b[0] - a[0] - 1, b[1] - a[1] - 1); say(name, x, y, "rgba(255,255,255,.82)", 11); if (++n > 70) break;
      }
      const ring = (q, ink, w, pad = 0, dash) => { let [x0, y0, x1, y1] = framed(q, p); const g = Math.max(pad, (9 - (x1 - x0)) / 2), e = Math.max(pad, (9 - (y1 - y0)) / 2); x0 -= g; x1 += g; y0 -= e; y1 += e; if (x1 < p.clip[0] || x0 > p.clip[1] || y1 < 0 || y0 > H) return; c.setLineDash(dash || []); c.strokeStyle = "rgba(0,0,0,.65)"; c.lineWidth = w + 2; c.strokeRect(x0, y0, x1 - x0, y1 - y0); c.strokeStyle = ink; c.lineWidth = w; c.strokeRect(x0, y0, x1 - x0, y1 - y0); c.setLineDash([]); };
      // A frame round each change that would be missed otherwise; none while there are too many in view to tell apart.
      const small = mode === "over" ? 24 : 200, rings = []; for (const r of changes) if (r.boxes && (recipe || mode === "over" || r.kind === "mod" || (r.kind !== "add") === (p.k === 1))) for (const q of r.boxes) { const [x, y] = framed(q, p), w = (q[2] - q[0]) * v.k, t = (q[3] - q[1]) * v.k; if (Math.max(w, t) < small && x + w > p.clip[0] && x < p.clip[1] && y + t > 0 && y < H) rings.push([q, r.kind]); }
      if (rings.length <= 80) for (const [q, kind] of rings) ring(q, kind === "add" ? ADD : kind === "del" ? DEL : MOD, 1, 2, [4, 3]);
      for (const q of marks) ring(q, MARK, 2, 3);
      if (sel) { c.beginPath(); sel.poly.forEach((q, i) => { const [x, y] = project(q, p); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); c.strokeStyle = "#000"; c.lineWidth = 4; c.stroke(); c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke(); }
      c.restore();
    }
    // A length to read the size of things by.
    const step = [1, 2, 5].flatMap(a => [-3, -2, -1, 0, 1, 2, 3, 4].map(e => a * 10 ** e)).sort((a, b) => a - b), um = step.filter(s => s * v.k <= Math.min(120, W / 4)).at(-1) || step[0], wide = um * v.k, x = 12, y = H - 14 - (low ? low() : 0), t = um >= 1000 || recipe && recipe.mm ? um / 1000 + " mm" : um >= 1 ? um + " µm" : Math.round(um * 1000) + " nm";
    c.font = `11px ${font}`; for (const [w, k] of [[4, "rgba(0,0,0,.75)"], [1.5, "#fff"]]) { c.strokeStyle = k; c.lineWidth = w; c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x, y); c.lineTo(x + wide, y); c.lineTo(x + wide, y - 4); c.stroke(); }
    c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,.8)"; c.strokeText(t, x, y - 12); c.fillStyle = "#fff"; c.fillText(t, x, y - 12);
    if (over) { const [x0, y0] = [W / 2, H / 2]; c.strokeStyle = "rgba(255,255,255,.8)"; c.lineWidth = 1; c.beginPath(); c.moveTo(x0 - 9, y0); c.lineTo(x0 + 9, y0); c.moveTo(x0, y0 - 9); c.lineTo(x0, y0 + 9); c.stroke(); }
    bar.place(A() && mode === "slide" ? W * split : null, split);
    rule.style.display = A() && mode === "side" ? "block" : "none";
  }

  // ---- hands and keys ----
  function pick(q, nth = -1) {   // nth: this one of the shapes there, else the next one down each time the same place is pressed
    const p = paneAt(q[0]), S = drawn[p.k], u = unproject(q, p), r = (recipe ? recipe.under(S, u, 3 / v.k, onOf(p.k)) : S.under(u, 3 / v.k, onOf(p.k))), same = last && Math.hypot(last.q[0] - q[0], last.q[1] - q[1]) < SLOP && last.k === v.k;
    const i = nth >= 0 ? Math.max(0, Math.min(nth, r.hits.length - 1)) : same && r.hits.length ? (last.i + 1) % r.hits.length : 0, e = r.hits[i]; last = { q, i, k: v.k };   // pressed again in the same place: the shape below it
    if (!e && r.cells.length < 2) { sel = null; need(); onpick?.(null, u); return; }
    const path = e ? e.path : r.cells, c = path.at(-1), l = e && S.d.layers[e.l], inside = t => { const q = t; return e && q[0] >= e.box[0] && q[0] <= e.box[2] && q[1] >= e.box[1] && q[1] <= e.box[3]; };
    sel = e ? { poly: e.poly } : path.length > 1 ? { poly: [[c.box[0], c.box[1]], [c.box[2], c.box[1]], [c.box[2], c.box[3]], [c.box[0], c.box[3]]] } : null; need();
    const labels = l ? (S.texts.get(S.d.root) || []).filter(t => t[4].split("/")[0] === l.id.split("/")[0] && inside([t[2] + S.shift[0], t[3] + S.shift[1]])).map(t => t[1]) : [];
    onpick?.({ at: u, side: A() && p.k === 1 ? "before" : A() ? "after" : "", layer: l ? { id: l.id, name: l.name, color: lift(l.color) } : null, box: e ? e.box : c.box, poly: e ? e.poly : null, labels: [...new Set(labels)], cell: c.name, cells: path, of: r.hits.length, i, ...(e && e.extra) });
  }
  /** The place a ruler means when it is put here: the corner, centre or edge close by (snap.js), else null. from: its first point. Shift held: as it was put. */
  function snapped(u, from) {
    if (free) return null; const p = paneAt(project(u)[0]), S = drawn[p.k], on = onOf(p.k), px = 1 / v.k, reach = (finger ? 20 : 10) * px, wide = reach + 3 * px, least = 3 * px;
    return snap(u, { reach, px, from, shapes: recipe ? recipe.close(S, u, wide, on, least) : S.under(u, wide, on, least).hits });
  }
  const held = new Map(); let gone = 0, pinch = 0, free = false, finger = false, aimed = 0, spot = null;   // free, finger: what the last press or move was made with
  const by = e => { free = e.shiftKey; finger = e.pointerType === "touch"; };
  const point = q => { spot = q; aimed ||= requestAnimationFrame(() => { aimed = 0; if (!dead) onpoint(spot && unproject(spot)); }); };
  const here = e => { const r = top.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  top.addEventListener("pointerdown", e => { if (e.button > 1) return; if (!held.size) gone = 0; held.set(e.pointerId, here(e)); try { top.setPointerCapture(e.pointerId); } catch {} halt(); over = false; top.style.cursor = "grabbing"; if (held.size === 2) { const [a, b] = [...held.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); gone = 99; } });
  if (onpoint) { top.addEventListener("pointerleave", () => point(null)); top.addEventListener("pointerdown", () => point(null)); }
  top.addEventListener("pointermove", e => {
    const a = held.get(e.pointerId); if (!a) { if (onpoint && e.pointerType !== "touch") { by(e); point(here(e)); } return; } const q = here(e), dx = q[0] - a[0], dy = q[1] - a[1];
    if (held.size === 1) { gone += Math.hypot(dx, dy); if (gone < SLOP) return; held.set(e.pointerId, q); move(dx, dy); return; }
    held.set(e.pointerId, q); const [m, n] = [...held.values()], d = Math.hypot(m[0] - n[0], m[1] - n[1]); move(dx / 2, dy / 2); if (pinch > 8 && d > 8) zoom(d / pinch, [(m[0] + n[0]) / 2, (m[1] + n[1]) / 2]); pinch = d;
  });
  const up = e => { if (!held.delete(e.pointerId)) return; if (!held.size) { top.style.cursor = "grab"; if (e.type === "pointerup" && gone < SLOP) { by(e); pick(here(e)); } } };
  top.addEventListener("pointerup", up); top.addEventListener("pointercancel", up);
  top.addEventListener("wheel", e => { e.preventDefault(); const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1); zoom(Math.exp(-Math.max(-300, Math.min(300, d)) * (e.ctrlKey ? .01 : .0025)), here(e)); }, { passive: false });
  top.addEventListener("dblclick", e => { const q = here(e), p = paneAt(q[0]), u = unproject(q, p); fitted = false; fly({ x: u[0], y: u[1], k: Math.min(bounds()[1], v.k * 2.5) }); });
  top.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const s = e.shiftKey ? 200 : 60, k = { ArrowLeft: [s, 0], ArrowRight: [-s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
    if (k) { over = true; move(...k); } else if (e.key === "+" || e.key === "=") { over = true; zoom(1.4); } else if (e.key === "-" || e.key === "_") { over = true; zoom(1 / 1.4); } else if (e.key === "0") fit(); else if (e.key === "Enter") { over = true; const p = panes().at(-1); free = finger = false; pick([p.x + p.w / 2, H / 2]); } else if (e.key === "Escape" && (sel || marks.length)) { sel = null; marks = []; need(); onpick?.(null); } else return;
    e.preventDefault(); e.stopPropagation();
  });
  top.addEventListener("blur", () => { if (over) { over = false; need(); } });
  const bar = splitBar({ at: e => here(e)[0] / W, moved: k => { split = k; need(); } }), rule = h("div", { class: "ev-rule", "aria-hidden": "true" });
  rule.style.cssText = "position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;background:#5b6470;display:none;pointer-events:none"; box.append(rule, bar.node);
  const pinned = pinLayer(box, id => onpick?.({ pin: id }));

  // ---- what the page is given ----
  const fit = () => { fitted = true; fly(clear(whole())); };
  const grown = b => { const w = Math.max(b[2] - b[0], b[3] - b[1], recipe ? recipe.least : 1.5); const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, dx = Math.max((b[2] - b[0]) / 2, w * .3) * 1.8, dy = Math.max((b[3] - b[1]) / 2, w * .3) * 1.8; return [x - dx, y - dy, x + dx, y + dy]; };
  function show({ at: a, box: b, boxes: bs, ids } = {}) {
    marks = bs ? bs : b ? [b] : ids?.length ? B.placesOf(ids) : []; if (!marks.length && ids?.length && A()) marks = A().placesOf(ids); sel = null; fitted = false;
    if (marks.length) { const u = marks.reduce((m, q) => [Math.min(m[0], q[0]), Math.min(m[1], q[1]), Math.max(m[2], q[2]), Math.max(m[3], q[3])]); const near = clear(grown(u)), all = clear(whole()); fly(near.k < all.k ? all : near); return true; }   // never further off than Fit
    if (a) { marks = [[a[0], a[1], a[0], a[1]]]; const [r, d, t = 0] = covered(), e = recipe ? recipe.round : 12, k = Math.max(v.k, around([a[0] - e, a[1] - e, a[0] + e, a[1] + e]).k); fly({ x: a[0] + side() * r / 2 / k, y: a[1] + (t - d) / 2 / k, k }); return true; }
    need(); return false;
  }
  /** other: the older layout, or null to stop. rows: chipfile.diff's answer or its list of changes. */
  function compare(other, m = "over", rows = null) {
    land(); const old = A();
    if (!other || old?.d !== other) { if (old && gl) { for (const b of [...old.bufs, old.places]) if (b) gl.deleteBuffer(b); for (const c of old.d.cells) for (const g of c.geo || []) if (g.line) { gl.deleteBuffer(g.line.b); g.line = null; } } drawn.length = 1; if (other) drawn.push(scene(other, load, arrived)); }
    const was = mode === "side"; mode = other ? m : ""; if (!fitted && was !== (mode === "side")) v.k *= was ? 2 : .5;   // half the width each: the same stretch stays in view
    changes = (Array.isArray(rows) ? rows : rows?.changes) || []; if (A()) A().shift = rows?.shift || A().shift; sel = null; marks = []; join(); if (fitted) v = clear(whole()); need();
    return A() ? A().ready : Promise.resolve();
  }
  /** The recipe draws another side, or something else of the same: what was pressed is let go, and the same place stays in the middle. */
  let faced = side(); const again = () => { const m = side(); land(); if (m !== faced) { sel = null; last = null; if (fitted) v = clear(whole()); else v.x += (m - faced) * covered()[0] / 2 / v.k; faced = m; } need(); };
  const seen = typeof ResizeObserver === "function" ? new ResizeObserver(() => resize()) : null; seen?.observe(el);
  join(); if (gl) { start(); resize(); }
  return {
    ready: B.ready, fit, zoom, view: () => ({ ...v, whole: fitted }), setView: s => { const all = !!s && s.whole; if (!all && !(s && s.k > 0)) return; halt(); fitted = !!all; put(all ? clear(whole()) : { x: +s.x || 0, y: +s.y || 0, k: +s.k }, false); },
    layers: () => lays.map(({ id, name, color, on, kind, n }) => ({ id, name, color, on, kind, n })), setLayer(id, on) { const l = lays.find(l => l.id === id); if (l && l.on !== !!on) { l.on = !!on; need(); } },
    show, press: (a, nth) => pick(project(a), nth), pins: list => { pinned.set(list); need(); }, clear(own) { sel = null; last = null; if (!own) marks = []; need(); }, project: a => project(a), unproject: q => unproject(q), snap: snapped, compare, again, scene: B, resize, settle, names: () => data.cells.map(c => c.name),
    destroy() { dead = true; cancelAnimationFrame(raf); halt(); seen?.disconnect(); gl?.getExtension("WEBGL_lose_context")?.loseContext(); box.remove(); },
  };
}
