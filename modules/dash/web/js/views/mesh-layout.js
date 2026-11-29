// Lineage's shared pieces (mesh-layouts.js does the placing; the band layout went 2026-11-28, k3408): the tier order, the two densities,
// the spoke width buckets, and the two path builders mesh.js uses.

export const TIERS = ['tier1', 'tier2', 'held', 'other'];

export const DENSITY = {
  //            card size      spoke run  node step  node r    label lines  gaps
  normal:  { cardW: 208, cardH: 60, run: 56, step: 40, r: 6, lines: 2, rowGap: 24, bandH: 28, bandGap: 8, pad: 24, minColW: 480, maxNodes: 7 },
  compact: { cardW: 160, cardH: 46, run: 32, step: 22, r: 5, lines: 1, rowGap: 20, bandH: 26, bandGap: 12, pad: 24, minColW: 320, maxNodes: 6 },
};

// line width from posts by that agent in that thread: 4 buckets, never continuous (stable when one post arrives)
export function spokeWidth(posts) {
  return posts >= 60 ? 3.5 : posts >= 20 ? 2.5 : posts >= 5 ? 1.5 : 1;
}

// A cubic from the card's right-middle port to the node's left edge. Control points at half the run: a tidy fan.
export function spokePath(s) {
  const mx = (s.from.x + s.to.x) / 2;
  return `M${s.from.x} ${s.from.y} C${mx} ${s.from.y} ${mx} ${s.to.y} ${s.to.x} ${s.to.y}`;
}

// Selection-only links (hand-offs, agent to its ghost). Different columns: S-curve. Same column: bow out left.
export function linkPath(p, q) {
  if (Math.abs(p.x - q.x) < 4) {
    const bow = 48 + Math.min(80, Math.abs(q.y - p.y) / 6);
    return `M${p.x - p.r} ${p.y} C${p.x - bow} ${p.y} ${q.x - bow} ${q.y} ${q.x - q.r - 3} ${q.y}`;
  }
  const mx = (p.x + q.x) / 2;
  const dir = q.x > p.x ? 1 : -1;
  return `M${p.x + dir * p.r} ${p.y} C${mx} ${p.y} ${mx} ${q.y} ${q.x - dir * (q.r + 3)} ${q.y}`;
}
