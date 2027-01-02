// KiCad boards and schematics in the side panel (thread 11281131e5a7). Read only: look, find, point and ask; nothing here edits a file.
// KiCad draws every layer and sheet (kicad-cli, dash.py /api/cad/svg, cached by the files' hash); cad.py reads the file for what
// can be pointed at (parts, pads, nets, tracks, wires, labels). The canvas shows KiCad's own drawing, so it looks like KiCad.
// Tabs: Board · Schematic · BOM · Checks (DRC and ERC, run by kicad-cli). Click a part for its card, a track or wire for its net;
// The box tool marks a region. + Comment (or C) turns on commenting, Shift comments without it. "Ask about this" puts a reference in the chat box. An agent can link a file with
// #mark=U3,R5&net=GND to point at parts and a net; the person dismisses it.
// Pan: drag. Zoom: wheel or pinch, about the pointer. F fits, Esc clears. During a gesture the stage moves by a CSS transform; when
// it stops, the drawings are laid out again at the new size (viewport-sized, so memory stays flat at any zoom).
import { h, s, tr } from "../core/dom.js";
import { S, viewOnly } from "../core/store.js";
import { dayName } from "../core/format.js";
import { icon } from "../ui/icons.js";
import { noteBox, draftOf, placeBox, touch } from "./notebox.js";
import { noteList, stateOf, paintTool, follow, titleOf, pinned, stillPicked } from "./notelist.js";
import { designView, API, getJ } from "./design.js";
import { compareView } from "./compare.js";
import { pickCard, act, link, names, rowsOf, findRoom, findKey } from "./card.js";
import { rulerOn, tool } from "./ruler.js";
import { snap } from "./snap.js";
import { partNo, shopNo } from "./partname.js";
import { padShape, holeShape, padOutline, holeOutline, trackOutline, roundOf } from "./pads.js";

export const COL = { "F.Cu": "#C83434", "B.Cu": "#4D7FC4", "In1.Cu": "#7FC87F", "In2.Cu": "#CE7D2C", "In3.Cu": "#4FCBCB", "In4.Cu": "#DBCF56",
  "F.SilkS": "#F2EDA1", "B.SilkS": "#E8B2A7", "F.Mask": "#D864FF", "B.Mask": "#02FFEE", "Edge.Cuts": "#D0D2CD", "F.CrtYd": "#FF26E2",
  "B.CrtYd": "#26E9FF", "F.Fab": "#AFAFAF", "B.Fab": "#585D84", "Cmts.User": "#5994DC", "Dwgs.User": "#C2C2C2", "F.Paste": "#B4A0A0", "B.Paste": "#00C2C2" };
const ALPHA = { "F.Mask": .4, "B.Mask": .4, "F.Paste": .5, "B.Paste": .5 };
/** How solid a layer is drawn. An inner copper plane covers the whole board, so it is thin, and thinner with many of them: the part names over it stay readable. ids: every layer of the board. */
export const alphaOf = (id, ids, other = 1) => /^In\d+\.Cu$/.test(id) ? (ids.filter(i => /^In\d+\.Cu$/.test(i)).length > 2 ? .2 : .35) : ALPHA[id] || other;
export const rank = id => id === "Edge.Cuts" ? 90 : id === "F.Cu" ? 50 : id === "B.Cu" ? 10 : /^In(\d+)\.Cu$/.test(id) ? 40 - +id.slice(2, -3) / 2
  : id.startsWith("B.") ? { "B.Fab": 1, "B.CrtYd": 2, "B.SilkS": 3, "B.Mask": 4, "B.Paste": 5 }[id] ?? 6
  : id.startsWith("F.") ? { "F.Mask": 55, "F.Paste": 56, "F.SilkS": 60, "F.CrtYd": 62, "F.Fab": 63 }[id] ?? 64 : 70;
export const BOARD_BG = "#001023"; const PAPER = "#F5F4EF", HI = "#FFFFFF", MARK = "#FFB000";
const light = (hex, k = .45) => "#" + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + 255 * k).toString(16).padStart(2, "0")).join("");
const SCH_NET = "#0A84FF", SCH_HALO = "#9CD0FF";
const CAP_Z = 400;   // px per mm at the closest zoom
// A comment on a marked region keeps its corners in the words, so opening it marks the region again.
const nat = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });   // U2 before U10
const regionName = b => `region ${b[0].toFixed(1)}, ${b[1].toFixed(1)} to ${b[2].toFixed(1)}, ${b[3].toFixed(1)} mm`;
// Its outline: a dark line under white dashes, so it shows on copper, on paper and on a dark board.
const outline = b => s("g", { class: "cad-region" }, ...["", "cad-dash"].map(k => s("rect", { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], class: k, "vector-effect": "non-scaling-stroke" })));
const regionOf = t => { const m = /^region (-?[\d.]+), (-?[\d.]+) to (-?[\d.]+), (-?[\d.]+) mm$/.exec(t || ""); return m && m.slice(1).map(Number); };
const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const shortFp = fp => String(fp || "").split(":").pop();
const zoomOf = c => ({ in: () => c.zoomAt(c.W / 2, c.H / 2, 1.5), out: () => c.zoomAt(c.W / 2, c.H / 2, 1 / 1.5), fit: () => c.fit() });
const btn = (label, ic, on, extra = {}) => { const b = h("button", { type: "button", class: "cad-ib", title: label, "aria-label": label, ...extra }, icon(ic)); b.addEventListener("click", on); return b; };

const EVERY = { "3d": 45000, checks: 30000, gerbers: 45000 };  // these take KiCad a while, so a design saved over and over redraws them no more often than this (ms)

/** What a design's comments and ticks are kept under: its board's path, the schematic's when there is no board. */
const notesDoc = st => "path:" + String(st.pcbPath || st.schPath || "").replace(/^\/+/, "");

/** The viewer for one KiCad file: the frame every engineering view has (design.js) with KiCad's tabs in it. */
export const cadView = (it, opts = {}) => designView(it, { ...opts, domain: kicad });
function kicad(F) {
  const { it, st, root, signal, ver } = F, isPcb = /\.kicad_pcb$/i.test(it.name), go = F.go;
  Object.assign(st, { pcb: null, sch: null, pcbPath: isPcb ? F.place.path : null, schPath: isPcb ? null : F.place.path, marks: parseMarks(it.mark) });
  // One version's board or schematic: { data, ver }. The other file of the two is known once the first is in.
  // own: the schematic beside the board, where the newest one is in another copy of the design (designlist.py _stand). A comparison takes it too: its revisions are this copy's.
  const load = (kind, rev = st.rev, last = false, own = st.own) => { const at = F.place.path; return F.load(kind, { path: kind === "pcb" ? st.pcbPath : st.schPath, ...(own && !rev && kind === "sch" ? { own: 1 } : {}) }, rev, last).then(r => { if (at === F.place.path) { if (r.data.sch) st.schPath = r.data.sch; if (r.data.pcb) st.pcbPath = r.data.pcb; } return r; }); };
  const loadPcb = async last => { const r = await load("pcb", st.rev, last === true); st.pcb = r.data; return r; }, loadSch = async () => { const r = await load("sch"); st.sch = r.data; return r; };
  // Whether the drawing from before the last save will do at first. A link to a part waits for the newest, where that part may be new.
  const lastDoes = () => !st.rev && !st.marks && !S.app.guest && !/^\/?files\//.test(st.pcbPath);
  return {
    first: isPcb ? "board" : "sch", by: "KiCad", every: EVERY,
    tabs: () => [["board", "Board"], ["3d", "3D"], ["sch", "Schematic"], ["bom", "Parts"], ["checks", "Checks"], ["gerbers", "Gerbers"]].filter(([k]) => k === "board" || k === "3d" || k === "gerbers" ? st.pcbPath : k === "sch" ? st.schPath : true),
    // Each makes its tab. set(data) puts another version in place; without one the tab is made again (was: the tab as it stands).
    panes: {
      board: async was => { const r = await loadPcb(!was && lastDoes());
        return { ...boardPane(r.data, st, { it, path: st.pcbPath, root, go }), ver: r.ver, load: loadPcb }; },
      sch: async () => { const r = await loadSch(); return { ...schPane(r.data, st, { it, path: st.schPath, root, go, other: () => { st.own = !st.own; F.redo("sch"); } }), ver: r.ver, load: loadSch }; },
      bom: async was => {
        const [r, stock] = await Promise.all([st.pcbPath ? loadPcb() : loadSch(), st.rev ? null : stockOf(st.pcbPath || st.schPath, F.place.ref, signal)]), doc = notesDoc(st), had = was && was.ticks;
        return { ...bomPane(r.data, st, { go, stock, name: it.name, toast: F.toast, was: was && was.kept ? was.kept() : {}, ticks: had && had.doc === doc ? had : tickStore(doc, F.toast) }), ver: r.ver };
      },
      checks: async () => { const v = ver(); return { ...await checksPane(st, { signal, go }), ver: v }; },
      gerbers: async was => (await import("./gerbers.js")).gerberPane(F, was),
      "3d": async was => { const v = ver(), p = await board3dPane(st, { signal, go, was, last: !was && lastDoes() }); return { ...p, ver: p.older ? "s:older" : v }; },
    },
    wait: { board: "Opening in KiCad…", sch: "Opening in KiCad…", bom: "Opening in KiCad…", checks: "Running KiCad's checks…", "3d": "Building the board in 3D…", gerbers: "Reading the Gerbers…" },
    changed: { board: ["board", "3d", "bom", "gerbers"], schematic: ["sch", "bom"] },
    compare: { tabs: ["board", "sch"], make: o => compareView({ canvas, keep, svg: (sha, f) => `${API}svg?key=${encodeURIComponent(sha)}&f=${encodeURIComponent(f)}`, tint: id => COL[id] || "#9AA", bg: BOARD_BG, paper: PAPER,
      load: async (k, rev) => (await load(k === "board" ? "pcb" : "sch", rev, false, true)).data, ...o }) },
    doc: () => notesDoc(st),
    asks: tab => tab === "gerbers" && st.pcbPath && !st.rev ? { fab: st.pcbPath } : {}, heard: s => st.panes.gerbers?.heard?.(s),   // the poll also says when the files beside the board are plotted again
    moved(place) { const pcb = /\.kicad_pcb$/i.test(place.path); st.pcbPath = pcb ? place.path : null; st.schPath = pcb ? null : place.path; st.own = false; },
  };
}

function parseMarks(m) {
  if (!m) return null;
  const q = new URLSearchParams(String(m).replace(/^#/, "").replace(/[.,]+$/, "").replace(/;/g, "&").replace(/\+/g, "%2B"));   // a + is a net's (+12V), not a space; a sentence's full stop isn't part of a ref
  const refs = (q.get("mark") || "").split(",").map(x => x.trim()).filter(Boolean), net = q.get("net") || "";
  return refs.length || net ? { refs, net } : null;
}

// What lies on the canvas (cards, lists, the comment box) keeps its own presses. Without this the canvas captures the
// pointer at pointerdown, and the click goes to the board under a card instead of to the card's button.
const keep = el => { for (const ev of ["pointerdown", "pointermove", "pointerup", "wheel", "dblclick"]) el.addEventListener(ev, e => e.stopPropagation()); };

// ---------- the canvas: pan and zoom over KiCad's drawings ----------
// home: the box F shows first (a sheet's content), before the whole page. onView(laid) is told of each move, laid false while a gesture is
// under way; lead: the canvas whose view this one starts with and keeps when its size changes, so two stay on the same place (compare.js).
function canvas(box, { bg, layers, onClick, onHover, onBox, onRedraw, onView, lead = null, home = null }) {
  let [bx, by, bw, bh] = box;
  const view = h("div", { class: "cad-view", tabindex: "0", style: `background:${bg}` });
  const stage = h("div", { class: "cad-stage" }), ov = s("svg", { class: "cad-ov", xmlns: "http://www.w3.org/2000/svg" });
  const hud = h("div", { class: "cad-hud", "aria-live": "polite" });
  stage.append(...layers.map(L => L.el), ov); view.append(stage, hud);
  const c = { z: 1, tx: 0, ty: 0, zc: 1, txc: 0, tyc: 0, W: 0, H: 0, fz: 1, boxMode: false, aim: false, rule: false, free: false, finger: false, el: view, ov, hud };   // aim: commenting is on, so a click or a drag comments instead of picking or panning; rule: the ruler is, so Shift is its own; free, finger: Shift was held, a finger did it, at the last press or move
  let timer = 0, hush = false;
  // Laid out: the stage covers the view and half again on each side; each drawing is placed by its mask or background.
  function commit(led) {   // led: the other canvas asked for it
    c.zc = c.z; c.txc = c.tx; c.tyc = c.ty;
    const W = c.W, H = c.H, ox = c.tx + W / 2, oy = c.ty + H / 2;
    Object.assign(stage.style, { left: -W / 2 + "px", top: -H / 2 + "px", width: 2 * W + "px", height: 2 * H + "px", transform: "none", transformOrigin: `${W / 2}px ${H / 2}px` });
    for (const L of layers) {
      const at = L.at || [[bx, by, bw, bh]], size = at.map(b => `${b[2] * c.z}px ${b[3] * c.z}px`).join(), pos = at.map(b => `${ox + (b[0] - bx) * c.z}px ${oy + (b[1] - by) * c.z}px`).join();   // at: where each of its drawings lies (compare.js), else over the whole box
      if (L.mask) Object.assign((L.in || L.el).style, { maskSize: size, webkitMaskSize: size, maskPosition: pos, webkitMaskPosition: pos });
      else Object.assign(L.el.style, { backgroundSize: size, backgroundPosition: pos });
    }
    ov.setAttribute("viewBox", `${bx + (-W / 2 - c.tx) / c.z} ${by + (-H / 2 - c.ty) / c.z} ${2 * W / c.z} ${2 * H / c.z}`);
    onRedraw && onRedraw(c); if (onView && !led && !hush) onView(true);
  }
  // During a gesture only the stage's transform changes. Its origin is the view's top-left (stage x = W/2), so a point laid out
  // at view x p lands at p*k + dx: with p = txc + (mm-bx)*zc and dx = tx - txc*k that is tx + (mm-bx)*z, where it should be.
  const move = led => {
    const k = c.z / c.zc;
    stage.style.transform = `translate(${c.tx - c.txc * k}px,${c.ty - c.tyc * k}px) scale(${k})`;
    clearTimeout(timer); timer = setTimeout(() => commit(led), 140); if (onView && !led) onView(false);
  };
  /** Where it looks: its zoom and the mm at its middle. follow() brings another canvas there; quiet(f) does f without telling the other one. */
  c.eye = () => [c.z, bx + (c.W / 2 - c.tx) / c.z, by + (c.H / 2 - c.ty) / c.z];
  c.follow = ([z, x, y], laid) => { if (!c.W) return; c.z = z; c.tx = c.W / 2 - (x - bx) * z; c.ty = c.H / 2 - (y - by) * z; if (laid) { clearTimeout(timer); commit(true); } else move(true); };
  c.quiet = f => { hush = true; try { f(); } finally { hush = false; } };
  c.toMM = (cx, cy) => { const r = view.getBoundingClientRect(); return [bx + (cx - r.left - c.tx) / c.z, by + (cy - r.top - c.ty) / c.z]; };
  c.toPx = (x, y) => [c.tx + (x - bx) * c.z, c.ty + (y - by) * c.z];
  c.px = n => n / c.z;   // n screen px in mm
  const clampZ = z => Math.max(c.fz * .5, Math.min(CAP_Z, z));
  c.zoomAt = (px, py, f) => { const z = clampZ(c.z * f), k = z / c.z; c.tx = px - (px - c.tx) * k; c.ty = py - (py - c.ty) * k; c.z = z; move(); };
  let at = null, all = false;   // at: where the last fit left the view, all: it showed the whole page
  const still = () => !!at && at[0] === c.z && at[1] === c.tx && at[2] === c.ty;   // nobody has moved since
  const above = () => { const d = view.closest(".cad-body")?.querySelector(":scope>.dgn-dock"); return c.H - (d && d.offsetHeight ? d.offsetHeight + 14 : 0); };   // the height over the bar of tools at the foot
  const whole = () => Math.min(c.W / bw, above() / bh) * .94;   // the zoom that shows all of it
  c.fit = (page = !!home && still() && !all) => {   // F again on a sheet shows the whole page
    if (!c.W || !c.H) return;
    const H = above(); c.fz = whole(); let b = !page && home && home(); const z = b && Math.min(c.fz * 6, Math.min(c.W / (b[2] - b[0] || 1), H / (b[3] - b[1] || 1)) * .92);
    if (b && z < c.fz * 1.25) b = null;   // hardly bigger than the whole page: the page then, or its edge and title block are cut off for nothing (123108332a04)
    if (b) { c.z = z; c.tx = c.W / 2 - ((b[0] + b[2]) / 2 - bx) * c.z; c.ty = H / 2 - ((b[1] + b[3]) / 2 - by) * c.z; }
    else { c.z = c.fz; c.tx = (c.W - bw * c.z) / 2; c.ty = (H - bh * c.z) / 2; }
    at = [c.z, c.tx, c.ty]; all = !b; commit();
  };
  // Another version of the drawing, or another sheet, in the same canvas. ready() loads its layers out of sight; swap() then changes
  // over in one frame: every millimetre stays where it was on screen, and a view that still shows the fit is fitted to the new one.
  const rest = ms => new Promise(r => setTimeout(r, ms));
  /** The drawings of these layers, loaded, so that showing them doesn't flash an empty board. */
  c.load = ls => Promise.race([Promise.all(ls.flatMap(L => L.srcs || [L.src]).map(src => new Promise(r => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = i.onerror = r; i.src = src; }))), rest(10000)]);
  c.ready = async ls => {
    for (const L of ls) L.el.classList.add("cad-next");
    stage.prepend(...ls.map(L => L.el));
    await c.load(ls.filter(L => !L.el.hidden));
    await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), rest(120)]);
  };
  c.swap = (box2, ls, keep = true) => {
    const fit = keep && still(), dx = (box2[0] - bx) * c.z, dy = (box2[1] - by) * c.z;
    for (const L of layers) if (!ls.includes(L)) L.el.remove();
    for (const L of ls) L.el.classList.remove("cad-next");
    ov.before(...ls.map(L => L.el)); layers = ls; [bx, by, bw, bh] = box2;
    c.tx += dx; c.ty += dy; if (g && !g.pinch) { g.tx += dx; g.ty += dy; }   // a drag under way goes on from here
    if (c.W) c.fz = whole();
    if (fit) c.fit(all); else if (keep || !c.W) commit(); else c.fit(false);
  };
  // What lies over the drawing: the open drawer, the card and the revision bar, each [left, top, right, foot] in view px with a margin.
  const LIDS = ".dgn-room,.m3d-side,.cad-card,.rv", lids = q => { const v = view.getBoundingClientRect(), up = view.closest(".cad-body") || view;
    return [...up.querySelectorAll(q)].filter(e => e.offsetWidth && getComputedStyle(e).position === "absolute").map(e => { const r = e.getBoundingClientRect(); return [r.left - v.left - 12, r.top - v.top - 12, r.right - v.left + 12, r.bottom - v.top + 12]; }); };
  const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1], size = r => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
  /** The largest part of the view with nothing over it, in px: what a place that is looked up is brought into. */
  const free = (q = LIDS) => {
    let f = [0, 0, c.W, above()];
    for (const l of lids(q)) { if (!meets(l, f)) continue; const cut = [[l[2], f[1], f[2], f[3]], [f[0], f[1], l[0], f[3]], [f[0], l[3], f[2], f[3]], [f[0], f[1], f[2], l[1]]].sort((a, b) => size(b) - size(a))[0]; if (size(cut) > c.W * c.H * .08) f = cut; }
    return f;
  };
  const onPx = b => [...c.toPx(b[0], b[1]), ...c.toPx(b[2], b[3])];
  let pending = null;   // a place asked for before the view had a size: shown instead of the first fit
  const place = (x, y, z, f = free()) => { c.z = z; c.tx = (f[0] + f[2]) / 2 - (x - bx) * z; c.ty = (f[1] + f[3]) / 2 - (y - by) * z; commit(); };
  c.fly = (x, y, span = 12) => {   // center (x, y) with about span mm across
    if (!c.W) { pending = () => c.fly(x, y, span); return; }
    const f = free(); place(x, y, clampZ(Math.min(f[2] - f[0], f[3] - f[1]) / Math.max(span, 1)), f);
  };
  /** Fits a box into the free part of the view. */
  c.flyBox = b => { if (!c.W) { pending = () => c.flyBox(b); return; } const f = free(); place(...mid(b), clampZ(Math.min((f[2] - f[0]) / (b[2] - b[0] || 1), (f[3] - f[1]) / (b[3] - b[1] || 1)) * .7), f); };
  // The drawing slides over by dx, dy. aside: how far it has been moved for a card, and where that left it.
  let aside = null;
  function glide(dx, dy) {
    if (!dx && !dy) return; const near = aside && aside.z === c.z && Math.hypot(aside.tx - c.tx, aside.ty - c.ty) < 1 ? aside : { dx: 0, dy: 0 };
    aside = { dx: near.dx + dx, dy: near.dy + dy, z: c.z, tx: c.tx + dx, ty: c.ty + dy };
    if (matchMedia("(prefers-reduced-motion:reduce)").matches) { c.tx += dx; c.ty += dy; return commit(); }
    const t0 = performance.now(), from = [c.tx, c.ty], z = c.z; let last = from;
    requestAnimationFrame(function step(t) { if (c.z !== z || c.tx !== last[0] || c.ty !== last[1]) return;   // somebody moved it meanwhile
      const k = Math.min(1, Math.max(0, (t - t0) / 180)), e = 1 - (1 - k) ** 3; c.tx = from[0] + dx * e; c.ty = from[1] + dy * e; last = [c.tx, c.ty]; move(); if (k < 1) requestAnimationFrame(step); });
  }
  /** What was just pressed, clear of what lies over the drawing: it slides over by as little as that takes. pt: where the press was,
   *  which is what stays in sight when the thing itself is larger than the room. */
  c.clear = (b, pt = null) => {
    if (!c.W) return; const f = free(); let r = onPx(b);
    if (pt && (r[2] - r[0] > f[2] - f[0] - 32 || r[3] - r[1] > f[3] - f[1] - 32)) r = onPx([...pt, ...pt]);
    if (!lids(LIDS).some(l => meets(l, r)) && r[3] <= above()) return;
    const by1 = (a, z, lo, hi) => z - a > hi - lo - 32 ? (lo + hi - a - z) / 2 : z > hi - 16 ? hi - 16 - z : a < lo + 16 ? lo + 16 - a : 0; glide(by1(r[0], r[2], f[0], f[2]), by1(r[1], r[3], f[1], f[3]));
  };
  /** The card is shut: back to where the drawing was, unless it has been moved since. */
  c.back = () => { const a = aside; if (!a || a.z !== c.z || Math.hypot(a.tx - c.tx, a.ty - c.ty) > 1) return; glide(-a.dx, -a.dy); aside = null; };
  /** Something looked up by its name. In sight and large enough to read, the drawing stays where it is; else it is brought to the middle of
   *  the free part, no closer than leaves mm of the drawing round it. */
  c.near = (b, mm = 12) => {
    if (!c.W) { pending = () => c.near(b, mm); return; }
    const f = free(), w = f[2] - f[0], k = f[3] - f[1], r = onPx(b), rw = r[2] - r[0], rk = r[3] - r[1], ok = Math.max(rw, rk) >= 40 && rw < w * .9 && rk < k * .9;
    if (ok && r[0] >= f[0] && r[1] >= f[1] && r[2] <= f[2] && r[3] <= f[3]) return;
    place(...mid(b), ok ? c.z : clampZ(Math.min(w / Math.max((b[2] - b[0]) * 1.4, mm), k / Math.max((b[3] - b[1]) * 1.4, mm))), f);
  };
  // Bring a box into the strip from view y a to b, zooming out only when it is taller than the strip.
  c.showIn = (m, a, b) => {
    const z = clampZ(Math.min(c.z, (b - a) / (m[3] - m[1] || 1e-6))); c.tx += (c.W / 2 - c.tx) * (1 - z / c.z); c.z = z;
    c.ty = (a + b) / 2 - ((m[1] + m[3]) / 2 - by) * z; commit();
  };
  let fitted = false;
  new ResizeObserver(() => {
    const r = view.getBoundingClientRect(); if (!r.width || !r.height) return;
    const was = c.W; c.W = r.width; c.H = r.height;
    if (lead) { fitted = true; c.fz = whole(); return c.follow(lead.eye(), true); }
    if (!fitted) { fitted = true; if (pending) { const go = pending; pending = null; go(); } else c.fit(false); } else if (still()) c.fit(all); else { if (was) { c.tx += (c.W - was) / 2; } c.fz = whole(); commit(); }
  }).observe(view);

  // Wheel and trackpad: zoom about the pointer; a trackpad's two-finger scroll pans.
  view.addEventListener("wheel", e => {
    e.preventDefault();
    const r = view.getBoundingClientRect(), d = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * .5 && e.deltaMode === 0 && Math.abs(e.deltaX) > 0) { c.tx -= e.deltaX; c.ty -= e.deltaY; move(); return; }
    c.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * d * (e.ctrlKey ? .01 : .0018)));
  }, { passive: false });
  // Pointers: one drags (or boxes: to comment with Shift or while commenting is on, to mark a region with the box tool), two pinch;
  // a press that doesn't move is a click. The middle button pans in every mode.
  const pts = new Map(); let g = null, rect = null;
  const noBox = () => { if (rect) rect.remove(); rect = null; };
  view.addEventListener("mousedown", e => { if (e.button === 1) e.preventDefault(); });   // no autoscroll under a middle-button pan
  const hand = e => { c.free = e.shiftKey; c.finger = e.pointerType === "touch"; };
  view.addEventListener("pointerdown", e => {
    if (e.button !== 0 && e.button !== 1 && e.pointerType === "mouse") return; hand(e);
    view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = view.getBoundingClientRect();
    if (pts.size === 2) { noBox(); const [a, b] = [...pts.values()]; g = { pinch: true, d: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2 - r.left, my: (a[1] + b[1]) / 2 - r.top }; return; }
    const pan = e.button === 1, note = !pan && !c.rule && (e.shiftKey || c.aim);
    g = { x: e.clientX, y: e.clientY, tx: c.tx, ty: c.ty, moved: false, pan, note, box: !pan && (note || c.boxMode) && onBox, at: c.toMM(e.clientX, e.clientY) };
  });
  view.addEventListener("pointermove", e => {
    hand(e); view.classList.toggle("cad-shift", e.shiftKey && !c.rule);   // the cursor says a click would comment
    if (!pts.has(e.pointerId)) { if (e.pointerType === "mouse" && onHover) onHover(c.toMM(e.clientX, e.clientY), e); return; }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (!g) return;
    const r = view.getBoundingClientRect();
    if (g.pinch && pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top;
      c.tx += mx - g.mx; c.ty += my - g.my; c.zoomAt(mx, my, d / (g.d || d)); g.d = d; g.mx = mx; g.my = my; return;
    }
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < (g.note ? 14 : e.pointerType === "touch" ? 10 : 5)) return;
    g.moved = true;
    if (g.box) {
      const b = c.toMM(e.clientX, e.clientY);
      rect?.remove(); rect = outline([Math.min(g.at[0], b[0]), Math.min(g.at[1], b[1]), Math.max(g.at[0], b[0]), Math.max(g.at[1], b[1])]); ov.append(rect);
      return;
    }
    view.dataset.drag = ""; c.tx = g.tx + e.clientX - g.x; c.ty = g.ty + e.clientY - g.y; move();
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId); delete view.dataset.drag;
    if (g && g.pinch) { if (!pts.size) g = null; return; }
    if (e.type !== "pointerup") noBox();
    else if (g && !g.moved) { if (onClick && !g.pan) onClick(c.toMM(e.clientX, e.clientY), g.note); }
    else if (g && g.box && rect) { const b = c.toMM(e.clientX, e.clientY); noBox(); onBox([Math.min(g.at[0], b[0]), Math.min(g.at[1], b[1]), Math.max(g.at[0], b[0]), Math.max(g.at[1], b[1])], g.note); }
    g = null;
  };
  view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
  view.addEventListener("pointerleave", () => onHover && onHover(null));
  view.addEventListener("dblclick", e => { if (c.aim || c.rule || e.shiftKey) return; const r = view.getBoundingClientRect(); c.zoomAt(e.clientX - r.left, e.clientY - r.top, 2); });
  c.key = e => {
    if (e.key === "f" || e.key === "F" || e.key === "Home") { c.fit(); e.preventDefault(); return true; }
    if (e.key === "+" || e.key === "=") { c.zoomAt(c.W / 2, c.H / 2, 1.5); return true; }
    if (e.key === "-" || e.key === "_") { c.zoomAt(c.W / 2, c.H / 2, 1 / 1.5); return true; }
    return false;
  };
  return c;
}

// The part of the same name in another version; of several (the units of one symbol), the one closest to where it was.
const nearest = (list, was) => { let k = -1, d = Infinity; list.forEach((x, i) => { if (x.ref !== was.ref) return; const q = Math.hypot(x.at[0] - was.at[0], x.at[1] - was.at[1]); if (q < d) { d = q; k = i; } }); return k; };

// A grid over the board, so a click finds what's under it without looking at everything.
function grid(cell = 2) {
  const m = new Map(), key = (i, j) => i * 100003 + j;
  return {
    add(b, v) { for (let i = Math.floor(b[0] / cell); i <= Math.floor(b[2] / cell); i++) for (let j = Math.floor(b[1] / cell); j <= Math.floor(b[3] / cell); j++) { const k = key(i, j); (m.get(k) || m.set(k, []).get(k)).push(v); } },
    at(x, y) { return m.get(key(Math.floor(x / cell), Math.floor(y / cell))) || []; },
    /** All of it within r of the point, each once. */
    near(x, y, r) { const all = new Set(); for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++) for (const v of m.get(key(i, j)) || []) all.add(v); return all; },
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
const mm = v => +v.toFixed(3) + " mm";

// ---------- Board ----------
function boardPane(P, st, { it, path, root, go }) {   // P: the version shown; set() puts another one in its place
  const eye = new Map();   // layer id -> shown or not, as chosen here; it holds from one version to the next
  const drawLayers = X => [...X.layers_drawn].sort((a, b) => rank(a.id) - rank(b.id)).map(L => {
    const src = `${API}svg?key=${encodeURIComponent(X.sha)}&f=${encodeURIComponent(L.file)}`, url = `url("${src}")`;
    const el = h("div", { class: "cad-l", "data-id": L.id, style: `background:${COL[L.id] || "#9AA"};opacity:${alphaOf(L.id, X.layers_drawn.map(l => l.id))};mask-image:${url};-webkit-mask-image:${url}` });
    el.hidden = !(eye.has(L.id) ? eye.get(L.id) : L.on); return { ...L, el, src, mask: true };
  });
  let layers = drawLayers(P), lname, G, pours;   // pours: each piece of poured copper with the box it lies in
  const vis = id => !!layers.find(L => L.id === id && !L.el.hidden);
  const cuVis = i => vis(lname[i]);
  // what can be pointed at
  function index() {
    lname = P.layers.map(l => l.id); G = grid(2);
    P.fps.forEach((f, i) => { G.add(f.box, ["f", i]); f.pads.forEach((p, j) => { const a = (p[5] || 0) * Math.PI / 180, s = Math.abs(Math.sin(a)), k = Math.abs(Math.cos(a)), w = (p[3] * k + p[4] * s) / 2, t = (p[3] * s + p[4] * k) / 2; G.add([p[1] - w, p[2] - t, p[1] + w, p[2] + t], ["p", i, j]); }); });
    P.tracks.forEach((t, i) => G.add([Math.min(t[0], t[2]) - t[4], Math.min(t[1], t[3]) - t[4], Math.max(t[0], t[2]) + t[4], Math.max(t[1], t[3]) + t[4]], ["t", i]));
    P.vias.forEach((v, i) => G.add([v[0] - v[2] / 2, v[1] - v[2] / 2, v[0] + v[2] / 2, v[1] + v[2] / 2], ["v", i]));
    pours = P.zones.flatMap(z => (z.fill || []).map(([l, pts]) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return { l, poly: pts, box: b }; }));
  }
  index();
  const sideVis = f => vis(f.side === "B" ? "B.Cu" : "F.Cu") || vis(f.side === "B" ? "B.SilkS" : "F.SilkS") || vis(f.side === "B" ? "B.Fab" : "F.Fab");
  function hit([x, y], c) {
    const tol = c.px(4); let best = null, area = Infinity;
    for (const [k, i, j] of G.at(x, y)) {
      if (k === "p") { const f = P.fps[i], p = f.pads[j]; if (sideVis(f) && inPad(x, y, p)) return { fp: i, pad: j, net: p[7] }; }
    }
    for (const [k, i] of G.at(x, y)) {
      if (k === "f") { const f = P.fps[i], b = f.box, a = (b[2] - b[0]) * (b[3] - b[1]); if (sideVis(f) && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && a < area) { best = { fp: i }; area = a; } }
    }
    // In a part, only a press on the copper itself is about a track or a via; a part too small on the screen to press beside them, or one being commented on, comes first.
    if (best && (c.aim || Math.sqrt(area) * c.z < 28)) return best;
    if (!best && touch()) {   // a finger lands beside what is smaller than itself: the nearest small part counts
      let near = c.px(12);
      P.fps.forEach((f, i) => { const b = f.box, d = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])); if (d < near && sideVis(f) && Math.sqrt((b[2] - b[0]) * (b[3] - b[1])) * c.z < 28) { near = d; best = { fp: i }; } });
      if (best) return best;
    }
    for (const [k, i] of G.at(x, y)) {
      if (k === "v") { const v = P.vias[i]; if (Math.hypot(x - v[0], y - v[1]) <= v[2] / 2 + (best ? 0 : tol / 2)) return { net: v[4], via: i }; }
    }
    for (const [k, i] of G.at(x, y)) {
      if (k === "t") { const t = P.tracks[i]; if (cuVis(t[5]) && segDist(x, y, t[0], t[1], t[2], t[3]) <= t[4] / 2 + (best ? 0 : tol)) return { net: t[6], track: i }; }
    }
    return best || planeAt(x, y);
  }
  // A plane (a poured zone) under the point, topmost copper first: its fill, so a gap in the pour isn't the plane.
  function planeAt(x, y) {
    let best = null;
    for (const z of P.zones) for (const [l, pts] of z.fill || []) if (z.net && cuVis(l) && (!best || l < best.layer) && inPoly(x, y, pts)) best = { net: z.net, layer: l };
    return best;
  }
  /** Where the ruler lands near this point: on what is drawn there, the topmost copper hiding what is under it. Null: nothing close by, or Shift is held. */
  function snapped(at, from) {
    if (c.free) return null; const [x, y] = at, px = c.px(1), reach = px * (c.finger ? 20 : 10), wide = reach + 3 * px, least = 3 * px, stack = lname.map((_, i) => i).filter(cuVis).sort((a, b) => rank(lname[a]) - rank(lname[b])), on = new Set(stack), shapes = [];
    for (const [k, i, j] of G.near(x, y, wide)) {
      if (k === "p") { const p = P.fps[i].pads[j], cu = (p[9] || []).filter(l => on.has(l)); if (Math.max(p[3], p[4]) >= least) for (const l of cu) shapes.push({ l, poly: padOutline(p), centre: "centre" }); if (p[8] >= least) shapes.push({ l: "hole", poly: holeOutline(p), centre: "centre" }); }
      else if (k === "v") { const v = P.vias[i], ls = v[5] || []; if (v[2] < least) continue; const poly = roundOf(v[0], v[1], v[2] / 2); for (const l of stack) if (through(ls, l)) shapes.push({ l, poly, centre: "centre" }); shapes.push({ l: "hole", poly: roundOf(v[0], v[1], v[3] / 2), centre: "centre" }); }
      else if (k === "t") { const t = P.tracks[i], l = t[5]; if (on.has(l)) shapes.push({ l, poly: trackOutline(t) }, { l, poly: [[t[0], t[1]]], centre: "end" }, { l, poly: [[t[2], t[3]]], centre: "end" }); }
    }
    for (const z of pours) if (on.has(z.l) && z.box[0] <= x + wide && z.box[2] >= x - wide && z.box[1] <= y + wide && z.box[3] >= y - wide) shapes.push(z);
    if (vis("Edge.Cuts")) for (const o of P.outline || []) shapes.push(typeof o[0] === "number" ? { l: "edge", line: true, poly: [...roundOf(...o, 96), [o[0] + o[2], o[1]]], centre: "centre" } : { l: "edge", line: true, poly: o });
    return snap(at, { reach, px, from, shapes, stack });
  }
  // Is the via's copper on this layer: from its first layer to its last, or on all of them.
  const through = (ls, l) => { const k = ls.map(i => rank(lname[i])).filter(k => k <= 50), r = rank(lname[l]); return k.length < 2 || r >= Math.min(...k) && r <= Math.max(...k); };
  const R = rulerOn({ V: () => ({ snap: snapped, project: p => c.toPx(...p), clear() {} }), len: mm, num: v => String(+v.toFixed(3)),
    turned: on => { if (on) { N.stop(); boxing(false); hover(null); c.hud.textContent = ""; clear(); c.el.style.cursor = ""; } c.rule = on; c.el.classList.toggle("cad-ruling", on); flag(); } });
  // overlay groups, bottom to top
  const gHoles = s("g", { class: "cad-holes" }), gNet = s("g", { class: "cad-net" }), gHov = s("g", { class: "cad-hov" }), gSel = s("g", { class: "cad-sel" }), gMark = s("g", { class: "cad-mark" }), gBox = s("g", { class: "cad-box" });
  const holes = () => { gHoles.replaceChildren();
    for (const f of P.fps) for (const p of f.pads) if (p[8] > 0) gHoles.append(holeShape(p));
    for (const v of P.vias) gHoles.append(s("circle", { cx: v[0], cy: v[1], r: v[3] / 2 })); };
  holes(); gHoles.setAttribute("fill", BOARD_BG);
  const sel = { fp: -1, pad: null, net: 0, at: null, box: null };
  let calm = false;   // a new version is being put in place: the card is filled again and the drawer stays as it is
  const card = pickCard({ onClose: () => { clear(); c.back(); }, onShow: () => { if (!calm && !root.hasAttribute("data-wide")) st.room.shut(); } });   // no room for both: the drawer gives way to what was just picked
  const markBar = h("div", { class: "cad-markbar", hidden: true });
  let N = null;   // comments (notes2d)
  const c = canvas(P.box, {
    bg: BOARD_BG, layers,
    onClick: (pt, note) => { if (R.on()) return R.press(pt); if (N && N.click(pt, note)) return; const r = hit(pt, c); hover(null); if (!r) return clear(); if (r.fp != null) { pick(r.fp, r.pad); c.clear(P.fps[r.fp].box, pt); } else { netOn(r.net, true, pt); c.clear([...pt, ...pt]); } },
    onHover: (pt) => {
      if (R.on()) return R.over(pt); if (!pt) { c.hud.textContent = ""; hover(null); return; }
      const r = hit(pt, c); c.el.style.cursor = r ? "pointer" : ""; hover(r);
      c.hud.textContent = !r ? "" : r.fp != null ? [P.fps[r.fp].ref, P.fps[r.fp].val, r.pad != null ? tr(`pad ${P.fps[r.fp].pads[r.pad][0]}`) + (P.nets[r.net] ? ", " + P.nets[r.net] : "") : ""].filter(Boolean).join(", ") : (P.nets[r.net] || tr("no net"));
    },
    onBox: (b, note) => { if (note) return N.ask(mid(b), regionName(b), b); boxing(false); region(b); },
    onView: () => R.draw(),
    onRedraw: () => { for (const l of halos) l.setAttribute("stroke-width", +l.dataset.w + c.px(2.5)); N && N.redraw(); },
  });
  c.ov.append(gHoles, gNet, gHov, gSel, gMark, gBox);
  keep(markBar); keep(card.node); c.el.append(R.node, markBar, card.node);
  N = notes2d({ st, view: "board", go, onAim: () => R.set(false),
    partAt: ref => { const f = P.fps.find(f => f.ref === ref); return f ? [f.at[0], f.at[1], f.at[2] || 0, String(f.side || "").slice(0, 1)] : null; }, boxOf: ref => P.fps.find(f => f.ref === ref)?.box,
    targetAt: pt => { const r = hit(pt, c); return !r ? "" : r.fp != null ? P.fps[r.fp].ref : (r.track != null || r.via != null) && P.nets[r.net] ? "net " + P.nets[r.net] : ""; },
    called: n => { const r = regionOf(n.target); return r && partsIn(r); },
    onKept: () => { if (sel.box) clear(); }, onShut: () => clear(),
    onOpen: n => {   // a comment picked in the list: what it is about is outlined, and the list stays
      const i = n.target ? P.fps.findIndex(f => f.ref === n.target) : -1, net = /^net /.test(n.target || "") ? P.nets.indexOf(n.target.slice(4)) : -1, r = regionOf(n.target);
      clear(); if (i >= 0) pick(i, undefined, false); else if (net > 0) netOn(net, false, n.at); else if (r) { region(r, false); return c.near(r, 12); }
      c.near(i >= 0 ? P.fps[i].box : [...n.at, ...n.at], i >= 0 ? roomFor(P.fps[i].box) : 16);
    } });
  N.attach(c);

  // A net through the board, over the dimmed board: tracks and pads in a bright tint of their own layer's colour with a white
  // edge, so F.Cu and B.Cu still tell apart; its planes filled faintly and outlined; vias white. MARK draws it all in amber.
  const halos = [];
  const tint = (l, color) => color !== HI ? color : light(COL[lname[l]] || "#9AA");
  function drawNet(g, net, color, { faint = false } = {}) {
    if (!faint) { g.replaceChildren(); for (let i = halos.length - 1; i >= 0; i--) if (!halos[i].isConnected || halos[i].closest("g.cad-net,g.cad-mark") === g) halos.splice(i, 1); }
    if (!net) return;
    const edge = color === HI ? "#FFFFFF" : color, grp = s("g", { "stroke-linecap": "round", opacity: faint ? ".55" : "1" });
    const planes = s("g"), under = s("g", { stroke: edge, "stroke-opacity": ".9" }), over = s("g"), holes = s("g", { fill: BOARD_BG });
    for (const z of P.zones) if (z.net === net) for (const [l, pts] of z.fill || []) if (cuVis(l)) planes.append(s("polygon", { points: pts.map(p => p.join(",")).join(" "), fill: tint(l, color), "fill-opacity": faint ? ".12" : ".28", stroke: tint(l, color), "stroke-width": faint ? 1 : 1.5, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
    for (const t of P.tracks) if (t[6] === net && cuVis(t[5])) {
      if (!faint) { const hl = s("line", { x1: t[0], y1: t[1], x2: t[2], y2: t[3], "stroke-width": t[4] + c.px(2.5), "data-w": t[4] }); under.append(hl); halos.push(hl); }
      over.append(s("line", { x1: t[0], y1: t[1], x2: t[2], y2: t[3], "stroke-width": t[4], stroke: tint(t[5], color) }));
    }
    for (const f of P.fps) for (const p of f.pads) if (p[7] === net) {
      over.append(padShape(p, { fill: p[8] > 0 ? edge : tint((p[9] || [0])[0], color), stroke: edge, "stroke-width": faint ? .5 : 1, "vector-effect": "non-scaling-stroke" }));
      if (p[8] > 0) holes.append(holeShape(p));
    }
    for (const v of P.vias) if (v[4] === net) { over.append(s("circle", { cx: v[0], cy: v[1], r: v[2] / 2, fill: edge })); holes.append(s("circle", { cx: v[0], cy: v[1], r: v[3] / 2 })); }
    grp.append(planes, under, over, holes); g.append(grp);
  }
  // The box around everything on a net, for "Zoom to net".
  function netBox(net) {
    const b = [Infinity, Infinity, -Infinity, -Infinity], add = (x, y, r = 0) => { b[0] = Math.min(b[0], x - r); b[1] = Math.min(b[1], y - r); b[2] = Math.max(b[2], x + r); b[3] = Math.max(b[3], y + r); };
    for (const t of P.tracks) if (t[6] === net) { add(t[0], t[1], t[4]); add(t[2], t[3], t[4]); }
    for (const v of P.vias) if (v[4] === net) add(v[0], v[1], v[2]);
    for (const f of P.fps) for (const p of f.pads) if (p[7] === net) add(p[1], p[2], Math.max(p[3], p[4]));
    for (const z of P.zones) if (z.net === net) for (const [, pts] of z.fill || []) for (const [x, y] of pts) add(x, y);
    return b[0] < Infinity ? b : null;
  }
  // Hover: a thin white outline of what a click would pick (a part's box, a pad, a track, a via or a plane's pour).
  let hovKey = "";
  function hover(r) {
    const k = !r ? "" : JSON.stringify([r.fp, r.pad, r.track, r.via, r.net, r.layer]);
    if (k === hovKey) return; hovKey = k; gHov.replaceChildren(); if (!r) return;
    const a = { fill: "none", stroke: "#FFFFFF", "stroke-width": 1.5, "vector-effect": "non-scaling-stroke", "stroke-opacity": ".9" };
    if (r.fp != null) { const f = P.fps[r.fp]; if (r.pad != null) gHov.append(padShape(f.pads[r.pad], a)); if (sel.fp !== r.fp) gHov.append(s("rect", { x: f.box[0], y: f.box[1], width: f.box[2] - f.box[0], height: f.box[3] - f.box[1], ...a, "stroke-dasharray": "4 3", "stroke-opacity": ".7" })); }
    else if (r.track != null) { const t = P.tracks[r.track]; gHov.append(s("line", { x1: t[0], y1: t[1], x2: t[2], y2: t[3], stroke: "#FFFFFF", "stroke-opacity": ".55", "stroke-width": t[4] + c.px(3), "stroke-linecap": "round" })); }
    else if (r.via != null) { const v = P.vias[r.via]; gHov.append(s("circle", { cx: v[0], cy: v[1], r: v[2] / 2, ...a })); }
    else if (r.layer != null) { for (const z of P.zones) if (z.net === r.net) for (const [l, pts] of z.fill || []) if (l === r.layer) gHov.append(s("polygon", { points: pts.map(p => p.join(",")).join(" "), ...a, "stroke-dasharray": "6 4" })); }
  }
  function netOn(net, withCard, at) {   // at: where it was clicked, for a comment on it
    hover(null); unmark(); sel.net = net || 0; sel.fp = -1; sel.at = at; sel.box = null; gSel.replaceChildren(); gBox.replaceChildren(); drawNet(gNet, sel.net, HI);
    node.toggleAttribute("data-net", !!sel.net); flag();
    if (withCard && sel.net) netCard(sel.net, at); else card.hide();
  }
  const roomFor = b => Math.min(25, Math.max(12, 4 * Math.max(b[2] - b[0], b[3] - b[1])));   // mm of board to show round a part
  function pick(i, pad, withCard = true) {
    unmark(); sel.box = null; gBox.replaceChildren();
    const f = P.fps[i]; sel.fp = i; sel.pad = pad ?? null; sel.net = pad != null ? f.pads[pad][7] : 0;
    partNets(f); node.setAttribute("data-net", "");
    gSel.replaceChildren(s("rect", { x: f.box[0], y: f.box[1], width: f.box[2] - f.box[0], height: f.box[3] - f.box[1], class: "cad-selbox", "vector-effect": "non-scaling-stroke" }),
      ...f.pads.map(p => padShape(p, { class: "cad-selpad", "vector-effect": "non-scaling-stroke", "data-on": p === f.pads[pad] ? "" : null })));
    if (withCard) partCard(f, pad); else card.hide(); flag();
  }
  // A part's nets: each faintly (planes left out: they'd cover the board), the chosen one bright.
  function partNets(f) {
    drawNet(gNet, 0, HI);
    for (const n of new Set(f.pads.map(p => p[7]).filter(Boolean))) if (n !== sel.net && !P.zones.some(z => z.net === n)) drawNet(gNet, n, HI, { faint: true });
    if (sel.net) { const g2 = s("g"); gNet.append(g2); drawNet(g2, sel.net, HI); }
  }
  function clear() { sel.fp = -1; sel.net = 0; sel.box = null; gSel.replaceChildren(); gNet.replaceChildren(); gBox.replaceChildren(); card.hide(); unmark(); node.removeAttribute("data-net"); flag(); }
  const flag = () => node.toggleAttribute("data-sel", sel.fp >= 0 || !!sel.net || !!sel.box || !markBar.hidden || R.on());
  const fpNets = f => { const m = new Map(); for (const p of f.pads) if (p[7] && P.nets[p[7]]) (m.get(P.nets[p[7]]) || m.set(P.nets[p[7]], []).get(P.nets[p[7]])).push(p[0]); return m; };
  // Under the pressed net of a part: every other pin on it, "R23.2". A press goes to that part.
  function others(b, id, f) {
    const pins = P.fps.flatMap(x => x === f ? [] : x.pads.filter(p => p[7] === id && x.ref).map(p => `${x.ref}.${p[0]}`));
    b.parentNode.append(h("div", { class: "cad-onnet" }, pins.length ? names([...new Set(pins)].sort(nat), p => showPart(p.slice(0, p.lastIndexOf("."))), 24) : h("span", { class: "meta" }, "Nothing else is on it")));
  }
  function partCard(f, pad) {
    const nets = fpNets(f), rows = [["Footprint", shortFp(f.fp)], ["Side", f.side === "B" ? "Bottom" : "Top"], ...Object.entries(f.props).filter(([k]) => k !== "Datasheet"), f.dnp ? ["Fitted", "No (DNP)"] : null].filter(Boolean);
    const ds = f.props.Datasheet && /^https?:\/\//.test(f.props.Datasheet) ? f.props.Datasheet : null;
    const netRows = [...nets].map(([n, pins]) => {
      const b = link(n, () => { const id = P.nets.indexOf(n); sel.net = id; partNets(f); node.setAttribute("data-net", ""); flag(); for (const r of netRows) { const q = r.firstChild; q.setAttribute("aria-pressed", String(q === b)); r.querySelector(".cad-onnet")?.remove(); } others(b, id, f); }, { "aria-pressed": String(P.nets[sel.net] === n) });
      return h("li", null, b, h("span", { class: "meta" }, " ", pins.length > 4 ? pins.length + " pads" : "pad " + pins.join(", ")));
    });
    for (const r of netRows) if (r.firstChild.getAttribute("aria-pressed") === "true") others(r.firstChild, sel.net, f);
    card.show({ title: [f.ref, " ", h("span", { class: "cad-val" }, f.val)],
      acts: [!viewOnly() && act("Comment", () => N.ask(mid(f.box), f.ref)), st.schPath && act("Show in schematic", async () => { await go("sch"); const q = st.panes.sch; q && q.focus && q.focus([f.ref]); }),
        askBtn(() => `${f.ref} (${[f.val, shortFp(f.fp), f.side === "B" ? "bottom" : "top"].filter(Boolean).join(", ")})${pad != null ? ` pad ${f.pads[pad][0]}${P.nets[f.pads[pad][7]] ? " on " + P.nets[f.pads[pad][7]] : ""}` : ""} on ${path}`)],
      details: [h("dl", null, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])),
        ds ? h("a", { class: "cad-link", href: ds, target: "_blank", rel: "noopener noreferrer" }, "Datasheet") : null,
        nets.size ? [h("h4", null, "Nets"), rowsOf(h("ul", { class: "cad-nets" }), netRows)] : null] });
  }
  const onNet = net => { const t = P.tracks.find(x => x[6] === net), v = t ? null : P.vias.find(x => x[4] === net), f = t || v ? null : P.fps.find(x => x.pads.some(p => p[7] === net)); return t ? mid(t) : v ? [v[0], v[1]] : f ? f.at : mid(P.box); };
  function netCard(net, at) {
    const name = P.nets[net], parts = new Map(); let len = 0, n = 0;
    for (const t of P.tracks) if (t[6] === net) { len += Math.hypot(t[2] - t[0], t[3] - t[1]); n++; }
    for (const f of P.fps) for (const p of f.pads) if (p[7] === net) (parts.get(f.ref) || parts.set(f.ref, []).get(f.ref)).push(p[0]);
    const vias = P.vias.filter(v => v[4] === net).length, planes = new Set(), pinOf = new Map([...parts].flatMap(([r, ps]) => ps.map(p => [p ? `${r}.${p}` : r, r]))), pins = [...pinOf.keys()].filter(Boolean).sort(nat);   // "R23.2", as the schematic's card says it
    for (const z of P.zones) if (z.net === net) for (const [l] of z.fill || []) planes.add(String(lname[l] || l));
    card.show({ title: name || "No net",
      acts: [!viewOnly() && act("Comment", () => N.ask(at || onNet(net), "net " + name)), act("Zoom to net", () => { const b = netBox(net); if (b) c.flyBox(b); }), name && st.schPath && act("Show in schematic", async () => { await go("sch"); const q = st.panes.sch; q && q.net && q.net(name); }),
        askBtn(() => `net ${name} (${parts.size} parts: ${[...parts.keys()].slice(0, 12).join(", ")}${parts.size > 12 ? "…" : ""}) on ${path}`)],
      details: [h("dl", null, h("dt", null, "Tracks"), h("dd", null, `${n}, ${len.toFixed(1)} mm`), h("dt", null, "Vias"), h("dd", null, String(vias)), planes.size ? [h("dt", null, "Planes"), h("dd", null, [...planes].join(", "))] : null),
        pins.length ? [h("h4", null, `${pins.length} pad${pins.length === 1 ? "" : "s"}`), names(pins, p => showPart(pinOf.get(p)), 60)] : null] });
  }
  const showPart = ref => { const k = P.fps.findIndex(f => f.ref === ref); if (k >= 0) { pick(k); c.near(P.fps[k].box, roomFor(P.fps[k].box)); } };
  const showNet = name => { const id = P.nets.indexOf(name); if (id > 0) { netOn(id, true); const b = netBox(id); if (b) c.near(b, 12); } };
  const over = (b, x, y, w = 0, l = 0) => x + w / 2 >= b[0] && x - w / 2 <= b[2] && y + l / 2 >= b[1] && y - l / 2 <= b[3];
  const partsIn = b => P.fps.filter(f => sideVis(f) && (over(b, ...f.at) || f.pads.some(p => over(b, p[1], p[2], p[3], p[4])))).map(f => f.ref);   // a part counts when its middle or any pad is in the box
  function region(b, withCard = true) {
    unmark(); sel.box = b; sel.fp = -1; sel.net = 0; gSel.replaceChildren(); gNet.replaceChildren(); node.removeAttribute("data-net");
    gBox.replaceChildren(outline(b));
    flag(); if (!withCard) return card.hide();
    const inside = partsIn(b), nets = new Set(); for (const t of P.tracks) if (cuVis(t[5]) && ((t[0] >= b[0] && t[0] <= b[2] && t[1] >= b[1] && t[1] <= b[3]) || (t[2] >= b[0] && t[2] <= b[2] && t[3] >= b[1] && t[3] <= b[3])) && P.nets[t[6]]) nets.add(P.nets[t[6]]);
    const where = `${b[0].toFixed(1)}, ${b[1].toFixed(1)} to ${b[2].toFixed(1)}, ${b[3].toFixed(1)} mm`;
    card.show({ title: "Region", meta: `${(b[2] - b[0]).toFixed(1)} × ${(b[3] - b[1]).toFixed(1)} mm`,
      acts: [!viewOnly() && act("Comment", () => N.ask(mid(b), regionName(b), b)), askBtn(() => `the region ${where} on ${path}${inside.length ? " (" + inside.slice(0, 20).join(", ") + (inside.length > 20 ? "…" : "") + ")" : ""}`)],
      details: [inside.length ? [h("h4", null, `${inside.length} part${inside.length === 1 ? "" : "s"}`), names(inside.sort(nat), showPart)] : null,
        nets.size ? [h("h4", null, "Nets"), names([...nets].sort(nat), showNet, 20)] : null] });
    if (!calm) c.clear(b);
  }
  const askBtn = text => askButton(st, text);

  // An agent's marks (#mark=U3,R5&net=GND): amber, until dismissed. mine: several parts the person asked for from the parts list, which
  // go as soon as something else is picked.
  const unmark = () => { if (st.marks && st.marks.mine) { st.marks = null; marks(); } };
  function marks(fly = true) {
    const m = st.marks; gMark.replaceChildren(); if (!m) { markBar.hidden = true; flag(); return; }
    const found = m.refs.map(r => P.fps.find(f => f.ref === r)).filter(Boolean), net = m.net ? P.nets.indexOf(m.net) : -1;
    for (const f of found) gMark.append(s("rect", { x: f.box[0] - .3, y: f.box[1] - .3, width: f.box[2] - f.box[0] + .6, height: f.box[3] - f.box[1] + .6, class: "cad-markbox", "vector-effect": "non-scaling-stroke" }));
    if (net > 0) { const g = s("g"); drawNet(g, net, MARK); gMark.append(g); }
    if (!found.length && net <= 0) { markBar.hidden = true; flag(); return; }
    const x = btn("Dismiss", "close", () => { st.marks = null; marks(); });
    markBar.replaceChildren(h("span", null, m.mine ? "" : "Marked: ", [...found.map(f => f.ref), net > 0 ? "net " + m.net : null].filter(Boolean).join(", ")), x);
    markBar.hidden = false; flag();
    const bb = found.length ? [Math.min(...found.map(f => f.box[0])), Math.min(...found.map(f => f.box[1])), Math.max(...found.map(f => f.box[2])), Math.max(...found.map(f => f.box[3]))] : null;
    if (bb && fly) requestAnimationFrame(() => requestAnimationFrame(() => c.flyBox(bb)));
  }

  // The layer list: KiCad's layers with an eye each, folded to a strip until opened.
  const list = h("div", { class: "cad-layers dgn-room", hidden: true, role: "group", "aria-label": "Layers" });
  const only = f => { for (const L of layers) { L.el.hidden = !f(L); eye.set(L.id, !L.el.hidden); } rowsL(); clear(); };
  const quick = (label, f) => { const b = h("button", { type: "button", class: "btn", "data-size": "s" }, label); b.addEventListener("click", () => only(f)); return b; };
  const rowsL = () => list.replaceChildren(h("div", { class: "dgn-rh" }, h("b", null, "Layers"), btn("Close", "close", () => showLayers(false))),
    h("div", { class: "dgn-acts" }, quick("Usual", L => L.on), quick("Front", L => L.id === "Edge.Cuts" || /^F\.(Cu|SilkS|Mask)$/.test(L.id)), quick("Back", L => L.id === "Edge.Cuts" || /^B\.(Cu|SilkS|Mask)$/.test(L.id)), quick("Copper", L => L.id === "Edge.Cuts" || /\.Cu$/.test(L.id))), ...[...layers].sort((a, b) => rank(b.id) - rank(a.id)).map(L => {
    const b = h("button", { type: "button", class: "cad-lrow", "aria-pressed": String(!L.el.hidden) }, h("i", { style: `background:${COL[L.id] || "#9AA"}` }), L.name.replace(/^User\./, ""));
    b.addEventListener("click", () => { L.el.hidden = !L.el.hidden; eye.set(L.id, !L.el.hidden); b.setAttribute("aria-pressed", String(!L.el.hidden)); if (sel.fp >= 0) partNets(P.fps[sel.fp]); else if (sel.net) drawNet(gNet, sel.net, HI); });
    return b;
  }));
  rowsL();
  const showLayers = on => { list.hidden = !on; layersBtn.setAttribute("aria-pressed", String(on)); on ? st.room.open("layers", () => showLayers(false)) : st.room.close("layers"); };
  const layersBtn = tool("Layers", "Layers", () => showLayers(list.hidden), { "aria-pressed": "false" });
  // The region tool is for one region: marking it, Escape, commenting or another tab puts it down.
  const boxing = on => { if (on) R.set(false); c.boxMode = on; boxBtn.setAttribute("aria-pressed", String(on)); c.el.classList.toggle("cad-boxmode", on); };
  const boxBtn = tool("Region", "Mark a region", () => { N.stop(); boxing(!c.boxMode); }, { "aria-pressed": "false" });
  const findBtn = btn("Find a part or a net (/)", "search", () => {}, { "aria-pressed": "false" });
  const find = findRoom({ st, button: findBtn, what: "Part, value or net", none: "No part or net by that name", after: () => { if (!root.hasAttribute("data-wide")) c.el.focus({ preventScroll: true }); },
    items: () => [...P.fps.filter(f => f.ref).sort((a, b) => nat(a.ref, b.ref)).map(f => ({ name: f.ref, note: f.val, words: f.val + " " + shortFp(f.fp), go: () => showPart(f.ref) })), ...P.nets.filter(Boolean).sort(nat).map(n => ({ name: n, note: tr("net"), go: () => showNet(n) }))] });
  const node = h("div", { class: "cad-split" }, list, find.node, c.el);
  if (st.marks) marks();
  // Another version of this board: loaded out of sight, then put in place with the view, the layers, what is selected (found again by
  // its name) and an open comment as they were. What the new version no longer has is let go.
  let turn = 0;
  async function set(P2) {
    const my = ++turn; if (P2.sha === P.sha) { P = P2; return; }
    const next = drawLayers(P2); await c.ready(next);
    if (my !== turn) { for (const L of next) L.el.remove(); return; }
    const f = P.fps[sel.fp], pad = f && sel.pad != null ? f.pads[sel.pad] : null, net = P.nets[sel.net] || "", box = sel.box, at = sel.at, open = card.open, top = card.node.scrollTop;
    for (const L of next) if (eye.has(L.id)) L.el.hidden = !eye.get(L.id);   // chosen while it loaded
    P = P2; layers = next; hovKey = ""; gHov.replaceChildren(); index(); holes(); rowsL(); find.again(); c.swap(P.box, layers); calm = true;
    if (f) { const i = nearest(P.fps, f), k = i >= 0 && pad ? P.fps[i].pads.findIndex(p => p[0] === pad[0]) : -1; if (i >= 0) pick(i, k >= 0 ? k : undefined, open); else { clear(); c.hud.textContent = tr(`${f.ref} isn't in this revision`); } }
    else if (box) { if (box[0] !== box[2]) region(box, open); }
    else if (sel.net) { const n = P.nets.indexOf(net); if (n > 0) netOn(n, open, at); else { clear(); c.hud.textContent = tr(`Net ${net} isn't in this revision`); } }
    if (open) card.node.scrollTop = top; else card.hide();
    calm = false; if (st.marks) marks(false); N.again();
  }
  return {
    node, set, view: c, tools: [N.tool, N.add, findBtn, boxBtn, R.button, layersBtn], zoom: zoomOf(c), notes: N, ruler: R, room: name => name === "comments" ? N.toggle(true) : name === "find" ? find.show(true) : name === "layers" && showLayers(true), shown: () => N.shown(),
    key: e => { if (findKey(e)) { e.preventDefault(); e.stopPropagation(); return find.show(true); } if (e.key === "Escape" && c.boxMode) { e.preventDefault(); e.stopPropagation(); return boxing(false); } if (N.key(e)) return; if ((e.key === "m" || e.key === "M") && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); return R.set(!R.on()); } if (e.key === "Escape" && R.on()) { e.preventDefault(); e.stopPropagation(); return R.back(); } if (e.key === "Escape" && node.hasAttribute("data-sel")) { e.preventDefault(); e.stopPropagation(); if (sel.fp >= 0 || sel.net || sel.box || card.open) { clear(); c.back(); } else if (!markBar.hidden) { st.marks = null; marks(); } return; } c.key(e); },
    net: name => { const id = P.nets.indexOf(name); if (id > 0) { netOn(id, true); const b = netBox(id); if (b) requestAnimationFrame(() => requestAnimationFrame(() => c.flyBox(b))); } },
    focus: (refs, at) => {   // from Parts or Checks
      const fs = (refs || []).map(r => P.fps.findIndex(f => f.ref === r)).filter(i => i >= 0);
      if (fs.length === 1) { pick(fs[0]); if (!at) c.near(P.fps[fs[0]].box, roomFor(P.fps[fs[0]].box)); }
      else if (fs.length) { clear(); st.marks = { refs, net: "", mine: true }; marks(!at); }
      if (at) { gBox.replaceChildren(s("circle", { cx: at[0], cy: at[1], r: c.px(14), class: "cad-ring", "vector-effect": "non-scaling-stroke" })); requestAnimationFrame(() => { c.fly(at[0], at[1], 12); gBox.firstChild && gBox.firstChild.setAttribute("r", c.px(14)); }); sel.box = [at[0], at[1], at[0], at[1]]; flag(); }
    },
  };
}

// ---------- Schematic ----------
function schPane(S, st, { it, path, root, go, other }) {   // S: the version shown; set() puts another one in its place. One canvas for every sheet
  let cur = 0, net = "", netAt = null, N = null, G, turn = 0;
  const side = h("nav", { class: "cad-sheets", "aria-label": "Sheets" });
  const wrap = h("div", { class: "cad-split" }, side); let calm = false;   // calm: as in boardPane
  const card = pickCard({ onClose: () => { clear(); c.back(); }, onShow: () => { if (!calm && !root.hasAttribute("data-wide")) st.room.shut(); } });
  const gNet = s("g", { class: "cad-snet" }), gHov = s("g", { class: "cad-hov" }), gSel = s("g", { class: "cad-sel" }), gBox = s("g", { class: "cad-box" });
  const shName = sh => sh.name === "Root" ? (sh.title || "Top") : sh.name;
  const here = () => S.sheets[cur];
  const paper = (X, sh) => { if (!sh.file) return { el: h("div", { class: "cad-l cad-paper" }), srcs: [], mask: false };
    const src = `${API}svg?key=${encodeURIComponent(X.sha)}&f=${encodeURIComponent(sh.file)}`; return { el: h("div", { class: "cad-l cad-paper", style: `background-image:url("${src}")` }), src, mask: false }; };
  const lost = h("p", { class: "cad-lost", role: "status", hidden: "" }), told = () => { const why = here().file ? "" : here().why || "This sheet can't be shown."; lost.hidden = !why; lost.textContent = why && tr(why); };   // over the empty paper of a sheet that couldn't be drawn
  // Over a schematic that is newer than the board, or the board's own when that was asked for: which of the two this is, and the way to the other.
  const age = h("p", { class: "cad-newer", role: "status", hidden: "" }); keep(age);
  const dated = () => { const n = S.design && S.design.sheet; age.hidden = !n; if (!n) return; const d = t => dayName(t * 1000), b = h("button", { type: "button", class: "btn", "data-size": "s" }, tr(st.own ? "Show the newest" : "Show the board's own")); b.addEventListener("click", other);
    age.replaceChildren(h("span", null, tr(st.own ? `The board's own schematic, from ${d(n.was)}. A newer one was saved ${d(n.t)}.` : `This schematic was saved ${d(n.t)}. The board's own is from ${d(n.was)}.`)), b); };
  let sheetBtns = [];
  const rowsS = () => {
    side.hidden = S.sheets.length < 2;
    sheetBtns = S.sheets.map((sh, i) => { const b = h("button", { type: "button", class: "cad-lrow", "aria-current": String(i === cur) }, shName(sh), sh.file ? null : h("small", null, "can't be shown")); b.addEventListener("click", () => open(i)); return b; });
    side.replaceChildren(h("h4", null, "Sheets"), ...sheetBtns); if (S.more) side.append(h("p", { class: "meta cad-more" }, S.more === 1 ? "1 more sheet isn't shown" : `${S.more} more sheets aren't shown`));
    seeSheet();
  };
  // The open sheet's name is brought into the list's own view: along the row on a phone, down the column on a wide screen. The page itself stays put.
  const seeSheet = () => { const b = sheetBtns[cur]; if (!b || side.hidden) return; const s = side.getBoundingClientRect(), r = b.getBoundingClientRect();
    if (r.left < s.left || r.right > s.right) side.scrollLeft += r.left - s.left - (s.width - r.width) / 2; if (r.top < s.top || r.bottom > s.bottom) side.scrollTop += r.top - s.top - (s.height - r.height) / 2; };
  const sel = { sym: -1, box: null };
  const flag = () => wrap.toggleAttribute("data-sel", sel.sym >= 0 || !!net || !!sel.box);
  // what can be pointed at on the sheet shown
  function index() {
    const sh = here(); G = grid(5);
    sh.syms.forEach((y, k) => G.add(y.box, ["s", k]));
    sh.wires.forEach((w, k) => G.add([Math.min(w[0], w[2]) - 1, Math.min(w[1], w[3]) - 1, Math.max(w[0], w[2]) + 1, Math.max(w[1], w[3]) + 1], ["w", k]));
    sh.labels.forEach((l, k) => G.add([l.at[0] - 2, l.at[1] - 2, l.at[0] + 2, l.at[1] + 2], ["l", k]));
    sh.sheets.forEach((x, k) => G.add(x.box, ["h", k]));
  }
  // what is drawn on the sheet, without the empty paper round it: what a sheet opens on
  function content() {
    const sh = here(), b = [Infinity, Infinity, -Infinity, -Infinity], add = (x0, y0, x1, y1) => { b[0] = Math.min(b[0], x0, x1); b[1] = Math.min(b[1], y0, y1); b[2] = Math.max(b[2], x0, x1); b[3] = Math.max(b[3], y0, y1); };
    for (const y of sh.syms) add(...y.box); for (const x of sh.sheets) add(...x.box); for (const w of sh.wires) add(w[0], w[1], w[2], w[3]); if (sh.ink) add(...sh.ink);   // ink: parts' names and values, notes and lines
    for (const l of sh.labels) { const n = 2 + l.name.length * 1.2, [dx, dy] = [[n, 0], [0, -n], [-n, 0], [0, n]][Math.round((l.at[2] || 0) / 90) & 3]; add(l.at[0], l.at[1], l.at[0] + dx, l.at[1] + dy); }   // a label's name reaches out from where it holds the wire
    const [x, y, w, k] = sh.box; return b[0] < Infinity ? [Math.max(x, b[0] - 6), Math.max(y, b[1] - 6), Math.min(x + w, b[2] + 6), Math.min(y + k, b[3] + 6)] : null;
  }
  const nameOf = g => here().gnet[g] || "";
  const hit = ([x, y]) => {
    const sh = here(), tol = c.px(5);
    for (const [t, k] of G.at(x, y)) if (t === "w") { const w = sh.wires[k]; if (segDist(x, y, w[0], w[1], w[2], w[3]) <= tol) return { g: w[5] }; }
    for (const [t, k] of G.at(x, y)) if (t === "l") { const l = sh.labels[k]; if (Math.hypot(x - l.at[0], y - l.at[1]) <= Math.max(tol, 1.5)) return { g: l.g }; }
    for (const [t, k] of G.at(x, y)) if (t === "s") { const y0 = sh.syms[k]; for (const p of y0.pins) if (Math.hypot(x - p[2], y - p[3]) <= Math.max(tol, .6)) return { sym: k, pin: p, g: p[6] }; }
    let best = null, area = Infinity;
    for (const [t, k] of G.at(x, y)) if (t === "s") { const b = sh.syms[k].box, a = (b[2] - b[0]) * (b[3] - b[1]); if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && a < area) { best = { sym: k }; area = a; } }
    if (best) return best;
    for (const [t, k] of G.at(x, y)) if (t === "h") { const b = sh.sheets[k].box; if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return { sheet: k }; }
    return null;
  };
  rowsS(); index();
  let layers = [paper(S, here())];
  const c = canvas(here().box, {
    bg: PAPER, layers, home: content,
    onClick: (pt, note) => {
      if (N && N.click(pt, note)) return;
      const sh = here(), r = hit(pt); hover(null); if (!r) return clear();
      if (r.sheet != null) { const to = S.sheets.findIndex(x => x.path === sh.sheets[r.sheet].path); if (to >= 0) return open(to); }
      if (r.sym != null && !r.pin && !sh.syms[r.sym].power) { pickSym(r.sym); return c.clear(sh.syms[r.sym].box, pt); }
      const p = r.sym != null && sh.syms[r.sym].power && !r.pin && sh.syms[r.sym].pins[0];
      if (p) netOn(nameOf(p[6]) || p[7], true, null, pt); else netOn(nameOf(r.g) || (r.pin && r.pin[7]) || "", true, r.g, pt);
      c.clear([...pt, ...pt]);
    },
    onHover: pt => {
      if (!pt) { c.hud.textContent = ""; hover(null); return; }
      const sh = here(), r = hit(pt); c.el.style.cursor = r ? "pointer" : ""; hover(r);
      c.hud.textContent = !r ? "" : r.sheet != null ? tr(`Sheet ${sh.sheets[r.sheet].name}`) : r.sym != null && !r.pin ? [sh.syms[r.sym].ref.replace(/^#/, ""), sh.syms[r.sym].val].filter(Boolean).join(", ") : (r.pin ? tr(`${sh.syms[r.sym].ref} pin ${r.pin[0]}${r.pin[1] && r.pin[1] !== "~" ? " (" + r.pin[1] + ")" : ""}`) + ", " : "") + (nameOf(r.g) || (r.pin && r.pin[7]) || tr("unnamed net"));
    },
    onBox: (b, note) => { if (note) return N.ask(mid(b), regionName(b), b); boxing(false); region(b); },
    onRedraw: () => { for (const e of gNet.querySelectorAll("[data-px]")) e.setAttribute("r", c.px(+e.dataset.px)); N && N.redraw(); },
  });
  c.ov.append(gNet, gHov, gSel, gBox); keep(card.node); c.el.append(lost, age, card.node); wrap.append(c.el); told(); dated();
  c.hitName = pt => {   // what a comment here is about: the part, else the net of the wire, label or power symbol
    const r = hit(pt), y = r && r.sym != null ? here().syms[r.sym] : null; if (!r || r.sheet != null) return ""; if (y && !y.power) return y.ref;
    const p = y ? y.pins[0] : null, n = y ? p && (nameOf(p[6]) || p[7]) : nameOf(r.g); return n ? "net " + n : "";
  };
  function open(i, then) {
    if (i !== cur) { cur = i; hovKey = ""; gHov.replaceChildren(); index(); layers = [paper(S, here())]; told(); c.swap(here().box, layers, false); N.again(); }
    sheetBtns.forEach((b, k) => b.setAttribute("aria-current", String(k === i))); seeSheet();
    gSel.replaceChildren(); gBox.replaceChildren(); sel.sym = -1; sel.box = null;
    if (net) drawNet(net); else { card.hide(); gNet.replaceChildren(); }
    flag(); then && then();
  }
  // Another version of this schematic, as in boardPane: the same sheet at the same place, with what is selected and the open comment kept.
  async function set(S2) {
    const my = ++turn; if (S2.sha === S.sha) { S = S2; return dated(); }
    const same = () => S2.sheets.findIndex(x => (x.path || "") === (here().path || ""));
    let i, L;
    do { if (L) L.el.remove(); i = same(); L = paper(S2, S2.sheets[Math.max(i, 0)]); await c.ready([L]); } while (my === turn && same() !== i);   // another sheet opened while it loaded
    if (my !== turn) { L.el.remove(); return; }
    const y = here().syms[sel.sym], box = sel.box, name = net, at = netAt, shown = card.open, top = card.node.scrollTop, gone = i < 0 ? shName(here()) : "";
    S = S2; cur = Math.max(i, 0); layers = [L]; hovKey = ""; gHov.replaceChildren(); index(); rowsS(); told(); dated(); find.again(); c.swap(here().box, layers, i >= 0); N.again(); calm = true;
    if (gone) { calm = false; clear(); c.hud.textContent = tr(`Sheet ${gone} isn't in this revision`); return; }
    if (y) { const k = nearest(here().syms, y); if (k >= 0) pickSym(k, shown); else { clear(); c.hud.textContent = tr(`${y.ref} isn't in this revision`); } }
    else if (box) { if (box[0] !== box[2]) region(box, shown); }
    else if (name) { if (S.sheets.some(sh => sh.gnet.includes(name))) netOn(name, shown, null, at); else { clear(); c.hud.textContent = tr(`Net ${name} isn't in this revision`); } }
    else if (gNet.childNodes.length) clear();   // an unnamed net can't be found again
    if (shown) card.node.scrollTop = top; else card.hide();
    calm = false;
  }
  // A net on the sheet: a wide light-blue glow under a solid blue core, its pins and labels dotted, over the faded paper.
  function drawNet(name, g0) {
    const sh = S.sheets[cur]; gNet.replaceChildren(); if (!name && g0 == null) return;
    const gs = new Set(); sh.gnet.forEach((n, g) => { if (name && n === name) gs.add(g); }); if (g0 != null) gs.add(g0);
    const segs = [];
    for (const w of sh.wires) if (gs.has(w[5])) segs.push([w[0], w[1], w[2], w[3]]);
    for (const y of sh.syms) for (const p of y.pins) if (gs.has(p[6])) segs.push([p[2], p[3], p[4], p[5]]);
    const line = (q, a) => s("line", { x1: q[0], y1: q[1], x2: q[2], y2: q[3], ...a });
    const halo = s("g", { stroke: SCH_HALO, "stroke-linecap": "round", "stroke-opacity": ".8" }), core = s("g", { stroke: SCH_NET, fill: SCH_NET, "stroke-linecap": "round" });
    for (const q of segs) { halo.append(line(q, { "stroke-width": 9, "vector-effect": "non-scaling-stroke" })); core.append(line(q, { "stroke-width": .5 })); }
    // each pin and label also gets a ring that keeps its size on screen, so a net that is only labels still shows when zoomed out
    const ring = (x, y) => halo.append(s("circle", { cx: x, cy: y, r: c.px(9), "data-px": 9, fill: SCH_HALO, "fill-opacity": ".55", stroke: SCH_NET, "stroke-width": 1.5, "vector-effect": "non-scaling-stroke" }));
    for (const y of sh.syms) for (const p of y.pins) if (gs.has(p[6])) { ring(p[2], p[3]); core.append(s("circle", { cx: p[2], cy: p[3], r: .55, stroke: "none" })); }
    for (const l of sh.labels) if (gs.has(l.g)) { ring(l.at[0], l.at[1]); core.append(s("circle", { cx: l.at[0], cy: l.at[1], r: .8, stroke: "none" })); }
    gNet.append(halo, core);
    wrap.toggleAttribute("data-net", true);
  }
  // Hover: a faint glow on the wire or pin under the pointer, a dashed box round a symbol.
  let hovKey = "";
  function hover(r) {
    const k = !r ? "" : JSON.stringify([cur, r.sym, r.pin && r.pin[0], r.g, r.sheet]);
    if (k === hovKey) return; hovKey = k; gHov.replaceChildren(); if (!r) return;
    const sh = S.sheets[cur], a = { stroke: SCH_NET, "stroke-opacity": ".35", "stroke-width": 7, "stroke-linecap": "round", "vector-effect": "non-scaling-stroke" };
    const box = b => s("rect", { x: b[0] - .5, y: b[1] - .5, width: b[2] - b[0] + 1, height: b[3] - b[1] + 1, fill: "none", stroke: SCH_NET, "stroke-width": 1.5, "stroke-dasharray": "4 3", "vector-effect": "non-scaling-stroke" });
    if (r.sheet != null) gHov.append(box(sh.sheets[r.sheet].box));
    else if (r.sym != null && !r.pin) { if (sel.sym !== r.sym) gHov.append(box(sh.syms[r.sym].box)); }
    else if (r.pin) gHov.append(s("line", { x1: r.pin[2], y1: r.pin[3], x2: r.pin[4], y2: r.pin[5], ...a }));
    else if (r.g != null) for (const w of sh.wires) if (w[5] === r.g) gHov.append(s("line", { x1: w[0], y1: w[1], x2: w[2], y2: w[3], ...a }));
  }
  const askBtn = text => askButton(st, text, "schematic");
  const onBoard = on => st.pcbPath ? act("Show on board", async () => { await go("board"); const q = st.panes.board; q && on(q); }) : null;
  function netOn(name, withCard, g, at) {   // at: where it was clicked, for a comment on it
    hover(null); net = name; netAt = at || null; sel.sym = -1; sel.box = null; gSel.replaceChildren(); gBox.replaceChildren(); drawNet(name, name ? null : g); flag();
    if (!withCard) return card.hide();
    const where = S.sheets.map((sh, i) => [i, sh.gnet.filter(n => n === name).length, sh]).filter(([, n]) => n && name);
    const pins = []; for (const sh of S.sheets) for (const y of sh.syms) if (!y.power) for (const p of y.pins) if (p[7] === name || (name && sh.gnet[p[6]] === name)) pins.push(y.ref + "." + p[0]);
    card.show({ title: name || "Unnamed net",
      acts: name ? [at && !viewOnly() && act("Comment", () => N.ask(at, "net " + name)), onBoard(q => q.net && q.net(name)), askBtn(() => `net ${name} (${[...new Set(pins)].slice(0, 12).join(", ")}${pins.length > 12 ? "…" : ""}) in ${path}`)] : [],
      details: [pins.length ? [h("h4", null, `${pins.length} pin${pins.length === 1 ? "" : "s"}`), names([...new Set(pins)].sort(nat), p => showPart(p.slice(0, p.lastIndexOf("."))), 60)] : null,
        where.length > 1 ? [h("h4", null, "On sheets"), h("p", { class: "cad-refs" }, where.map(([i, , sh], k) => [k ? ", " : "", link(shName(sh), () => open(i))]))] : null] });
  }
  // A part or a net by its name, on whichever sheet it is.
  const showPart = ref => { const i = here().syms.some(y => y.ref === ref) ? cur : S.sheets.findIndex(sh => sh.syms.some(y => y.ref === ref)); if (i >= 0) turnTo(i, () => { const k = here().syms.findIndex(y => y.ref === ref); pickSym(k); c.near(here().syms[k].box, 90); }); };
  const turnTo = (i, then) => i === cur ? then() : open(i, () => requestAnimationFrame(then));
  function netBox(name) {   // round a net on the sheet shown
    const sh = here(), gs = new Set(sh.gnet.map((n, g) => n === name ? g : -1)), b = [Infinity, Infinity, -Infinity, -Infinity], add = (x, y) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
    for (const w of sh.wires) if (gs.has(w[5])) { add(w[0], w[1]); add(w[2], w[3]); }
    for (const y of sh.syms) for (const p of y.pins) if (gs.has(p[6])) add(p[2], p[3]);
    for (const l of sh.labels) if (gs.has(l.g)) add(l.at[0], l.at[1]);
    return b[0] < Infinity ? [b[0] - 5, b[1] - 5, b[2] + 5, b[3] + 5] : null;
  }
  const showNet = name => { const i = here().gnet.includes(name) ? cur : S.sheets.findIndex(sh => sh.gnet.includes(name)); if (i >= 0) turnTo(i, () => { netOn(name, true); const b = netBox(name); if (b) c.near(b, 90); }); };
  function pickSym(k, withCard = true) {
    const sh = S.sheets[cur], y = sh.syms[k]; sel.sym = k; sel.box = null; gBox.replaceChildren(); net = ""; gNet.replaceChildren(); wrap.removeAttribute("data-net");
    gSel.replaceChildren(s("rect", { x: y.box[0] - .5, y: y.box[1] - .5, width: y.box[2] - y.box[0] + 1, height: y.box[3] - y.box[1] + 1, class: "cad-selbox", "vector-effect": "non-scaling-stroke" }));
    flag(); if (!withCard) return card.hide();
    const pins = y.pins.filter(p => p[7] || sh.gnet[p[6]]);
    const ds = y.props.Datasheet && /^https?:\/\//.test(y.props.Datasheet) ? y.props.Datasheet : null;
    const pinRows = pins.map(p => { const n = p[7] || sh.gnet[p[6]]; return h("li", null, h("span", { class: "meta" }, `${p[0]}${p[1] && p[1] !== "~" && p[1] !== p[0] ? " " + p[1] : ""} `), link(n, () => { net = n; drawNet(n); flag(); })); });
    card.show({ title: [y.ref, " ", h("span", { class: "cad-val" }, y.val)],
      acts: [!viewOnly() && act("Comment", () => N.ask(mid(y.box), y.ref)), onBoard(q => q.focus && q.focus([y.ref])), askBtn(() => `${y.ref} (${[y.val, y.lib].filter(Boolean).join(", ")}) on sheet ${shName(sh)} of ${path}`)],
      details: [h("dl", null, [["Symbol", y.lib], ["Footprint", shortFp(y.fp)], ...Object.entries(y.props).filter(([k2]) => k2 !== "Datasheet"), y.dnp ? ["Fitted", "No (DNP)"] : null].filter(r => r && r[1]).map(([a, b]) => [h("dt", null, a), h("dd", null, b)])),
        ds ? h("a", { class: "cad-link", href: ds, target: "_blank", rel: "noopener noreferrer" }, "Datasheet") : null,
        pins.length ? [h("h4", null, "Pins"), rowsOf(h("ul", { class: "cad-nets" }), pinRows, 30)] : null] });
  }
  const partsIn = b => here().syms.filter(y => !y.power && y.at[0] >= b[0] && y.at[0] <= b[2] && y.at[1] >= b[1] && y.at[1] <= b[3]).map(y => y.ref);
  function region(b, withCard = true) {
    const sh = S.sheets[cur], name = shName(sh); net = ""; sel.sym = -1; gNet.replaceChildren(); gSel.replaceChildren(); wrap.removeAttribute("data-net");
    sel.box = b; gBox.replaceChildren(outline(b));
    flag(); if (!withCard) return card.hide();
    const inside = partsIn(b);
    card.show({ title: "Region", meta: ["Sheet ", name],
      acts: [!viewOnly() && act("Comment", () => N.ask(mid(b), regionName(b), b)), askBtn(() => `the region ${b.map(v => v.toFixed(0)).join(", ")} mm on sheet ${name} of ${path}${inside.length ? " (" + inside.slice(0, 20).join(", ") + ")" : ""}`)],
      details: [inside.length ? [h("h4", null, `${inside.length} part${inside.length === 1 ? "" : "s"}`), names(inside.sort(nat), showPart)] : null] });
    if (!calm) c.clear(b);
  }
  function clear() { net = ""; sel.sym = -1; sel.box = null; gNet.replaceChildren(); gSel.replaceChildren(); gBox.replaceChildren(); card.hide(); wrap.removeAttribute("data-net"); flag(); }
  N = notes2d({ st, view: "sch", go, sheet: () => S.sheets[cur].path || "", targetAt: pt => c.hitName(pt),
    partAt: (ref, near) => { const d = y => Math.hypot(y.at[0] - near[0], y.at[1] - near[1]), y = S.sheets[cur].syms.filter(y => y.ref === ref).sort((a, b) => d(a) - d(b))[0]; return y ? [y.at[0], y.at[1], y.at[2] || 0, ""] : null; },   // a part in several units: the nearest
    called: n => { const r = (n.sheet || "") === (here().path || "") && regionOf(n.target); return r && partsIn(r); },
    onKept: () => { if (sel.box) clear(); }, onShut: () => clear(),
    onOpen: n => { const i = S.sheets.findIndex(sh => (sh.path || "") === (n.sheet || "")); turnTo(i >= 0 ? i : cur, () => {   // as on the board
      clear(); const k = n.target ? here().syms.findIndex(y => y.ref === n.target) : -1, r = regionOf(n.target);
      if (k >= 0) pickSym(k, false); else if (/^net /.test(n.target || "")) netOn(n.target.slice(4), false, null, n.at); else if (r) { region(r, false); return c.near(r, 60); }
      c.near(k >= 0 ? here().syms[k].box : [...n.at, ...n.at], 90); }); } });
  N.attach(c);
  const boxing = on => { c.boxMode = on; boxBtn.setAttribute("aria-pressed", String(on)); c.el.classList.toggle("cad-boxmode", on); };
  const boxBtn = tool("Region", "Mark a region", () => { N.stop(); boxing(!c.boxMode); }, { "aria-pressed": "false" });
  const findBtn = btn("Find a part or a net (/)", "search", () => {}, { "aria-pressed": "false" });
  const find = findRoom({ st, button: findBtn, what: "Part, value or net", none: "No part or net by that name", after: () => { if (!root.hasAttribute("data-wide")) c.el.focus({ preventScroll: true }); },
    items: () => { const parts = new Map(), nets = new Map(), many = S.sheets.length > 1;
      for (const sh of S.sheets) { for (const y of sh.syms) if (!y.power && y.ref && !parts.has(y.ref)) parts.set(y.ref, [y, sh]); for (const n of sh.gnet) if (n) nets.set(n, (nets.get(n) || new Set()).add(sh)); }
      return [...[...parts].sort((a, b) => nat(a[0], b[0])).map(([ref, [y, sh]]) => ({ name: ref, note: [y.val, many ? shName(sh) : ""].filter(Boolean).join(", "), words: y.val + " " + shortFp(y.fp), go: () => showPart(ref) })),
        ...[...nets].sort((a, b) => nat(a[0], b[0])).map(([n, on]) => ({ name: n, note: on.size > 1 ? tr(`net on ${on.size} sheets`) : tr("net"), words: " ", go: () => showNet(n) }))]; } });
  wrap.append(find.node);
  return {
    node: wrap, set, view: c, tools: [N.tool, N.add, findBtn, boxBtn], zoom: zoomOf(c), notes: N, room: name => name === "comments" ? N.toggle(true) : name === "find" && find.show(true), shown: () => { seeSheet(); N.shown(); },
    key: e => { if (findKey(e)) { e.preventDefault(); e.stopPropagation(); return find.show(true); } if (e.key === "Escape" && c.boxMode) { e.preventDefault(); e.stopPropagation(); return boxing(false); } if (N.key(e)) return; if (e.key === "Escape" && wrap.hasAttribute("data-sel")) { e.preventDefault(); e.stopPropagation(); clear(); c.back(); return; } c.key(e); },
    net: name => {   // from the board: open the first sheet the net is on, light it and fit to it
      const i = S.sheets.findIndex(sh => sh.gnet.includes(name)); if (i >= 0) turnTo(i, () => { netOn(name, true); const b = netBox(name); if (b) c.flyBox(b); });
    },
    focus: (refs, at, sheet) => {
      const i = sheet != null ? sheet : refs && refs.length ? S.sheets.findIndex(sh => sh.syms.some(y => y.ref === refs[0])) : cur;
      open(i >= 0 ? i : cur, () => requestAnimationFrame(() => {
        if (refs && refs.length) { const k = S.sheets[cur].syms.findIndex(y => y.ref === refs[0]); if (k >= 0) { pickSym(k); c.near(here().syms[k].box, 90); } }
        if (at) { gBox.replaceChildren(s("circle", { cx: at[0], cy: at[1], r: c.px(14), class: "cad-ring", "vector-effect": "non-scaling-stroke" })); c.fly(at[0], at[1], 90); gBox.firstChild.setAttribute("r", c.px(14)); sel.box = [0, 0, 0, 0]; flag(); }
      }));
    },
  };
}

// ---------- Ask about this ----------
function askButton(st, text, where = "board") {
  if (!st.ask()) return null;
  const b = h("button", { type: "button", class: "btn cad-ask", "data-size": "s" }, "Ask about this");
  b.addEventListener("click", () => st.ask()?.(text(), where));
  return b;
}

// ---------- BOM ----------
/** What JLC could sell when someone last looked (pcb-flow's stock_check.py), from the copy that is open: the folder's, or the merged branch's. Null when nobody has. */
async function stockOf(path, ref, signal) {
  if (S.app.guest || !String(path || "").startsWith("projects/")) return null;
  const j = await getJ(API + "stock?" + new URLSearchParams({ path, ...(ref ? { ref } : {}) }), signal).catch(() => null);
  return Array.isArray(j?.rows) ? { at: j.at, boards: j.boards, by: j.rows.reduce((m, x) => m.get(x.lcsc)?.status && m.get(x.lcsc).status !== "ok" ? m : m.set(x.lcsc, x), new Map()) } : null;   // a part in two rows: the one that is short
}
const some = n => Number(n).toLocaleString("en-US");
const stockSay = x => x.status === "ok" ? `${some(x.available)} at JLC` : x.status === "short" ? `${some(Math.max(0, x.available))} at JLC, needs ${some(x.need)}` : { not_for_sale: "JLC doesn't sell it", not_found: "Not at JLC", mismatch: "Another part at JLC" }[x.status] || "Stock not known";
// The boxes to tick for each line: the parts are here, and they are on the board. Kept with the design's comments (cad.py notes_do), for each ref
// with what its part was then (is), so a ref that is another part now shows no tick. now(kind): the server's last answer, with what is still on its
// way to it on top. One call at a time, so no answer is older than the one before it. A tab made again after a save takes the store over (ticks).
const TICKS = [["have", "Have it"], ["soldered", "Soldered"]];
function tickStore(doc, toast) {
  let got = null, last = Promise.resolve(), unread = null; const sending = [];   // unread: the notice that they couldn't be read, up until they are
  const put = (m, { set, lines }) => { for (const { is, refs } of lines) for (const r of refs) set ? m.set(r, is) : m.delete(r); return m; };
  const next = (f, fail, q) => last = last.then(() => import("./model3d.js")).then(m => f(m.notesApi(doc))).then(t => { got = t; if (unread) unread = unread.remove(); }).catch(e => fail(e.message || e))
    .then(() => { if (q) sending.splice(sending.indexOf(q), 1); T.paint(); });
  const T = { doc, paint() {}, now: kind => got && sending.filter(q => q.kind === kind).reduce(put, new Map(Object.entries(got[kind] || {}))),   // null until the first answer
    load: () => next(a => a.ticks(), why => { unread = toast(tr("The ticks couldn't be read:") + " " + why, "", [tr("Try again"), T.load], { key: "tick", ms: 0 }); }),
    tick(kind, set, lines) { const q = { kind, set, lines }; sending.push(q); T.paint(); return next(a => a.tick(q), why => { toast(tr("That didn't save:") + " " + why, "", null, { key: "tick" }); }, q); } };
  return T;
}
function bomPane(X, st, { go, toast, ticks, stock = null, name: file = "", was = {} }) {   // X: a board, or a schematic when there is no board; was: the filter and the order it had before a save
  let rows;
  if (X.fps) {
    const P = X, m = new Map();
    for (const f of P.fps) {
      if (!f.ref || f.ref.startsWith("#") || /^(H|MH|TP|FID|LOGO|REF\*\*)\d*$/i.test(f.ref) && !f.pads.some(p => p[7])) continue;
      const no = partNo(f.props), k = [f.val, f.fp, no, f.dnp].join("|");
      (m.get(k) || m.set(k, { val: f.val, fp: shortFp(f.fp), part: no, code: shopNo(f.props), dnp: f.dnp, refs: [] }).get(k)).refs.push(f.ref);
    }
    rows = [...m.values()];
  } else {
    const S = X, m = new Map();
    for (const sh of S.sheets) for (const y of sh.syms) {
      if (y.power || !y.ref || y.ref.endsWith("?")) continue;
      const no = partNo(y.props), k = [y.val, y.fp, no, y.dnp].join("|");
      const r = m.get(k) || m.set(k, { val: y.val, fp: shortFp(y.fp), part: no, code: shopNo(y.props), dnp: y.dnp, refs: [] }).get(k);
      if (!r.refs.includes(y.ref)) r.refs.push(y.ref);
    }
    rows = [...m.values()];
  }
  rows.forEach(r => { r.refs.sort(nat); r.is = [r.val, r.fp, r.part].join("|").slice(0, 400); });
  const cut = name => name.split(/(?<=[_-])/).flatMap((x, i) => i ? [h("wbr"), x] : [x]);   // a long name breaks after a _ or a -
  const held = r => stock && !r.dnp && stock.by.get(r.code) || null;
  const shop = r => { const a = h("a", { href: "https://www.lcsc.com/product-detail/" + r.code + ".html", target: "_blank", rel: "noopener noreferrer", title: tr("Open it at LCSC") }, r.code); for (const k of ["click", "keydown"]) a.addEventListener(k, e => e.stopPropagation()); return a; };
  const CELL = { refs: v => h("div", { class: "cad-brefs", title: v.length > 90 ? v : null }, v), fp: cut,
    part: (v, r) => { const x = held(r); return [r.code && v === r.code ? shop(r) : v, (r.code && v !== r.code || x) && h("div", { class: "cad-shop", "data-low": x && x.status !== "ok" ? "" : null, title: x ? x.why : null }, x && x.maker && x.maker + ", ", r.code && v !== r.code && [shop(r), x && ", "], x && tr(stockSay(x)))]; } };
  const COLS = [["refs", "Refs", r => r.refs.join(", ")], ["val", "Value", r => r.val], ["fp", "Footprint", r => r.fp], ["part", "Part", r => r.part], ["qty", "Qty", r => r.refs.length]];
  let { find: wanted = "", by = "refs", dir = 1 } = was, on = [];   // on: the lines shown
  const tbody = h("tbody"), head = h("tr"), told = h("p", { class: "meta cad-bn", role: "status" }), total = rows.reduce((a, r) => a + (r.dnp ? 0 : r.refs.length), 0), off1 = rows.filter(r => r.dnp).length;
  const find = h("input", { type: "search", class: "cad-find", placeholder: tr("Filter the parts"), "aria-label": tr("Filter the parts"), autocomplete: "off", spellcheck: "false" });
  find.addEventListener("input", () => draw()); find.addEventListener("keydown", e => { if (e.key === "Escape" && find.value) { e.preventDefault(); find.value = ""; draw(); } else if (e.key === "Escape") return; e.stopPropagation(); });
  // The boxes. left(kind, r): the refs of a line not ticked yet. A box of several refs, or of several lines, is half ticked while some are.
  const left = (kind, r) => { const m = ticks.now(kind); return m ? r.refs.filter(x => m.get(x) !== r.is) : r.refs; };
  const boxes = [];   // [input, kind, its lines, the count beside it]
  function box(kind, label, name, lines, count = null) {
    const b = h("input", { type: "checkbox", value: "", "aria-label": tr(label) + ": " + name });   // no value: with one, the panel takes Escape for the box's own (design.js onKey)
    b.addEventListener("change", () => press(kind, label, lines())); boxes.push([b, kind, lines, count]);
    const td = h("td", { "data-c": kind }, h("label", { class: "check" }, b, h("span", null, label), count));
    td.addEventListener("click", e => e.stopPropagation()); td.addEventListener("keydown", e => { if (e.key === "Enter") e.stopPropagation(); });   // the row under it opens the board
    return td;
  }
  /** Ticks every line, or takes the ticks off when all of them had one. For more than one line, a notice puts back what was there. */
  function press(kind, label, lines) {
    const had = ticks.now(kind), set = lines.some(r => left(kind, r).length); ticks.tick(kind, set, lines.map(r => ({ is: r.is, refs: r.refs })));
    if (lines.length < 2) return;
    const back = new Map(), off = []; for (const r of lines) for (const x of r.refs) had.has(x) ? back.set(had.get(x), [...back.get(had.get(x)) || [], x]) : off.push(x);
    toast(tr(label) + ": " + tr(set ? `${lines.length} lines ticked` : `${lines.length} lines unticked`), "", [tr("Undo"), () => { if (off.length) ticks.tick(kind, false, [{ is: "", refs: off }]); if (back.size) ticks.tick(kind, true, [...back].map(([is, refs]) => ({ is, refs }))); }], { key: "tick" });
  }
  function paint() {
    table.toggleAttribute("data-off", !ticks.now("have"));   // not known yet: no box rather than an empty one
    for (const [b, kind, lines, count] of boxes) {
      const rs = lines(), refs = rs.reduce((a, r) => a + r.refs.length, 0), miss = rs.flatMap(r => left(kind, r)), some = miss.length > 0 && miss.length < refs;
      b.checked = !miss.length; b.indeterminate = some; b.toggleAttribute("data-mixed", some);
      if (count) count.textContent = `${rs.filter(r => !left(kind, r).length).length}/${rs.length}`; else b.parentNode.title = some ? tr("Not ticked:") + " " + miss.join(", ") : "";
    }
  }
  const all = h("tr", { class: "cad-all" });
  const draw = () => {
    const tick = TICKS.some(([k]) => k === by), f = tick ? r => r.dnp ? 2 : 1 - left(by, r).length / r.refs.length : COLS.find(c => c[0] === by)[2];
    rows.sort((a, b) => dir * (by === "qty" || tick ? f(a) - f(b) : nat(by === "refs" ? a.refs[0] : f(a), by === "refs" ? b.refs[0] : f(b))) || nat(a.refs[0], b.refs[0]));
    head.replaceChildren(...[...TICKS, ...COLS].map(([k, label]) => { const b = h("button", { type: "button", class: "cad-th" }, label); b.addEventListener("click", () => { dir = by === k ? -dir : 1; by = k; draw(); }); return h("th", { "data-c": k, "aria-sort": by === k ? (dir > 0 ? "ascending" : "descending") : null, class: k === "qty" ? "num" : null }, b); }));
    const w = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean); on = rows.filter(r => { const t = [r.refs.join(" "), r.val, r.fp, r.part, r.code, held(r) ? stockSay(held(r)) : ""].join(" ").toLowerCase(); return w.every(x => t.includes(x)); });
    told.textContent = w.length ? on.length ? tr(`${on.length} of ${rows.length} lines`) : tr("No part matches") : tr(`${rows.length} lines, ${total} parts fitted`) + (off1 ? ", " + tr(`${off1} ${off1 === 1 ? "line" : "lines"} left off`) : "");
    boxes.length = 0; const fit = on.filter(r => !r.dnp), name = w.length ? "Lines shown" : "All lines"; all.hidden = fit.length < 2;
    if (!all.hidden) all.replaceChildren(...TICKS.map(([k, label]) => box(k, label, tr(name), () => fit, h("span", { class: "cad-n" }))), h("td", { "data-c": "refs", colspan: COLS.length }, name));
    tbody.replaceChildren(...on.map(r => {
      const say = [r.refs.slice(0, 3).join(", ") + (r.refs.length > 3 ? " +" + (r.refs.length - 3) : ""), r.val].filter(Boolean).join(", ");
      const tr = h("tr", { tabindex: "0", "data-dnp": r.dnp ? "" : null }, TICKS.map(([k, label]) => r.dnp ? h("td", { "data-c": k }) : box(k, label, say, () => [r])), COLS.map(([k, , f]) => { const v = String(f(r) ?? ""); return h("td", { class: k === "qty" ? "num" : null, "data-c": k }, CELL[k] ? CELL[k](v, r) : v); }));
      const goTo = async () => { await go(st.pcbPath ? "board" : "sch"); st.panes[st.tab].focus && st.panes[st.tab].focus(r.refs); };
      tr.addEventListener("click", goTo); tr.addEventListener("keydown", e => { if (e.key === "Enter") goTo(); });
      return tr;
    }));
    paint();
  };
  const table = h("table", { class: "cad-bom" }, h("thead", null, head, all), tbody);
  /** The stock in a line or two: when it was looked up and for how many boards, then each part there isn't enough of. */
  function stockLine() {
    const fit = rows.filter(r => !r.dnp), l = fit.filter(held), low = l.filter(r => held(r).status !== "ok"), on = new Date(stock.at), day = isNaN(on) ? "" : on.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    if (!l.length) return null;
    const said = `${day ? `Stock looked up ${day}` : "Stock looked up"}${stock.boards ? `, for ${stock.boards} ${stock.boards === 1 ? "board" : "boards"}` : ""}: `;
    return h("p", { class: "cad-stock" }, tr(said + (low.length ? `${low.length} of ${l.length} lines couldn't be bought at JLC as they are.` : `JLC had enough for ${l.length === fit.length ? `all ${l.length}` : l.length} lines.`)), l.length < fit.length && " " + tr(`${fit.length - l.length} weren't looked up.`),
      low.length > 0 && h("span", { "data-low": "" }, " " + low.map(r => `${r.refs.slice(0, 3).join(", ")}${r.refs.length > 3 ? " +" + (r.refs.length - 3) : ""}: ${stockSay(held(r))}`).join(". ") + "."));
  }
  /** The whole list as a CSV, in the order it stands in. */
  function download() {
    const q = v => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }, lines = [["Refs", "Qty", "Value", "Footprint", "Part", "LCSC", "Fitted"], ...rows.map(r => [r.refs.join(", "), r.refs.length, r.val, r.fp, r.part, r.code, r.dnp ? "No" : "Yes"])];
    const a = h("a", { href: URL.createObjectURL(new Blob(["\ufeff" + lines.map(l => l.map(q).join(",")).join("\r\n") + "\r\n"], { type: "text/csv" })), download: file.replace(/\.[^.]+$/, "") + "-parts.csv" });
    document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 4000);
  }
  const save = h("button", { type: "button", class: "btn", "data-size": "s", title: tr("Download the list (CSV)") }, tr("Download")); save.addEventListener("click", download);
  find.value = wanted; draw(); ticks.paint = paint;
  return { ticks, kept: () => ({ find: find.value, by, dir }), shown: () => ticks.load(), notes: { load: ticks.load }, node: h("div", { class: "cad-sheet" }, h("div", { class: "cad-bh" }, find, told, save), stock && stockLine(), table) };
}

// ---------- Checks ----------
async function checksPane(st, { signal, go }) {
  const runs = [], rev = st.rev;
  if (st.pcbPath) runs.push(["Board (DRC)", "board", st.pcbPath]);
  if (st.schPath) runs.push(["Schematic (ERC)", "sch", st.schPath]);
  const out = h("div", { class: "cad-sheet" });
  const results = await Promise.all(runs.map(([, , p]) => getJ(API + "checks?" + new URLSearchParams({ path: p, ...(st.own ? { own: 1 } : {}), ...(st.ref ? { ref: st.ref } : {}), ...(rev ? { rev } : {}) }), signal).catch(e => ({ error: String(e.message || e) }))));
  runs.forEach(([label, tab], i) => {
    const r = results[i];
    out.append(h("h4", null, label, " ", h("span", { class: "meta" }, r.error ? "" : r.items.length ? `${r.errors} error${r.errors === 1 ? "" : "s"}, ${r.warnings} warning${r.warnings === 1 ? "" : "s"}` : "clean")));
    if (r.error) { out.append(h("p", { class: "meta" }, "KiCad couldn't run it: ", r.error)); return; }
    const ul = h("ul", { class: "cad-checks" });
    for (const v of r.items.slice(0, 400)) {
      const refs = (v.items || []).map(t => (/\b([A-Z]{1,3}\d{1,4})\b/.exec(t) || [])[1]).filter(Boolean);
      const li = h("li", { "data-sev": v.sev, tabindex: v.at ? "0" : null }, h("span", { class: "cad-sev" }, v.sev), " ", v.text || v.type, (v.items || []).length ? h("span", { class: "meta" }, " ", v.items.join("; ")) : null);
      if (v.at) {
        const goTo = async () => {
          await go(tab); const p = st.panes[tab]; if (!p || !p.focus) return;
          let sheet = null;
          if (tab === "sch" && st.sch) { const sp = String(v.sheet || "/").replace(/\/$/, ""); const all = st.sch.sheets, i = all.findIndex(s2 => s2.path === sp); sheet = Math.max(0, i >= 0 || !sp ? i : all.findIndex(s2 => s2.path.endsWith(sp))); }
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

// ---------- Comments on the 2D views ----------
// The same notes as the 3D view (model3d.js notesApi, /api/cad/notes, ~/kb/cad-notes): one list per design, keyed by the
// board's path (the schematic's when there is no board), so the board, schematic and 3D tabs show the same comments.
// A 2D note is { view: "board" | "sch", target: the ref under it or "", at: [x, y] in mm, sheet: the sheet's path }.
// Pins are drawn in the overlay at a fixed screen size; a click on one opens it in the list. A note made in another tab opens there.
// A comment on a part keeps where the part stood (place), so in every revision its pin goes to where the part is now. partAt(ref, near): that part here.
function notes2d({ st, view, go, sheet = () => "", targetAt = () => "", partAt = () => null, boxOf = () => null, onOpen = () => {}, onShut = () => {}, onKept = () => {}, onAim = () => {}, called = () => null }) {   // called(n): the parts in a region, for its name in the list; onShut: the picked comment was ended or let go; onKept: a comment was saved; onAim: commenting begins
  const doc = notesDoc(st);
  let c = null, api = null, notes = [], sel = 0, aim = !!st.aim, asking = null, loaded = null, left = viewOnly() ? null : draftOf(doc + " " + view);   // asking: the open box { f, at, sheet, area }; left: one half-written when the panel closed
  const g = s("g", { class: "cad-pins" });
  const B = (label, title, fn, extra = {}) => { const b = h("button", { type: "button", class: "m3d-b", title: title || label, ...extra }, label); b.addEventListener("click", fn); return b; };
  const nl = noteList({ here: view, api: () => api, notes: () => notes, set: x => { took(x); draw(); fill(); }, sel: id => { if (id !== undefined) { if (!id && sel) onShut(); sel = id; } return sel; }, open: n => open(n.id), send: () => sendAll(),
    fail: e => { c && (c.hud.textContent = tr("That didn't save:") + " " + (e.message || e)); }, gone: n => shown(n) && !!n.place && !partAt(n.target, n.place), rev: st.goRev, compare: st.goCompare, called, doc,
    empty: finger => finger ? "No comments yet. Press + Comment, then tap a part or drag a box." : "No comments yet. Press + Comment (or C), then click a part or drag a box. Holding Shift does the same." });
  let sender = null; const sendBox = h("div");   // Send to the chat (model3d.js sendRow), made with the notes api
  const side = h("div", { class: "m3d-side cad-notes", hidden: "" },
    h("div", { class: "m3d-side-h" }, h("b", {}, "Comments"), viewOnly() ? null : B("+ Comment", "Comment on the drawing (C)", () => start()), btn("Close", "close", () => toggle(false))),
    nl.node, sendBox);
  const hint = h("div", { class: "m3d-hint", hidden: "" });
  const tool = B("Comments", "Comments pinned to the design", () => { if (aim) { stop(); toggle(true); } else toggle(side.hidden); }, { "aria-pressed": "false" });
  const add = B("+ Comment", "Comment on the drawing (C)", () => aim ? stop() : start(), { "aria-pressed": "false", class: "m3d-b dgn-add", hidden: viewOnly() });
  keep(side);
  const shown = n => n.view === view && n.at && pinned(n, sel) && (view !== "sch" || (n.sheet || "") === sheet());
  const load = () => loaded = (api ? Promise.resolve(api) : import("./model3d.js").then(m => {
      if (api) return api;   // load() can run twice before the import lands: one api, one Send row
      api = m.notesApi(doc);
      sender = m.sendRow({ api, name: st.name || doc.split("/").pop(), path: doc.startsWith("path:") ? doc.slice(5) : "", thread: st.thread || (() => m.threadOf(null)), called, onSent: x => { took(x); draw(); fill(); } });
      sendBox.replaceWith(sender.node); fill();
      return api;
    }))
    .then(a => a.list()).then(n => { took(n); draw(); fill(); }).catch(e => { c && (c.hud.textContent = tr("Comments couldn't be read:") + " " + (e.message || e)); });
  const took = x => { const on = stillPicked(sel, notes, x); notes = x; if (on !== sel) { sel = on; onShut(); } };
  const label = () => paintTool(tool, notes, "Comments pinned to the design");
  const spot = n => n.place ? follow(n.at, n.place, partAt(n.target, n.place)) : n.at;
  function draw() {
    label(); if (!c) return;
    const k = c.px(1);
    g.replaceChildren(...notes.filter(shown).sort((a, b) => (a.id === sel) - (b.id === sel)).map(n => {   // the picked one last, on top of any other on the same part
      const p = s("g", { transform: `translate(${spot(n).join(" ")}) scale(${k})`, class: "cad-pin" + (n.status === "done" ? " done" : stateOf(n) === "fixed" ? " fixed" : "") + (n.id === sel ? " on" : "") },
        s("path", { d: "M0 0 L-6 -10 L6 -10 Z" }), s("circle", { cx: 0, cy: -17, r: 11 }), s("text", { x: 0, y: -13 }, String(n.id)));
      p.append(s("title", {}, (n.target ? n.target + ": " : "") + n.text));
      return p;
    }));
    if (asking && (view !== "sch" || asking.sheet === sheet())) g.append(asking.area ? outline(asking.area) : "", s("g", { transform: `translate(${asking.at[0]} ${asking.at[1]}) scale(${k})`, class: "cad-pin on" },   // where the open box's comment will go
      s("path", { d: "M0 0 L-6 -10 L6 -10 Z" }), s("circle", { cx: 0, cy: -17, r: 11 }), s("text", { x: 0, y: -13 }, "+")));
  }
  /** A comment that was half-written when the panel closed: its box again, at its part, once the drawing it is on is up. */
  function resume() {
    if (!left || !c || !c.W || view === "sch" && (left.sheet || "") !== sheet()) return;
    const d = left; left = null; if (!asking) ask(d.place ? follow(d.at, d.place, partAt(d.target, d.place)) : d.at, d.target, d.area, d.words, d.rev);
  }
  function toggle(on) {
    side.hidden = !on; tool.setAttribute("aria-pressed", String(on)); on ? st.room.open("comments", () => toggle(false)) : st.room.close("comments");
    if (on) { fill(); load(); }
  }
  // Commenting (aim) is on until a comment is kept, or C, the button or Escape. The list and the card step aside (cad.css
  // .cad-aim), so any spot can be clicked. st.aim carries it from tab to tab.
  const aimOn = () => { st.aim = aim; add.setAttribute("aria-pressed", String(aim)); hint.hidden = !aim; if (c) { c.el.classList.toggle("cad-aim", aim); c.aim = aim; } };
  function start() { if (viewOnly()) return toggle(true); onAim(); aim = true; hint.textContent = tr(touch() ? "Tap a part or drag a box. Press + Comment again to stop." : "Click a part or drag a box. Esc stops."); aimOn(); if (c) c.el.focus({ preventScroll: true }); }
  function stop() { aim = false; aimOn(); }
  const back = () => asking ? asking.f._shut() : stop();   // Escape: the open box first (its own cancel: the words are let go too), then commenting itself
  hint._shut = back;   // the panel's Escape (ui/preview.js) comes here, wherever the focus is
  function ask(at, target, area = null, words = "", rev = st.at()) {   // area: the box dragged for it, drawn while the words are written; words: what was typed before the panel closed; rev: what it is about, whatever is shown by the time it is added
    if (viewOnly()) return toggle(true);
    const on = view === "sch" ? sheet() : "", text = asking ? asking.f.words() : words, stood = target ? partAt(target, at) : null;   // aimed again with words in the box: they come along
    const shut = () => { f.remove(); asking = null; draw(); c.el.focus({ preventScroll: true }); };
    const name = titleOf({ target, sheet: on }, called), f = noteBox({ title: name || (view === "sch" ? "Schematic" : "Board"), place: name && name !== tr("Region") ? "Comment on " + name : "Comment", text, cancel: shut, send: sendAll, kept: { key: doc + " " + view, at: { at, target, area, sheet: on, place: stood, rev } },
      save: async words => {
        if (!api) await load();
        notes = await api.add({ view, target: target || "", at: [+at[0].toFixed(3), +at[1].toFixed(3)], sheet: on, text: words, area, place: stood, rev });
        sel = notes.length ? notes[notes.length - 1].id : 0; shut(); stop(); onKept(); if (side.hidden) toggle(true); else fill(); nl.show();
      } });
    keep(f); if (asking) asking.f.remove();
    asking = { f, at, sheet: on, area, target }; draw(); c.el.append(f); clear(); if (!words) f.focus();
  }
  // The open box stays clear of what it is about (placeBox), and where there is no room for both the drawing moves down under it. Again when
  // the view changes size, as a phone's keyboard makes it do.
  function clear() {
    if (!asking || !c.W) return;
    const { f, at, area, target } = asking, on = !area && target && boxOf(target), m = area || (on ? [Math.min(on[0], at[0]), Math.min(on[1], at[1]), Math.max(on[2], at[0]), Math.max(on[3], at[1])] : [at[0], at[1], at[0], at[1]]), pin = area ? 0 : 30, [l, t] = c.toPx(m[0], m[1]), [r, b] = c.toPx(m[2], m[3]);   // 30: the pin stands on its point
    const strip = placeBox(f, c.el, [l, t - pin, r, b]); if (strip) c.showIn(m, strip[0] + pin, strip[1]);
  }
  async function sendAll() { if (side.hidden) toggle(true); if (!api) await load(); fill(); sender.send(); }
  async function open(id) {
    if (loaded) await loaded;   // opened from another tab right after this one was made: wait for its list
    const n = notes.find(x => x.id === id); if (!n) return;
    sel = id;
    if (n.view !== view) {   // made in another tab: open it there
      const to = n.view === "sch" ? "sch" : n.view === "board" ? "board" : "3d";
      await go(to); const q = st.panes[to];
      if (q && q.notes) q.notes.open(id); else if (q && q.select && n.target) q.select(n.target);
      return;
    }
    if (side.hidden) toggle(true); draw(); fill(); nl.show(); onOpen({ ...n, get at() { return n.at && shown(n) ? spot(n) : n.at; } });   // read once its sheet is open
  }
  function fill() {
    if (side.hidden) return;
    nl.paint(); if (sender) sender.paint(notes);
  }
  const N = {
    add, tool, open, load, ask, toggle, stop,
    shown() { if (!!st.aim !== aim) st.aim ? start() : stop(); resume(); return load(); },
    notes: () => notes, pins: () => g.childNodes.length, aiming: () => aim,
    attach(cv) { c = cv; c.aim = aim; c.ov.append(g); c.el.append(side, hint); aim ? start() : aimOn(); draw(); new ResizeObserver(() => { resume(); clear(); }).observe(c.el); },
    redraw: () => { draw(); resume(); },
    again: () => { draw(); fill(); },   // another version or sheet is up: which parts it has
    // A click: with note (Shift, or commenting is on) it places a comment, else one on a pin opens it. True when it took the click.
    click(pt, note) {
      if (note) { ask(pt, targetAt(pt)); return true; }
      const k = c.px(1);
      for (const n of notes.filter(shown)) { const [x, y] = spot(n); if (Math.hypot(pt[0] - x, pt[1] - (y - 17 * k)) <= 12 * k) { open(n.id); return true; } }
      return false;
    },
    key(e) {
      const on = (e.key === "c" || e.key === "C") && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!on && !(e.key === "Escape" && (aim || asking))) return false;
      e.preventDefault(); e.stopPropagation(); if (!on) back(); else if (!e.repeat) aim ? stop() : start();
      return true;
    },
  };
  load();
  return N;
}

// ---------- 3D ----------
// The board as KiCad builds it in 3D (cad.py pcb_glb: kicad-cli pcb export glb, with the parts' models, copper, mask and silk),
// turned in the three.js viewer (model3d.js): parts tree, explode, move, section, comments. The first open of a board takes a few seconds; then it's cached by the files' hash.
// A newer save is built off the screen and shown from where you were looking, the same part selected.
// last: the model from before the last save comes first, marked older, when the newest isn't made yet. Its Real look is the one it had, and it isn't ray-traced.
// A board with none may come without its copper first, marked part too (cad.py glb_first).
async function board3dPane(st, { signal, go, was, last = false }) {
  const m = await import("./model3d.js");
  const which = { path: st.pcbPath, ...(st.ref ? { ref: st.ref } : {}), ...(st.rev ? { rev: st.rev } : {}) }, r = await m.boardMesh(which, signal, last);
  const miss = [r.blocks ? `${r.blocks} part${r.blocks === 1 ? "" : "s"} drawn as ${r.blocks === 1 ? "a plain block" : "plain blocks"}` : "", r.missing_n ? `${r.missing_n} part model${r.missing_n === 1 ? "" : "s"} not found` : ""].filter(Boolean).map(x => tr(x)).join(" · ");
  let tried = false;
  const v = m.viewer(m.glbUrl(r), { name: st.pcbPath.split("/").pop(), info: miss, big: r.size > 8e6, bytes: r.size, doc: "path:" + st.pcbPath.replace(/^\/+/, ""), thread: st.thread, ask: st.ask, from: was && was.at ? was.at() : null, still: was && was.at, rev: st.at, onRev: st.goRev, onCompare: st.goCompare, room: st.room,
    realFirst: true, real: async () => {
      if (r.older && !r.look) throw Error("the last model has no Real look");   // the newest gets one
      const q = await m.boardLook(which, r, tried), url = f => API + "bin?" + new URLSearchParams({ key: q.key, f }); tried = true;
      const ray = async (view, step, who, stop) => { const p = await m.mesh({ ...which, key: q.key, who, ray: view, step }, stop); return p.f ? { src: url(p.f), more: p.more } : p.busy ? p : null; };
      return { ...q, top: url(q.top), bot: url(q.bot), ray: q.ray && ray };
    },
    onAim: on => { st.aim = on; },
    onNote: async n => { await go(n.view); const q = st.panes[n.view]; if (q && q.notes) q.notes.open(n.id); } });   // a board or schematic comment opens in its tab
  v.node.classList.add("cad-3d");
  if (was) await v.ready;
  if (!was && st.marks && st.marks.refs.length) v.select(st.marks.refs[0], false);   // a link's #mark=U3 picks that part here too, the whole board still in view
  return { node: v.node, older: !!r.older, part: !!r.part, tools: v.tools, zoom: v.zoom, key: v.key, at: v.at, notes: { open: id => v.openNote(id), load: () => v.loadNotes() }, V: v, room: name => v.room(name), shown: () => { v.comment(!!st.aim); v.loadNotes(); } };   // a 3D comment opened from the board or schematic list
}
