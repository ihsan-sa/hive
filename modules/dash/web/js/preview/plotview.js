// Simulation and measurement data, drawn from the answers simdata.py gives: a pane for each unit, one under the other on the same x, and a
// lane for each digital signal. It holds an outline of the whole run and asks for the samples of the stretch in view, so zooming in
// always ends at the file's own samples. traces.js lends the element and owns the tools, the list of traces and the comments.
// A place is { x, y, id }: id is the trace's number, and y may be left out. A stretch is [x0, x1].
import { h, tr } from "../core/dom.js";
import { splitBar } from "./splitbar.js";

const HUES = [["#257de0", "#338ced"], ["#f47230", "#e76624"], ["#00b894", "#00a888"], ["#f2a600", "#d28e05"], ["#ee7fac", "#e24d8b"], ["#008a17", "#0aac23"], ["#6a4ce2", "#9887ef"], ["#ec4647", "#eb6263"]];   // in this order, never round again
const FINGER = typeof matchMedia === "function" && matchMedia("(pointer:coarse)").matches, KEY = FINGER ? 44 : 26;   // KEY: how tall a trace's name is to press
const AXIS = 26, HEAD = KEY + 8, GAP = 14, LANE = 34, SLOP = 4, ENDS = 4, KNOB = 26, NAMES = 24, GUT = 36;   // NAMES: the row of version names over a comparison; GUT: between two columns
const WHAT = { V: "Voltage", A: "Current", s: "Time", Hz: "Frequency", W: "Power", dB: "Level", deg: "Phase", "°": "Phase", "Ω": "Impedance", ohm: "Impedance", F: "Capacitance", H: "Inductance", "%": "Share", "V/√Hz": "Noise density", "A/√Hz": "Noise density" };
const SI = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"], [1e-18, "a"]];
const BASE = /^([TGMkmµnpfa]?)(V|A|s|Hz|Ω|ohm|W|F|H|J|C|S|m|rad|bit)(?![A-Za-z²³^\d])/, WHOLE = /^(m|rad)(?![A-Za-z²³^\d])/;

const css = (e, t) => { e.style.cssText = t; return e; };
/** A unit as its base and what one of it is worth there: mA is A and 0.001. A base of "" has no prefixes. */
const baseOf = unit => { const m = WHOLE.test(unit) ? ["", ""] : BASE.exec(unit); return m ? { u: unit.slice(m[1].length), f: SI.find(s => s[1] === m[1])[0], si: true } : { u: unit, f: 1, si: false }; };
/** What to divide a value of this size by, and the unit to write after it. */
const scaleOf = (a, unit) => { const b = baseOf(unit); if (!b.si || !(a > 0) || !isFinite(a)) return [1, unit]; const s = SI.find(s => a * b.f >= s[0] * .9995) || SI.at(-1); return [s[0] / b.f, s[1] + b.u]; };
const plainNum = (v, d) => { const a = Math.abs(v); return a && (a >= 1e6 || a < 1e-4) ? v.toExponential(Math.max(0, d - 1)).replace("e+", "e") : String(+v.toPrecision(d)); };
/** A value with its unit, in the prefix that suits it: 0.0000012 s is 1.2 µs. */
export function say(v, unit = "", digits = 4) {
  if (v == null || !isFinite(v)) return "–";
  const [k, p] = scaleOf(Math.abs(v), unit), t = plainNum(v / k, digits); return p ? `${t}${/^[%°]/.test(p) ? "" : " "}${p}` : t;
}
/** The same for a place on an axis: as many decimals as tell two neighbouring places of the view apart. */
export function sayAt(v, span, unit = "") {
  if (v == null || !isFinite(v)) return "–";
  const [k, p] = scaleOf(Math.max(Math.abs(v), span / 100), unit), d = Math.max(0, Math.min(12, Math.ceil(-Math.log10(span / k / 1000 || 1)))); return `${+(v / k).toFixed(d)}${p ? " " : ""}${p}`;
}
/** Round places for lines between lo and hi, about n of them, with the decimals they need. */
export function ticks(lo, hi, n) {
  const raw = (hi - lo) / Math.max(1, n), m = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].find(k => k * m >= raw * .999) * m, out = []; if (!(st > 0) || !isFinite(st)) return { at: [], d: 0, st: 1 };
  for (let i = Math.ceil(lo / st - 1e-9); i * st <= hi + st * 1e-6 && out.length < 60; i++) out.push(i * st);
  let d = 0; while (d < 14 && Math.abs(st * 10 ** d - Math.round(st * 10 ** d)) > 1e-6 * st * 10 ** d) d++; return { at: out, d, st };
}

/** Comments' marks over a drawing: buttons that keep their place on it. The drawing calls place(at → [x, y] or null) each time it is drawn. */
export function pinLayer(box, onpin) {
  const node = css(h("div", { class: "ev-pins" }), "position:absolute;inset:0;overflow:hidden;pointer-events:none"); let list = [], last = null; box.append(node);
  const place = f => { last = f; for (const p of list) { const q = p.at == null ? null : f(p.at); p.el.style.display = q ? "block" : "none"; if (q) p.el.style.transform = `translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px)`; } };
  return { node, place, set(l) {
    const had = new Map(list.map(p => [p.id, p])), at = document.activeElement?.closest?.(".ev-pin"), kept = at && node.contains(at) ? list.find(p => p.el === at)?.id : undefined;
    list = (l || []).map(p => { const el = had.get(p.id)?.el || css(h("span", { class: "ev-pin" }, h("button", { type: "button" })), "position:absolute;left:0;top:0;pointer-events:auto"), b = el.firstChild; b.className = "pin" + (p.look ? " " + p.look : ""); b.textContent = String(p.n ?? ""); b.setAttribute("aria-label", p.label || `${tr("Comment")} ${p.n ?? ""}`.trim()); b.onclick = e => { e.stopPropagation(); onpin(p.id); }; return { id: p.id, at: p.at, el }; });
    node.replaceChildren(...list.map(p => p.el)); if (kept !== undefined) list.find(p => p.id === kept)?.el.firstChild.focus({ preventScroll: true }); if (last) place(last);
  } };
}

const upper = (a, v) => { let i = 0, j = a.length; while (i < j) { const m = i + j >> 1; if (a[m] <= v) i = m + 1; else j = m; } return i; };   // how many of a are at or before v
/** The value of a trace at x: what it holds there, or its nearest sample; null outside it. */
function valueAt(xs, ys, x, step) {
  const n = xs.length; if (!n) return null; const i = upper(xs, x); if (step) return i ? ys[i - 1] : null;
  const slack = n > 1 ? (xs[n - 1] - xs[0]) / n : 0; if ((!i && xs[0] - x > slack) || (i === n && x - xs[n - 1] > slack)) return null;
  return !i ? ys[0] : i === n ? ys[n - 1] : x - xs[i - 1] <= xs[i] - x ? ys[i - 1] : ys[i];
}
const busText = (v, bits) => v == null ? "x" : v < 0 || !Number.isInteger(v) || bits > 53 ? plainNum(v, 5) : bits > 3 ? v.toString(16).toUpperCase().padStart(Math.ceil(bits / 4), "0") : String(v);

/** data: simdata.series' answer. load(x0, x1, ids, data) gives the same for a stretch and those traces, of that data (data tells two versions
 *  apart). onpick({ at, values } or { pin } or null), onview(state) as the view moves, onlist() when the reader asks for the other traces, onlayers() when one is switched on or off. */
export function mount(el, { data, theme, hues, load, onpick, onview, onlist, onlayers } = {}) {
  const box = css(h("div", { class: "ev-plot" }), "position:absolute;inset:0;overflow:hidden;background:var(--surface);color:var(--ink);font-size:var(--fs-meta,13px);-webkit-user-select:none;user-select:none"); if (theme) box.style.colorScheme = theme;
  if (getComputedStyle(el).position === "static") el.style.position = "relative"; el.append(box);
  if (data.values && !data.traces.length) return listOf(box, data, onpick);
  const cv = css(h("canvas", { class: "ev-lines", tabindex: "0", role: "application", "aria-roledescription": tr("plot"), "aria-label": `${data.name || ""}. ${tr("Arrow keys read the values, Shift and arrows move, plus and minus zoom, 0 shows all, M sets two cursors.")}` }), "position:sticky;top:0;display:block;touch-action:pan-y;cursor:crosshair;outline-offset:-2px");
  const heads = h("div", { class: "ev-heads" }), inner = css(h("div", null, cv, heads), "position:relative"), wrap = css(h("div", { class: "ev-scroll" }, inner), "position:absolute;left:0;top:0;right:0;bottom:0;overflow:hidden auto;scrollbar-width:thin");
  const tip = css(h("div", { class: "ev-tip", role: "status" }), "position:absolute;left:0;top:0;z-index:6;pointer-events:none;display:none;max-width:min(300px,80%);padding:7px 10px;border-radius:8px;background:var(--surface);border:1px solid var(--line-2);box-shadow:var(--e1,0 2px 10px rgba(0,0,0,.2));font-variant-numeric:tabular-nums");
  const read = css(h("div", { class: "ev-read", role: "region", "aria-label": "Cursors" }), "position:absolute;display:none;overflow:auto;background:var(--surface);font-variant-numeric:tabular-nums;-webkit-user-select:text;user-select:text"), told = css(h("p", { class: "ev-note", role: "status" }), "position:absolute;right:10px;bottom:30px;margin:0;padding:3px 8px;border-radius:6px;background:var(--surface);color:var(--ink-2);display:none");
  const probe = css(h("i", { "aria-hidden": "true" }), "position:absolute;visibility:hidden"); box.append(wrap, told, read, tip, probe);
  const g = cv.getContext("2d"), all = new Map(data.all.map(t => [t.id, t])), on = new Set(data.traces.map(t => t.id)), hue = new Map(), seen = new Set(on), log = !!data.x.log, xu = data.x.unit || "";
  const U = log ? x => Math.log10(x) : x => x, X = log ? u => 10 ** u : u => u;
  const room = x => log ? Math.abs(x) || 1 : X(v[1]) - X(v[0]);   // what a place's decimals go by: the width in view, and with decades along the foot the place itself
  let names = ["Before", "After"];   // what the two versions are called
  let W = 1, H = 1, dpr = 1, raf = 0, dead = false, full = [U(data.range[0]), U(data.range[1])], v = [...full], hot = null, hover = null, sticky = false, cur = null, marks = null, C = {}, geo = { panes: [], cols: [], h: 0 }, mode = "", split = .5, changes = [], wait = 0, turn = 0;
  if (!(full[1] > full[0])) { full = [full[0] - .5, full[0] + .5]; v = [...full]; }
  /** One version of the data: whole holds the outline of each trace, near the samples of the stretch last asked for. */
  const run = d => ({ d, whole: new Map(d.traces.map(t => [t.id, { ...t, xs: d.axes[t.x] }])), near: null, all: new Map(d.all.map(t => [t.id, t])), asked: new Set() });
  const B = run(data); let A = null, twin = new Map();   // twin: a trace's number here → its number in the older version, by name

  // ---- traces and their colours ----
  const digital = t => t.bits > 0, paneOf = t => digital(t) ? "digital" : t.group || "";
  // The colour it had before (hues: name → colour, kept by whoever mounts this), else one no other trace has, else one that is free among its own axis's.
  function dye(t) {
    if (hue.has(t.id) || digital(t)) return; const worn = [...all.values()].filter(o => hue.has(o.id) && (on.has(o.id) || seen.has(o.id))), of = l => new Set(l.map(o => hue.get(o.id))), any = of(worn), here = of(worn.filter(o => paneOf(o) === paneOf(t)));
    const was = hues?.get(t.name), free = u => HUES.findIndex((_, i) => !u.has(i)); let i = was >= 0 && !here.has(was) ? was : free(any); if (i < 0) i = free(here); hue.set(t.id, i); hues?.set(t.name, i);
  }
  for (const t of data.traces) all.set(t.id, { ...all.get(t.id), ...t, y: null, xs: null }); for (const t of data.traces) dye(all.get(t.id));
  const inkOf = id => { const i = hue.get(id); return i == null ? C.ink : i < 0 ? C.ink3 : C.hues[i]; };
  const sheet = () => { const p = c => { probe.style.color = c; return getComputedStyle(probe).color; }; C = { bg: p("var(--surface)"), ink: p("var(--ink)"), ink2: p("var(--ink-2)"), ink3: p("var(--ink-3)"), line: p("var(--line)"), line2: p("var(--line-2)"), mark: p("var(--focus)"), mod: p("light-dark(#b87900,#e0a020)"), hues: HUES.map(([l, d]) => p(`light-dark(${l},${d})`)), font: getComputedStyle(box).fontFamily }; };

  // ---- where things stand ----
  const need = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); };
  function lay() {
    const phone = W < 620, shown = [...all.values()].filter(t => on.has(t.id) || seen.has(t.id)), groups = new Map(); for (const t of shown) { const k = paneOf(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    const analog = [...groups].filter(([k]) => k !== "digital"), lanes = (groups.get("digital") || []).filter(t => on.has(t.id)), offs = (groups.get("digital") || []).filter(t => !on.has(t.id)), tags = cur ? KNOB : 4, top = tags + (A ? NAMES : 0);
    const laneH = phone ? LANE + 14 : LANE, dig = lanes.length || offs.length ? HEAD + lanes.length * laneH + GAP : 0, least = phone ? 108 : 120, room = H - AXIS - top - dig, each = analog.length ? Math.max(least, room / analog.length - HEAD - GAP) : 0;
    let y = top; const panes = []; for (const [k, l] of analog) { panes.push({ k, l, y, y0: y + HEAD, y1: y + HEAD + each }); y += HEAD + each + GAP; }
    if (dig) { const p = { k: "digital", l: [...lanes, ...offs], y, y0: y + HEAD, y1: y + HEAD + lanes.length * laneH, lanes: lanes.map((t, i) => ({ t, y0: y + HEAD + i * laneH + (phone ? 16 : 4), y1: y + HEAD + (i + 1) * laneH - 6 })) }; panes.push(p); y = p.y1 + GAP; }
    const left = phone ? 48 : lanes.length ? 132 : 62, ends = !phone && mode !== "side" && W > 760 && analog.some(([, l]) => { const n = l.filter(t => on.has(t.id)).length; return n > 1 && n <= ENDS; }), right = ends ? 118 : phone ? 12 : 22, sides = A && mode === "side" ? 2 : 1, wide = (W - left - right - (sides - 1) * GUT) / sides;
    geo = { phone, panes, ends, tags, left, h: y + AXIS, cols: Array.from({ length: sides }, (_, i) => ({ i, x0: left + i * (wide + GUT), x1: left + i * (wide + GUT) + Math.max(20, wide), runs: !A ? [B] : sides === 2 ? [i ? B : A] : [A, B] })) };
    const tall = Math.max(H, geo.h); inner.style.height = tall + "px"; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px"; cv.style.height = H + "px"; }
    legend();
  }
  const lastCol = () => geo.cols.at(-1), px = (x, c = lastCol()) => c.x0 + (U(x) - v[0]) / (v[1] - v[0]) * (c.x1 - c.x0), colAt = p => geo.cols.find(c => p <= c.x1 + GUT / 2) || lastCol(), inv = (p, c = colAt(p)) => X(v[0] + (p - c.x0) / (c.x1 - c.x0) * (v[1] - v[0]));
  const traceOf = (R, id) => { const k = R === A ? twin.get(id) : id; if (k == null) return null; const n = R.near, t = n && n.x0 <= v[0] + 1e-12 && n.x1 >= v[1] - 1e-12 ? n.t.get(k) : null; return t || R.whole.get(k) || null; };

  // ---- the samples of the stretch in view ----
  function ask(ms = 130) { clearTimeout(wait); if (load) wait = setTimeout(fetchNear, ms); }
  async function fetchNear() {
    const my = ++turn, ids = [...on]; let bad = false;
    await Promise.all([B, A].filter(Boolean).map(async R => {
      const mine = (R === A ? ids.map(i => twin.get(i)) : ids).filter(i => i != null), fresh = mine.filter(i => !R.whole.has(i) && !R.asked.has(i));
      try {
        if (fresh.length) { fresh.forEach(i => R.asked.add(i)); try { const d = await load(...R.d.range, fresh, R.d); for (const t of d.traces) R.whole.set(t.id, { ...t, xs: d.axes[t.x] }); } finally { fresh.forEach(i => R.asked.delete(i)); } need(); }
        const w = v[1] - v[0], out = w > (full[1] - full[0]) * .98, n = R.near; if (my !== turn || dead || !mine.length) return;
        if (out || (R.d.exact && mine.every(i => R.whole.has(i)))) { R.near = null; return; }
        if (n && n.x0 <= v[0] && n.x1 >= v[1] && (n.exact || n.x1 - n.x0 < w * 2.2) && mine.every(i => n.t.has(i))) return;
        const a = Math.max(full[0], v[0] - w * .4), b = Math.min(full[1], v[1] + w * .4), d = await load(X(a), X(b), mine, R.d); if (my !== turn || dead) return;
        R.near = { x0: a, x1: b, exact: d.exact, t: new Map(d.traces.map(t => [t.id, { ...t, xs: d.axes[t.x] }])) };
      } catch (e) { if (e?.name !== "AbortError") bad = true; }
    }));
    if (my !== turn || dead) return; told.style.display = bad ? "block" : "none"; told.textContent = bad ? tr("The samples here didn't load. This is the outline.") : ""; need(); if (hover != null) point(hover);
  }

  // ---- drawing ----
  /** The lowest and highest in view of the traces of a pane, both versions together, with a little air. A wide spread over a log x reads on a log y. */
  function reach(p) {
    let lo = Infinity, hi = -Infinity, pos = Infinity; const take = y => { if (y == null) return; if (y < lo) lo = y; if (y > hi) hi = y; if (y > 0 && y < pos) pos = y; };
    for (const R of [B, A]) if (R) for (const t of p.l) { const q = on.has(t.id) && traceOf(R, t.id); if (!q) continue; const i0 = Math.max(0, upper(q.xs, X(v[0])) - 1), i1 = Math.min(q.xs.length, upper(q.xs, X(v[1])) + 1); for (let i = i0; i < i1; i++) take(q.y[i]); }
    if (!(hi >= lo)) return null; if (log && lo > 0 && hi / lo > 300) return { log: true, lo: Math.log10(lo) - .06 * Math.log10(hi / lo), hi: Math.log10(hi) + .06 * Math.log10(hi / lo) };
    if (hi - lo < 1e-9 * Math.max(Math.abs(hi), Math.abs(lo))) { const d = Math.abs(hi) * .1 || 1; lo -= d; hi += d; } const m = (hi - lo) * .07; return { lo: lo - m, hi: hi + m };
  }
  /** How much of a pane a trace inks over, as times across it: a clock over a long run fills it, a level crosses it once at most. */
  function fills(p, q, c) {
    const i0 = Math.max(0, upper(q.xs, X(v[0])) - 1), i1 = Math.min(q.xs.length, upper(q.xs, X(v[1])) + 1); let way = 0, was = null; for (let i = i0; i < i1; i++) { const y = q.y[i]; if (y != null && was != null) way += Math.abs(yOf(p, y) - yOf(p, was)); was = y; } return way * 2 / ((c.x1 - c.x0) * (p.y1 - p.y0));
  }
  const yOf = (p, y) => { const r = p.r, u = r.log ? y > 0 ? Math.log10(y) : r.lo - 1 : y; return p.y1 - (u - r.lo) / (r.hi - r.lo) * (p.y1 - p.y0); };
  function curve(q, c, Y) {
    const xs = q.xs, ys = q.y, k = (c.x1 - c.x0) / (v[1] - v[0]), i0 = Math.max(0, upper(xs, X(v[0])) - 2), i1 = Math.min(xs.length, upper(xs, X(v[1])) + 2); let up = true, last = 0; g.beginPath();
    for (let i = i0; i < i1; i++) { const y = ys[i]; if (y == null) { if (!up && q.step) g.lineTo(c.x0 + (U(xs[i]) - v[0]) * k, last); up = true; continue; } const a = c.x0 + (U(xs[i]) - v[0]) * k, b = Y(y); if (up) g.moveTo(a, b); else { if (q.step) g.lineTo(a, last); g.lineTo(a, b); } up = false; last = b; }
    if (q.step && !up && i1 === xs.length) g.lineTo(c.x0 + (Math.min(full[1], v[1]) - v[0]) * k, last); g.stroke();
    // Few enough to be told apart: the samples themselves.
    if ((q.dots || i1 - i0 < 60) && !q.step && (i1 - i0) * 11 < c.x1 - c.x0) { g.setLineDash([]); g.fillStyle = g.strokeStyle; for (let i = i0; i < i1; i++) if (ys[i] != null) { g.beginPath(); g.arc(c.x0 + (U(xs[i]) - v[0]) * k, Y(ys[i]), i1 - i0 < 24 ? 4 : 2.5, 0, 7); g.fill(); } }
  }
  /** One digital signal: a line for a wire, boxes with their value for a bus, a solid stretch where the changes are too close to draw, a hatched one where it isn't known. */
  function lane(q, L, c, old) {
    const xs = q.xs, ys = q.y, k = (c.x1 - c.x0) / (v[1] - v[0]), i0 = Math.max(0, upper(xs, X(v[0])) - 1), at = i => i >= xs.length ? c.x1 + 9 : Math.max(c.x0 - 9, Math.min(c.x1 + 9, c.x0 + (U(xs[i]) - v[0]) * k)), wire = q.bits === 1, hi = L.y0 + 2, lo = L.y1 - 2, mid = (hi + lo) / 2, ink = old ? C.ink3 : C.hues[0]; g.strokeStyle = g.fillStyle = ink; g.lineWidth = wire ? 1.75 : 1.25; g.setLineDash(old ? [5, 3] : []);
    let i = i0, prev = null; g.beginPath(); const texts = [], blocks = [], blank = [];
    while (i < xs.length && at(i) <= c.x1 + 1) {
      let j = i + 1; const a = at(i); let b = at(j);
      if (b - a < 1.5) { while (j < xs.length && at(j + 1) - at(j) < 2.5 && at(j) <= c.x1) j++; b = at(j); if (j - i > 3) { blocks.push([a, Math.max(b, a + 1)]); prev = null; i = j; continue; } j = i + 1; b = at(j); }
      const y = ys[i]; if (y == null) { blank.push([a, b]); prev = null; } else if (wire) { const l = y ? hi : lo; if (prev == null) g.moveTo(a, l); else if (prev !== l) { g.lineTo(a, prev); g.lineTo(a, l); } g.lineTo(b, l); prev = l; }
      else { const s = Math.min(4, (b - a) / 2); g.moveTo(a, mid); g.lineTo(a + s, hi); g.lineTo(b - s, hi); g.lineTo(b, mid); g.lineTo(b - s, lo); g.lineTo(a + s, lo); g.closePath(); texts.push([Math.max(a, c.x0) + 6, Math.min(b, c.x1) - 4, busText(y, q.bits)]); }
      i = j;
    }
    g.stroke(); g.setLineDash([]); g.globalAlpha = .45; for (const [a, b] of blocks) g.fillRect(a, hi, b - a, lo - hi); g.globalAlpha = 1;
    g.strokeStyle = C.ink3; g.lineWidth = 1; for (const [a, b] of blank) { g.save(); g.beginPath(); g.rect(a, hi, b - a, lo - hi); g.clip(); g.beginPath(); for (let x = Math.floor(a / 7) * 7 - 20; x < b; x += 7) { g.moveTo(x, lo); g.lineTo(x + lo - hi, hi); } g.stroke(); g.restore(); }
    if (!old) { g.fillStyle = C.ink; g.textAlign = "left"; for (const [a, b, t] of texts) if (g.measureText(t).width < b - a) g.fillText(t, a, mid + .5); }
  }
  const cutText = (t, w) => { if (g.measureText(t).width <= w) return t; let n = t.length; while (n > 4 && g.measureText(t.slice(0, n >> 1) + "…" + t.slice(-(n - (n >> 1)))).width > w) n--; return t.slice(0, n >> 1) + "…" + t.slice(-(n - (n >> 1))); };
  function xTicks(c) {
    const lo = X(v[0]), hi = X(v[1]), n = Math.max(2, Math.floor((c.x1 - c.x0) / 105)), out = [];
    if (log && v[1] - v[0] > 1.2) { const a = Math.floor(v[0]), b = Math.ceil(v[1]), st = Math.max(1, Math.ceil((b - a) / Math.max(2, (c.x1 - c.x0) / 62))); for (let d = a; d <= b; d++) for (let m = 1; m < 10; m++) { const x = m * 10 ** d; if (x >= lo * .999999 && x <= hi * 1.000001) out.push({ x, t: m === 1 && !((d - a) % st) ? say(x, xu, 2) : "", minor: m > 1 }); } return out; }
    const [k, p] = scaleOf(Math.max(Math.abs(lo), Math.abs(hi)), xu), T = ticks(lo / k, hi / k, n); return T.at.map((x, i) => ({ x: x * k, t: x.toFixed(T.d) + (i === T.at.length - 1 && p ? ` ${p}` : "") }));
  }
  function draw() {
    raf = 0; if (dead || W < 2) return; const off = wrap.scrollTop, bottom = H - AXIS; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.font = `12px ${C.font}`; g.textBaseline = "middle"; g.lineJoin = "round";
    const last = geo.panes.at(-1), floor = Math.min(bottom, last ? last.y1 - off + 4 : bottom);
    geo.cols.forEach(c => {
      const T = xTicks(c); g.lineWidth = 1; let free = -1e9;
      for (const t of T) { const x = Math.round(px(t.x, c)) + .5; g.strokeStyle = C.line; g.globalAlpha = t.minor ? .5 : 1; g.beginPath(); for (const p of geo.panes) { const a = Math.max(0, p.y0 - off - (p.lanes ? 4 : 0)), b = Math.min(bottom, p.y1 - off); if (b > a) { g.moveTo(x, a); g.lineTo(x, b); } } g.stroke(); g.globalAlpha = 1; if (!t.t) continue; const w = g.measureText(t.t).width, at = Math.max(c.x0 - (c.i ? GUT / 2 - 4 : 20), Math.min(x - w / 2, Math.min(W - w - 3, c.x1 + (c === lastCol() ? 24 : GUT / 2 - 4) - w))); if (at < free + 8) continue; g.fillStyle = C.ink2; g.textAlign = "left"; g.fillText(t.t, at, floor + 14); free = at + w; }
    });
    g.save(); g.beginPath(); g.rect(0, 0, W, bottom); g.clip(); g.translate(0, -off);
    for (const p of geo.panes) { if (p.y > off + H || p.y1 < off) { if (!p.lanes) p.r = reach(p); continue; } p.lanes ? wires(p) : lines(p); }
    for (const c of geo.cols) over(c, off, bottom); g.restore();
    knobs(); pins.place(place); bar.place(A && mode === "slide" ? lastCol().x0 + (lastCol().x1 - lastCol().x0) * split : null, split);
  }
  const clipTo = (c, a, b, f) => { g.save(); g.beginPath(); g.rect(a, -9, b - a, 1e6); g.clip(); f(); g.restore(); };
  /** Runs f for each version in its part of a column: laid over, on its side of the split, or in a column of its own. */
  const parts = (c, f) => { const cut = c.x0 + (c.x1 - c.x0) * split; for (const R of c.runs) clipTo(c, R === B && mode === "slide" ? cut : c.x0 - 1, R === A && mode === "slide" ? cut : c.x1 + 1, () => f(R, R === A && mode === "over")); };
  function lines(p) {
    p.r = reach(p); const vis = p.l.filter(t => on.has(t.id)); if (!p.r) { g.fillStyle = C.ink3; g.textAlign = "center"; g.fillText(vis.length ? tr(load && vis.some(t => !B.whole.has(t.id)) ? "Loading…" : "No values here") : tr("Every trace here is off"), (geo.left + lastCol().x1) / 2, (p.y0 + p.y1) / 2); return; }
    const r = p.r, n = Math.max(2, Math.round((p.y1 - p.y0) / 46)); let list;
    if (r.log) { const st = Math.max(1, Math.ceil((r.hi - r.lo) / n)); list = []; for (let d = Math.ceil(r.lo / st) * st; d <= r.hi; d += st) list.push([10 ** d, say(10 ** d, p.unit, 2).replace(/ (?=\D*$)/, " ")]); }
    else { const [k] = p.k0, T = ticks(r.lo / k, r.hi / k, n); list = T.at.map(y => [y * k, y.toFixed(T.d)]); }
    g.textAlign = "right"; for (const [y, t] of list) { const a = Math.round(yOf(p, y)) + .5; if (a < p.y0 - 1 || a > p.y1 + 1) continue; g.strokeStyle = Math.abs(y) < 1e-300 && !r.log ? C.line2 : C.line; g.lineWidth = 1; for (const c of geo.cols) { g.beginPath(); g.moveTo(c.x0, a); g.lineTo(c.x1, a); g.stroke(); } g.fillStyle = C.ink2; g.fillText(cutText(t, geo.left - 10), geo.left - 8, a); }
    for (const c of geo.cols) parts(c, (R, old) => { g.save(); g.beginPath(); g.rect(c.x0 - 5, p.y0 - 6, c.x1 - c.x0 + 10, p.y1 - p.y0 + 12); g.clip(); const L = vis.map(t => { const q = traceOf(R, t.id); return q && { t, q, f: vis.length > 1 ? fills(p, q, c) : 0 }; }).filter(Boolean).sort((a, b) => (a.t.id === hot) - (b.t.id === hot) || (b.f > .25 || a.f > .25 ? b.f - a.f : 0));
      for (const { t, q, f } of L) { g.strokeStyle = inkOf(t.id); g.globalAlpha = (f > .25 && hot !== t.id ? .3 : 1) * (hot != null && hot !== t.id && vis.some(o => o.id === hot) ? .25 : 1) * (old ? .75 : 1); g.lineWidth = old ? 1.5 : 2; g.setLineDash(old ? [6, 4] : hue.get(t.id) < 0 ? [2, 3] : []); curve(q, c, y => yOf(p, y)); } g.restore(); });
    if (geo.ends && vis.length > 1 && vis.length <= ENDS) {   // the names at the ends of the lines, kept off one another
      const L = vis.map(t => { const q = traceOf(B, t.id), y = q && valueAt(q.xs, q.y, X(v[1]), true); return y == null ? null : { t, y: Math.max(p.y0 + 6, Math.min(p.y1 - 6, yOf(p, y))) }; }).filter(Boolean).sort((a, b) => a.y - b.y);
      for (let i = 1; i < L.length; i++) L[i].y = Math.max(L[i].y, L[i - 1].y + 15); for (let i = L.length - 1; i >= 0; i--) L[i].y = Math.min(L[i].y, i === L.length - 1 ? p.y1 : L[i + 1].y - 15);
      for (const { t, y } of L) { g.strokeStyle = inkOf(t.id); g.lineWidth = 3; g.setLineDash([]); g.beginPath(); g.moveTo(lastCol().x1 + 5, y); g.lineTo(lastCol().x1 + 13, y); g.stroke(); g.textAlign = "left"; g.fillStyle = C.ink2; g.fillText(cutText(t.name, 96), lastCol().x1 + 17, y); }
    }
  }
  function wires(p) {
    for (const L of p.lanes) {
      g.fillStyle = C.ink2; g.textAlign = geo.phone ? "left" : "right"; if (geo.phone) g.fillText(cutText(L.t.name, W - 70), 10, L.y0 - 8); else g.fillText(cutText(L.t.name, geo.left - 18), geo.left - 10, (L.y0 + L.y1) / 2);
      for (const c of geo.cols) parts(c, (R, old) => { const q = traceOf(R, L.t.id); if (!q) return; g.globalAlpha = hot != null && hot !== L.t.id && p.lanes.some(o => o.t.id === hot) ? .3 : 1; lane(q, L, c, old); g.globalAlpha = 1; });
    }
  }
  /** Over the traces: what changed and where, the marked stretch, the cursors and the line under the pointer with a dot on every trace. */
  function over(c, off, bottom) {
    const band = (a, b, y0, y1, ink, f) => { const p = Math.max(c.x0, px(a, c)), q = Math.min(c.x1, px(b, c)); if (q < c.x0 || p > c.x1) return; g.fillStyle = ink; g.globalAlpha = f; g.fillRect(p - (q - p < 2 ? 1 : 0), y0, Math.max(2, q - p), y1 - y0); g.globalAlpha = 1; };
    for (const r of changes) if (r.where && r.id != null && on.has(r.id)) { const p = geo.panes.find(p => p.l.some(t => t.id === r.id)), L = p?.lanes?.find(l => l.t.id === r.id); if (p) band(...r.where, L ? L.y0 - 3 : p.y0 - 5, L ? L.y0 - 1 : p.y0 - 2, C.mod, 1); }
    if (marks) for (const p of geo.panes) { const [a, b] = marks; band(a, b, p.y0, p.y1, C.mark, a === b ? .9 : .16); }
    const rod = (x, ink, dash) => { const a = Math.round(px(x, c)) + .5; if (a < c.x0 - 1 || a > c.x1 + 1) return false; g.strokeStyle = ink; g.lineWidth = 1; g.setLineDash(dash); g.beginPath(); g.moveTo(a, off + (geo.panes[0]?.y0 ?? 0) - 6 - Math.min(off, 0)); g.lineTo(a, Math.min(off + bottom, geo.panes.at(-1)?.y1 ?? 0)); g.stroke(); g.setLineDash([]); return true; };
    if (cur) for (const x of cur) rod(x, C.ink, []);
    if (hover == null || !rod(hover, C.ink3, [])) return;
    for (const p of geo.panes) if (!p.lanes && p.r) for (const t of p.l) for (const R of c.runs) { if (!on.has(t.id) || (mode === "slide" && (R === A) !== (px(hover, c) < c.x0 + (c.x1 - c.x0) * split))) continue; const q = traceOf(R, t.id), y = q && valueAt(q.xs, q.y, hover, q.step); if (y == null) continue; const b = yOf(p, y); if (b < p.y0 - 6 || b > p.y1 + 6) continue; g.beginPath(); g.arc(px(hover, c), b, 4.5, 0, 7); g.fillStyle = R === A && mode === "over" ? C.bg : inkOf(t.id); g.fill(); g.lineWidth = 2; g.strokeStyle = R === A && mode === "over" ? inkOf(t.id) : C.bg; g.stroke(); }
  }

  // ---- the names over each pane; a press switches a trace off and on ----
  function legend() {
    const at = document.activeElement?.dataset?.trace, rows = geo.panes.map(p => {
      const units = [...new Set(p.l.map(t => t.unit || ""))]; p.unit = units.length === 1 ? units[0] : ""; const r = p.lanes ? null : reach(p); p.k0 = r && !r.log ? scaleOf(Math.max(Math.abs(r.lo), Math.abs(r.hi)) / 1.07, p.unit) : [1, p.unit];
      const what = WHAT[baseOf(p.unit).u], name = p.lanes ? tr("Digital signals") : what ? tr(what) : p.l.length === 1 ? p.l[0].name : "", unit = p.lanes || r?.log ? "" : p.k0[1], many = data.all.filter(t => !on.has(t.id) && !seen.has(t.id) && paneOf(t) === p.k).length;
      const keys = p.l.length > 1 || !on.has(p.l[0].id) || p.lanes ? p.l.filter(t => !p.lanes || !on.has(t.id)).map(t => {
        const live = on.has(t.id), sw = css(h("i", { "aria-hidden": "true" }), `flex:none;width:14px;height:0;border-top:3px ${hue.get(t.id) < 0 ? "dotted" : "solid"} ${live ? inkOf(t.id) : "var(--line-2)"};border-radius:2px`), b = css(h("button", { type: "button", "aria-pressed": String(live), title: t.name }, sw, css(h("span", null, t.name), `overflow:hidden;text-overflow:ellipsis;white-space:nowrap;${live ? "" : "text-decoration:line-through"}`)), `display:inline-flex;align-items:center;gap:6px;flex:none;max-width:190px;height:${KEY}px;min-width:${KEY}px;padding:0 7px;border:0;border-radius:6px;background:none;cursor:pointer;color:var(${live ? "--ink" : "--ink-3"})`);
        b.dataset.trace = t.id; b.addEventListener("click", () => setLayer(t.id, !on.has(t.id))); b.addEventListener("pointerenter", () => { hot = on.has(t.id) ? t.id : null; need(); }); b.addEventListener("pointerleave", () => { hot = null; need(); }); return b;
      }) : [], more = many && onlist ? css(h("button", { type: "button" }, `+${many}`), `flex:none;height:${KEY}px;min-width:${KEY}px;padding:0 7px;border:0;border-radius:6px;background:none;cursor:pointer;color:var(--ink-2)`) : null; if (more) { more.setAttribute("aria-label", tr("Show the other traces")); more.addEventListener("click", () => onlist()); }
      const title = css(h("span", null, [name, unit].filter(Boolean).join(", ")), "flex:none;color:var(--ink);font-weight:600;padding-right:6px;white-space:nowrap"); return css(h("div", { role: "group", "aria-label": [name, unit].filter(Boolean).join(", ") || tr("Traces") }, title, keys, more), `position:absolute;left:10px;right:8px;top:${p.y + 3}px;height:${KEY + 2}px;display:flex;align-items:center;gap:2px;overflow:auto hidden;scrollbar-width:none`);
    });
    if (geo.cols.length === 2) rows.push(...geo.cols.map(c => css(h("span", null, names[c.i ? 1 : 0]), `position:absolute;left:${c.x0}px;width:${c.x1 - c.x0}px;top:${geo.tags}px;line-height:${NAMES}px;text-align:center;color:var(--ink-2);pointer-events:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap`)));
    else if (A && mode === "slide" && geo.panes[0]) rows.push(...names.map((n, i) => css(h("span", null, n), `position:absolute;${i ? `right:${W - lastCol().x1}px` : `left:${lastCol().x0}px`};top:${geo.tags}px;line-height:${NAMES}px;max-width:${(lastCol().x1 - lastCol().x0) / 2 - 6}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-2);pointer-events:none`)));
    else if (A && mode === "over" && geo.panes[0]) rows.push(css(h("span", { class: "ev-key" }, css(h("i", { "aria-hidden": "true" }), "display:inline-block;width:18px;border-top:2px solid var(--ink-2);vertical-align:middle;margin-right:5px"), h("span", null, names[1]), css(h("i", { "aria-hidden": "true" }), "display:inline-block;width:18px;border-top:2px dashed var(--ink-2);vertical-align:middle;margin:0 5px 0 12px"), h("span", null, names[0])), `position:absolute;right:${W - lastCol().x1}px;top:${geo.tags}px;line-height:${NAMES}px;white-space:nowrap;color:var(--ink-2);pointer-events:none`));
    heads.replaceChildren(...rows); for (const r of heads.querySelectorAll("[role=group]")) { const soft = () => { r.style.maskImage = r.scrollLeft + r.clientWidth < r.scrollWidth - 2 ? "linear-gradient(90deg,#000 calc(100% - 28px),transparent)" : ""; }; soft(); r.addEventListener("scroll", soft, { passive: true }); }   // names past the edge fade out there
    if (at !== undefined) heads.querySelector(`[data-trace="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
  }

  // ---- reading values ----
  const shown = () => geo.panes.flatMap(p => p.lanes ? p.lanes.map(l => l.t) : p.l.filter(t => on.has(t.id)));
  const readAt = (x, R = B) => shown().map(t => { const q = traceOf(R, t.id); return { id: t.id, name: t.name, unit: t.unit || "", bits: t.bits || 0, value: q ? valueAt(q.xs, q.y, x, q.step) : null }; });
  const word = (v, bits) => (bits > 3 && bits < 54 && v >= 0 && Number.isInteger(v) && v !== null ? "0x" : "") + busText(v, bits), text = r => r.bits ? word(r.value, r.bits) : say(r.value, r.unit), chip = id => css(h("i", { "aria-hidden": "true" }), `display:inline-block;width:10px;border-top:3px solid ${digital(all.get(id)) ? C.hues[0] : inkOf(id)};border-radius:2px;margin-right:6px;vertical-align:middle`);
  function point(x) {   // the values under the pointer, beside it
    hover = x == null || U(x) < v[0] - 1e-12 || U(x) > v[1] + 1e-12 ? null : x; need(); if (hover == null) { tip.style.display = "none"; return; }
    const rows = readAt(hover), old = A ? readAt(hover, A) : null, td = "padding:1px 0 1px 12px;text-align:right;white-space:nowrap";
    const cut = 12, body = rows.slice(0, cut).map((r, i) => h("tr", null, css(h("th", { scope: "row" }, chip(r.id), r.name), "font-weight:400;text-align:left;color:var(--ink-2);max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"), old ? css(h("td", null, text(old[i])), td + ";color:var(--ink-2)") : null, css(h("td", null, text(r)), td)));
    tip.replaceChildren(css(h("div", null, sayAt(hover, room(hover), xu)), "font-weight:600"), css(h("table", null, old ? h("tr", null, h("td"), css(h("td", null, names[0]), td + ";color:var(--ink-3)"), css(h("td", null, names[1]), td + ";color:var(--ink-3)")) : null, body), "border-collapse:collapse;font-size:inherit"), rows.length > cut ? css(h("div", null, `+${rows.length - cut}`), "color:var(--ink-3)") : "");
    tip.style.display = "block"; const c = colAt(mouse[0]), a = px(hover, c), w = tip.offsetWidth, t = tip.offsetHeight, side = a + 14 + w < W ? a + 14 : a - 14 - w; tip.style.transform = `translate(${Math.max(4, Math.min(W - w - 4, side))}px,${Math.max(4, Math.min(H - AXIS - t, mouse[1] - t / 2))}px)`;
  }
  const mouse = [0, 0];

  // ---- two cursors and what lies between them ----
  const knob = ["A", "B"].map((n, i) => {
    const k = css(h("div", { class: "ev-knob", role: "slider", tabindex: "0", "aria-label": `${tr("Cursor")} ${n}` }, n), "position:absolute;left:0;top:0;width:24px;height:22px;margin-left:-12px;display:none;place-items:center;border-radius:6px;background:var(--ink);color:var(--surface);font-weight:600;cursor:ew-resize;touch-action:none"); let from = null;
    k.addEventListener("pointerdown", e => { k.setPointerCapture(e.pointerId); const r = box.getBoundingClientRect(); from = e.clientX - r.left - px(cur[i], colAt(e.clientX - r.left)); e.preventDefault(); k.focus({ preventScroll: true }); });
    k.addEventListener("pointermove", e => { if (from != null && k.hasPointerCapture(e.pointerId)) put(i, inv(e.clientX - box.getBoundingClientRect().left - from)); }); k.addEventListener("pointerup", () => { from = null; }); k.addEventListener("pointercancel", () => { from = null; });
    k.addEventListener("keydown", e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) put(i, X(U(cur[i]) + d * (v[1] - v[0]) / (e.shiftKey ? 20 : 200))); else if (e.key === "Home") put(i, X(v[0])); else if (e.key === "End") put(i, X(v[1])); else if (e.key === "Escape") { cursors(false); cv.focus({ preventScroll: true }); } else return; e.preventDefault(); e.stopPropagation(); }); box.append(k); return k;
  });
  const put = (i, x) => { cur[i] = X(Math.max(v[0], Math.min(v[1], U(x)))); need(); table(); onview?.(view()); };
  function knobs() { if (geo.cols.length) knob.forEach((k, i) => { const a = cur ? px(cur[i]) : -1, ok = cur && a >= lastCol().x0 - 1 && a <= lastCol().x1 + 1; k.style.display = ok ? "grid" : "none"; if (!ok) return; k.style.transform = `translate(${a.toFixed(1)}px,2px)`; k.setAttribute("aria-valuemin", X(v[0])); k.setAttribute("aria-valuemax", X(v[1])); k.setAttribute("aria-valuenow", cur[i]); k.setAttribute("aria-valuetext", sayAt(cur[i], X(v[1]) - X(v[0]), xu)); }); }
  function between() {
    if (!cur) return null; const [a, b] = [readAt(cur[0]), readAt(cur[1])], d = cur[1] - cur[0];
    return { a: cur[0], b: cur[1], d, rate: baseOf(xu).u === "s" && d ? 1 / Math.abs(d * baseOf(xu).f) : null, rows: a.map((r, i) => ({ id: r.id, name: r.name, unit: r.unit, bits: r.bits, a: r.value, b: b[i].value, d: r.bits || r.value == null || b[i].value == null ? null : b[i].value - r.value })) };
  }
  function table() {
    const r = between(); if (!r) return; const td = "padding:3px 0 3px 10px;text-align:right;white-space:nowrap", th = "color:var(--ink-3);font-weight:400;" + td, t = q => q.bits ? n => word(n, q.bits) : n => say(n, q.unit);
    const x = css(h("button", { type: "button", "aria-label": "Take the cursors away" }, "×"), "position:absolute;right:6px;top:4px;width:30px;height:30px;border:0;border-radius:8px;background:none;color:var(--ink-2);font-size:18px;cursor:pointer"); x.addEventListener("click", () => { cursors(false); cv.focus({ preventScroll: true }); });
    read.replaceChildren(x, css(h("div", null, `B − A  ${sayAt(r.d, room(r.d), xu)}`), "font-weight:600;padding-right:34px"), r.rate ? css(h("div", null, `1 / (B − A)  ${say(r.rate, "Hz")}`), "color:var(--ink-2)") : "",
      css(h("table", null, h("thead", null, h("tr", null, h("td"), [["A", r.a], ["B", r.b], ["B − A"]].map(([n, at]) => css(h("th", { scope: "col" }, h("b", null, n), at === undefined ? null : css(h("div", null, sayAt(at, room(at), xu)), "font-size:var(--fs-micro,11px)")), th)))), h("tbody", null, r.rows.map(q => h("tr", null, css(h("th", { scope: "row", title: q.name }, chip(q.id), q.name), "font-weight:400;text-align:left;color:var(--ink-2);max-width:104px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"), css(h("td", null, t(q)(q.a)), td), css(h("td", null, t(q)(q.b)), td), css(h("td", null, q.d == null ? "" : t(q)(q.d)), td))))), "border-collapse:collapse;width:100%;margin-top:6px;font-size:inherit"));
  }
  /** cursors(true) sets two a third of the way in from each side, cursors([a, b]) sets them there, cursors(false) takes them away. */
  function cursors(q) { cur = Array.isArray(q) ? [+q[0], +q[1]] : q ? cur || [X(v[0] + (v[1] - v[0]) / 3), X(v[0] + (v[1] - v[0]) * 2 / 3)] : null; if (cur) { hover = null; tip.style.display = "none"; } resize(); knobs(); if (cur) table(); onview?.(view()); }

  // ---- the view ----
  const pins = pinLayer(box, id => onpick?.({ pin: id }));
  /** Where a place is on the element; null when it is out of view or its trace is off. */
  function place(at) {
    const x = Array.isArray(at) ? at[0] : at?.x; if (x == null || !geo.panes.length) return null; const a = px(x), c = lastCol(), off = wrap.scrollTop; if (!(a >= c.x0 - 1 && a <= c.x1 + 1)) return null;
    const p = at.id == null ? geo.panes[0] : geo.panes.find(p => p.l.some(t => t.id === at.id)); if (!p || (at.id != null && !on.has(at.id))) return null; const L = p.lanes?.find(l => l.t.id === at.id); let b;
    if (p.lanes) b = L ? (L.y0 + L.y1) / 2 : p.y0; else { const q = at.id == null ? null : traceOf(B, at.id), y = at.y ?? (q && valueAt(q.xs, q.y, x, q.step)); b = y == null || !p.r ? (p.y0 + p.y1) / 2 : Math.max(p.y0, Math.min(p.y1, yOf(p, y))); }
    b -= off; return b < 0 || b > H - AXIS ? null : [a, b];
  }
  /** The place under a point of the element, on the trace nearest to it. */
  function unproject([a, b]) {
    const x = inv(Math.max(geo.left, Math.min(lastCol().x1, a))), y = b + wrap.scrollTop, p = geo.panes.find(p => y >= p.y && y <= p.y1 + GAP) || geo.panes.at(-1); if (!p) return { x }; if (p.lanes) { const L = p.lanes.find(l => y <= l.y1 + 6) || p.lanes.at(-1); return L ? { x, id: L.t.id } : { x }; }
    let best = null; for (const t of p.l) { if (!on.has(t.id) || !p.r) continue; const q = traceOf(B, t.id), w = q && valueAt(q.xs, q.y, x, q.step); if (w == null) continue; const d = Math.abs(yOf(p, w) - y); if (!best || d < best.d) best = { d, x, y: w, id: t.id }; } return best ? { x, y: best.y, id: best.id } : { x };
  }
  const view = () => ({ x0: X(v[0]), x1: X(v[1]), all: v[1] - v[0] > (full[1] - full[0]) * .9999, cursors: cur ? [...cur] : null });   // all: the whole run, whatever its length
  const tight = () => { const w = full[1] - full[0]; return Math.max(w * 1e-9, Math.max(Math.abs(full[0]), Math.abs(full[1])) * 1e-11); };
  function look(a, b, tell = true) {
    const w = Math.max(tight(), Math.min(full[1] - full[0], b - a)); a = Math.max(full[0], Math.min(full[1] - w, a)); v = [a, a + w]; scales(); need(); ask(); if (hover != null && !sticky) point(hover); if (cur) table(); if (tell) onview?.(view());
  }
  // The prefix of a pane's axis follows what is in view: its title is set again only when that changes.
  function scales() { if (geo.panes.some(p => { if (p.lanes) return false; const r = reach(p); return r && !r.log && scaleOf(Math.max(Math.abs(r.lo), Math.abs(r.hi)) / 1.07, p.unit)[0] !== p.k0[0]; })) legend(); }
  const zoom = (k, at) => { const c = lastCol(), a = at ? U(inv(at[0])) : (v[0] + v[1]) / 2, f = at && geo.cols.length === 1 ? (Math.max(c.x0, Math.min(c.x1, at[0])) - c.x0) / (c.x1 - c.x0) : (a - v[0]) / (v[1] - v[0]), m = v[0] + f * (v[1] - v[0]), w = Math.max(tight(), Math.min(full[1] - full[0], (v[1] - v[0]) / k)); look(m - w * f, m + w * (1 - f)); };
  const move = dx => { const d = dx / (lastCol().x1 - lastCol().x0) * (v[1] - v[0]); look(v[0] - d, v[1] - d); };
  const fit = () => look(...full);
  function resize() {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return; if (!C.ink) { sheet(); legend(); } dpr = Math.min(2, window.devicePixelRatio || 1); const n = shown().length || on.size, wide = r.width >= 900, side = wide ? 352 : 0, tall = wide ? 0 : Math.min(r.height * .38, 114 + 25 * n);
    read.style.display = cur ? "block" : "none"; Object.assign(read.style, wide ? { left: "auto", right: "0", top: "0", bottom: "0", width: side + "px", height: "auto", padding: "8px 12px", borderLeft: "1px solid var(--line)", borderTop: "0" } : { left: "0", right: "0", top: "auto", bottom: "0", width: "auto", height: tall + "px", padding: "8px 12px", borderLeft: "0", borderTop: "1px solid var(--line)" }); read.style.boxSizing = "border-box";
    wrap.style.right = cur ? side + "px" : "0"; wrap.style.bottom = cur ? tall + "px" : "0"; W = wrap.clientWidth; H = wrap.clientHeight; lay(); if (W !== wrap.clientWidth) { W = wrap.clientWidth; lay(); } pins.node.style.right = wrap.style.right; pins.node.style.bottom = wrap.style.bottom; told.style.bottom = `${(cur ? tall : 0) + 30}px`; need(); ask();
  }
  function setLayer(id, want) { const t = all.get(id); if (!t || on.has(id) === !!want) return; if (want) { on.add(id); seen.add(id); dye(t); } else { on.delete(id); if (hot === id) hot = null; } resize(); if (cur) table(); onlayers?.(); }

  // ---- hands and keys ----
  const held = new Map(); let gone = 0, pinch = 0, sweep = null; const here = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener("pointerdown", e => { if (e.button) return; if (!held.size) gone = 0; const q = here(e); held.set(e.pointerId, q); try { cv.setPointerCapture(e.pointerId); } catch {} if (e.shiftKey && held.size === 1) sweep = q[0]; if (held.size === 2) { const [a, b] = [...held.values()]; pinch = Math.abs(a[0] - b[0]); gone = 99; } });
  cv.addEventListener("pointermove", e => {
    const q = here(e), a = held.get(e.pointerId); [mouse[0], mouse[1]] = q;
    if (!a) { if (e.pointerType !== "touch" && !cur) { sticky = false; const c = colAt(q[0]); point(q[0] >= c.x0 - 2 && q[0] <= c.x1 + 2 ? inv(q[0], c) : null); } return; }
    if (sweep != null) { gone += Math.abs(q[0] - a[0]); held.set(e.pointerId, q); marks = [inv(Math.min(sweep, q[0])), inv(Math.max(sweep, q[0]))]; need(); return; }
    if (held.size === 1) { gone += Math.abs(q[0] - a[0]); if (gone < SLOP) return; held.set(e.pointerId, q); if (hover != null) point(null); cv.style.cursor = "grabbing"; move(q[0] - a[0]); return; }
    held.set(e.pointerId, q); const [m, n] = [...held.values()], d = Math.abs(m[0] - n[0]); move((q[0] - a[0]) / 2); if (pinch > 16 && d > 16) zoom(d / pinch, [(m[0] + n[0]) / 2, 0]); pinch = d;
  });
  const up = e => {
    if (!held.delete(e.pointerId) || held.size) return; cv.style.cursor = "crosshair"; const q = here(e); if (sweep != null) { const w = marks; sweep = marks = null; need(); if (w && gone > SLOP && e.type === "pointerup") look(U(w[0]), U(w[1])); return; } if (e.type !== "pointerup" || gone >= SLOP) return;
    const c = colAt(q[0]); if (q[0] < c.x0 - 2 || q[0] > c.x1 + 2) { onpick?.(null); return; } const at = unproject(q); if (!cur) { sticky = true; point(at.x); } onpick?.({ at, values: readAt(at.x) });
  };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", () => { if (!sticky && !held.size) point(null); });
  cv.addEventListener("wheel", e => { const q = here(e), u = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1; if (!e.ctrlKey && !e.shiftKey && q[0] < geo.left && geo.h > H) return; e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { move(-(e.deltaX || e.deltaY) * u); return; } zoom(Math.exp(-Math.max(-300, Math.min(300, e.deltaY * u)) * (e.ctrlKey ? .01 : .0025)), q); }, { passive: false });
  cv.addEventListener("dblclick", e => zoom(2.5, here(e)));
  cv.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], c = lastCol();
    if (d && (e.shiftKey || cur)) move(-d * 80); else if (d) { sticky = true; const x = X(Math.max(v[0], Math.min(v[1], (hover == null ? (v[0] + v[1]) / 2 : U(hover)) + (hover == null ? 0 : d * (v[1] - v[0]) / 100)))); mouse[0] = px(x, c); mouse[1] = H / 2; point(x); }
    else if (e.key === "+" || e.key === "=") zoom(1.5); else if (e.key === "-" || e.key === "_") zoom(1 / 1.5); else if (e.key === "0") fit(); else if (e.key.toLowerCase() === "m" && !e.shiftKey) { cursors(!cur); if (cur) knob[0].focus({ preventScroll: true }); } else if (e.key === "PageDown" || e.key === "PageUp") wrap.scrollTop += (e.key === "PageDown" ? 1 : -1) * H * .8;
    else if (e.key === "Enter" && hover != null) onpick?.({ at: unproject([px(hover, c), mouse[1]]), values: readAt(hover) }); else if (e.key === "Escape" && (hover != null || marks)) { sticky = false; marks = null; point(null); onpick?.(null); } else return; e.preventDefault(); e.stopPropagation();
  });
  wrap.addEventListener("scroll", need, { passive: true });
  const bar = splitBar({ at: e => (here(e)[0] - lastCol().x0) / (lastCol().x1 - lastCol().x0), moved: k => { split = k; need(); }, ink: "var(--ink)", paper: "var(--surface)", foot: AXIS }); box.append(bar.node);

  // ---- what the page is given ----
  /** at: a place, box: a stretch, ids: traces (switched on, the others dimmed until the next press). */
  function show({ at, box: b, ids } = {}) {
    const known = (ids || (at?.id != null ? [at.id] : [])).filter(i => all.has(i)); for (const i of known) if (!on.has(i)) { on.add(i); seen.add(i); dye(all.get(i)); onlayers?.(); } hot = ids?.length === 1 && known.length ? known[0] : null; marks = null; resize();
    if (b) { const [p, q] = [Math.min(b[0], b[1]), Math.max(b[0], b[1])].map(U), w = Math.max(q - p, (full[1] - full[0]) * 1e-4); marks = [X(p), X(q)]; look(p - w * .6, q + w * .6); }
    else if (at) { const u = U(at.x), w = v[1] - v[0]; marks = [at.x, at.x]; if (u < v[0] + w * .05 || u > v[1] - w * .05) look(u - w / 2, u + w / 2); else need(); }
    const p = known.length && geo.panes.find(p => p.l.some(t => t.id === known[0])), L = p?.lanes?.find(l => l.t.id === known[0]); if (p) { const y = L ? L.y0 : p.y, e = L ? L.y1 : p.y1; if (y < wrap.scrollTop || e > wrap.scrollTop + H - AXIS) wrap.scrollTop = Math.max(0, y - 20); } return !!(b || at || known.length);
  }
  /** other: the older data, or null to stop. rows: simdata.diff's answer or its list of changes. Traces are matched by name. */
  function compare(other, m = "over", rows = null, called = null) {
    names = called && called[0] && called[1] ? called : ["Before", "After"]; if (!other) { A = null; twin = new Map(); } else if (A?.d !== other) { A = run(other); const by = new Map(other.all.map(t => [t.name + "|" + (t.unit || ""), t.id])); twin = new Map(data.all.map(t => [t.id, by.get(t.name + "|" + (t.unit || ""))])); }
    mode = other ? m : ""; const r = Array.isArray(rows) ? rows : rows?.changes || []; changes = r.filter(q => (q.table || 0) === (data.table || 0)); const o = other?.range; full = [U(o ? Math.min(o[0], data.range[0]) : data.range[0]), U(o ? Math.max(o[1], data.range[1]) : data.range[1])]; if (!(full[1] > full[0])) full = [full[0] - .5, full[0] + .5]; v = [Math.max(full[0], v[0]), Math.min(full[1], v[1])]; if (!(v[1] > v[0])) v = [...full]; point(null); resize(); return Promise.resolve();
  }
  const recolour = () => { sheet(); legend(); if (cur) table(); if (hover != null) point(hover); need(); }, eye = new MutationObserver(recolour), dark = matchMedia("(prefers-color-scheme: dark)"), size = typeof ResizeObserver === "function" ? new ResizeObserver(() => { resize(); if (cur) table(); }) : null;
  eye.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] }); dark.addEventListener("change", recolour); size?.observe(el); sheet(); resize();
  return {
    ready: Promise.resolve(), fit, zoom, view, setView(s) { if (!s || !(s.x1 > s.x0)) return; if (s.cursors !== undefined) cursors(s.cursors || false); if (s.all) fit(); else look(U(s.x0), U(s.x1), false); },
    layers: () => (C.ink || !box.isConnected || sheet(), data.all).map(t => ({ id: t.id, name: t.name, color: digital(all.get(t.id)) ? C.hues[0] : hue.has(t.id) ? inkOf(t.id) : "", on: on.has(t.id), kind: paneOf(all.get(t.id)), unit: t.unit || "" })), setLayer,
    show, clear() { marks = null; hot = null; sticky = false; point(null); }, pins(l) { pins.set(l); need(); }, project: place, unproject, compare, resize, cursors, between,
    destroy() { dead = true; clearTimeout(wait); cancelAnimationFrame(raf); eye.disconnect(); dark.removeEventListener("change", recolour); size?.disconnect(); box.remove(); },
  };
}

/** A table with a single point (an operating point): its values as a list with a search. It answers the same calls, so the page needn't ask which it got. A value's place is its row, { id }. */
function listOf(box, data, onpick) {
  const find = css(h("input", { type: "search", "aria-label": "Search the values", placeholder: "Search" }), "width:min(320px,100%);height:34px;padding:0 10px;border:1px solid var(--edge,var(--line-2));border-radius:8px;background:var(--surface);color:var(--ink)");
  const head = h("thead"), body = h("tbody"), n = css(h("span", { role: "status" }), "color:var(--ink-2);white-space:nowrap"), td = "padding:4px 12px 4px 0;border-top:1px solid var(--line)"; let old = null, mark = null, tags = [];
  const wrap = css(h("div", { tabindex: "0", role: "region", "aria-label": data.name || "Values" }, css(h("table", null, head, body), "border-collapse:collapse;font-variant-numeric:tabular-nums;-webkit-user-select:text;user-select:text")), "position:absolute;left:0;right:0;top:54px;bottom:0;overflow:auto;padding:0 14px 14px");
  const rowOf = i => body.querySelector(`[data-i="${i}"]`), th = (c, i) => css(h("th", { scope: "col" }, c), `text-align:${i ? "right" : "left"};font-weight:400;color:var(--ink-3);padding:4px 12px 4px 0`);
  const pin = p => { const b = css(h("button", { type: "button", class: "pin" + (p.look ? " " + p.look : ""), "aria-label": p.label }, String(p.n)), "position:static;display:inline-grid;width:24px;height:24px;margin-left:8px"); b.addEventListener("click", e => { e.stopPropagation(); onpick?.({ pin: p.id }); }); return b; };
  function row(r, i, was) {
    const p = was && was.get(r[0]), name = css(h("button", { type: "button" }, r[0]), "padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer;-webkit-user-select:text;user-select:text");
    const e = h("tr", { "data-i": String(i) }, css(h("th", { scope: "row" }, name, tags.filter(t => t.at?.id === i).map(pin)), "font-weight:400;text-align:left;color:var(--ink-2);" + td), was ? css(h("td", null, p ? say(p[1], p[2], 6) : "–"), "text-align:right;color:var(--ink-2);" + td) : null, css(h("td", null, say(r[1], r[2], 6)), `text-align:right;${p && p[1] !== r[1] ? "font-weight:600;" : ""}` + td));
    if (i === mark) e.style.background = "color-mix(in oklab,var(--focus) 18%,transparent)"; e.addEventListener("click", () => { if (!String(getSelection())) onpick?.({ at: { id: i } }); }); return e;
  }
  function fill() {
    const w = find.value.trim().toLowerCase(), hit = data.values.map((r, i) => [r, i]).filter(([r]) => r[0].toLowerCase().includes(w)), was = old && new Map(old.values.map(r => [r[0], r])), at = body.contains(document.activeElement) && document.activeElement.closest("tr").dataset.i;
    n.textContent = `${hit.length} ${tr(hit.length === 1 ? "value" : "values")}`; head.replaceChildren(...was ? [h("tr", null, ["Name", "Before", "After"].map(th))] : []); body.replaceChildren(...hit.slice(0, 2000).map(([r, i]) => row(r, i, was))); if (at) rowOf(at)?.querySelector("button").focus({ preventScroll: true });
  }
  find.addEventListener("input", fill); box.append(css(h("div", null, find, n), "position:absolute;left:14px;right:14px;top:10px;display:flex;gap:12px;align-items:center"), wrap); fill(); const nil = () => {};
  return {
    ready: Promise.resolve(), fit: nil, zoom: nil, view: () => ({ find: find.value, top: wrap.scrollTop }), setView(s) { if (s?.find != null) { find.value = s.find; fill(); wrap.scrollTop = s.top || 0; } }, layers: () => [], setLayer: nil, cursors: nil, between: () => null, resize: nil, unproject: () => null,
    show({ at, ids } = {}) { const i = ids?.length ? ids[0] : at?.id; if (!data.values[i]) return false; mark = i; if (!rowOf(i)) find.value = ""; fill(); rowOf(i)?.scrollIntoView({ block: "nearest" }); return true; }, clear() { mark = null; fill(); }, pins(l) { tags = l || []; fill(); },
    project(at) { const e = rowOf(at?.id); if (!e) return null; const a = e.getBoundingClientRect(), b = box.getBoundingClientRect(); return [a.left - b.left + 60, a.bottom - b.top]; }, compare(o) { old = o?.values ? o : null; fill(); return Promise.resolve(); }, destroy() { box.remove(); },
  };
}
