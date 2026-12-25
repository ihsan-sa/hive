// The parts of a board that are compared as shapes: its edge with the cut-outs in it, and what is drawn or written on its layers.
// diff_kicad.js puts the rows into its list. Plain functions, all in mm; web/test/test_diff_kicad.mjs checks them.

const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], apart = (a, b) => { const p = mid(a), q = mid(b); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
const wide = b => [b[2] - b[0], b[3] - b[1]], area = b => (b[2] - b[0]) * (b[3] - b[1]), join = (a, b) => !a ? [...b] : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const meet = (a, b, d) => a[0] <= b[2] + d && b[0] <= a[2] + d && a[1] <= b[3] + d && b[1] <= a[3] + d, alikeBox = (a, b, d) => a.every((v, i) => Math.abs(v - b[i]) <= d);

/** Things with a box, gathered where the boxes touch: [[thing…]…]. */
function heaps(l, gap) {
  const up = l.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, by = l.map((_, i) => i).sort((a, b) => l[a].box[0] - l[b].box[0]); let live = [];
  for (const i of by) { live = live.filter(j => l[j].box[2] + gap >= l[i].box[0]); for (const j of live) if (meet(l[i].box, l[j].box, gap)) up[top(i)] = top(j); live.push(i); }
  const m = new Map(); l.forEach((x, i) => (m.get(top(i)) || m.set(top(i), []).get(top(i))).push(x)); return [...m.values()];
}

// ---------- The edge ----------
/** The edge's lines joined where their ends meet: [{ lines: [[p, q]…], rounds: [[x, y, r]…], box, shut }…]. shut: it closes, so it can be a cut-out. */
function loops(outline, dx, dy) {
  const out = [], open = [];
  for (const o of outline || []) {
    if (typeof o[0] === "number") { const [x, y, r] = [o[0] + dx, o[1] + dy, o[2]]; out.push({ lines: [], rounds: [[x, y, r]], box: [x - r, y - r, x + r, y + r], shut: true }); continue; }
    const pts = o.map(p => [p[0] + dx, p[1] + dy]); if (pts.length > 1) open.push({ pts, a: pts[0], b: pts[pts.length - 1] });
  }
  const up = open.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, ends = open.flatMap((o, i) => [[...o.a, i], [...o.b, i]]).sort((p, q) => p[0] - q[0]), met = new Map();
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length && ends[j][0] - ends[i][0] <= .02; j++) if (Math.abs(ends[i][1] - ends[j][1]) <= .02) { met.set(i, 1); met.set(j, 1); up[top(ends[i][2])] = top(ends[j][2]); }
  const loose = new Set(ends.filter((_, i) => !met.has(i)).map(e => top(e[2]))), m = new Map();
  open.forEach((o, i) => { const k = top(i), L = m.get(k) || m.set(k, { lines: [], rounds: [], box: null, shut: !loose.has(k) }).get(k); o.pts.forEach((p, n) => { L.box = join(L.box, [...p, ...p]); if (n) L.lines.push([o.pts[n - 1], p]); }); });
  return [...out, ...m.values()];
}
const off = ([x, y], [[ax, ay], [bx, by]]) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
const lying = (p, Ls) => Ls.some(L => L.rounds.some(([x, y, r]) => Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) <= .006) || L.lines.some(l => off(p, l) <= .006));
/** What of these loops isn't on those: the box around it, or null. */
function strays(Ls, on) {
  let b = null; for (const L of Ls) {
    for (const l of L.lines) if (![0, .25, .5, .75, 1].every(u => lying([l[0][0] + u * (l[1][0] - l[0][0]), l[0][1] + u * (l[1][1] - l[0][1])], on))) b = join(b, [Math.min(l[0][0], l[1][0]), Math.min(l[0][1], l[1][1]), Math.max(l[0][0], l[1][0]), Math.max(l[0][1], l[1][1])]);
    for (const [x, y, r] of L.rounds) if (!Array.from({ length: 16 }, (_, i) => [x + r * Math.cos(i * Math.PI / 8), y + r * Math.sin(i * Math.PI / 8)]).every(p => lying(p, on))) b = join(b, [x - r, y - r, x + r, y + r]);
  } return b;
}
const corners = Ls => Ls.reduce((n, L) => { const at = new Map(); for (const [p, q] of L.lines) for (const [a, b] of [[p, q], [q, p]]) { const k = Math.round(a[0] * 50) + "," + Math.round(a[1] * 50); (at.get(k) || at.set(k, []).get(k)).push(Math.atan2(b[1] - a[1], b[0] - a[0])); }
  return n + L.rounds.length + [...at.values()].filter(v => v.length !== 2 || Math.abs(Math.abs(v[0] - v[1]) - Math.PI) > .002).length; }, 0);

/** Rows for the edge itself and for each cut-out. The size is told by diffBoards: sized says that it differs. */
export function edgeRows(A, B, [dx, dy], sized) {
  if (!A.outline || !B.outline || !dx && !dy && JSON.stringify(A.outline) === JSON.stringify(B.outline)) return [];
  const rows = [], split = Ls => { const big = Ls.reduce((m, L) => !m || area(L.box) > area(m.box) ? L : m, null), cut = Ls.filter(L => L !== big && L.shut && L.box[0] >= big.box[0] && L.box[1] >= big.box[1] && L.box[2] <= big.box[2] && L.box[3] <= big.box[3]); return { cut, rim: Ls.filter(L => !cut.includes(L)) }; };
  const a = split(loops(A.outline, dx, dy)), b = split(loops(B.outline, 0, 0)), was = strays(a.rim, b.rim), is = strays(b.rim, a.rim);
  if ((was || is) && (!sized || corners(a.rim) !== corners(b.rim))) rows.push({ k: "board", what: "edge", was, is });
  const same = (x, y) => !strays([x], [y]) && !strays([y], [x]), left = [...b.cut], gone = [], size = L => ({ size: wide(L.box), round: L.rounds.length === 1 && !L.lines.length });
  for (const x of a.cut) { const j = left.findIndex(y => alikeBox(x.box, y.box, .006) && same(x, y)); if (j < 0) gone.push(x); else left.splice(j, 1); }
  const slid = (x, y) => { const d = [y.box[0] - x.box[0], y.box[1] - x.box[1]], z = { lines: x.lines.map(l => l.map(p => [p[0] + d[0], p[1] + d[1]])), rounds: x.rounds.map(r => [r[0] + d[0], r[1] + d[1], r[2]]) }; return same(z, y); };
  for (const [fits, how] of [[slid, "moved"], [(x, y) => meet(x.box, y.box, 0), "shape"]]) for (const x of [...gone]) {
    const l = left.filter(y => fits(x, y)).sort((p, q) => apart(x.box, p.box) - apart(x.box, q.box)); if (!l.length) continue;
    left.splice(left.indexOf(l[0]), 1); gone.splice(gone.indexOf(x), 1); rows.push({ k: "board", what: "cut", how: "", far: how === "moved" ? apart(x.box, l[0].box) : 0, from: size(x), to: size(l[0]), was: x.box, is: l[0].box });
  }
  for (const x of gone) rows.push({ k: "board", what: "cut", how: "gone", from: size(x), was: x.box, is: null }); for (const y of left) rows.push({ k: "board", what: "cut", how: "new", to: size(y), was: null, is: y.box });
  return rows;
}

// ---------- Print, mask and copper drawn by hand ----------
/** Rows for the texts and drawings on the layers a factory makes. exact: the two can be told apart by their marks; if not, by their words and places. */
export function drawnRows(A, B, [dx, dy], exact) {
  if (!A.marks || !B.marks) return [];
  const rows = [], by = (P, dx, dy) => { const m = new Map(); for (const [i, kind, words, box, mark] of P.marks) { const on = (P.layers[i] || {}).id || ""; (m.get(on) || m.set(on, []).get(on)).push({ kind, words, box: [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy], mark }); } return m; };
  const a = by(A, dx, dy), b = by(B, 0, 0);
  for (const on of new Set([...a.keys(), ...b.keys()])) {
    let gone = a.get(on) || [], come = b.get(on) || []; const name = m => exact ? m.mark : m.kind + "|" + m.words + "|" + m.box.map(v => Math.round(v * 100)).join(), left = new Map();
    for (const m of come) left.set(name(m), (left.get(name(m)) || 0) + 1);
    const both = new Map(), spare = m => { const k = name(m), n = left.get(k) || 0; if (!n) return true; left.set(k, n - 1); both.set(k, (both.get(k) || 0) + 1); return false; };
    gone = gone.filter(spare); come = come.filter(m => { const k = name(m), n = both.get(k) || 0; if (!n) return true; both.set(k, n - 1); return false; });
    const take = (l, m) => l.splice(l.indexOf(m), 1), said = gone.filter(m => m.words), now = come.filter(m => m.words), row = (x, y, more) => rows.push({ k: "print", on, words: (y || x).words, how: !x ? "new" : !y ? "gone" : "", was: x && x.box, is: y && y.box, ...more });
    for (const fits of [(x, y) => x.words === y.words, (x, y) => meet(x.box, y.box, .5)]) for (const x of [...said]) {   // the same words elsewhere, then other words in the same place
      const l = now.filter(y => fits(x, y)).sort((p, q) => apart(x.box, p.box) - apart(x.box, q.box)); if (!l.length) continue;
      take(now, l[0]); take(said, x); row(x, l[0], { from: x.words, far: x.words === l[0].words ? apart(x.box, l[0].box) : 0 });
    }
    for (const x of said) row(x, null); for (const y of now) row(null, y);
    const lump = l => heaps(l.filter(m => !m.words), .3).map(h => ({ words: "", n: h.length, box: h.reduce((q, m) => join(q, m.box), null) })), p = lump(gone), q = lump(come);
    for (const x of p) { const y = q.filter(y => meet(x.box, y.box, 0)).sort((s, t) => apart(x.box, s.box) - apart(x.box, t.box))[0] || q.find(y => y.n === x.n && wide(y.box).every((v, i) => Math.abs(v - wide(x.box)[i]) < .01)); if (y) take(q, y);
      row(x, y || null, y ? { far: wide(y.box).every((v, i) => Math.abs(v - wide(x.box)[i]) < .01) ? apart(x.box, y.box) : 0 } : {}); }
    for (const y of q) row(null, y);
  }
  return rows;
}
