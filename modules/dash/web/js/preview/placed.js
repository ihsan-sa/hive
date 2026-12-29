// What the views with their own canvas share: the drawer's rooms, the ruler, and comments. A chip's layout (chip.js), a board's Gerbers
// (gerbers.js) and a simulation's traces (traces.js) use them. The list, the words and the rules of comments are the board's (notelist.js);
// only where a comment stands differs. A comment is { view, target, at, area }: target is what it is about (a layer's shape, a trace), at
// the place in the view's own units.
import { h, tr } from "../core/dom.js";
import { viewOnly } from "../core/store.js";
import { icon } from "../ui/icons.js";
import { noteBox, draftOf, placeBox, touch } from "./notebox.js";
import { noteList, stateOf, paintTool, pinned, stillPicked } from "./notelist.js";
import { notesApi, sendRow } from "./model3d.js";
import { tool } from "./ruler.js";

const LOOK = { fixed: "fixed", done: "done" };
export const shut = fn => { const b = h("button", { type: "button", class: "cad-ib", title: "Close", "aria-label": "Close" }, icon("close")); b.addEventListener("click", fn); return b; };

/** The drawer's rooms of a view: room(name, title, ...body) → { node, button, show(on, quiet) }. The button goes in the dock; node._open(quiet) runs as the room opens, quiet when it was open before the view was made again. */
export const roomsOn = (F, stage) => (name, title, ...body) => {
  const node = h("div", { class: "cad-layers dgn-room", hidden: true, role: "group", "aria-label": title }, h("div", { class: "dgn-rh" }, h("b", null, title), shut(() => show(false))), ...body);
  const button = tool(title, title, () => show(node.hidden), { "aria-pressed": "false" });
  function show(on, quiet) { node.hidden = !on; button.setAttribute("aria-pressed", String(on)); on ? F.st.room.open(name, () => show(false)) : F.st.room.close(name); if (on && node._open) node._open(quiet); }
  stage.append(node); return { node, button, show };
};

/** F: the frame (design.js). view: "chip" | "plot" | "board". stage: the element the view is in. V(): the view once it is up. pin(n) → where V puts the
 *  comment's pin, null when what it is about isn't in this revision. about(hit) → { target, title, at, area } of a press. what, empty,
 *  aimed: the words. card(on): called when commenting starts or stops. away(n): it is about another drawing of the same file (a run's other
 *  plot, kept as the comment's sheet), turn(n) goes there and part(n) is its name. tab: the tab it is on, where that isn't the comments' own view: a board's
 *  Gerbers show the board's comments. doc: what they are kept under. gone(n): what it is about is no longer there. */
export function notesOn(F, { view, tab = view, stage, V, pin, about, what, empty, aimed, card = () => {}, away = () => false, part, turn, doc: kept = "", gone = n => !!n.target && !pin(n) }) {
  const { it, st } = F, doc = kept || "path:" + F.place.path, api = notesApi(doc), draft = doc + " " + tab;
  let notes = [], sel = 0, aim = false, asking = null, loaded = null, bad = "", left = viewOnly() ? null : draftOf(draft);   // left: a comment half-written when the panel closed
  const say = h("p", { class: "meta m3d-nhelp", role: "status", hidden: true });
  const fail = (e, pre = "That didn't save:") => { bad = tr(pre) + " " + (e.message || e); say.textContent = bad; say.hidden = false; };
  const took = x => { sel = stillPicked(sel, notes, x); notes = x; bad = ""; say.hidden = true; paint(); };
  const nl = noteList({ here: view, api: () => api, notes: () => notes, set: took, sel: id => id === undefined ? sel : (sel = id), open: n => open(n.id), send: () => sendAll(), fail, gone: n => n.view === view && !away(n) && gone(n), rev: st.goRev, compare: F.compares && st.goCompare, part, empty, doc });
  const sender = sendRow({ api, name: it.title || it.name, path: doc.slice(5), thread: st.thread, onSent: took });
  const side = h("div", { class: "m3d-side cad-notes dgn-room", hidden: true }, h("div", { class: "m3d-side-h" }, h("b", null, "Comments"), viewOnly() ? null : tool("+ Comment", what, () => start()), shut(() => toggle(false))), say, nl.node, sender.node);
  const hint = h("div", { class: "m3d-hint", hidden: true });
  const list = tool("Comments", "Comments pinned to the design", () => { if (aim) { stop(); toggle(true); } else toggle(side.hidden); }, { "aria-pressed": "false" });
  const add = tool("+ Comment", what, () => aim ? stop() : start(), { "aria-pressed": "false", class: "m3d-b dgn-add", hidden: viewOnly() });
  stage.append(side, hint); hint._shut = () => back();   // the panel's Escape comes here, wherever the focus is

  function paint() {
    paintTool(list, notes, "Comments pinned to the design");
    const v = V(); if (v) v.pins([...notes.filter(n => n.view === view && n.at && pinned(n, sel)).map(n => ({ n, at: pin(n) })).filter(p => p.at).map(({ n, at }) => ({ id: n.id, n: n.id, at, look: [LOOK[stateOf(n)], n.id === sel ? "on" : ""].filter(Boolean).join(" "), label: (n.target ? n.target + ": " : "") + n.text })), ...(asking ? [{ id: 0, n: "+", at: asking.spot, look: "on", label: tr("Your comment") }] : [])]);
    if (!side.hidden) { nl.paint(); sender.paint(notes); }
    if (left && v && !away({ ...left.p, view })) { const d = left; left = null; if (!asking) ask(d.p, d.words, d.rev); }
  }
  const load = () => loaded = api.list().then(took).catch(e => { if (e.name !== "AbortError") fail(e, "Comments couldn't be read:"); });
  function toggle(on) {
    side.hidden = !on; list.setAttribute("aria-pressed", String(on)); on ? st.room.open("comments", () => toggle(false)) : st.room.close("comments"); if (on) { paint(); load(); }
  }
  const aimOn = on => { aim = on; st.aim = on; add.setAttribute("aria-pressed", String(on)); hint.hidden = !on; stage.toggleAttribute("data-aim", on); card(on); };
  const tell = text => { hint.textContent = text || tr(aimed(touch())); };   // over the drawing while commenting: what to press, or something the view has to say meanwhile
  function start() { if (viewOnly()) return toggle(true); tell(); aimOn(true); if (touch() && !side.hidden) toggle(false); }
  function stop() { aimOn(false); }
  const back = () => asking ? asking.f._shut() : stop();   // the box's own cancel: its words are let go too, or they would come back with the next drawing
  /** The box to write in, kept clear of what it is about. rev: the revision that is, whatever is shown by the time it is added. */
  function ask(p, words = "", rev = st.at()) {
    if (viewOnly()) return toggle(true);
    const text = asking ? asking.f.words() : words, spot = pin({ view, target: p.target, at: p.at, place: p.place, sheet: p.sheet || "" }) || p.at;
    const end = () => { f.remove(); asking = null; paint(); };   // commenting stays on when the box is cancelled, and stops once a comment is kept
    const f = noteBox({ title: p.title || p.target || tr("This place"), place: p.target ? "Comment on " + p.target : "Comment", text, cancel: end, send: sendAll, kept: { key: draft, at: { p, rev } },
      save: async words => { took(await api.add({ view, target: p.target || "", at: p.at, area: p.area || null, place: p.place || null, sheet: p.sheet || "", text: words, rev })); sel = notes.length ? notes[notes.length - 1].id : 0; end(); stop(); side.hidden ? toggle(true) : paint(); nl.show(); } });
    if (asking) asking.f.remove(); asking = { f, spot }; stage.append(f); paint();
    clear(); if (!words) f.focus();
  }
  function clear() { const v = V(), at = asking && v && v.project(asking.spot); if (at) placeBox(asking.f, stage, [at[0] - 12, at[1] - 34, at[0] + 12, at[1] + 4]); }
  new ResizeObserver(clear).observe(stage);   // a phone's keyboard makes the view shorter
  async function sendAll() { if (side.hidden) toggle(true); await loaded; paint(); sender.send(); }
  async function open(id) {
    if (loaded) await loaded; const n = notes.find(x => x.id === id); if (!n || st.tab !== tab) return; sel = id;
    if (n.view !== view) { const to = tab === view ? n.view : n.view === "sch" ? "sch" : "3d"; await F.go(to); return tab === view ? undefined : st.panes[to]?.notes?.open(id); } if (away(n)) return turn(n); if (side.hidden) toggle(true); paint(); nl.show(); const at = pin(n); if (at && n.at) V().show({ at });
  }
  return {
    tools: [list, add], open, load, paint, toggle, stop, notes: () => notes, aiming: () => aim,
    /** A press on the view: true when it was for a comment. */
    pick(hit) { if (hit && hit.pin !== undefined) { if (hit.pin) open(hit.pin); return true; } if (!aim) return false; const p = hit && about(hit); if (p) ask(p); return true; },
    ask, tell,
    key(e) {
      const c = (e.key === "c" || e.key === "C") && !e.ctrlKey && !e.metaKey && !e.altKey; if (!c && !(e.key === "Escape" && (aim || asking))) return false;
      e.preventDefault(); e.stopPropagation(); if (!c) back(); else if (!e.repeat) aim ? stop() : start(); return true;
    },
    shown() { if (!!st.aim !== aim) st.aim ? start() : stop(); return load(); },
  };
}
