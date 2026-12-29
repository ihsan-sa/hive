// Two versions of a board or a schematic as one drawing: what both have in grey, what only the older one has in red, what only the newer
// one has in blue, beside a list of the changes in words. Or each in its own colours, under a line you drag or side by side. A press on a
// change goes to it. cad.js opens it from the revision bar and lends it the canvas; diff_kicad.js finds the changes. While the newer side is the newest version, each save is compared as it comes in.
import { h, s, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { ago } from "../core/format.js";
import { draftName } from "./sent.js";
import { diffBoards, diffSheets } from "./diff_kicad.js";
import { GROUPS, notesOf, runsOf, tell } from "./diff_words.js";
import { sideNames, splitBar, edgeFade } from "./splitbar.js";

const COPPER = /\.Cu$/, DEL = "#FF5147", ADD = "#29C7F5", SAME = "#3A4C63", PRINT = "#8FA0B6", PDEL = "#D3261B", PADD = "#0072C9", PSAME = "#A9A89F";
const WAYS = [["both", "Overlay"], ["slide", "Slider"], ["side", "Side by side"]];
/** A name for each row that it keeps while a file is saved again: the chosen change stays chosen. */
export function keysOf(rows) { const n = new Map(); return rows.map(r => { const k = [r.k, r.ref || r.net || r.name || r.what || r.title || "", r.on || "", r.sheet || "", r.k === "print" ? r.words : ""].join("|"), i = n.get(k) || 0; n.set(k, i + 1); return k + "|" + i; }); }
const silk = id => id.startsWith("B.") ? "B.SilkS" : id === "F.Cu" ? "F.SilkS" : "";
// The layers a change can be seen on; none when any of them will do.
const layersOf = r => r.k === "copper" ? r.layers || [] : r.k === "pour" || r.k === "keep" || r.k === "named" ? String(r.on).split(", ").filter(Boolean) : r.k === "print" ? [COPPER.test(r.on) ? r.on : r.on[0] + ".Cu"] : r.side || r.ref ? [((r.side || r.at) === "B" ? "B" : "F") + ".Cu"] : [];

/** opts: canvas and keep from cad.js; svg(sha, file) the address of a drawing; tint(layer id) its colour; load(kind, rev) one version;
 *  revs() the list of revisions; onPick(a, b) when others are chosen; onClose(). Returns { node, open(kind, a, b), refresh, key, close, state }. */
export function compareView({ canvas, keep, svg, tint, bg, paper, load, revs, onPick, onClose }) {
  let kind = "board", a = null, b = null, A = null, B = null, D = null, turn = 0, mode = "both", lay = "", sheet = "", sel = -1, layers = [], c = null, list = null;
  let old = null, split = .5, turned = 0;   // old: the older version's own canvas, there while the two are drawn apart; c then has the newer one
  let run = -1;   // the one track of the chosen net that is looked at, of its runs; -1: the whole change
  let named = false;   // the areas that only have a new name are in the list
  // They come last, and more than a few of them beside other changes stay folded: not counted, not framed, not stepped through. n(): how many rows are.
  const folds = () => D.count.named > 3 && D.count.named < D.rows.length, n = () => D ? D.rows.length - (folds() && !named ? D.count.named : 0) : 0;
  const two = () => mode === "slide" || mode === "side", shown = () => two() ? "after" : mode;
  const pickA = h("select", { class: "cmp-rev", "aria-label": "Before" }), pickB = h("select", { class: "cmp-rev", "aria-label": "After" });
  const shortA = h("span", { class: "cmp-short", "aria-hidden": "true" }), shortB = h("span", { class: "cmp-short", "aria-hidden": "true" });   // on a phone, in place of the picker's own long line
  const seg = h("div", { class: "seg cmp-seg", role: "group", "aria-label": "Show" }, WAYS.map(([k, label]) => {
    const e = h("button", { type: "button", "data-m": k, "aria-pressed": String(k === mode) }, label); e.addEventListener("click", () => show(k)); return e; }));
  const ib = (label, ic, on) => { const e = h("button", { type: "button", class: "cad-ib", title: label, "aria-label": label }, icon(ic)); e.addEventListener("click", on); return e; };
  const prev = ib("Previous change (P)", "chevron-up", () => go(-1)), next = ib("Next change (N)", "chevron-down", () => go(1)), count = h("span", { class: "cmp-n", "aria-live": "polite" });
  const fit = h("button", { type: "button", class: "btn cmp-fit", "data-size": "s", title: "Fit (F)" }, "Fit"); fit.addEventListener("click", () => { if (c) c.fit(); });
  const done = h("button", { type: "button", class: "btn cmp-done", "data-size": "s" }, "Done"); done.addEventListener("click", () => onClose());
  const head = h("div", { class: "cmp-head" }, h("label", { class: "cmp-side", "data-t": "del" }, h("i"), shortA, pickA), h("span", { class: "cmp-to", "aria-hidden": "true" }, icon("chevron-right")), h("label", { class: "cmp-side", "data-t": "add" }, h("i"), shortB, pickB), done);
  const rows = h("div", { class: "cmp-list" }), strip = h("div", { class: "cmp-strip", role: "group" }), note = h("p", { class: "cad-load meta cmp-note", role: "status" });
  const side = h("div", { class: "cmp-sidebar" }, h("div", { class: "cmp-bar" }, count, prev, next), rows), stage = h("div", { class: "cmp-stage" }, h("div", { class: "cmp-tools" }, seg, fit), strip, note);
  const bar = splitBar({ at: e => { const r = stage.getBoundingClientRect(); return (e.clientX - r.left) / (r.width || 1); }, moved: k => { split = k; cut(); }, ink: "var(--cut)", paper: "var(--cut-round)" }); stage.prepend(bar.node);
  const names = sideNames(); strip.before(names.node);
  // Where one drawing is cut out of the other, a smooth edge both have keeps up to a quarter of its colour (a * (1 - a)): this trims that off.
  const trim = s("svg", { width: 0, height: 0, class: "cmp-defs", "aria-hidden": "true" }, s("filter", { id: "cmp-trim", x: "0", y: "0", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" }, s("feComponentTransfer", null, s("feFuncA", { type: "linear", slope: "1.6", intercept: "-.5" }))));
  const node = h("div", { class: "cmp", role: "region", "aria-label": "Compare revisions" }, trim, head, h("div", { class: "cmp-main" }, side, stage));
  const marks = s("g", { class: "cmp-marks" }), marksOld = s("g", { class: "cmp-marks" });
  keep(strip); keep(seg); const fade = edgeFade(strip);

  for (const [e, isA] of [[pickA, true], [pickB, false]]) e.addEventListener("change", () => {
    const i = isA ? +pickA.value : +pickB.value, o = isA ? +pickB.value : +pickA.value, older = Math.max(i, o), newer = Math.min(i, o); if (i === o) return heads();
    onPick(list.revs[older].rev, newer ? list.revs[newer].rev : null);
  });
  const called = r => r.rev === "draft" ? draftName(r.t, true) : r.n ? tr(`Rev ${r.n}`) : r.rev;
  function heads() {
    if (!list) return; const at = rev => rev ? list.revs.findIndex(r => r.rev === rev) : 0;
    const opt = (r, i, on) => h("option", { value: String(i), selected: i === on || null }, [r.rev === "draft" ? draftName(r.t, true) : r.n ? tr(`Revision ${r.n}`) : r.rev, i ? "" : tr("newest"), ago(r.t * 1000), r.title || ""].filter(Boolean).join(", ").slice(0, 90));
    for (const [e, rev, sh] of [[pickA, a, shortA], [pickB, b, shortB]]) { const on = at(rev); e.replaceChildren(...list.revs.map((r, i) => opt(r, i, on))); e.value = String(on); e.title = e.selectedOptions[0] ? e.selectedOptions[0].textContent : ""; 
      const r = list.revs[on]; sh.textContent = r ? [called(r), on ? ago(r.t * 1000) : r.rev === "draft" ? "" : tr("newest")].filter(Boolean).join(", ") : ""; }
    names.set(...[a, b].map(rev => { const r = list.revs[at(rev)]; return r ? called(r) : ""; }));
  }
  const say = (t, small = false) => { note.textContent = t ? tr(t) : ""; note.hidden = !t; note.toggleAttribute("data-small", small); };

  async function bring(fresh) {
    const my = ++turn, was = sel >= 0 && D ? keysOf(D.rows)[sel] : "", ran = was && run >= 0 ? (runsOf(D.rows[sel])[run] || {}).text : ""; node.toggleAttribute("data-wait", !!c); node.dataset.on = kind === "board" ? "board" : "paper"; if (!c) say("Drawing both revisions…");
    try {
      const [x, y, l] = await Promise.all([load(kind, a), load(kind, b), revs()]); if (my !== turn) return true;
      A = x; B = y; list = l; heads(); D = kind === "board" ? diffBoards(A, B) : diffSheets(A, B); say("");
      if (fresh || !places().some(p => p.id === cur())) place(first());
      sel = was ? keysOf(D.rows).indexOf(was) : -1; if (sel >= n()) sel = -1;
      run = sel >= 0 && ran ? runsOf(D.rows[sel]).findIndex(x => x.text === ran) : -1;
      await draw(fresh, my); if (my !== turn) return true; listing(); strips(); if (fresh && c) c.fit(false); return true;
    } catch (e) { if (my !== turn || e.name === "AbortError") return true;
      if (c && D && !b && !fresh) { say(tr("KiCad can't open the newest save, so this is the last good one") + ": " + String(e.message || e), true); return false; }   // the newest, being saved: what was up stays
      shut(); D = null; rows.replaceChildren(); strip.replaceChildren(); count.textContent = ""; say(String(e.message || e)); return false; }
    finally { if (my === turn) node.removeAttribute("data-wait"); }
  }

  // Where the drawing can be looked at: a board's copper layers, a schematic's sheets, each with how many changes it has.
  const cur = () => kind === "board" ? lay : sheet, place = id => { if (kind === "board") lay = id; else sheet = id; };
  function places() {
    const both = (p, q, id) => [...q, ...p.filter(x => !q.some(y => y[id] === x[id]))];
    if (kind === "board") return both(A.layers_drawn, B.layers_drawn, "id").filter(l => COPPER.test(l.id)).sort((p, q) => order(p.id) - order(q.id)).map(l => ({ id: l.id, name: l.name, n: D.rows.filter((r, i) => i < n() && layersOf(r).includes(l.id)).length }));
    const lost = new Set([...A.sheets, ...B.sheets].filter(sh => !sh.file).map(sh => sh.path));   // named under the list (diff_words.js notesOf)
    return both(A.sheets, B.sheets, "path").filter(sh => !lost.has(sh.path)).map(sh => ({ id: sh.path, name: sh.name === "Root" ? sh.title || tr("Top") : sh.name, n: D.rows.filter(r => r.sheet === sh.path).length }));
  }
  const order = id => id === "F.Cu" ? 0 : id === "B.Cu" ? 99 : +(/\d+/.exec(id) || [50])[0];
  const first = () => { const p = places(), r = D.rows.find(r => kind === "board" ? layersOf(r).length : p.some(x => x.id === r.sheet)); return r ? kind === "board" ? layersOf(r)[0] : r.sheet : p[0] ? p[0].id : ""; };
  const onHere = r => kind === "board" ? !layersOf(r).length || layersOf(r).includes(lay) : r.sheet === sheet;

  // The drawings: each as a mask filled with one colour. What only one side has is its mask with the other's cut out of it.
  function sheets(id) {
    const [dx, dy] = D.shift, off = x => [x[0] + dx, x[1] + dy, x[2], x[3]], out = [];
    const ids = kind === "board" ? [id, silk(id), "Edge.Cuts"].filter(Boolean) : [id];   // the print lies over the copper
    const at = (P, i) => { if (kind === "board") { const l = P.layers_drawn.find(l => l.id === i); return l && { src: svg(P.sha, l.file), ink: svg(P.sha, l.file), box: P === A && A !== B ? off(P.box) : P.box }; }
      const sh = P.sheets.find(x => x.path === i); return sh && sh.file && { src: svg(P.sha, sh.file), ink: svg(P.sha, sh.file.replace(/\.svg$/, ".ink.svg")), box: sh.box }; };
    const mask = (cls, m, colour, ls) => { const url = ls.map(l => `url("${l.ink}")`).join(","), two = ls.length > 1, cut = two ? "-webkit-mask-composite:source-out;mask-composite:subtract;" : "";
      const drawn = h("div", { class: "cad-l " + cls, style: `background:${colour};-webkit-mask-image:${url};mask-image:${url};${cut}` });
      out.push({ m, mask: true, at: ls.map(l => l.box), srcs: ls.map(l => l.ink), in: drawn, el: two ? h("div", { class: "cad-l", style: "filter:url(#cmp-trim)" }, drawn) : drawn }); };
    const full = (m, l, i) => { if (kind === "board") mask("", m, tint(i), [l]); else out.push({ m, mask: false, at: [l.box], srcs: [l.src], el: h("div", { class: "cad-l cad-paper", style: `background-image:url("${l.src}")` }) }); };
    // Mask and paste would hide the copper: only where they differ are they drawn over it, and see-through in one version alone.
    const thin = kind === "board" ? [...new Set(D.rows.filter(r => r.k === "print" && /\.(Mask|Paste)$/.test(r.on) && layersOf(r).includes(id)).map(r => r.on))] : [];
    const pairs = ids.map(i => [i, at(A, i), at(B, i)]), [d, p, g] = kind === "board" ? [DEL, ADD, SAME] : [PDEL, PADD, PSAME];
    for (const [i, x, y] of pairs) { if (x) full("before", x, i); if (y) full("after", y, i); if (y && x) mask("cmp-same", "both", kind !== "board" || COPPER.test(i) ? g : PRINT, [y]); }
    for (const i of thin) { const x = at(A, i), y = at(B, i), c = `color-mix(in srgb,${tint(i)} 45%,transparent)`; pairs.push([i, x, y]); if (x) mask("", "before", c, [x]); if (y) mask("", "after", c, [y]); }
    for (const [, x, y] of pairs) if (x && !(y && x.src === y.src)) mask("cmp-del", "both", d, y ? [x, y] : [x]);
    for (const [, x, y] of pairs) if (y && !(x && x.src === y.src)) mask("cmp-add", "both", p, x ? [y, x] : [y]);
    for (const L of out) L.el.hidden = L.m !== shown();
    const bs = pairs.flatMap(q => [q[1], q[2]]).filter(Boolean).map(l => l.box); if (!bs.length) bs.push(kind === "board" ? B.box : [0, 0, 297, 210]);
    const x0 = Math.min(...bs.map(b => b[0])), y0 = Math.min(...bs.map(b => b[1]));
    return { layers: out, box: [x0, y0, Math.max(...bs.map(b => b[0] + b[2])) - x0, Math.max(...bs.map(b => b[1] + b[3])) - y0] };
  }
  const before = g => g.layers.filter(L => L.m === "before" && (L.el.hidden = false, true)), colour = () => kind === "board" ? bg : paper;
  async function draw(fresh, my = turn) {
    const g = sheets(cur()); if (!c) {
      c = canvas(g.box, { bg: colour(), layers: g.layers, onClick: p => hit(p, two() ? "is" : ""), onHover: () => {}, onRedraw: () => { mark(); cut(); }, onView: laid => { if (old) old.follow(c.eye(), laid); }, home: kind === "board" ? null : content });
      layers = g.layers; c.ov.append(marks); stage.prepend(c.el); return apart(); }
    const o = old, ls = o ? before(sheets(cur())) : [];
    await Promise.all([c.ready(g.layers), o && o.ready(ls)]); if (my !== turn) { for (const L of [...g.layers, ...ls]) L.el.remove(); return; }
    layers = g.layers; for (const L of layers) L.el.hidden = L.m !== shown(); c.el.style.background = colour();
    if (o && o === old) { o.el.style.background = colour(); o.quiet(() => o.swap(g.box, ls)); } c.swap(g.box, layers, !fresh); mark(); await apart();
  }
  /** Drawn apart, the older version has a canvas of its own: over the newer one's and cut off at the line, or to the left of it. Both move together. */
  async function apart() {
    if (!two()) { if (old) old.el.remove(); old = null; stage.removeAttribute("data-way"); return cut(); }
    if (old) { stage.dataset.way = mode; return cut(); }
    const g = sheets(cur()), ls = before(g), my = ++turned, on = c, where = cur(), o = canvas(g.box, { bg: colour(), layers: ls, onClick: p => hit(p, "was"), onHover: () => {}, onRedraw: () => mark(), onView: laid => c && c.follow(o.eye(), laid), lead: c });
    await o.load(ls); if (my !== turned || on !== c || !two() || old) return; if (where !== cur()) return apart();
    old = o; o.ov.append(marksOld); o.el.classList.add("cmp-old"); c.el.after(o.el); stage.dataset.way = mode; cut();
  }
  function cut() { names.show(c && (old || !two()) ? mode : ""); const on = mode === "slide" && !!old; bar.place(on ? stage.clientWidth * split : null, split); if (old) old.el.style.clipPath = on ? `inset(0 ${(1 - split) * 100}% 0 0)` : ""; }
  function shut() { turned++; if (old) old.el.remove(); if (c) c.el.remove(); old = c = null; stage.removeAttribute("data-way"); cut(); }
  // What is on the sheet, without the empty paper round it.
  function content() {
    let q = null; for (const P of [A, B]) { const sh = P.sheets.find(x => x.path === sheet); if (sh) for (const e of [...sh.syms.map(y => y.box), ...sh.sheets.map(x => x.box), ...sh.wires.map(w => [Math.min(w[0], w[2]), Math.min(w[1], w[3]), Math.max(w[0], w[2]), Math.max(w[1], w[3])])]) q = !q ? [...e] : [Math.min(q[0], e[0]), Math.min(q[1], e[1]), Math.max(q[2], e[2]), Math.max(q[3], e[3])]; }
    return q && [q[0] - 6, q[1] - 6, q[2] + 6, q[3] + 6];
  }

  // A thin frame round each part that differs and each small change to the copper, so it is found from far out; the chosen change has a strong one.
  // Drawn apart, each version has the frames of what is in it, and a broken one where the chosen change has nothing in this version.
  function mark() { frames(c, marks, shown()); if (old) frames(old, marksOld, "before"); }
  function frames(c, into, how) {
    if (!c || !D) return; const rim = kind === "board" && how !== "both", least = c.px(16), pad = c.px(3), out = [], all = mode === "both" || two();
    const frame = (q, cls) => { const w = Math.max(q[2] - q[0] + 2 * pad, least), k = Math.max(q[3] - q[1] + 2 * pad, least); const one = cls => s("rect", { x: (q[0] + q[2] - w) / 2, y: (q[1] + q[3] - k) / 2, width: w, height: k, rx: c.px(3), class: cls, "vector-effect": "non-scaling-stroke" }); if (rim) out.push(one("cmp-rim" + (/cmp-on/.test(cls) ? " cmp-rim-on" : ""))); return one(cls); };   // rim: a dark edge, or a red frame is lost on red copper
    // Added and removed parts come first in the list, so it is gone through backwards: they lie over the rest, and the chosen one over all.
    [...Array(n()).keys()].reverse().sort((i, j) => (i === sel) - (j === sel)).forEach(i => {
      const r = D.rows[i], on = i === sel; if (!onHere(r) || !r.box || !on && (!all || !r.ref && Math.max(r.box[2] - r.box[0], r.box[3] - r.box[1]) > c.px(40))) return; const x = on && run >= 0 && r.runs ? r.runs[run] : null; if (x) { out.push(frame(x.box, `cmp-m cmp-${x.gone ? "del" : "add"} cmp-on` + (two() && x.gone !== (how === "before") ? " cmp-was" : ""))); return; }
      const t = tell(r).tone, side = how === "before" ? "was" : "is", none = two() && !r[side] && !!(r.was || r.is);
      if (r.was && r.is && r.move && how === "both") { const p = r.was, q = r.is; out.push(frame(p, "cmp-m cmp-was" + (on ? " cmp-on" : "")), s("line", { x1: (p[0] + p[2]) / 2, y1: (p[1] + p[3]) / 2, x2: (q[0] + q[2]) / 2, y2: (q[1] + q[3]) / 2, class: "cmp-m cmp-path", "vector-effect": "non-scaling-stroke" }), frame(q, `cmp-m cmp-${t}` + (on ? " cmp-on" : ""))); }
      else if (!none || on) out.push(frame(how !== "both" && r[side] || r.box, `cmp-m cmp-${t}` + (on ? " cmp-on" : "") + (none ? " cmp-was" : "")));
    });
    into.replaceChildren(...out);
  }
  function hit([x, y], side) {   // side: the version pressed on, "is" or "was", when the two are apart
    let best = -1, one = -1, area = Infinity; const e = c.px(6);
    const on = (q, i, j) => { if (q && x >= q[0] - e && x <= q[2] + e && y >= q[1] - e && y <= q[3] + e) { const m = (q[2] - q[0]) * (q[3] - q[1]); if (m < area) { area = m; best = i; one = j; } } };
    D.rows.forEach((r, i) => { if (i >= n() || !onHere(r)) return; for (const q of side ? [r[side]] : [r.is, r.was]) on(q, i, -1);
      if (runsOf(r).length) r.runs.forEach((t, j) => { if (t.layers.includes(lay) && !(side && t.gone !== (side === "was"))) on(t.box, i, j); }); });
    pick(best, false, one);
  }

  const words = l => typeof l === "string" ? h("span", { class: "cmp-w" }, l) : h("span", { class: "cmp-w" }, l[0] && l[0] + " ", h("del", null, l[1]), " ", h("span", { "aria-hidden": "true" }, "→"), " ", h("ins", null, l[2]));
  function listing() {
    const all = D.rows.length; count.textContent = all ? total() : ""; prev.disabled = next.disabled = !all;
    const notes = alone => notesOf(kind, D, A, B, alone).map(t => h("p", { class: "meta cmp-none" }, t));
    if (!all) { if (kind === "board" && A.sha !== B.sha) return rows.replaceChildren(...notes(true)); const p = h("p", { class: "meta cmp-none" }); rows.replaceChildren(p, ...notes(true)); A.sha === B.sha ? untouched(p) : alike(p); return; }
    const lines = l => l.length > 5 ? [...l.slice(0, 4).map(words), h("span", { class: "cmp-w cmp-more" }, tr(`and ${l.length - 4} more`)), ...l.slice(4).map(x => { const e = words(x); e.classList.add("cmp-over"); return e; })] : l.map(words);   // the rest once it is chosen
    rows.replaceChildren(...GROUPS.filter(([k]) => D.count[k]).map(([k, label]) => h("section", null, h("h4", null, k === "named" && folds() ? fold(label) : [h("span", null, label), h("span", { class: "cmp-c" }, String(D.count[k]))]), D.rows.map((r, i) => {
      if (r.k !== k || i >= n()) return null; const t = tell(r), e = h("button", { type: "button", class: "cmp-row", "data-i": String(i), "data-t": t.tone, "aria-current": String(i === sel) }, h("b", null, t.head), lines(t.lines));
      e.addEventListener("click", () => pick(i)); return [e, tracks(r, i)]; }))), ...notes(false));
  }
  /** Under a net: each of its new tracks and of those gone, a press goes to that one. Past five, the rest shows once the net is chosen. */
  function tracks(r, i) {
    const l = runsOf(r); if (!l.length) return null; const cutAt = l.length > 5 ? 4 : l.length;
    const one = (cls, t, tone, on, j) => { const e = h("button", { type: "button", class: "cmp-run" + cls, "data-t": tone, "data-j": j, "aria-current": j ? String(i === sel && +j === run) : null }, t); e.addEventListener("click", on); return e; };
    return h("div", { class: "cmp-runs", "data-i": String(i), "data-on": i === sel ? "" : null }, l.slice(0, cutAt).map((x, j) => one("", x.text, x.tone, () => pick(i, true, j), String(j))),
      l.length > cutAt ? [one(" cmp-more", tr(`and ${l.length - cutAt} more`), "", () => pick(i), null), ...l.slice(cutAt).map((x, j) => one(" cmp-over", x.text, x.tone, () => pick(i, true, j + cutAt), String(j + cutAt)))] : null);
  }
  const total = () => tr(n() === 1 ? "1 change" : `${n()} changes`);
  function fold(label) {
    const e = h("button", { type: "button", class: "cmp-fold", "aria-expanded": String(named) }, h("span", null, label), h("span", { class: "cmp-c" }, String(D.count.named)), icon("chevron-down"));
    e.addEventListener("click", () => { named = !named; if (sel >= n()) sel = -1; const at = rows.scrollTop; listing(); current(false); strips(); mark(); rows.scrollTop = at; const f = rows.querySelector(".cmp-fold"); if (f) f.focus({ preventScroll: true }); }); return e;
  }
  /** Both have the same file here: another part of the design changed, and the last revision that did change this one is a press away. */
  function untouched(p) {
    const at = rev => rev ? list.revs.findIndex(r => r.rev === rev) : 0, i = at(a), j = at(b), r = list.revs[j], key = kind === "board" ? "board" : "schematic";
    p.textContent = tr(i - j === 1 && r && r.n ? (kind === "board" ? `Revision ${r.n} didn't change the board.` : `Revision ${r.n} didn't change the schematic.`) : kind === "board" ? "The board is the same in both." : "The schematic is the same in both.");
    const k = list.revs.findIndex((r, x) => x > j && (r.what || []).includes(key) && list.revs[x + 1]), was = list.revs[k]; if (k < 0) return;
    const go = h("button", { type: "button", class: "btn", "data-size": "s" }, tr(`Show revision ${was.n || was.rev}`)); go.addEventListener("click", () => onPick(list.revs[k + 1].rev, was.rev));
    p.append(" ", tr(`Revision ${was.n || was.rev} was the last to change it.`)); p.after(h("div", { class: "dgn-acts" }, go));
  }
  /** No part or net of the schematic differs. Whether anything drawn does is read from the drawings themselves. */
  async function alike(p) {
    const x = A, y = B, my = turn, files = P => P.sheets.filter(sh => sh.file).map(sh => [sh.path, sh.file]), one = files(x), two = new Map(files(y));
    p.textContent = tr("No part or net differs.");
    const text = async (P, f) => { const r = await fetch(svg(P.sha, f)); if (!r.ok) throw new Error(String(r.status)); return (await r.text()).replace(/<(title|desc)>[^]*?<\/\1>|<!--[^]*?-->/g, ""); };
    let same = one.length === two.size;
    try { for (const [id, f] of one) { if (!same || my !== turn) break; same = two.has(id) && await text(x, f) === await text(y, two.get(id)); } } catch { return; }
    if (my !== turn || !p.isConnected) return;
    p.textContent = tr(same ? "The two drawings are the same. The file was saved again with nothing visible changed." : "No part or net differs. Other changes, such as notes and wires, are in colour on the drawing.");
  }
  function strips() {
    const ps = places(); strip.hidden = ps.length < 2; strip.setAttribute("aria-label", tr(kind === "board" ? "Layer" : "Sheet"));
    strip.replaceChildren(...ps.map(p => { const e = h("button", { type: "button", class: "cmp-p", "aria-pressed": String(p.id === cur()) }, kind === "board" ? h("i", { style: `background:${tint(p.id)}` }) : null, h("span", null, p.name), p.n ? h("span", { class: "cmp-c" }, String(p.n)) : null); e.addEventListener("click", () => to(p.id)); return e; }));
    const on = strip.querySelector("[aria-pressed=true]"); if (on) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2); fade();
  }
  async function to(id) { if (id === cur()) return; const over = kind !== "board"; place(id); if (sel >= 0 && !onHere(D.rows[sel])) { sel = -1; current(); } else if (sel >= 0 && run >= 0 && !D.rows[sel].runs[run].layers.includes(id)) { run = -1; current(false); } strips(); await draw(over); }
  function current(see = true) { for (const e of rows.querySelectorAll(".cmp-row")) { const on = +e.dataset.i === sel; e.setAttribute("aria-current", String(on)); if (on && see && run < 0) e.scrollIntoView({ block: "nearest" }); }
    for (const g of rows.querySelectorAll(".cmp-runs")) { const mine = +g.dataset.i === sel; g.toggleAttribute("data-on", mine); for (const e of g.querySelectorAll("[data-j]")) { const on = mine && +e.dataset.j === run; e.setAttribute("aria-current", String(on)); if (on && see) e.scrollIntoView({ block: "nearest" }); } }
    if (D && D.rows.length) count.textContent = sel >= 0 ? tr(`${sel + 1} of ${n()}`) : total(); }
  async function pick(i, fly = true, j = -1) {
    sel = i; run = j; current(); const r = D.rows[i], x = r && j >= 0 ? r.runs[j] : null; if (!r) return mark();
    const want = kind === "board" ? x ? x.layers : layersOf(r) : r.sheet ? [r.sheet] : []; if (want.length && !want.includes(cur())) { place(want[0]); strips(); await draw(kind !== "board"); if (sel !== i || run !== j) return; }
    if (fly && r.box) { const q = (x || r).box, g = Math.max(kind === "board" ? 1.5 : 8, Math.max(q[2] - q[0], q[3] - q[1]) * .5); c.flyBox([q[0] - g, q[1] - g, q[2] + g, q[3] + g]); } else mark();
  }
  const go = d => { const m = n(); if (m) pick(sel < 0 ? (d > 0 ? 0 : m - 1) : (sel + d + m) % m); };
  async function show(m) {
    mode = m; for (const e of seg.children) e.setAttribute("aria-pressed", String(e.dataset.m === m)); if (!c) return;
    const on = c, ls = layers.filter(L => L.m === shown()); if (ls.some(L => L.el.hidden)) await c.load(ls); if (mode !== m || c !== on) return;
    await apart(); if (mode !== m || c !== on) return; for (const L of layers) L.el.hidden = L.m !== shown(); mark(); cut();
  }

  return {
    node,
    open(k, x, y) { const fresh = k !== kind || !c; kind = k; a = x; b = y; if (fresh) { sel = -1; named = false; shut(); D = null; count.textContent = ""; prev.disabled = next.disabled = true; rows.replaceChildren(); strip.hidden = true; } return bring(fresh); },
    refresh: () => bring(false),
    key(e) {
      if (e.target && e.target.tagName === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(), eat = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === "escape") { eat(); if (sel >= 0) pick(-1); else onClose(); }
      else if (k === "n" || k === "j") { eat(); go(1); } else if (k === "p" || k === "k") { eat(); go(-1); }
      else if (k === "s") { eat(); show(WAYS[(WAYS.findIndex(w => w[0] === mode) + 1) % WAYS.length][0]); }
      else if (k === "b") { eat(); show(mode === "before" ? "after" : "before"); } else if (k === "c") { eat(); show("both"); }   // the older one alone, the newer one alone, both
      else if (c) c.key(e);
    },
    state: () => ({ kind, a, b, mode, at: cur(), sel, run, rows: D ? D.rows : null, n: n(), count: D ? D.count : null, busy: node.hasAttribute("data-wait") || !D && note.hidden === false && /…$/.test(note.textContent), note: note.hidden ? "" : note.textContent, view: c, old, split }),
  };
}
