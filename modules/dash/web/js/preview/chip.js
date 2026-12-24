// A chip's layout in the side panel: the frame every engineering view has (design.js) round the drawing (chipview.js). Layers and cells
// each open in the drawer, a press says what is there, and Measure lays a ruler, as in KLayout. The shapes come from chipfile.py.
import { h, tr, copyText } from "../core/dom.js";
import { designView, API } from "./design.js";
import { mount, shortCell } from "./chipview.js";
import { notesOn, roomsOn, tool } from "./placed.js";
import { pickCard, act } from "./card.js";
import { changesOf, twoUp } from "./twoup.js";

const num = v => (Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3)).replace(/\.?0+$/, "");
const um = v => num(v) + " µm", size = b => `${num(b[2] - b[0])} × ${num(b[3] - b[1])} µm`;
export const pack = (f, d) => fetch(API + "bin?" + new URLSearchParams({ key: d.key, f })).then(r => { if (!r.ok) throw new Error(tr("part of the layout is gone; open the file again")); return r.arrayBuffer(); });

/** What changed, as a reader knows it: a layer (of the whole chip unless a block is named), or a cell without its library's name. */
const called = (r, top) => { const [l, c] = r.cell ? ["", r.cell] : r.what.split(" in "); return !c ? r.what : !l ? shortCell(c) : c === top ? l : l + " " + tr("in") + " " + shortCell(c); };

export const chipView = (it, opts = {}) => designView(it, { ...opts, domain: chip });
function chip(F) {
  const { st, q } = F, load = (rev = st.rev) => F.load("layout", {}, rev), off = new Map();   // off: the layers switched by hand, kept from one version to the next
  F.compares = true;
  return {
    first: "chip", tabs: () => [["chip", "Layout"]], every: { chip: 10000 }, wait: { chip: "Reading the layout…" },
    panes: { chip: async was => { const r = await load(); return { ...await layout(F, r.data, off, was), ver: r.ver }; } },
    changed: { chip: ["chip"] }, doc: () => "path:" + F.place.path,
    compare: { tabs: ["chip"], make: o => twoUp({ ...o, load, diff: async (a, b) => { const [d, n] = await Promise.all([changesOf(q, a, b, F.signal), load(b)]); return { ...d, changes: d.changes.map(r => ({ ...r, what: called(r, n.data.top) })) }; }, mount: (el, data, press, bar) => mount(el, { data, load: pack, covered: () => [0, 0, bar()] }), ground: "dark" }) },
  };
}

async function layout(F, data, off, was) {
  const { st, root } = F, el = h("div", { class: "ev-view" }), card = pickCard({ onClose: () => letGo(), onShow: () => { if (!root.hasAttribute("data-wide")) st.room.shut(); } }), rule = h("div", { class: "ev-ruler", hidden: true }), stage = h("div", { class: "ev-stage ev-dark" }, el, rule, card.node);
  const V = mount(el, { data, load: pack, onpick: press, onview: () => drawRule(), low: F.low, covered: F.covered });
  const cells = new Map(data.cells.map(c => [c.name, c])), nameOf = l => l.name || l.id;
  let hit = null, ruler = null, measuring = false;   // ruler: [a, b] in um, b null until the second press

  // ---- the drawer's rooms: layers, and the cells to find one in
  const room = roomsOn(F, stage);
  const rows = h("div", { class: "ev-rows dgn-scr" });
  const set = (id, on) => { V.setLayer(id, on); off.set(id, on); };
  const paintLayers = () => rows.replaceChildren(...V.layers().filter(l => l.n).map(l => { const b = h("button", { type: "button", class: "cad-lrow", "aria-pressed": String(l.on), title: nameOf(l) }, h("i", { style: `background:${l.color}` }), h("span", null, nameOf(l))); b.addEventListener("click", () => { set(l.id, !l.on); paintLayers(); }); return b; }));
  const start = V.layers().map(l => [l.id, l.on]), quick = (label, f) => { const b = h("button", { type: "button", class: "btn", "data-size": "s" }, label); b.addEventListener("click", () => { for (const l of V.layers()) { const on = f(l); if (on !== l.on) set(l.id, on); } paintLayers(); }); return b; };
  const usual = new Map(start), L = room("layers", "Layers", h("div", { class: "dgn-acts" }, quick("Usual", l => usual.get(l.id)), quick("Metal", l => l.kind === "metal" || l.kind === "cut"), quick("Devices", l => l.kind === "dev" || l.kind === "imp" || l.kind === "well"), quick("All", () => true)), rows);
  for (const [id, on] of off) V.setLayer(id, on); paintLayers();

  const find = h("input", { type: "search", class: "cad-find", placeholder: tr("Find a cell"), "aria-label": tr("Find a cell") }), found = h("div", { class: "ev-rows dgn-scr" });
  const area = c => c.name === data.top ? Infinity : c.bbox ? (c.bbox[2] - c.bbox[0]) * (c.bbox[3] - c.bbox[1]) : 0;   // the large blocks are the ones looked for
  const names = [...cells.values()].filter(c => c.uses || c.name === data.top).sort((a, b) => area(b) - area(a) || shortCell(a.name).localeCompare(shortCell(b.name), undefined, { numeric: true }));
  const showCell = n => { if (n === data.top) V.fit(); else if (!V.show({ ids: [n] })) F.toast(tr("That cell isn't placed anywhere")); else card.hide(); };
  const paintCells = () => { const w = find.value.trim().toLowerCase(), xs = names.filter(c => !w || c.name.toLowerCase().includes(w));
    found.replaceChildren(...xs.slice(0, 200).map(c => { const b = h("button", { type: "button", class: "cad-lrow ev-cell", title: c.name }, h("span", null, shortCell(c.name), c.uses > 1 ? h("span", { class: "meta" }, "  ×" + c.uses.toLocaleString()) : null), c.bbox ? h("span", { class: "meta" }, size(c.bbox)) : null); b.addEventListener("click", () => showCell(c.name)); return b; }), ...(xs.length > 200 ? [h("p", { class: "meta" }, tr(`and ${xs.length - 200} more`))] : xs.length ? [] : [h("p", { class: "meta" }, "No cell by that name")])); };
  find.addEventListener("input", paintCells); find.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); found.querySelector("button")?.click(); } });
  const C = room("cells", "Cells", find, found); C.node._open = quiet => { paintCells(); if (!quiet && !matchMedia("(pointer:coarse)").matches) find.focus(); };

  // ---- a press: what is there, a point of the ruler, or a comment's place
  // A comment's name: the net and the layer, then the block it is in, or where it is when the shape is the chip's own.
  const target = p => { const own = !p.cell || p.cell === data.top, on = [p.labels && p.labels[0], p.layer && nameOf(p.layer)].filter(Boolean).join(", "); return !on ? own ? "" : shortCell(p.cell) : own ? p.labels && p.labels[0] ? on : `${on} at ${num(p.at[0])}, ${num(p.at[1])} µm` : `${on} in ${shortCell(p.cell)}`; };
  const notes = notesOn(F, { view: "chip", stage, V: () => V, pin: n => n.at, what: "Comment on the layout (C)", 
    about: p => ({ target: target(p), title: target(p) || tr("This place"), at: p.at.map(v => +v.toFixed(3)), area: p.layer && p.box ? p.box.map(v => +v.toFixed(3)) : null }),
    empty: finger => finger ? "No comments yet. Press + Comment, then tap the layout." : "No comments yet. Press + Comment (or C), then click the layout.", aimed: finger => finger ? "Tap the layout. Press + Comment again to stop." : "Click the layout. Esc stops.", card: on => { if (on) { card.hide(); measure(false); } } });
  function press(p, blank) {
    if (notes.pick(p)) return;
    if (measuring) { const at = p ? p.at : blank; if (at) { ruler = !ruler || ruler[1] ? [at, null] : [ruler[0], at]; drawRule(); } return; }
    hit = p; paintCard();
  }
  const held = () => stage.toggleAttribute("data-sel", !!hit || measuring);   // Escape is this view's until they are let go (preview.js)
  function paintCard() {
    const p = hit; held(); if (!p) return card.hide();
    const c = cells.get(p.cell), dl = (k, v) => v ? [h("dt", null, k), h("dd", null, v)] : [], nets = (p.labels || []).slice(0, 4).join(", ");
    card.show({ title: [p.layer ? h("i", { class: "ev-dot", style: `background:${p.layer.color}` }) : null, p.layer ? nameOf(p.layer) : shortCell(p.cell)], meta: nets || null,
      details: [h("dl", null, dl("Size", p.box ? size(p.box) : c && c.bbox ? size(c.bbox) : ""), dl("Cell", p.cell ? shortCell(p.cell) : ""), dl("Inside", (p.cells || []).slice(0, -1).map(c => shortCell(c.name)).join(" › ")), dl("Here", `${num(p.at[0])}, ${num(p.at[1])} µm`), dl("Under it", p.of > 1 ? tr(`${p.i + 1} of ${p.of}, press again for the next`) : ""))],
      acts: [act("Comment", () => { const x = hit; letGo(); notes.ask({ target: target(x), title: target(x) || tr("This place"), at: x.at.map(v => +v.toFixed(3)), area: x.layer && x.box ? x.box.map(v => +v.toFixed(3)) : null }); }),
        p.layer ? act("Only this layer", () => { for (const l of V.layers()) set(l.id, l.id === p.layer.id); paintLayers(); L.show(true); }) : null, p.cell && p.cell !== data.top ? act("Show each of this cell", () => showCell(p.cell)) : null, p.cell ? act("Copy name", () => copyText(p.cell)) : null] });
  }
  const letGo = () => { hit = null; V.clear(); paintCard(); };

  // ---- the ruler
  const M = tool("Measure", "Measure between two points (M)", () => measure(!measuring), { "aria-pressed": "false" });
  function measure(on) { measuring = on; if (on && notes.aiming()) notes.key({ key: "Escape", preventDefault() {}, stopPropagation() {} }); if (!on) ruler = null; else if (hit) letGo(); M.setAttribute("aria-pressed", String(on)); stage.toggleAttribute("data-aim", on || notes.aiming()); held(); drawRule(); }
  function drawRule() {
    rule.hidden = !measuring; if (!measuring) return;
    if (!ruler || !ruler[1]) { const p = ruler && V.project(ruler[0]); rule.replaceChildren(...(p ? [h("i", { class: "ev-end", style: `left:${p[0]}px;top:${p[1]}px` })] : []), h("span", { class: "ev-say" }, ruler ? "Now the second point" : "Press the first point")); return; }
    const [a, b] = ruler, [p, q] = [V.project(a), V.project(b)], dx = b[0] - a[0], dy = b[1] - a[1], w = Math.hypot(q[0] - p[0], q[1] - p[1]);
    rule.replaceChildren(h("i", { class: "ev-line", style: `left:${p[0]}px;top:${p[1]}px;width:${w}px;transform:rotate(${Math.atan2(q[1] - p[1], q[0] - p[0])}rad)` }), h("i", { class: "ev-end", style: `left:${p[0]}px;top:${p[1]}px` }), h("i", { class: "ev-end", style: `left:${q[0]}px;top:${q[1]}px` }),
      h("span", { class: "ev-len", style: `left:${(p[0] + q[0]) / 2}px;top:${(p[1] + q[1]) / 2}px` }, h("b", null, um(Math.hypot(dx, dy))), dx && dy ? h("span", null, `Δx ${num(Math.abs(dx))}  Δy ${num(Math.abs(dy))}`) : null));
  }

  if (data.notes && data.notes.length) stage.append(h("p", { class: "meta ev-foot" }, data.notes.join("; ")));
  await V.ready; const old = was && was.at && was.at();   // a save drawn in place of the last one: what was pressed, measured and looked for stays
  if (old) { V.setView(old.view); find.value = old.find; if (old.measuring) { measure(true); ruler = old.ruler; drawRule(); } else if (old.hit) V.press(old.hit.at, old.hit.i); }
  return {
    node: stage, tools: [L.button, C.button, M, ...notes.tools], zoom: { in: () => V.zoom(1.5), out: () => V.zoom(1 / 1.5), fit: () => V.fit() }, notes: { open: notes.open, load: notes.load }, at: () => ({ view: V.view(), hit, ruler, measuring, find: find.value }), room: name => name === "comments" ? notes.toggle(true) : { layers: L, cells: C }[name]?.show(true, true), V, shown: () => { V.resize(); held(); drawRule(); notes.shown(); }, moved: () => V.settle(),
    key(e) {
      if (notes.key(e)) return true; const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (plain && (e.key === "m" || e.key === "M")) { e.preventDefault(); measure(!measuring); return true; }
      if (e.key === "Escape" && (measuring || hit)) { e.preventDefault(); e.stopPropagation(); measuring ? ruler ? (ruler = null, drawRule()) : measure(false) : letGo(); return true; }
      return false;
    },
  };
}
