// The copper and the holes of a board's index (cad.py pcb_index) as outlines in mm, for the ruler to measure from, and as shapes to draw over
// the board. A pad there is [name, x, y, w, h, turn, shape, net, drill, layers, corner ratio, slot's other size, set, { hole, cut, more }].
import { s } from "../core/dom.js";

const own = p => { const x = p[p.length - 1]; return x && typeof x === "object" && !Array.isArray(x) ? x : {}; };   // what only a few pads have
const slot = p => p[11] && p[11] !== p[8], holeAt = p => own(p).hole || [p[1], p[2]];   // the hole stays where the pad is when its copper is set off to a side
const radius = p => p[6] === "oval" ? Math.min(p[3], p[4]) / 2 : p[6] === "roundrect" ? Math.min(p[3], p[4]) * (p[10] ?? .25) : 0;

// Round ends and circles are many short lines.
const bow = (x, y, r, a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = a + (b - a) * i / n; return [x + r * Math.cos(t), y + r * Math.sin(t)]; });
export const roundOf = (x, y, r, n = 48) => bow(x, y, r, 0, 2 * Math.PI, n).slice(0, -1);
const CORNERS = [["bottom_right", 1, 1], ["bottom_left", -1, 1], ["top_left", -1, -1], ["top_right", 1, -1]];
/** A box with round corners of radius r, turned by deg about its middle, as KiCad turns a pad. cut: { by, at: corners cut straight instead }. */
export function boxOf(x, y, w, k, r, deg, cut = null) {
  const q = Math.PI / 2, a = -(deg || 0) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  const pts = CORNERS.flatMap(([name, i, j], t) => {
    const X = i * w / 2, Y = j * k / 2, c = cut && cut.at.includes(name) ? cut.by : 0;
    if (c) { const side = [X, Y - j * c], end = [X - i * c, Y]; return t % 2 ? [end, side] : [side, end]; }
    return r > 0 ? bow(X - i * r, Y - j * r, r, t * q, (t + 1) * q, 8) : [[X, Y]];
  });
  return pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-6).map(([i, j]) => [x + i * cos - j * sin, y + i * sin + j * cos]);
}
const cutOf = p => { const c = own(p).cut; return c ? { by: Math.min(p[3], p[4]) * c[0], at: c[1] } : null; };
/** The edge of a pad's copper. One of a shape of its own has only its middle in the index. */
export const padOutline = p => p[6] === "circle" ? roundOf(p[1], p[2], p[3] / 2) : ["rect", "oval", "roundrect"].includes(p[6]) ? boxOf(p[1], p[2], p[3], p[4], radius(p), p[5], cutOf(p)) : [[p[1], p[2]]];
export const holeOutline = p => { const [x, y] = holeAt(p); return slot(p) ? boxOf(x, y, p[8], p[11], Math.min(p[8], p[11]) / 2, p[5]) : roundOf(x, y, p[8] / 2); };
export const trackOutline = ([x0, y0, x1, y1, w]) => { const a = Math.atan2(y1 - y0, x1 - x0), q = Math.PI / 2; return [...bow(x1, y1, w / 2, a - q, a + q, 12), ...bow(x0, y0, w / 2, a + q, a + 3 * q, 12)]; };

const turned = (deg, x, y) => deg ? `rotate(${-deg} ${x} ${y})` : null;
/** A hole, round or a slot. */
export const holeShape = p => { const [x, y] = holeAt(p); return slot(p) ? s("rect", { x: x - p[8] / 2, y: y - p[11] / 2, width: p[8], height: p[11], rx: Math.min(p[8], p[11]) / 2, transform: turned(p[5], x, y) }) : s("circle", { cx: x, cy: y, r: p[8] / 2 }); };
export const padShape = (p, attrs) => p[6] === "circle" ? s("circle", { cx: p[1], cy: p[2], r: p[3] / 2, ...attrs })
  : own(p).cut ? s("polygon", { points: padOutline(p).map(q => q.join(",")).join(" "), ...attrs })
  : s("rect", { x: p[1] - p[3] / 2, y: p[2] - p[4] / 2, width: p[3], height: p[4], rx: radius(p), transform: turned(p[5], p[1], p[2]), ...attrs });
