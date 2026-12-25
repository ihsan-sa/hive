// A simulation's or a measurement's result in the side panel: the frame every engineering view has (design.js) round the plot
// (plotview.js). The traces are chosen in the drawer, two cursors read what lies between them, and a run saved over the last one takes its
// place with the same traces and the same stretch in view. The numbers come from simdata.py.
import { h, tr } from "../core/dom.js";
import { designView, getJ, API } from "./design.js";
import { mount, say } from "./plotview.js";
import { notesOn, roomsOn } from "./placed.js";
import { tool } from "./ruler.js";
import { changesOf, twoUp } from "./twoup.js";

const MOST = 64;   // traces at once, as many as simdata.py gives in one answer
const nameOf = d => d.tables[d.table].name;

export const tracesView = (it, opts = {}) => designView(it, { ...opts, domain: traces });
function traces(F) {
  const { st, q } = F, from = new WeakMap();   // from: a plot's data → the version it is of
  const T = { at: "", n: null, on: new Map(), hues: new Map() };   // at: the plot asked for, in a file with several; n: the number of the one shown (null: the server says); hues: the colour each trace has had; on: plot → the names of the traces chosen in it
  F.compares = true;

  /** One plot of a version: { data, ver }, data null when that version has none called name. A plot and a trace are numbered by their place
   *  in the file, which the next run may change, so the numbers are checked by name. name "": the one numbered n. */
  async function load(rev = st.rev, name = T.at, n = T.n) {
    let table = n, pick = "", r;
    for (let i = 0; i < 4; i++) {
      r = await F.load("series", { ...(table != null ? { table } : {}), ...(pick ? { pick } : {}) }, rev); const d = r.data; from.set(d, rev);
      const t = name ? d.tables.findIndex(x => x.name === name) : d.table; if (t < 0) return { ...r, data: null };
      if (t !== d.table) { table = t; pick = ""; continue; }
      const want = T.on.get(nameOf(d)), ids = want && !d.values ? d.all.filter(x => want.has(x.name)).slice(0, MOST).map(x => x.id).join(",") : "";
      if (!ids || ids === d.traces.map(x => x.id).join(",")) break; pick = ids;
    }
    return r;
  }
  /** The samples of a stretch, of the very data they are asked for. Once the file is saved over there are none: the outline stays until the new run is in. */
  async function stretch(x0, x1, ids, d) {
    const rev = from.get(d), r = await getJ(API + "series?" + q({ table: d.table, x0, x1, pick: ids.join(","), ...(rev ? { rev } : {}) }), F.signal);
    if (r.key !== d.key) throw new DOMException("saved over", "AbortError"); return r;
  }
  const turn = async name => { if (!F.free("plot")) return false; const was = T.at; T.at = name; const ok = await F.redo("plot"); if (!ok) T.at = was; return ok; };
  /** The plot numbered at in version of, in version rev: by its name, and when each has only one, that one. */
  async function twin(rev, at, of) {
    const n = (await load(of, "", at)).data, r = await load(rev, nameOf(n), at); if (r.data || n.tables.length > 1) return r;
    const one = await load(rev, "", 0); return one.data.tables.length > 1 ? r : one;
  }
  return {
    first: "plot", tabs: () => [["plot", "Traces"]], every: { plot: 5000 }, wait: { plot: "Reading the result…" }, doc: () => "path:" + F.place.path,
    panes: { plot: async was => { let r = await load(); if (!r.data) r = await load(st.rev, "", null); T.n = r.data.table; return { ...await plot(F, T, r.data, { stretch, turn }, was), ver: r.ver }; } },
    compare: { tabs: ["plot"], make: o => twoUp({ ...o, start: () => T.n || 0, places: d => d.tables.map((t, id) => ({ id, name: t.name })), diff: (a, b) => changesOf(q, a, b, F.signal),
      load: (rev, at, of) => of === undefined ? load(rev, "", at) : twin(rev, at, of), mount: (el, data) => mount(el, { data, hues: T.hues, load: stretch }) }) },
  };
}

async function plot(F, T, data, { stretch, turn }, was) {
  const here = nameOf(data), several = data.tables.length > 1, list = !!data.values;   // list: a single point, whose values are read, not drawn
  const el = h("div", { class: "ev-view" }), stage = h("div", { class: "ev-stage ev-graph" }, el), named = new Map(data.all.map(t => [t.name, t]));
  const V = mount(el, { data, hues: T.hues, load: stretch, onpick: press, onview: () => told(), onlist: () => L.show(true), onlayers: () => { T.on.set(here, new Set(V.layers().filter(l => l.on).map(l => l.name))); rowsNow(); } });
  let hit = false;   // a place was pressed, and its values stand there

  // ---- the traces, in the drawer
  const room = roomsOn(F, stage), find = h("input", { type: "search", class: "cad-find", placeholder: tr("Find a trace"), "aria-label": tr("Find a trace") }), rows = h("div", { class: "ev-rows dgn-scr" });
  const quick = (label, title, fn) => { const b = h("button", { type: "button", class: "btn", "data-size": "s", title }, label); b.addEventListener("click", fn); return b; };
  const found = () => { const w = find.value.trim().toLowerCase(); return V.layers().filter(l => !w || l.name.toLowerCase().includes(w)); };
  const range = t => t.min == null ? "" : t.min === t.max ? say(t.last, t.unit) : say(t.min, t.unit) + " – " + say(t.max, t.unit);
  /** Switches traces on or off, no more on at once than one answer holds. */
  function set(ls, on) {
    const free = MOST - V.layers().filter(l => l.on).length, off = ls.filter(l => l.on !== on); for (const l of on ? off.slice(0, free) : off) V.setLayer(l.id, on);
    if (on && off.length > free) F.toast(tr(`${MOST} traces are the most at once`), "", null, { key: "most" });
  }
  const rowsNow = () => { if (L.node.hidden) return; const xs = found(), top = rows.scrollTop;
    rows.replaceChildren(...xs.slice(0, 300).map(l => { const t = named.get(l.name) || {}, b = h("button", { type: "button", class: "cad-lrow ev-cell", "aria-pressed": String(l.on), title: l.name, "data-id": String(l.id) }, h("i", { style: `background:${l.color || "var(--ink-3)"}` }), h("span", null, l.name), h("span", { class: "meta" }, l.kind === "digital" ? "" : range(t))); b.addEventListener("click", () => { set([l], !l.on); rows.querySelector(`[data-id="${l.id}"]`)?.focus({ preventScroll: true }); }); return b; }),
      ...(xs.length > 300 ? [h("p", { class: "meta" }, tr(`and ${xs.length - 300} more`))] : xs.length ? [] : [h("p", { class: "meta" }, "No trace by that name")])); rows.scrollTop = top; };
  const L = room("traces", "Traces", h("div", { class: "dgn-acts" }, quick("Usual", "The first few of each kind", () => { if (!F.free("plot")) return; T.on.delete(here); F.redo("plot"); }), quick("All", "All in the list", () => set(found(), true)), quick("None", "", () => set(V.layers(), false))), find, rows);
  L.node._open = quiet => { rowsNow(); if (!quiet && !matchMedia("(pointer:coarse)").matches) find.focus(); };
  find.addEventListener("input", rowsNow); find.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const l = found()[0]; if (l) set([l], !l.on); } });

  // ---- comments: about a trace at a place on x, so the pin stays on the trace when the next run moves it
  const at = p => { const t = data.all.find(t => t.id === p.at.id), sheet = several ? here : ""; if (list) { const [name, v] = data.values[p.at.id]; return { target: name, at: [p.at.id, v ?? 0], sheet }; } return { target: t ? t.name : "", title: [t && t.name, say(p.at.x, data.x.unit)].filter(Boolean).join(", "), at: [p.at.x, p.at.y ?? 0], sheet }; };
  const notes = notesOn(F, { view: "plot", stage, V: () => V, about: at, what: "Comment on the result (C)", 
    part: n => several && n.sheet || "", away: n => !!n.sheet && n.sheet !== here && data.tables.some(t => t.name === n.sheet), turn: n => turn(n.sheet).then(ok => ok && F.st.panes.plot.notes?.open(n.id)),
    pin: n => { if (n.sheet && several && n.sheet !== here) return null; const t = named.get(n.target); if (n.target && !t) return null; if (list) return { id: data.values.findIndex(r => r[0] === n.target) }; return t ? { x: n.at[0], id: t.id } : { x: n.at[0], y: n.at[1] }; },
    empty: finger => finger ? "No comments yet. Press + Comment, then tap a trace." : "No comments yet. Press + Comment (or C), then click a trace.", aimed: finger => finger ? "Tap a trace. Press + Comment again to stop." : "Click a trace. Esc stops.", card: on => { if (on) letGo(); } });
  function press(p) { const aiming = notes.aiming(); if (notes.pick(p)) { if (aiming) V.clear(); return; } hit = !!p; if (p && list) V.show({ ids: [p.at.id] }); told(); }
  const letGo = () => { hit = false; V.clear(); told(); };

  // ---- the cursors
  const K = tool("Cursors", "Two cursors, and what lies between them (M)", () => cursors(), { "aria-pressed": "false" });
  const cursors = (on = !V.view().cursors) => { hit = false; V.cursors(on); };
  /** Escape is this view's until the cursors and the pressed place are let go (preview.js). */
  function told() { const on = !!V.view().cursors; K.setAttribute("aria-pressed", String(on)); stage.toggleAttribute("data-sel", hit || on); }

  const plots = several ? h("select", { class: "m3d-b ev-plots", title: "Plots in this file", "aria-label": "Plots in this file" }, data.tables.map((t, i) => h("option", { value: t.name, selected: i === data.table || null }, t.name))) : null;
  if (plots) plots.addEventListener("change", async () => { if (await turn(plots.value) === false) plots.value = here; });
  if (data.notes && data.notes.length) stage.append(h("p", { class: "meta ev-foot" }, data.notes.map(tr).join("; ")));
  await V.ready; const old = was && was.at && was.at(); if (old) find.value = old.find; if (old && old.plot === here) V.setView(old.view);
  return {
    node: stage, tools: [plots, ...(list ? [] : [L.button, K]), ...notes.tools], zoom: list ? null : { in: () => V.zoom(1.5), out: () => V.zoom(1 / 1.5), fit: () => V.fit() }, notes: { open: notes.open, load: notes.load }, V,
    at: () => ({ plot: here, view: V.view(), find: find.value }), room: name => name === "comments" ? notes.toggle(true) : name === "traces" && !list && L.show(true, true), shown: () => { V.resize(); told(); notes.shown(); },
    key(e) {
      if (notes.key(e)) return true; const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (plain && !list && (e.key === "m" || e.key === "M")) { e.preventDefault(); cursors(); return true; }
      if (e.key === "Escape" && (hit || V.view().cursors)) { e.preventDefault(); e.stopPropagation(); hit ? letGo() : cursors(false); return true; }
      return false;
    },
  };
}
