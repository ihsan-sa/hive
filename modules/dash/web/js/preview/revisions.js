// Which revision of a design is on the screen: a slim bar under the viewer's tabs (cad.js uses it; it knows nothing about KiCad).
// The newest one is followed as it is saved. ‹ and › (or [ and ]) step through the older ones, the middle opens the list, and an
// old one says so, with one press back to the newest. The answers come from designs.py (/api/cad/state and /api/cad/history).
import { h, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { ago, stamp } from "../core/format.js";

const KIND = { board: "Board", schematic: "Schematic", rules: "Rules" };
export const whatOf = w => (w || []).map(k => tr(KIND[k] || k)).join(", ");
const when = t => h("time", { title: stamp(t * 1000), "data-t": t }, ago(t * 1000));

/** opts: state() the newest as last heard, load() the list (a promise), pick(rev | null) to show one (null: follow the newest),
 *  compare(older, newer | null) when two can be shown together. Returns { node, paint, step, close, focus }. */
export function revBar({ state, load, pick, compare = null }) {
  let shown = null, list = null, listOf = "", open = false, asked = 0;   // shown: the revision on the screen, null for the newest
  const mk = (label, ic, cls, on) => { const b = h("button", { type: "button", class: "rv-b " + cls, title: label, "aria-label": label }, icon(ic)); b.addEventListener("click", on); return b; };
  const older = mk("Older revision ([)", "chevron-left", "rv-old", () => step(1)), newer = mk("Newer revision (])", "chevron-right", "rv-new", () => step(-1));
  const name = h("b", { class: "rv-name" }), meta = h("span", { class: "rv-meta" });
  const main = h("button", { type: "button", class: "rv-main", "aria-haspopup": "true", "aria-expanded": "false" }, h("i", { class: "rv-dot" }), name, meta, icon("chevron-down"));
  const back = h("button", { type: "button", class: "btn rv-back", "data-size": "s", hidden: true }, "Back to newest");
  const diff = compare ? h("button", { type: "button", class: "rv-diff", title: "What this revision changed" }, "Changes") : null;
  const say = h("span", { class: "rv-say", role: "status" });
  const pop = h("div", { class: "rv-pop", hidden: true, role: "group", "aria-label": "Revisions" });
  const node = h("div", { class: "rv", hidden: true }, older, newer, main, say, diff, back, pop);
  main.addEventListener("click", () => toggle(!open));
  back.addEventListener("click", () => { toggle(false); pick(null); });
  // Two places in the list, older first; the newest is told as null, so it goes on being followed.
  const two = (i, j) => { const a = Math.max(i, j), b = Math.min(i, j); toggle(false); compare(list.revs[a].rev, b ? list.revs[b].rev : null); };
  if (diff) diff.addEventListener("click", async () => {
    try { const l = await revs(), i = Math.max(idx(l), 0); if (l.revs[i + 1]) two(i, i + 1); else say.textContent = tr(l.more ? "Older ones aren't listed" : "That's the first one"); }
    catch (e) { say.textContent = String(e.message || e); }
  });
  const away = e => { if (!node.isConnected) return document.removeEventListener("pointerdown", away, true); if (open && !pop.contains(e.target) && !main.contains(e.target)) toggle(false); };
  document.addEventListener("pointerdown", away, true);
  pop.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toggle(false); main.focus(); return; }
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (!d) return;
    const bs = [...pop.querySelectorAll(".rv-row")], i = bs.indexOf(document.activeElement); e.preventDefault(); (bs[Math.max(0, Math.min(bs.length - 1, i + d))] || bs[0])?.focus();
  });

  // The list as it stands: asked for again when the newest has moved on.
  async function revs() {
    const s = state(), k = s ? s.sig + s.rev : ""; if (list && listOf === k) return list;
    const my = ++asked, r = await load(); if (my === asked || !list) { list = r; listOf = k; }
    return list;
  }
  const idx = l => shown ? l.revs.findIndex(r => r.rev === shown) : 0;
  async function step(d) {
    if (d < 0 && !shown) return;
    try { const l = await revs(), i = idx(l), j = i < 0 ? 0 : i + d, r = l.revs[j]; if (r && j >= 0) pick(j ? r.rev : null); else if (d > 0) say.textContent = tr(l.more ? "Older ones aren't listed" : "That's the first one"); }
    catch (e) { say.textContent = String(e.message || e); }
  }
  async function toggle(on) {
    open = on; main.setAttribute("aria-expanded", String(on)); pop.hidden = !on; if (!on) return;
    if (!list) pop.replaceChildren(h("p", { class: "meta" }, "Reading the revisions…"));
    try { await revs(); if (open) fill(); (pop.querySelector("[aria-current=true]") || pop).scrollIntoView?.({ block: "nearest" }); }
    catch (e) { pop.replaceChildren(h("p", { class: "meta" }, "The revisions couldn't be read: ", String(e.message || e))); }
  }
  const title = (r, i, l) => r.rev === "draft" ? tr("In progress") : r.n ? tr(`Revision ${r.n}`) : r.rev;
  function fill() {
    const at = idx(list);
    pop.replaceChildren(h("ol", { class: "rv-list" }, list.revs.map((r, i) => {
      const b = h("button", { type: "button", class: "rv-row", "aria-current": String(i === at) },
        h("span", { class: "rv-l1" }, h("b", null, title(r, i, list)), i === 0 ? h("span", { class: "rv-tag" }, "Newest") : null, when(r.t)),
        r.title ? h("span", { class: "rv-l2" }, r.title) : null,
        h("span", { class: "rv-l3" }, [whatOf(r.what), r.who ? tr("by") + " " + r.who : ""].filter(Boolean).join(" · ")));
      b.addEventListener("click", () => { toggle(false); pick(i ? r.rev : null); });
      const c = compare && i !== at ? h("button", { type: "button", class: "rv-cmp", title: "Show what differs from the one on the screen" }, "Compare") : null;
      if (c) c.addEventListener("click", () => two(i, Math.max(at, 0)));
      return h("li", null, b, c);
    })), ...(list.more ? [h("p", { class: "meta" }, `The newest ${list.revs.length} are listed.`)] : []));
  }
  /** Draws the bar. rev: the one on the screen (null: the newest). text: what is going on ("Drawing the newest…"); k: "busy" | "bad" | "". */
  function paint(rev, text = "", k = "") {
    shown = rev; const s = state(); node.hidden = !s; if (!s) return;
    const old = !!shown, e = old && list ? list.revs.find(r => r.rev === shown) : null, one = !s.total;
    node.toggleAttribute("data-old", old); node.dataset.kind = k;
    older.hidden = newer.hidden = one; main.disabled = one; older.disabled = !old && s.total <= (s.draft ? 0 : 1); newer.disabled = !old;
    if (old && list) { const i = idx(list); older.disabled = i === list.revs.length - 1; }
    if (diff) { diff.hidden = one; diff.disabled = older.disabled; }
    name.textContent = old ? tr(e && e.n && s.n ? `Revision ${e.n} of ${s.n}` : "Older revision") : tr("Newest");
    const t = old ? e && e.t : s.draft ? s.t : s.saved, by = old ? e && e.who : s.who;
    const about = old ? e && (e.title || whatOf(e.what)) : s.draft ? (s.n ? tr(`in progress, after revision ${s.n}`) : "") : [s.n ? tr(`revision ${s.n}`) : "", s.title || whatOf(s.what)].filter(Boolean).join(" · ");
    meta.replaceChildren(...[t ? when(t) : null, by ? h("span", { class: "rv-who" }, tr("by") + " " + by) : null, about ? h("span", { class: "rv-about" }, about) : null].filter(Boolean));
    main.title = [name.textContent, t ? stamp(t * 1000) : "", by ? tr("by") + " " + by : "", about, s.draft && !old ? tr("changed since:") + " " + (s.changed || []).join(", ") : ""].filter(Boolean).join("\n");
    back.hidden = !old; say.textContent = text ? tr(text) : "";
    if (open) revs().then(() => open && fill()).catch(() => {});
  }
  // the ages keep up on their own
  let was = false;
  const tick = setInterval(() => { if (!node.isConnected) { if (was) clearInterval(tick); return; } was = true; for (const e of node.querySelectorAll("time[data-t]")) e.textContent = ago(+e.dataset.t * 1000); }, 20000);
  return { node, paint, step, close: () => { if (!open) return false; toggle(false); return true; }, revs, focus: () => main.focus({ preventScroll: true }), entry: rev => list && list.revs.find(r => r.rev === rev) };
}
