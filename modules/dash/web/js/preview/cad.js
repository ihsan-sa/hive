// KiCad boards and schematics in the side panel (thread 11281131e5a7). Read only: look, find, point and ask; nothing here edits a file.
// KiCad draws every layer and sheet (kicad-cli, dash.py /api/cad/svg, cached by the files' hash); cad.py reads the file for what
// can be pointed at (parts, pads, nets, tracks, wires, labels). The canvas shows KiCad's own drawing, so it looks like KiCad.
// Tabs: Board · Schematic · BOM · Checks (DRC and ERC, run by kicad-cli). Click a part for its card, a track or wire for its net;
// Shift-drag (or the box tool) marks a region. "Ask about this" puts a reference in the chat box. An agent can link a file with
// #mark=U3,R5&net=GND to point at parts and a net; the person dismisses it.
// Pan: drag. Zoom: wheel or pinch, about the pointer. F fits, Esc clears. During a gesture the stage moves by a CSS transform; when
// it stops, the drawings are laid out again at the new size (viewport-sized, so memory stays flat at any zoom).
import { h, s, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";

const API = "/api/cad/";
const COL = { "F.Cu": "#C83434", "B.Cu": "#4D7FC4", "In1.Cu": "#7FC87F", "In2.Cu": "#CE7D2C", "In3.Cu": "#4FCBCB", "In4.Cu": "#DBCF56",
  "F.SilkS": "#F2EDA1", "B.SilkS": "#E8B2A7", "F.Mask": "#D864FF", "B.Mask": "#02FFEE", "Edge.Cuts": "#D0D2CD", "F.CrtYd": "#FF26E2",
  "B.CrtYd": "#26E9FF", "F.Fab": "#AFAFAF", "B.Fab": "#585D84", "Cmts.User": "#5994DC", "Dwgs.User": "#C2C2C2", "F.Paste": "#B4A0A0", "B.Paste": "#00C2C2" };
const ALPHA = { "F.Mask": .4, "B.Mask": .4, "F.Paste": .5, "B.Paste": .5 };
const rank = id => id === "Edge.Cuts" ? 90 : id === "F.Cu" ? 50 : id === "B.Cu" ? 10 : /^In(\d+)\.Cu$/.test(id) ? 40 - +id.slice(2, -3) / 2
  : id.startsWith("B.") ? { "B.Fab": 1, "B.CrtYd": 2, "B.SilkS": 3, "B.Mask": 4, "B.Paste": 5 }[id] ?? 6
  : id.startsWith("F.") ? { "F.Mask": 55, "F.Paste": 56, "F.SilkS": 60, "F.CrtYd": 62, "F.Fab": 63 }[id] ?? 64 : 70;
const BOARD_BG = "#001023", PAPER = "#F5F4EF", HI = "#FFFFFF", MARK = "#FFB000";
const CAP_Z = 400;   // px per mm at the closest zoom
const pathOf = it => it.kb || `files/${it.id}/${it.name}`;
const thread = it => it.thread || (/^#comms\/([^/?]+)/.exec(location.hash) || [])[1] && decodeURIComponent(/^#comms\/([^/?]+)/.exec(location.hash)[1]);
const shortFp = fp => String(fp || "").split(":").pop();
const said = async r => { if (r.ok) return r.json(); let m = ""; try { m = (await r.json()).error || ""; } catch {} throw new Error(m || "the server said " + r.status); };
const getJ = (u, signal) => fetch(u, { cache: "no-store", signal }).then(said);
const btn = (label, ic, on, extra = {}) => { const b = h("button", { type: "button", class: "cad-ib", title: label, "aria-label": label, ...extra }, icon(ic)); b.addEventListener("click", on); return b; };

/** The viewer for one KiCad file: a node that fills the panel body and loads itself. */
export function cadView(it, { signal } = {}) {
  const path = pathOf(it), isPcb = /\.kicad_pcb$/i.test(it.name);
  const root = h("div", { class: "cad", "data-tab": isPcb ? "board" : "sch" });
  const tabs = h("div", { class: "cad-tabs", role: "tablist" }), tools = h("div", { class: "cad-tools" });
  const body = h("div", { class: "cad-body" });
  root.append(h("div", { class: "cad-top" }, tabs, tools), body);
  const st = { pcb: null, sch: null, pcbPath: isPcb ? path : null, schPath: isPcb ? null : path, panes: {}, tab: null, marks: parseMarks(it.mark) };
  const status = h("p", { class: "cad-load meta" }, "Opening ", it.name, " in KiCad…");
  body.append(status);

  const TABS = [["board", "Board"], ["sch", "Schematic"], ["bom", "BOM"], ["checks", "Checks"]];
  function drawTabs() {
    tabs.replaceChildren(...TABS.filter(([k]) => k === "bom" || k === "checks" || (k === "board" ? st.pcbPath : st.schPath)).map(([k, label]) => {
      const b = h("button", { type: "button", role: "tab", class: "cad-tab", "aria-selected": String(st.tab === k), "data-k": k }, label);
      b.addEventListener("click", () => show(k)); return b;
    }));
  }
  async function show(k) {
    st.tab = k; root.dataset.tab = k; drawTabs(); tools.replaceChildren();
    for (const [n, p] of Object.entries(st.panes)) p.el.hidden = n !== k;
    if (!st.panes[k]) {
      const wait = h("p", { class: "cad-load meta" }, k === "checks" ? "Running KiCad's checks…" : "Opening in KiCad…");
      const holder = h("div", { class: "cad-pane", "data-k": k }, wait); body.append(holder);
      st.panes[k] = { el: holder };
      try { st.panes[k] = { el: holder, ...(await PANES[k]()) }; holder.replaceChildren(st.panes[k].node); }
      catch (e) { if (e.name === "AbortError") return; holder.replaceChildren(h("p", { class: "cad-load meta" }, "KiCad couldn't open it: ", String(e.message || e))); }
    }
    const p = st.panes[k]; if (st.tab !== k) return;
    if (p.tools) tools.replaceChildren(...p.tools);
    p.shown && p.shown();
  }
  const loadPcb = async () => st.pcb || (st.pcb = await getJ(API + "pcb?path=" + encodeURIComponent(st.pcbPath), signal));
  const loadSch = async () => st.sch || (st.sch = await getJ(API + "sch?path=" + encodeURIComponent(st.schPath), signal));
  const PANES = {
    board: async () => boardPane(await loadPcb(), st, { it, path: st.pcbPath, root, go: show }),
    sch: async () => schPane(await loadSch(), st, { it, path: st.schPath, root, go: show }),
    bom: async () => bomPane(st, { loadPcb, loadSch, go: show }),
    checks: async () => checksPane(st, { signal, go: show }),
  };
  // Open the first tab; once its index is in, the other file (board or schematic) is known.
  (async () => {
    try {
      if (isPcb) { const p = await loadPcb(); st.schPath = p.sch; } else { const q = await loadSch(); st.pcbPath = q.pcb; }
    } catch (e) { if (e.name !== "AbortError") status.replaceChildren("KiCad couldn't open it: ", String(e.message || e)); return; }
    status.remove(); show(isPcb ? "board" : "sch");
  })();
  // Escape clears what is selected first (preview.js leaves Escape to us while data-sel is set), then a second one closes the panel.
  const onKey = e => {
    if (!root.isConnected) { removeEventListener("keydown", onKey); return; }
    if (e.target.closest && e.target.closest("input,textarea,[contenteditable]")) return;
    const p = st.panes[st.tab]; if (!p || !p.key) return;
    p.key(e);
  };
  addEventListener("keydown", onKey);
  return root;
}

function parseMarks(m) {
  if (!m) return null;
  const q = new URLSearchParams(String(m).replace(/^#/, "").replace(/[.,]+$/, "").replace(/;/g, "&").replace(/\+/g, "%2B"));   // a + is a net's (+12V), not a space; a sentence's full stop isn't part of a ref
  const refs = (q.get("mark") || "").split(",").map(x => x.trim()).filter(Boolean), net = q.get("net") || "";
  return refs.length || net ? { refs, net } : null;
}

// ---------- the canvas: pan and zoom over KiCad's drawings ----------
function canvas(box, { bg, layers, onClick, onHover, onBox, onRedraw }) {
  const [bx, by, bw, bh] = box;
  const view = h("div", { class: "cad-view", tabindex: "0", style: `background:${bg}` });
  const stage = h("div", { class: "cad-stage" }), ov = s("svg", { class: "cad-ov", xmlns: "http://www.w3.org/2000/svg" });
  const hud = h("div", { class: "cad-hud", "aria-live": "polite" });
  stage.append(...layers.map(L => L.el), ov); view.append(stage, hud);
  const c = { z: 1, tx: 0, ty: 0, zc: 1, txc: 0, tyc: 0, W: 0, H: 0, fz: 1, boxMode: false, el: view, ov, hud };
  let timer = 0;
  // Laid out: the stage covers the view and half again on each side; each drawing is placed by its mask or background.
  function commit() {
    c.zc = c.z; c.txc = c.tx; c.tyc = c.ty;
    const W = c.W, H = c.H, sw = bw * c.z, sh = bh * c.z, ox = c.tx + W / 2, oy = c.ty + H / 2;
    Object.assign(stage.style, { left: -W / 2 + "px", top: -H / 2 + "px", width: 2 * W + "px", height: 2 * H + "px", transform: "none", transformOrigin: `${W / 2}px ${H / 2}px` });
    for (const L of layers) {
      const size = `${sw}px ${sh}px`, pos = `${ox}px ${oy}px`;
      if (L.mask) Object.assign(L.el.style, { maskSize: size, webkitMaskSize: size, maskPosition: pos, webkitMaskPosition: pos });
      else Object.assign(L.el.style, { backgroundSize: size, backgroundPosition: pos });
    }
    ov.setAttribute("viewBox", `${bx + (-W / 2 - c.tx) / c.z} ${by + (-H / 2 - c.ty) / c.z} ${2 * W / c.z} ${2 * H / c.z}`);
    onRedraw && onRedraw(c);
  }
  // During a gesture only the stage's transform changes. Its origin is the view's top-left (stage x = W/2), so a point laid out
  // at view x p lands at p*k + dx: with p = txc + (mm-bx)*zc and dx = tx - txc*k that is tx + (mm-bx)*z, where it should be.
  const move = () => {
    const k = c.z / c.zc;
    stage.style.transform = `translate(${c.tx - c.txc * k}px,${c.ty - c.tyc * k}px) scale(${k})`;
    clearTimeout(timer); timer = setTimeout(commit, 140);
  };
  c.toMM = (cx, cy) => { const r = view.getBoundingClientRect(); return [bx + (cx - r.left - c.tx) / c.z, by + (cy - r.top - c.ty) / c.z]; };
  c.toPx = (x, y) => [c.tx + (x - bx) * c.z, c.ty + (y - by) * c.z];
  c.px = n => n / c.z;   // n screen px in mm
  const clampZ = z => Math.max(c.fz * .5, Math.min(CAP_Z, z));
  c.zoomAt = (px, py, f) => { const z = clampZ(c.z * f), k = z / c.z; c.tx = px - (px - c.tx) * k; c.ty = py - (py - c.ty) * k; c.z = z; move(); };
  c.fit = () => {
    if (!c.W || !c.H) return;
    c.fz = Math.min(c.W / bw, c.H / bh) * .94; c.z = c.fz; c.tx = (c.W - bw * c.z) / 2; c.ty = (c.H - bh * c.z) / 2; commit();
  };
  c.fly = (x, y, span = 12) => {   // center (x, y) with about span mm across
    const z = clampZ(Math.min(c.W, c.H) / Math.max(span, 1)); c.z = z; c.tx = c.W / 2 - (x - bx) * z; c.ty = c.H / 2 - (y - by) * z; commit();
  };
  c.flyBox = b => { const z = clampZ(Math.min(c.W / (b[2] - b[0] || 1), c.H / (b[3] - b[1] || 1)) * .6); c.z = z; c.tx = c.W / 2 - ((b[0] + b[2]) / 2 - bx) * z; c.ty = c.H / 2 - ((b[1] + b[3]) / 2 - by) * z; commit(); };
  let fitted = false;
  new ResizeObserver(() => {
    const r = view.getBoundingClientRect(); if (!r.width || !r.height) return;
    const was = c.W; c.W = r.width; c.H = r.height;
    if (!fitted) { fitted = true; c.fit(); } else { if (was) { c.tx += (c.W - was) / 2; } c.fz = Math.min(c.W / bw, c.H / bh) * .94; commit(); }
  }).observe(view);

  // Wheel and trackpad: zoom about the pointer; a trackpad's two-finger scroll pans.
  view.addEventListener("wheel", e => {
    e.preventDefault();
    const r = view.getBoundingClientRect(), d = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * .5 && e.deltaMode === 0 && Math.abs(e.deltaX) > 0) { c.tx -= e.deltaX; c.ty -= e.deltaY; move(); return; }
    c.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * d * (e.ctrlKey ? .01 : .0018)));
  }, { passive: false });
  // Pointers: one drags (or boxes, with Shift or the box tool), two pinch; a press that doesn't move is a click.
  const pts = new Map(); let g = null, rect = null;
  view.addEventListener("pointerdown", e => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = view.getBoundingClientRect();
    if (pts.size === 2) { const [a, b] = [...pts.values()]; g = { pinch: true, d: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2 - r.left, my: (a[1] + b[1]) / 2 - r.top }; return; }
    g = { x: e.clientX, y: e.clientY, tx: c.tx, ty: c.ty, moved: false, box: (e.shiftKey || c.boxMode) && onBox, at: c.toMM(e.clientX, e.clientY) };
  });
  view.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) { if (e.pointerType === "mouse" && onHover) onHover(c.toMM(e.clientX, e.clientY), e); return; }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (!g) return;
    const r = view.getBoundingClientRect();
    if (g.pinch && pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top;
      c.tx += mx - g.mx; c.ty += my - g.my; c.zoomAt(mx, my, d / (g.d || d)); g.d = d; g.mx = mx; g.my = my; return;
    }
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
    g.moved = true;
    if (g.box) {
      const b = c.toMM(e.clientX, e.clientY);
      if (!rect) { rect = s("rect", { class: "cad-boxing", "vector-effect": "non-scaling-stroke" }); ov.append(rect); }
      const x0 = Math.min(g.at[0], b[0]), y0 = Math.min(g.at[1], b[1]);
      Object.entries({ x: x0, y: y0, width: Math.abs(b[0] - g.at[0]), height: Math.abs(b[1] - g.at[1]) }).forEach(([k, v]) => rect.setAttribute(k, v));
      return;
    }
    view.dataset.drag = ""; c.tx = g.tx + e.clientX - g.x; c.ty = g.ty + e.clientY - g.y; move();
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId); delete view.dataset.drag;
    if (g && g.pinch) { if (!pts.size) g = null; return; }
    if (g && !g.moved && e.type === "pointerup" && onClick) onClick(c.toMM(e.clientX, e.clientY), e);
    else if (g && g.box && rect) { const b = c.toMM(e.clientX, e.clientY); rect.remove(); rect = null; onBox([Math.min(g.at[0], b[0]), Math.min(g.at[1], b[1]), Math.max(g.at[0], b[0]), Math.max(g.at[1], b[1])]); }
    g = null;
  };
  view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
  view.addEventListener("pointerleave", () => onHover && onHover(null));
  view.addEventListener("dblclick", e => { const r = view.getBoundingClientRect(); c.zoomAt(e.clientX - r.left, e.clientY - r.top, 2); });
  c.key = e => {
    if (e.key === "f" || e.key === "F" || e.key === "Home") { c.fit(); e.preventDefault(); return true; }
    if (e.key === "+" || e.key === "=") { c.zoomAt(c.W / 2, c.H / 2, 1.5); return true; }
    if (e.key === "-" || e.key === "_") { c.zoomAt(c.W / 2, c.H / 2, 1 / 1.5); return true; }
    return false;
  };
  return c;
}

// A grid over the board, so a click finds what's under it without looking at everything.
function grid(cell = 2) {
  const m = new Map(), key = (i, j) => i * 100003 + j;
  return {
    add(b, v) { for (let i = Math.floor(b[0] / cell); i <= Math.floor(b[2] / cell); i++) for (let j = Math.floor(b[1] / cell); j <= Math.floor(b[3] / cell); j++) { const k = key(i, j); (m.get(k) || m.set(k, []).get(k)).push(v); } },
    at(x, y) { return m.get(key(Math.floor(x / cell), Math.floor(y / cell))) || []; },
  };
}
const segDist = (px, py, x0, y0, x1, y1) => {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
};
const inPad = (px, py, p) => {   // [num, x, y, w, h, rot, shape, net, drill, cu]
  const a = -(p[5] || 0) * Math.PI / 180, dx = px - p[1], dy = py - p[2], x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
  return p[6] === "circle" ? Math.hypot(x, y) <= p[3] / 2 : Math.abs(x) <= p[3] / 2 && Math.abs(y) <= p[4] / 2;
};
const inPoly = (x, y, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
  return inside;
};
const padShape = (p, attrs) => p[6] === "circle" ? s("circle", { cx: p[1], cy: p[2], r: p[3] / 2, ...attrs })
  : s("rect", { x: p[1] - p[3] / 2, y: p[2] - p[4] / 2, width: p[3], height: p[4], rx: p[6] === "oval" || p[6] === "roundrect" ? Math.min(p[3], p[4]) * (p[6] === "oval" ? .5 : .25) : 0, transform: p[5] ? `rotate(${-p[5]} ${p[1]} ${p[2]})` : null, ...attrs });

// ---------- Board ----------
function boardPane(P, st, { it, path, root, go }) {
  const drawn = [...P.layers_drawn].sort((a, b) => rank(a.id) - rank(b.id));
  const key = encodeURIComponent(P.sha);
  const layers = drawn.map(L => {
    const url = `url("${API}svg?key=${key}&f=${encodeURIComponent(L.file)}")`;
    const el = h("div", { class: "cad-l", "data-id": L.id, style: `background:${COL[L.id] || "#9AA"};opacity:${ALPHA[L.id] || 1};mask-image:${url};-webkit-mask-image:${url}` });
    el.hidden = !L.on; return { ...L, el, mask: true };
  });
  const lname = P.layers.map(l => l.id), vis = id => !!layers.find(L => L.id === id && !L.el.hidden);
  const cuVis = i => vis(lname[i]);
  // what can be pointed at
  const G = grid(2);
  P.fps.forEach((f, i) => { G.add(f.box, ["f", i]); f.pads.forEach((p, j) => G.add([p[1] - p[3] / 2, p[2] - p[4] / 2, p[1] + p[3] / 2, p[2] + p[4] / 2], ["p", i, j])); });
  P.tracks.forEach((t, i) => G.add([Math.min(t[0], t[2]) - t[4], Math.min(t[1], t[3]) - t[4], Math.max(t[0], t[2]) + t[4], Math.max(t[1], t[3]) + t[4]], ["t", i]));
  P.vias.forEach((v, i) => G.add([v[0] - v[2] / 2, v[1] - v[2] / 2, v[0] + v[2] / 2, v[1] + v[2] / 2], ["v", i]));
  const sideVis = f => vis(f.side === "B" ? "B.Cu" : "F.Cu") || vis(f.side === "B" ? "B.SilkS" : "F.SilkS") || vis(f.side === "B" ? "B.Fab" : "F.Fab");
  function hit([x, y], c) {
    const tol = c.px(4); let best = null, area = Infinity;
    for (const [k, i, j] of G.at(x, y)) {
      if (k === "p") { const f = P.fps[i], p = f.pads[j]; if (sideVis(f) && inPad(x, y, p)) return { fp: i, pad: j, net: p[7] }; }
    }
    for (const [k, i] of G.at(x, y)) {
      if (k === "v") { const v = P.vias[i]; if (Math.hypot(x - v[0], y - v[1]) <= v[2] / 2 + tol / 2) return { net: v[4], via: i }; }
    }
    for (const [k, i] of G.at(x, y)) {
      if (k === "t") { const t = P.tracks[i]; if (cuVis(t[5]) && segDist(x, y, t[0], t[1], t[2], t[3]) <= t[4] / 2 + tol) return { net: t[6], track: i }; }
    }
    for (const [k, i] of G.at(x, y)) {
      if (k === "f") { const f = P.fps[i], b = f.box, a = (b[2] - b[0]) * (b[3] - b[1]); if (sideVis(f) && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && a < area) { best = { fp: i }; area = a; } }
    }
    return best || planeAt(x, y);
  }
  // A plane (a poured zone) under the point, topmost copper first: its fill, so a gap in the pour isn't the plane.
  function planeAt(x, y) {
    let best = null;
    for (const z of P.zones) for (const [l, pts] of z.fill || []) if (z.net && cuVis(l) && (!best || l < best.layer) && inPoly(x, y, pts)) best = { net: z.net, layer: l };
    return best;
  }
  // overlay groups, bottom to top
  const gHoles = s("g", { class: "cad-holes" }), gNet = s("g", { class: "cad-net" }), gSel = s("g", { class: "cad-sel" }), gMark = s("g", { class: "cad-mark" }), gBox = s("g", { class: "cad-box" });
  for (const f of P.fps) for (const p of f.pads) if (p[8] > 0) gHoles.append(s("circle", { cx: p[1], cy: p[2], r: p[8] / 2 }));
  for (const v of P.vias) gHoles.append(s("circle", { cx: v[0], cy: v[1], r: v[3] / 2 }));
  gHoles.setAttribute("fill", BOARD_BG);
  const sel = { fp: -1, net: 0, box: null };
  const card = h("div", { class: "cad-card", hidden: true });
  const markBar = h("div", { class: "cad-markbar", hidden: true });
  const c = canvas(P.box, {
    bg: BOARD_BG, layers,
    onClick: (pt, e) => { const r = hit(pt, c); if (!r) return clear(); if (r.fp != null) pick(r.fp, r.pad); else netOn(r.net, true); },
    onHover: (pt) => {
      if (!pt) { c.hud.textContent = ""; return; }
      const r = hit(pt, c); c.el.style.cursor = r ? "pointer" : "";
      c.hud.textContent = !r ? "" : r.fp != null ? [P.fps[r.fp].ref, P.fps[r.fp].val, r.pad != null ? tr(`pad ${P.fps[r.fp].pads[r.pad][0]}`) + (P.nets[r.net] ? " · " + P.nets[r.net] : "") : ""].filter(Boolean).join(" · ") : (P.nets[r.net] || tr("no net"));
    },
    onBox: b => region(b),
    onRedraw: () => {},
  });
  c.ov.append(gHoles, gNet, gSel, gMark, gBox);
  c.el.append(markBar, card);

  // A net through the board: its tracks, vias and pads in white over the dimmed board.
  function drawNet(g, net, color) {
    g.replaceChildren(); if (!net) return;
    const grp = s("g", { stroke: color, fill: color, "stroke-linecap": "round", opacity: ".85" });
    for (const t of P.tracks) if (t[6] === net && cuVis(t[5])) grp.append(s("line", { x1: t[0], y1: t[1], x2: t[2], y2: t[3], "stroke-width": t[4] }));
    for (const v of P.vias) if (v[4] === net) grp.append(s("circle", { cx: v[0], cy: v[1], r: v[2] / 2, stroke: "none" }));
    for (const f of P.fps) for (const p of f.pads) if (p[7] === net) grp.append(padShape(p, { stroke: "none" }));
    for (const z of P.zones) if (z.net === net) for (const [l, pts] of z.fill || []) if (cuVis(l)) grp.prepend(s("polygon", { points: pts.map(p => p.join(",")).join(" "), "fill-opacity": ".35", stroke: "none" }));
    g.append(grp);
  }
  function netOn(net, withCard) {
    sel.net = net || 0; sel.fp = -1; gSel.replaceChildren(); drawNet(gNet, sel.net, HI);
    root.toggleAttribute("data-net", !!sel.net); flag();
    if (withCard && sel.net) netCard(sel.net); else if (!sel.net) card.hidden = true;
  }
  function pick(i, pad) {
    const f = P.fps[i]; sel.fp = i; sel.net = pad != null ? f.pads[pad][7] : 0;
    drawNet(gNet, sel.net, HI); root.toggleAttribute("data-net", !!sel.net);
    gSel.replaceChildren(s("rect", { x: f.box[0], y: f.box[1], width: f.box[2] - f.box[0], height: f.box[3] - f.box[1], class: "cad-selbox", "vector-effect": "non-scaling-stroke" }));
    partCard(f, pad); flag();
  }
  function clear() { sel.fp = -1; sel.net = 0; sel.box = null; gSel.replaceChildren(); gNet.replaceChildren(); gBox.replaceChildren(); card.hidden = true; root.removeAttribute("data-net"); flag(); }
  const flag = () => root.toggleAttribute("data-sel", sel.fp >= 0 || !!sel.net || !!sel.box || !markBar.hidden);
  const fpNets = f => { const m = new Map(); for (const p of f.pads) if (p[7] && P.nets[p[7]]) (m.get(P.nets[p[7]]) || m.set(P.nets[p[7]], []).get(P.nets[p[7]])).push(p[0]); return m; };
  function partCard(f, pad) {
    const nets = fpNets(f), rows = [["Footprint", shortFp(f.fp)], ["Side", f.side === "B" ? "Bottom" : "Top"], ...Object.entries(f.props).filter(([k]) => k !== "Datasheet"), f.dnp ? ["Fitted", "No (DNP)"] : null].filter(Boolean);
    const ds = f.props.Datasheet && /^https?:\/\//.test(f.props.Datasheet) ? f.props.Datasheet : null;
    const netList = h("ul", { class: "cad-nets" }, [...nets].slice(0, 24).map(([n, pins]) => {
      const b = h("button", { type: "button", class: "cad-link", "aria-pressed": String(P.nets[sel.net] === n) }, n);
      b.addEventListener("click", () => { const id = P.nets.indexOf(n); sel.net = id; drawNet(gNet, id, HI); root.setAttribute("data-net", ""); flag(); netList.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); });
      return h("li", null, b, h("span", { class: "meta" }, " ", pins.length > 4 ? pins.length + " pads" : "pad " + pins.join(", ")));
    }), nets.size > 24 ? h("li", { class: "meta" }, `and ${nets.size - 24} more`) : null);
    fillCard(h("h3", null, f.ref, " ", h("span", { class: "cad-val" }, f.val)),
      h("dl", null, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])),
      ds ? h("a", { class: "cad-link", href: ds, target: "_blank", rel: "noopener noreferrer" }, "Datasheet") : null,
      nets.size ? [h("h4", null, "Nets"), netList] : null,
      askBtn(() => `${f.ref} (${[f.val, shortFp(f.fp), f.side === "B" ? "bottom" : "top"].filter(Boolean).join(", ")})${pad != null ? ` pad ${f.pads[pad][0]}${P.nets[f.pads[pad][7]] ? " on " + P.nets[f.pads[pad][7]] : ""}` : ""} on ${path}`));
  }
  function netCard(net) {
    const name = P.nets[net], parts = new Map(); let len = 0, n = 0;
    for (const t of P.tracks) if (t[6] === net) { len += Math.hypot(t[2] - t[0], t[3] - t[1]); n++; }
    for (const f of P.fps) for (const p of f.pads) if (p[7] === net) (parts.get(f.ref) || parts.set(f.ref, []).get(f.ref)).push(p[0]);
    const vias = P.vias.filter(v => v[4] === net).length;
    fillCard(h("h3", null, name || "No net"),
      h("dl", null, h("dt", null, "Pads"), h("dd", null, String([...parts.values()].reduce((a, b) => a + b.length, 0))), h("dt", null, "Tracks"), h("dd", null, `${n} · ${len.toFixed(1)} mm`), h("dt", null, "Vias"), h("dd", null, String(vias))),
      parts.size ? [h("h4", null, "Parts"), h("p", { class: "cad-refs" }, [...parts.keys()].slice(0, 60).map((r, i) => { const b = h("button", { type: "button", class: "cad-link" }, r); b.addEventListener("click", () => { const k = P.fps.findIndex(f => f.ref === r); if (k >= 0) { pick(k); c.flyBox(P.fps[k].box); } }); return [i ? ", " : "", b]; }), parts.size > 60 ? ` and ${parts.size - 60} more` : "")] : null,
      askBtn(() => `net ${name} (${parts.size} parts: ${[...parts.keys()].slice(0, 12).join(", ")}${parts.size > 12 ? "…" : ""}) on ${path}`));
  }
  function region(b) {
    sel.box = b; sel.fp = -1; gSel.replaceChildren(); gNet.replaceChildren(); root.removeAttribute("data-net");
    gBox.replaceChildren(s("rect", { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], class: "cad-region", "vector-effect": "non-scaling-stroke" }));
    const inside = P.fps.filter(f => sideVis(f) && f.at[0] >= b[0] && f.at[0] <= b[2] && f.at[1] >= b[1] && f.at[1] <= b[3]).map(f => f.ref);
    const nets = new Set(); for (const t of P.tracks) if (cuVis(t[5]) && ((t[0] >= b[0] && t[0] <= b[2] && t[1] >= b[1] && t[1] <= b[3]) || (t[2] >= b[0] && t[2] <= b[2] && t[3] >= b[1] && t[3] <= b[3])) && P.nets[t[6]]) nets.add(P.nets[t[6]]);
    const where = `${b[0].toFixed(1)}, ${b[1].toFixed(1)} to ${b[2].toFixed(1)}, ${b[3].toFixed(1)} mm`;
    fillCard(h("h3", null, "Region"), h("p", { class: "meta" }, where),
      inside.length ? [h("h4", null, `${inside.length} part${inside.length === 1 ? "" : "s"}`), h("p", { class: "cad-refs" }, inside.slice(0, 40).join(", "), inside.length > 40 ? "…" : "")] : null,
      nets.size ? [h("h4", null, "Nets"), h("p", { class: "cad-refs" }, [...nets].slice(0, 20).join(", "), nets.size > 20 ? "…" : "")] : null,
      askBtn(() => `the region ${where} on ${path}${inside.length ? " (" + inside.slice(0, 20).join(", ") + (inside.length > 20 ? "…" : "") + ")" : ""}`));
    flag();
  }
  function fillCard(...kids) {
    const x = btn("Close", "close", () => { card.hidden = true; clear(); });
    card.replaceChildren(x, ...kids.flat().filter(Boolean)); card.hidden = false;
  }
  const askBtn = text => askButton(it, () => text(), "board");

  // An agent's marks (#mark=U3,R5&net=GND): amber, until dismissed.
  function marks() {
    const m = st.marks; gMark.replaceChildren(); if (!m) { markBar.hidden = true; flag(); return; }
    const found = m.refs.map(r => P.fps.find(f => f.ref === r)).filter(Boolean), net = m.net ? P.nets.indexOf(m.net) : -1;
    for (const f of found) gMark.append(s("rect", { x: f.box[0] - .3, y: f.box[1] - .3, width: f.box[2] - f.box[0] + .6, height: f.box[3] - f.box[1] + .6, class: "cad-markbox", "vector-effect": "non-scaling-stroke" }));
    if (net > 0) { const g = s("g"); drawNet(g, net, MARK); gMark.append(g); }
    if (!found.length && net <= 0) { markBar.hidden = true; flag(); return; }
    const x = btn("Dismiss", "close", () => { st.marks = null; marks(); });
    markBar.replaceChildren(h("span", null, "Marked: ", [...found.map(f => f.ref), net > 0 ? "net " + m.net : null].filter(Boolean).join(", ")), x);
    markBar.hidden = false; flag();
    const bb = found.length ? [Math.min(...found.map(f => f.box[0])), Math.min(...found.map(f => f.box[1])), Math.max(...found.map(f => f.box[2])), Math.max(...found.map(f => f.box[3]))] : null;
    if (bb) requestAnimationFrame(() => requestAnimationFrame(() => c.flyBox(bb)));
  }

  // The layer list: KiCad's layers with an eye each, folded to a strip until opened.
  const list = h("div", { class: "cad-layers", hidden: true });
  const rowsL = [...layers].sort((a, b) => rank(b.id) - rank(a.id)).map(L => {
    const b = h("button", { type: "button", class: "cad-lrow", "aria-pressed": String(!L.el.hidden) }, h("i", { style: `background:${COL[L.id] || "#9AA"}` }), L.name.replace(/^User\./, ""));
    b.addEventListener("click", () => { L.el.hidden = !L.el.hidden; b.setAttribute("aria-pressed", String(!L.el.hidden)); if (sel.net) drawNet(gNet, sel.net, HI); });
    return b;
  });
  list.append(h("h4", null, "Layers"), ...rowsL);
  const layersBtn = btn("Layers", "layers", () => { list.hidden = !list.hidden; layersBtn.setAttribute("aria-pressed", String(!list.hidden)); }, { "aria-pressed": "false" });
  const boxBtn = btn("Mark a region (or Shift-drag)", "marquee", () => { c.boxMode = !c.boxMode; boxBtn.setAttribute("aria-pressed", String(c.boxMode)); }, { "aria-pressed": "false" });
  const fitBtn = btn("Fit (F)", "fit", () => c.fit());
  const node = h("div", { class: "cad-split" }, list, c.el);
  if (st.marks) marks();
  return {
    node, tools: [boxBtn, layersBtn, fitBtn],
    key: e => { if (e.key === "Escape" && root.hasAttribute("data-sel")) { e.preventDefault(); e.stopPropagation(); if (sel.fp >= 0 || sel.net || sel.box || !card.hidden) clear(); else if (!markBar.hidden) { st.marks = null; marks(); } return; } c.key(e); },
    focus: (refs, at) => {   // from BOM or Checks
      if (refs && refs.length) { const fs = refs.map(r => P.fps.findIndex(f => f.ref === r)).filter(i => i >= 0); if (fs.length) { st.marks = { refs, net: "" }; marks(); if (fs.length === 1) pick(fs[0]); } }
      if (at) { gBox.replaceChildren(s("circle", { cx: at[0], cy: at[1], r: c.px(14), class: "cad-ring", "vector-effect": "non-scaling-stroke" })); requestAnimationFrame(() => { c.fly(at[0], at[1], 8); gBox.firstChild && gBox.firstChild.setAttribute("r", c.px(14)); }); sel.box = [at[0], at[1], at[0], at[1]]; flag(); }
    },
  };
}

// ---------- Schematic ----------
function schPane(S, st, { it, path, root }) {
  let cur = 0, c = null, net = "";
  const side = h("nav", { class: "cad-sheets", "aria-label": "Sheets" });
  const wrap = h("div", { class: "cad-split" }, side), card = h("div", { class: "cad-card", hidden: true });
  const gNet = s("g", { class: "cad-snet" }), gSel = s("g", { class: "cad-sel" }), gBox = s("g", { class: "cad-box" });
  let sheetBtns = [];
  if (S.sheets.length > 1) {
    sheetBtns = S.sheets.map((sh, i) => { const b = h("button", { type: "button", class: "cad-lrow", "aria-current": String(i === cur) }, sh.name === "Root" ? (sh.title || "Top") : sh.name); b.addEventListener("click", () => open(i)); return b; });
    side.append(h("h4", null, "Sheets"), ...sheetBtns);
  } else side.hidden = true;
  const sel = { sym: -1, box: null };
  const flag = () => root.toggleAttribute("data-sel", sel.sym >= 0 || !!net || !!sel.box);
  function open(i, then) {
    cur = i; sheetBtns.forEach((b, k) => b.setAttribute("aria-current", String(k === i)));
    const sh = S.sheets[i], url = `url("${API}svg?key=${encodeURIComponent(S.sha)}&f=${encodeURIComponent(sh.file)}")`;
    const L = { el: h("div", { class: "cad-l cad-paper", style: `background-image:${url}` }), mask: false };
    const G = grid(5);
    sh.syms.forEach((y, k) => G.add(y.box, ["s", k]));
    sh.wires.forEach((w, k) => G.add([Math.min(w[0], w[2]) - 1, Math.min(w[1], w[3]) - 1, Math.max(w[0], w[2]) + 1, Math.max(w[1], w[3]) + 1], ["w", k]));
    sh.labels.forEach((l, k) => G.add([l.at[0] - 2, l.at[1] - 2, l.at[0] + 2, l.at[1] + 2], ["l", k]));
    sh.sheets.forEach((x, k) => G.add(x.box, ["h", k]));
    const hit = ([x, y]) => {
      const tol = c.px(5);
      for (const [t, k] of G.at(x, y)) if (t === "w") { const w = sh.wires[k]; if (segDist(x, y, w[0], w[1], w[2], w[3]) <= tol) return { g: w[5] }; }
      for (const [t, k] of G.at(x, y)) if (t === "l") { const l = sh.labels[k]; if (Math.hypot(x - l.at[0], y - l.at[1]) <= Math.max(tol, 1.5)) return { g: l.g }; }
      for (const [t, k] of G.at(x, y)) if (t === "s") { const y0 = sh.syms[k]; for (const p of y0.pins) if (Math.hypot(x - p[2], y - p[3]) <= Math.max(tol, .6)) return { sym: k, pin: p, g: p[6] }; }
      let best = null, area = Infinity;
      for (const [t, k] of G.at(x, y)) if (t === "s") { const b = sh.syms[k].box, a = (b[2] - b[0]) * (b[3] - b[1]); if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && a < area) { best = { sym: k }; area = a; } }
      if (best) return best;
      for (const [t, k] of G.at(x, y)) if (t === "h") { const b = sh.sheets[k].box; if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return { sheet: k }; }
      return null;
    };
    const nameOf = g => sh.gnet[g] || "";
    c = canvas(sh.box, {
      bg: PAPER, layers: [L],
      onClick: pt => {
        const r = hit(pt); if (!r) return clear();
        if (r.sheet != null) { const to = S.sheets.findIndex(x => x.path === sh.sheets[r.sheet].path); if (to >= 0) return open(to); }
        if (r.sym != null && !r.pin && !sh.syms[r.sym].power) return pickSym(r.sym);
        if (r.sym != null && sh.syms[r.sym].power && !r.pin) { const p = sh.syms[r.sym].pins[0]; if (p) return netOn(nameOf(p[6]) || p[7], true); }
        netOn(nameOf(r.g) || (r.pin && r.pin[7]) || "", true, r.g);
      },
      onHover: pt => {
        if (!pt) { c.hud.textContent = ""; return; }
        const r = hit(pt); c.el.style.cursor = r ? "pointer" : "";
        c.hud.textContent = !r ? "" : r.sheet != null ? tr(`Sheet ${sh.sheets[r.sheet].name}`) : r.sym != null && !r.pin ? [sh.syms[r.sym].ref.replace(/^#/, ""), sh.syms[r.sym].val].join(" · ") : (r.pin ? tr(`${sh.syms[r.sym].ref} pin ${r.pin[0]}${r.pin[1] && r.pin[1] !== "~" ? " (" + r.pin[1] + ")" : ""}`) + " · " : "") + (nameOf(r.g) || (r.pin && r.pin[7]) || tr("unnamed net"));
      },
      onBox: b => region(b),
    });
    c.ov.append(gNet, gSel, gBox); c.el.append(card);
    const old = wrap.querySelector(".cad-view"); old ? old.replaceWith(c.el) : wrap.append(c.el);
    gSel.replaceChildren(); gBox.replaceChildren(); sel.sym = -1; sel.box = null;
    if (net) drawNet(net); else { card.hidden = true; gNet.replaceChildren(); }
    flag(); then && then();
  }
  function drawNet(name, g0) {
    const sh = S.sheets[cur]; gNet.replaceChildren(); if (!name && g0 == null) return;
    const gs = new Set(); sh.gnet.forEach((n, g) => { if (name && n === name) gs.add(g); }); if (g0 != null) gs.add(g0);
    const grp = s("g", { stroke: "#00A0FF", fill: "#00A0FF", "stroke-linecap": "round", opacity: ".75" });
    for (const w of sh.wires) if (gs.has(w[5])) grp.append(s("line", { x1: w[0], y1: w[1], x2: w[2], y2: w[3], "stroke-width": .45 }));
    for (const y of sh.syms) for (const p of y.pins) if (gs.has(p[6])) grp.append(s("line", { x1: p[2], y1: p[3], x2: p[4], y2: p[5], "stroke-width": .45 }), s("circle", { cx: p[2], cy: p[3], r: .5, stroke: "none" }));
    for (const l of sh.labels) if (gs.has(l.g)) grp.append(s("circle", { cx: l.at[0], cy: l.at[1], r: .8, stroke: "none" }));
    gNet.append(grp);
    root.toggleAttribute("data-net", true);
  }
  function netOn(name, withCard, g) {
    net = name; sel.sym = -1; gSel.replaceChildren(); drawNet(name, name ? null : g); flag();
    if (!withCard) return;
    const where = S.sheets.map((sh, i) => [i, sh.gnet.filter(n => n === name).length, sh]).filter(([, n]) => n && name);
    const pins = []; for (const sh of S.sheets) for (const y of sh.syms) if (!y.power) for (const p of y.pins) if (p[7] === name || (name && sh.gnet[p[6]] === name)) pins.push(y.ref + "." + p[0]);
    fillCard(h("h3", null, name || "Unnamed net"),
      pins.length ? [h("h4", null, `${pins.length} pin${pins.length === 1 ? "" : "s"}`), h("p", { class: "cad-refs" }, [...new Set(pins)].slice(0, 60).join(", "), pins.length > 60 ? "…" : "")] : null,
      where.length > 1 ? [h("h4", null, "On sheets"), h("p", { class: "cad-refs" }, where.map(([i, , sh], k) => { const b = h("button", { type: "button", class: "cad-link" }, sh.name === "Root" ? (sh.title || "Top") : sh.name); b.addEventListener("click", () => open(i)); return [k ? ", " : "", b]; }))] : null,
      name ? askButton(it, () => `net ${name} (${[...new Set(pins)].slice(0, 12).join(", ")}${pins.length > 12 ? "…" : ""}) in ${path}`, "schematic") : null);
  }
  function pickSym(k) {
    const sh = S.sheets[cur], y = sh.syms[k]; sel.sym = k; net = ""; gNet.replaceChildren(); root.removeAttribute("data-net");
    gSel.replaceChildren(s("rect", { x: y.box[0] - .5, y: y.box[1] - .5, width: y.box[2] - y.box[0] + 1, height: y.box[3] - y.box[1] + 1, class: "cad-selbox", "vector-effect": "non-scaling-stroke" }));
    const pins = y.pins.filter(p => p[7] || sh.gnet[p[6]]);
    const ds = y.props.Datasheet && /^https?:\/\//.test(y.props.Datasheet) ? y.props.Datasheet : null;
    const list = h("ul", { class: "cad-nets" }, pins.slice(0, 30).map(p => { const n = p[7] || sh.gnet[p[6]]; const b = h("button", { type: "button", class: "cad-link" }, n); b.addEventListener("click", () => { net = n; drawNet(n); flag(); }); return h("li", null, h("span", { class: "meta" }, `${p[0]}${p[1] && p[1] !== "~" && p[1] !== p[0] ? " " + p[1] : ""} `), b); }), pins.length > 30 ? h("li", { class: "meta" }, `and ${pins.length - 30} more`) : null);
    fillCard(h("h3", null, y.ref, " ", h("span", { class: "cad-val" }, y.val)),
      h("dl", null, [["Symbol", y.lib], ["Footprint", shortFp(y.fp)], ...Object.entries(y.props).filter(([k2]) => k2 !== "Datasheet"), y.dnp ? ["Fitted", "No (DNP)"] : null].filter(r => r && r[1]).map(([a, b]) => [h("dt", null, a), h("dd", null, b)])),
      ds ? h("a", { class: "cad-link", href: ds, target: "_blank", rel: "noopener noreferrer" }, "Datasheet") : null,
      pins.length ? [h("h4", null, "Pins"), list] : null,
      askButton(it, () => `${y.ref} (${[y.val, y.lib].filter(Boolean).join(", ")}) on sheet ${sh.name === "Root" ? (sh.title || "Top") : sh.name} of ${path}`, "schematic"));
    flag();
  }
  function region(b) {
    const sh = S.sheets[cur]; sel.box = b; gBox.replaceChildren(s("rect", { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], class: "cad-region", "vector-effect": "non-scaling-stroke" }));
    const inside = sh.syms.filter(y => !y.power && y.at[0] >= b[0] && y.at[0] <= b[2] && y.at[1] >= b[1] && y.at[1] <= b[3]).map(y => y.ref);
    const name = sh.name === "Root" ? (sh.title || "Top") : sh.name;
    fillCard(h("h3", null, "Region"), h("p", { class: "meta" }, "Sheet ", name),
      inside.length ? [h("h4", null, `${inside.length} part${inside.length === 1 ? "" : "s"}`), h("p", { class: "cad-refs" }, inside.slice(0, 40).join(", "))] : null,
      askButton(it, () => `the region ${b.map(v => v.toFixed(0)).join(", ")} mm on sheet ${name} of ${path}${inside.length ? " (" + inside.slice(0, 20).join(", ") + ")" : ""}`, "schematic"));
    flag();
  }
  function clear() { net = ""; sel.sym = -1; sel.box = null; gNet.replaceChildren(); gSel.replaceChildren(); gBox.replaceChildren(); card.hidden = true; root.removeAttribute("data-net"); flag(); }
  function fillCard(...kids) { card.replaceChildren(btn("Close", "close", clear), ...kids.flat().filter(Boolean)); card.hidden = false; }
  open(0);
  const boxBtn = btn("Mark a region (or Shift-drag)", "marquee", () => { c.boxMode = !c.boxMode; boxBtn.setAttribute("aria-pressed", String(c.boxMode)); }, { "aria-pressed": "false" });
  const fitBtn = btn("Fit (F)", "fit", () => c.fit());
  return {
    node: wrap, tools: [boxBtn, fitBtn],
    key: e => { if (e.key === "Escape" && root.hasAttribute("data-sel")) { e.preventDefault(); e.stopPropagation(); clear(); return; } c.key(e); },
    focus: (refs, at, sheet) => {
      const i = sheet != null ? sheet : refs && refs.length ? S.sheets.findIndex(sh => sh.syms.some(y => y.ref === refs[0])) : cur;
      open(i >= 0 ? i : cur, () => requestAnimationFrame(() => {
        if (refs && refs.length) { const k = S.sheets[cur].syms.findIndex(y => y.ref === refs[0]); if (k >= 0) { pickSym(k); c.flyBox(S.sheets[cur].syms[k].box); } }
        if (at) { gBox.replaceChildren(s("circle", { cx: at[0], cy: at[1], r: c.px(14), class: "cad-ring", "vector-effect": "non-scaling-stroke" })); c.fly(at[0], at[1], 40); gBox.firstChild.setAttribute("r", c.px(14)); sel.box = [0, 0, 0, 0]; flag(); }
      }));
    },
  };
}

// ---------- Ask about this ----------
function askButton(it, text, where) {
  const th = thread(it); if (!th) return null;
  const b = h("button", { type: "button", class: "btn cad-ask" }, "Ask about this");
  b.addEventListener("click", async () => { const { quoteRef } = await import("../ui/composer.js"); quoteRef(th, { who: it.name, where, text: text() }); });
  return b;
}

// ---------- BOM ----------
async function bomPane(st, { loadPcb, loadSch, go }) {
  let rows;
  if (st.pcbPath) {
    const P = await loadPcb(), m = new Map();
    for (const f of P.fps) {
      if (!f.ref || f.ref.startsWith("#") || /^(H|MH|TP|FID|LOGO|REF\*\*)\d*$/i.test(f.ref) && !f.pads.some(p => p[7])) continue;
      const k = [f.val, f.fp, f.props.LCSC || "", f.props.MPN || "", f.dnp].join("|");
      (m.get(k) || m.set(k, { val: f.val, fp: shortFp(f.fp), part: f.props.MPN || f.props.LCSC || "", dnp: f.dnp, refs: [] }).get(k)).refs.push(f.ref);
    }
    rows = [...m.values()];
  } else {
    const S = await loadSch(), m = new Map();
    for (const sh of S.sheets) for (const y of sh.syms) {
      if (y.power || !y.ref || y.ref.endsWith("?")) continue;
      const k = [y.val, y.fp, y.props.LCSC || "", y.props.MPN || "", y.dnp].join("|");
      const r = m.get(k) || m.set(k, { val: y.val, fp: shortFp(y.fp), part: y.props.MPN || y.props.LCSC || "", dnp: y.dnp, refs: [] }).get(k);
      if (!r.refs.includes(y.ref)) r.refs.push(y.ref);
    }
    rows = [...m.values()];
  }
  const nat = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  rows.forEach(r => r.refs.sort(nat));
  const COLS = [["refs", "Refs", r => r.refs.join(", ")], ["val", "Value", r => r.val], ["fp", "Footprint", r => r.fp], ["part", "Part", r => r.part], ["qty", "Qty", r => r.refs.length]];
  let by = "refs", dir = 1;
  const tbody = h("tbody"), head = h("tr");
  const draw = () => {
    const f = COLS.find(c => c[0] === by)[2];
    rows.sort((a, b) => dir * (by === "qty" ? f(a) - f(b) : nat(by === "refs" ? a.refs[0] : f(a), by === "refs" ? b.refs[0] : f(b))));
    head.replaceChildren(...COLS.map(([k, label]) => { const b = h("button", { type: "button", class: "cad-th" }, label); b.addEventListener("click", () => { dir = by === k ? -dir : 1; by = k; draw(); }); return h("th", { "aria-sort": by === k ? (dir > 0 ? "ascending" : "descending") : null, class: k === "qty" ? "num" : null }, b); }));
    tbody.replaceChildren(...rows.map(r => {
      const tr = h("tr", { tabindex: "0", "data-dnp": r.dnp ? "" : null }, COLS.map(([k, , f]) => h("td", { class: k === "qty" ? "num" : null }, String(f(r) ?? ""))));
      const goTo = async () => { await go(st.pcbPath ? "board" : "sch"); st.panes[st.tab].focus && st.panes[st.tab].focus(r.refs); };
      tr.addEventListener("click", goTo); tr.addEventListener("keydown", e => { if (e.key === "Enter") goTo(); });
      return tr;
    }));
  };
  draw();
  const total = rows.reduce((a, r) => a + (r.dnp ? 0 : r.refs.length), 0);
  return { node: h("div", { class: "cad-sheet" }, h("p", { class: "meta" }, `${rows.length} lines · ${total} parts fitted`), h("table", { class: "cad-bom" }, h("thead", null, head), tbody)) };
}

// ---------- Checks ----------
async function checksPane(st, { signal, go }) {
  const runs = [];
  if (st.pcbPath) runs.push(["Board (DRC)", "board", st.pcbPath]);
  if (st.schPath) runs.push(["Schematic (ERC)", "sch", st.schPath]);
  const out = h("div", { class: "cad-sheet" });
  const results = await Promise.all(runs.map(([, , p]) => getJ(API + "checks?path=" + encodeURIComponent(p), signal).catch(e => ({ error: String(e.message || e) }))));
  runs.forEach(([label, tab], i) => {
    const r = results[i];
    out.append(h("h4", null, label, " ", h("span", { class: "meta" }, r.error ? "" : r.items.length ? `${r.errors} error${r.errors === 1 ? "" : "s"} · ${r.warnings} warning${r.warnings === 1 ? "" : "s"}` : "clean")));
    if (r.error) { out.append(h("p", { class: "meta" }, "KiCad couldn't run it: ", r.error)); return; }
    const ul = h("ul", { class: "cad-checks" });
    for (const v of r.items.slice(0, 400)) {
      const refs = (v.items || []).map(t => (/\b([A-Z]{1,3}\d{1,4})\b/.exec(t) || [])[1]).filter(Boolean);
      const li = h("li", { "data-sev": v.sev, tabindex: v.at ? "0" : null }, h("span", { class: "cad-sev" }, v.sev), " ", v.text || v.type, (v.items || []).length ? h("span", { class: "meta" }, " · ", v.items.join(" · ")) : null);
      if (v.at) {
        const goTo = async () => {
          await go(tab); const p = st.panes[tab]; if (!p || !p.focus) return;
          let sheet = null;
          if (tab === "sch" && st.sch) { const sp = String(v.sheet || "/").replace(/\/$/, ""); sheet = sp ? st.sch.sheets.findIndex(s2 => s2.path.endsWith(sp)) : 0; if (sheet < 0) sheet = 0; }
          p.focus(refs.slice(0, 1), v.at, sheet);
        };
        li.addEventListener("click", goTo); li.addEventListener("keydown", e => { if (e.key === "Enter") goTo(); });
      }
      ul.append(li);
    }
    if (r.items.length > 400) ul.append(h("li", { class: "meta" }, `and ${r.items.length - 400} more`));
    out.append(ul);
  });
  return { node: out };
}
