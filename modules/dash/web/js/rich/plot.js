// The plot fence (formulas, with sliders) and the chart fence (a small header plus csv). All own code: formulas go through
// formula.js, the drawing is built node by node, and colours come from CSS classes so it follows the theme by itself.
// Each panel has one y axis and at most three series: a different unit gets its own panel below, on the same x.
import { h, s, lit } from "../core/dom.js";
import { figure } from "./figure.js";
import { sigOf } from "./math.js";
import { compile, constant, usesTrig } from "./formula.js";
import { parseCsv, numOf } from "./table.js";

const SAMPLES = 400, MAX_SRC = 500000, MAX_ROWS = 20000, MAX_SERIES = 12, MAX_PARAMS = 8, MAX_DEFS = 24, PER_PANEL = 4, MAX_STACK = 8;
const VALS = new Map();
const valsOf = k => { let v = VALS.get(k); if (!v) { VALS.set(k, v = {}); if (VALS.size > 200) VALS.delete(VALS.keys().next().value); } return v; };

// ---- numbers and ticks ----
const SUF = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "u"], [1e-9, "n"], [1e-12, "p"]];
export function fmt(v) {
  if (!isFinite(v)) return "–";
  if (v === 0) return "0";
  const a = Math.abs(v), [k, u] = SUF.find(x => a >= x[0] * 0.9995) || [1, ""];
  if (a >= 1e15 || a < 1e-13) return v.toExponential(1);
  return String(+(v / k).toPrecision(3)) + u;
}
function linTicks(lo, hi, n = 5) {
  const raw = (hi - lo) / n || 1, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map(x => x * mag).find(x => x >= raw * 0.999);
  const out = []; for (let v = Math.ceil(lo / st - 1e-9) * st; v <= hi + st * 1e-9 && out.length < 40; v += st) out.push(Math.abs(v) < st * 1e-9 ? 0 : v);
  return out;
}
function logTicks(lo, hi) {
  const a = Math.ceil(Math.log10(lo) - 1e-9), b = Math.floor(Math.log10(hi) + 1e-9), st = Math.max(1, Math.ceil((b - a) / 8));
  const out = []; for (let d = a; d <= b; d += st) out.push(10 ** d);
  return out.length > 1 ? out : linTicks(lo, hi);
}
/** A y range that ignores a few wild points, such as a pole shooting to 1e12, unless they are all there is. */
export function yRange(vals) {
  const f = vals.filter(isFinite).sort((a, b) => a - b); if (!f.length) return null;
  let lo = f[0], hi = f[f.length - 1];
  const p = q => f[Math.floor((f.length - 1) * q)], a = p(0.02), b = p(0.98);
  if (b > a && hi - lo > 12 * (b - a)) { lo = a; hi = b; }
  if (lo === hi) { const d = Math.abs(lo) * 0.1 || 1; lo -= d; hi += d; }
  const m = (hi - lo) * 0.06;
  return [lo - m, hi + m];
}

/** A data chart's axis starts at 0 when its values all sit on one side of 0 and nearer to it than half their own spread, so growth from $1000 reads from the bottom; 990 to 1010 keeps its tight axis. */
function toZero(r, vals) {
  const f = vals.filter(isFinite); if (!f.length) return r;
  const mn = Math.min(...f), mx = Math.max(...f), half = (mx - mn) / 2;
  if (mn >= 0 && mn <= half) return [0, r[1]];
  if (mx <= 0 && -mx <= half) return [r[0], 0];
  return r;
}

// ---- the header line grammar ----
const range = t => { const m = /^(\S+?)\.\.(\S+)$/.exec(t); if (!m) throw new Error(`"${t}" should look like 1k..10M`); const r = [constant(m[1]), constant(m[2])]; if (!(r[0] < r[1])) throw new Error(`The range ${t} runs backwards`); return r; };

export function parsePlot(src) {
  const P = { title: null, x: null, params: [], defs: [], ys: [], marks: [], deg: true };
  for (const raw of src.split("\n")) {
    let l = raw.trim(); if (!l || l[0] === "#") continue;
    // "param r 1..10 = 5 %" and "def g = ..." are read as if the colon were there: agents leave it out.
    const sp = l.indexOf(" "), word = l.slice(0, sp);
    if ((word === "param" || word === "def") && l.slice(sp).trim()[0] !== ":") l = word + ": " + l.slice(sp + 1);
    const m = /^(title|x|param|def|y|mark|angle)\s*:\s*(.*)$/.exec(l);
    if (!m) throw new Error(`"${l.slice(0, 40)}" isn't a line a plot can use`);
    const [, key, v] = m;
    if (key === "title") P.title = v;
    else if (key === "angle") { if (v !== "rad" && v !== "deg") throw new Error("angle: is deg or rad"); P.deg = v === "deg"; }
    else if (key === "x") {
      const w = v.split(/\s+/), log = w[w.length - 1] === "log"; if (log) w.pop();
      if (w.length < 2 || w.length > 3) throw new Error("x: wants a name, a range, and maybe a unit and log");
      const [lo, hi] = range(w[1]); if (log && lo <= 0) throw new Error("A log axis has to start above 0");
      P.x = { name: w[0], lo, hi, unit: w[2] || "", log };
    } else if (key === "param") {
      const pm = /^(?=.*$)([A-Za-z_]\w*)\s+(\S+)\s*=\s*(\S+)(?:\s+(.*))?$/.exec(v); if (!pm) throw new Error("param: looks like: fc 60k..300k = 120k Hz");
      const [lo, hi] = range(pm[2]), w = (pm[4] || "").split(/\s+/).filter(Boolean), log = w[w.length - 1] === "log"; if (log) w.pop();
      if (log && lo <= 0) throw new Error("A log slider has to start above 0");
      P.params.push({ name: pm[1], lo, hi, def: Math.min(hi, Math.max(lo, constant(pm[3]))), unit: w.join(" "), log });
    } else if (key === "def") {
      const dm = /^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(v); if (!dm) throw new Error("def: looks like: g = tan(pm/2 + 45)");
      P.defs.push({ name: dm[1], text: dm[2] });
    } else if (key === "y") {
      const i = v.indexOf("="); if (i < 1) throw new Error("y: looks like: phase deg = -180 + atan(f)");
      const w = v.slice(0, i).trim().split(/\s+/), unit = w.length > 1 ? w.pop() : "";
      P.ys.push({ name: w.join(" "), unit, text: v.slice(i + 1).trim() });
    } else if (key === "mark") {
      for (const part of v.split(",")) {
        const mm = /^\s*([xy])\s*=\s*(\S+)\s*$/.exec(part); if (!mm) throw new Error("mark: looks like: y=0, x=100k");
        P.marks.push({ axis: mm[1], at: constant(mm[2]) });
      }
    }
  }
  if (!P.x) throw new Error("It needs an x: line.");
  if (!P.ys.length) throw new Error("It needs a y: line.");
  if (P.ys.length > MAX_SERIES || P.params.length > MAX_PARAMS || P.defs.length > MAX_DEFS) throw new Error("It has too many lines to draw.");
  // Each def sees only what comes before it, so a formula can't refer to itself.
  const names = new Set([P.x.name, ...P.params.map(p => p.name)]);
  for (const d of P.defs) { d.f = compile(d.text, names, P.deg); names.add(d.name); }
  for (const y of P.ys) y.f = compile(y.text, names, P.deg);
  P.trig = [...P.defs, ...P.ys].some(d => usesTrig(d.text));
  return P;
}

/** Sample every y of a parsed plot at these parameter values. Only numbers come out. */
export function samplePlot(P, vals) {
  const { lo, hi, log, name } = P.x, xs = [], env = Object.create(null);
  for (const p of P.params) env[p.name] = vals[p.name] ?? p.def;
  const out = P.ys.map(() => []);
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / (SAMPLES - 1), x = log ? lo * (hi / lo) ** t : lo + (hi - lo) * t;
    xs.push(x); env[name] = x;
    for (const d of P.defs) env[d.name] = d.f(env);
    P.ys.forEach((y, k) => out[k].push(y.f(env)));
  }
  return { xs, ys: out };
}

export function splitPanels(series, per = 3) {
  const panels = [];
  for (const sr of series) {
    let p = panels.find(q => q.unit === sr.unit && q.series.length < per);
    if (!p) panels.push(p = { unit: sr.unit, series: [], range: null });
    p.series.push(sr);
  }
  return panels;
}

// Panels of one unit read on one scale, so a bar in the second is not taller only for standing there. A panel that would shrink to under a fifth keeps its own.
export function sameScale(panels) {
  for (const unit of new Set(panels.map(q => q.unit))) {
    const P = panels.filter(q => q.unit === unit && q.range), all = [Math.min(...P.map(q => q.range[0])), Math.max(...P.map(q => q.range[1]))];
    if (P.length > 1 && P.every(q => q.range[1] - q.range[0] >= (all[1] - all[0]) / 5)) for (const q of P) q.range = all;
  }
}
// The fourth in a panel is drawn in ink: no fourth hue stays apart from the three for every reader.
const tone = (k, type) => (k === 3 && type !== "stack" ? "i" : k);

// ---- drawing: one svg, the panels stacked on one x ----
const axisLabel = a => a.name + (a.unit ? ` (${a.unit})` : "");
// A money or percent unit goes on the tick itself ($15k, 40%), so the axis reads without the legend.
const PRE = new Set(["$", "£", "€", "¥", "₹", "US$", "C$", "A$"]);
// 0.3 of a dollar, a percent or a bare number is written 0.3: "$300m" reads as millions. A physical unit keeps its 300m.
const plain = f => v => { const a = Math.abs(v); return a >= 0.001 && a < 1 ? String(+v.toPrecision(3)) : f(v); };
export const tickOf = (unit, g = fmt, f = unit && unit !== "%" && !PRE.has(unit) ? g : plain(g)) => PRE.has(unit) ? v => (v < 0 ? "-" + unit + f(-v) : unit + f(v)) : unit === "%" ? v => f(v) + "%" : f;
// an end value is read as an answer, so it keeps more digits than a tick: 14,974 rather than 15k
export const fmtEnd = v => { const a = Math.abs(v); return a >= 1000 && a < 1e7 ? Math.round(v).toLocaleString("en-US") : a >= 1 && a < 1000 ? String(+v.toPrecision(4)) : fmt(v); };
// the hover readout: money and percent read as on the axis ($1,150, 40%), other units follow the number
const readOf = unit => !unit || PRE.has(unit) || unit === "%" ? tickOf(unit, fmtEnd) : v => fmt(v) + (unit ? " " + unit : "");
/** Where each line's end value goes: by its last point, nudged apart so two close ends don't overprint. */
export function endLabels(ends, gap = 13, top = -Infinity, bottom = Infinity) {
  const o = ends.map((e, i) => ({ ...e, i, ty: e.y })).sort((a, b) => a.ty - b.ty);
  for (let k = 1; k < o.length; k++) if (o[k].ty - o[k - 1].ty < gap) o[k].ty = o[k - 1].ty + gap;
  const over = o.length ? o[o.length - 1].ty - bottom : 0;
  if (over > 0) for (const e of o) e.ty -= over;
  for (const e of o) e.ty = Math.max(top, e.ty);
  return o.sort((a, b) => a.i - b.i);
}

// A legend wraps onto more rows when its names don't fit on one, as a stack of eight can need.
function legendRows(series, pw, L, unitless) {
  const many = series.length > 1, sw = many ? 23 : 0, at = []; let lx = L, row = 0;
  for (const sr of series) {
    const label = sr.name + (sr.unit && !unitless ? ` (${sr.unit})` : ""), w = sw + wide(label) * 6.6 / CHW;
    if (lx > L && lx + w > L + pw) { lx = L; row++; }
    at.push({ label, x: lx, row, sw }); lx += w + 16;
  }
  return { at, rows: row + 1 };
}
// What a stacked bar adds up to at each x: positives pile up from 0, negatives down from it.
export function stackSums(series, n) {
  const pos = [], neg = [], tot = [];
  for (let i = 0; i < n; i++) { let p = 0, q = 0, any = false; for (const sr of series) { const v = sr.vals[i]; if (!isFinite(v)) continue; any = true; if (v >= 0) p += v; else q += v; } pos.push(p); neg.push(q); tot.push(any ? p + q : NaN); }
  return { pos, neg, tot };
}

// The names under the bars. Every bar keeps its whole name over up to three lines where it has the room (a long word may break); with more bars
// than that, every second, third... bar is named, and a tap on any bar says its name.
const CHW = 6.2, wide = t => [...t].reduce((n, ch) => n + (ch > "\u2e7f" ? 11 : CHW), 0);
function wrapName(t, room, cut) {
  const out = []; let line = "";
  for (let w of t.split(/\s+/)) {
    if (line && wide(line + " " + w) <= room) { line += " " + w; continue; }
    if (line) out.push(line);
    while (wide(w) > room) {
      if (!cut || !/\p{L}/u.test(w)) return null;
      let k = 1; while (wide(w.slice(0, k + 1)) <= room - CHW) k++;
      out.push(w.slice(0, k) + (w[k - 1] > "\u2e7f" ? "" : "-")); w = w.slice(k);
    }
    line = w;
  }
  return out.concat(line || []);
}
/** names: a list of lines per bar, null for a bar left unnamed. W is the drawing's width, L where the bars start, pw the width they share. */
export function barNames(labels, W, L, pw) {
  const step = pw / labels.length, on = labels.map(t => String(t).trim());
  for (let every = 1; every <= labels.length; every++) {
    const room = step * every - 4; if (room < 6 * CHW) continue;
    const got = on.map((t, i) => (i % every ? null : wrapName(t, room, every === 1)));
    if (got.every((g, i) => i % every || (g && g.length <= 3 && L + step * (i + 0.5) + Math.max(0, ...g.map(wide)) / 2 <= W))) return got;
  }
  const every = Math.max(1, Math.ceil(labels.length * 64 / pw));
  return on.map((t, i) => (i % every ? null : [t.length > 10 ? t.slice(0, 9) + "…" : t]));
}

// How much bigger than usual the page's letters are (--big on html, set by the page that grows). A drawing grows whole: laid out for a box that much smaller, then shown that much larger.
const bigger = el => Math.max(1, parseFloat(getComputedStyle(el).getPropertyValue("--big")) || 1);
globalThis.addEventListener?.("letters", () => { for (const e of document.querySelectorAll(".rc-plotb")) e.redraw?.(); });

function drawChart(box, c) {
  const k = bigger(box), room = box.clientWidth || 600, W = Math.max(k > 1 ? 200 : 280, Math.round(room / k)), z = c.zoom = k > 1 ? room / W : 1, L = 56, R = 14, panelH = c.panels.length > 1 ? 150 : 210, gap = 10, pw = W - L - R;
  const names = c.x.labels ? barNames(c.x.labels, W, L, pw) : [], more = 13 * (Math.max(1, ...names.map(g => (g ? g.length : 0))) - 1), bottom = 40 + more;
  const legs = c.panels.map(P => legendRows(P.series, pw, L, c.type === "stack" && (PRE.has(P.unit) || P.unit === "%"))), top = 24 + 16 * (Math.max(...legs.map(g => g.rows)) - 1);
  const H = c.panels.length * (panelH + top + gap) - gap + bottom;
  const root = s("svg", { width: W * z, height: H * z, viewBox: `0 0 ${W} ${H}`, class: "rc-plotsvg", role: "img", "aria-label": c.alt });
  const { x } = c, sx = x.log ? v => L + (Math.log(v / x.lo) / Math.log(x.hi / x.lo)) * pw : v => L + ((v - x.lo) / (x.hi - x.lo)) * pw;
  const xt = x.labels ? [] : x.log ? logTicks(x.lo, x.hi) : linTicks(x.lo, x.hi, Math.max(3, Math.floor(pw / 90)));
  c.geom = [];
  c.panels.forEach((P, pi) => {
    const y0 = pi * (panelH + top + gap) + top, r = P.range, sy = v => y0 + panelH - ((v - r[0]) / (r[1] - r[0])) * panelH;
    c.geom.push({ y0, panelH, sy, P });
    root.append(s("rect", { class: "g-frame", x: L, y: y0, width: pw, height: panelH }));
    const yt = linTicks(r[0], r[1], 4);
    const tick = tickOf(P.unit);
    for (const v of yt) {
      root.append(s("path", { class: "g-grid", d: `M${L} ${sy(v).toFixed(1)}H${L + pw}` }));
      root.append(s("text", { class: "g-tick", x: L - 7, y: sy(v) + 4, "text-anchor": "end" }, tick(v)));
    }
    for (const v of xt) root.append(s("path", { class: "g-grid g-gx", d: `M${sx(v).toFixed(1)} ${y0}V${y0 + panelH}` }));
    root.append(s("path", { class: "g-axis", d: `M${L} ${y0 + panelH}H${L + pw}` }));
    // above the panel: a lone series is simply named; several get a legend, so nothing rests on colour alone
    const lg = legs[pi], ly = y0 - (lg.rows - 1) * 16;
    lg.at.forEach(({ label, x: lx, row, sw }, k) => {
      const y = ly + row * 16;
      if (sw) root.append(c.type === "bar" || c.type === "stack" ? s("rect", { class: `g-f${tone(k, c.type)}`, x: lx, y: y - 14, width: 10, height: 10, rx: 2 }) : s("path", { class: `g-s${tone(k, c.type)}`, d: `M${lx} ${y - 9}h18` }));
      root.append(s("text", { class: "g-lab", x: lx + sw, y: y - 5 }, lit(label)));
    });
    const clip = s("svg", { x: L, y: y0, width: pw, height: panelH, viewBox: `${L} ${y0} ${pw} ${panelH}` });
    for (const m of c.marks) {
      if (m.axis === "y" && m.at >= r[0] && m.at <= r[1]) clip.append(s("path", { class: "g-mark", d: `M${L} ${sy(m.at).toFixed(1)}H${L + pw}` }));
      if (m.axis === "x" && m.at >= x.lo && m.at <= x.hi && (!x.log || m.at > 0)) clip.append(s("path", { class: "g-mark", d: `M${sx(m.at).toFixed(1)} ${y0}V${y0 + panelH}` }));
    }
    if (c.type === "bar") {
      const n = P.series.length, step = pw / c.xs.length, bw = Math.max(2, Math.min(36, (step - 4) / n - 2));
      const base = sy(Math.max(r[0], Math.min(r[1], 0)));
      P.series.forEach((sr, k) => sr.vals.forEach((v, i) => {
        if (!isFinite(v)) return;
        const bx = L + step * i + (step - n * (bw + 2) + 2) / 2 + k * (bw + 2), by = sy(v);
        clip.append(s("rect", { class: `g-f${tone(k, c.type)}`, x: bx.toFixed(1), y: Math.min(by, base).toFixed(1), width: bw.toFixed(1), height: Math.max(1, Math.abs(by - base)).toFixed(1), rx: Math.min(3, bw / 2) }));
      }));
    } else if (c.type === "stack") {
      // one bar per x, each series a slice of it in its own colour, the bar's total over it
      const n = c.xs.length, step = pw / n, bw = Math.max(2, Math.min(56, step * 0.68)), { pos, tot } = stackSums(P.series, n);
      const up = new Array(n).fill(0), down = new Array(n).fill(0), totOf = tickOf(P.unit, fmtEnd);
      const fits = tot.every(v => !isFinite(v) || totOf(v).length * 6.4 <= step - 2);
      P.series.forEach((sr, k) => sr.vals.forEach((v, i) => {
        if (!isFinite(v) || v === 0) return;
        const from = v > 0 ? up[i] : down[i], to = from + v; if (v > 0) up[i] = to; else down[i] = to;
        const a = sy(from), b = sy(to), bx = L + step * i + (step - bw) / 2;
        clip.append(s("rect", { class: `g-f${k} g-seg`, x: bx.toFixed(1), y: Math.min(a, b).toFixed(1), width: bw.toFixed(1), height: Math.max(0.5, Math.abs(a - b)).toFixed(1) }));
      }));
      if (fits) tot.forEach((v, i) => { if (isFinite(v)) root.append(s("text", { class: "g-end g-tot", x: (L + step * (i + 0.5)).toFixed(1), y: (sy(pos[i]) - 5).toFixed(1), "text-anchor": "middle" }, totOf(v))); });
    } else P.series.forEach((sr, k) => {
      if (c.type === "scatter") sr.vals.forEach((v, i) => { if (isFinite(v)) clip.append(s("circle", { class: `g-f${tone(k, c.type)}`, cx: sx(c.xs[i]).toFixed(1), cy: sy(v).toFixed(1), r: 4 })); });
      else {
        let d = "", pen = false;
        sr.vals.forEach((v, i) => { if (!isFinite(v)) { pen = false; return; } d += (pen ? "L" : "M") + sx(c.xs[i]).toFixed(1) + " " + sy(v).toFixed(1); pen = true; });
        clip.append(s("path", { class: `g-s${tone(k, c.type)}`, d }));
      }
    });
    root.append(clip);
    // a line's end value is the number most asks are after (what it comes to), so it sits by the line's last point
    if (c.type === "line") {
      const ends = [];
      P.series.forEach((sr, k) => { for (let i = sr.vals.length - 1; i >= 0; i--) { const v = sr.vals[i]; if (isFinite(v)) { if (v >= r[0] && v <= r[1] && i >= (sr.vals.length - 1) * 0.9) ends.push({ k, v, x: sx(c.xs[i]), y: sy(v) }); break; } } });
      // an end the layout had to push away from its point would read as another line's, so it is left to the hover readout
      for (const e of endLabels(ends, 13, y0 + 10, y0 + panelH - 4).filter(e => Math.abs(e.ty - e.y) <= 7)) {
        root.append(s("circle", { class: `g-f${tone(e.k, c.type)}`, cx: e.x.toFixed(1), cy: e.y.toFixed(1), r: 3 }));
        root.append(s("text", { class: "g-end", x: (e.x - 6).toFixed(1), y: (e.ty - 6).toFixed(1), "text-anchor": "end" }, tickOf(P.unit, fmtEnd)(e.v)));
      }
    }
    if (pi === c.panels.length - 1) {
      if (x.labels) {
        names.forEach((g, i) => { const at = L + (pw / names.length) * (i + 0.5);
          if (g) root.append(s("text", { class: "g-tick", x: at, y: y0 + panelH + 16, "text-anchor": "middle" }, g.map((t, k) => s("tspan", { x: at, dy: k ? 13 : 0 }, lit(t))))); });
      } else for (const v of xt) root.append(s("text", { class: "g-tick", x: sx(v), y: y0 + panelH + 16, "text-anchor": "middle" }, (x.log || x.unit ? fmt : tickOf(""))(v)));
      if (x.name) root.append(s("text", { class: "g-lab", x: L + pw / 2, y: y0 + panelH + 34 + more, "text-anchor": "middle" }, lit(axisLabel(x))));
    }
  });
  const cross = s("g", { class: "g-hover" }); root.append(cross);
  c.sx = sx; c.L = L; c.pw = pw; c.cross = cross;
  return root;
}

function nearest(c, px) {
  if (c.type === "bar" || c.type === "stack") return Math.max(0, Math.min(c.xs.length - 1, Math.floor((px - c.L) / (c.pw / c.xs.length))));
  let lo = 0, hi = c.xs.length - 1;
  if (c.sorted) { while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.sx(c.xs[m]) < px) lo = m; else hi = m; } return Math.abs(c.sx(c.xs[lo]) - px) < Math.abs(c.sx(c.xs[hi]) - px) ? lo : hi; }
  let best = 0, bd = Infinity; c.xs.forEach((v, i) => { const d = Math.abs(c.sx(v) - px); if (d < bd) { bd = d; best = i; } });
  return best;
}

function hoverable(host, c, read) {
  const clear = () => { c.cross?.replaceChildren(); read.textContent = c.hint; read.dataset.idle = ""; };
  host.onpointerdown = host.onpointermove = e => {   // a finger never hovers: its tap reads the bar, and the words stay when it lifts
    const svg = host.querySelector("svg"); if (!svg || !c.geom) return;
    const rect = svg.getBoundingClientRect(), px = (e.clientX - rect.left) / c.zoom;
    if (px < c.L || px > c.L + c.pw) return clear();
    const i = nearest(c, px), X = c.type === "bar" || c.type === "stack" ? c.L + (c.pw / c.xs.length) * (i + 0.5) : c.sx(c.xs[i]), bits = [];
    bits.push(`${c.x.name || "x"} = ${c.x.labels ? c.x.labels[i] : (c.x.log || c.x.unit ? fmt : tickOf(""))(c.xs[i])}${c.x.unit ? " " + c.x.unit : ""}`);
    const kids = [];
    for (const g of c.geom) {
      kids.push(s("path", { class: "g-cross", d: `M${X.toFixed(1)} ${g.y0}V${g.y0 + g.panelH}` }));
      g.P.series.forEach((sr, k) => {
        const v = sr.vals[i]; bits.push(`${sr.name} = ${readOf(sr.unit)(v)}`);
        if (isFinite(v) && v >= g.P.range[0] && v <= g.P.range[1] && c.type !== "bar" && c.type !== "stack") kids.push(s("circle", { class: `g-f${tone(k, c.type)} g-ring`, cx: X.toFixed(1), cy: g.sy(v).toFixed(1), r: 4.5 }));
      });
      if (c.type === "stack") { const t = stackSums(g.P.series, c.xs.length).tot[i]; bits.push(`total = ${readOf(g.P.unit)(t)}`); }
    }
    c.cross.replaceChildren(...kids); read.textContent = bits.join("  ·  "); delete read.dataset.idle;
  };
  host.onpointerleave = e => { if (e.pointerType !== "touch") clear(); };
}

/** The frame around a drawing, once the data is ready: redraws on resize and keeps the readout under it. */
export function mount(c, extras = []) {
  const plot = h("div", { class: "rc-plotb" }), read = h("div", { class: "rc-plotread", "aria-live": "off", "data-idle": "" }, c.hint);
  const redraw = plot.redraw = () => { plot.replaceChildren(drawChart(plot, c)); };
  const wrap = h("div", null, plot, read, ...extras);
  hoverable(plot, c, read);
  let w = 0;
  const ro = new ResizeObserver(() => {
    if (!plot.isConnected) return ro.disconnect();
    const n = plot.clientWidth; if (n && Math.abs(n - w) > 2) { w = n; redraw(); }
  });
  ro.observe(plot);
  return { wrap, plot, redraw };
}

// ---- the plot fence ----
function sliderOf(p, value, on) {
  const toT = v => (p.log ? Math.log(v / p.lo) / Math.log(p.hi / p.lo) : (v - p.lo) / (p.hi - p.lo)) * 1000;
  const fromT = t => (p.log ? p.lo * (p.hi / p.lo) ** (t / 1000) : p.lo + (p.hi - p.lo) * t / 1000);
  const text = v => fmt(v) + (p.unit ? " " + p.unit : "");
  const out = h("output", null, text(value));
  const input = h("input", { type: "range", min: 0, max: 1000, step: 1, value: Math.round(toT(value)), "aria-label": p.name, "aria-valuetext": text(value), oninput: (e, n) => {
    const v = fromT(+n.value); out.textContent = text(v); n.setAttribute("aria-valuetext", text(v)); on(v);
  } });
  return { row: h("div", { class: "rc-param" }, h("label", null, lit(p.name)), input, out), set: v => { input.value = Math.round(toT(v)); input.setAttribute("aria-valuetext", text(v)); out.textContent = text(v); } };
}

const titleOf = (src, given) => { const m = /^\s*title\s*:\s*(.+)$/m.exec(src.slice(0, 2000)); return given || (m ? m[1].trim() : null); };

export function plotFigure(code, { title }) {
  const key = sigOf("plot\0" + code), vals = valsOf(key); let P = null;
  const said = () => (P?.params.length ? "\n\nwith " + P.params.map(p => `${p.name} = ${fmt(vals[p.name] ?? p.def)}${p.unit ? " " + p.unit : ""}`).join(", ") : "");
  return figure({
    kind: "plot", label: "plot", title: titleOf(code, title), src: code, reserve: 300,
    ask: () => "```plot\n" + code + "\n```" + said(),
    draw: () => {
      if (code.length > MAX_SRC) throw new Error("It's too long.");
      P = parsePlot(code);
      const all = () => samplePlot(P, vals), first = all();
      if (!first.ys.some(y => y.some(isFinite))) throw new Error("Its formulas give no numbers over this range.");
      const series = P.ys.map((y, k) => ({ name: y.name, unit: y.unit, vals: first.ys[k] }));
      const c = { type: "line", x: P.x, xs: first.xs, sorted: true, marks: P.marks, panels: splitPanels(series, PER_PANEL), hint: "Move over the plot to read values.",
        alt: `Plot of ${P.ys.map(y => y.name).join(", ")} against ${P.x.name}` };
      const fit = () => { for (const q of c.panels) q.range = grow(q.range, yRange(q.series.flatMap(x => x.vals))) || [-1, 1]; sameScale(c.panels); };
      // Slider moves only widen the axes, so a curve visibly moves instead of the axes following it. Reset starts them again.
      const grow = (a, b) => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.max(a[1], b[1])]);
      fit();
      let queued = false, m;
      const update = () => { if (queued) return; queued = true; requestAnimationFrame(() => {
        queued = false; const d = all(); series.forEach((x, k) => { x.vals = d.ys[k]; }); fit(); m.redraw();
      }); };
      const sliders = P.params.map(p => ({ p, ...sliderOf(p, vals[p.name] ?? p.def, v => { vals[p.name] = v; update(); }) }));
      const notes = [];
      if (P.params.length) notes.push(h("button", { type: "button", class: "rc-t", onclick: () => {
        for (const x of sliders) { delete vals[x.p.name]; x.set(x.p.def); }
        for (const q of c.panels) q.range = null; update();
      } }, "Reset"));
      if (P.trig) notes.push(h("span", { class: "rc-trig" }, P.deg ? "sin, cos, tan and atan work in degrees here." : "sin, cos, tan and atan work in radians here."));
      m = mount(c, sliders.length || notes.length ? [h("div", { class: "rc-params" }, ...sliders.map(x => x.row), notes.length ? h("div", { class: "rc-paramsn" }, ...notes) : null)] : []);
      return { own: m.wrap };
    },
  });
}

// ---- the chart fence: header lines, then csv with a heading row ----
// A heading that ends in a money or percent unit in brackets, "5% a year ($)", gives its column that unit, so the ticks read $15k. Other brackets stay part of the name: "Sales (2024)" is not a unit.
const headUnit = n => { const m = /^(.*\S)\s*\(\s*(\S+?)\s*\)$/.exec(n); return m && (PRE.has(m[2]) || m[2] === "%") ? { name: m[1], unit: m[2] } : { name: n, unit: "" }; };
// With no unit on any column, a title that names an amount of money ("$1000 growing at 5%") says the lines are money.
const MONEY = /(US\$|C\$|A\$|[$£€¥₹])\s?\d/;
export const titleUnit = (series, title) => { const m = !series.some(q => q.unit) && MONEY.exec(title || ""); return m ? series.map(q => ({ ...q, unit: m[1] })) : series; };
// Agents also write the title as a bare first line, and rows split by spaces under a comma heading. Both are read as meant.
const HEADS = ["title", "x", "y", "type", "mark"];
// A title may hold a comma of its own, "Compound vs simple, $1,000 at 5%": then the line under it is the heading, as wide as every row after it.
function overHeading(a, src) {
  const r = parseCsv(src.slice(src.indexOf(a) + a.length)), n = r[1]?.length;
  return r.length > 2 && (r[0].length === n || quoted(r[0]).length === n) && r.slice(1).every(w => w.length === n && w.slice(1).some(t => isFinite(numOf(t)))) && (parseCsv(a)[0].length !== n || (a.includes(", ") && !quoted(r[0]).some(t => t[0] === " ")));
}
function bareTitle(src) {
  const [a, b] = src.split("\n").map(l => l.trim()).filter(l => l && !(l.includes(":") && HEADS.includes(l.split(":")[0].trim())));
  if (!a || !b || a.includes("\t") || !b.includes(",") || !b.split(",").every(t => !isFinite(numOf(t)))) return null;
  return !a.includes(",") || overHeading(a, src) ? a : null;
}
function spacedRows(rows) {
  const n = rows[0]?.length;
  if (!(n >= 2) || !rows.slice(1).every(r => r.length === 1)) return rows;
  const cut = rows.slice(1).map(r => { const w = r[0].split(" ").filter(Boolean); return [w.slice(0, w.length - n + 1).join(" "), ...w.slice(w.length - n + 1)]; });
  return cut.every(r => r[0] && r.length === n && r.slice(1).every(t => isFinite(numOf(t)))) ? [rows[0], ...cut] : rows;
}

// A comma inside a name or a number makes a row one cell too wide. Read as meant where that is the only way to read it, refused with the row where it isn't:
// a value would else sit silently under the wrong heading.
const three = t => /^\d\d\d$/.test(t), thousands = t => { const [a, ...r] = t.trim().split("."), g = a.split(","); return r.length < 2 && g.length > 1 && /^-?\d\d?\d?$/.test(g[0]) && g.slice(1).every(three); };
const heal = w => w.reduce((o, t) => { const j = o[o.length - 1] + "," + t.trim(); if (o.length && thousands(j)) o[o.length - 1] = j; else o.push(t); return o; }, []);
const bare = w => w.map(t => (thousands(t) ? t.replaceAll(",", "") : t));
const quoted = w => w.reduce((o, t) => { const l = o[o.length - 1]; if (o.length && (l.split('"').length & 1) === 0) o[o.length - 1] = l + "," + t; else o.push(t); return o; }, []);
function wholeRows(rows) {
  let [head, ...data] = rows; if (!data.length) return rows;
  const n = data[0].length;
  if (n < head.length && data.every(w => w.length === n)) {
    const h = quoted(head); if (h.length !== n) throw new Error(`Its heading has ${head.length} names and every row has ${n} cells. A name with a comma in it goes in "quotes".`);
    head = h;
  }
  return [head, ...data.map((w, i) => {
    if (w.length <= head.length || w.slice(head.length).every(t => !t.trim())) return bare(w);
    const g = heal(w); if (g.length !== head.length) throw new Error(`Row ${i + 1} has ${w.length} cells and the heading has ${head.length}. Write 1,000 as 1000, and put a name with a comma in "quotes".`);
    return bare(g);
  })];
}

export function parseChart(src) {
  const lines = src.split("\n"), H = { title: null, x: null, ys: [], type: null, marks: [] }; let i = 0;
  for (; i < lines.length; i++) {
    const l = lines[i].trim(); if (!l) continue;
    const m = /^(title|x|y|type|mark)\s*:\s*(.*)$/.exec(l); if (!m) break;
    const [, key, v] = m;
    if (key === "title") H.title = v;
    else if (key === "type") { if (!["line", "bar", "scatter", "stack"].includes(v)) throw new Error("type: is line, bar, stack or scatter"); H.type = v; }
    else if (key === "mark") for (const part of v.split(",")) { const mm = /^\s*([xy])\s*=\s*(\S+)\s*$/.exec(part); if (!mm) throw new Error("mark: looks like: y=0, x=100k"); H.marks.push({ axis: mm[1], at: constant(mm[2]) }); }
    else { const w = v.split(/\s+/), log = w[w.length - 1] === "log"; if (log) w.pop(); const col = { name: w[0], unit: w.slice(1).join(" "), log }; if (key === "x") H.x = col; else H.ys.push(col); }
  }
  const bare = H.title ? null : bareTitle(src);
  if (bare) i = lines.findIndex(l => l.trim() === bare) + 1;
  const body = lines.slice(i).join("\n").trimStart(), rows = wholeRows(spacedRows(parseCsv(body, body.split("\n", 1)[0].includes("\t") ? "\t" : ",")));
  if (rows.length < 2) throw new Error("It needs a heading row and some data.");
  if (rows.length > MAX_ROWS) throw new Error(`It's over ${MAX_ROWS} rows.`);
  const head = rows[0].map(t => t.trim()), data = rows.slice(1), at = n => { const k = head.indexOf(n); if (k < 0) throw new Error(`There's no column called ${n}`); return k; };
  const xi = H.x ? at(H.x.name) : 0;
  const ycols = H.ys.length ? H.ys : head.map((n, k) => ({ ...headUnit(n), k })).filter((_, k) => k !== xi);
  if (!ycols.length) throw new Error("It needs a column to plot.");
  if (ycols.length > MAX_SERIES) throw new Error("It has too many columns to draw.");
  const rawx = data.map(r => (r[xi] ?? "").trim()), xn = rawx.map(numOf), numeric = xn.every(isFinite);
  const series = ycols.map(y => { const k = y.k ?? at(y.name); return { name: y.name, unit: y.unit || "", vals: data.map(r => numOf(r[k] ?? "")) }; });
  if (!series.some(q => q.vals.some(isFinite))) throw new Error("Its columns have no numbers in them.");
  // "$120" or "5%" in a cell would leave a gap nobody is told of
  ycols.forEach((y, j) => { const k = y.k ?? at(y.name), i = data.findIndex((r, i) => /\d/.test(r[k] ?? "") && !isFinite(series[j].vals[i])); if (i >= 0) throw new Error(`"${data[i][k].trim().slice(0, 24)}" under ${y.name} isn't a plain number. Put the unit in the heading, like "price ($)".`); });
  return { H, xi, head, rawx, xn, numeric, series };
}

export function chartFigure(code, { title }) {
  const named = titleOf(code, title) || (code.length > MAX_SRC ? null : bareTitle(code));
  return figure({
    kind: "chart", label: "chart", title: named, src: code, reserve: 300,
    draw: () => {
      if (code.length > MAX_SRC) throw new Error("It's too long.");
      const d = parseChart(code), log = !!d.H.x?.log, name = d.H.x?.name || d.head[d.xi], unit = d.H.x?.unit || "";
      const type = d.H.type || (d.numeric ? "line" : "bar");
      const bars = type === "bar" || type === "stack";
      const words = !bars && !d.xn.some(isFinite);   // a line over months: evenly spaced, in the order written
      if (!d.numeric && !bars && !words) throw new Error("Its x column has words in it, so it can only be a bar chart.");
      if (bars && d.rawx.length > 200) throw new Error("That's too many bars. Use a line.");
      let x, xs, sorted = true, series = titleUnit(d.series, named);
      if (bars) { xs = d.rawx.map((_, i) => i); x = { name, unit, labels: d.rawx, lo: 0, hi: xs.length, log: false }; }
      else if (words) { xs = d.rawx.map((_, i) => i + 0.5); x = { name, unit, labels: d.rawx, lo: 0, hi: xs.length, log: false }; }
      else {
        const ord = d.xn.map((_, i) => i);
        if (type === "line") ord.sort((a, b) => d.xn[a] - d.xn[b]); else sorted = false;
        xs = ord.map(i => d.xn[i]); series = series.map(q => ({ ...q, vals: ord.map(i => q.vals[i]) }));
        let lo = Math.min(...xs), hi = Math.max(...xs);
        if (log && lo <= 0) throw new Error("A log axis needs every x above 0.");
        if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
        x = { name, unit, lo, hi, log };
      }
      // a stack adds its columns up, so they share one unit and one panel
      if (type === "stack") {
        if (series.length > MAX_STACK) throw new Error(`A stack holds at most ${MAX_STACK} columns. Add the small ones into one "Other" column.`);
        if (new Set(series.map(q => q.unit)).size > 1) throw new Error("A stack adds its columns up, so they need the same unit.");
      }
      const panels = type === "stack" ? [{ unit: series[0].unit, series, range: null }] : splitPanels(series, PER_PANEL);
      for (const q of panels) {
        if (type === "stack") {
          const { pos, neg } = stackSums(q.series, xs.length), hi = Math.max(0, ...pos), lo = Math.min(0, ...neg), m = (hi - lo) * 0.08 || 1;
          q.range = hi === lo ? [0, 1] : [lo < 0 ? lo - m : 0, hi > 0 ? hi + m : 0]; continue;
        }
        let r = yRange(q.series.flatMap(sr => sr.vals)) || [-1, 1];
        if (type === "bar") r = [Math.min(r[0], 0), Math.max(r[1], 0)];
        else r = toZero(r, q.series.flatMap(sr => sr.vals));
        q.range = r;
      }
      sameScale(panels);
      const c = { type, x, xs, sorted, marks: d.H.marks, panels, hint: "Move over the chart to read values.", alt: `${type === "stack" ? "stacked bar" : type} chart of ${series.map(q => q.name).join(", ")} against ${name}` };
      return { own: mount(c).wrap };
    },
  });
}
