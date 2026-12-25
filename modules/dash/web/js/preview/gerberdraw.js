// How a set of Gerbers is drawn in a chip's canvas (chipview.js, its recipe): the shapes come from gerber.py's index and packs. Two ways of
// looking: a side as the board comes from the factory (copper under the mask, the finish where the mask is open, print, holes), and the
// layers over each other in their own colours. A file rubs out as well as draws, so each layer is stamped into the stencil step by step and
// filled after that. Places are in um with y up, as in the files; the bottom side is seen mirrored, as the board is once it is turned over.
const VERT = `#version 300 es
layout(location=0) in ivec2 p; layout(location=1) in ivec2 t; uniform ivec2 o; uniform vec2 k; uniform vec2 c;
void main(){ gl_Position = vec4(vec2(p + t - o) * k + c, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision mediump float; uniform vec4 c4; out vec4 o; void main(){ o = c4; }`;

const BOARD = 1, COPPER = 2, OPEN = 4, LIT = 8, PRINT = 16, ALL = 255;
/** The board's own colours. finish: what the job file says the bare copper is covered with. */
export const LOOKS = { mask: "#14532F", over: "#1F7A45", bare: "#B79F6B", print: "#F4F5F2", gold: "#D9B65A", tin: "#C9CED3", copper: "#CC8250" };
export const finishOf = f => /hasl|hal\b|tin|silver|solder|level/i.test(f || "") ? "tin" : /osp|none|bare|copper/i.test(f || "") && !/gold|enig/i.test(f || "") ? "copper" : "gold";
const LIGHT = "#FFFFFF";
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);

/** data: gerber.py's index, each layer with a color and an alpha. mode(): "top" | "bottom" | "layers". lit(): null, or { net } or { part },
 *  what stands out while the rest steps back. → the recipe chipview.js mount() takes. */
export function gerberRecipe({ data, mode, lit = () => null, ground = "#001023" }) {
  let gl, prog, vao, quadIx, u = {}, unit, near = null;   // near: what was picked out last, with the buffers made for it
  const side = () => mode() === "bottom" ? "bottom" : "top", made = () => mode() !== "layers";
  const roleAt = (r, s) => data.layers.findIndex(l => l.role === r && (!s || l.side === s)), look = { ...LOOKS, finish: LOOKS[finishOf(data.job && data.job.Finish)] };

  function init(g, ix) {
    gl = g; quadIx = ix; near = null; prog = gl.createProgram();
    for (const [k, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) || "shader");
    for (const n of ["o", "k", "c", "c4"]) u[n] = gl.getUniformLocation(prog, n);
    vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.enableVertexAttribArray(0); gl.vertexAttribDivisor(1, 1);
    unit = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, unit); gl.bufferData(gl.ARRAY_BUFFER, new Int32Array([0, 0, 1, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
  }

  // ---- the layers' steps, in the order they are laid down: { cell, z, geo, runs: [{ cell, from, n }] }; a run is one shape at many places
  const steps = new Map();
  function stepsOf(S) {
    if (steps.has(S)) return steps.get(S);
    const root = S.d.cells[S.d.root].places, w = S.words[root.p]; if (!w) return null;
    const out = S.d.layers.map(() => []);
    for (let j = 0, o = root.o; j < root.n; j++, o += 13) {
      const cell = S.d.cells[w[o]], p = cell.places, f = p && S.words[p.p], runs = []; if (p && !f) return null;
      if (p) for (let i = 0, a = p.o; i < p.n; i++, a += 13) { const r = runs.at(-1); if (r && r.cell === f[a]) r.n++; else runs.push({ cell: f[a], from: a, i, n: 1 }); }
      const g = cell.geo[0] || (runs.length ? S.d.cells[runs[0].cell].geo[0] : null); if (g) out[g.l].push({ cell, z: g.z, geo: cell.geo, runs, p });
    }
    for (const l of out) l.sort((a, b) => a.z - b.z); steps.set(S, out); return out;
  }
  const none = () => { gl.disableVertexAttribArray(1); gl.vertexAttribI4i(1, 0, 0, 0, 0); };
  const corner = (b, o) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribIPointer(0, 2, gl.INT, 0, o * 4); };
  function step(S, s) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx); none();
    for (const g of s.geo) if (S.bufs[g.p] && g.nq) { corner(S.bufs[g.p], g.q); gl.drawElements(gl.TRIANGLES, g.nq * 6, gl.UNSIGNED_INT, 0); }
    if (!s.runs.length || !S.bufs[s.p.p]) return;
    gl.enableVertexAttribArray(1);
    for (const r of s.runs) for (const g of S.d.cells[r.cell].geo) if (S.bufs[g.p]) { corner(S.bufs[g.p], g.q); gl.bindBuffer(gl.ARRAY_BUFFER, S.bufs[s.p.p]); gl.vertexAttribIPointer(1, 2, gl.INT, 52, (r.from + 1) * 4); gl.drawElementsInstanced(gl.TRIANGLES, g.nq * 6, gl.UNSIGNED_INT, 0, r.n); }
  }

  // ---- one net or one part picked out: the pieces of each dark step that are its own
  const mine = (S, want) => { const at = want.net !== undefined ? 0 : 1, name = at ? want.part : want.net, on = new Set(); S.d.tags.forEach((t, i) => { if (t[at] === name && name) on.add(i); }); return on; };
  function pieces(S, s, tags) {
    const out = [];
    for (const g of s.geo) { const w = S.words[g.p], ix = []; for (let i = 0; i < g.ns; i++) if (tags.has(w[g.t + i])) for (let q = w[g.s + 2 * i], e = w[g.s + 2 * i + 2]; q < e; q++) ix.push(4 * q, 4 * q + 1, 4 * q + 2, 4 * q, 4 * q + 2, 4 * q + 3); if (ix.length) out.push({ g, ix }); }
    if (s.p) { const w = S.words[s.p.p]; for (const r of s.runs) { const at = []; for (let i = 0; i < r.n; i++) if (tags.has(w[s.p.t + r.i + i])) at.push(w[r.from + 13 * i + 1], w[r.from + 13 * i + 2]); if (at.length) out.push({ r, at }); } }
    return out;
  }
  function pickOut(S) {
    const want = lit(), id = want && JSON.stringify(want); if (near && near.id === id && near.S === S) return near;
    if (near) for (const b of near.bufs) gl.deleteBuffer(b);
    if (!want) return near = null;
    const tags = mine(S, want), bufs = [], buf = (kind, a) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, a, gl.STATIC_DRAW); bufs.push(b); return b; };
    near = { id, S, bufs, by: stepsOf(S).map(l => l.map(s => s.z % 2 ? null : pieces(S, s, tags).map(p => p.ix ? { g: p.g, n: p.ix.length, b: buf(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(p.ix)) } : { cell: p.r.cell, n: p.at.length / 2, b: buf(gl.ARRAY_BUFFER, new Int32Array(p.at)) }))) };
    return near;
  }
  function litStep(S, some) {
    for (const p of some) {
      if (p.g) { none(); corner(S.bufs[p.g.p], p.g.q); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.b); gl.drawElements(gl.TRIANGLES, p.n, gl.UNSIGNED_INT, 0); continue; }
      gl.enableVertexAttribArray(1); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx);
      for (const g of S.d.cells[p.cell].geo) if (S.bufs[g.p]) { corner(S.bufs[g.p], g.q); gl.bindBuffer(gl.ARRAY_BUFFER, p.b); gl.vertexAttribIPointer(1, 2, gl.INT, 0, 0); gl.drawElementsInstanced(gl.TRIANGLES, g.nq * 6, gl.UNSIGNED_INT, 0, p.n); }
    }
  }

  // ---- stamping and filling
  const only = bits => { gl.stencilMask(bits); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); };
  /** Sets bit where the layer has something; takes it away where the file rubs out. some: only the pieces picked out draw. */
  function stamp(S, l, bit, some = null) { if (l < 0) return; stepsOf(S)[l].forEach((s, i) => { const dark = !(s.z % 2); only(bit); gl.stencilFunc(gl.ALWAYS, dark ? bit : 0, ALL); some && dark ? litStep(S, some[l][i]) : step(S, s); }); }
  /** Everything a hole goes through is gone there. */
  function drill(S, bits = ALL) { S.d.layers.forEach((l, i) => { if (l.role === "drill") for (const s of stepsOf(S)[i]) { only(bits); gl.stencilFunc(gl.ALWAYS, 0, ALL); step(S, s); } }); }
  const wash = (c, a) => {
    const [r, g, b] = rgb(c); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.uniform4f(u.c4, r * a, g * a, b * a, a); none(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIx); corner(unit, 0);
    gl.uniform2i(u.o, 0, 0); gl.uniform2f(u.k, 2, 2); gl.uniform2f(u.c, -1, -1); gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, 0);
  };

  /** One layout in its stretch of the canvas. p: { x, w, clip }, on(layer index) → is it shown. */
  function draw({ S, v, W, H, dpr, p, on, height }) {
    if (!stepsOf(S)) return; const pic = pickOut(S), m = flip();
    gl.useProgram(prog); gl.bindVertexArray(vao); gl.enable(gl.STENCIL_TEST);
    const ox = Math.round(v.x / S.unit - S.shift[0] / S.unit), oy = Math.round(v.y / S.unit - S.shift[1] / S.unit), kx = 2 * v.k * S.unit / W, ky = 2 * v.k * S.unit / H, cx = 2 * (p.x + p.w / 2) / W - 1;
    const eye = () => { gl.uniform2i(u.o, ox, oy); gl.uniform2f(u.k, m * kx, ky); gl.uniform2f(u.c, cx + m * ((ox * S.unit + S.shift[0]) - v.x) * v.k * 2 / W, ((oy * S.unit + S.shift[1]) - v.y) * v.k * 2 / H); };
    gl.scissor(Math.round(p.clip[0] * dpr), 0, Math.round((p.clip[1] - p.clip[0]) * dpr), height);
    const fresh = () => { gl.stencilMask(ALL); gl.clear(gl.STENCIL_BUFFER_BIT); eye(); }, fill = (want, bits, c, a = 1) => { gl.stencilFunc(gl.EQUAL, want, bits); wash(c, a); };
    if (made()) {
      const s = side(), cu = roleAt("copper", s), mask = roleAt("mask", s);
      fresh(); stamp(S, roleAt("board"), BOARD); stamp(S, cu, COPPER); if (mask >= 0) stamp(S, mask, OPEN); stamp(S, roleAt("silk", s), PRINT); if (pic) { stamp(S, cu, LIT, pic.by); if (lit().part !== undefined) stamp(S, roleAt("silk", s), LIT, pic.by); } drill(S);
      const bare = mask < 0 ? 0 : OPEN;   // with no file for the mask there is none
      if (bare) { fill(BOARD, BOARD | COPPER | OPEN, look.mask); fill(BOARD | COPPER, BOARD | COPPER | OPEN, look.over); }
      fill(BOARD | bare, BOARD | COPPER | bare, look.bare); fill(BOARD | COPPER | bare, BOARD | COPPER | bare, look.finish);
      fill(BOARD | PRINT, BOARD | PRINT | bare, look.print);
      if (pic) { fill(BOARD, BOARD | LIT, ground, .62); fill(BOARD | LIT, BOARD | LIT, LIGHT, .34); }
      return gl.stencilMask(ALL);
    }
    let bit = 0; const each = (l, some, f) => { bit = bit ? bit << 1 : 1; if (bit > 128 || bit === 1) { bit = 1; fresh(); } else eye(); stamp(S, l, bit, some); f(bit); };
    S.d.layers.forEach((l, i) => { if (on(i) && l.role !== "board") each(i, null, b => fill(b, b, l.color, l.alpha ?? .8)); });
    if (!pic) return gl.stencilMask(ALL);
    gl.stencilMask(0); gl.stencilFunc(gl.ALWAYS, 0, 0); wash(ground, .66);
    S.d.layers.forEach((l, i) => { if (on(i) && l.role !== "board" && pic.by[i].some(x => x && x.length)) each(i, pic.by, b => { fill(b, b, l.color, 1); fill(b, b, LIGHT, .22); }); });
    gl.stencilMask(ALL);
  }

  // ---- what is under a point
  const inQuad = (w, o, x, y, t) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (let i = 0; i < 8; i += 2) { const a = w[o + i], b = w[o + i + 1]; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }
    if (x < x0 - t || x > x1 + t || y < y0 - t || y > y1 + t) return false;
    let pos = false, neg = false, far = Infinity;
    for (let i = 0; i < 8; i += 2) { const a = w[o + i], b = w[o + i + 1], c = w[o + (i + 2) % 8], d = w[o + (i + 3) % 8], z = (c - a) * (y - b) - (d - b) * (x - a); if (z > 0) pos = true; if (z < 0) neg = true; if (t) { const n = (c - a) ** 2 + (d - b) ** 2, f = n ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / n)) : 0; far = Math.min(far, Math.hypot(x - a - f * (c - a), y - b - f * (d - b))); } }
    return !(pos && neg) || far <= t;
  };
  const boxed = pts => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  /** The shapes of one step under (x, y) in the file's steps, or [] when it only grazes them. */
  function meets(S, s, x, y, t, l) {
    const out = [], um = pts => pts.map(([a, b]) => [a * S.unit + S.shift[0], b * S.unit + S.shift[1]]);
    const add = (pts, tag, kind, name = "") => { const poly = um(pts); out.push({ l, z: s.z, poly, box: boxed(poly), tag, kind, name }); };
    const outline = (w, g, i, q, dx = 0, dy = 0) => { const v0 = w[g.s + 2 * i + 1], v1 = w[g.s + 2 * i + 3], pts = []; if (v1 > v0) for (let j = v0; j < v1; j++) pts.push([w[g.v + 2 * j] + dx, w[g.v + 2 * j + 1] + dy]); else for (let j = 0; j < 8; j += 2) pts.push([w[q + j] + dx, w[q + j + 1] + dy]); return pts; };
    for (const g of s.geo) {
      const w = S.words[g.p]; let i = 0, had = -1;
      for (let q = 0, o = g.q; q < g.nq; q++, o += 8) { while (i < g.ns - 1 && q >= w[g.s + 2 * i + 2]) i++; if (had === i || !inQuad(w, o, x, y, t)) continue; had = i; add(outline(w, g, i, o), w[g.t + i], g.area ? "area" : "line"); }
    }
    for (const r of s.runs) {
      const c = S.d.cells[r.cell], g = c.geo[0], w = S.words[s.p.p], b = c.bbox; if (!g || !b) continue; const gw = S.words[g.p], [x0, y0, x1, y1] = b.map(v => v / S.unit);
      for (let i = 0, a = r.from; i < r.n; i++, a += 13) {
        const dx = x - w[a + 1], dy = y - w[a + 2]; if (dx < x0 - t || dx > x1 + t || dy < y0 - t || dy > y1 + t) continue;
        for (let q = 0, o = g.q; q < g.nq; q++, o += 8) if (inQuad(gw, o, dx, dy, t)) { add(outline(gw, g, 0, g.q, w[a + 1], w[a + 2]), w[s.p.t + r.i + i], c.cap ? "end" : "flash", c.name); break; }
      }
    }
    return out;
  }
  const size = e => (e.box[2] - e.box[0]) * (e.box[3] - e.box[1]), KIND = { flash: 0, end: 1, line: 1, area: 2 };
  function under(S, at, tol, on) {
    const all = stepsOf(S), x = (at[0] - S.shift[0]) / S.unit, y = (at[1] - S.shift[1]) / S.unit, t = tol / S.unit; if (!all) return { hits: [], cells: [] };
    const order = made() ? [...S.d.layers.keys()].filter(i => S.d.layers[i].role === "drill").concat([roleAt("silk", side()), roleAt("copper", side()), roleAt("mask", side())]) : [...S.d.layers.keys()].filter(i => on[i] && S.d.layers[i].role !== "board").reverse();
    const seek = t => order.filter(l => l >= 0).flatMap(l => {
      const st = all[l]; let found = [];
      for (let j = st.length - 1; j >= 0; j--) { const dark = !(st[j].z % 2), e = meets(S, st[j], x, y, dark ? t : 0, l); if (!dark) { if (e.length) break; } else found.push(...e); }
      const seen = new Set(found.filter(e => e.kind === "line").map(e => e.tag)); found = found.filter(e => e.kind !== "end" || !seen.has(e.tag) && seen.add(e.tag));   // a track's round end is the track
      return found.sort((a, b) => KIND[a.kind] - KIND[b.kind] || size(a) - size(b));
    });
    let hits = seek(0); if (!hits.length || made() && S.d.layers[hits[0].l].role === "mask") { const wide = seek(t); if (wide.length) hits = wide; }
    const whole = { name: "board", box: S.d.bbox };
    return { hits: hits.map(e => { const [net, part, pad, what] = S.d.tags[e.tag] || []; return { ...e, path: [whole], extra: { net, part, pad, what, shape: e.kind === "end" ? "line" : e.kind, form: e.name } }; }), cells: [] };
  }
  /** The outlines within t of a point that can be seen, for the ruler (snap.js), in the order each layer is laid down. least: leave out what is smaller. */
  function close(S, at, t, on, least) {
    const all = stepsOf(S), x = (at[0] - S.shift[0]) / S.unit, y = (at[1] - S.shift[1]) / S.unit; if (!all) return [];
    const edge = roleAt("board"), show = made() ? [edge, ...["copper", "mask", "silk"].map(r => roleAt(r, side())), ...S.d.layers.map((l, i) => l.role === "drill" ? i : -1)] : S.d.layers.map((l, i) => i === edge || on[i] && !(l.role === "edge" && edge >= 0) ? i : -1);
    return show.filter(l => l >= 0).flatMap(l => { const far = S.d.layers[l].role === "mask" && made() ? 4 : 0;   // a pad's own edge comes before the one of the opening round it
      return all[l].flatMap(s => meets(S, s, x, y, t / S.unit, l).filter(e => Math.max(e.box[2] - e.box[0], e.box[3] - e.box[1]) >= least).map(e => ({ l, poly: e.poly, clear: !!(s.z % 2), centre: s.z % 2 ? "" : { flash: "centre", end: "end" }[e.kind] || "", far }))); });
  }
  /** The box round everything a net or a part has, in um, on the layers given; null when it has nothing there. */
  function reach(S, want, on = () => true) {
    const all = stepsOf(S), tags = mine(S, want); let b = null; if (!all || !tags.size) return null; const grow = (x, y) => { b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y]; };
    all.forEach((l, i) => { if (!on(S.d.layers[i])) return; for (const s of l) if (!(s.z % 2)) for (const p of pieces(S, s, tags)) {
      if (p.ix) { const w = S.words[p.g.p]; for (const q of p.ix) grow(w[p.g.q + 2 * q], w[p.g.q + 2 * q + 1]); } else { const c = S.d.cells[p.r.cell].bbox.map(v => v / S.unit); for (let j = 0; j < p.at.length; j += 2) { grow(p.at[j] + c[0], p.at[j + 1] + c[1]); grow(p.at[j] + c[2], p.at[j + 1] + c[3]); } } } });
    return b && [b[0] * S.unit + S.shift[0], b[1] * S.unit + S.shift[1], b[2] * S.unit + S.shift[0], b[3] * S.unit + S.shift[1]];
  }
  const flip = () => mode() === "bottom" ? -1 : 1;
  return { role: "circuit board's files", none: "This browser can't draw the Gerbers: it has no WebGL 2, or it is switched off.", ground, mm: true, closest: 2, least: 3000, round: 4000, init, draw, under, close, reach, flip };
}
