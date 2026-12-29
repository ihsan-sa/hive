// A design's comments as a list, the same in the board and schematic views (cad.js notes2d) and the 3D one (model3d.js).
// A comment says which revision it was made on and where it stands: not sent, sent to an agent, answered, fixed in a revision, done.
// An agent answers with designs.py; only the person here ends one, with Done. An answer shows as it comes in, and a box being
// written in stays as it is through that.
import { h, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { ago, stamp } from "../core/format.js";
import { viewOnly } from "../core/store.js";
import { noteBox, draftOf, deleteButton, button, touch } from "./notebox.js";

const PLACE = { "3d": "3D", board: "board", sch: "schematic", chip: "layout", plot: "plot" };
export const placeOf = n => PLACE[n.view] || "3D";
/** Where a comment stands: "done", "fixed" (an agent says so), "answered", "sent", or "new" while the person's last words haven't been sent. */
export function stateOf(n) {
  if (n.status === "done") return "done";
  const rs = n.replies || [], since = rs.slice(rs.findLastIndex(r => !r.by) + 1);   // what agents said since the person last did
  return since.some(r => r.fixed) ? "fixed" : !n.sent ? "new" : since.length ? "answered" : "sent";
}
/** Which comments keep their pin on the drawing: the ones not done, and a done one only while it is picked in the list. */
export const pinned = (n, sel) => n.status !== "done" || n.id === sel;
/** The picked comment once a new list is in: 0 when it is gone, or was ended since the last one, so its pin and outline leave the drawing. */
export function stillPicked(sel, was, is) {
  const a = was.find(n => n.id === sel), b = is.find(n => n.id === sel);
  return a && (!b || b.status === "done" && a.status !== "done") ? 0 : sel;
}
/** The answer that said it was fixed, whatever was said after it. */
const fixOf = n => (n.replies || []).findLast(r => r.by && r.fixed) || null;
/** What a comment is about, in a person's words. called(n): the parts in a region drawn here, null for one drawn somewhere else. */
export function titleOf(n, called = () => null) {
  if (!/^region /.test(n.target || "")) return n.target || "";
  const ps = [...new Set(called(n) || [])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return !ps.length ? tr("Region") : ps.length < 5 ? ps.join(", ") : ps.slice(0, 3).join(", ") + " " + tr(`and ${ps.length - 3} more`);
}
/** How many wait for an agent's answer or the person's word, and how many have one to look at. */
export const countOf = notes => { const s = notes.map(stateOf); return { open: s.filter(k => k !== "done").length, back: s.filter(k => k === "fixed" || k === "answered").length }; };
/** The Comments button: its count, and a dot when an answer is there to look at. On a phone the icon stands for the word (design.css). */
export function paintTool(b, notes, title) {
  const { open, back } = countOf(notes); b.replaceChildren(h("span", { class: "cad-cw" }, tr("Comments")), icon("chat", { cls: "cad-ci" })); b.toggleAttribute("data-back", !!back);
  b.title = open ? tr(`${open} open comment${open === 1 ? "" : "s"}`) + (back ? ", " + tr(`${back} answered`) : "") : tr(title);
  if (open) b.append(h("span", { class: "cad-ncount" }, String(open)));
}
/** A comment's part as it stands in this drawing → where its pin goes. was and is: [x, y, turn, side], KiCad's own (y down, turns counterclockwise). */
export function follow(at, was, is) {
  if (!was || !is) return at;
  if (was[3] !== is[3]) return [is[0], is[1]];   // on the other side of the board now: its middle
  const a = (is[2] - was[2]) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), x = at[0] - was[0], y = at[1] - was[1];
  return [is[0] + x * c + y * s, is[1] - x * s + y * c];
}

const revName = on => on.n ? `revision ${on.n}` : on.draft ? "the version in progress" : "an older revision";   // English: the whole line is translated
export { revName as revOf };
const when = n => n.t ? h("time", { title: stamp(n.t * 1000), "data-t": n.t * 1000 }, ago(n.t * 1000)) : "";

/** here: this view ("board" | "sch" | "3d"); api() the notes api; notes() what is kept; set(notes) takes a new list and paints; fail(e);
 *  sel() the picked id; open(n) shows it on the drawing; send() sends what waits; gone(n) true when its part isn't in this revision;
 *  rev(id) shows a revision and compare(older, newer | null) two of them, when the design has any; called: see titleOf; part(n): which of the file's several drawings it is on, by name; empty: the words for no comments; doc: the design, to keep a half-written reply under. */
export function noteList({ here, api, notes, set, fail, sel, open, send, gone = () => false, rev = null, compare = null, called, part = () => "", empty, doc = "" }) {
  const node = h("ol", { class: "m3d-nl" });
  let box = null, old = false, drawn = "", held = null;   // drawn, held: the list and the open box as they were last drawn. box: the one being written in { id, rid, f }, rid the reply it edits, 0 for a new reply, null for the comment; old: the done ones shown
  const B = (label, fn, title = label) => button(label, fn, { title });
  const act = (n, ...a) => api().act(n.id, ...a).then(set);
  const quiet = p => p.catch(fail);
  const shut = () => { box = null; paint(); };
  function write(n, rid, text) {
    const textOf = ns => { const c = ns.find(x => x.id === n.id); return c && (rid ? (c.replies || []).find(r => r.id === rid) : c); };
    const key = `${doc}#${n.id}.${rid ?? ""}`, was = doc && draftOf(key); if (was) text = was.words;
    const from = { v: was?.v ?? (textOf([n]) || {}).v ?? 0 };   // v: how often it had been edited when these words were begun, kept with them: a save since then is shown, not written over
    /** Somebody else saved it meanwhile: theirs is shown, and a second Save puts this one in its place. */
    const theirs = async e => { const c = e.status === 409 && textOf(await api().list()); if (!c) throw e; from.v = c.v || 0; throw new Error(tr("someone changed it while you wrote, to:") + ` “${c.text}” ` + tr("Save again to put yours in its place.")); };
    const save = words => (rid === 0 ? act(n, "reply", words) : act(n, "edit", words, rid, from.v).catch(theirs)).then(shut);
    box = { id: n.id, rid, f: noteBox({ text, kept: doc ? { key, at: from } : null, place: rid === 0 ? "Reply" : "Comment", yes: rid === 0 ? "Reply" : "Save", edit: rid === 0 ? "new" : true, cancel: shut, send, save }) };
    paint(); box.f.focus();
  }
  const boxOf = (n, rid) => box && box.id === n.id && box.rid === rid ? box.f : null;
  function stands(n, k) {
    const f = fixOf(n), on = n.on, fixed = f && (f.on ? tr("Fixed in " + revName(f.on)) : tr("Fixed")), mine = (n.replies || []).some(r => !r.by);
    const tag = k === "new" ? tr(mine ? "Reply not sent yet" : "Not sent yet") : k === "sent" ? (n.to ? tr("Sent to " + n.to) : tr("Sent")) : k === "answered" ? tr("Answered") : k === "done" ? tr("Done") : fixed;
    const from = on && rev && on.rev && on.n && !on.draft ? h("button", { type: "button", class: "m3d-link", title: "Show the revision it was made on", onclick: () => rev(on.rev) }, tr("on " + revName(on))) : on ? h("span", null, tr("on " + revName(on))) : null;
    // what changed between the revision it was made on and the one it was fixed in
    const to = f && f.on && (f.on.draft ? null : f.on.rev), what = f && f.on && on && on.rev && compare && (f.on.draft || to !== on.rev) ? h("button", { type: "button", class: "m3d-link", title: "The two revisions on one drawing", onclick: () => compare(on.rev, to) }, "See what changed") : null;
    return h("p", { class: "meta m3d-nk" }, h("span", { class: "m3d-tag" }, tag), part(n) ? h("span", null, part(n)) : null, f && k !== "fixed" ? h("span", { class: "m3d-was" }, fixed) : null, from, what, gone(n) ? h("span", { class: "m3d-gone" }, tr(`${n.target} isn't in this revision`)) : null);
  }
  function reply(n, r) {
    const f = r.by ? null : boxOf(n, r.id);
    return h("li", { class: "m3d-r" + (r.by ? "" : " mine") },
      h("div", { class: "m3d-nh" }, h("b", {}, r.by || tr("You")), h("span", { class: "meta" }, when(r))),
      f || h("p", { class: "m3d-rt" }, r.text),
      r.by || f ? null : h("span", { class: "m3d-card-b" }, B("Edit", () => write(n, r.id, r.text), "Edit this reply"), deleteButton(n.id, () => quiet(act(n, "delete", undefined, r.id)))));
  }
  function item(n) {
    const k = stateOf(n), done = k === "done", rs = n.replies || [], on = n.id === sel();
    const li = h("li", { class: "m3d-n" + (on ? " on" : "") + (done ? " done" : ""), "data-id": n.id, "data-state": k },
      h("div", { class: "m3d-nh" }, h("button", { type: "button", class: "m3d-pin m3d-pin-s" + (done ? " done" : k === "fixed" ? " fixed" : ""), "aria-label": tr("Show comment") + " " + n.id, onclick: () => open(n) }, String(n.id)),
        h("b", {}, titleOf(n, called) || placeOf(n)), h("span", { class: "meta" }, n.view !== here && n.target ? placeOf(n) + ", " : "", when(n))),
      boxOf(n, null) || h("p", { class: "m3d-nt" }, n.text),
      stands(n, k),
      rs.length ? h("ul", { class: "m3d-rs" }, rs.map(r => reply(n, r))) : null,
      boxOf(n, 0) || h("span", { class: "m3d-card-b" },
        B(done ? "Reopen" : "Done", () => quiet(act(n, done ? "reopen" : "done"))), B("Reply", () => write(n, 0, "")),
        B("Edit", () => write(n, null, n.text)), deleteButton(n.id, () => quiet(act(n, "delete")))));
    li.addEventListener("click", e => { if (!e.target.closest("button,textarea,form") && !String(getSelection())) open(n); });
    return li;
  }
  function paint() {
    const ns = notes(), was = document.activeElement, mine = box && box.f.contains(was), top = node.scrollTop;
    if (box && !ns.some(n => n.id === box.id)) box = null;
    // The server's list comes in again after every change, mostly the same: made again under a finger, a button would miss its press,
    // and Delete would forget that it asked.
    const now = JSON.stringify([ns, sel(), old, ns.map(gone), viewOnly()]);
    if (now === drawn && (box && box.f) === held && node.firstChild) { for (const e of node.querySelectorAll("time[data-t]")) { const t = ago(+e.dataset.t); if (e.textContent !== t) e.textContent = t; } return; }
    drawn = now; held = box && box.f;
    const open = ns.filter(n => n.status !== "done"), done = ns.filter(n => n.status === "done"), all = old || done.some(n => n.id === sel() || box && box.id === n.id);
    const more = done.length ? h("li", { class: "m3d-old" }, h("button", { type: "button", class: "m3d-link", "aria-expanded": String(all), onclick: () => { old = !all; if (all) sel(0); paint(); } }, tr("Done") + " (" + done.length + ")")) : null;
    node.replaceChildren(...open.map(item), ...(more ? [more] : []), ...(all ? done.map(item) : []));
    if (!ns.length) node.append(h("li", { class: "meta m3d-n0" }, tr(viewOnly() ? "This sign-in can look at designs but can't read their comments." : empty(touch()))));
    node.scrollTop = top; if (mine && box) was.focus({ preventScroll: true });
  }
  /** The picked one in view: when it is picked, not each time an answer comes in. */
  const show = () => node.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  return { node, paint, show };
}
