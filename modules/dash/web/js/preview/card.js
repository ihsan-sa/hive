// The card at what is picked in a drawing, the same on a board, a schematic and a chip's layout: its name, what can be done with it as
// buttons right under the name, the rest below. In a narrow panel and on a phone the rest is folded until Details is pressed, so the
// drawing keeps the room; the next card opens as this one was left. Also findRoom, the drawer that finds a part or a net by name.
import { h, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";

let unfolded = false;

/** A small button for a card's row. */
export const act = (label, fn, extra = {}) => { const b = h("button", { type: "button", class: "btn", "data-size": "s", ...extra }, label); b.addEventListener("click", fn); return b; };
/** A name that can be pressed, inside a card. */
export const link = (label, fn, extra = {}) => { const b = h("button", { type: "button", class: "cad-link", ...extra }, label); b.addEventListener("click", fn); return b; };
/** Names in a row, each one pressable; past max, a button shows the rest. */
export function names(list, go, max = 40) {
  const p = h("p", { class: "cad-refs" }), put = xs => p.replaceChildren(...xs.flatMap((n, i) => [h("span", { class: "cad-ref" }, go ? link(n, () => go(n)) : n, i < xs.length - 1 ? "," : ""), " "]));   // the comma stays with its name at the end of a line
  put(list.slice(0, max)); if (list.length > max) p.append(" ", link(tr(`Show all ${list.length}`), () => put(list), { class: "cad-link cad-all" }));
  return p;
}
/** The same for rows: ul's li, the first max of them and a button for the rest. */
export function rowsOf(ul, rows, max = 24) {
  ul.replaceChildren(...rows.slice(0, max)); if (rows.length > max) ul.append(h("li", null, link(tr(`Show all ${rows.length}`), () => ul.replaceChildren(...rows), { class: "cad-link cad-all" })));
  return ul;
}

/** On a phone a picked part's card lies over the foot of the drawing, and the zoom buttons ride above it (design.css). A 3D part's card stands 8 px off the foot. */
export const zoomAbove = card => new ResizeObserver(() => { const r = card.closest(".dgn"); if (r) r.style.setProperty("--cardh", Math.max(0, ...[...r.querySelectorAll(".cad-card,.m3d-card")].map(e => e.offsetHeight && e.offsetHeight + (e.matches(".m3d-card") ? 8 : 0))) + "px"); }).observe(card);

/** → { node, show({ title, meta, acts, details }), hide(), open }. onClose: Close was pressed. onShow: a card is about to be shown. */
export function pickCard({ onClose, onShow = () => {} }) {
  const node = h("div", { class: "cad-card", hidden: true, role: "group" });
  const show = ({ title, meta = null, acts = [], details = [] }) => {
    const rest = h("div", { class: "cad-rest" }, details), some = !!rest.childNodes.length;
    const fold = h("button", { type: "button", class: "btn cad-fold", "data-size": "s", "aria-expanded": "false" }, "Details", icon("chevron-down"));
    const set = on => { node.toggleAttribute("data-open", on); fold.setAttribute("aria-expanded", String(on)); };
    fold.addEventListener("click", () => { unfolded = !node.hasAttribute("data-open"); set(unfolded); });
    const x = h("button", { type: "button", class: "cad-ib", title: "Close", "aria-label": "Close" }, icon("close")); x.addEventListener("click", () => onClose());
    const row = [...acts.filter(Boolean), ...(some ? [fold] : [])];
    onShow(); set(unfolded);
    node.replaceChildren(h("h3", null, title), x, ...(meta ? [h("p", { class: "meta" }, meta)] : []), ...(row.length ? [h("div", { class: "dgn-acts" }, row)] : []), ...(some ? [rest] : []));
    node.hidden = false; node.scrollTop = 0;
  };
  zoomAbove(node);
  return { node, show, hide() { node.hidden = true; }, get open() { return !node.hidden; } };
}

/** Finding by name, in the drawer. items() → [{ name, note, words, go }], in the order to list them; what: the box's words; none: what it
 *  says when nothing has that name. → { node, show(on), again() }, again() when the list has changed. */
export function findRoom({ st, button, what, none, items, after = () => {} }) {
  const box = h("input", { type: "search", class: "cad-find", placeholder: tr(what), "aria-label": tr(what), autocomplete: "off", spellcheck: "false", enterkeyhint: "go" }), list = h("div", { class: "ev-rows dgn-scr" });
  const x = h("button", { type: "button", class: "cad-ib", title: "Close", "aria-label": "Close" }, icon("close")); x.addEventListener("click", () => show(false));
  const node = h("div", { class: "cad-layers dgn-room cad-finder", hidden: true, role: "group", "aria-label": tr("Find") }, h("div", { class: "dgn-rh" }, h("b", null, "Find"), x), box, list);
  let hits = [], at = 0, max = 200;
  const mark = () => [...list.querySelectorAll(".cad-lrow")].forEach((b, i) => { b.toggleAttribute("data-on", i === at); if (i === at) b.scrollIntoView({ block: "nearest" }); });
  const take = i => { const it = hits[i]; if (!it) return; at = i; mark(); it.go(); after(); };
  function paint() {
    const w = box.value.trim().toLowerCase(), rank = it => { const n = it.name.toLowerCase(); return !w ? 0 : n === w ? 0 : n.startsWith(w) ? 1 : n.includes(w) ? 2 : (it.words || it.note || "").toLowerCase().includes(w) ? 3 : 9; };
    hits = items().map((it, i) => [rank(it), i, it]).filter(r => r[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(r => r[2]); at = 0;
    list.replaceChildren(...hits.slice(0, max).map((it, i) => { const b = h("button", { type: "button", class: "cad-lrow ev-cell", tabindex: "-1" }, h("span", null, it.name), h("span", { class: "meta" }, it.note || "")); b.addEventListener("click", () => take(i)); return b; }),
      ...(hits.length > max ? [h("p", { class: "meta" }, tr(`and ${hits.length - max} more`))] : hits.length ? [] : [h("p", { class: "meta" }, tr(none))]));
    if (w) mark();
  }
  box.addEventListener("input", paint);
  box.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, Math.min(Math.min(hits.length, max) - 1, at + (e.key === "ArrowDown" ? 1 : -1))); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); take(at); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (box.value) { box.value = ""; paint(); } else show(false); return; }
    e.stopPropagation();   // the drawing's own keys stay out of the box
  });
  function show(on) {
    const was = !node.hidden; node.hidden = !on; button.setAttribute("aria-pressed", String(on));
    if (!on) { st.room.close("find"); if (was && node.contains(document.activeElement)) button.focus({ preventScroll: true }); return; }
    st.room.open("find", () => show(false)); paint(); box.focus({ preventScroll: true }); box.select();
  }
  button.addEventListener("click", () => show(node.hidden));
  return { node, show, again: () => { if (!node.hidden) paint(); } };
}
/** Is this the key that opens Find: / or Ctrl+F (⌘F)? */
export const findKey = e => !e.altKey && (e.key === "/" && !e.ctrlKey && !e.metaKey || (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "f");
