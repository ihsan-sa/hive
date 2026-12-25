// A file sent in a post, and the design it is a version of: the words for that, a chip beside the file's name and a line over its drawing.
// The file never changes, but the design goes on, so what is said here is asked again while the file is open (design.js). The answer is
// designlist.py's sent(): { design, title, is: newest|older|other|trial|name, rev: { n, t } (older), t (other, trial, and an older one too far back to
// have a number), now: { n, t, draft }, unsure: a copy of the project couldn't be read, so nothing is called the newest }.
import { h, tr } from "../core/dom.js";
import { ago, stamp } from "../core/format.js";

const lying = t => !!t && Date.now() / 1000 - t > 7 * 86400;
/** Work that is in no revision yet: "in progress", and "not committed" once nobody has saved it for a week. t: its last save (s). */
export const draftName = (t, up = false) => tr(up ? (lying(t) ? "Not committed" : "In progress") : lying(t) ? "not committed" : "in progress");

const when = t => h("time", { title: stamp(t * 1000), "data-t": t }, ago(t * 1000));

/** Which version the file is, in a few words: "rev 7 of 12". "" when only its name is the design's. */
export function versionOf(s) {
  const n = s.rev && s.rev.n, all = s.now && s.now.n;
  if (s.is === "newest") return s.now && s.now.draft ? draftName(s.now.t) : tr(all ? `rev ${all}` : s.unsure ? "" : "newest");
  if (s.is === "older") return tr(!n ? "older revision" : n === all || s.unsure ? `rev ${n}` : `rev ${n} of ${all}`);
  return s.is === "other" ? tr("another version") : s.is === "trial" ? tr("trial version") : "";
}
/** The same on a file's card in a chat, where nothing beside it says that a revision is the newest. */
export const cardLine = s => s.is === "newest" && !s.unsure && !(s.now && s.now.draft) && s.now && s.now.n ? tr(`rev ${s.now.n}, newest`) : versionOf(s);
/** When that version was saved (s), 0 when that isn't known. */
export const savedOf = s => (s.is === "newest" ? s.now && s.now.t : s.rev ? s.rev.t : s.t) || 0;
/** The same as a line of its own: [what the file is, what there is now]. */
export function lineOf(s) {
  const n = s.rev && s.rev.n, w = s.now || {}, t = savedOf(s);
  if (s.is === "name") return [tr(`${s.design} has a file with this name`)];
  if (s.is === "older") return [tr(n ? `Revision ${n} of ${s.design}` : `An older revision of ${s.design}`),
    ...(w.draft ? [tr(lying(w.t) ? "Newer work isn't committed yet" : "Newer work is in progress")] : w.n && w.n !== n && !s.unsure ? [tr(`Revision ${w.n} is the newest`)] : [])];
  return [tr(s.is === "trial" ? `A trial version of ${s.design}` : s.is === "other" ? `Another version of ${s.design}` : s.design), ...(s.is !== "newest" && t ? [h("span", null, when(t))] : [])];
}

/** The chip and the line, for the frame to place as it does a design's own (revisions.js). open(how): "" the design as it is now, "at" at this
 *  file's revision with its history beside it, "diff" what has changed since, when can(). Returns { row, bar, paint(s) }; s null: it is in no project. */
export function sentBar({ open, can = () => true }) {
  const name = h("b", { class: "rv-name" }), age = h("span", { class: "rv-meta" });
  const chip = h("button", { type: "button", class: "rv-main" }, h("i", { class: "rv-dot" }), name, age), link = h("button", { type: "button", class: "rv-latest" }, "Open the design");
  const row = h("div", { class: "rv-line", hidden: true }, chip, link);
  const what = h("span", { class: "rv-what" }), diff = h("button", { type: "button", class: "btn rv-diff", "data-size": "s" }, "What changed since"), go = h("button", { type: "button", class: "btn rv-back", "data-size": "s" });
  const bar = h("div", { class: "rv rv-sent", hidden: true }, h("span", { class: "rv-lbl", role: "status" }, what), diff, go);
  let had = "";
  chip.addEventListener("click", () => open("at")); link.addEventListener("click", () => open("")); go.addEventListener("click", () => open("")); diff.addEventListener("click", () => open("diff"));
  function paint(s) {
    const k = JSON.stringify(s || null);
    if (k === had) { for (const e of [...row.querySelectorAll("time"), ...bar.querySelectorAll("time")]) e.textContent = ago(+e.dataset.t * 1000); return; }
    had = k; const old = !!s && s.is !== "newest", w = s && s.now || {}, t = s ? savedOf(s) : 0;
    row.hidden = !s || s.is === "name"; bar.hidden = !old; if (!s) return;
    name.textContent = versionOf(s); age.replaceChildren(...(t ? [when(t)] : []));
    chip.toggleAttribute("data-old", old); chip.toggleAttribute("data-draft", !old && !!w.draft); link.hidden = old;
    chip.title = [[s.design, versionOf(s)].filter(Boolean).join(", "), s.rev && s.rev.title || (!old && w.title) || "", tr("Press to see its history")].filter(Boolean).join("\n");
    bar.toggleAttribute("data-old", old && s.is !== "name"); diff.hidden = !s.rev || !can(); go.textContent = tr(s.is === "name" || s.unsure ? "Open the design" : "Open the newest");
    const [a, b] = old ? lineOf(s) : []; what.replaceChildren(...(a ? [h("b", null, a)] : []), ...(b ? [typeof b === "string" ? h("span", null, b) : b] : []));
  }
  return { row, bar, paint };
}
