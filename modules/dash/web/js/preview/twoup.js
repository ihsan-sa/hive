// Two versions of a chip layout, a simulation or a 3D model: laid over each other, under a line you drag, or side by side, with a list of what
// changed. The bar and the list are the board's (compare.js); the view draws the two versions itself (compare() in chipview.js, plotview.js and
// compare_model.js).
import { h, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { API, getJ } from "./design.js";
import { ago } from "../core/format.js";
import { draftName } from "./sent.js";
import { sideNames, edgeFade } from "./splitbar.js";

/** What b has that a hasn't, and the other way round, in the server's words. b: null for the newest. */
export const changesOf = (q, a, b, signal) => getJ(API + "diff?" + q(b ? { a, b } : { a }), signal);
const TONE = { add: "add", del: "del", mod: "chg" }, GROUPS = [["mod", "Changed"], ["add", "Added"], ["del", "Removed"]], WAYS = [["over", "Overlay"], ["slide", "Slider"], ["side", "Side by side"]], FAR = 4;   // how many revisions back a change is looked for by itself
const words = l => typeof l === "string" ? h("span", { class: "cmp-w" }, l) : h("span", { class: "cmp-w" }, tr(l[0]) + " ", h("del", null, l[1]), " ", h("span", { "aria-hidden": "true" }, "→"), " ", h("ins", null, l[2]));

/** revs() the list of revisions; onPick(a, b) when others are chosen; onClose(); load(rev, place, of) → { data } of one version, rev null for the
 *  newest, place as version of numbers them (its own without one), data null when it has no such place; diff(a, b, on) → its changes, on() false once they are no longer asked for; mount(el, data, press, over) → the view, over() how far down the buttons reach, press(change) when one is pressed on the drawing, null for none; places(data) → [{ id, name }] when a version has several drawings (a
 *  simulation's tables), a change's own is its .table, start() the one to begin on. ground: "dark" for a drawing on black, "solid" for a 3D model. Returns { node, open(tab, a, b), refresh, key, state }. */
export function twoUp({ revs, onPick, onClose, load, diff, mount, places = () => [], start = () => 0, ground = "graph" }) {
  let a = null, b = null, tab = "", V = null, D = null, L = [], sel = -1, way = "over", at = 0, turn = 0, list = null, drawn = [], failed = false;
  const pickA = h("select", { class: "cmp-rev", "aria-label": "Before" }), pickB = h("select", { class: "cmp-rev", "aria-label": "After" }), shortA = h("span", { class: "cmp-short", "aria-hidden": "true" }), shortB = h("span", { class: "cmp-short", "aria-hidden": "true" });
  const seg = h("div", { class: "seg cmp-seg", role: "group", "aria-label": "Show" }, WAYS.map(([k, label]) => { const e = h("button", { type: "button", "data-m": k, "aria-pressed": String(k === way) }, label); e.addEventListener("click", () => show(k)); return e; }));
  const ib = (label, ic, on) => { const e = h("button", { type: "button", class: "cad-ib", title: label, "aria-label": label }, icon(ic)); e.addEventListener("click", on); return e; };
  const prev = ib("Previous change (P)", "chevron-up", () => go(-1)), next = ib("Next change (N)", "chevron-down", () => go(1)), count = h("span", { class: "cmp-n", "aria-live": "polite" });
  const fit = h("button", { type: "button", class: "btn cmp-fit", "data-size": "s", title: "Fit (F)" }, "Fit"); fit.addEventListener("click", () => { if (V) V.fit(); });
  const done = h("button", { type: "button", class: "btn cmp-done", "data-size": "s" }, "Done"); done.addEventListener("click", () => onClose());
  const head = h("div", { class: "cmp-head" }, h("label", { class: "cmp-side", "data-t": "del" }, h("i"), shortA, pickA), h("span", { class: "cmp-to", "aria-hidden": "true" }, icon("chevron-right")), h("label", { class: "cmp-side", "data-t": "add" }, h("i"), shortB, pickB), done);
  const rows = h("div", { class: "cmp-list" }), strip = h("div", { class: "cmp-strip", role: "group", hidden: true }), note = h("p", { class: "cad-load meta cmp-note", role: "status" }), el = h("div", { class: "ev-view" }), names = sideNames();
  const tools = h("div", { class: "cmp-tools" }, seg, fit), over = () => tools.offsetTop + tools.offsetHeight;   // how much of the drawing the buttons cover
  const stage = h("div", { class: "cmp-stage ev-stage ev-" + ground }, el, tools, ground === "graph" ? null : names.node, strip, note);
  const node = h("div", { class: "cmp cmp-two", role: "region", "aria-label": "Compare revisions" }, head, h("div", { class: "cmp-main" }, h("div", { class: "cmp-sidebar" }, h("div", { class: "cmp-bar" }, count, prev, next), rows), stage));

  const fade = edgeFade(strip);
  for (const [e, isA] of [[pickA, true], [pickB, false]]) e.addEventListener("change", () => {
    const i = isA ? +pickA.value : +pickB.value, o = isA ? +pickB.value : +pickA.value, older = Math.max(i, o), newer = Math.min(i, o); if (i === o) return heads();
    onPick(list.revs[older].rev, newer ? list.revs[newer].rev : null);
  });
  const named = (r, long) => r.rev === "draft" ? draftName(r.t, true) : r.n ? tr(`${long ? "Revision" : "Rev"} ${r.n}`) : r.rev;
  function heads() {
    if (!list) return; const on = rev => rev ? list.revs.findIndex(r => r.rev === rev) : 0;
    for (const [e, rev, sh] of [[pickA, a, shortA], [pickB, b, shortB]]) {
      const o = on(rev), r = list.revs[o]; e.replaceChildren(...list.revs.map((r, i) => h("option", { value: String(i), selected: i === o || null }, [named(r, true), i ? "" : tr("newest"), ago(r.t * 1000), r.title || ""].filter(Boolean).join(", ").slice(0, 90))));
      e.value = String(o); e.title = e.selectedOptions[0] ? e.selectedOptions[0].textContent : ""; sh.textContent = r ? [named(r), o ? ago(r.t * 1000) : r.rev === "draft" ? "" : tr("newest")].filter(Boolean).join(", ") : "";
    }
  }
  const say = (t, small = false) => { note.textContent = t ? tr(t) : ""; note.hidden = !t; note.toggleAttribute("data-small", small); };
  const drop = () => { if (V) V.destroy(); V = null; el.replaceChildren(); names.show(""); };
  const called = () => [a, b].map(rev => { const r = list && list.revs[rev ? list.revs.findIndex(r => r.rev === rev) : 0]; return r ? named(r) : ""; });
  const press = r => { const i = r ? L.indexOf(r) : -1; if (i < 0 && sel < 0) return; sel = i; mark(true); if (i < 0) V.clear(); else V.show({ ...of(r), stay: true }); };

  /** Both versions, and with again what changed. keep: the stretch looked at stays, as when a save comes in. The drawing there stays until the new one is made. */
  const idOf = r => [r.kind, r.what, r.note || "", r.table || 0].join(" ");
  async function bring(again, keep) {
    let made = null, pane = null; const my = ++turn, was = sel >= 0 && L[sel] ? idOf(L[sel]) : ""; node.toggleAttribute("data-wait", !!V); if (!V) say("Drawing both revisions…");
    try {
      const [x, y, d, l] = await Promise.all([load(a, at, b), load(b, at), again || !D ? diff(a, b, () => my === turn) : D, revs()]); if (my !== turn) return true;
      pane = h("div", { class: "ev-view", style: "visibility:hidden" }); el.append(pane); made = mount(pane, y.data, press, over); await made.ready; if (my !== turn) return true; list = l; await made.compare(x.data, way, d, called()); if (my !== turn) return true;
      const eye = keep && V && V.view(); if (V) V.destroy(); V = made; made = null; el.replaceChildren(pane); pane.style.visibility = ""; if (eye) V.setView(eye); D = d; names.set(...called()); names.show(way); L = GROUPS.flatMap(([k]) => D.changes.filter(r => r.kind === k)); sel = L.findIndex(r => idOf(r) === was);
      say(""); failed = false; if (sel >= 0 && keep) V.show({ ...of(L[sel]), stay: true });
      const ps = drawn = places(y.data); strip.hidden = ps.length < 2; strip.replaceChildren(...ps.map(p => { const n = L.filter(r => (r.table || 0) === p.id).length, e = h("button", { type: "button", class: "cmp-p", "aria-pressed": String(p.id === at) }, h("span", null, p.name), n ? h("span", { class: "cmp-c" }, String(n)) : null); e.addEventListener("click", () => to(p.id)); return e; }));
      const here = strip.querySelector("[aria-pressed=true]"); if (here) strip.scrollLeft = Math.max(0, here.offsetLeft - strip.clientWidth / 2 + here.offsetWidth / 2); fade();
      heads(); listing(); return true;
    } catch (e) {
      if (my !== turn || e.name === "AbortError") return true; const t = tr("These two can't be compared:") + " " + (e.message || e);
      try { list ||= await revs(); heads(); } catch { /* the choices stay as they were */ } say(t, !!V); return false;
    } finally { if (made) { made.destroy(); pane.remove(); } if (my === turn) node.removeAttribute("data-wait"); }
  }
  async function to(id) { if (id === at) return; at = id; drop(); return bring(false, false); }

  function listing() {
    const n = L.length, home = new Set(L.map(r => r.table || 0)).size > 1 ? r => drawn.find(p => p.id === (r.table || 0))?.name : () => ""; prev.disabled = next.disabled = !n; counted();
    const more = [...(D.more ? [tr(`and ${D.more} more`)] : []), ...(D.same ? [tr(D.same === 1 ? "1 trace is the same" : `${D.same} traces are the same`)] : []), ...(D.notes || [])];
    rows.replaceChildren(...(n ? GROUPS.map(([k, label]) => { const c = L.filter(r => r.kind === k).length; return !c ? null : h("section", null, h("h4", null, h("span", null, label), h("span", { class: "cmp-c" }, String(c))), L.map((r, i) => {
      if (r.kind !== k) return null; const e = h("button", { type: "button", class: "cmp-row", "data-i": String(i), "data-t": TONE[r.kind], "aria-current": String(i === sel) }, h("b", null, r.what), home(r) ? h("span", { class: "cmp-w cmp-at" }, home(r)) : null, r.note && !(r.lines || []).length || r.note && r.note.length < 60 ? h("span", { class: "cmp-w" }, r.note) : null, (r.lines || []).slice(0, 5).map(words));
      e.addEventListener("click", () => pick(i)); return e; })); }).filter(Boolean) : alike()), ...more.map(t => h("p", { class: "meta cmp-none" }, t)));
  }
  /** Nothing changed between the two. When one follows the other, the last revision that did change this is looked for behind them, FAR at a time, and is
   *  then a press away, as the board's list has it (compare.js untouched). Otherwise a button goes one further back. */
  function alike() {
    const R = list.revs, on = rev => rev ? R.findIndex(r => r.rev === rev) : 0, i = on(a), near = i - on(b) === 1, r = R[on(b)], my = turn, acts = h("div", { class: "dgn-acts" }), n = k => R[k].n || R[k].rev;
    const said = tr(near && r.n ? `Revision ${r.n} changed nothing here.` : "These two are the same here."), p = h("p", { class: "meta cmp-none", role: "status" }, said), add = t => { p.textContent = [said, tr(t)].join(" "); };
    const offer = (label, go) => { const e = h("button", { type: "button", class: "btn", "data-size": "s" }, label); e.addEventListener("click", go); acts.replaceChildren(e); };
    const further = k => { if (R[k]) offer([tr("Compare with"), named(R[k])].join(" "), () => onPick(R[k].rev, b)); };
    if (i < 0) return [p]; if (!near || !R[i + 1]) { further(i + 1); return [p, acts]; }
    const look = async k => {
      acts.replaceChildren(); add("Looking for the last one that did…");
      try {
        for (const end = k + FAR; k < end && R[k + 1]; k++) {
          const d = await diff(R[k + 1].rev, R[k].rev, () => my === turn); if (my !== turn) return;
          if (d.changes.length) { const from = R[k + 1].rev, to = R[k].rev; add(`Revision ${n(k)} was the last to change it.`); return offer(tr(`Show revision ${n(k)}`), () => onPick(from, to)); }
        }
        add(`It is the same since revision ${n(k)}.`); if (R[k + 1]) offer(tr("Look further back"), () => look(k));
      } catch { if (my === turn) { p.textContent = said; further(i + 1); } }
    };
    look(i); return [p, acts];
  }
  function counted() { const n = L.length; count.textContent = !D ? "" : sel >= 0 ? tr(`${sel + 1} of ${n}`) : n ? tr(n === 1 ? "1 change" : `${n} changes`) : ""; }
  function mark(see) { for (const e of rows.querySelectorAll(".cmp-row")) { const on = +e.dataset.i === sel; e.setAttribute("aria-current", String(on)); if (on && see) e.scrollIntoView({ block: "nearest" }); } counted(); }
  async function pick(i) {
    sel = i; mark(true); const r = L[i]; if (!r) return V && V.clear();
    if ((r.table || 0) !== at) { await to(r.table || 0); if (L[sel] !== r) return; mark(true); }
    if (V && (r.where || r.id != null)) V.show(of(r));
  }
  const of = r => ({ box: r.where || undefined, ids: r.ids || (r.id != null ? [r.id] : undefined), dir: r.dir, two: r.two, place: r.place });
  const go = d => { const n = L.length; if (n) pick(sel < 0 ? (d > 0 ? 0 : n - 1) : (sel + d + n) % n); };
  /** Another way to lay them over each other. A newer pair or way meanwhile has the word. */
  async function show(m) {
    way = m; for (const e of seg.children) e.setAttribute("aria-pressed", String(e.dataset.m === m)); if (!V) return;
    const my = turn, v = V, mine = () => my === turn && v === V && way === m;
    try { const x = await load(a, at, b); if (!mine()) return; await v.compare(x.data, m, D, called()); if (!mine()) return; names.show(m); if (failed) { failed = false; say(""); } }
    catch (e) { if (mine() && e.name !== "AbortError") { failed = true; say(tr("These two can't be compared:") + " " + (e.message || e), true); } }
  }

  return {
    node,
    open(k, x, y) { const fresh = k !== tab || x !== a || y !== b || !V; tab = k; if (fresh) sel = -1; if (!V) at = start(); a = x; b = y; return bring(fresh, false); },
    refresh: () => bring(true, true),
    destroy() { turn++; drop(); D = null; node.removeAttribute("data-wait"); },   // put away: open() draws it again
    key(e) {
      if (e.target && e.target.tagName === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(), eat = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === "escape") { eat(); if (sel >= 0) { sel = -1; mark(); if (V) V.clear(); } else onClose(); }
      else if (k === "n" || k === "j") { eat(); go(1); } else if (k === "p" || k === "k") { eat(); go(-1); }
      else if (k === "s") { eat(); show(WAYS[(WAYS.findIndex(w => w[0] === way) + 1) % WAYS.length][0]); }
      else if (k === "f" || k === "0") { eat(); if (V) V.fit(); }
      else if (V && V.key) V.key(e);
    },
    state: () => ({ kind: tab, a, b, mode: way, at, sel, rows: D ? L : null, count: D ? D.count : null, busy: node.hasAttribute("data-wait") || !D && !note.hidden && /…$/.test(note.textContent), note: note.hidden ? "" : note.textContent, view: V }),
  };
}
