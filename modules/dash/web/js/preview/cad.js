// KiCad boards and schematics in the side panel (thread 11281131e5a7). Read only: look, find, point and ask; nothing here edits a file.
// KiCad draws every layer and sheet (kicad-cli, dash.py /api/cad/svg, cached by the files' hash); cad.py reads the file for what
// can be pointed at (parts, pads, nets, tracks, wires, labels). The canvas shows KiCad's own drawing, so it looks like KiCad.
// Tabs: Board · Schematic · BOM · Checks (DRC and ERC, run by kicad-cli). Click a part for its card, a track or wire for its net;
// The box tool marks a region. + Comment (or C) turns on commenting, Shift comments without it. "Ask about this" puts a reference in the chat box. An agent can link a file with
// #mark=U3,R5&net=GND to point at parts and a net; the person dismisses it.
// Pan: drag. Zoom: wheel or pinch, about the pointer. F fits, Esc clears. During a gesture the stage moves by a CSS transform; when
// it stops, the drawings are laid out again at the new size (viewport-sized, so memory stays flat at any zoom).
import { h, s, tr } from "../core/dom.js";
import { icon } from "../ui/icons.js";
import { noteBox, touch } from "./notebox.js";
import { noteList, stateOf, paintTool, follow } from "./notelist.js";
import { revBar } from "./revisions.js";
import { compareView } from "./compare.js";

const API = "/api/cad/";
const COL = { "F.Cu": "#C83434", "B.Cu": "#4D7FC4", "In1.Cu": "#7FC87F", "In2.Cu": "#CE7D2C", "In3.Cu": "#4FCBCB", "In4.Cu": "#DBCF56",
  "F.SilkS": "#F2EDA1", "B.SilkS": "#E8B2A7", "F.Mask": "#D864FF", "B.Mask": "#02FFEE", "Edge.Cuts": "#D0D2CD", "F.CrtYd": "#FF26E2",
  "B.CrtYd": "#26E9FF", "F.Fab": "#AFAFAF", "B.Fab": "#585D84", "Cmts.User": "#5994DC", "Dwgs.User": "#C2C2C2", "F.Paste": "#B4A0A0", "B.Paste": "#00C2C2" };
const ALPHA = { "F.Mask": .4, "B.Mask": .4, "F.Paste": .5, "B.Paste": .5 };
const rank = id => id === "Edge.Cuts" ? 90 : id === "F.Cu" ? 50 : id === "B.Cu" ? 10 : /^In(\d+)\.Cu$/.test(id) ? 40 - +id.slice(2, -3) / 2
  : id.startsWith("B.") ? { "B.Fab": 1, "B.CrtYd": 2, "B.SilkS": 3, "B.Mask": 4, "B.Paste": 5 }[id] ?? 6
  : id.startsWith("F.") ? { "F.Mask": 55, "F.Paste": 56, "F.SilkS": 60, "F.CrtYd": 62, "F.Fab": 63 }[id] ?? 64 : 70;
const BOARD_BG = "#001023", PAPER = "#F5F4EF", HI = "#FFFFFF", MARK = "#FFB000";
const light = (hex, k = .45) => "#" + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + 255 * k).toString(16).padStart(2, "0")).join("");
const SCH_NET = "#0A84FF", SCH_HALO = "#9CD0FF";
const CAP_Z = 400;   // px per mm at the closest zoom
const pathOf = it => it.kb || `files/${it.id}/${it.name}`;
const thread = it => it.thread || (/^#comms\/([^/?]+)/.exec(location.hash) || [])[1] && decodeURIComponent(/^#comms\/([^/?]+)/.exec(location.hash)[1]);
// A comment on a marked region keeps its corners in the words, so opening it marks the region again.
const regionName = b => `region ${b[0].toFixed(1)}, ${b[1].toFixed(1)} to ${b[2].toFixed(1)}, ${b[3].toFixed(1)} mm`;
const regionOf = t => { const m = /^region (-?[\d.]+), (-?[\d.]+) to (-?[\d.]+), (-?[\d.]+) mm$/.exec(t || ""); return m && m.slice(1).map(Number); };
const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const shortFp = fp => String(fp || "").split(":").pop();
const said = async r => { if (r.ok) return r.json(); let m = ""; try { m = (await r.json()).error || ""; } catch {} throw new Error(m || "the server said " + r.status); };
const getJ = (u, signal) => fetch(u, { cache: "no-store", signal }).then(said);
const btn = (label, ic, on, extra = {}) => { const b = h("button", { type: "button", class: "cad-ib", title: label, "aria-label": label, ...extra }, icon(ic)); b.addEventListener("click", on); return b; };

const POLL = 3000;                             // how often an open design asks whether it was saved
const EVERY = { "3d": 45000, checks: 30000 };  // these take KiCad a while, so a design saved over and over redraws them no more often than this (ms)

/** The viewer for one KiCad file: a node that fills the panel body and loads itself. A project's design stays live: each save is drawn out
 *  of sight and put in place of the old one, with the view, the layers and the selection as they were. An older revision stays put. */
export function cadView(it, { signal } = {}) {
  const path = pathOf(it), isPcb = /\.kicad_pcb$/i.test(it.name);
  const root = h("div", { class: "cad", "data-tab": isPcb ? "board" : "sch" });
  const tabs = h("div", { class: "cad-tabs", role: "tablist" }), tools = h("div", { class: "cad-tools" });
  const body = h("div", { class: "cad-body" });
  const st = { pcb: null, sch: null, pcbPath: isPcb ? path : null, schPath: isPcb ? null : path, panes: {}, tab: null, marks: parseMarks(it.mark), thread: () => thread(it), name: it.name,
    rev: null, revName: () => { const e = st.rev && bar && bar.entry(st.rev); return st.rev ? tr(e && e.n ? `revision ${e.n}` : "an older revision") + ` (${st.rev})` : ""; } };   // rev: the older revision shown, null while the newest is followed
  // A file sent in a post is a copy that never changes: no bar, nothing to follow.
  let now = null, follow = "", first = true;   // now: the design as last heard of (designs.py state), follow: the save being shown
  const bar = it.kb ? revBar({ state: () => now, load: () => getJ(API + "history?path=" + encodeURIComponent(path), signal), pick: rev => goRev(rev), compare: (a, b) => compare(a, b) }) : null;
  function goRev(rev) { st.rev = rev && rev !== "draft" ? rev : null; if (!st.rev && now && now.settled) follow = now.sig; say(); bring(st.tab); }
  if (bar) { st.goRev = goRev; st.goCompare = (a, b) => compare(a, b); }
  root.append(h("div", { class: "cad-top" }, tabs, tools), ...(bar ? [bar.node] : []), body);

  const TABS = [["board", "Board"], ["3d", "3D"], ["sch", "Schematic"], ["bom", "BOM"], ["checks", "Checks"]];
  function drawTabs() {
    if (first) return;   // the other file (board or schematic) is known once the first one is in
    const has = k => k === "board" || k === "3d" ? st.pcbPath : k === "sch" ? st.schPath : true, on = st.cmp ? st.cmp.tab : st.tab;
    tabs.replaceChildren(...TABS.filter(([k]) => has(k) && (!st.cmp || k === "board" || k === "sch")).map(([k, label]) => {
      const b = h("button", { type: "button", role: "tab", class: "cad-tab", "aria-selected": String(on === k), "data-k": k }, label);
      b.addEventListener("click", () => st.cmp ? compare(st.cmp.a, st.cmp.b, k) : show(k)); return b;
    }));
  }
  const ver = () => st.rev ? "r:" + st.rev : "s:" + follow;   // the version the open tab should show
  const live = () => !st.rev || !!st.cmp && !st.cmp.b;     // the newest is on the screen, alone or as one side of two
  // One version's board or schematic: { data, ver }. The last few are kept, so stepping back and forth is quick.
  const got = new Map();
  function load(kind, rev = st.rev) {
    const v = rev ? "r:" + rev : "s:" + follow, key = kind + " " + v, was = got.get(key);
    if (was) { got.delete(key); got.set(key, was); return was; }
    const q = new URLSearchParams({ path: kind === "pcb" ? st.pcbPath : st.schPath }); if (rev) q.set("rev", rev);
    const p = getJ(API + kind + "?" + q, signal).then(data => {
      if (data.sch) st.schPath = data.sch; if (data.pcb) st.pcbPath = data.pcb;
      if (rev || !data.design) return { data, ver: v };
      now = data.design; if (live()) follow = now.sig;
      const r = { data, ver: "s:" + now.sig }; got.delete(key); got.set(kind + " " + r.ver, Promise.resolve(r)); say(); return r;
    }).catch(e => { got.delete(key); throw e; });
    got.set(key, p); while (got.size > 6) got.delete(got.keys().next().value);
    return p;
  }
  const loadPcb = async () => { const r = await load("pcb"); st.pcb = r.data; return r; };
  const loadSch = async () => { const r = await load("sch"); st.sch = r.data; return r; };
  // Each makes its tab: { node, ver, … }. set(data) puts another version in place; without one the tab is made again (was: the tab as it stands).
  const PANES = {
    board: async () => { const r = await loadPcb(); return { ...boardPane(r.data, st, { it, path: st.pcbPath, root, go: show }), ver: r.ver, load: loadPcb }; },
    sch: async () => { const r = await loadSch(); return { ...schPane(r.data, st, { it, path: st.schPath, root, go: show }), ver: r.ver, load: loadSch }; },
    bom: async () => { const r = await (st.pcbPath ? loadPcb() : loadSch()); return { ...bomPane(r.data, st, { go: show }), ver: r.ver }; },
    checks: async () => { const v = ver(); return { ...await checksPane(st, { signal, go: show }), ver: v }; },
    "3d": async was => { const v = ver(); return { ...await board3dPane(st, { signal, go: show, was }), ver: v }; },
  };
  const WAIT = { board: "Opening in KiCad…", sch: "Opening in KiCad…", bom: "Opening in KiCad…", checks: "Running KiCad's checks…", "3d": "Building the board in 3D…" };

  // Brings a tab to the version wanted: made the first time, changed in place after that. One at a time per tab, and round again when the
  // version moved on meanwhile. A save KiCad can't open leaves the last good drawing up; a revision it can't open says so over the tab.
  function bring(k) {
    const p = st.panes[k]; if (!p) return Promise.resolve();
    return p.job ||= (async () => {
      for (let n = 0; n < 20; n++) {
        const v = ver(); if (p.ver === v) { cover(p, ""); p.bad = ""; break; } if (p.bad === v) break;
        if (p.node && st.rev !== p.rev) p.el.setAttribute("data-wait", ""); if (n) say();
        try {
          const rev = st.rev;
          if (p.node && p.set) { const r = await p.load(); await p.set(r.data); p.ver = r.ver; }
          else {
            const top = p.node ? p.node.scrollTop : 0; Object.assign(p, await PANES[k](p.node ? p : null)); p.el.replaceChildren(p.node); p.node.scrollTop = top;
            if (st.tab === k) { tools.replaceChildren(...(p.tools || [])); p.shown && p.shown(); }
          }
          p.rev = rev; p.done = Date.now(); p.fails = 0;
        } catch (e) {
          if (e.name === "AbortError") return;
          p.bad = v; p.badAt = Date.now(); p.fails = (p.fails || 0) + 1; p.why = String(e.message || e);
          if (ver() === v && (!p.node || st.rev)) cover(p, st.rev ? p.why : tr("KiCad couldn't open it:") + " " + p.why);
        }
        p.el.removeAttribute("data-wait");
      }
    })().finally(() => { p.job = null; p.el.removeAttribute("data-wait"); if (first) { first = false; } drawTabs(); say(); });
  }
  function cover(p, text) {
    if (p.over) p.over.remove(); p.over = null; if (!text) return;
    p.over = h("p", { class: "cad-load cad-over meta" }, text); p.node ? p.el.append(p.over) : p.el.replaceChildren(p.over);
  }
  async function show(k) {
    st.tab = k; root.dataset.tab = k; drawTabs(); tools.replaceChildren();
    for (const [n, p] of Object.entries(st.panes)) p.el.hidden = n !== k;
    let p = st.panes[k];
    if (!p) { const el = h("div", { class: "cad-pane", "data-k": k }, h("p", { class: "cad-load meta" }, first ? ["Opening ", it.name, " in KiCad…"] : WAIT[k])); body.append(el); p = st.panes[k] = { el }; }
    else if (p.tools) { tools.replaceChildren(...p.tools); p.shown && p.shown(); }
    const job = bring(k); say();
    if (!p.node) await job;   // a tab that is up already can be used while a newer version loads
  }
  // Two revisions as one drawing (compare.js), over the tabs while it is open. a: the older one, b: the newer, null for the newest, which
  // is then followed as it is saved. tab: board or sch.
  let cmp = null;
  function compare(a, b, tab = st.cmp ? st.cmp.tab : st.pcbPath && st.tab !== "sch" ? "board" : "sch") {
    cmp ||= compareView({ canvas, keep, svg: (sha, f) => `${API}svg?key=${encodeURIComponent(sha)}&f=${encodeURIComponent(f)}`, tint: id => COL[id] || "#9AA", bg: BOARD_BG, paper: PAPER,
      load: async (k, rev) => (await load(k === "board" ? "pcb" : "sch", rev)).data, revs: () => bar.revs(), onPick: (x, y) => compare(x, y), onClose: () => {
        const at = st.cmp.tab; st.cmp = null; cmp.node.remove(); root.removeAttribute("data-cmp"); show(st.tab === "sch" || st.tab === "board" ? at : st.tab); bar.focus(); } });
    if (now && now.settled && !b) follow = now.sig;
    st.cmp = { a, b, tab, sig: b ? "" : follow, tries: 0 }; root.setAttribute("data-cmp", ""); if (!cmp.node.isConnected) root.append(cmp.node);
    drawTabs(); tools.replaceChildren(); return cmp.open(tab, a, b);
  }
  // While one side is the newest, a save is compared as it comes in. One that couldn't be read is tried again a few times: it may have been the machine.
  async function again() {
    const s = st.cmp; if (!s || s.b || s.job || s.sig === follow && !s.bad) return;
    if (s.sig !== follow) s.tries = 0; else if (s.tries > 3 || Date.now() - s.badAt < 15000 * 2 ** s.tries) return;
    s.sig = follow; s.job = true; s.bad = !(await cmp.refresh()); s.job = false; if (s.bad) { s.tries++; s.badAt = Date.now(); }
  }
  // The bar's words: which revision, and what is going on when the drawing isn't that one yet.
  function say() {
    if (!bar) return;
    const p = st.panes[st.tab], v = ver(), late = p && p.node && p.ver !== v;
    bar.paint(st.rev, !late ? "" : p.bad === v ? (st.rev ? "" : "KiCad can't open the newest save, so this is the last good one") : p.job ? (st.rev ? "Drawing it…" : "Drawing the newest…") : "Catching up shortly…", !late ? "" : p.bad === v ? "bad" : "busy");
    if (late && p.bad === v) bar.node.title = p.why; else bar.node.removeAttribute("title");
  }
  // While it is open and in view, the design is asked for its state every few seconds; a whole new save is brought in.
  const doc = () => "path:" + String(st.pcbPath || st.schPath || "").replace(/^\/+/, "");   // what its comments are kept under (notes2d)
  let miss = 0, seen = false, noted = "";   // noted: when its comments last changed, and the revision they are named by
  async function poll() {
    if (root.isConnected) seen = true; else if (seen) return;
    if (seen && !document.hidden && !first) {
      try {
        now = await getJ(API + "state?" + new URLSearchParams({ path, doc: doc() }), signal); miss = 0;
        const p = st.panes[st.tab]; const mark = now.notes ? `${now.notes} ${now.n} ${!!now.draft}` : ""; if (mark !== noted && p && p.notes && p.notes.load) { noted = mark; p.notes.load(); } if (live() && now.settled) follow = now.sig;
        if (st.cmp) again(); else {
        if (p && p.bad && p.bad === ver() && !st.rev && Date.now() - p.badAt > Math.min(15000 * 2 ** p.fails, 300000)) p.bad = "";   // it may have been the machine, not the file
        if (p && !(p.node && p.rev === st.rev && Date.now() - (p.done || 0) < (EVERY[st.tab] || 0))) bring(st.tab);
        }
        say();
      } catch (e) { if (e.name === "AbortError") return; miss++; }
    }
    setTimeout(poll, Math.min(POLL * 2 ** miss, 60000));
  }
  show(isPcb ? "board" : "sch"); if (bar) setTimeout(poll, POLL);
  // Escape clears what is selected first (preview.js leaves Escape to us while data-sel is set), then a second one closes the panel.
  const onKey = e => {
    if (!root.isConnected) { removeEventListener("keydown", onKey); return; }
    if (e.target.closest && e.target.closest("input,textarea,[contenteditable]")) return;
    if (st.cmp) return cmp.key(e);
    if (bar && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "[" || e.key === "]")) { e.preventDefault(); bar.step(e.key === "[" ? 1 : -1); return; }
    if (bar && e.key === "Escape" && bar.close()) { e.preventDefault(); e.stopPropagation(); return; }
    const p = st.panes[st.tab]; if (!p || !p.key) return;
    p.key(e);
  };
  addEventListener("keydown", onKey);
  root._cad = { st, ver, now: () => now, bring: () => bring(st.tab), compare, cmp: () => cmp && cmp.state() };   // for tests
  return root;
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
function canvas(box, { bg, layers, onClick, onHover, onBox, onRedraw, home = null }) {   // home: the box F shows first (a sheet's content), before the whole page
  let [bx, by, bw, bh] = box;
  const view = h("div", { class: "cad-view", tabindex: "0", style: `background:${bg}` });
  const stage = h("div", { class: "cad-stage" }), ov = s("svg", { class: "cad-ov", xmlns: "http://www.w3.org/2000/svg" });
  const hud = h("div", { class: "cad-hud", "aria-live": "polite" });
  stage.append(...layers.map(L => L.el), ov); view.append(stage, hud);
  const c = { z: 1, tx: 0, ty: 0, zc: 1, txc: 0, tyc: 0, W: 0, H: 0, fz: 1, boxMode: false, aim: false, el: view, ov, hud };   // aim: commenting is on, so a click or a drag comments instead of picking or panning
  let timer = 0;
  // Laid out: the stage covers the view and half again on each side; each drawing is placed by its mask or background.
  function commit() {
    c.zc = c.z; c.txc = c.tx; c.tyc = c.ty;
    const W = c.W, H = c.H, ox = c.tx + W / 2, oy = c.ty + H / 2;
    Object.assign(stage.style, { left: -W / 2 + "px", top: -H / 2 + "px", width: 2 * W + "px", height: 2 * H + "px", transform: "none", transformOrigin: `${W / 2}px ${H / 2}px` });
    for (const L of layers) {
      const at = L.at || [[bx, by, bw, bh]], size = at.map(b => `${b[2] * c.z}px ${b[3] * c.z}px`).join(), pos = at.map(b => `${ox + (b[0] - bx) * c.z}px ${oy + (b[1] - by) * c.z}px`).join();   // at: where each of its drawings lies (compare.js), else over the whole box
      if (L.mask) Object.assign((L.in || L.el).style, { maskSize: size, webkitMaskSize: size, maskPosition: pos, webkitMaskPosition: pos });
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
  let at = null, all = false;   // at: where the last fit left the view, all: it showed the whole page
  const still = () => !!at && at[0] === c.z && at[1] === c.tx && at[2] === c.ty;   // nobody has moved since
  c.fit = (page = !!home && still() && !all) => {   // F again on a sheet shows the whole page
    if (!c.W || !c.H) return;
    c.fz = Math.min(c.W / bw, c.H / bh) * .94; const b = !page && home && home();
    if (b) { c.z = Math.min(c.fz * 6, Math.min(c.W / (b[2] - b[0] || 1), c.H / (b[3] - b[1] || 1)) * .92); c.tx = c.W / 2 - ((b[0] + b[2]) / 2 - bx) * c.z; c.ty = c.H / 2 - ((b[1] + b[3]) / 2 - by) * c.z; }
    else { c.z = c.fz; c.tx = (c.W - bw * c.z) / 2; c.ty = (c.H - bh * c.z) / 2; }
    at = [c.z, c.tx, c.ty]; all = !b; commit();
  };
  // Another version of the drawing, or another sheet, in the same canvas. ready() loads its layers out of sight; swap() then changes
  // over in one frame: every millimetre stays where it was on screen, and a view that still shows the fit is fitted to the new one.
  c.ready = async ls => {
    const seen = ls.filter(L => !L.el.hidden), rest = ms => new Promise(r => setTimeout(r, ms));
    for (const L of ls) L.el.classList.add("cad-next");
    stage.prepend(...ls.map(L => L.el));
    await Promise.race([Promise.all(seen.flatMap(L => L.srcs || [L.src]).map(src => new Promise(r => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = i.onerror = r; i.src = src; }))), rest(10000)]);
    await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), rest(120)]);
  };
  c.swap = (box2, ls, keep = true) => {
    const fit = keep && still(), dx = (box2[0] - bx) * c.z, dy = (box2[1] - by) * c.z;
    for (const L of layers) if (!ls.includes(L)) L.el.remove();
    for (const L of ls) L.el.classList.remove("cad-next");
    ov.before(...ls.map(L => L.el)); layers = ls; [bx, by, bw, bh] = box2;
    c.tx += dx; c.ty += dy; if (g && !g.pinch) { g.tx += dx; g.ty += dy; }   // a drag under way goes on from here
    if (c.W) c.fz = Math.min(c.W / bw, c.H / bh) * .94;
    if (fit) c.fit(all); else if (keep || !c.W) commit(); else c.fit(false);
  };
  // The height the open list of comments leaves free: on a phone it is a sheet over the foot of the drawing (cad.css).
  const free = () => { const l = c.W <= 640 && view.querySelector(".m3d-notes:not([hidden]),.cad-notes:not([hidden])"); return l ? Math.max(c.H - l.offsetHeight, c.H * .25) : c.H; };
  let pending = null;   // a place asked for before the view had a size: shown instead of the first fit
  c.fly = (x, y, span = 12) => {   // center (x, y) with about span mm across
    if (!c.W) { const q = span * .35; pending = [x - q, y - q, x + q, y + q]; return; }
    const H = free(), z = clampZ(Math.min(c.W, H) / Math.max(span, 1)); c.z = z; c.tx = c.W / 2 - (x - bx) * z; c.ty = H / 2 - (y - by) * z; commit();
  };
  // Fit a box into the part of the view the open card leaves free (on wide views the card sits over the right edge).
  c.flyBox = b => { if (!c.W) { pending = b; return; } const cd = view.querySelector(".cad-card:not([hidden])"), r = cd && c.W > 640 ? cd.offsetWidth + 16 : 0, W = c.W - r, H = free();
    const z = clampZ(Math.min(W / (b[2] - b[0] || 1), H / (b[3] - b[1] || 1)) * .7); c.z = z; c.tx = W / 2 - ((b[0] + b[2]) / 2 - bx) * z; c.ty = H / 2 - ((b[1] + b[3]) / 2 - by) * z; commit(); };
  // Bring a box into the strip from view y a to b, zooming out only when it is taller than the strip.
  c.showIn = (m, a, b) => {
    const z = clampZ(Math.min(c.z, (b - a) / (m[3] - m[1] || 1e-6))); c.tx += (c.W / 2 - c.tx) * (1 - z / c.z); c.z = z;
    c.ty = (a + b) / 2 - ((m[1] + m[3]) / 2 - by) * z; commit();
  };
  let fitted = false;
  new ResizeObserver(() => {
    const r = view.getBoundingClientRect(); if (!r.width || !r.height) return;
    const was = c.W; c.W = r.width; c.H = r.height;
    if (!fitted) { fitted = true; if (pending) { c.flyBox(pending); pending = null; } else c.fit(false); } else if (still()) c.fit(all); else { if (was) { c.tx += (c.W - was) / 2; } c.fz = Math.min(c.W / bw, c.H / bh) * .94; commit(); }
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
  view.addEventListener("pointerdown", e => {
    if (e.button !== 0 && e.button !== 1 && e.pointerType === "mouse") return;
    view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = view.getBoundingClientRect();
    if (pts.size === 2) { noBox(); const [a, b] = [...pts.values()]; g = { pinch: true, d: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2 - r.left, my: (a[1] + b[1]) / 2 - r.top }; return; }
    const pan = e.button === 1, note = !pan && (e.shiftKey || c.aim);
    g = { x: e.clientX, y: e.clientY, tx: c.tx, ty: c.ty, moved: false, pan, note, box: !pan && (note || c.boxMode) && onBox, at: c.toMM(e.clientX, e.clientY) };
  });
  view.addEventListener("pointermove", e => {
    view.classList.toggle("cad-shift", e.shiftKey);   // the cursor says a click would comment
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
    if (e.type !== "pointerup") noBox();
    else if (g && !g.moved) { if (onClick && !g.pan) onClick(c.toMM(e.clientX, e.clientY), g.note); }
    else if (g && g.box && rect) { const b = c.toMM(e.clientX, e.clientY); noBox(); onBox([Math.min(g.at[0], b[0]), Math.min(g.at[1], b[1]), Math.max(g.at[0], b[0]), Math.max(g.at[1], b[1])], g.note); }
    g = null;
  };
  view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
  view.addEventListener("pointerleave", () => onHover && onHover(null));
  view.addEventListener("dblclick", e => { if (c.aim || e.shiftKey) return; const r = view.getBoundingClientRect(); c.zoomAt(e.clientX - r.left, e.clientY - r.top, 2); });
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
function boardPane(P, st, { it, path, root, go }) {   // P: the version shown; set() puts another one in its place
  const eye = new Map();   // layer id -> shown or not, as chosen here; it holds from one version to the next
  const drawLayers = X => [...X.layers_drawn].sort((a, b) => rank(a.id) - rank(b.id)).map(L => {
    const src = `${API}svg?key=${encodeURIComponent(X.sha)}&f=${encodeURIComponent(L.file)}`, url = `url("${src}")`;
    const el = h("div", { class: "cad-l", "data-id": L.id, style: `background:${COL[L.id] || "#9AA"};opacity:${ALPHA[L.id] || 1};mask-image:${url};-webkit-mask-image:${url}` });
    el.hidden = !(eye.has(L.id) ? eye.get(L.id) : L.on); return { ...L, el, src, mask: true };
  });
  let layers = drawLayers(P), lname, G;
  const vis = id => !!layers.find(L => L.id === id && !L.el.hidden);
  const cuVis = i => vis(lname[i]);
  // what can be pointed at
  function index() {
    lname = P.layers.map(l => l.id); G = grid(2);
    P.fps.forEach((f, i) => { G.add(f.box, ["f", i]); f.pads.forEach((p, j) => G.add([p[1] - p[3] / 2, p[2] - p[4] / 2, p[1] + p[3] / 2, p[2] + p[4] / 2], ["p", i, j])); });
    P.tracks.forEach((t, i) => G.add([Math.min(t[0], t[2]) - t[4], Math.min(t[1], t[3]) - t[4], Math.max(t[0], t[2]) + t[4], Math.max(t[1], t[3]) + t[4]], ["t", i]));
    P.vias.forEach((v, i) => G.add([v[0] - v[2] / 2, v[1] - v[2] / 2, v[0] + v[2] / 2, v[1] + v[2] / 2], ["v", i]));
  }
  index();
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
  const gHoles = s("g", { class: "cad-holes" }), gNet = s("g", { class: "cad-net" }), gHov = s("g", { class: "cad-hov" }), gSel = s("g", { class: "cad-sel" }), gMark = s("g", { class: "cad-mark" }), gBox = s("g", { class: "cad-box" });
  const holes = () => { gHoles.replaceChildren();
    for (const f of P.fps) for (const p of f.pads) if (p[8] > 0) gHoles.append(s("circle", { cx: p[1], cy: p[2], r: p[8] / 2 }));
    for (const v of P.vias) gHoles.append(s("circle", { cx: v[0], cy: v[1], r: v[3] / 2 })); };
  holes(); gHoles.setAttribute("fill", BOARD_BG);
  const sel = { fp: -1, pad: null, net: 0, at: null, box: null };
  const card = h("div", { class: "cad-card", hidden: true });
  const markBar = h("div", { class: "cad-markbar", hidden: true });
  let N = null;   // comments (notes2d)
  const c = canvas(P.box, {
    bg: BOARD_BG, layers,
    onClick: (pt, note) => { if (N && N.click(pt, note)) return; const r = hit(pt, c); hover(null); if (!r) return clear(); if (r.fp != null) pick(r.fp, r.pad); else netOn(r.net, true, pt); },
    onHover: (pt) => {
      if (!pt) { c.hud.textContent = ""; hover(null); return; }
      const r = hit(pt, c); c.el.style.cursor = r ? "pointer" : ""; hover(r);
      c.hud.textContent = !r ? "" : r.fp != null ? [P.fps[r.fp].ref, P.fps[r.fp].val, r.pad != null ? tr(`pad ${P.fps[r.fp].pads[r.pad][0]}`) + (P.nets[r.net] ? " · " + P.nets[r.net] : "") : ""].filter(Boolean).join(" · ") : (P.nets[r.net] || tr("no net"));
    },
    onBox: (b, note) => note ? N.ask(mid(b), regionName(b), b) : region(b),
    onRedraw: () => { for (const l of halos) l.setAttribute("stroke-width", +l.dataset.w + c.px(2.5)); N && N.redraw(); },
  });
  c.ov.append(gHoles, gNet, gHov, gSel, gMark, gBox);
  keep(markBar); keep(card); c.el.append(markBar, card);
  N = notes2d({ st, view: "board", go,
    partAt: ref => { const f = P.fps.find(f => f.ref === ref); return f ? [f.at[0], f.at[1], f.at[2] || 0, String(f.side || "").slice(0, 1)] : null; },
    targetAt: pt => { const r = hit(pt, c); return !r ? "" : r.fp != null ? P.fps[r.fp].ref : (r.track != null || r.via != null) && P.nets[r.net] ? "net " + P.nets[r.net] : ""; },
    onOpen: n => {
      const i = n.target ? P.fps.findIndex(f => f.ref === n.target) : -1, net = /^net /.test(n.target || "") ? P.nets.indexOf(n.target.slice(4)) : -1, r = regionOf(n.target);
      if (i >= 0) pick(i); else if (net > 0) netOn(net, true, n.at); else if (r) { region(r); return c.flyBox(r); }
      c.fly(n.at[0], n.at[1], 12);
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
      if (p[8] > 0) holes.append(s("circle", { cx: p[1], cy: p[2], r: p[8] / 2 }));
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
    hover(null); sel.net = net || 0; sel.fp = -1; sel.at = at; gSel.replaceChildren(); drawNet(gNet, sel.net, HI);
    root.toggleAttribute("data-net", !!sel.net); flag();
    if (withCard && sel.net) netCard(sel.net, at); else if (!sel.net) card.hidden = true;
  }
  function pick(i, pad) {
    const f = P.fps[i]; sel.fp = i; sel.pad = pad ?? null; sel.net = pad != null ? f.pads[pad][7] : 0;
    partNets(f); root.setAttribute("data-net", "");
    gSel.replaceChildren(s("rect", { x: f.box[0], y: f.box[1], width: f.box[2] - f.box[0], height: f.box[3] - f.box[1], class: "cad-selbox", "vector-effect": "non-scaling-stroke" }),
      ...f.pads.map(p => padShape(p, { class: "cad-selpad", "vector-effect": "non-scaling-stroke", "data-on": p === f.pads[pad] ? "" : null })));
    partCard(f, pad); flag();
  }
  // A part's nets: each faintly (planes left out: they'd cover the board), the chosen one bright.
  function partNets(f) {
    drawNet(gNet, 0, HI);
    for (const n of new Set(f.pads.map(p => p[7]).filter(Boolean))) if (n !== sel.net && !P.zones.some(z => z.net === n)) drawNet(gNet, n, HI, { faint: true });
    if (sel.net) { const g2 = s("g"); gNet.append(g2); drawNet(g2, sel.net, HI); }
  }
  function clear() { sel.fp = -1; sel.net = 0; sel.box = null; gSel.replaceChildren(); gNet.replaceChildren(); gBox.replaceChildren(); card.hidden = true; root.removeAttribute("data-net"); flag(); }
  const flag = () => root.toggleAttribute("data-sel", sel.fp >= 0 || !!sel.net || !!sel.box || !markBar.hidden);
  const fpNets = f => { const m = new Map(); for (const p of f.pads) if (p[7] && P.nets[p[7]]) (m.get(P.nets[p[7]]) || m.set(P.nets[p[7]], []).get(P.nets[p[7]])).push(p[0]); return m; };
  function partCard(f, pad) {
    const nets = fpNets(f), rows = [["Footprint", shortFp(f.fp)], ["Side", f.side === "B" ? "Bottom" : "Top"], ...Object.entries(f.props).filter(([k]) => k !== "Datasheet"), f.dnp ? ["Fitted", "No (DNP)"] : null].filter(Boolean);
    const ds = f.props.Datasheet && /^https?:\/\//.test(f.props.Datasheet) ? f.props.Datasheet : null;
    const netList = h("ul", { class: "cad-nets" }, [...nets].slice(0, 24).map(([n, pins]) => {
      const b = h("button", { type: "button", class: "cad-link", "aria-pressed": String(P.nets[sel.net] === n) }, n);
      b.addEventListener("click", () => { const id = P.nets.indexOf(n); sel.net = id; partNets(f); root.setAttribute("data-net", ""); flag(); netList.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); });
      return h("li", null, b, h("span", { class: "meta" }, " ", pins.length > 4 ? pins.length + " pads" : "pad " + pins.join(", ")));
    }), nets.size > 24 ? h("li", { class: "meta" }, `and ${nets.size - 24} more`) : null);
    fillCard(h("h3", null, f.ref, " ", h("span", { class: "cad-val" }, f.val)),
      h("dl", null, rows.map(([k, v]) => [h("dt", null, k), h("dd", null, v)])),
      ds ? h("a", { class: "cad-link", href: ds, target: "_blank", rel: "noopener noreferrer" }, "Datasheet") : null,
      nets.size ? [h("h4", null, "Nets"), netList] : null,
      h("p", { class: "cad-acts" }, linkBtn("Comment", () => N.ask([(f.box[0] + f.box[2]) / 2, (f.box[1] + f.box[3]) / 2], f.ref)),
        st.schPath ? linkBtn("Show in schematic", async () => { await go("sch"); const q = st.panes.sch; q && q.focus && q.focus([f.ref]); }) : null),
      askBtn(() => `${f.ref} (${[f.val, shortFp(f.fp), f.side === "B" ? "bottom" : "top"].filter(Boolean).join(", ")})${pad != null ? ` pad ${f.pads[pad][0]}${P.nets[f.pads[pad][7]] ? " on " + P.nets[f.pads[pad][7]] : ""}` : ""} on ${path}`));
  }
  const onNet = net => { const t = P.tracks.find(x => x[6] === net), v = t ? null : P.vias.find(x => x[4] === net), f = t || v ? null : P.fps.find(x => x.pads.some(p => p[7] === net)); return t ? mid(t) : v ? [v[0], v[1]] : f ? f.at : mid(P.box); };
  function netCard(net, at) {
    const name = P.nets[net], parts = new Map(); let len = 0, n = 0;
    for (const t of P.tracks) if (t[6] === net) { len += Math.hypot(t[2] - t[0], t[3] - t[1]); n++; }
    for (const f of P.fps) for (const p of f.pads) if (p[7] === net) (parts.get(f.ref) || parts.set(f.ref, []).get(f.ref)).push(p[0]);
    const vias = P.vias.filter(v => v[4] === net).length, planes = new Set();
    for (const z of P.zones) if (z.net === net) for (const [l] of z.fill || []) planes.add(String(lname[l] || l));
    fillCard(h("h3", null, name || "No net"),
      h("dl", null, h("dt", null, "Pads"), h("dd", null, String([...parts.values()].reduce((a, b) => a + b.length, 0))), h("dt", null, "Tracks"), h("dd", null, `${n} · ${len.toFixed(1)} mm`), h("dt", null, "Vias"), h("dd", null, String(vias)), planes.size ? [h("dt", null, "Planes"), h("dd", null, [...planes].join(", "))] : null),
      h("p", { class: "cad-acts" }, linkBtn("Comment", () => N.ask(at || onNet(net), "net " + name)), linkBtn("Zoom to net", () => { const b = netBox(net); if (b) c.flyBox(b); }), name && st.schPath ? linkBtn("Show in schematic", async () => { await go("sch"); const q = st.panes.sch; q && q.net && q.net(name); }) : null),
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
      h("p", { class: "cad-acts" }, linkBtn("Comment", () => N.ask(mid(b), regionName(b)))),
      askBtn(() => `the region ${where} on ${path}${inside.length ? " (" + inside.slice(0, 20).join(", ") + (inside.length > 20 ? "…" : "") + ")" : ""}`));
    flag();
  }
  function fillCard(...kids) {
    const x = btn("Close", "close", () => { card.hidden = true; clear(); });
    card.replaceChildren(x, ...kids.flat().filter(Boolean)); card.hidden = false;
  }
  const askBtn = text => askButton(it, () => text() + (st.rev ? ", " + st.revName() : ""), "board");
  const linkBtn = (label, on) => { const b = h("button", { type: "button", class: "cad-link" }, label); b.addEventListener("click", on); return b; };

  // An agent's marks (#mark=U3,R5&net=GND): amber, until dismissed.
  function marks(fly = true) {
    const m = st.marks; gMark.replaceChildren(); if (!m) { markBar.hidden = true; flag(); return; }
    const found = m.refs.map(r => P.fps.find(f => f.ref === r)).filter(Boolean), net = m.net ? P.nets.indexOf(m.net) : -1;
    for (const f of found) gMark.append(s("rect", { x: f.box[0] - .3, y: f.box[1] - .3, width: f.box[2] - f.box[0] + .6, height: f.box[3] - f.box[1] + .6, class: "cad-markbox", "vector-effect": "non-scaling-stroke" }));
    if (net > 0) { const g = s("g"); drawNet(g, net, MARK); gMark.append(g); }
    if (!found.length && net <= 0) { markBar.hidden = true; flag(); return; }
    const x = btn("Dismiss", "close", () => { st.marks = null; marks(); });
    markBar.replaceChildren(h("span", null, "Marked: ", [...found.map(f => f.ref), net > 0 ? "net " + m.net : null].filter(Boolean).join(", ")), x);
    markBar.hidden = false; flag();
    const bb = found.length ? [Math.min(...found.map(f => f.box[0])), Math.min(...found.map(f => f.box[1])), Math.max(...found.map(f => f.box[2])), Math.max(...found.map(f => f.box[3]))] : null;
    if (bb && fly) requestAnimationFrame(() => requestAnimationFrame(() => c.flyBox(bb)));
  }

  // The layer list: KiCad's layers with an eye each, folded to a strip until opened.
  const list = h("div", { class: "cad-layers", hidden: true });
  const rowsL = () => list.replaceChildren(h("h4", null, "Layers"), ...[...layers].sort((a, b) => rank(b.id) - rank(a.id)).map(L => {
    const b = h("button", { type: "button", class: "cad-lrow", "aria-pressed": String(!L.el.hidden) }, h("i", { style: `background:${COL[L.id] || "#9AA"}` }), L.name.replace(/^User\./, ""));
    b.addEventListener("click", () => { L.el.hidden = !L.el.hidden; eye.set(L.id, !L.el.hidden); b.setAttribute("aria-pressed", String(!L.el.hidden)); if (sel.fp >= 0) partNets(P.fps[sel.fp]); else if (sel.net) drawNet(gNet, sel.net, HI); });
    return b;
  }));
  rowsL();
  const layersBtn = btn("Layers", "layers", () => { list.hidden = !list.hidden; layersBtn.setAttribute("aria-pressed", String(!list.hidden)); }, { "aria-pressed": "false" });
  const boxBtn = btn("Mark a region", "marquee", () => { c.boxMode = !c.boxMode; boxBtn.setAttribute("aria-pressed", String(c.boxMode)); }, { "aria-pressed": "false" });
  const fitBtn = btn("Fit (F)", "fit", () => c.fit());
  const node = h("div", { class: "cad-split" }, list, c.el);
  if (st.marks) marks();
  // Another version of this board: loaded out of sight, then put in place with the view, the layers, what is selected (found again by
  // its name) and an open comment as they were. What the new version no longer has is let go.
  let turn = 0;
  async function set(P2) {
    const my = ++turn; if (P2.sha === P.sha) { P = P2; return; }
    const next = drawLayers(P2); await c.ready(next);
    if (my !== turn) { for (const L of next) L.el.remove(); return; }
    const f = P.fps[sel.fp], pad = f && sel.pad != null ? f.pads[sel.pad] : null, net = P.nets[sel.net] || "", box = sel.box, at = sel.at, open = !card.hidden, top = card.scrollTop;
    for (const L of next) if (eye.has(L.id)) L.el.hidden = !eye.get(L.id);   // chosen while it loaded
    P = P2; layers = next; hovKey = ""; gHov.replaceChildren(); index(); holes(); rowsL(); c.swap(P.box, layers);
    if (f) { const i = nearest(P.fps, f), k = i >= 0 && pad ? P.fps[i].pads.findIndex(p => p[0] === pad[0]) : -1; if (i >= 0) pick(i, k >= 0 ? k : undefined); else { clear(); c.hud.textContent = tr(`${f.ref} isn't in this version`); } }
    else if (box) { if (box[0] !== box[2]) region(box); }
    else if (sel.net) { const n = P.nets.indexOf(net); if (n > 0) netOn(n, open, at); else { clear(); c.hud.textContent = tr(`Net ${net} isn't in this version`); } }
    if (!open) card.hidden = true; else card.scrollTop = top;
    if (st.marks) marks(false);
  }
  return {
    node, set, view: c, tools: [N.add, N.tool, boxBtn, layersBtn, fitBtn], notes: N, shown: () => N.shown(),
    key: e => { if (N.key(e)) return; if (e.key === "Escape" && root.hasAttribute("data-sel")) { e.preventDefault(); e.stopPropagation(); if (sel.fp >= 0 || sel.net || sel.box || !card.hidden) clear(); else if (!markBar.hidden) { st.marks = null; marks(); } return; } c.key(e); },
    net: name => { const id = P.nets.indexOf(name); if (id > 0) { netOn(id, true); const b = netBox(id); if (b) requestAnimationFrame(() => requestAnimationFrame(() => c.flyBox(b))); } },
    focus: (refs, at) => {   // from BOM or Checks
      if (refs && refs.length) { const fs = refs.map(r => P.fps.findIndex(f => f.ref === r)).filter(i => i >= 0); if (fs.length) { st.marks = { refs, net: "" }; marks(); if (fs.length === 1) pick(fs[0]); } }
      if (at) { gBox.replaceChildren(s("circle", { cx: at[0], cy: at[1], r: c.px(14), class: "cad-ring", "vector-effect": "non-scaling-stroke" })); requestAnimationFrame(() => { c.fly(at[0], at[1], 8); gBox.firstChild && gBox.firstChild.setAttribute("r", c.px(14)); }); sel.box = [at[0], at[1], at[0], at[1]]; flag(); }
    },
  };
}

// ---------- Schematic ----------
function schPane(S, st, { it, path, root, go }) {   // S: the version shown; set() puts another one in its place. One canvas for every sheet
  let cur = 0, net = "", netAt = null, N = null, G, turn = 0;
  const side = h("nav", { class: "cad-sheets", "aria-label": "Sheets" });
  const wrap = h("div", { class: "cad-split" }, side), card = h("div", { class: "cad-card", hidden: true });
  const gNet = s("g", { class: "cad-snet" }), gHov = s("g", { class: "cad-hov" }), gSel = s("g", { class: "cad-sel" }), gBox = s("g", { class: "cad-box" });
  const shName = sh => sh.name === "Root" ? (sh.title || "Top") : sh.name;
  const here = () => S.sheets[cur];
  const paper = (X, sh) => { const src = `${API}svg?key=${encodeURIComponent(X.sha)}&f=${encodeURIComponent(sh.file)}`; return { el: h("div", { class: "cad-l cad-paper", style: `background-image:url("${src}")` }), src, mask: false }; };
  let sheetBtns = [];
  const rowsS = () => {
    side.hidden = S.sheets.length < 2;
    sheetBtns = S.sheets.map((sh, i) => { const b = h("button", { type: "button", class: "cad-lrow", "aria-current": String(i === cur) }, shName(sh)); b.addEventListener("click", () => open(i)); return b; });
    side.replaceChildren(h("h4", null, "Sheets"), ...sheetBtns);
  };
  const sel = { sym: -1, box: null };
  const flag = () => root.toggleAttribute("data-sel", sel.sym >= 0 || !!net || !!sel.box);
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
    for (const y of sh.syms) add(...y.box); for (const x of sh.sheets) add(...x.box); for (const w of sh.wires) add(w[0], w[1], w[2], w[3]); for (const l of sh.labels) add(l.at[0], l.at[1], l.at[0], l.at[1]);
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
      if (r.sym != null && !r.pin && !sh.syms[r.sym].power) return pickSym(r.sym);
      if (r.sym != null && sh.syms[r.sym].power && !r.pin) { const p = sh.syms[r.sym].pins[0]; if (p) return netOn(nameOf(p[6]) || p[7], true, null, pt); }
      netOn(nameOf(r.g) || (r.pin && r.pin[7]) || "", true, r.g, pt);
    },
    onHover: pt => {
      if (!pt) { c.hud.textContent = ""; hover(null); return; }
      const sh = here(), r = hit(pt); c.el.style.cursor = r ? "pointer" : ""; hover(r);
      c.hud.textContent = !r ? "" : r.sheet != null ? tr(`Sheet ${sh.sheets[r.sheet].name}`) : r.sym != null && !r.pin ? [sh.syms[r.sym].ref.replace(/^#/, ""), sh.syms[r.sym].val].join(" · ") : (r.pin ? tr(`${sh.syms[r.sym].ref} pin ${r.pin[0]}${r.pin[1] && r.pin[1] !== "~" ? " (" + r.pin[1] + ")" : ""}`) + " · " : "") + (nameOf(r.g) || (r.pin && r.pin[7]) || tr("unnamed net"));
    },
    onBox: (b, note) => note ? N.ask(mid(b), regionName(b), b) : region(b),
    onRedraw: () => { for (const e of gNet.querySelectorAll("[data-px]")) e.setAttribute("r", c.px(+e.dataset.px)); N && N.redraw(); },
  });
  c.ov.append(gNet, gHov, gSel, gBox); keep(card); c.el.append(card); wrap.append(c.el);
  c.hitName = pt => {   // what a comment here is about: the part, else the net of the wire, label or power symbol
    const r = hit(pt), y = r && r.sym != null ? here().syms[r.sym] : null; if (!r || r.sheet != null) return ""; if (y && !y.power) return y.ref;
    const p = y ? y.pins[0] : null, n = y ? p && (nameOf(p[6]) || p[7]) : nameOf(r.g); return n ? "net " + n : "";
  };
  function open(i, then) {
    if (i !== cur) { cur = i; hovKey = ""; gHov.replaceChildren(); index(); layers = [paper(S, here())]; c.swap(here().box, layers, false); }
    sheetBtns.forEach((b, k) => b.setAttribute("aria-current", String(k === i)));
    gSel.replaceChildren(); gBox.replaceChildren(); sel.sym = -1; sel.box = null;
    if (net) drawNet(net); else { card.hidden = true; gNet.replaceChildren(); }
    flag(); then && then();
  }
  // Another version of this schematic, as in boardPane: the same sheet at the same place, with what is selected and the open comment kept.
  async function set(S2) {
    const my = ++turn; if (S2.sha === S.sha) { S = S2; return; }
    const same = () => S2.sheets.findIndex(x => (x.path || "") === (here().path || ""));
    let i, L;
    do { if (L) L.el.remove(); i = same(); L = paper(S2, S2.sheets[Math.max(i, 0)]); await c.ready([L]); } while (my === turn && same() !== i);   // another sheet opened while it loaded
    if (my !== turn) { L.el.remove(); return; }
    const y = here().syms[sel.sym], box = sel.box, name = net, at = netAt, shown = !card.hidden, top = card.scrollTop, gone = i < 0 ? shName(here()) : "";
    S = S2; cur = Math.max(i, 0); layers = [L]; hovKey = ""; gHov.replaceChildren(); index(); rowsS(); c.swap(here().box, layers, i >= 0);
    if (gone) { clear(); c.hud.textContent = tr(`Sheet ${gone} isn't in this version`); return; }
    if (y) { const k = nearest(here().syms, y); if (k >= 0) pickSym(k); else { clear(); c.hud.textContent = tr(`${y.ref} isn't in this version`); } }
    else if (box) { if (box[0] !== box[2]) region(box); }
    else if (name) { if (S.sheets.some(sh => sh.gnet.includes(name))) netOn(name, shown, null, at); else { clear(); c.hud.textContent = tr(`Net ${name} isn't in this version`); } }
    else if (gNet.childNodes.length) clear();   // an unnamed net can't be found again
    if (!shown) card.hidden = true; else card.scrollTop = top;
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
    root.toggleAttribute("data-net", true);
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
  const askBtn = text => askButton(it, () => text() + (st.rev ? ", " + st.revName() : ""), "schematic");
  const linkBtn = (label, on) => { const b = h("button", { type: "button", class: "cad-link" }, label); b.addEventListener("click", on); return b; };
  const onBoard = on => st.pcbPath ? linkBtn("Show on board", async () => { await go("board"); const q = st.panes.board; q && on(q); }) : null;
  function netOn(name, withCard, g, at) {   // at: where it was clicked, for a comment on it
    hover(null); net = name; netAt = at || null; sel.sym = -1; gSel.replaceChildren(); drawNet(name, name ? null : g); flag();
    if (!withCard) return;
    const where = S.sheets.map((sh, i) => [i, sh.gnet.filter(n => n === name).length, sh]).filter(([, n]) => n && name);
    const pins = []; for (const sh of S.sheets) for (const y of sh.syms) if (!y.power) for (const p of y.pins) if (p[7] === name || (name && sh.gnet[p[6]] === name)) pins.push(y.ref + "." + p[0]);
    fillCard(h("h3", null, name || "Unnamed net"),
      pins.length ? [h("h4", null, `${pins.length} pin${pins.length === 1 ? "" : "s"}`), h("p", { class: "cad-refs" }, [...new Set(pins)].slice(0, 60).join(", "), pins.length > 60 ? "…" : "")] : null,
      where.length > 1 ? [h("h4", null, "On sheets"), h("p", { class: "cad-refs" }, where.map(([i, , sh], k) => { const b = h("button", { type: "button", class: "cad-link" }, shName(sh)); b.addEventListener("click", () => open(i)); return [k ? ", " : "", b]; }))] : null,
      name ? h("p", { class: "cad-acts" }, at ? linkBtn("Comment", () => N.ask(at, "net " + name)) : null, onBoard(q => q.net && q.net(name))) : null,
      name ? askBtn(() => `net ${name} (${[...new Set(pins)].slice(0, 12).join(", ")}${pins.length > 12 ? "…" : ""}) in ${path}`) : null);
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
      h("p", { class: "cad-acts" }, linkBtn("Comment", () => N.ask([(y.box[0] + y.box[2]) / 2, (y.box[1] + y.box[3]) / 2], y.ref)), onBoard(q => q.focus && q.focus([y.ref]))),
      askBtn(() => `${y.ref} (${[y.val, y.lib].filter(Boolean).join(", ")}) on sheet ${shName(sh)} of ${path}`));
    flag();
  }
  function region(b) {
    const sh = S.sheets[cur]; sel.box = b; gBox.replaceChildren(s("rect", { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], class: "cad-region", "vector-effect": "non-scaling-stroke" }));
    const inside = sh.syms.filter(y => !y.power && y.at[0] >= b[0] && y.at[0] <= b[2] && y.at[1] >= b[1] && y.at[1] <= b[3]).map(y => y.ref);
    const name = shName(sh);
    fillCard(h("h3", null, "Region"), h("p", { class: "meta" }, "Sheet ", name),
      inside.length ? [h("h4", null, `${inside.length} part${inside.length === 1 ? "" : "s"}`), h("p", { class: "cad-refs" }, inside.slice(0, 40).join(", "))] : null,
      h("p", { class: "cad-acts" }, linkBtn("Comment", () => N.ask(mid(b), regionName(b)))),
      askBtn(() => `the region ${b.map(v => v.toFixed(0)).join(", ")} mm on sheet ${name} of ${path}${inside.length ? " (" + inside.slice(0, 20).join(", ") + ")" : ""}`));
    flag();
  }
  function clear() { net = ""; sel.sym = -1; sel.box = null; gNet.replaceChildren(); gSel.replaceChildren(); gBox.replaceChildren(); card.hidden = true; root.removeAttribute("data-net"); flag(); }
  function fillCard(...kids) { card.replaceChildren(btn("Close", "close", clear), ...kids.flat().filter(Boolean)); card.hidden = false; }
  N = notes2d({ st, view: "sch", go, sheet: () => S.sheets[cur].path || "", targetAt: pt => c.hitName(pt),
    partAt: (ref, near) => { const d = y => Math.hypot(y.at[0] - near[0], y.at[1] - near[1]), y = S.sheets[cur].syms.filter(y => y.ref === ref).sort((a, b) => d(a) - d(b))[0]; return y ? [y.at[0], y.at[1], y.at[2] || 0, ""] : null; },   // a part in several units: the nearest
    onOpen: n => { const i = S.sheets.findIndex(sh => (sh.path || "") === (n.sheet || "")); const fly = () => { const k = n.target ? S.sheets[cur].syms.findIndex(y => y.ref === n.target) : -1; const r = regionOf(n.target); if (k >= 0) pickSym(k); else if (/^net /.test(n.target || "")) netOn(n.target.slice(4), true, null, n.at); else if (r) { region(r); return c.flyBox(r); } c.fly(n.at[0], n.at[1], 60); }; if (i >= 0 && i !== cur) open(i, () => requestAnimationFrame(fly)); else fly(); } });
  N.attach(c);
  const boxBtn = btn("Mark a region", "marquee", () => { c.boxMode = !c.boxMode; boxBtn.setAttribute("aria-pressed", String(c.boxMode)); }, { "aria-pressed": "false" });
  const fitBtn = btn("Fit (F)", "fit", () => c.fit());
  return {
    node: wrap, set, view: c, tools: [N.add, N.tool, boxBtn, fitBtn], notes: N, shown: () => N.shown(),
    key: e => { if (N.key(e)) return; if (e.key === "Escape" && root.hasAttribute("data-sel")) { e.preventDefault(); e.stopPropagation(); clear(); return; } c.key(e); },
    net: name => {   // from the board: open the first sheet the net is on, light it and fit to it
      const i = S.sheets.findIndex(sh => sh.gnet.includes(name)); if (i < 0) return;
      open(i, () => requestAnimationFrame(() => { netOn(name, true); const sh = S.sheets[cur], gs = new Set(sh.gnet.map((n, g) => n === name ? g : -1)), b = [Infinity, Infinity, -Infinity, -Infinity];
        const add = (x, y) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
        for (const w of sh.wires) if (gs.has(w[5])) { add(w[0], w[1]); add(w[2], w[3]); }
        for (const y of sh.syms) for (const p of y.pins) if (gs.has(p[6])) add(p[2], p[3]);
        for (const l of sh.labels) if (gs.has(l.g)) add(l.at[0], l.at[1]);
        if (b[0] < Infinity) c.flyBox([b[0] - 5, b[1] - 5, b[2] + 5, b[3] + 5]); }));
    },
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
// A part's order number, under whichever of its usual names the design has it: the maker's, else the shop's.
const MAKER = /^(mpn|mfr\.? ?part.*|manufacturer[ _]?part.*|part ?(number|no\.?))$/i, SHOP = /^(lcsc|jlc|jlcpcb|digi-?key|mouser)\b/i;
const partNo = p => { const e = Object.entries(p); return (e.find(([k]) => MAKER.test(k)) || e.find(([k]) => SHOP.test(k)) || [])[1] || ""; };
function bomPane(X, st, { go }) {   // X: a board, or a schematic when there is no board
  let rows;
  if (X.fps) {
    const P = X, m = new Map();
    for (const f of P.fps) {
      if (!f.ref || f.ref.startsWith("#") || /^(H|MH|TP|FID|LOGO|REF\*\*)\d*$/i.test(f.ref) && !f.pads.some(p => p[7])) continue;
      const no = partNo(f.props), k = [f.val, f.fp, no, f.dnp].join("|");
      (m.get(k) || m.set(k, { val: f.val, fp: shortFp(f.fp), part: no, dnp: f.dnp, refs: [] }).get(k)).refs.push(f.ref);
    }
    rows = [...m.values()];
  } else {
    const S = X, m = new Map();
    for (const sh of S.sheets) for (const y of sh.syms) {
      if (y.power || !y.ref || y.ref.endsWith("?")) continue;
      const no = partNo(y.props), k = [y.val, y.fp, no, y.dnp].join("|");
      const r = m.get(k) || m.set(k, { val: y.val, fp: shortFp(y.fp), part: no, dnp: y.dnp, refs: [] }).get(k);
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
  const runs = [], rev = st.rev;
  if (st.pcbPath) runs.push(["Board (DRC)", "board", st.pcbPath]);
  if (st.schPath) runs.push(["Schematic (ERC)", "sch", st.schPath]);
  const out = h("div", { class: "cad-sheet" });
  const results = await Promise.all(runs.map(([, , p]) => getJ(API + "checks?path=" + encodeURIComponent(p) + (rev ? "&rev=" + encodeURIComponent(rev) : ""), signal).catch(e => ({ error: String(e.message || e) }))));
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

// ---------- Comments on the 2D views ----------
// The same notes as the 3D view (model3d.js notesApi, /api/cad/notes, ~/kb/cad-notes): one list per design, keyed by the
// board's path (the schematic's when there is no board), so the board, schematic and 3D tabs show the same comments.
// A 2D note is { view: "board" | "sch", target: the ref under it or "", at: [x, y] in mm, sheet: the sheet's path }.
// Pins are drawn in the overlay at a fixed screen size; a click on one opens it in the list. A note made in another tab opens there.
// A comment on a part keeps where the part stood (place), so in every revision its pin goes to where the part is now. partAt(ref, near): that part here.
function notes2d({ st, view, go, sheet = () => "", targetAt = () => "", partAt = () => null, onOpen = () => {} }) {
  const doc = "path:" + String(st.pcbPath || st.schPath || "").replace(/^\/+/, "");
  let c = null, api = null, notes = [], sel = 0, aim = !!st.aim, asking = null, loaded = null;   // asking: the open box { f, at, sheet, area, shut }
  const g = s("g", { class: "cad-pins" });
  const B = (label, title, fn, extra = {}) => { const b = h("button", { type: "button", class: "m3d-b", title: title || label, ...extra }, label); b.addEventListener("click", fn); return b; };
  const nl = noteList({ here: view, api: () => api, notes: () => notes, set: x => { notes = x; draw(); fill(); }, sel: id => id === undefined ? sel : (sel = id), open: n => open(n.id), send: () => sendAll(),
    fail: e => { c && (c.hud.textContent = tr("That didn't save:") + " " + (e.message || e)); }, gone: n => shown(n) && !!n.place && !partAt(n.target, n.place), rev: st.goRev, compare: st.goCompare,
    empty: finger => finger ? "No comments yet. Press + Comment, then tap a part or drag a box." : "No comments yet. Press + Comment (or C), then click a part or drag a box. Holding Shift does the same." });
  let sender = null; const sendBox = h("div");   // Send to the chat (model3d.js sendRow), made with the notes api
  const side = h("div", { class: "m3d-side cad-notes", hidden: "" },
    h("div", { class: "m3d-side-h" }, h("b", {}, "Comments"), B("+ Comment", "Comment on the drawing (C)", () => start()), B("×", "Close", () => toggle(false))),
    h("p", { class: "meta m3d-nhelp" }, "One list for the board, schematic and 3D. Everyone opening this design sees it."), nl.node, sendBox);
  const hint = h("div", { class: "m3d-hint", hidden: "" });
  const tool = B("Comments", "Comments pinned to the design", () => { if (aim) { stop(); toggle(true); } else toggle(side.hidden); }, { "aria-pressed": "false" });
  const add = B("+ Comment", "Comment on the drawing (C)", () => aim ? stop() : start(), { "aria-pressed": "false" });
  keep(side);
  const shown = n => n.view === view && n.at && (view !== "sch" || (n.sheet || "") === sheet());
  const load = () => loaded = (api ? Promise.resolve(api) : import("./model3d.js").then(m => {
      if (api) return api;   // load() can run twice before the import lands: one api, one Send row
      api = m.notesApi(doc);
      sender = m.sendRow({ api, name: st.name || doc.split("/").pop(), path: doc.startsWith("path:") ? doc.slice(5) : "", thread: st.thread || (() => m.threadOf(null)), onSent: x => { notes = x; draw(); fill(); } });
      sendBox.replaceWith(sender.node); fill();
      return api;
    }))
    .then(a => a.list()).then(n => { notes = n; draw(); fill(); }).catch(e => { c && (c.hud.textContent = tr("Comments couldn't be read:") + " " + (e.message || e)); });
  const label = () => paintTool(tool, notes, "Comments pinned to the design");
  const spot = n => n.place ? follow(n.at, n.place, partAt(n.target, n.place)) : n.at;
  function draw() {
    label(); if (!c) return;
    const k = c.px(1);
    g.replaceChildren(...notes.filter(shown).map(n => {
      const p = s("g", { transform: `translate(${spot(n).join(" ")}) scale(${k})`, class: "cad-pin" + (n.status === "done" ? " done" : stateOf(n) === "fixed" ? " fixed" : "") + (n.id === sel ? " on" : "") },
        s("path", { d: "M0 0 L-6 -10 L6 -10 Z" }), s("circle", { cx: 0, cy: -17, r: 11 }), s("text", { x: 0, y: -13 }, String(n.id)));
      p.append(s("title", {}, (n.target ? n.target + ": " : "") + n.text));
      return p;
    }));
    if (asking && (view !== "sch" || asking.sheet === sheet())) g.append(asking.area ? s("rect", { x: asking.area[0], y: asking.area[1], width: asking.area[2] - asking.area[0], height: asking.area[3] - asking.area[1], class: "cad-region", "vector-effect": "non-scaling-stroke" }) : "", s("g", { transform: `translate(${asking.at[0]} ${asking.at[1]}) scale(${k})`, class: "cad-pin on" },   // where the open box's comment will go
      s("path", { d: "M0 0 L-6 -10 L6 -10 Z" }), s("circle", { cx: 0, cy: -17, r: 11 }), s("text", { x: 0, y: -13 }, "+")));
  }
  function toggle(on) {
    side.hidden = !on; tool.setAttribute("aria-pressed", String(on));
    if (on) { fill(); load(); }
  }
  // Commenting (aim) stays on from one comment to the next, until C, the button or Escape. The list and the card step aside (cad.css
  // .cad-aim), so any spot can be clicked. st.aim carries it from tab to tab.
  const aimOn = () => { st.aim = aim; add.setAttribute("aria-pressed", String(aim)); hint.hidden = !aim; if (c) { c.el.classList.toggle("cad-aim", aim); c.aim = aim; } };
  function start() { aim = true; hint.textContent = tr(touch() ? "Tap a part or drag a box · + Comment stops" : "Click a part or drag a box · Esc stops"); aimOn(); if (c) c.el.focus({ preventScroll: true }); }
  function stop() { aim = false; aimOn(); }
  const back = () => asking ? asking.shut() : stop();   // Escape: the open box first, then commenting itself
  hint._shut = back;   // the panel's Escape (ui/preview.js) comes here, wherever the focus is
  function ask(at, target, area = null) {   // area: the box dragged for it, drawn while the words are written
    const on = view === "sch" ? sheet() : "", text = asking ? asking.f.words() : "";   // aimed again with words in the box: they come along
    const shut = () => { f.remove(); asking = null; draw(); c.el.focus({ preventScroll: true }); };
    const f = noteBox({ title: target || (view === "sch" ? "Schematic" : "Board"), place: target ? "Comment on " + target : "Comment", text, cancel: shut, send: sendAll,
      save: async words => {
        if (!api) await load();
        notes = await api.add({ view, target: target || "", at: [+at[0].toFixed(3), +at[1].toFixed(3)], sheet: on, text: words, area, place: target ? partAt(target, at) : null, rev: st.rev || "" });
        sel = notes.length ? notes[notes.length - 1].id : 0; shut(); if (side.hidden) toggle(true); else fill(); nl.show();
      } });
    keep(f); if (asking) asking.f.remove();
    asking = { f, at, sheet: on, area, shut }; draw(); c.el.append(f); clear(); f.focus();
  }
  // The open box stays clear of what it is about: at its usual place, else above it, else below it. With room for neither (a phone, a
  // tall region) the drawing moves down under it instead. Again when the view changes size, as a phone's keyboard makes it do.
  function clear() {
    if (!asking || !c.W) return;
    const { f, at, area } = asking, gap = 10, H = c.H, fh = f.offsetHeight, x0 = f.offsetLeft - f.offsetWidth / 2, m = area || [at[0], at[1], at[0], at[1]];
    f.style.top = ""; const usual = f.offsetTop, [l, t] = c.toPx(m[0], m[1]), [r, b] = c.toPx(m[2], m[3]), top = t - (area ? 0 : 30);   // 30: the pin stands on its point
    if (r < x0 || l > x0 + f.offsetWidth || top >= usual + fh + gap || b <= usual - gap) return;
    if (top - gap - fh >= gap) { f.style.top = top - gap - fh + "px"; return; }
    if (b + gap + fh <= H - gap) { f.style.top = b + gap + "px"; return; }
    const from = gap + fh + gap + (area ? 0 : 30); if (H - gap - from < 40) return;   // no strip worth looking at
    f.style.top = gap + "px"; c.showIn(m, from, H - gap);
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
    draw(); fill(); nl.show(); onOpen({ ...n, get at() { return n.at && shown(n) ? spot(n) : n.at; } });   // read once its sheet is open
  }
  function fill() {
    if (side.hidden) return;
    nl.paint(); if (sender) sender.paint(notes);
  }
  const N = {
    add, tool, open, load, ask,
    shown() { if (!!st.aim !== aim) st.aim ? start() : stop(); return load(); },
    notes: () => notes, pins: () => g.childNodes.length, aiming: () => aim,
    attach(cv) { c = cv; c.aim = aim; c.ov.append(g); c.el.append(side, hint); aim ? start() : aimOn(); draw(); new ResizeObserver(clear).observe(c.el); },
    redraw: draw,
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
async function board3dPane(st, { signal, go, was }) {
  const m = await import("./model3d.js");
  const r = await m.mesh({ path: st.pcbPath, ...(st.rev ? { rev: st.rev } : {}) }, signal);
  const miss = r.missing_n ? `${r.missing_n} part model${r.missing_n === 1 ? "" : "s"} not found` : "";
  const v = m.viewer(API + "glb?" + new URLSearchParams({ key: r.key, f: r.f }), { name: st.pcbPath.split("/").pop(), info: miss, big: r.size > 8e6, doc: "path:" + st.pcbPath.replace(/^\/+/, ""), thread: st.thread, from: was && was.at ? was.at() : null, rev: () => st.rev, onRev: st.goRev, onCompare: st.goCompare, onAim: on => { st.aim = on; },
    onNote: async n => { await go(n.view); const q = st.panes[n.view]; if (q && q.notes) q.notes.open(n.id); } });   // a board or schematic comment opens in its tab
  v.node.classList.add("cad-3d");
  if (was) await v.ready;
  if (!was && st.marks && st.marks.refs.length) v.select(st.marks.refs[0], false);   // a link's #mark=U3 picks that part here too, the whole board still in view
  return { node: v.node, tools: v.tools, key: v.key, at: v.at, notes: { open: id => v.openNote(id), load: () => v.loadNotes() }, shown: () => { v.comment(!!st.aim); v.loadNotes(); } };   // a 3D comment opened from the board or schematic list
}
