// The line between two versions laid over each other: before on its left, after on its right. Dragged, or moved with the arrow keys.
import { h } from "../core/dom.js";
/** The names of the two versions on either side of the line between them, or the one that is shown alone. Goes in the .cmp-stage; a splitBar in the same stage tells it where the line is. */
export function sideNames() {
  const a = h("span"), b = h("span"), node = h("div", { class: "cmp-tags", "aria-hidden": "true", hidden: true }, h("span", { class: "cmp-tag", "data-t": "del" }, h("i"), a), h("span", { class: "cmp-tag", "data-t": "add" }, h("i"), b));
  return { node, set(x, y) { a.textContent = x; b.textContent = y; }, show(way) { node.hidden = !["slide", "side", "before", "after"].includes(way); node.dataset.way = way; } };
}
/** A row that scrolls sideways fades at the end, or ends, where more of it is (cad.css). Returns what to call once it is filled again. */
export function edgeFade(row) {
  const look = () => { const l = row.scrollLeft > 4, r = row.scrollLeft + row.clientWidth < row.scrollWidth - 4; if (l || r) row.dataset.more = l && r ? "both" : l ? "start" : "end"; else delete row.dataset.more; };
  row.addEventListener("scroll", look, { passive: true }); new ResizeObserver(look).observe(row); return look;
}
/** at(e) → 0 to 1 for a pointer; moved(k) is told where the line went; ink and paper: its two colours, paper the hairline round it, so it is seen on a pale part as well; foot: how much stays free under it.
 *  Returns { node, place(x, k) }: x in px from the left of what it stands in, or null to put it away. */
export function splitBar({ at, moved, ink = "#fff", paper = "#111", foot = 0 }) {
  let k = .5; const set = v => { k = Math.max(0, Math.min(1, v)); moved(k); };
  const node = h("div", { class: "ev-split", role: "slider", tabindex: "0", "aria-label": "Move between before and after", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "50", style: `position:absolute;top:0;bottom:${foot}px;width:28px;cursor:ew-resize;touch-action:none;display:none` },
    h("i", { style: `position:absolute;left:13px;top:0;bottom:0;width:2px;background:${ink};box-shadow:0 0 0 1px ${paper}` }), h("b", { "aria-hidden": "true", style: `position:absolute;left:0;top:50%;width:28px;height:28px;margin-top:-14px;border-radius:50%;background:${ink};color:${paper};box-shadow:0 0 0 1px ${paper};font:600 13px/27px system-ui,sans-serif;text-align:center` }, "‹ ›"));
  node.addEventListener("pointerdown", e => { node.setPointerCapture(e.pointerId); e.preventDefault(); node.focus({ preventScroll: true }); }); node.addEventListener("pointermove", e => { if (node.hasPointerCapture(e.pointerId)) set(at(e)); });
  node.addEventListener("keydown", e => { const d = { ArrowLeft: -.02, ArrowRight: .02, PageDown: -.1, PageUp: .1 }[e.key]; if (!d && e.key !== "Home" && e.key !== "End") return; set(e.key === "Home" ? 0 : e.key === "End" ? 1 : k + d); e.preventDefault(); e.stopPropagation(); });
  return { node, place(x, v = k) { k = v; node.style.display = x == null ? "none" : "block"; if (x == null) return; node.style.left = x - 14 + "px"; node.closest(".cmp-stage")?.style.setProperty("--split", x + "px"); node.setAttribute("aria-valuenow", String(Math.round(k * 100))); } };
}
