// Lineage, the dashboard's one graph (k3408: Bands, Web and Orbit went 2026-11-28). Threads are a column of cards; each agent sits in the column of
// its hand-off generation, so who started whom reads left to right.
// input  data = { threads, agents, now }, opt = { width, height: the panel's, override, pin: Map(id -> {x, y}) bodies dragged by hand,
//        tile: a mesh too big to read: threads are small rounded tiles, agents bare dots, and the spacing closes up so the picture can be scaled up }
// output { clusters, nodes, spokes, handoffs, heads, byAgent, byThread, pos, ... } as mesh.js draws it.

import { DENSITY, spokeWidth } from './mesh-layout.js';

const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const TILE = 15;                                   // a thread's side in tile mode: a little more than an agent's dot

export const graphLayout = (data, opt) => lineageLayout(data, opt);

// Lineage: threads are a fixed column of cards (dearest first); each agent sits in the column of its hand-off generation (0 = started by a
// person, 1 = by a gen-0 agent, ...), level with its main thread. No randomness: the position follows from the data, so nothing shuffles.
// Extra output: handoffs [{from, to, d, chain}] - the arrows between a running parent and its running child; `chain` = same main thread, so
// the child's own spoke is left out (the arrow already says it).
function lineageLayout(data, opt) {
  const tile = !!opt.tile, width = opt.width, pin = opt.pin && opt.pin.size ? opt.pin : null;
  const compact = data.agents.length > 28;
  const D = { ...(compact ? DENSITY.compact : DENSITY.normal), ...(opt.override || {}), lines: 1 };
  const pad = tile ? 10 : D.pad, byId = new Map(data.agents.map(a => [a.id, a]));
  // an agent started by an agent that has ended (so it isn't in the data) is still a generation below it, never "Started by you" (feedback 11100257bb2d)
  const gen = a => { let g = 0, x = a; while (x && x.from && (byId.has(x.from) || /^a[0-9a-f]{4,}$/.test(x.from)) && g < 8) { x = byId.get(x.from); g++; } return g; };
  const G = new Map(data.agents.map(a => [a.id, gen(a)]));
  const maxG = Math.max(0, ...G.values());
  const mine = new Map(data.threads.map(t => [t.id, []]));
  for (const a of data.agents) if (mine.has(a.main)) mine.get(a.main).push(a);
  const used = new Set(); for (const a of data.agents) for (const k of Object.keys(a.threads || {})) used.add(k);
  const ck = t => Math.floor(Math.log2(t.cost + 1) * 2);
  const shown = data.threads.filter(t => used.has(t.id) || mine.get(t.id).length).sort((a, b) => (ck(b) - ck(a)) || byStr(a.id, b.id));
  const cardW = tile ? TILE : Math.min(compact ? (width < 760 ? 172 : 150) : 176, Math.round((width - 2 * pad) * (width < 760 ? 0.5 : 0.4))), cardH = tile ? TILE : D.cardH, labelW = tile ? 0 : compact ? 112 : 204;
  const run = tile ? 36 : 110, tail = tile ? 22 : 70, genW = tile ? 40 : 150, step = tile ? 22 : 56, rowMin = tile ? 26 : 64;
  // lineages side by side: the threads are split into B blocks left to right (each block is the card column plus its generation columns), B chosen
  // so the whole picture fits the panel's shape; at B = 1 it is the old single column
  const rowOf = t => { const cnt = new Map(); for (const a of mine.get(t.id)) cnt.set(G.get(a.id), (cnt.get(G.get(a.id)) || 0) + 1); return Math.max(rowMin, Math.max(1, ...cnt.values()) * step); };
  const rows = shown.map(rowOf), total = rows.reduce((p, q) => p + q, 0), H = opt.height || 0;
  const natW = cardW + run + maxG * genW + labelW + tail;
  let B = 1, fitK = 1;
  if (H && shown.length > 1) {
    let best = 0;
    for (let b = 1; b <= Math.min(tile ? 16 : 6, shown.length); b++) {
      const k = Math.min(tile ? 1.4 : 1.25, (width - 2 * pad) / (b * natW), (H - 64) / (total / b + 2 * pad));
      // a block too narrow for its generation columns would spill into the next block's cards. Measured at the scale it is drawn at: a tall mesh is
      // shrunk to fit the height anyway, so its blocks have that much more room, down to 0.7 (below that the cards are unreadable and tiles do better).
      // Round 18: 14 threads drew one column at 0.6 on a 1707 screen, the right half of the panel blank
      if (!tile && b > 1 && ((width - 2 * pad) / (b * Math.min(1, Math.max(0.7, k))) - cardW - run - labelW - tail) / Math.max(1, maxG) < 90) break;
      if (k > best * 1.05) { best = k; B = b; fitK = k; }
    }
  }
  // tiles take no more room than they need (what's left of the panel's width at the scale that fits goes to the generation columns, within reason); cards take the panel's width
  const blockW = tile ? Math.max(natW, (width - 2 * pad) / (fitK * B)) : (width - 2 * pad) / (B * Math.min(1, fitK));
  const cw = tile ? Math.min(90, (blockW - cardW - run - tail) / Math.max(1, maxG)) : Math.max(90, Math.min(220, (blockW - cardW - 110 - labelW - 70) / Math.max(1, maxG)));
  const blockOf = new Map(), target = total / B; { let acc = 0, bi = 0; shown.forEach((t, i) => { if (bi < B - 1 && acc >= target * (bi + 1) - rows[i] / 2) bi++; blockOf.set(t.id, bi); acc += rows[i]; }); }
  const colX = (g, bi) => pad + bi * blockW + cardW + run + g * cw;
  const clusters = [], nodes = [], spokes = [], byAgent = new Map(), byThread = new Map(), pos = new Map(), yOf = new Map();
  let y = pad, yEnd = pad, curB = 0;
  shown.forEach((t, i) => {
    const bi = blockOf.get(t.id); if (bi !== curB) { curB = bi; y = pad; }
    const rowH = rows[i], cy = y + rowH / 2; y += rowH; yEnd = Math.max(yEnd, y); yOf.set(t.id, cy);
  });
  const maxCost = Math.max(0.01, ...shown.map(t => t.cost));
  for (const t of shown) {
    const cy = yOf.get(t.id), card = { x: pad + blockOf.get(t.id) * blockW, y: Math.round(cy - cardH / 2), w: cardW, h: cardH };
    const cl = { thread: t, card, port: { x: card.x + card.w, y: Math.round(cy) }, labelW, costShare: t.cost / maxCost, more: 0, nodeIds: [], linked: [] };
    clusters.push(cl); byThread.set(t.id, cl); pos.set('c:' + t.id, { x: card.x + cardW / 2, y: cy });
  }
  // agents: per thread and generation, stacked about the thread's level; an agent that also posted elsewhere is pulled a little toward those threads
  const slots = new Map();
  for (const t of shown) {
    const lists = new Map(); for (const a of [...mine.get(t.id)].sort((p, q) => (q.running - p.running) || ((q.threads[t.id] || 0) - (p.threads[t.id] || 0)) || byStr(p.id, q.id))) { const g = G.get(a.id); (lists.get(g) || lists.set(g, []).get(g)).push(a); }
    for (const [g, l] of lists) l.forEach((a, i) => {
      let wy = yOf.get(t.id), ws = 1;
      for (const [k, n] of Object.entries(a.threads || {})) if (k !== t.id && yOf.has(k)) { const w = 0.15 * Math.min(1, n / 8); wy += yOf.get(k) * w; ws += w; }
      slots.set(a.id, { x: colX(g, blockOf.get(t.id)), y: wy / ws + (i - (l.length - 1) / 2) * step });
    });
  }
  // agents of different threads can be pulled to the same spot in a column (the pull toward their other threads): space each column out, top down,
  // so no two dots or labels sit on each other (feedback 1110024612c1)
  { const gap = tile ? 18 : width < 760 ? 52 : 42, cols = new Map();   // 52 on a phone: a finger's 44 px at the 0.85 it opens at (map.css)
    for (const [id, p] of slots) (cols.get(p.x) || cols.set(p.x, []).get(p.x)).push(p);
    for (const l of cols.values()) { l.sort((p, q) => p.y - q.y); for (let i = 1; i < l.length; i++) if (l[i].y - l[i - 1].y < gap) l[i].y = l[i - 1].y + gap; } }
  const rOf = a => (a.running ? D.r : D.r - 2);
  // a label in a column with another generation to its right ends short of that column, leaving room for the hand-off arrow: a 204 px label in a
  // 189 px column ran under the next agent's dot, and the arrow, drawn from the dot, struck through the name (1440 wide, look A, 120202137162).
  // The full name is on hover and in the side panel.
  const lastG = new Map(); for (const a of data.agents) { const b = blockOf.get(a.main); if (b !== undefined) lastG.set(b, Math.max(lastG.get(b) ?? 0, G.get(a.id))); }
  const lwOf = (g, bi, lx) => (tile || g >= (lastG.get(bi) ?? 0) ? labelW : Math.max(56, Math.min(labelW, Math.floor(colX(g + 1, bi) - D.r - 7 - 22 - 4 - lx))));
  for (const t of shown) for (const a of mine.get(t.id)) {
    const s = slots.get(a.id), p = pin && pin.get(a.id), r = rOf(a), px = p ? p.x : s.x, py = p ? p.y : s.y, lx = Math.round(px) + r + 8;
    const node = { id: a.id, agent: a, thread: t.id, ghost: false, x: Math.round(px), y: Math.round(py), r, labelX: lx, labelW: p ? labelW : lwOf(G.get(a.id), blockOf.get(t.id), lx), posts: a.threads[t.id] || 0 };
    nodes.push(node); byAgent.set(a.id, node); byThread.get(t.id).nodeIds.push(a.id); pos.set(a.id, { x: px, y: py });
  }
  // the same horizontal S-curve in either direction: leaves x1 heading toward x2 and arrives level (a right-to-left run bends the mirror way)
  const bez = (x1, y1, x2, y2) => { const s = x2 < x1 ? -1 : 1, m = s * Math.max(20, Math.abs(x2 - x1) * 0.5); return `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + m).toFixed(1)} ${y1.toFixed(1)} ${(x2 - m).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  const handoffs = [], chained = new Set();
  for (const n of nodes) {
    const a = n.agent, par = a.from && a.from !== 'person' ? byAgent.get(a.from) : null;
    if (!par || !a.running || !par.agent.running) continue;
    const chain = par.agent.main === a.main; if (chain) chained.add(a.id);
    // leave from the end of the parent's label, so the arrows don't run through its name (from the dot only when the columns are too close)
    const x2 = n.x - n.r - 7, past = par.labelX + par.labelW + 4, x1 = !tile && x2 - past >= 20 ? past : par.x + par.r + 3;
    handoffs.push({ from: par.id, to: a.id, chain, d: bez(x1, par.y, x2, n.y) });
  }
  for (const n of nodes) for (const [tid, c] of Object.entries(n.agent.threads || {})) {
    const cl = byThread.get(tid); if (!cl) continue;
    const main = tid === n.thread; if (main && chained.has(n.id)) continue;
    if (!main && !(c > 0)) continue;
    if (!main) cl.linked.push(n.id);
    // a card to the agent's right (a later block) is joined from its left edge to the end of the agent's label, so the curve doesn't cut back across either
    const back = cl.card.x > n.x, lx = n.labelX + n.labelW + 4;
    const d = !back ? bez(cl.card.x + cl.card.w, cl.port.y, n.x - n.r - 3, n.y) : bez(cl.card.x, cl.port.y, !tile && cl.card.x - lx >= 24 ? lx : n.x + n.r + 3, n.y);
    spokes.push({ node: n.id, thread: tid, d, width: main ? spokeWidth(c) : 1, dashed: !main, ended: !n.agent.running });
  }
  // column heads: what each generation column means (the layout's title says it only on hover)
  const GEN = ['Started by you', 'Started by an agent', 'Started by those'];
  const heads = [];
  const colUsed = new Set([...slots.values()].map(p => p.x));   // a column nobody is in gets no heading
  if (!tile) for (let bi = 0; bi < B; bi++) for (let g = 0; g <= maxG; g++) if (colUsed.has(colX(g, bi))) heads.push({ x: Math.round(colX(g, bi)), y: Math.max(12, pad - 8), text: GEN[g] || 'Generation ' + (g + 1) });
  const height = Math.max(yEnd + pad, ...nodes.map(n => n.y + step / 2 + pad), 360);
  return { mode: 'lineage', tile, heads, density: compact ? 'compact' : 'normal', D, cols: 2, colW: width - 2 * pad, cardW, width, height, bands: [], rings: [], clusters, nodes, spokes, handoffs,
           older: { x: pad, y: height, chips: [] }, olderCount: 0, byAgent, byThread, threadById: new Map(data.threads.map(t => [t.id, t])), pos };
}
