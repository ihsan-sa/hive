// Projects that change shape (the person, thread 11301616812d: "projects should also be merged, consolidated, split up, renamed, refactored as
// needed dynamically like threads do"). A project is a focus; this file is only the person's side of it: the Merge and Split windows, a track's
// Move, the project page's History with Undo, and the line an old project's link shows. The server (pjmove.py) does the moves with the focus
// records that exist already and keeps one note per move, so the work itself never moves anywhere: chats keep their names and posts.
import { h, lit } from "../core/dom.js";
import { S, post as apiPost } from "../core/store.js";
import { go } from "../core/router.js";
import { threadTitle } from "../core/model.js";
import { plural } from "../core/format.js";
import { loadFoci, foci, focusById, focusName, threadsOf, trackOf } from "../core/foci.js";
import { confirm as askDialog } from "./dialog.js";
import { button } from "./kit.js";
import { when } from "./when.js";
import { archived } from "./threadmeta.js";

const UNDO_DAYS = 7;
const MV = () => { const m = (S.foci && S.foci.moves) || {}; return { merged: m.merged || {}, old_names: m.old_names || {}, history: m.history || {} }; };
const others = f => foci().filter(x => x.id !== f.id);
/** The old names a live project went by (renamed away from), newest last; for search and the page's History. */
export const oldNames = id => MV().old_names[id] || [];
/** Where a project that was merged away lives now: {to, name, to_name, at, move}, or null. */
export const mergedTo = id => (id && MV().merged[id]) || null;

const pick = (f, label, cls) => h("select", { class: "input " + (cls || ""), "aria-label": label },
  h("option", { value: "" }, "Pick a project"), others(f).map(x => h("option", { value: x.id }, lit(focusName(x)))));
const send = async body => { const r = await apiPost("/api/focus", body); await loadFoci(true); return r || {}; };

/** Merge this project into another: its tracks, chats and open to-dos move there, and this one is retired. Undo for a week. */
export function mergeDialog(f, ctx) {
  const into = pick(f, "Merge into"), why = h("input", { class: "input", maxlength: "300", "aria-label": "Why (optional)", autocomplete: "off" });
  const n = threadsOf(f.id).length, tk = (f.tracks || []).length;
  return askDialog({ title: `Merge ${focusName(f)} into another project`, ok: "Merge", failText: "Not merged",
    body: [h("label", { class: "field" }, h("span", { class: "field-l" }, "Merge into"), into),
      h("p", { class: "meta" }, [plural(n, "chat"), tk ? plural(tk, "track") : null].filter(Boolean).join(" and ") + " move there, and its open to-dos are copied over. A track with the same name joins the one there."),
      h("p", { class: "meta" }, "This project is archived, not deleted: its old link opens the new one, and you can undo the merge from the new one's History for a week."),
      h("label", { class: "field" }, h("span", { class: "field-l" }, "Why (optional)"), why)],
    onOk: async () => {
      if (!into.value) { into.focus(); throw new Error("pick the project to merge into"); }
      await send({ merge: { from: f.id, into: into.value, why: why.value.trim() } });
      go("focus", into.value); ctx.update();
    } });
}

/** Split: the ticked tracks and loose chats move to a new project, or into one that exists. pre: {tracks:[id], threads:[name]} ticked already
 *  (a track's own Move button). Undo for a week. */
export function splitDialog(f, ctx, pre = {}) {
  const tracks = f.tracks || [], ptk = new Set(pre.tracks || []), pth = new Set(pre.threads || []);
  const loose = threadsOf(f.id).filter(r => !trackOf(r.th) && (!archived(r.th) || pth.has(r.th))).map(r => r.th);
  const box = (val, label, on, kind) => h("label", { class: "pjm-c" }, h("input", { type: "checkbox", value: val, "data-kind": kind, checked: !!on }), h("span", null, label));
  const list = h("div", { class: "pjm-list", role: "group", "aria-label": "What moves" },
    tracks.length ? [h("p", { class: "field-l" }, "Tracks"), tracks.map(t => box(t.id, t.name || t.id, ptk.has(t.id), "track"))] : null,
    loose.length ? [h("p", { class: "field-l" }, tracks.length ? "Chats not in a track" : "Chats"), loose.map(th => box(th, threadTitle(th), pth.has(th), "thread"))] : null);
  const only = !!(pre.tracks || pre.threads);
  const toNew = h("input", { type: "radio", name: "pjm-to", value: "new", checked: true }), toOld = h("input", { type: "radio", name: "pjm-to", value: "old" });
  const name = h("input", { class: "input", maxlength: "80", "aria-label": "New project's name", autocomplete: "off" });
  const into = pick(f, "Existing project");
  const sync = () => { name.disabled = !toNew.checked; into.disabled = !toOld.checked; };
  toNew.onchange = toOld.onchange = sync; into.onchange = () => { if (into.value) { toOld.checked = true; sync(); } };
  queueMicrotask(sync);
  return askDialog({ title: only ? "Move to another project" : `Split ${focusName(f)}`, ok: "Move", failText: "Nothing moved",
    body: [!tracks.length && !loose.length ? h("p", null, "This project has no tracks or chats to move.") : list,
      h("fieldset", { class: "pjm-to" }, h("legend", { class: "field-l" }, "Move them to"),
        h("label", { class: "pjm-c" }, toNew, h("span", null, "A new project")), h("label", { class: "field pjm-sub" }, h("span", { class: "field-l" }, "Name"), name),
        others(f).length ? [h("label", { class: "pjm-c" }, toOld, h("span", null, "A project that exists")), h("label", { class: "field pjm-sub" }, h("span", { class: "field-l" }, "Project"), into)] : null),
      h("p", { class: "meta" }, "The chats keep their names and messages; only the project they are listed under changes. Undo from History for a week.")],
    onOk: async () => {
      const on = [...list.querySelectorAll("input:checked")], tk = on.filter(i => i.dataset.kind === "track").map(i => i.value), ths = on.filter(i => i.dataset.kind === "thread").map(i => i.value);
      if (!tk.length && !ths.length) throw new Error("tick at least one track or chat");
      const x = { from: f.id, tracks: tk, threads: ths };
      if (toOld.checked) { if (!into.value) { into.focus(); throw new Error("pick the project to move them to"); } x.into = into.value; }
      else { const nm = name.value.trim(); if (!nm) { name.focus(); throw new Error("give the new project a name"); }
        if (foci().some(y => focusName(y).toLowerCase() === nm.toLowerCase())) { name.focus(); throw new Error(`a project called ${nm} already exists; pick it under A project that exists`); }
        x.name = nm; }
      const r = await send({ split: x });
      if (r.to) go("focus", r.to); ctx.update();
    } });
}

/** One History line's words, as the project with id `id` sees it. */
function line(x, id) {
  const tk = x.tracks || [], what = [tk.length ? `${tk.length === 1 ? "track" : "tracks"} ${tk.join(", ")}` : null, !tk.length && x.threads ? plural(x.threads, "chat") : null].filter(Boolean).join("");
  if (x.kind === "made") return `Started as ${x.name}`;
  if (x.kind === "rename") return `Name changed from ${x.from_name} to ${x.name}`;
  if (x.kind === "merge") return x.to === id ? `Merged in: ${x.from_name} (${plural(x.threads, "chat")})` : `Merged into ${x.to_name}`;
  if (x.from === id) return x.kind === "split" ? `Split: ${what || plural(x.threads, "chat")} moved to the new project ${x.to_name}` : `Moved ${what || plural(x.threads, "chat")} to ${x.to_name}`;
  return x.kind === "split" ? `Split from ${x.from_name}: ${what || plural(x.threads, "chat")}` : `${what ? what.charAt(0).toUpperCase() + what.slice(1) : plural(x.threads, "chat")} came from ${x.from_name}`;
}

export const moveLine = line;   // the same words in "How the work moved" (pjstory.js)

/** The project page's History (look A): its renames, merges, splits and moves, newest first, each with Undo while it can be undone.
 *  Nothing to show (made and never changed): no section. sec(key, title, more, ...kids): the page's own section maker. */
export function historySec(f, ctx, sec, open, toggle) {
  const xs = MV().history[f.id] || [];
  if (!xs.length) return null;
  const shown = open ? xs : xs.slice(0, 3);
  const undo = x => askDialog({ title: "Undo this move?", ok: "Undo it", failText: "Not undone",
    body: [line(x, f.id) + ".", x.kind === "merge" ? `${x.from_name} comes back with its tracks and chats. To-dos copied over are ticked off here.` : "The tracks and chats go back where they were. Any moved again since then stay where they are now."],
    onOk: async () => { const r = await send({ undo_move: x.id }); ctx.update(); return r.left ? `Undone. ${plural(r.left, "chat")} moved again since then stayed where they are.` : ""; } });
  return sec("history", "History", xs.length > 3 ? h("button", { type: "button", class: "pj-more-b", "aria-expanded": String(!!open), onclick: toggle }, open ? "Show fewer" : `Show all ${xs.length}`) : null,
    h("ul", { class: "pj-hist" }, shown.map((x, i) => h("li", { "data-key": "h:" + (x.id || x.kind + i), "data-undone": x.undone ? "" : null },
      h("span", { class: "pj-hist-t" }, line(x, f.id), x.undone ? h("span", { class: "pj-hist-u" }, " (undone)") : null, x.why ? h("span", { class: "pj-hist-why" }, " · " + x.why) : null),
      x.at ? when(x.at * 1e3, "pj-time") : null,
      x.can_undo && !x.undone ? button("Undo", () => undo(x), { kind: "quiet", size: "s", cls: "pj-hist-b", title: `Can be undone for ${UNDO_DAYS} days after the move` }) : null))));
}

/** The line at the top of a project another one was merged into, when the person came by the old one's link. */
export function mergedNote(from) {
  const m = mergedTo(from); if (!m) return null;
  return h("p", { class: "fmsg pj-merged", role: "status", "data-key": "pj-merged" }, `${m.name} was merged into this project`, m.at ? [" ", when(m.at * 1e3, "pj-time")] : null, ".");
}
