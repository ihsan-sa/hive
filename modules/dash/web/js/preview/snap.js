// Where the ruler lands (ruler.js) in the views that know their own shapes, a board (cad.js), its Gerbers and a chip's layout (chipview.js): a press
// near a corner takes the corner, near a hole or a pad its centre, near an edge the edge, and with one point set also the nearest point of an
// edge to that one, so the gap between two edges is the shortest one. Only an edge that can be seen counts: where two shapes of a layer lie
// over each other, the line of the one under the other isn't there.
const FAR = 4, STEPS = 32;   // FAR: how many px further off an edge counts than a corner, or it would always win

/** Is point i of a line a corner: where it begins, or where it turns by more than the steps an arc is drawn in. */
const turns = (p, i, shut) => {
  if (!i && !shut) return true; const a = p[i ? i - 1 : p.length - 2], b = p[i], c = p[i + 1];
  const t = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])); return Math.min(t, 2 * Math.PI - t) > .35;
};

/** at: the point pressed; reach: how far from it to look; px: a screen pixel in the same units; from: the ruler's first point, or null.
 *  shapes: [{ l, poly, clear, centre, far }], the ones that come within reach, of each layer in the order they are laid down. l: the layer,
 *  poly: the outline, clear: it rubs out what lies under it, centre: "centre" or "end" when its middle is a place to measure from, far: px it
 *  counts as further off, line: it is a line without a width, its corners the ends and where it turns, and nothing hides it. A poly of one point
 *  is only a place to measure from. stack: the layers drawn over each other so that one hides the ones before it, the lowest first. → { at, kind: "corner" | "centre" | "end" | "across" | "edge" }, or null when nothing is near. */
export function snap(at, { reach, px, from = null, shapes, stack = [] }) {
  const [x0, y0] = at, r2 = reach * reach, room = reach + 3 * px, layers = new Map(), found = [];
  const off = (x, y) => Math.hypot(x - x0, y - y0), add = (x, y, kind, l, more = 0) => { const d = off(x, y); if (d <= reach) found.push({ at: [x, y], kind, l, far: d / px + more }); };
  for (const s of shapes) {
    const n = s.poly.length, far = s.far || 0, rays = []; if (n < 2) { if (n && s.centre) add(...s.poly[0], s.centre, s.l, far + (s.centre === "end" ? 2 : 0)); continue; } if (!layers.has(s.l)) layers.set(s.l, { shapes: [], edges: [], line: !!s.line }); const L = layers.get(s.l), shut = !s.line || s.poly[0].every((v, k) => Math.abs(v - s.poly[n - 1][k]) < 1e-6);
    for (let i = 0; i < (s.line ? n - 1 : n); i++) {
      const [ax, ay] = s.poly[i], [bx, by] = s.poly[(i + 1) % n], dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy;
      if (Math.min(ay, by) <= y0 + room && Math.max(ay, by) >= y0 - room && Math.max(ax, bx) >= x0 - room) rays.push([ax, ay, bx, by]);   // the only ones a line to the right of a point near here can cross
      if (!s.line || turns(s.poly, i, shut)) add(ax, ay, "corner", s.l, far); if (!long) continue;
      const along = (x, y) => Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)), f = along(x0, y0), ex = ax + f * dx, ey = ay + f * dy;
      if ((ex - x0) ** 2 + (ey - y0) ** 2 > r2) continue;
      add(ex, ey, "edge", s.l, far + FAR); L.edges.push([ax, ay, dx, dy, far]);
      if (from) { const g = along(from[0], from[1]); if (g > 0 && g < 1) add(ax + g * dx, ay + g * dy, "across", s.l, far); }
    }
    if (s.line) { if (!shut) add(...s.poly[n - 1], "corner", s.l, far); } else L.shapes.push({ rays, clear: !!s.clear });
    if (s.centre) { const xs = s.poly.map(p => p[0]), ys = s.poly.map(p => p[1]); add((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, s.centre, s.l, far + (s.centre === "end" ? 2 : 0)); }
  }
  // Where the edges of two shapes cross there is a corner too, though neither has one there.
  for (const [l, { edges }] of layers) if (edges.length <= 80) edges.forEach(([ax, ay, ux, uy, f], i) => { for (const [bx, by, vx, vy, g] of edges.slice(i + 1)) {
    const z = ux * vy - uy * vx; if (Math.abs(z) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) continue; const s = ((bx - ax) * vy - (by - ay) * vx) / z, t = ((bx - ax) * uy - (by - ay) * ux) / z;
    if (s > 0 && s < 1 && t > 0 && t < 1) add(ax + s * ux, ay + s * uy, "corner", l, Math.max(f, g));
  } });
  /** Is there something of the layer at this point: what was laid down last there says so. */
  const ink = (l, x, y) => {
    const all = layers.get(l).shapes;
    for (let i = all.length - 1; i >= 0; i--) { let is = false; for (const [ax, ay, bx, by] of all[i].rays) if (ay > y !== by > y && x < ax + (y - ay) * (bx - ax) / (by - ay)) is = !is; if (is) return !all[i].clear; }
    return false;
  };
  // How much of a small circle round a point has ink: half of it at an edge, more or less than that at a corner, all or nothing where no line shows.
  const under = (l, x, y) => { const i = stack.indexOf(l); return i >= 0 && stack.slice(i + 1).some(m => layers.has(m) && ink(m, x, y)); };
  const seen = ({ at: [x, y], kind, l }) => {
    if (under(l, x, y)) return false; if (kind === "centre" || kind === "end" || layers.get(l).line) return true; let n = 0;
    for (let i = 0; i < STEPS; i++) { const a = (i + .37) * 2 * Math.PI / STEPS; if (ink(l, x + Math.cos(a) * px, y + Math.sin(a) * px)) n++; }
    return n > 0 && n < STEPS && (kind !== "corner" || Math.abs(n - STEPS / 2) > 2);
  };
  found.sort((a, b) => a.far - b.far); const best = found.slice(0, 200).find(seen); return best ? { at: best.at, kind: best.kind } : null;
}

/** Where on a line its length stands: the middle of the part on the screen, clear of the words above it and the dock below. */
export function middle(p, q, w, h) {
  let a = 0, b = 1; for (const [s, d, lo, hi] of [[p[0], q[0] - p[0], 48, w - 48], [p[1], q[1] - p[1], 84, h - 56]]) if (d) {   // a side that leaves nothing of the line is let be
    const [x, y] = [(lo - s) / d, (hi - s) / d].sort((m, n) => m - n), [m, n] = [Math.max(a, x), Math.min(b, y)]; if (m < n) { a = m; b = n; }
  }
  const t = (a + b) / 2; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}
