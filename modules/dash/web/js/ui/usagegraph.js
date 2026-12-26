// The usage page's graph, the same on both looks: the work done over time, a bar a period, stacked by the plan that did it; and under it, on the same
// time axis, how full each plan's week is. One key for both, a readout under the pointer, and the same figures as a table.
import { h } from "../core/dom.js";
import { S, getPref, setPref } from "../core/store.js";
import { realReadings, weekNow } from "../core/model.js";
import { now, clock, dayName, hourLabel, money, LOC, HOUR, DAY } from "../core/format.js";
import { showTip, hideTip } from "./tip.js";
import { button } from "./kit.js";

// One colour a plan, in config order, so a plan keeps its own (checked with the dataviz validator, light and dark). Three of the light ones are under
// 3:1 on white: the key's names and the table carry who is who, never the colour alone.
const SLOTS = [["#2a78d6", "#3987e5"], ["#eb6834", "#d95926"], ["#1baf7a", "#199e70"], ["#eda100", "#c98500"], ["#e87ba4", "#d55181"], ["#008300", "#008300"], ["#6250d6", "#9085e9"], ["#e34948", "#e66767"]];
export const slot = i => i < SLOTS.length ? `light-dark(${SLOTS[i][0]},${SLOTS[i][1]})` : "var(--ink-3)";
const GREY = "light-dark(#8f8f94,#7d7d84)";
export const LIST = "At API list prices: what this would cost if billed per token. A measure of work, not what the plan charges.";
const LOGS = "At API list prices, from the session logs. A turn under way may not be counted yet.";   // the agent page's own words, so every language has them
const OTHER = "";   // work no plan of the list did: a Codex or API run, a login taken out since
const LINES = 8 * DAY;   // how far back the readings of each week go (dash.py Usage.view)

/** The time axis for the last `span` ms: periods that start on the person's own clock (a day's at midnight, six hours' at 6, 12, 18). */
export function periods(t, span) {
  const step = span > 14 * DAY ? DAY : span > 2 * DAY ? 6 * HOUR : HOUR, d = new Date(t);
  const last = step === DAY ? d.setHours(0, 0, 0, 0) : step === HOUR ? d.setMinutes(0, 0, 0) : d.setHours(d.getHours() - d.getHours() % 6, 0, 0, 0);
  const n = Math.max(6, Math.round(span / step)), start = last - (n - 1) * step;
  return { start, step, n, end: last + step };
}

let memo = { key: "" };
/** What each plan did in each period, in dollars at list prices: {plans: [{name, color, vals, sum}], sums}. Only plans that did any work are in it. */
export function workDone(U, ax) {
  const key = [S.uver, ax.start, ax.step, ax.n, (U.logins || []).map(l => l.name)].join("|");
  if (memo.key === key && memo.U === U) return memo.v;
  const names = (U.logins || []).map(l => l.name), at = new Map(), row = n => at.get(n) || at.set(n, new Array(ax.n).fill(0)).get(n);
  for (const f of Object.values(U.files || {})) {
    const vals = row(names.includes(f.l) ? f.l : OTHER);
    for (const k in f.h) { const i = Math.floor((+k * 1e3 - ax.start) / ax.step); if (i >= 0 && i < ax.n) vals[i] += f.h[k]; }
  }
  const plans = [...names, OTHER].filter(n => at.has(n)).map(n => ({ name: n || "Other", other: !n, color: n ? slot(names.indexOf(n)) : GREY, vals: at.get(n) }))
    .map(p => ({ ...p, sum: p.vals.reduce((a, v) => a + v, 0) })).filter(p => p.sum > 0);
  const v = { plans, sums: Array.from({ length: ax.n }, (_, i) => plans.reduce((a, p) => a + p.vals[i], 0)) };
  memo = { key, U, v }; return v;
}

/** Each plan's week, in percent, as points of time: its readings, a drop to 0 where its week began again, and its figure now. */
export function weekLines(U, from, t = now()) {
  return (U.logins || []).map((l, i) => {
    const pts = realReadings(l.series).filter(p => p[2] != null).map(p => [p[0] * 1e3, p[2] * 100]);
    const ends = [l.limits && l.limits.seven_day && l.limits.seven_day.r, l.resets && l.resets.weekly].filter(Boolean).map(r => r * 1e3), end = ends.length ? Math.max(...ends) : 0;
    // A plan nobody ran on has no reading after its week began again, so its last figure would be carried over the refill: the refill is a point of its own.
    for (const z of end ? [end - 7 * DAY, end] : []) if (z <= t && pts.length && pts[0][0] < z && !pts.some(p => p[0] >= z && p[0] < z + HOUR / 6)) pts.push([z, 0]);
    pts.sort((a, b) => a[0] - b[0]);
    const v = weekNow(l, t), before = pts.filter(p => p[0] <= from).pop(), in_ = pts.filter(p => p[0] > from && p[0] < t);
    const out = [...(before ? [[from, before[1]]] : []), ...in_, ...(v != null ? [[t, v]] : [])];
    return { name: l.name, color: slot(i), pts: out, now: v, paused: !!l.paused, read: pts.length > 1 };
  }).filter(p => p.pts.length > 1 && p.read);
}
/** A plan's figure at a time: the last point at or before it. */
const valueAt = (p, ms) => { let v = null; for (const q of p.pts) { if (q[0] > ms) break; v = q[1]; } return v; };

/** The top of an axis, a round number just over the most there is: 1, 2, 4, 5 or 8 and its zeros, so its half is round too. */
export const roundTop = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 4, 5, 8, 10].map(k => k * p).find(x => x >= v * 0.999); };
const axisMoney = v => "$" + (v >= 10 || Number.isInteger(v) ? Math.round(v).toLocaleString(LOC) : v.toFixed(2));
const PCT = v => Math.round(v) + "%";

/** The time marks: every midnight over some days (a phone's narrow axis drops every second name by itself, .ug-x), or every six hours of a day. */
function marks(ax) {
  const span = ax.end - ax.start, out = [];
  if (span > 2 * DAY) {
    const every = Math.max(1, Math.round(span / DAY / 8));
    let i = 0; for (let m = new Date(ax.start).setHours(24, 0, 0, 0); m < ax.end; m = new Date(m).setHours(24, 0, 0, 0)) if (i++ % every === 0) out.push([m, span > 8.5 * DAY ? new Date(m).toLocaleDateString(LOC, { month: "short", day: "numeric" }) : new Date(m).toLocaleDateString(LOC, { weekday: "short" })]);
  } else {
    const gap = span > 12 * HOUR ? 6 : 1;
    for (let m = new Date(ax.start).setMinutes(0, 0, 0); m < ax.end; m += HOUR) if (m >= ax.start && new Date(m).getHours() % gap === 0) out.push([m, hourLabel(m)]);
  }
  return out;
}

/** One plot: the frame, its round gridlines and the readout; body draws the marks. at(share of the width) -> the readout's lines. */
function plot({ ax, top, label, sig, body, at, tall, title }) {
  const span = ax.end - ax.start, x = m => (100 * (m - ax.start)) / span;
  const cross = h("div", { class: "plot-cross" });
  const area = h("div", { class: "ug-area" }, h("i", { class: "ug-grid", style: "top:0" }), h("i", { class: "ug-grid", style: "top:50%" }), body(x), cross);
  const show = e => { const r = area.getBoundingClientRect(), f = Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width)), [where, ...lines] = at(f); cross.style.display = "block"; cross.style.left = where + "%"; showTip(e.clientX, e.clientY, ...lines); };
  const hide = () => { cross.style.display = "none"; hideTip(); };
  area.addEventListener("pointermove", show); area.addEventListener("pointerdown", show); area.addEventListener("pointerleave", hide); area.addEventListener("pointercancel", hide);
  return h("div", { class: "ug-plot", "data-tall": tall ? "" : null, "data-own": "", "data-sig": sig, role: "img", "aria-label": title },
    area, h("div", { class: "ug-y", "aria-hidden": "true" }, h("span", null, label(top)), h("span", null, label(top / 2)), h("span", null, label(0))),
    h("div", { class: "ug-x", "aria-hidden": "true" }, marks(ax).map(([m, w]) => h("span", { style: `left:${x(m)}%`, "data-edge": x(m) < 4 ? "" : null }, w))));
}

const when = (ax, i) => { const a = ax.start + i * ax.step; return ax.step === DAY ? dayName(a) : `${dayName(a)}, ${clock(a)} – ${clock(a + ax.step)}`; };

function bars(W, ax) {
  const top = roundTop(Math.max(...W.sums));
  return plot({ ax, top, label: axisMoney, tall: true, title: "Work done", sig: JSON.stringify([ax, top, W.plans.map(p => [p.name, p.color, p.vals.map(v => +v.toFixed(3))])]),
    body: () => h("div", { class: "ug-bars" }, W.sums.map((sum, i) => h("div", { class: "ug-bar", "data-low": W.plans.some(p => p.vals[i] > 0 && p.vals[i] < top / 45) ? "" : null, style: `height:${(100 * sum) / top}%` },
      W.plans.filter(p => p.vals[i] > 0).map(p => h("i", { style: `--c:${p.color};flex-grow:${p.vals[i].toFixed(4)}` })).reverse()))),
    at: f => { const i = Math.floor(f * ax.n), on = W.plans.filter(p => p.vals[i] >= 0.005);
      return [((i + 0.5) / ax.n) * 100, when(ax, i), ...(on.length ? on.map(p => `${p.name} ${money(p.vals[i])}`).reverse() : ["No work"]), ...(on.length > 1 ? [`Together ${money(W.sums[i])}`] : [])]; } });
}

function lines(ps, ax, t) {
  const y = v => 100 - Math.min(100, Math.max(0, v)), svgNS = "http://www.w3.org/2000/svg";
  return plot({ ax, top: 100, label: PCT, title: "How full each plan's week is", sig: JSON.stringify([ax, Math.floor(t / 6e4), ps.map(p => [p.name, p.color, p.pts.length, p.now])]),
    body: x => { const svg = document.createElementNS(svgNS, "svg"); svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true");
      for (const p of ps) { const path = document.createElementNS(svgNS, "path"); let d = "", was = null;
        for (const [m, v] of p.pts) { const X = x(m).toFixed(3), Y = y(v).toFixed(2); d += was == null ? `M${X} ${Y}` : v < was - 1 ? `L${X} ${y(was).toFixed(2)}L${X} ${Y}` : `L${X} ${Y}`; was = v; }
        path.setAttribute("class", "p-line"); path.setAttribute("style", `--c:${p.color}`); path.setAttribute("d", d); svg.append(path); }
      return [svg, ...ps.map(p => h("i", { class: "ug-end", style: `--c:${p.color};left:${x(t)}%;top:${y(p.now ?? p.pts.at(-1)[1])}%` }))]; },
    at: f => { const m = Math.min(t, ax.start + f * (ax.end - ax.start)); return [(100 * (m - ax.start)) / (ax.end - ax.start), `${dayName(m)}, ${clock(m)}`, ...ps.map(p => [p, valueAt(p, m)]).filter(q => q[1] != null).sort((a, b) => b[1] - a[1]).map(([p, v]) => `${p.name} ${PCT(v)}`)]; } });
}

/** The same figures as rows: a day a row over some days, else a period a row; the plans (all) stand in the key's order. The weeks are read at the end of each row's time. */
function asTable(W, ps, all, ax, t) {
  const daily = ax.step < DAY && ax.end - ax.start > 2 * DAY, rows = [];
  for (let i = 0; i < ax.n; i++) { const a = ax.start + i * ax.step, k = daily ? new Date(a).setHours(0, 0, 0, 0) : a, r = rows.at(-1); if (r && r.k === k) r.is.push(i); else rows.push({ k, is: [i] }); }
  const sum = (vals, is) => is.reduce((a, i) => a + vals[i], 0);
  const head = () => all.map(p => h("th", { class: "r", scope: "col" }, h("i", { class: "ug-dot", style: `--c:${p.color}` }), p.name)), say = r => (daily || ax.step === DAY ? dayName(r.k) : `${dayName(r.k).split(",")[0]} ${clock(r.k)}`);
  const tab = (title, cell, last) => h("div", { class: "tbl-w" }, h("table", { class: "tbl ug-tbl" }, h("caption", null, title), h("thead", null, h("tr", null, h("th", { scope: "col" }, "Time"), head(), last ? h("th", { class: "r", scope: "col" }, "Together") : null)),
    h("tbody", null, rows.slice().reverse().map(r => h("tr", { "data-key": String(r.k) }, h("th", { scope: "row" }, say(r)), all.map(p => h("td", { class: "r" }, cell(p, r))), last ? h("td", { class: "r" }, last(r)) : null)))));
  const doneBy = new Map(W.plans.map(p => [p.name, p])), weekOf = new Map(ps.map(p => [p.name, p]));
  return [tab("Work done", (p, r) => { const w = doneBy.get(p.name), v = w ? sum(w.vals, r.is) : 0; return v >= 0.005 ? money(v) : "–"; }, r => money(sum(W.sums, r.is))),
    ps.length ? tab("How full each plan's week is", (p, r) => { const w = weekOf.get(p.name), v = w ? valueAt(w, Math.min(t, ax.start + (r.is.at(-1) + 1) * ax.step)) : null; return v == null ? "–" : PCT(v); }) : null];
}

/** The days a total counts, said beside it: the page's own line counts from Monday, so the two differ (thread ui-test-loop, 122414518d83). */
const DAYS = { [DAY]: ", last 24 hours", [7 * DAY]: ", last 7 days" };

/** The graph for the last `span` ms, or null when there is nothing to draw yet (one reading and no work). update: redraw the page. */
export function usageGraph(U, span, update, t = now()) {
  const ax = periods(t, span), W = workDone(U, ax), week = Math.min(span, LINES) === span ? ax : periods(t, 7 * DAY), ps = weekLines(U, week.start, t);
  if (!W.plans.length && !ps.length) return null;
  const table = getPref("usage.table", false), total = W.sums.reduce((a, v) => a + v, 0);
  const all = [...new Map([...(U.logins || []).map((l, i) => ({ name: l.name, color: slot(i) })), ...W.plans].map(p => [p.name, p])).values()].filter(p => W.plans.some(w => w.name === p.name) || ps.some(q => q.name === p.name));
  const spent = new Map(U.scanning ? [] : W.plans.map(p => [p.name, p.sum]));   // the sums are too low until every log is read
  return h("div", { class: "ug", "data-key": "ug" },
    h("div", { class: "ug-top" },
      h("ul", { class: "ug-key", "aria-label": "Plans" }, all.map(p => h("li", { "data-key": p.name }, h("i", { class: "ug-dot", style: `--c:${p.color}` }), h("span", null, p.name), spent.get(p.name) ? h("b", null, money(spent.get(p.name))) : null))),
      button(table ? "View as a graph" : "View as a table", () => { setPref("usage.table", !table); update && update(); }, { kind: "quiet", size: "s", cls: "ug-sw" })),   // "View", not "Show": it swaps two drawings of the same numbers and opens nothing (drive_app_state asks a "Show" button to say whether it is open)
    table ? asTable(W, ps, all, ax, t) : [
      W.plans.length ? h("figure", { class: "ug-fig", "data-key": "done" }, h("figcaption", null, h("b", null, "Work done"), U.scanning ? h("span", null, "still reading the older logs") : h("span", { title: LOGS }, `${money(total)} at list prices${DAYS[span] || ""}`)), bars(W, ax)) : null,
      ps.length ? h("figure", { class: "ug-fig", "data-key": "week" }, h("figcaption", null, h("b", null, "How full each plan's week is"), week === ax ? null : h("span", null, "last 7 days")), lines(ps, week, t)) : null]);
}
