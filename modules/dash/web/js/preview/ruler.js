// The ruler every flat drawing has: a board (cad.js), its Gerbers (gerbers.js) and a chip's layout (chip.js). What a press takes hold of is
// the drawing's own to say (snap.js).
import { h } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { touch } from "./notebox.js";
import { middle } from "./snap.js";

/** A tool in the dock, by its name. */
export const tool = (label, title, fn, extra = {}) => { const b = h("button", { type: "button", class: "m3d-b", title, "aria-label": label, ...extra }, label); b.addEventListener("click", fn); return b; };

/** A ruler laid over a view: press two points and it says how far apart they are. A press takes the corner, the centre or the edge close by where
 *  the view knows its shapes (its snap), and under a mouse the point shows before it is pressed; with Shift it is put exactly where it is
 *  pressed. len(v): a distance in the reader's units, num(v): one along an axis. turned(on): it was taken up or put away. pic: its button is
 *  this picture and not the word. */
export function rulerOn({ V, len, num, turned = () => {}, pic = "" }) {
  const node = h("div", { class: "ev-ruler", hidden: true }), button = tool("Measure", "Measure between two points (M). Hold Shift to place a point freely.", () => set(!on), { "aria-pressed": "false" }); let on = false, ends = null, live = null; if (pic) { button.className = "cad-ib"; button.replaceChildren(icon(pic)); }   // ends: [a, b], b null until the second press; live: the point under the mouse
  const put = at => { const s = V().snap?.(at, ends && !ends[1] ? ends[0] : null); return { at: s ? s.at : at, on: s ? s.kind : "" }; };   // on: what it landed on
  function set(is) { on = is; live = null; if (!is) ends = null; button.setAttribute("aria-pressed", String(is)); turned(is); draw(); }
  function draw() {
    node.hidden = !on; if (!on) return; const v = V(), end = (p, l) => h("i", { class: "ev-end", ...(l ? { "data-live": l.on } : {}), style: `left:${p[0]}px;top:${p[1]}px` });
    const done = !!(ends && ends[1]), a = ends && ends[0], b = done ? ends[1] : a && live && live.at, say = done ? null : h("span", { class: "ev-say" }, ends ? "Now the second point" : touch() ? "Tap the first point" : "Press the first point");
    if (!a || !b) return node.replaceChildren(...[a ? end(v.project(a)) : live && end(v.project(live.at), live), say].filter(Boolean));
    const [p, q] = [v.project(a), v.project(b)], dx = b[0] - a[0], dy = b[1] - a[1], w = Math.hypot(q[0] - p[0], q[1] - p[1]), m = middle(p, q, node.clientWidth, node.clientHeight);
    node.replaceChildren(...[h("i", { class: "ev-line", style: `left:${p[0]}px;top:${p[1]}px;width:${w}px;transform:rotate(${Math.atan2(q[1] - p[1], q[0] - p[0])}rad)` }), end(p), end(q, done ? null : live), done && live && end(v.project(live.at), live),
      h("span", { class: "ev-len", style: `left:${m[0]}px;top:${m[1]}px` }, h("b", null, len(Math.hypot(dx, dy))), dx && dy ? h("span", null, `Δx ${num(Math.abs(dx))}  Δy ${num(Math.abs(dy))}`) : null), say].filter(Boolean));
  }
  return {
    node, button, set, draw, on: () => on, at: () => on ? { ends } : null, put(was) { if (was) { set(true); ends = was.ends; draw(); } },
    press(at) { V().clear(true); if (at) {   // the shape under the point isn't picked: its outline lay over the ruler and took the first Escape
      const p = put(at).at; live = null; ends = !ends || ends[1] ? [p, null] : [ends[0], p]; draw(); } },
    /** The mouse is over this place, or no longer over the view: null. */
    over(at) { if (!on || !at && !live) return; live = at ? put(at) : null; draw(); },
    /** Escape: the two points first, then the ruler itself. */
    back() { if (ends) { ends = null; draw(); } else set(false); },
  };
}
