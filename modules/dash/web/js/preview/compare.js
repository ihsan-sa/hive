// Two versions of a board or a schematic as one drawing: what both have in grey, what only the older one has in red, what only the newer
// one has in blue, beside a list of the changes in words. A press on a change goes to it. cad.js opens it from the revision bar and lends it
// the canvas; diff_kicad.js finds the changes. While the newer side is the newest version, each save is compared as it comes in.
import { h, s, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { ago } from "../core/format.js";
import { diffBoards, diffSheets } from "./diff_kicad.js";

const n1 = x => String(+(+x).toFixed(Math.abs(x) < 1 ? 2 : 1)), mm = x => n1(x) + " mm", some = v => v === "" || v == null ? tr("none") : String(v);
const plain = n => String(n || "").replace(/^\/(?=[^/]+$)/, "") || tr("no net");   // KiCad writes a top-sheet net as /NAME
const COPPER = /\.Cu$/, DEL = "#FF5147", ADD = "#29C7F5", SAME = "#3A4C63", PRINT = "#8FA0B6", PDEL = "#D3261B", PADD = "#0072C9", PSAME = "#A9A89F";
export const GROUPS = [["board", "Board"], ["sheet", "Sheets"], ["added", "Added"], ["removed", "Removed"], ["changed", "Changed"], ["renamed", "Renamed"], ["net", "Net names"], ["copper", "Tracks and vias"], ["pour", "Copper areas"], ["moved", "Moved"]];
const TONE = { added: "add", removed: "del", new: "add", gone: "del" };

/** One change in words: { head, lines, tone }. lines: strings, or [name, before, after]. */
export function tell(r) {
  const move = m => [m.far ? tr(`moved ${mm(m.far)}`) : "", m.rot ? tr(`turned ${n1(m.rot)}°`) : "", m.side ? tr(m.side === "B" ? "now on the back" : "now on the front") : ""].filter(Boolean).join(", ");
  const nets = l => (l || []).map(n => [tr(`pin ${n.pin}`), n.was ? plain(n.was) : tr("not connected"), n.is ? plain(n.is) : tr("not connected")]);
  const tone = TONE[r.how] || TONE[r.k] || (r.k === "moved" ? "mov" : "chg"), short = f => String(f || "").split(":").pop();
  if (r.k === "added" || r.k === "removed") return { head: r.ref, lines: [[r.val, short(r.fp)].filter(Boolean).join(" · ")].filter(Boolean), tone };
  if (r.k === "renamed") return { head: r.ref, lines: [tr(`was ${r.from}`), ...nets(r.nets)], tone };
  if (r.k === "moved") return { head: r.ref, lines: [move(r.move) || tr("moved")], tone };
  if (r.k === "changed") return { head: r.ref, tone, lines: [
    ...r.diffs.map(d => [d.k === "prop" ? d.name : tr({ value: "value", footprint: "footprint", fitted: "fitted" }[d.k] || d.k), some(d.was), some(d.is)]),
    ...nets(r.nets), ...(r.move ? [move(r.move)] : []), ...(r.over ? [[tr("sheet"), some(r.over[0]), some(r.over[1])]] : [])] };
  if (r.k === "net") return { head: plain(r.net), lines: [tr(`was ${plain(r.from)}`)], tone };
  if (r.k === "copper") {
    const [a, b] = r.mm, [v, w] = r.vias, len = mm(a) !== mm(b) ? [tr("length"), mm(a), mm(b)] : null, via = v !== w ? [tr("vias"), String(v), String(w)] : null;
    return { head: plain(r.net), lines: r.how ? [tr(r.how === "new" ? "newly routed" : "no longer routed") + ", " + mm(r.how === "new" ? b : a)] : len || via ? [len, via].filter(Boolean) : [tr("takes another path")], tone };
  }
  if (r.k === "pour") return { head: plain(r.net), lines: [(r.how ? tr(r.how === "new" ? "new area" : "area gone") : tr("new outline")) + " · " + r.on], tone };
  if (r.k === "sheet") return { head: r.name, lines: [tr(r.how === "new" ? "new sheet" : "sheet gone")], tone };
  if (r.what === "layers") return { head: tr("Copper layers"), lines: [[tr("count"), String(r.from), String(r.to)]], tone };
  return { head: tr("Size"), lines: [[tr("outline"), `${n1(r.from[0])} × ${mm(r.from[1])}`, `${n1(r.to[0])} × ${mm(r.to[1])}`]], tone };
}
const keyOf = r => [r.k, r.ref || r.net || r.name || r.what, r.on || "", r.sheet || ""].join("|");
const silk = id => id.startsWith("B.") ? "B.SilkS" : id === "F.Cu" ? "F.SilkS" : "";
// The layers a change can be seen on; none when any of them will do.
const layersOf = r => r.k === "copper" ? r.layers || [] : r.k === "pour" ? String(r.on).split(", ").filter(Boolean) : r.side || r.ref ? [((r.side || r.at) === "B" ? "B" : "F") + ".Cu"] : [];

/** opts: canvas and keep from cad.js; svg(sha, file) the address of a drawing; tint(layer id) its colour; load(kind, rev) one version;
 *  revs() the list of revisions; onPick(a, b) when others are chosen; onClose(). Returns { node, open(kind, a, b), refresh, key, close, state }. */
export function compareView({ canvas, keep, svg, tint, bg, paper, load, revs, onPick, onClose }) {
  let kind = "board", a = null, b = null, A = null, B = null, D = null, turn = 0, mode = "both", lay = "", sheet = "", sel = -1, layers = [], c = null, list = null;
  const pickA = h("select", { class: "cmp-rev", "aria-label": "Before" }), pickB = h("select", { class: "cmp-rev", "aria-label": "After" });
  const shortA = h("span", { class: "cmp-short", "aria-hidden": "true" }), shortB = h("span", { class: "cmp-short", "aria-hidden": "true" });   // on a phone, in place of the picker's own long line
  const seg = h("div", { class: "seg cmp-seg", role: "group", "aria-label": "Show" }, [["both", "Changes"], ["before", "Before"], ["after", "After"]].map(([k, label]) => {
    const e = h("button", { type: "button", "data-m": k, "aria-pressed": String(k === mode) }, label); e.addEventListener("click", () => show(k)); return e; }));
  const ib = (label, ic, on) => { const e = h("button", { type: "button", class: "cad-ib", title: label, "aria-label": label }, icon(ic)); e.addEventListener("click", on); return e; };
  const prev = ib("Previous change (P)", "chevron-up", () => go(-1)), next = ib("Next change (N)", "chevron-down", () => go(1)), count = h("span", { class: "cmp-n", "aria-live": "polite" });
  const done = h("button", { type: "button", class: "btn cmp-done", "data-size": "s" }, "Done"); done.addEventListener("click", () => onClose());
  const head = h("div", { class: "cmp-head" }, h("label", { class: "cmp-side", "data-t": "del" }, h("i"), shortA, pickA), h("span", { class: "cmp-to", "aria-hidden": "true" }, icon("chevron-right")), h("label", { class: "cmp-side", "data-t": "add" }, h("i"), shortB, pickB), done);
  const rows = h("div", { class: "cmp-list" }), strip = h("div", { class: "cmp-strip", role: "group" }), note = h("p", { class: "cad-load meta cmp-note", role: "status" });
  const side = h("div", { class: "cmp-sidebar" }, h("div", { class: "cmp-bar" }, count, prev, next), rows), stage = h("div", { class: "cmp-stage" }, h("div", { class: "cmp-tools" }, seg), strip, note);
  // Where one drawing is cut out of the other, a smooth edge both have keeps up to a quarter of its colour (a * (1 - a)): this trims that off.
  const trim = s("svg", { width: 0, height: 0, class: "cmp-defs", "aria-hidden": "true" }, s("filter", { id: "cmp-trim", x: "0", y: "0", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" }, s("feComponentTransfer", null, s("feFuncA", { type: "linear", slope: "1.6", intercept: "-.5" }))));
  const node = h("div", { class: "cmp", role: "region", "aria-label": "Compare revisions" }, trim, head, h("div", { class: "cmp-main" }, side, stage));
  const marks = s("g", { class: "cmp-marks" });
  keep(strip); keep(seg);

  for (const [e, isA] of [[pickA, true], [pickB, false]]) e.addEventListener("change", () => {
    const i = isA ? +pickA.value : +pickB.value, o = isA ? +pickB.value : +pickA.value, older = Math.max(i, o), newer = Math.min(i, o); if (i === o) return heads();
    onPick(list.revs[older].rev, newer ? list.revs[newer].rev : null);
  });
  function heads() {
    if (!list) return; const at = rev => rev ? list.revs.findIndex(r => r.rev === rev) : 0;
    const opt = (r, i, on) => h("option", { value: String(i), selected: i === on || null }, [r.rev === "draft" ? tr("In progress") : r.n ? tr(`Revision ${r.n}`) : r.rev, i ? "" : tr("newest"), ago(r.t * 1000), r.title || ""].filter(Boolean).join(" · ").slice(0, 90));
    for (const [e, rev, sh] of [[pickA, a, shortA], [pickB, b, shortB]]) { const on = at(rev); e.replaceChildren(...list.revs.map((r, i) => opt(r, i, on))); e.value = String(on); e.title = e.selectedOptions[0] ? e.selectedOptions[0].textContent : ""; 
      const r = list.revs[on]; sh.textContent = r ? [r.rev === "draft" ? tr("In progress") : r.n ? tr(`Rev ${r.n}`) : r.rev, on ? ago(r.t * 1000) : tr("newest")].join(" · ") : ""; }
  }
  const say = (t, small = false) => { note.textContent = t ? tr(t) : ""; note.hidden = !t; note.toggleAttribute("data-small", small); };

  async function bring(fresh) {
    const my = ++turn, was = sel >= 0 && D ? keyOf(D.rows[sel]) : ""; node.toggleAttribute("data-wait", !!c); node.dataset.on = kind === "board" ? "board" : "paper"; if (!c) say("Drawing both versions…");
    try {
      const [x, y, l] = await Promise.all([load(kind, a), load(kind, b), revs()]); if (my !== turn) return true;
      A = x; B = y; list = l; heads(); D = kind === "board" ? diffBoards(A, B) : diffSheets(A, B); say("");
      if (fresh || !places().some(p => p.id === cur())) place(first());
      sel = was ? D.rows.findIndex(r => keyOf(r) === was) : -1;
      await draw(fresh, my); if (my !== turn) return true; listing(); strips(); if (fresh && c) c.fit(false); return true;
    } catch (e) { if (my !== turn || e.name === "AbortError") return true;
      if (c && D && !b && !fresh) { say(tr("KiCad can't open the newest save, so this is the last good one") + ": " + String(e.message || e), true); return false; }   // the newest, being saved: what was up stays
      if (c) { c.el.remove(); c = null; } D = null; rows.replaceChildren(); strip.replaceChildren(); count.textContent = ""; say(String(e.message || e)); return false; }
    finally { if (my === turn) node.removeAttribute("data-wait"); }
  }

  // Where the drawing can be looked at: a board's copper layers, a schematic's sheets, each with how many changes it has.
  const cur = () => kind === "board" ? lay : sheet, place = id => { if (kind === "board") lay = id; else sheet = id; };
  function places() {
    const both = (p, q, id) => [...q, ...p.filter(x => !q.some(y => y[id] === x[id]))];
    if (kind === "board") return both(A.layers_drawn, B.layers_drawn, "id").filter(l => COPPER.test(l.id)).sort((p, q) => order(p.id) - order(q.id)).map(l => ({ id: l.id, name: l.name, n: D.rows.filter(r => layersOf(r).includes(l.id)).length }));
    return both(A.sheets, B.sheets, "path").map(sh => ({ id: sh.path, name: sh.name === "Root" ? sh.title || tr("Top") : sh.name, n: D.rows.filter(r => r.sheet === sh.path).length }));
  }
  const order = id => id === "F.Cu" ? 0 : id === "B.Cu" ? 99 : +(/\d+/.exec(id) || [50])[0];
  const first = () => { const r = D.rows.find(r => kind === "board" ? layersOf(r).length : r.sheet), p = places(); return r ? kind === "board" ? layersOf(r)[0] : r.sheet : p[0] ? p[0].id : ""; };
  const onHere = r => kind === "board" ? !layersOf(r).length || layersOf(r).includes(lay) : r.sheet === sheet;

  // The drawings: each as a mask filled with one colour. What only one side has is its mask with the other's cut out of it.
  function sheets(id) {
    const [dx, dy] = D.shift, off = x => [x[0] + dx, x[1] + dy, x[2], x[3]], out = [];
    const ids = kind === "board" ? [id, silk(id), "Edge.Cuts"].filter(Boolean) : [id];   // the print lies over the copper
    const at = (P, i) => { if (kind === "board") { const l = P.layers_drawn.find(l => l.id === i); return l && { src: svg(P.sha, l.file), ink: svg(P.sha, l.file), box: P === A && A !== B ? off(P.box) : P.box }; }
      const sh = P.sheets.find(x => x.path === i); return sh && { src: svg(P.sha, sh.file), ink: svg(P.sha, sh.file.replace(/\.svg$/, ".ink.svg")), box: sh.box }; };
    const mask = (cls, m, colour, ls) => { const url = ls.map(l => `url("${l.ink}")`).join(","), two = ls.length > 1, cut = two ? "-webkit-mask-composite:source-out;mask-composite:subtract;" : "";
      const drawn = h("div", { class: "cad-l " + cls, style: `background:${colour};-webkit-mask-image:${url};mask-image:${url};${cut}` });
      out.push({ m, mask: true, at: ls.map(l => l.box), srcs: ls.map(l => l.ink), in: drawn, el: two ? h("div", { class: "cad-l", style: "filter:url(#cmp-trim)" }, drawn) : drawn }); };
    const full = (m, l, i) => { if (kind === "board") mask("", m, tint(i), [l]); else out.push({ m, mask: false, at: [l.box], srcs: [l.src], el: h("div", { class: "cad-l cad-paper", style: `background-image:url("${l.src}")` }) }); };
    const pairs = ids.map(i => [i, at(A, i), at(B, i)]), [d, p, g] = kind === "board" ? [DEL, ADD, SAME] : [PDEL, PADD, PSAME];
    for (const [i, x, y] of pairs) { if (x) full("before", x, i); if (y) full("after", y, i); if (y && x) mask("cmp-same", "both", kind !== "board" || COPPER.test(i) ? g : PRINT, [y]); }
    for (const [, x, y] of pairs) if (x && !(y && x.src === y.src)) mask("cmp-del", "both", d, y ? [x, y] : [x]);
    for (const [, x, y] of pairs) if (y && !(x && x.src === y.src)) mask("cmp-add", "both", p, x ? [y, x] : [y]);
    for (const L of out) L.el.hidden = L.m !== mode;
    const bs = pairs.flatMap(q => [q[1], q[2]]).filter(Boolean).map(l => l.box), x0 = Math.min(...bs.map(b => b[0])), y0 = Math.min(...bs.map(b => b[1]));
    return { layers: out, box: [x0, y0, Math.max(...bs.map(b => b[0] + b[2])) - x0, Math.max(...bs.map(b => b[1] + b[3])) - y0] };
  }
  async function draw(fresh, my = turn) {
    const g = sheets(cur()); if (!c) {
      c = canvas(g.box, { bg: kind === "board" ? bg : paper, layers: g.layers, onClick: hit, onHover: () => {}, onRedraw: mark, home: kind === "board" ? null : content }); layers = g.layers; c.ov.append(marks); stage.prepend(c.el); return; }
    await c.ready(g.layers); if (my !== turn) { for (const L of g.layers) L.el.remove(); return; }
    layers = g.layers; for (const L of layers) L.el.hidden = L.m !== mode; c.el.style.background = kind === "board" ? bg : paper; c.swap(g.box, layers, !fresh); mark();
  }
  // What is on the sheet, without the empty paper round it.
  function content() {
    let q = null; for (const P of [A, B]) { const sh = P.sheets.find(x => x.path === sheet); if (sh) for (const e of [...sh.syms.map(y => y.box), ...sh.sheets.map(x => x.box), ...sh.wires.map(w => [Math.min(w[0], w[2]), Math.min(w[1], w[3]), Math.max(w[0], w[2]), Math.max(w[1], w[3])])]) q = !q ? [...e] : [Math.min(q[0], e[0]), Math.min(q[1], e[1]), Math.max(q[2], e[2]), Math.max(q[3], e[3])]; }
    return q && [q[0] - 6, q[1] - 6, q[2] + 6, q[3] + 6];
  }

  // A thin frame round each part that differs and each small change to the copper, so it is found from far out; the chosen change has a strong one.
  function mark() {
    if (!c || !D) return; const least = c.px(16), pad = c.px(3), out = [];
    const frame = (q, cls) => { const w = Math.max(q[2] - q[0] + 2 * pad, least), k = Math.max(q[3] - q[1] + 2 * pad, least); return s("rect", { x: (q[0] + q[2] - w) / 2, y: (q[1] + q[3] - k) / 2, width: w, height: k, rx: c.px(3), class: cls, "vector-effect": "non-scaling-stroke" }); };
    D.rows.forEach((r, i) => {
      const on = i === sel; if (!onHere(r) || !r.box || !on && (mode !== "both" || !r.ref && Math.max(r.box[2] - r.box[0], r.box[3] - r.box[1]) > c.px(40))) return; const t = tell(r).tone;
      if (r.was && r.is && r.move && mode === "both") { const p = r.was, q = r.is; out.push(frame(p, "cmp-m cmp-was" + (on ? " cmp-on" : "")), s("line", { x1: (p[0] + p[2]) / 2, y1: (p[1] + p[3]) / 2, x2: (q[0] + q[2]) / 2, y2: (q[1] + q[3]) / 2, class: "cmp-m cmp-path", "vector-effect": "non-scaling-stroke" }), frame(q, `cmp-m cmp-${t}` + (on ? " cmp-on" : ""))); }
      else out.push(frame(mode === "before" && r.was || mode === "after" && r.is || r.box, `cmp-m cmp-${t}` + (on ? " cmp-on" : "")));
    });
    marks.replaceChildren(...out);
  }
  function hit([x, y]) {
    let best = -1, area = Infinity; const e = c.px(6);
    D.rows.forEach((r, i) => { if (!onHere(r)) return; for (const q of [r.is, r.was]) if (q && x >= q[0] - e && x <= q[2] + e && y >= q[1] - e && y <= q[3] + e) { const m = (q[2] - q[0]) * (q[3] - q[1]); if (m < area) { area = m; best = i; } } });
    pick(best, false);
  }

  const words = l => typeof l === "string" ? h("span", { class: "cmp-w" }, l) : h("span", { class: "cmp-w" }, l[0] + " ", h("del", null, l[1]), " ", h("span", { "aria-hidden": "true" }, "→"), " ", h("ins", null, l[2]));
  function listing() {
    const n = D.rows.length; count.textContent = n ? tr(n === 1 ? "1 change" : `${n} changes`) : ""; prev.disabled = next.disabled = !n;
    if (!n) { rows.replaceChildren(h("p", { class: "meta cmp-none" }, A.sha === B.sha ? "These two are the same here." : kind === "board" ? "No part, net or copper differs. What else changed, such as printed text, is in colour on the drawing." : "No part or net differs. What else changed, such as notes and wires, is in colour on the drawing.")); return; }
    rows.replaceChildren(...GROUPS.filter(([k]) => D.count[k]).map(([k, label]) => h("section", null, h("h4", null, h("span", null, label), h("span", { class: "cmp-c" }, String(D.count[k]))), D.rows.map((r, i) => {
      if (r.k !== k) return null; const t = tell(r), e = h("button", { type: "button", class: "cmp-row", "data-i": String(i), "data-t": t.tone, "aria-current": String(i === sel) }, h("b", null, t.head), t.lines.slice(0, 5).map(words), t.lines.length > 5 ? h("span", { class: "cmp-w" }, `and ${t.lines.length - 5} more`) : null);
      e.addEventListener("click", () => pick(i)); return e; }))));
  }
  function strips() {
    const ps = places(); strip.hidden = ps.length < 2; strip.setAttribute("aria-label", tr(kind === "board" ? "Layer" : "Sheet"));
    strip.replaceChildren(...ps.map(p => { const e = h("button", { type: "button", class: "cmp-p", "aria-pressed": String(p.id === cur()) }, kind === "board" ? h("i", { style: `background:${tint(p.id)}` }) : null, h("span", null, p.name), p.n ? h("span", { class: "cmp-c" }, String(p.n)) : null); e.addEventListener("click", () => to(p.id)); return e; }));
    const on = strip.querySelector("[aria-pressed=true]"); if (on) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2);
  }
  async function to(id) { if (id === cur()) return; const over = kind !== "board"; place(id); if (sel >= 0 && !onHere(D.rows[sel])) { sel = -1; current(); } strips(); await draw(over); }
  function current(see = true) { for (const e of rows.querySelectorAll(".cmp-row")) { const on = +e.dataset.i === sel; e.setAttribute("aria-current", String(on)); if (on && see) e.scrollIntoView({ block: "nearest" }); }
    if (D && D.rows.length) count.textContent = sel >= 0 ? tr(`${sel + 1} of ${D.rows.length}`) : tr(D.rows.length === 1 ? "1 change" : `${D.rows.length} changes`); }
  async function pick(i, fly = true) {
    sel = i; current(); const r = D.rows[i]; if (!r) return mark();
    const want = kind === "board" ? layersOf(r) : r.sheet ? [r.sheet] : []; if (want.length && !want.includes(cur())) { place(want[0]); strips(); await draw(kind !== "board"); if (sel !== i) return; }
    if (fly && r.box) { const q = r.box, g = Math.max(kind === "board" ? 1.5 : 8, Math.max(q[2] - q[0], q[3] - q[1]) * .5); c.flyBox([q[0] - g, q[1] - g, q[2] + g, q[3] + g]); } else mark();
  }
  const go = d => { const n = D ? D.rows.length : 0; if (n) pick(sel < 0 ? (d > 0 ? 0 : n - 1) : (sel + d + n) % n); };
  function show(m) { mode = m; for (const e of seg.children) e.setAttribute("aria-pressed", String(e.dataset.m === m)); for (const L of layers) L.el.hidden = L.m !== m; mark(); }

  return {
    node,
    open(k, x, y) { const fresh = k !== kind || !c; kind = k; a = x; b = y; if (fresh) { sel = -1; if (c) { c.el.remove(); c = null; } } return bring(fresh); },
    refresh: () => bring(false),
    key(e) {
      if (e.target && e.target.tagName === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(), eat = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === "escape") { eat(); if (sel >= 0) pick(-1); else onClose(); }
      else if (k === "n" || k === "j") { eat(); go(1); } else if (k === "p" || k === "k") { eat(); go(-1); }
      else if (k === "b") { eat(); show(mode === "before" ? "after" : "before"); } else if (k === "c") { eat(); show("both"); }
      else if (c) c.key(e);
    },
    state: () => ({ kind, a, b, mode, at: cur(), sel, rows: D ? D.rows : null, count: D ? D.count : null, busy: node.hasAttribute("data-wait") || !D && note.hidden === false && /…$/.test(note.textContent), note: note.hidden ? "" : note.textContent, view: c }),
  };
}
