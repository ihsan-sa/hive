// What differs between two versions of a board or a schematic, from their indexes (cad.py): a list of rows a person can read and click,
// not a pixel count. Plain functions with no page in them, so compare.js draws the answer and web/test/test_diff_kicad.mjs checks it.
// Things that aren't changes are kept out: a board moved whole on its page, a track split in two, a net only KiCad named.
// What a board has besides these rows is compared by its marks (cad.py's "rest") and named, so that nothing is ever called the same when it isn't.
import { drawnRows, edgeRows } from "./diff_shapes.js";

const um = x => Math.round(x * 1000), near = (a, b, d = .005) => Math.abs(a - b) <= d;
const AUTO = /^(Net-\(|unconnected-\(|N\$)/, auto = n => !n || AUTO.test(n), loose = n => !n || /^unconnected-\(/.test(n);
const union = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const grow = (b, x0, y0, x1 = x0, y1 = y0) => union(b, [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
const push = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v), bare = s => String(s || "").replace(/^[^:]*:/, "");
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

// ---------- The pads of one part, and what is set for the part alone ----------
const ROUND = new Set(["rect", "oval", "roundrect"]), other = l => l.replace(/\b([FB])\./g, (_, c) => (c === "F" ? "B" : "F") + ".");
/** Each pad as it is in its footprint, wherever the part sits: { name, at, size, turn, shape, hole, … }. flip: seen from the other side, as KiCad turns a part over. */
function padsOf(P, f, flip) {
  const a = -(f.at[2] || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), k = flip ? -1 : 1, near = (x, y) => { const u = x - f.at[0], v = y - f.at[1]; return [u * c + v * s, k * (v * c - u * s)]; };
  return f.pads.map(p => { const x = p[p.length - 1] && typeof p[p.length - 1] === "object" && !Array.isArray(p[p.length - 1]) ? p[p.length - 1] : {}, sq = near(p[3], p[4], .0005), set = (P.padsets || [])[p[12]] || "";
    return { name: String(p[0]), at: near2(near, p), size: [p[3], p[4]], turn: p[6] === "circle" || p[6] === "oval" && sq ? 0 : (((k * (p[5] - (f.at[2] || 0))) % 360) + 360) % (ROUND.has(p[6]) && !x.cut ? sq ? 90 : 180 : 360),
      shape: [p[6], p[6] === "roundrect" ? p[10] ?? .25 : 0, ...(x.cut ? [x.cut[0], ...[...x.cut[1]].sort()] : [])], drill: [p[8] || 0, p[11] || p[8] || 0], hole: x.hole ? near(...x.hole) : near2(near, p), set: flip ? other(set).split(" ").sort().join(" ") : set.split(" ").sort().join(" "), more: x.more || "", net: P.nets[p[7]] || "" }; });
}
const near2 = (to, p) => to(p[1], p[2]);
/** What differs in the pads: [{ k: "pads", pins, all, what, was, is }…], the pads with the same change together. netOf: the old net's name today. known: pins whose net is told already. */
function padDiffs(A, a, B, b, exact, netOf, known) {
  const flip = a.side !== b.side, pa = padsOf(A, a, false), pb = padsOf(B, b, flip), far = (p, q) => Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1]), { both, gone, come } = pair(pa, pb, p => p.name, far), by = new Map(), out = [];
  const say = (p, what, was, is) => { const k = JSON.stringify([what, was, is]); (by.get(k) || by.set(k, { k: "pads", pins: [], all: false, what, was, is }).get(k)).pins.push(p.name); }, times = new Map(); for (const p of pb) times.set(p.name, (times.get(p.name) || 0) + 1);
  for (const [p, q] of both) {
    if (!near(p.size[0], q.size[0], .0005) || !near(p.size[1], q.size[1], .0005)) say(q, "size", p.size, q.size);
    if (p.shape.join() !== q.shape.join()) say(q, "shape", p.shape, q.shape);
    if (!near(p.drill[0], q.drill[0], .0005) || !near(p.drill[1], q.drill[1], .0005)) say(q, "hole", p.drill, q.drill);
    if (far(p, q) > .01) say(q, "place", 0, +far(p, q).toFixed(2)); else if (Math.hypot(p.hole[0] - q.hole[0], p.hole[1] - q.hole[1]) > .01 && p.drill[0] && q.drill[0]) say(q, "holeplace", 0, +Math.hypot(p.hole[0] - q.hole[0], p.hole[1] - q.hole[1]).toFixed(2));
    if (turn(p.turn, q.turn) > .05 && p.shape[0] === q.shape[0]) say(q, "turn", 0, +turn(p.turn, q.turn).toFixed(1));
    if (p.set !== q.set && A.padsets && B.padsets) say(q, "layers", p.set, q.set);
    if (exact && p.more !== q.more) say(q, "more", "", "");
    if ((!p.name || times.get(p.name) > 1) && !known.has(p.name) && netOf(p.net) !== q.net && !(auto(p.net) && auto(q.net))) say(q, "net", p.net, q.net);
  }
  for (const d of by.values()) { d.all = d.pins.length === pb.length; out.push(d); }
  if (gone.length) out.push({ k: "pads", pins: gone.map(p => p.name), all: false, what: "gone", was: "", is: "" }); if (come.length) out.push({ k: "pads", pins: come.map(p => p.name), all: false, what: "new", was: "", is: "" });
  return out;
}
/** Clearances and the like set for one part, whether it is in the parts list and the placement file, and what its own footprint prints. */
function ownDiffs(a, b, exact) {
  const out = [], p = a.set || {}, q = b.set || {}, s = a.skip || [], t = b.skip || [];
  for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) if ((p[k] || "") !== (q[k] || "")) out.push({ k: "set", name: k, was: p[k] || "", is: q[k] || "" });
  for (const k of new Set([...s, ...t])) if (s.includes(k) !== t.includes(k)) out.push({ k: "skip", name: k, was: s.includes(k) ? "no" : "yes", is: t.includes(k) ? "no" : "yes" });
  if (exact && a.side === b.side) { const x = a.art || {}, y = b.art || {}, on = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(l => x[l] !== y[l]).sort(); if (on.length) out.push({ k: "art", on }); }
  return out;
}
/** Named settings that differ: [[name, was, is]…]. exact: both files are of one format, so a setting only one of them has was made there. */
const settings = (p, q, exact) => p && q ? [...new Set([...Object.keys(p), ...Object.keys(q)])].filter(k => String(p[k] ?? "") !== String(q[k] ?? "") && (exact || p[k] != null && q[k] != null) && !(+(p[k] ?? 0) === 0 && +(q[k] ?? 0) === 0 && (p[k] == null || q[k] == null))).map(k => [k, p[k] ?? "", q[k] ?? ""]) : [];

/** Two boards (old, new) -> { rows, shift, count, other, exact }. other: what else differs, by kind (cad.py's "rest"). exact: both files are of one format, so all of it could be compared. A row: { k, ref | net, was, is: boxes in the new board's mm, box: both, and what changed }.
 *  k: added | removed | changed | moved | renamed (parts), net (a net renamed), copper (a net's tracks and vias), pour, print (drawn or written on a layer), board. */
export function diffBoards(A, B) {
  const rows = [], add = r => { r.box = union(r.was || null, r.is || null); rows.push(r); }, exact = A.format === B.format;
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
  const N = matchNets(pins(A, alias), pins(B)), wired = pinsByPart(N.moved), now = n => N.to.get(n) || n;
  for (const b of come) add({ k: "added", ref: b.ref, val: b.val, fp: b.fp, side: b.side, was: null, is: b.box });
  for (const a of gone) add({ k: "removed", ref: a.ref, val: a.val, fp: a.fp, side: a.side, was: box(a.box), is: null });
  const seen = new Set();
  for (const [a, b] of both) {
    const [x, y] = at(a), far = Math.hypot(b.at[0] - x, b.at[1] - y), rot = turn(a.at[2] || 0, b.at[2] || 0), nets = seen.has(b.ref) ? [] : wired.get(b.ref) || []; seen.add(b.ref);
    const kept = bare(a.fp) === bare(b.fp), diffs = [...partDiffs(a, b), ...(kept ? padDiffs(A, a, B, b, exact, now, new Set(nets.map(n => n.pin))) : []), ...ownDiffs(a, b, exact && kept)];   // another footprint has other pads and print anyway
    const move = far > .005 || rot > .05 || a.side !== b.side ? { far: far > .005 ? far : 0, rot: rot > .05 ? rot : 0, side: a.side !== b.side ? b.side : "" } : null;
    if (diffs.length || nets.length) add({ k: "changed", ref: b.ref, val: b.val, diffs, nets, move, was: box(a.box), is: b.box });
    else if (move) add({ k: "moved", ref: b.ref, val: b.val, move, was: box(a.box), is: b.box });
  }
  for (const [a, b] of alias) if (wired.has(b)) { const r = rows.find(r => r.k === "renamed" && r.ref === b); if (r) r.nets = wired.get(b); }

  // Copper: the tracks and vias only one version has, by net. A track cut in two, or two joined, lies on the other version's copper and isn't one.
  const id = (P, i) => (P.layers[i] || {}).id || "";
  const segs = (P, dx, dy) => { const m = new Map(); for (const t of P.tracks) {
    let p = [t[0] + dx, t[1] + dy], q = [t[2] + dx, t[3] + dy]; if (um(p[0]) > um(q[0]) || um(p[0]) === um(q[0]) && um(p[1]) > um(q[1])) [p, q] = [q, p];
    m.set([id(P, t[5]), um(t[4]), um(p[0]), um(p[1]), um(q[0]), um(q[1]), t[7] ?? ""].join(), { p, q, w: t[4], l: id(P, t[5]), net: P.nets[t[6]] || "", open: t[7] ?? null }); } return m; };
  const drills = (P, dx, dy) => { const m = new Map(); for (const v of P.vias) { const on = v[5].map(i => id(P, i)).filter(Boolean), x = { p: [v[0] + dx, v[1] + dy], d: v[2], drill: v[3], on: on.join(" – "), more: exact ? v[6] || "" : "", net: P.nets[v[4]] || "" }; m.set([um(x.p[0]), um(x.p[1]), um(x.d), um(x.drill), x.on, x.more].join(), x); } return m; };
  const only = (m, o) => [...m].filter(([k]) => !o.has(k)).map(([, v]) => v), ta = segs(A, sx, sy), tb = segs(B, 0, 0), va = drills(A, sx, sy), vb = drills(B, 0, 0);
  const on = (x, y, t) => { const dx = t.q[0] - t.p[0], dy = t.q[1] - t.p[1], L = dx * dx + dy * dy, u = L ? Math.max(0, Math.min(1, ((x - t.p[0]) * dx + (y - t.p[1]) * dy) / L)) : 0; return Math.hypot(x - t.p[0] - u * dx, y - t.p[1] - u * dy) <= .002; };
  const ALONG = [0, .13, .37, .5, .63, .87, 1], step1 = (t, u) => [t.p[0] + u * (t.q[0] - t.p[0]), t.p[1] + u * (t.q[1] - t.p[1])], like = (t, o) => near(o.w, t.w, .0005) && o.open === t.open;
  const lies = (t, l, fits = like) => ALONG.every(u => { const [x, y] = step1(t, u); return l.some(o => o.l === t.l && fits(t, o) && on(x, y, o)); }), anyWidth = () => true;
  const net = new Map(), of = name => net.get(name) || net.set(name, { cut: [], laid: [], out: [], in: [], refit: [], renet: [] }).get(name);
  for (const t of only(ta, tb)) of(now(t.net)).cut.push(t); for (const t of only(tb, ta)) of(t.net).laid.push(t);
  const spot = v => um(v.p[0]) + "," + um(v.p[1]), here = new Map(); for (const v of only(vb, va)) push(here, spot(v), v);   // a via in the same place with another size, hole or layers is the same via
  for (const v of only(va, vb)) { const l = here.get(spot(v)), w = l && l.shift(); if (!w) of(now(v.net)).out.push(v); else { of(w.net).refit.push([v, w]); if (now(v.net) !== w.net) of(w.net).renet.push([v, w]); } }
  for (const l of here.values()) for (const v of l) of(v.net).in.push(v);
  for (const [m, o] of [[ta, tb], [va, vb]]) for (const [k, x] of m) { const y = o.get(k); if (y && now(x.net) !== y.net && !(auto(x.net) && auto(y.net))) of(y.net).renet.push([x, y]); }   // the same copper on another net
  const total = (P, as) => { const m = new Map(), g = n => m.get(n) || m.set(n, { mm: 0, vias: 0 }).get(n); for (const t of P.tracks) g(as(P.nets[t[6]] || "")).mm += Math.hypot(t[2] - t[0], t[3] - t[1]); for (const v of P.vias) g(as(P.nets[v[4]] || "")).vias++; return m; };
  const LA = total(A, now), LB = total(B, n => n), none = { mm: 0, vias: 0 }, pairs = l => [...new Map(l.filter(([a, b]) => a !== b).map(p => [p.join("|"), p])).values()];
  /** New tracks, or tracks that are gone, as a person counts them: what is joined end to end, through a via too, is one. Each has its box, layers (the longest part's first) and length, and the pads of its net it ends on. */
  const joined = (P, l, name, gone) => {
    if (!l.length || l.length > 400) return []; const up = l.map((_, i) => i), top = i => up[i] === i ? i : up[i] = top(up[i]), touch = (t, o) => t.l === o.l && (on(...t.p, o) || on(...t.q, o) || on(...o.p, t) || on(...o.q, t));
    for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) if (top(i) !== top(j) && touch(l[i], l[j])) up[top(i)] = top(j);
    const ends = new Map(); l.forEach((t, i) => { for (const p of [t.p, t.q]) push(ends, um(p[0]) + "," + um(p[1]), i); });
    for (const v of P.vias) { const e = ends.get(um(v[0] + (gone ? sx : 0)) + "," + um(v[1] + (gone ? sy : 0))); if (e) for (const i of e) if (top(i) !== top(e[0])) up[top(i)] = top(e[0]); }
    const pads = []; for (const f of P.fps) for (const p of f.pads) if (p[0] !== "" && (P.nets[p[7]] || "") === name) pads.push({ ref: f.ref, pin: p[0], x: p[1] + (gone ? sx : 0), y: p[2] + (gone ? sy : 0), r: Math.max(.01, Math.min(p[3], p[4]) / 2), on: (p[9] || []).map(i => id(P, i)) });
    const sets = new Map(); l.forEach((t, i) => push(sets, top(i), t));
    return [...sets.values()].map(ts => {
      const at = []; for (const t of ts) for (const [x, y] of [t.p, t.q]) { let best = null, d = Infinity; for (const p of pads) { const e = Math.hypot(p.x - x, p.y - y); if (e <= p.r && e < d && p.on.includes(t.l)) { best = p; d = e; } } if (best && !at.some(p => p.ref === best.ref && p.pin === best.pin)) at.push({ ref: best.ref, pin: best.pin }); }
      let b = null, mm = 0; const on = new Map(); for (const t of ts) { const n = Math.hypot(t.q[0] - t.p[0], t.q[1] - t.p[1]); b = grow(b, t.p[0], t.p[1], t.q[0], t.q[1]); mm += n; on.set(t.l, (on.get(t.l) || 0) + n); }
      return { gone, box: b, layers: [...on].sort((a, b) => b[1] - a[1]).map(([l]) => l), mm, at: at.sort((a, b) => (a.ref + " " + a.pin).localeCompare(b.ref + " " + b.pin, "en", { numeric: true })) };
    }).sort((a, b) => !a.at.length - !b.at.length || (a.at[0] ? a.at[0].ref + " " + a.at[0].pin : a.layers[0]).localeCompare(b.at[0] ? b.at[0].ref + " " + b.at[0].pin : b.layers[0], "en", { numeric: true }) || a.box[0] - b.box[0] || a.box[1] - b.box[1]);
  };
  for (const [name, c] of net) {
    let path = true, width = [], open = [], runs = [];
    if (c.cut.length * c.laid.length < 4e6) {
      path = c.cut.some(t => !lies(t, c.laid, anyWidth)) || c.laid.some(t => !lies(t, c.cut, anyWidth));   // or it lies where it lay, wider or with the mask open over it
      const cut = c.cut.filter(t => !lies(t, c.laid)), laid = c.laid.filter(t => !lies(t, c.cut)); 
      if (!path) for (const t of cut) for (const u of ALONG) { const [x, y] = step1(t, u), o = laid.find(o => o.l === t.l && on(x, y, o) && !like(t, o)); if (o && u > 0 && u < 1) { width.push([t.w, o.w]); open.push([t.open, o.open]); } }
      if (path) { const fresh = laid.filter(t => !lies(t, c.cut, anyWidth)), lost = cut.filter(t => !lies(t, c.laid, anyWidth)); runs = [...joined(B, fresh, name, false), ...joined(A, lost, [...N.to].find(([, n]) => n === name)?.[0] ?? name, true)]; }
      c.cut = cut; c.laid = laid;
    }
    if (!c.cut.length && !c.laid.length && !c.out.length && !c.in.length && !c.refit.length && !c.renet.length) continue;
    const bx = (ts, vs, k) => { let b = null; for (const t of ts) b = grow(b, t.p[0], t.p[1], t.q[0], t.q[1]); for (const v of vs) b = grow(b, v.p[0] - v.d / 2, v.p[1] - v.d / 2, v.p[0] + v.d / 2, v.p[1] + v.d / 2); for (const x of c.renet) if (x[k].q) b = grow(b, ...x[k].p, ...x[k].q); else b = grow(b, ...x[k].p); for (const x of c.refit) { const v = x[k]; b = grow(b, v.p[0] - v.d / 2, v.p[1] - v.d / 2, v.p[0] + v.d / 2, v.p[1] + v.d / 2); } return b; };
    const a = LA.get(name) || none, b = LB.get(name) || none, from = [...new Set(c.renet.map(([x]) => x.net))], fit = k => pairs(c.refit.map(([x, y]) => [x[k], y[k]]));
    // Only tracks drawn, or only tracks taken away, and their lengths are the whole difference: then the row says so. Otherwise it gives the net's length before and after.
    const how = c.renet.length || c.refit.length ? "" : !a.mm && !a.vias ? "new" : !b.mm && !b.vias ? "gone" : ""; if (how) runs = [];   // a net with nothing before, or nothing left, is one change
    const sum = runs.reduce((n, r) => n + (r.gone ? -r.mm : r.mm), 0), pure = !!runs.length && (!c.cut.length || !c.laid.length) && near(sum, b.mm - a.mm, .01);
    add({ k: "copper", net: name, runs, pure, how, mm: [a.mm, b.mm], vias: [a.vias, b.vias], cut: c.cut.length + c.out.length, laid: c.laid.length + c.in.length,
      path: path && !!(c.cut.length || c.laid.length) || !!(c.out.length || c.in.length), from, width: pairs(width), open: pairs(open), via: { size: fit("d"), hole: fit("drill"), layers: fit("on"), more: c.refit.some(([x, y]) => x.more !== y.more) },
      layers: [...new Set([...c.cut, ...c.laid, ...c.renet.map(([, y]) => y)].map(t => t.l).filter(Boolean))], was: bx(c.cut, c.out, 0), is: bx(c.laid, c.in, 1) });
  }
  // Poured areas and keep-outs: their outlines and the rules they are made by. The fill inside follows from everything else, so it isn't a change of its own.
  const zone = (P, dx, dy, as) => P.zones.map(z => { const pts = z.pts.map(([x, y]) => [x + dx, y + dy]);
    return { name: as(P.nets[z.net] || ""), was: P.nets[z.net] || "", title: z.name || "", rules: z.rules, on: z.layers.map(l => id(P, l)).join(", "), pts, sig: pts.map(p => um(p[0]) + "," + um(p[1])).sort().join(" ") }; });
  const bz = z => { let b = null; for (const [x, y] of z.pts) b = grow(b, x, y); return b; }, mz = z => { const b = bz(z); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }, dz = (a, b) => Math.hypot(mz(a)[0] - mz(b)[0], mz(a)[1] - mz(b)[1]);
  const keep = z => !!z.rules && z.rules.keepout != null, area = (a, b, how) => { const z = b || a, rules = a && b ? [...(a.title !== b.title ? [["name", a.title, b.title]] : []), ...settings(a.rules, b.rules, exact)] : [], moved = !!(a && b && a.sig !== b.sig), from = a && b && a.name !== b.name ? a.was : null;
    const named = !how && !moved && from == null && rules.length === 1 && rules[0][0] === "name";   // nothing but its name: a script that lays areas numbers them anew each time
    if (how || moved || rules.length || from != null) add({ k: named ? "named" : keep(z) ? "keep" : "pour", how, net: z.name, on: z.on, keep: keep(z), title: z.title, outline: moved, rules, from, was: a ? bz(a) : null, is: b ? bz(b) : null }); };
  let left = { gone: zone(A, sx, sy, now), come: zone(B, 0, 0, n => n) };
  for (const key of [z => [z.name, z.on, z.sig, keep(z), z.title].join("|"), z => [z.name, z.on, z.sig, keep(z)].join("|"), z => [z.on, z.sig, keep(z)].join("|"), z => [z.name, z.on, keep(z)].join("|")]) { const Z = pair(left.gone, left.come, key, dz); for (const [a, b] of Z.both) area(a, b, ""); left = Z; }
  for (const a of left.gone) area(a, null, "gone"); for (const b of left.come) area(null, b, "new");
  for (const r of drawnRows(A, B, shift, exact && !sx && !sy)) add(r);
  for (const [a, b] of N.renamed) add({ k: "net", net: b, from: a, was: null, is: null });
  // The board itself.
  const size = e => [e[2] - e[0], e[3] - e[1]], ea = size(A.edge), eb = size(B.edge), cu = P => P.layers.filter(l => /\.Cu$/.test(l.id)).length;
  if (!near(ea[0], eb[0], .01) || !near(ea[1], eb[1], .01)) add({ k: "board", what: "size", from: ea, to: eb, was: box(A.edge), is: B.edge });
  for (const r of edgeRows(A, B, shift, rows.some(r => r.what === "size"))) add(r);
  const all = more => add({ k: "board", was: box(A.edge), is: B.edge, ...more });
  if (cu(A) !== cu(B)) all({ what: "layers", from: cu(A), to: cu(B) });
  if (A.thick && B.thick && !near(A.thick, B.thick, .0005)) all({ what: "thick", from: A.thick, to: B.thick });
  if (A.stack && B.stack && (exact || A.stack.length && B.stack.length)) { const S = pair(A.stack, B.stack, l => l[0]), diffs = !A.stack.length || !B.stack.length ? [] : [...S.both.filter(([a, b]) => a[1] !== b[1]).map(([a, b]) => [a[0], a[1], b[1]]), ...S.gone.map(l => [l[0], l[1], ""]), ...S.come.map(l => [l[0], "", l[1]])];
    if (diffs.length || !A.stack.length !== !B.stack.length) all({ what: "stack", diffs, from: A.stack.length, to: B.stack.length }); }
  const set = settings(A.setup, B.setup, exact); if (set.length) all({ what: "setup", diffs: set });
  // The rest is compared by its marks. A part that came or went brings its own model and drawings with it, and a board moved on its page has every other drawing elsewhere.
  const p = A.rest || {}, q = B.rest || {}, parts = rows.some(r => r.k === "added" || r.k === "removed" || r.k === "moved" && r.move.side || r.k === "changed" && (r.move && r.move.side || r.diffs.some(d => d.k === "footprint")));
  const more = !exact ? [] : [...new Set([...Object.keys(p), ...Object.keys(q)])].filter(k => p[k] !== q[k] && !(parts && (k === "model" || k === "footprint")) && !(k === "drawing" && (sx || sy)) && !(k === "layers" && cu(A) !== cu(B))).sort();
  return { ...done(rows, shift), other: more, exact: exact && !!A.rest && !!B.rest };
}

/** Two schematics (old, new). A part's row also has `sheet`: the path of the sheet to show it on (the old one's, for a part that is gone). */
export function diffSheets(A, B) {
  const rows = [], add = r => { r.box = union(r.was || null, r.is || null); rows.push(r); };
  const lost = new Set([...A.sheets, ...B.sheets].filter(s => s.why).map(s => s.path));   // a sheet only one version could be read of would look all new, or all gone
  const flat = S => S.sheets.filter(s => !lost.has(s.path)).flatMap(sh => sh.syms.filter(y => !y.power).map(y => ({ ...y, sh, sheet: sh.path, sname: sh.name, key: y.ref + "/" + (y.unit || 1) })));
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

const ORDER = ["board", "sheet", "added", "removed", "changed", "renamed", "net", "copper", "pour", "keep", "print", "moved", "named"];
function done(rows, shift) {
  const name = r => (r.k === "named" && r.title) || r.ref || r.net || r.name || "";
  rows.sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k) || name(a).localeCompare(name(b), "en", { numeric: true }));
  const count = {}; for (const r of rows) count[r.k] = (count[r.k] || 0) + 1;
  return { rows, shift, count };
}
