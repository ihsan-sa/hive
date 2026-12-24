// What differs between two versions of a board or a schematic, from their indexes (cad.py): a list of rows a person can read and click,
// not a pixel count. Plain functions with no page in them, so compare.js draws the answer and web/test/test_diff_kicad.mjs checks it.
// Things that aren't changes are kept out: a board moved whole on its page, a track split in two, a net only KiCad named.

const um = x => Math.round(x * 1000), near = (a, b, d = .005) => Math.abs(a - b) <= d;
const AUTO = /^(Net-\(|unconnected-\(|N\$)/, auto = n => !n || AUTO.test(n), loose = n => !n || /^unconnected-\(/.test(n);
const union = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const grow = (b, x0, y0, x1 = x0, y1 = y0) => union(b, [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
const turn = (a, b) => { const d = Math.abs((((b - a) % 360) + 360) % 360); return Math.min(d, 360 - d); };

/** Pairs two lists by a name that may repeat: the nth nearest of the same name go together. Returns { both: [[a, b]…], gone, come }. */
function pair(A, B, name, dist = () => 0) {
  const by = new Map(), both = [], gone = [];
  for (const b of B) (by.get(name(b)) || by.set(name(b), []).get(name(b))).push(b);
  for (const a of A) {
    const l = by.get(name(a)); if (!l || !l.length) { gone.push(a); continue; }
    let k = 0; if (l.length > 1) for (let i = 1; i < l.length; i++) if (dist(a, l[i]) < dist(a, l[k])) k = i;
    both.push([a, l.splice(k, 1)[0]]);
  }
  return { both, gone, come: [...by.values()].flat() };
}

/** Which old net is which new one, told by the pins they join, since a net can be renamed. pa, pb: Map "R1.2" -> net name.
 *  Returns { to: Map old -> new, renamed: [[old, new]…], moved: [[pin, old, new]…] } for the pins both versions have. */
export function matchNets(pa, pb) {
  const n = new Map(), size = new Map();
  for (const [p, a] of pa) { if (!pb.has(p) || loose(a)) continue; const b = pb.get(p); if (loose(b)) continue; const m = n.get(a) || n.set(a, new Map()).get(a); m.set(b, (m.get(b) || 0) + 1); size.set(b, (size.get(b) || 0) + 1); }
  const all = []; for (const [a, m] of n) for (const [b, k] of m) all.push([a, b, k, a === b ? 1 : 0]);
  all.sort((x, y) => y[3] - x[3] || y[2] - x[2] || (x[0] < y[0] ? -1 : 1));
  const to = new Map(), taken = new Set(); for (const [a, b] of all) if (!to.has(a) && !taken.has(b)) { to.set(a, b); taken.add(b); }
  const moved = [];
  for (const [p, a] of pa) { if (!pb.has(p)) continue; const b = pb.get(p); if (loose(a) && loose(b)) continue; if (loose(a) || loose(b) || to.get(a) !== b) moved.push([p, loose(a) ? "" : a, loose(b) ? "" : b]); }
  return { to, renamed: [...to].filter(([a, b]) => a !== b && !(auto(a) && auto(b))), moved };
}

// What is different about one part itself. shown: the two versions of its value, footprint and so on.
function partDiffs(a, b) {
  const out = [], short = s => String(s || "").replace(/^[^:]*:/, "");
  if (a.val !== b.val) out.push({ k: "value", was: a.val, is: b.val });
  if (a.fp !== b.fp) out.push({ k: "footprint", was: short(a.fp) === short(b.fp) ? a.fp : short(a.fp), is: short(a.fp) === short(b.fp) ? b.fp : short(b.fp) });
  if (!!a.dnp !== !!b.dnp) out.push({ k: "fitted", was: a.dnp ? "no" : "yes", is: b.dnp ? "no" : "yes" });
  const p = a.props || {}, r = b.props || {};
  for (const key of new Set([...Object.keys(p), ...Object.keys(r)])) if ((p[key] || "") !== (r[key] || "") && key !== "Description") out.push({ k: "prop", name: key, was: p[key] || "", is: r[key] || "" });
  return out;
}

// Pins that changed net, gathered under their part: [{ pin, was, is }…] by ref.
function pinsByPart(moved) {
  const m = new Map(); for (const [p, was, is] of moved) { const i = p.lastIndexOf("\u0000"), ref = p.slice(0, i); (m.get(ref) || m.set(ref, []).get(ref)).push({ pin: p.slice(i + 1), was, is }); }
  return m;
}
const pin = (ref, n) => ref + "\u0000" + n;

/** Two boards (old, new) -> { rows, shift, count }. A row: { k, ref | net, was, is: boxes in the new board's mm, box: both, and what changed }.
 *  k: added | removed | changed | moved | renamed (parts), net (a net renamed), copper (a net's tracks and vias), pour, board. */
export function diffBoards(A, B) {
  const rows = [], add = r => { r.box = union(r.was || null, r.is || null); rows.push(r); };
  // A board drawn at another place on its page: most parts share one step. The old one is laid over the new one before anything is compared.
  const d2 = (a, b) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]), P0 = pair(A.fps, B.fps, f => f.ref, d2);
  const step = new Map(); for (const [a, b] of P0.both) { const k = um(b.at[0] - a.at[0]) + "," + um(b.at[1] - a.at[1]); step.set(k, (step.get(k) || 0) + 1); }
  const top = [...step].sort((x, y) => y[1] - x[1])[0]; let shift = [0, 0];
  if (top && top[0] !== "0,0" && P0.both.length >= 5 && top[1] > P0.both.length * .6) shift = top[0].split(",").map(v => v / 1000);
  const [sx, sy] = shift, box = b => [b[0] + sx, b[1] + sy, b[2] + sx, b[3] + sy], at = a => [a.at[0] + sx, a.at[1] + sy];
  const { both, gone, come } = sx || sy ? pair(A.fps, B.fps, f => f.ref, (a, b) => Math.hypot(at(a)[0] - b.at[0], at(a)[1] - b.at[1])) : P0;

  // A part with a new name at the same place is one row, not one gone and one new.
  const alias = new Map();
  for (const a of [...gone]) {
    const j = come.findIndex(b => b.fp === a.fp && b.side === a.side && b.val === a.val && near(at(a)[0], b.at[0], .01) && near(at(a)[1], b.at[1], .01));
    if (j >= 0) { const b = come.splice(j, 1)[0]; gone.splice(gone.indexOf(a), 1); alias.set(a.ref, b.ref); add({ k: "renamed", ref: b.ref, from: a.ref, val: b.val, was: box(a.box), is: b.box }); }
  }
  const pins = (P, as) => { const m = new Map(); for (const f of P.fps) for (const p of f.pads) if (p[0] !== "") m.set(pin(as && as.get(f.ref) || f.ref, p[0]), P.nets[p[7]] || ""); return m; };
  const N = matchNets(pins(A, alias), pins(B)), wired = pinsByPart(N.moved);
  for (const b of come) add({ k: "added", ref: b.ref, val: b.val, fp: b.fp, side: b.side, was: null, is: b.box });
  for (const a of gone) add({ k: "removed", ref: a.ref, val: a.val, fp: a.fp, side: a.side, was: box(a.box), is: null });
  const seen = new Set();
  for (const [a, b] of both) {
    const [x, y] = at(a), far = Math.hypot(b.at[0] - x, b.at[1] - y), rot = turn(a.at[2] || 0, b.at[2] || 0), diffs = partDiffs(a, b), nets = seen.has(b.ref) ? [] : wired.get(b.ref) || []; seen.add(b.ref);
    const move = far > .005 || rot > .05 || a.side !== b.side ? { far: far > .005 ? far : 0, rot: rot > .05 ? rot : 0, side: a.side !== b.side ? b.side : "" } : null;
    if (diffs.length || nets.length) add({ k: "changed", ref: b.ref, val: b.val, diffs, nets, move, was: box(a.box), is: b.box });
    else if (move) add({ k: "moved", ref: b.ref, val: b.val, move, was: box(a.box), is: b.box });
  }
  for (const [a, b] of alias) if (wired.has(b)) { const r = rows.find(r => r.k === "renamed" && r.ref === b); if (r) r.nets = wired.get(b); }

  // Copper: the tracks and vias only one version has, by net. A track cut in two, or two joined, lies on the other version's copper and isn't one.
  const id = (P, i) => (P.layers[i] || {}).id || "";
  const segs = (P, dx, dy) => { const m = new Map(); for (const t of P.tracks) {
    let p = [t[0] + dx, t[1] + dy], q = [t[2] + dx, t[3] + dy]; if (um(p[0]) > um(q[0]) || um(p[0]) === um(q[0]) && um(p[1]) > um(q[1])) [p, q] = [q, p];
    m.set([id(P, t[5]), um(t[4]), um(p[0]), um(p[1]), um(q[0]), um(q[1])].join(), { p, q, w: t[4], l: id(P, t[5]), net: P.nets[t[6]] || "" }); } return m; };
  const drills = (P, dx, dy) => { const m = new Map(); for (const v of P.vias) m.set([um(v[0] + dx), um(v[1] + dy), um(v[2]), um(v[3])].join(), { p: [v[0] + dx, v[1] + dy], d: v[2], net: P.nets[v[4]] || "" }); return m; };
  const only = (m, o) => [...m].filter(([k]) => !o.has(k)).map(([, v]) => v), ta = segs(A, sx, sy), tb = segs(B, 0, 0), va = drills(A, sx, sy), vb = drills(B, 0, 0);
  const on = (x, y, t) => { const dx = t.q[0] - t.p[0], dy = t.q[1] - t.p[1], L = dx * dx + dy * dy, u = L ? Math.max(0, Math.min(1, ((x - t.p[0]) * dx + (y - t.p[1]) * dy) / L)) : 0; return Math.hypot(x - t.p[0] - u * dx, y - t.p[1] - u * dy) <= .002; };
  const lies = (t, l) => [0, .13, .37, .5, .63, .87, 1].every(u => { const x = t.p[0] + u * (t.q[0] - t.p[0]), y = t.p[1] + u * (t.q[1] - t.p[1]); return l.some(o => o.l === t.l && near(o.w, t.w, .0005) && on(x, y, o)); });
  const net = new Map(), of = (name) => net.get(name) || net.set(name, { cut: [], laid: [], out: [], in: [] }).get(name), now = n => N.to.get(n) || n;
  for (const t of only(ta, tb)) of(now(t.net)).cut.push(t); for (const t of only(tb, ta)) of(t.net).laid.push(t);
  for (const v of only(va, vb)) of(now(v.net)).out.push(v); for (const v of only(vb, va)) of(v.net).in.push(v);
  const total = (P, as) => { const m = new Map(), g = n => m.get(n) || m.set(n, { mm: 0, vias: 0 }).get(n); for (const t of P.tracks) g(as(P.nets[t[6]] || "")).mm += Math.hypot(t[2] - t[0], t[3] - t[1]); for (const v of P.vias) g(as(P.nets[v[4]] || "")).vias++; return m; };
  const LA = total(A, now), LB = total(B, n => n), none = { mm: 0, vias: 0 };
  for (const [name, c] of net) {
    if (c.cut.length * c.laid.length < 4e6) { const cut = c.cut.filter(t => !lies(t, c.laid)), laid = c.laid.filter(t => !lies(t, c.cut)); c.cut = cut; c.laid = laid; }
    if (!c.cut.length && !c.laid.length && !c.out.length && !c.in.length) continue;
    const bx = (ts, vs) => { let b = null; for (const t of ts) b = grow(b, t.p[0], t.p[1], t.q[0], t.q[1]); for (const v of vs) b = grow(b, v.p[0] - v.d / 2, v.p[1] - v.d / 2, v.p[0] + v.d / 2, v.p[1] + v.d / 2); return b; };
    const a = LA.get(name) || none, b = LB.get(name) || none;
    add({ k: "copper", net: name, how: !a.mm && !a.vias ? "new" : !b.mm && !b.vias ? "gone" : "", mm: [a.mm, b.mm], vias: [a.vias, b.vias], cut: c.cut.length + c.out.length, laid: c.laid.length + c.in.length, layers: [...new Set([...c.cut, ...c.laid].map(t => t.l))], was: bx(c.cut, c.out), is: bx(c.laid, c.in) });
  }
  // Poured areas: their outlines. The fill inside follows from everything else, so it isn't a change of its own.
  const zone = (P, dx, dy, as) => P.zones.map(z => { const pts = z.pts.map(([x, y]) => [x + dx, y + dy]);
    return { name: as(P.nets[z.net] || ""), on: z.layers.map(l => id(P, l)).join(", "), pts, sig: pts.map(p => um(p[0]) + "," + um(p[1])).sort().join(" ") }; });
  const bz = z => { let b = null; for (const [x, y] of z.pts) b = grow(b, x, y); return b; };
  const za = zone(A, sx, sy, now), zb = zone(B, 0, 0, n => n), Z = pair(za, zb, z => z.name + "|" + z.on, (a, b) => a.sig === b.sig ? 0 : 1);
  for (const [a, b] of Z.both) if (a.sig !== b.sig) add({ k: "pour", how: "", net: b.name, on: b.on, was: bz(a), is: bz(b) });
  for (const a of Z.gone) add({ k: "pour", how: "gone", net: a.name, on: a.on, was: bz(a), is: null }); for (const b of Z.come) add({ k: "pour", how: "new", net: b.name, on: b.on, was: null, is: bz(b) });
  for (const [a, b] of N.renamed) add({ k: "net", net: b, from: a, was: null, is: null });
  // The board itself.
  const size = e => [e[2] - e[0], e[3] - e[1]], ea = size(A.edge), eb = size(B.edge), cu = P => P.layers.filter(l => /\.Cu$/.test(l.id)).length;
  if (!near(ea[0], eb[0], .01) || !near(ea[1], eb[1], .01)) add({ k: "board", what: "size", from: ea, to: eb, was: box(A.edge), is: B.edge });
  if (cu(A) !== cu(B)) add({ k: "board", what: "layers", from: cu(A), to: cu(B), was: null, is: B.edge });
  return done(rows, shift);
}

/** Two schematics (old, new). A part's row also has `sheet`: the path of the sheet to show it on (the old one's, for a part that is gone). */
export function diffSheets(A, B) {
  const rows = [], add = r => { r.box = union(r.was || null, r.is || null); rows.push(r); };
  const flat = S => S.sheets.flatMap(sh => sh.syms.filter(y => !y.power).map(y => ({ ...y, sh, sheet: sh.path, sname: sh.name, key: y.ref + "/" + (y.unit || 1) })));
  const a0 = flat(A), b0 = flat(B), d2 = (a, b) => (a.sheet === b.sheet ? 0 : 1e4) + Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]), { both, gone, come } = pair(a0, b0, y => y.key, d2);
  const alias = new Map();
  for (const a of [...gone]) {
    const j = come.findIndex(b => b.lib === a.lib && b.val === a.val && b.sheet === a.sheet && near(a.at[0], b.at[0], .01) && near(a.at[1], b.at[1], .01));
    if (j >= 0) { const b = come.splice(j, 1)[0]; gone.splice(gone.indexOf(a), 1); alias.set(a.ref, b.ref); add({ k: "renamed", ref: b.ref, from: a.ref, val: b.val, sheet: b.sheet, on: b.sname, was: a.box, is: b.box }); }
  }
  const pins = (l, as) => { const m = new Map(); for (const y of l) for (const p of y.pins) m.set(pin(as && as.get(y.ref) || y.ref, p[0]), y.sh.gnet[p[6]] || p[7] || ""); return m; };
  const N = matchNets(pins(a0, alias), pins(b0)), wired = pinsByPart(N.moved);
  const S = pair(A.sheets, B.sheets, s => s.path);
  for (const s of S.come) add({ k: "sheet", how: "new", name: s.name, sheet: s.path, was: null, is: null }); for (const s of S.gone) add({ k: "sheet", how: "gone", name: s.name, sheet: s.path, old: true, was: null, is: null });
  const units = new Set();
  for (const b of come) add({ k: "added", ref: b.ref, val: b.val, sheet: b.sheet, on: b.sname, was: null, is: b.box });
  for (const a of gone) add({ k: "removed", ref: a.ref, val: a.val, sheet: a.sheet, on: a.sname, old: true, was: a.box, is: null });
  for (const [a, b] of both) {   // a part of several units: its value and the like are said once
    const first = !units.has(b.ref); units.add(b.ref); const has = new Set(b.pins.map(p => String(p[0])));
    const diffs = first ? partDiffs(a, b) : [], nets = (wired.get(b.ref) || []).filter(n => has.has(n.pin)), over = a.sheet !== b.sheet;
    if (diffs.length || nets.length || over) add({ k: "changed", ref: b.ref, val: b.val, diffs, nets, over: over ? [a.sname, b.sname] : null, sheet: b.sheet, on: b.sname, was: over ? null : a.box, is: b.box });
    else if (!near(a.at[0], b.at[0], .01) || !near(a.at[1], b.at[1], .01) || turn(a.at[2] || 0, b.at[2] || 0) > .05) add({ k: "moved", ref: b.ref, val: b.val, move: { far: 0, rot: 0, side: "" }, sheet: b.sheet, on: b.sname, was: a.box, is: b.box });
  }
  for (const [a, b] of N.renamed) add({ k: "net", net: b, from: a, was: null, is: null });
  return done(rows, [0, 0]);
}

const ORDER = ["board", "sheet", "added", "removed", "changed", "renamed", "net", "copper", "pour", "moved"];
function done(rows, shift) {
  const name = r => r.ref || r.net || r.name || "";
  rows.sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k) || name(a).localeCompare(name(b), "en", { numeric: true }));
  const count = {}; for (const r of rows) count[r.k] = (count[r.k] || 0) + 1;
  return { rows, shift, count };
}
