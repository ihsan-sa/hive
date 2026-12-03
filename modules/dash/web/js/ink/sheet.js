// A writing space in the chat (thread 112515205dbf; design ~/designs/ink-chat/HANDOFF.md §1-3).
// ```ink with no on= offers a sheet: printed problem on ruled (grid, dot, blank) paper the person writes on with a Pencil, a pen,
// a mouse drag, or a finger on the Write page. ```ink on=<id> draws on one: in the agent's post it is a card that jumps to the
// sheet, and on the sheet it is a layer in that agent's pen that writes itself on once.
// The sheet is a live element (the pybox.js pattern): one per chat and sheet id, kept across the chat's redraws.
import { h, s, tr } from "../core/dom.js";
import { S } from "../core/store.js";
import { agentLabel, capFirst } from "../core/model.js";
import { chatCtx } from "../rich/artifact.js";
import { printedNodes } from "./printed.js";
import { button } from "../ui/kit.js";
import { icon } from "../ui/icons.js";
import { parseInk, W, LINE } from "./grammar.js";
import * as K from "./store.js";
import { outline, outlineOf, markParts, bbox, snapShape, nearStroke, isLoop, writeMs, noteMs, plen, FAR } from "./draw.js";

const LIVE = new Map();   // th \0 sid -> {el, ghost, sheet}
const COLORS = { red: "var(--ag-1)", violet: "var(--ag-2)", purple: "var(--ag-2)", teal: "var(--ag-3)", orange: "var(--ag-4)", blue: "var(--pen-blue)", green: "var(--pen-green)", black: "var(--ink)" };
export const sheetTitle = (sh, sid) => sid === "board" ? "Whiteboard" : /^m-/.test(sid) ? msgName(S.byId[sid.slice(2)]) : (sh && sh.title) || "Writing space";
const msgName = post => !post ? "a message" : K.isPerson(post.from) ? "your message" : capFirst(agentLabel(post.from) || post.from) + "'s message";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Per-sheet choices kept on this device: the paper under the ink and how the sheet sits in the chat (the person, 113021176091)
const FOLD = "dash.ink.fold", PAPER = "dash.ink.paper", TONE = "dash.ink.tone";
const kept = k => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
const folds = () => kept(FOLD), papers = () => kept(PAPER);
export const PAPERS = [["ruled", "Ruled"], ["grid", "Grid"], ["dot", "Dots"], ["blank", "Blank"]];
// the paper's tone: the dash's own surface, white paper even in the dark (what a printout looks like), or a soft grey that is easy on the eyes
export const TONES = [["", "Theme"], ["light", "Light"], ["soft", "Soft"]];
export const toneOf = (th, sid) => kept(TONE)[th + "\0" + sid] || "";
/** The paper of a sheet as shown here: the person's pick, else what the agent asked for, else ruled. */
export const paperOf = (th, sid, asked) => papers()[th + "\0" + sid] || asked || "ruled";
export function setPaper(th, sid, v, key = PAPER) {
  const all = kept(key), k = th + "\0" + sid;
  if (v) all[k] = v; else delete all[k];
  try { localStorage.setItem(key, JSON.stringify(all)); } catch (e) {}
  dispatchEvent(new CustomEvent("ink:paper", { detail: { th, sid } }));
}
/** The paper picker: a button that opens four swatches (ruled, grid, dots, blank) and the paper's tone under them. */
export function paperPick(th, sid) {
  const menu = h("div", { class: "ink-pp-m", role: "menu", "aria-label": "Paper", hidden: "" });
  const opts = PAPERS.map(([v, label]) => h("button", { type: "button", role: "menuitemradio", class: "ink-pp-o", "data-v": v, onclick: e => { e.stopPropagation(); setPaper(th, sid, v); shut(); } },
    h("span", { class: "ink-pp-sw", "data-paper": v }), h("span", {}, label)));
  const tones = TONES.map(([v, label]) => h("button", { type: "button", role: "menuitemradio", class: "ink-pp-t", "data-v": v, onclick: e => { e.stopPropagation(); setPaper(th, sid, v, TONE); mark(); } }, label));
  menu.append(h("div", { class: "ink-pp-r", role: "group", "aria-label": "Pattern" }, ...opts), h("div", { class: "ink-pp-tr", role: "group", "aria-label": "Tone" }, ...tones));
  const mark = () => { const cur = paperOf(th, sid, cell.dataset.cur), tone = toneOf(th, sid); for (const o of opts) o.setAttribute("aria-checked", String(o.dataset.v === cur)); for (const o of tones) o.setAttribute("aria-checked", String(o.dataset.v === tone)); };
  const b = button("Paper", () => menu.hidden ? open() : shut(), { kind: "icon", size: "s", icon: "layers", cls: "ink-pp-b" });
  b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
  const cell = h("span", { class: "ink-pp" }, b, menu);
  let ac = null;
  const shut = () => { if (menu.hidden) return; menu.hidden = true; b.setAttribute("aria-expanded", "false"); if (ac) ac.abort(); ac = null; };
  const open = () => {
    menu.hidden = false; b.setAttribute("aria-expanded", "true"); mark();
    ac = new AbortController();
    addEventListener("pointerdown", e => { if (!cell.isConnected || !cell.contains(e.target)) shut(); }, { capture: true, signal: ac.signal });
    addEventListener("keydown", e => { if (!cell.isConnected) { shut(); return; } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); b.focus({ preventScroll: true }); } }, { capture: true, signal: ac.signal });
    (menu.querySelector("[aria-checked=true]") || opts[0]).focus({ preventScroll: true });
  };
  menu.addEventListener("keydown", e => {
    const all = [...opts, ...tones], i = all.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (d && i >= 0) { e.preventDefault(); all[(i + d + all.length) % all.length].focus(); }
  });
  cell.shut = shut;
  return cell;
}

const BLOCK = "p,li,div,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,dd,dt";
/** Where printed words are in root (an @"words" anchor): their client rect, or null. The text is read as shown: runs of space
 *  and the breaks between blocks count as one space, so words that wrap still match; KaTeX's hidden MathML and anything matching
 *  skip are left out. */
export function wordsRect(root, words, skip = ".katex-mathml") {
  const want = String(words).replace(/\s+/g, " ").trim().toLowerCase(); if (!want) return null;
  const acceptNode = n => n.parentElement && n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode }), map = [];
  let flat = "", line = null;
  const space = (n, i) => { if (flat && !flat.endsWith(" ")) { flat += " "; map.push([n, i]); } };
  for (let n; (n = walk.nextNode());) {
    const d = n.parentElement.closest(BLOCK); if (d !== line) { space(n, 0); line = d; }
    const v = n.nodeValue;
    for (let i = 0; i < v.length; i++) {
      if (/\s/.test(v[i])) { space(n, i); continue; }
      for (const c of v[i].toLowerCase()) { flat += c; map.push([n, i]); }
    }
  }
  const i = flat.indexOf(want); if (i < 0) return null;
  const [a, ao] = map[i], [b, bo] = map[i + want.length - 1], r = document.createRange();
  try { r.setStart(a, ao); r.setEnd(b, Math.min(bo + 1, b.nodeValue.length)); } catch (e) { return null; }
  const R = r.getBoundingClientRect(); return R.width || R.height ? R : null;
}

// ---------- an agent's layer as SVG ----------
/** One mark as a <g class=ink-ag>: paths in its pen and its note, with write-on timing from `at` (ms). Returns {g, at} or null. */
function markG(m, seed, own, find, H, at, pen, z = 1) {
  let p; try { p = markParts(m, seed, own, find, H, z); } catch (e) { console.warn("ink mark", m, e); return null; } if (!p) return null;
  const g = s("g", { class: "ink-ag", "data-k": p.k, style: m.color && COLORS[m.color] ? `--ag:${COLORS[m.color]}` : pen ? `--ag:${pen}` : null });
  for (const d of p.paths) {
    const len = plen(d), dur = writeMs(d);
    const a = s("path", { d, style: `--len:${len};--at:${at}ms;--dur-w:${dur}ms` + (p.hl ? `;stroke-width:calc(${p.hl}px * var(--z, 1))` : "") });
    g.append(a); at += Math.round(dur * .85);
    if (p.k !== "hl") { const second = s("path", { d, transform: "translate(.7 .5)", style: `--len:${len};--at:${at - Math.round(dur * .85)}ms;--dur-w:${dur}ms` }); g.append(second); }
  }
  if (p.note) {
    const t = s("text", { class: "ink-note", x: p.note.x, y: p.note.y, style: `--at:${at}ms;--dur-w:${noteMs(p.note.lines)}ms;font-size:${p.note.n}px` });
    p.note.lines.forEach((l, i) => t.append(s("tspan", { x: p.note.x, dy: i ? p.note.n * 1.15 : 0 }, l)));
    g.append(t); at += noteMs(p.note.lines);
  }
  return { g, at: at + 120, box: p.box };
}
const strokeP = (st, pend) => s("path", { class: "ink-s", d: outlineOf(st), "data-tool": st.t === "hl" ? "hl" : null, "data-pending": pend ? "" : null, "data-id": st.id, style: st.t === "hl" ? null : `color:${K.PENS[st.c] || K.PENS.ink}` });

/** The ink on a sheet with no paper of its own (a message, the whiteboard): the agents' layers and the person's strokes, in an
 *  <svg class=ink-svg> 800 units wide and H high. find(words) places @"words" anchors; play starts fresh layers' write-on. */
export function inkLayerSvg(th, sid, H, { find = null, play = false, z = 1 } = {}) {
  const gL = s("g", { class: "ink-layers" }), gO = s("g", { class: "ink-own" }), hid = K.hidden(th, sid);
  const sh = K.fold(th).sheets.get(sid), own = K.ownStrokes(th, sid), sent = [];
  const gone = new Set(); if (sh) for (const l of sh.layers) if (l.own) for (const e of l.erase) gone.add(e);
  if (sh) for (const l of sh.layers) {
    if (l.own) { for (const st of l.strokes) if (!gone.has(st.id)) sent.push(bbox(st.p)); continue; }
    if (l.cleared || hid.has(l.who)) continue;
    const g = s("g", { class: "ink-layer", "data-who": l.who, "data-post": l.post }), pen = K.agentPen(th, l.who), boxes = sent.slice(); let at = 0;
    l.marks.forEach((m, i) => { const r = markG(m, l.post + ":" + i, boxes, find, H, at, pen, z); if (r) { g.append(r.g); at = r.at; } });
    if (play && K.shouldPlay(l.post)) { K.markPlayed(l.post); for (const c of g.children) c.setAttribute("data-new", ""); }
    gL.append(g);
  }
  gO.append(...own.map(st => strokeP(st, st.pending)));
  gO.toggleAttribute("data-hidden", hid.has("person"));
  return s("svg", { class: "ink-svg" + (z > 1 ? " ink-z" : ""), viewBox: `0 0 ${W} ${Math.max(1, H)}`, "aria-hidden": "true", style: z > 1 ? `--z:${z}` : null }, gL, gO);
}

// ---------- thumbnails (cards, chips) ----------
/** A small picture of part of a sheet: own strokes and the given marks, cropped to them. */
/** Marks tied to words (`underline @"cos(x²)"`) have no words to find in a thumbnail, so each gets a stand-in word box,
 *  one under the other: the card shows the mark's shape rather than an empty picture (R-1125-s). */
export function thumb(th, sid, { marks = null, who = null, w = 72, hgt = 48 } = {}) {
  let row = 0; const stand = a => ({ x: 40, y: 40 + 70 * row++, w: Math.min(W - 80, 16 * String(a).length + 24), h: 26 });
  const sv = s("svg", { class: "ink-thumb", "aria-hidden": "true" }), sh = th ? K.fold(th).sheets.get(sid) : null;
  const own = th ? K.ownStrokes(th, sid) : [], boxes = [];
  for (const st of own) { sv.append(strokeP(st)); boxes.push(bbox(st.p)); }
  if (marks) { const ob = own.map(st => bbox(st.p)); let i = 0; for (const m of marks) { const r = markG(m, (sid || "") + i++, ob, stand, (sh && sh.h) || 400, 0, who && th ? K.agentPen(th, who) : null); if (r) { sv.append(r.g); boxes.push(r.box); } } }
  let bb = boxes.length ? boxes.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x1: Math.max(a.x1, b.x + b.w), y1: Math.max(a.y1, b.y + b.h) }), { x: 1e9, y: 1e9, x1: -1e9, y1: -1e9 }) : { x: 0, y: 0, x1: W, y1: 160 };
  let bw = Math.max(80, bb.x1 - bb.x + 40), bh = Math.max(50, bb.y1 - bb.y + 40); const asp = w / hgt;
  if (bw / bh > asp) bh = bw / asp; else bw = bh * asp;
  const cx = (bb.x + bb.x1) / 2, cy = (bb.y + bb.y1) / 2;
  sv.setAttribute("viewBox", `${Math.round(cx - bw / 2)} ${Math.round(cy - bh / 2)} ${Math.round(bw)} ${Math.round(bh)}`);
  return sv;
}

// ---------- how far the paper reaches ----------
const ZMIN = .25, ZMAX = 4;   // the Write page's zoom, as a share of the sheet's width
const G = 96;   // the paper grows in steps of 96 units, a whole number of rules (32) and dots (24), so they stay lined up
/** The part of sheet units a sheet shows, [x0, y0, x1, y1]: its 800 × H, and out to any ink of the person's past the left,
 *  right or top (the Write page has no sides; a bottom edge is already in H). */
export function inkBox(own, H) {
  let a = 0, b = 0, c = W;
  for (const st of own) for (const p of st.p) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; }
  // a stroke that strays a few units over an edge doesn't zoom the sheet out
  if (a > -16) a = 0; if (b > -16) b = 0; if (c < W + 16) c = W;
  return [a < 0 ? Math.floor((a - 16) / G) * G : 0, b < 0 ? Math.floor((b - 16) / G) * G : 0, c > W ? Math.ceil((c + 16) / G) * G : W, H];
}
const union = (a, b) => b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a;

// ---------- the live sheet ----------
export class Sheet {
  /** mode: "msg" (in a message), "focus" (the Write page: a finger draws), "static" (no chat: printed only),
   *  "snap" (offscreen, for the picture the agent gets: no input, nothing plays). */
  constructor(th, sid, { mode = "msg", offer = null } = {}) {
    this.th = th; this.sid = sid; this.mode = mode; this.offer = offer; this.ac = new AbortController();
    this.rows = 0; this.extra = 0; this.lg = new Map(); this.cur = null; this.seen = false;
    const sig = { signal: this.ac.signal };
    this.title = h("span", { class: "ink-sheet-t" });
    this.who = h("span", { class: "ink-who" });
    const tools = [];
    if (mode === "msg" && th) {
      // the person, 113021176091: "make it possible to collapse the draw views when they're in chat or expand them or fully open
      // them", and "change the background paper view"
      this.foldB = button("Collapse", () => this.setFold(this.fold === "shut" ? "" : "shut"), { kind: "icon", size: "s", icon: "chevron-up", cls: "ink-fold" });
      this.wideB = button("Widen", () => this.setFold(this.fold === "wide" ? "" : "wide"), { kind: "icon", size: "s", icon: "expand", cls: "ink-wide" });
      this.wideB.dataset.hold = "";   // the chat holds the sheet still while it widens, as it does a fold (comms.js PIN_SEL)
      tools.push(paperPick(th, sid), this.wideB, this.foldB, button("Open", () => openFocus(th, sid), { kind: "quiet", size: "s", icon: "open", cls: "ink-write", title: "Open full screen to write" }));
    }
    this.head = h("div", { class: "ink-sheet-h" }, this.title, this.who, ...tools);
    this.p = h("div", { class: "ink-sheet-p" });
    this.gPrint = s("g", { class: "ink-printed" }); this.gOwn = s("g", { class: "ink-own" }); this.gLayers = s("g", { class: "ink-layers" }); this.gLive = s("g", { class: "ink-live" });
    this.svg = s("svg", { class: "ink-svg", viewBox: `0 0 ${W} ${6 * LINE}`, "aria-hidden": "true" }, this.gPrint, this.gLayers, this.gOwn, this.gLive);
    this.paper = h("div", { class: "ink-paper" });
    this.c = h("div", { class: "ink-sheet-c", "data-paper": "ruled" }, this.paper, this.p, this.svg, h("div", { class: "ink-grow" }));
    this.wrap = h("div", { class: "ink-sheet-w" }, this.c);   // what a collapsed sheet clips to a strip
    this.f = h("div", { class: "ink-sheet-f" });
    this.el = h("div", { class: "ink-sheet", "data-mode": mode, "data-own": "", "data-sig": sid, "data-key": "ink-" + sid, "data-sheet": sid, "data-empty": "" }, this.head, this.wrap, this.f);
    this.el._sheet = this;
    if (mode === "msg" || mode === "focus") {
      const c = this.c;
      c.addEventListener("pointerdown", e => this.down(e), sig);
      c.addEventListener("pointermove", e => this.move(e), sig);
      c.addEventListener("pointerup", e => this.up(e), sig);
      c.addEventListener("pointercancel", e => this.up(e, true), sig);
      c.addEventListener("pointerleave", () => this.unhover(), sig);
      // A tap or a plain click on the sheet (or its title line) opens its page (the person, 112720497dfd); a scroll sends no click, a drag still draws.
      if (mode === "msg") this.el.addEventListener("click", e => {
        const tap = this.tap; this.tap = false;
        if (!th || e.target.closest("a, button, input, .rc-im, .ink-sheet-f, .ink-pp-m")) return;
        if (this.fold === "shut" && this.wrap.contains(e.target)) { this.setFold(""); return; }   // a collapsed sheet opens where it is
        if (tap || (this.head.contains(e.target) && !getSelection().toString())) openFocus(th, sid);
      }, sig);
      // iPad Safari: a Pencil on a pan-y surface would scroll; claiming its touch keeps the stroke (a finger still scrolls)
      const stylus = e => { if ([...e.touches].some(t => t.touchType === "stylus")) e.preventDefault(); };
      c.addEventListener("touchstart", stylus, { passive: false, signal: this.ac.signal });
      c.addEventListener("touchmove", stylus, { passive: false, signal: this.ac.signal });
      // under the Write page the chat's copy waits until it closes (closeFocus says so again)
      addEventListener("ink:change", e => { if ((!e.detail || e.detail.th === th) && !(mode === "msg" && K.writePage())) this.paint(); }, sig);
      addEventListener("ink:tool", () => this.toolAttr(), sig);
      this.toolAttr();
      // a pointer whose capture went while still down (a redraw moved the sheet in the page) takes it back and keeps writing: ending
      // the stroke there cut it short and grew the paper under the pen (drive_ink_stress, R-1202-a). Off the page, or if the browser
      // won't give it back, the stroke ends, so it can't be left open (the person, 113021176091: "stops working or writing temporarily").
      c.addEventListener("lostpointercapture", e => {
        if (!this.cur || e.pointerId !== this.pid) return;
        try { if (c.isConnected) { c.setPointerCapture(e.pointerId); if (c.hasPointerCapture(e.pointerId)) return; } } catch (er) {}
        this.up(e, false);
      }, sig);
    }
    if (mode !== "static") addEventListener("ink:paper", e => { if (!e.detail || (e.detail.th === th && e.detail.sid === sid)) this.paint(); }, sig);
    if (mode === "msg" && th) {
      this.fold = folds()[th + "\0" + sid] || "";
      this.foldAttr();
      addEventListener("resize", () => { if (this.fold === "wide") this.widen(); }, sig);
    }
    this.ro = new ResizeObserver(() => this.measure()); this.ro.observe(this.c); this.ro.observe(this.p);   // maths and pictures arrive late
    this.io = new IntersectionObserver(es => { for (const e of es) { this.seen = e.isIntersecting && mode !== "snap"; if (this.seen) this.play(); } }, { threshold: .25 }); this.io.observe(this.el);
    this.ac.signal.addEventListener("abort", () => { this.ro.disconnect(); this.io.disconnect(); });
    this.paint();
  }
  toolAttr() { this.c.dataset.tool = K.TOOL.t; }
  /** Collapsed ("shut": the header and a strip of the sheet), as laid out (""), or widened to the chat pane ("wide"). Kept per sheet. */
  setFold(f) {
    if (f === this.fold) return;
    const w = this.wrap, from = w.getBoundingClientRect().height;
    this.fold = f; const all = folds(), k = this.th + "\0" + this.sid;
    if (f) all[k] = f; else delete all[k];
    try { localStorage.setItem(FOLD, JSON.stringify(all)); } catch (e) {}
    this.foldAttr();
    // the height glides from what it was to what it is (no jump in the chat under it); never while writing
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = w.getBoundingClientRect().height; if (Math.abs(to - from) < 2) return;
    w.style.maxHeight = from + "px"; w.style.overflow = "hidden"; void w.offsetHeight;
    w.style.transition = "max-height .22s var(--ease)"; w.style.maxHeight = to + "px";
    const end = () => { w.style.transition = w.style.maxHeight = w.style.overflow = ""; };
    w.addEventListener("transitionend", end, { once: true }); setTimeout(end, 400);
  }
  foldAttr() {
    const f = this.fold;
    if (f) this.el.dataset.fold = f; else delete this.el.dataset.fold;
    if (this.wrap) { if (f === "shut") { this.wrap.dataset.hold = ""; this.wrap.title = tr("Collapsed: click to open"); } else { delete this.wrap.dataset.hold; this.wrap.removeAttribute("title"); } }   // comms.js PIN_SEL
    const shut = f === "shut", wide = f === "wide";
    if (this.foldB) { this.foldB.setAttribute("aria-expanded", String(!shut)); const say = shut ? tr("Expand") : tr("Collapse"); this.foldB.title = say; this.foldB.setAttribute("aria-label", say); this.foldB.replaceChildren(icon(shut ? "chevron-down" : "chevron-up")); }
    if (this.wideB) { this.wideB.setAttribute("aria-pressed", String(wide)); const say = wide ? tr("Back to the message's width") : tr("Widen to the chat"); this.wideB.title = say; this.wideB.setAttribute("aria-label", say); }
    this.widen();
  }
  /** Widened: as wide as the chat pane (less its padding), the left edge lined up with it; the ink grows with it. */
  widen() {
    const el = this.el, pane = el.isConnected && el.closest(".cm-msgs");
    if (this.fold !== "wide" || !pane) { el.style.width = el.style.marginLeft = ""; return; }
    el.style.width = el.style.marginLeft = "";
    if (!this.paneRO && this.ac) { this.paneRO = new ResizeObserver(() => this.widen()); this.paneRO.observe(pane); this.ac.signal.addEventListener("abort", () => this.paneRO.disconnect()); }   // a sidebar or a split moves it too
    const B = pane.getBoundingClientRect(), P = { left: B.left + pane.clientLeft, width: pane.clientWidth }, E = el.getBoundingClientRect(), pad = Math.min(24, Math.max(8, P.width * .03));
    const want = Math.min(1400, P.width - 2 * pad); if (want <= E.width + 8) return;
    const left = Math.max(P.left + pad, Math.min(E.left, P.left + (P.width - want) / 2));
    el.style.width = want + "px"; el.style.marginLeft = left - E.left + "px";
  }
  /** What the sheet is now: its offer, its layers, the person's ink. */
  model() {
    const f = this.th ? K.fold(this.th) : null, sh = f && f.sheets.get(this.sid);
    const o = this.offer || (sh && sh.offers.length ? sh.offers.at(-1).parsed : null);
    const info = o ? o.info : { paper: this.sid === "board" ? "dot" : "blank", h: 6 * LINE };
    return { sh, info, printed: o ? o.printed : "", figure: o ? o.marks : [], layers: sh ? sh.layers : [], by: sh && sh.by, title: sheetTitle(sh || (o && { title: o.info.title }), this.sid) };
  }
  measure() {
    const w = this.c.clientWidth; if (!w) return;
    this.k = W / w;
    // under 520 px the printed text grows to 3.6cqw (css .ink-sheet-p): the agents' notes and strokes grow with it, so they stay
    // as readable as the problem they mark
    const z = w / (this.zoom || 1) <= 520 ? 1.44 : 1;   // the screen's width, not the zoomed sheet's
    if (z !== this.z) { this.z = z; this.svg.classList.toggle("ink-z", z > 1); this.svg.style.setProperty("--z", z); this.measured = false; }
    // rows: the sheet lines (LINE units) the printed problem covers, whatever its line height at this width
    const rows = this.p.textContent.trim() ? Math.ceil(this.p.scrollHeight * this.k / LINE - .05) : 0;
    if (rows !== this.rows || !this.measured || Math.round(w) !== this.w) { this.rows = rows; this.w = Math.round(w); this.measured = true; this.figDone = false; this.paint(); }
  }
  /** Find printed words on this sheet: their box in sheet units, or null (an @"words" anchor). */
  find(words) {
    if (!this.c.isConnected || !this.k) return null;
    const R = wordsRect(this.p, words), C = this.c.getBoundingClientRect(); if (!R) return null;
    const k = W / C.width;   // not this.k: a sheet zoomed out to hold wide ink is drawn smaller than it is laid out
    return { x: (R.left - C.left) * k, y: (R.top - C.top) * k, w: R.width * k, h: R.height * k };
  }
  /** Lay the drawing and the paper over what shows. In a message, ink past the sheet's edges zooms the whole sheet out to fit;
   *  on the Write page (this.view, grown by roam) the page scrolls over it, and what was in view stays put as it grows. */
  lay(more) {
    if (this.zl && this.mode === "focus") return;   // mid-pinch: laid out when the hands stop (liveEnd lays it)
    const H = this.H, box = inkBox(this.th ? K.ownStrokes(this.th, this.sid) : [], H);
    const focus = this.mode === "focus" && this.sc, was = this.view;
    this.box = box;
    const v = focus ? (this.view = union(union(box, was), more)) : box, [x0, y0, x1, y1] = v, w = x1 - x0, hh = y1 - y0;
    const plain = !x0 && !y0 && x1 === W && y1 === H, pc = n => n * 100 + "%";
    this.svg.setAttribute("viewBox", `${x0} ${y0} ${w} ${hh}`);
    for (const el of [this.svg, this.paper]) Object.assign(el.style, plain ? { left: "", top: "", width: "", height: "" } : { left: pc(x0 / W), top: pc(y0 / H), width: pc(w / W), height: pc(hh / H) });
    if (this.mode === "msg") {
      const f = W / w;
      Object.assign(this.c.style, plain ? { transform: "", transformOrigin: "", marginBottom: "" } : { transform: `scale(${f}) translate(${pc(-x0 / W)}, ${pc(-y0 / H)})`, transformOrigin: "0 0", marginBottom: pc((hh * f - H) / W) });
    }
    if (!focus) return;
    const s = this.base / W, sc = this.sc, at = [sc.scrollLeft, sc.scrollTop];
    Object.assign(sc.firstChild.style, { width: w * s + "px", height: hh * s + "px" });
    Object.assign(this.el.style, { width: this.base + "px", left: -x0 * s + "px", top: -y0 * s + "px" });
    if (was && x0 < was[0]) sc.scrollLeft = at[0] + (was[0] - x0) * s;
    if (was && y0 < was[1]) sc.scrollTop = at[1] + (was[1] - y0) * s;
  }
  /** The Write page opens in scroller sc: the sheet at its width, a screen of paper on every side of it. */
  open(sc) {
    this.sc = sc; this.fit(); this.measure(); this.paint();
    const s = this.base / W, sw = Math.ceil(sc.clientWidth / s / G) * G, sh = Math.ceil(sc.clientHeight / s / G) * G;
    this.view = union(this.view, [-sw, -sh, W + sw, this.H + sh]); this.lay();
    sc.scrollLeft = -this.view[0] * s - (sc.clientWidth - this.base) / 2; sc.scrollTop = -this.view[1] * s;
    this.size = [sc.clientWidth, sc.clientHeight];   // with its scrollbars, which the paper laid above brings
    sc.addEventListener("scroll", () => this.roam(), { passive: true, signal: this.ac.signal });
    // the scroller's own size, not the window's: on a phone the bars around it settle after the resize event
    const ro = new ResizeObserver(() => this.turn()); ro.observe(sc); this.ac.signal.addEventListener("abort", () => ro.disconnect());
  }
  fit() { this.base = Math.max(280, Math.min(1000, this.sc.clientWidth - 24)) * (this.zoom || 1); this.el.style.width = this.base + "px"; this.size = [this.sc.clientWidth, this.sc.clientHeight]; }
  /** A turned iPad or a resized window: what was in the middle of the view stays there. */
  turn() {
    const sc = this.sc, [w, h] = this.size, s = this.base / W, v = this.view;
    if (!sc.clientWidth || (sc.clientWidth === w && sc.clientHeight === h)) return;
    if (this.zl) this.liveEnd();
    const x = v[0] + (sc.scrollLeft + w / 2) / s, y = v[1] + (sc.scrollTop + h / 2) / s;
    this.fit(); this.lay();
    // more paper can bring in a scrollbar, which narrows the view: centre again until the size holds
    for (let i = 0; i < 3; i++) {
      const s2 = this.base / W, cw = sc.clientWidth, ch = sc.clientHeight, v2 = this.view; this.size = [cw, ch];
      sc.scrollLeft = (x - v2[0]) * s2 - cw / 2; sc.scrollTop = (y - v2[1]) * s2 - ch / 2;
      this.roam();
      if (sc.clientWidth === cw && sc.clientHeight === ch && this.view === v2) break;
    }
  }
  /** Zoom the Write page by f about the point (cx, cy) of the scroller, which stays under the fingers (person, thread
   *  11281131e5a7: "make it possible to zoom in and out on the infinite pages"). From a quarter to four times the sheet's width. */
  /** The paper point under (cx, cy), a point in the scroller's box. */
  paperAt(cx, cy) { const sc = this.sc, v = this.view, s = this.base / W; return [v[0] + (sc.scrollLeft + cx) / s, v[1] + (sc.scrollTop + cy) / s]; }
  zoomAt(f, cx, cy) {
    const sc = this.sc, v = this.view; if (!sc || !v) return;
    if (this.zl) this.liveEnd();
    const [x, y] = this.paperAt(cx, cy); this.zoomTo((this.zoom || 1) * f, x, y, cx, cy);
  }
  /** Zoom to z with the paper point (x, y) under (cx, cy). */
  zoomTo(z, x, y, cx, cy) {
    const sc = this.sc; if (!sc || !this.view) return;
    const z0 = this.zoom || 1; z = Math.max(ZMIN, Math.min(ZMAX, z));
    if (Math.abs(z - z0) >= 1e-3) { this.zoom = z; this.fit(); }
    // paper for a screen past every side of what will show, before the scroll is set, so the point can stay under the fingers
    const s2 = this.base / W, cw = sc.clientWidth, ch = sc.clientHeight, cl = n => Math.max(-FAR, Math.min(FAR, n));
    this.lay([cl(x - (cx + cw) / s2), cl(y - (cy + ch) / s2), cl(x + (2 * cw - cx) / s2), cl(y + (2 * ch - cy) / s2)]);
    const v2 = this.view; sc.scrollLeft = (x - v2[0]) * s2 - cx; sc.scrollTop = (y - v2[1]) * s2 - cy;
    this.roam();
    if (this.onzoom) this.onzoom(z);
  }
  // A pinch or a wheel zooms the sheet as a picture first (a transform: the browser only moves pixels), and lays it out at the new
  // size once the hands stop. Laying out the whole sheet at every step of a pinch was what made the zoom lag and jump (the person,
  // 113021176091: "the zoom in and out doesnt work well, nor does the navigation").
  /** The zoom as it shows, live or laid out. */
  liveZ() { return this.zl ? this.zl.z : this.zoom || 1; }
  /** The point of the sheet's own box (before the live transform) under (cx, cy) of the scroller. */
  elAt(cx, cy) {
    const sc = this.sc, zl = this.zl, L = parseFloat(this.el.style.left) || 0, T = parseFloat(this.el.style.top) || 0;
    const k = zl ? zl.k : 1, tx = zl ? zl.t[0] : 0, ty = zl ? zl.t[1] : 0;
    return [(sc.scrollLeft + cx - L - tx) / k, (sc.scrollTop + cy - T - ty) / k];
  }
  /** Show zoom z with the sheet's point E (elAt) under (cx, cy). */
  liveSet(z, E, cx, cy) {
    const sc = this.sc; if (!sc || !this.view) return;
    z = Math.max(ZMIN, Math.min(ZMAX, z));
    const z0 = this.zoom || 1, k = z / z0, L = parseFloat(this.el.style.left) || 0, T = parseFloat(this.el.style.top) || 0;
    const t = [sc.scrollLeft + cx - L - k * E[0], sc.scrollTop + cy - T - k * E[1]];
    this.zl = { z, k, t, E, cx, cy };
    Object.assign(this.el.style, { transformOrigin: "0 0", transform: `translate(${t[0]}px,${t[1]}px) scale(${k})` });
    this.el.setAttribute("data-zooming", "");
    if (this.onzoom) this.onzoom(z);
  }
  /** Lay the sheet out at the zoom that shows, the same point under the same place. */
  liveEnd() {
    const zl = this.zl; if (!zl) return;
    clearTimeout(this.zlT);
    const sc = this.sc, L = parseFloat(this.el.style.left) || 0, T = parseFloat(this.el.style.top) || 0;
    const [x, y] = this.paperAt(L + zl.E[0] - sc.scrollLeft, T + zl.E[1] - sc.scrollTop);
    this.zl = null; this.el.style.transform = this.el.style.transformOrigin = ""; this.el.removeAttribute("data-zooming");
    this.zoomTo(zl.z, x, y, zl.cx, zl.cy);
  }
  /** A wheel step (Ctrl/⌘ and the wheel, a trackpad's pinch) by f about (cx, cy); laid out once the wheel rests. */
  wheelZoom(f, cx, cy) {
    this.liveSet(this.liveZ() * f, this.elAt(cx, cy), cx, cy);
    clearTimeout(this.zlT); this.zlT = setTimeout(() => this.liveEnd(), 160);
  }
  /** Endless paper: whenever the view comes within half a screen of an edge, a screen more is laid there. */
  roam() {
    const sc = this.sc, v = this.view; if (!sc || !v || !sc.clientWidth || this.zl) return;
    const s = this.base / W, cw = sc.clientWidth, ch = sc.clientHeight, sw = Math.ceil(cw / s / G) * G, sh = Math.ceil(ch / s / G) * G;
    const n = v.slice();
    if (sc.scrollLeft < cw / 2 && v[0] > -FAR) n[0] -= sw;
    if (sc.scrollTop < ch / 2 && v[1] > -FAR) n[1] -= sh;
    if (sc.scrollWidth - sc.scrollLeft - cw < cw / 2 && v[2] < FAR) n[2] += sw;
    if (sc.scrollHeight - sc.scrollTop - ch < ch / 2 && v[3] < FAR) n[3] += sh;
    if (n.every((x, i) => x === v[i])) return;
    this.lay(n);
  }
  paint() {
    const M = this.model(), th = this.th, sid = this.sid;
    this.title.replaceChildren(M.title);
    const paper = this.c.dataset.paper = this.mode === "static" || !this.th ? M.info.paper || "ruled" : paperOf(this.th, this.sid, M.info.paper);
    const tone = this.mode === "static" || !this.th ? "" : toneOf(this.th, this.sid);
    for (const t of this.mode === "focus" && this.sc ? [this.c, this.sc] : [this.c]) if (tone) t.dataset.tone = tone; else delete t.dataset.tone;   // the Write page's paper runs past the sheet
    for (const pp of [...this.el.querySelectorAll(".ink-pp"), ...(this.ppx || [])]) pp.dataset.cur = M.info.paper || "ruled";   // the paper the sheet asked for, under the person's pick
    if (this.fold === "wide" && this.el.isConnected && !this.wided) { this.wided = true; this.widen(); }   // a sheet built off the page widens once it is on it
    // printed text and figure: rebuilt only when the offer changes
    const psig = M.printed + "\0" + JSON.stringify(M.figure);
    if (this.psig !== psig) {
      this.psig = psig; this.figDone = false;
      const at = M.sh && M.sh.offers.findLast(o => o.parsed.printed === M.printed), post = at && S.byId[at.post];
      this.p.replaceChildren(...(M.printed ? printedNodes(M.printed, post) : []));
    }
    const top = this.rows * LINE, own = th ? K.ownStrokes(th, sid) : [], pend = th && Object.hasOwn(K.pend(th).sheets, sid) ? K.pend(th).sheets[sid] : null;
    // height: the rows the problem takes, the writing lines asked for, and room for everything drawn
    let H = top + (M.info.h || 6 * LINE), low = 0;
    for (const st of own) for (const p of st.p) if (p[1] > low) low = p[1];
    for (const l of M.layers) if (l.h && l.h > H) H = l.h;
    if (pend && pend.h > H) H = pend.h;
    H = Math.max(H, Math.ceil((low + 40) / LINE) * LINE) + this.extra;
    if (this.mode === "focus") {   // the Write page: at least the screen's height of paper (from the scroller, so it can't feed on itself)
      const sc = this.c.closest(".ink-focus-s"), room = sc ? sc.clientHeight - this.head.offsetHeight - this.f.offsetHeight : 0;
      if (room > 0) H = Math.max(H, Math.floor((room * (this.k || 1)) / LINE) * LINE);
    }
    this.H = H;
    this.c.style.setProperty("--h", H); this.c.style.setProperty("--rows", this.rows);
    this.lay();
    if (!this.figDone && (!M.figure.some(m => m.anchor) || this.k)) {
      this.figDone = true; this.gPrint.replaceChildren();
      M.figure.forEach((m, i) => { const r = markG(m, sid + "p" + i, [], w => this.find(w), H, 0, "var(--ink-2)"); if (r) this.gPrint.append(r.g); });
    }
    // the person's ink
    const hid = th ? K.hidden(th, sid) : new Set();
    this.paintOwn(own);
    this.gOwn.toggleAttribute("data-hidden", hid.has("person"));
    // the agents' layers: each built once (its own snap boxes are the person's ink sent before it), then kept
    const keep = new Set(), sentBefore = [];
    const ownSent = new Map(); for (const l of M.layers) if (l.own) ownSent.set(l.post, l);
    const gone = new Set(); for (const l of M.layers) if (l.own) for (const e of l.erase) gone.add(e);
    let at = 0; const nIn = new Map();
    for (const l of M.layers) {
      if (l.own) { for (const st of l.strokes) if (!gone.has(st.id)) sentBefore.push(bbox(st.p)); continue; }
      if (l.cleared) continue;
      const nth = (nIn.get(l.post) || 0) + 1; nIn.set(l.post, nth);
      const key = l.post + ":" + nth, sig = sentBefore.length + ":" + (this.k ? 1 : 0) + ":" + this.rows + ":" + (this.z || 1) + ":" + (this.w || 0) + ":" + l.code.length;
      keep.add(key);
      let c = this.lg.get(key);
      if (!c || c.sig !== sig) {
        const g = s("g", { class: "ink-layer", "data-who": l.who, "data-post": l.post }); at = 0;
        const pen = K.agentPen(th, l.who), boxes = sentBefore.slice();
        l.marks.forEach((m, i) => { const r = markG(m, l.post + ":" + i, boxes, w => this.find(w), H, at, pen, this.z || 1); if (r) { g.append(r.g); at = r.at; } });
        if (c) c.g.replaceWith(g); else this.gLayers.append(g);
        const fresh = !c && this.mode !== "snap" && K.shouldPlay(l.post);
        c = { g, sig, post: l.post, pend: fresh || (c && c.pend) };
        this.lg.set(key, c);
      }
      c.g.toggleAttribute("data-hidden", hid.has(l.who));
    }
    for (const [k, c] of this.lg) if (!keep.has(k)) { c.g.remove(); this.lg.delete(k); }
    if (this.seen) this.play();
    // header: who has written here (only when more than one hand has)
    const authors = [];
    if (own.length) authors.push(["person", "var(--pen-ink)", "You"]);
    for (const l of M.layers) if (!l.own && !l.cleared && !authors.some(a => a[0] === l.who)) authors.push([l.who, K.agentPen(th, l.who), capFirst(agentLabel(l.who) || l.who)]);
    this.who.replaceChildren(...(authors.length > 1 ? authors.map(([w, c, n]) => h("button", { type: "button", style: `--c:${c}`, "aria-pressed": String(!hid.has(w)), title: hid.has(w) ? `Show ${n}'s ink` : `Hide ${n}'s ink`, onclick: () => K.toggleHidden(th, sid, w) }, n)) : []));
    // state and footer
    const n = pend ? pend.strokes.length : 0, er = pend ? pend.erase.length : 0;
    this.el.toggleAttribute("data-empty", !own.length && !M.layers.some(l => !l.own && !l.cleared && l.marks.length) && !er);
    this.el.toggleAttribute("data-pending", !!(n || er));
    if (n || er) {
      const what = [n ? plural(n, "stroke") : null, er ? plural(er, "erased stroke") : null].filter(Boolean).join(", ");
      this.f.replaceChildren(h("span", {}, `${what}, not sent yet`),
        button("Undo", () => K.undo(th), { kind: "quiet", size: "s", icon: "undo" }),
        button("Send work", () => dispatchEvent(new CustomEvent("ink:send", { detail: { th, sids: [sid] } })), { kind: "primary", size: "s" }));
    } else this.f.replaceChildren();
    if (this.send) this.send.disabled = !(n || er);
  }
  /** The person's strokes, one path each, kept from paint to paint: only what changed touches the page. */
  paintOwn(own) {
    const had = this.own || new Map(), now = this.own = new Map(), g = this.gOwn;
    let at = g.firstChild;
    for (const st of own) {
      let el = had.get(st.p);
      if (!el || now.has(st.p)) el = strokeP(st, st.pending); else el.toggleAttribute("data-pending", !!st.pending);
      now.set(st.p, el);
      if (el === at) at = at.nextSibling; else g.insertBefore(el, at);
    }
    while (at) { const next = at.nextSibling; at.remove(); at = next; }
  }
  /** Start the write-on of layers that are fresh, once the sheet is on screen. */
  play() {
    for (const c of this.lg.values()) if (c.pend) {
      c.pend = false; K.markPlayed(c.post);
      for (const g of c.g.children) g.setAttribute("data-new", "");
    }
  }
  /** Play a layer again (its card was clicked). */
  replay(post) {
    for (const c of this.lg.values()) if (c.post === post) for (const g of c.g.children) { g.removeAttribute("data-new"); void g.getBoundingClientRect(); g.setAttribute("data-new", ""); }
  }

  // ---------- input ----------
  pt(e, r = this.c.getBoundingClientRect()) {
    const k = W / r.width; let x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    // in a message a stroke stops at the sheet's edges (more paper is on the Write page)
    if (this.mode !== "focus" && this.box) { x = Math.max(this.box[0], Math.min(this.box[2], x)); y = Math.max(this.box[1], y); }
    return [x, y, e.pointerType === "pen" ? (e.pressure || .5) : .5];
  }
  down(e) {
    if (!this.th) return;
    K.handMoved();
    // The Pencil always writes: a stroke whose lift never arrived is finished here, and a palm that started one is dropped. Waiting
    // for that lift left the sheet deaf to the pen.
    // The same holds for a mouse (it has one button to press): a press while a stroke is open means its release was lost.
    if (this.cur && (e.pointerType === "pen" || (e.pointerType === "mouse" && this.curType === "mouse"))) {
      if (this.curType === e.pointerType) this.up({ pointerId: this.pid, pointerType: this.curType, clientX: -1e4, clientY: -1e4 }); else this.cancel();
    }
    if (e.isPrimary) this.tap = false;
    // where a press began, to tell a tap from a stroke; a palm resting while (or just after) the Pencil writes is not a tap
    if (this.mode === "msg") this.press = e.isPrimary && !this.cur && !(e.pointerType === "touch" && Date.now() - (this.penAt || 0) < 1500) ? { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 } : null;
    if (this.cur && (e.pointerType !== "touch" || this.curType !== "touch")) return;   // a palm or a second pointer while writing
    if (e.pointerType === "touch") {
      if (this.mode !== "focus") return;   // a finger scrolls, except on the Write page
      (this.touches ||= new Map()).set(e.pointerId, [e.clientX, e.clientY]);
      if (K.TOOL.pencil || this.touches.size > 1) { this.cancel(); this.pan = true; return; }   // two fingers (or one, once a Pencil writes) move the page
    } else if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest && e.target.closest("a, button, .rc-im, input")) return;
    if (e.pointerType === "pen" && !K.TOOL.pencil) K.setTool("pencil", true);
    e.preventDefault();
    const at = this.pt(e), t = K.TOOL.t;
    try { this.c.setPointerCapture(e.pointerId); } catch (err) {}   // a pointer that already lifted can't be captured; the stroke still starts
    this.pid = e.pointerId; this.curType = e.pointerType;
    this.el.setAttribute("data-writing", "");
    const bx = this.el.closest(".cm-msgs"); if (bx) bx.dispatchEvent(new Event("rc-hand"));   // writing up the chat lets go of its end (goSheet letGo)
    if (t === "eraser") { this.cur = { erase: true, gone: new Set() }; this.hover(e); this.erase(at); return; }
    this.unhover();
    this.cur = { id: K.sid(), t: t === "hl" ? "hl" : "pen", c: K.TOOL.c, w: t === "hl" ? 16 : 2.8, p: [at], lasso: t === "lasso" };
    this.livePath = s("path", { class: "ink-s", "data-tool": this.cur.t === "hl" ? "hl" : null, style: this.cur.lasso ? "color:var(--accent);opacity:.7" : `color:${K.PENS[this.cur.c] || K.PENS.ink}` });
    this.gLive.replaceChildren(this.livePath);
    this.hold(at);
  }
  move(e) {
    // the eraser's ring shows where it will rub, under a Pencil held above the glass or a mouse; a pen shows no dot (the person,
    // 113021176091: "remove the little dot that follows the pencil tip")
    if (!this.cur && (e.pointerType === "pen" || e.pointerType === "mouse") && !e.buttons) { if (K.TOOL.t === "eraser" || this.hoverEl) this.hover(e); if (e.pointerType === "pen") return; }
    if (this.pan && this.touches && this.touches.has(e.pointerId)) {
      if (this.curType === "pen" && (this.cur || Date.now() - (this.penAt || 0) < 600)) { this.touches.set(e.pointerId, [e.clientX, e.clientY]); return; }   // a palm moving as the Pencil writes must not slide the paper
      const was = this.touches.get(e.pointerId), sc = this.c.closest(".ink-focus-s");
      // two fingers: the paper under the point between them stays under it as they move, spread (zoom in) or close (zoom out)
      const two = () => { const [a, b] = this.touches.values(); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
      const m0 = this.touches.size === 2 ? two() : null;
      this.touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (sc && m0 && m0[2] > 40) {
        // measured from where the pinch began, so the small steps of each finger don't add up to drift; the point between the
        // fingers stays under them, so a pinch also pans
        const r = sc.getBoundingClientRect();
        if (!this.pinch) this.pinch = { z: this.liveZ(), d: m0[2], E: this.elAt(m0[0] - r.left, m0[1] - r.top) };
        const m1 = two(), P = this.pinch;
        this.liveSet(P.z * m1[2] / P.d, P.E, m1[0] - r.left, m1[1] - r.top);
      } else if (sc) { sc.scrollTop -= (e.clientY - was[1]) / this.touches.size; sc.scrollLeft -= (e.clientX - was[0]) / this.touches.size; }
      return;
    }
    this.moved(e);
    if (!this.cur || e.pointerId !== this.pid) return;
    K.handMoved();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], r = this.c.getBoundingClientRect();
    for (const ev of evs.length ? evs : [e]) {
      const p = this.pt(ev, r);
      if (this.cur.erase) { this.erase(p); continue; }
      const q = this.cur.p.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) < .8) continue;
      this.cur.p.push(p);
      if (Math.hypot(p[0] - this.holdAt[0], p[1] - this.holdAt[1]) > 3) this.hold(p);
    }
    if (this.cur.erase) { this.hover(e); return; }   // the eraser's ring moves with it as it rubs (person, thread 11281131e5a7)
    // the line under the pen is drawn once a frame, however many points arrive in it
    this.liveRaf ||= requestAnimationFrame(() => { this.liveRaf = 0; if (this.cur && !this.cur.erase) this.livePath.setAttribute("d", outline(this.cur)); });
  }
  hover(e) {
    if (!this.th || K.TOOL.t !== "eraser") { this.unhover(); return; }
    const [x, y] = this.pt(e), t = K.TOOL.t;
    let d = this.hoverEl;
    if (!d || !d.isConnected) { d = this.hoverEl = s("circle", { class: "ink-hover" }); this.gLive.append(d); }
    d.setAttribute("cx", x); d.setAttribute("cy", y); d.setAttribute("r", t === "eraser" || t === "hl" ? 8 : 2);
    d.setAttribute("data-t", t); d.style.color = t === "hl" ? "var(--pen-hl)" : K.PENS[K.TOOL.c] || K.PENS.ink;
  }
  unhover() { if (this.hoverEl) { this.hoverEl.remove(); this.hoverEl = null; } }
  moved(e) { const q = this.press; if (q && e.pointerId === q.id) q.far = Math.max(q.far, Math.hypot(e.clientX - q.x, e.clientY - q.y)); }
  hold(p) {
    this.holdAt = p; clearTimeout(this.holdT);
    this.holdT = setTimeout(() => {   // held still: the stroke becomes the shape it meant
      if (!this.cur || this.cur.erase || this.cur.t === "hl" || this.cur.lasso) return;
      const sn = snapShape(this.cur.p); if (!sn) return;
      this.cur.p = sn.p; this.cur.snap = sn.k; this.livePath.setAttribute("d", outline(this.cur));
    }, 500);
  }
  /** The eraser rubs: what it touches goes from view at once, and from the sheet as one step (one undo) when it lifts. Erasing
   *  each stroke as it was touched repainted the sheet and saved it for every one, which lagged a long rub. */
  erase(p) {
    const gone = this.cur.gone;
    for (const st of K.ownStrokes(this.th, this.sid)) if (!gone.has(st.id) && nearStroke(st, p[0], p[1], 8)) {
      gone.add(st.id);
      const el = this.gOwn.querySelector(`path[data-id="${CSS.escape(st.id)}"]`); if (el) el.style.display = "none";
    }
  }
  unerase(cur) { if (cur && cur.gone) for (const id of cur.gone) { const el = this.gOwn.querySelector(`path[data-id="${CSS.escape(id)}"]`); if (el) el.style.display = ""; } }
  cancel() { clearTimeout(this.holdT); this.unerase(this.cur); this.cur = null; this.gLive.replaceChildren(); this.el.removeAttribute("data-writing"); }
  up(e, cancelled) {
    this.moved(e);
    K.handMoved();
    if (e.pointerType === "pen") this.penAt = Date.now();
    // A tap: a finger or a click that stayed put, or the Pencil on a sheet you haven't written on (with ink there, its tap is a dot). Not with the pen or eraser on.
    const q = this.press, mine = q && q.id === e.pointerId;
    if (mine) this.press = null;
    const tap = !!mine && !cancelled && q.far < (e.pointerType === "mouse" ? 4 : 10) && (e.pointerType === "touch" || (!K.TOOL.pen && K.TOOL.t !== "eraser" && (e.pointerType !== "pen" || !K.ownStrokes(this.th, this.sid).length)));
    if (tap) this.tap = true;
    if (this.touches) { this.touches.delete(e.pointerId); if (this.touches.size < 2 && this.pinch) { this.pinch = null; this.liveEnd(); } if (!this.touches.size) this.pan = false; }
    if (!this.cur || e.pointerId !== this.pid) return;
    clearTimeout(this.holdT);
    const cur = this.cur; this.cur = null; this.el.removeAttribute("data-writing");
    if (cur.erase) { if (cancelled) this.unerase(cur); else if (cur.gone.size) K.eraseStrokes(this.th, this.sid, [...cur.gone]); return; }
    if (tap) { this.gLive.replaceChildren(); return; }   // it opens the page, so it leaves no dot
    if (cancelled && cur.p.length < 3) { this.gLive.replaceChildren(); return; }
    if (cur.lasso) {
      const b = isLoop(cur.p, 10) || bbox(cur.p), r = this.c.getBoundingClientRect(), k = r.width / W;
      const R = new DOMRect(r.left + b.x * k, r.top + b.y * k, b.w * k, b.h * k);
      const st = { id: cur.id, t: "pen", c: "ink", w: 2, p: cur.p };
      this.gLive.replaceChildren();
      import("./over.js").then(m => m.bubble({ th: this.th, sid: this.sid, R, sheet: this, stroke: st }));
      return;
    }
    const st = { id: cur.id, t: cur.t, c: cur.c, w: cur.w, p: cur.p.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(p[2] * 100) / 100]) };
    if (cur.snap) st.snap = cur.snap;
    this.gLive.replaceChildren();
    // writing near the bottom grows the paper two lines, once the pen lifts: growing under a moving pen shifted the chat as it wrote
    if (this.mode !== "focus" && Math.max(...st.p.map(q => q[1])) > this.H - LINE * 1.2) this.extra += 2 * LINE;
    K.addStroke(this.th, this.sid, st, { title: this.model().title, h: this.H });
  }
  /** Flash the sheet (its card was clicked). */
  flash() { this.el.removeAttribute("data-flash"); void this.el.offsetWidth; this.el.setAttribute("data-flash", ""); setTimeout(() => this.el.removeAttribute("data-flash"), 1600); }
}

/** The live sheet of chat th and id sid, if one is on the page. */
export const liveSheet = (th, sid) => { const v = LIVE.get(th + "\0" + sid); return v && v.el.isConnected ? v.sheet : null; };
/** Repaint chat th's sheets (a post that touches them arrived). */
export function repaintSheets(th) { for (const [k, v] of LIVE) if (k.startsWith(th + "\0") && v.el.isConnected) v.sheet.paint(); }

function liveEl(th, sid, offer) {
  const k = th + "\0" + sid, had = LIVE.get(k);
  if (had) {
    if (!had.el.isConnected && had.ghost && had.ghost.isConnected) had.ghost.replaceWith(had.el);
    if (!had.el.isConnected) { had.sheet.offer = offer; had.sheet.paint(); return had.el; }
    const c = had.el.cloneNode(false); c._real = had.el; had.ghost = c; return c;
  }
  for (const [kk, v] of LIVE) if (LIVE.size > 24 && !v.el.isConnected) { v.sheet.ac.abort(); LIVE.delete(kk); }
  const sheet = new Sheet(th, sid, { offer });
  LIVE.set(k, { el: sheet.el, sheet });
  return sheet.el;
}

// ---------- going to a sheet ----------
const SEEN = new Set();
/** A jump up the chat is the reader's own move: once it lands, tell the chat (comms.js "rc-hand") so it stops holding the end,
 *  or the composer's ink chip appearing after the next stroke would pin the chat back to the bottom. */
function letGo() {
  const box = document.querySelector("#main .cm-msgs"); if (!box) return;
  let done = false; const go = () => { if (done) return; done = true; box.dispatchEvent(new Event("rc-hand")); };
  box.addEventListener("scrollend", go, { once: true }); setTimeout(go, 1200);
}
/** Scroll the chat so the ink on message art is in view: post's agent layer, else the person's own strokes, else any ink.
 *  A long message with ink low down (under its pictures) would otherwise be centred on its middle, far from the drawing. */
function toInk(art, post) {
  const box = document.querySelector("#main .cm-msgs"), svg = art.querySelector("svg.ink-mark[data-sid]"); if (!box || !svg) return false;
  const seen = el => { const r = el && el.getBoundingClientRect(); return r && r.width + r.height > 2 ? r : null; };
  const r = seen(post && svg.querySelector(`g.ink-layer[data-post="${CSS.escape(post)}"]`)) || seen(svg.querySelector("g.ink-own")) || seen(svg.querySelector("g.ink-layers")); if (!r) return false;
  const b = box.getBoundingClientRect(), mid = r.height > b.height * .8 ? r.top - b.top - 48 : r.top + r.height / 2 - (b.top + b.height / 2);
  box.scrollBy({ top: mid, behavior: "smooth" }); return true;
}
/** Scroll to sheet sid in chat th, flash it, and replay post's layer on it. A message ref scrolls to that message. */
export function goSheet(th, sid, post) {
  if (/^m-/.test(sid)) {
    const art = document.querySelector(`#main article.msg[data-key="${CSS.escape(sid.slice(2))}"]`);
    if (art) { K.setInkOff(false); toInk(art, post) || art.scrollIntoView({ block: "center", behavior: "smooth" }); letGo(); art.classList.remove("msg-flash"); void art.offsetWidth; art.classList.add("msg-flash"); }
    return;
  }
  const sh = liveSheet(th, sid); if (!sh) return;
  sh.el.scrollIntoView({ block: "center", behavior: "smooth" }); letGo(); sh.flash();
  if (post) setTimeout(() => sh.replay(post), 350);
}

// ---------- the fence ----------
/** ```ink: an offer draws the sheet; on= draws a card in the agent's post that jumps to the sheet. */
export function inkFigure(code, { title, info } = {}) {
  const r = parseInk(info || "", code), ctx = chatCtx();
  if (!ctx || !ctx.th) return staticSheet(r);
  const th = ctx.th, post = S.byId[ctx.id];
  if (!post || K.isPerson(post.from)) return staticSheet(r);
  if (r.info.on) return markCard(th, post, r);
  const sid = K.offerId(post, info || "", code), sh = K.fold(th).sheets.get(sid);
  if (sh && sh.home && sh.home !== post.id) return homeCard(th, sid, sh);
  return liveEl(th, sid, r);
}
function staticSheet(r) {
  const sheet = new Sheet(null, r.info.id || "x", { mode: "static", offer: r });
  return sheet.el;
}
function markCard(th, post, r) {
  const sid = r.info.on, sh = K.fold(th).sheets.get(sid);
  if (!SEEN.has(post.id)) { SEEN.add(post.id); queueMicrotask(() => { const v = liveSheet(th, sid); if (v) v.paint(); }); }
  const n = r.marks.filter(m => m.k !== "clear").length, k = r.skipped.length;
  const kinds = {}; for (const m of r.marks) if (m.k !== "clear") kinds[m.k === "text" ? "note" : m.k] = (kinds[m.k === "text" ? "note" : m.k] || 0) + 1;
  const what = Object.entries(kinds).slice(0, 4).map(([w, c]) => c > 1 ? `${c} ${w}s` : w).join(", ");
  const missing = !/^m-|^board$/.test(sid) && !(sh && sh.offers.length);
  const name = sheetTitle(sh, sid);
  const meta = missing ? `No sheet "${sid}" in this chat` : [plural(n, "mark"), what, k ? `${plural(k, "line")} skipped` : null].filter(Boolean).join(" · ");
  return h("a", { class: "ink-card", href: "#", "data-err": missing || k ? "" : null, style: `--ag:${K.agentPen(th, post.from)}`,
    title: k ? "Skipped: " + r.skipped.map(x => x.raw.trim()).join(" | ") : `Go to ${name}`,
    onclick: e => { e.preventDefault(); goSheet(th, sid, post.id); } },
    thumb(th, sid, { marks: r.marks, who: post.from }),
    h("span", {}, h("b", {}, r.marks.some(m => m.k === "clear") && !n ? `Cleared its marks on ${name}` : `Marked up ${name}`), h("span", { class: "meta" }, meta)));
}
function homeCard(th, sid, sh) {
  return h("a", { class: "ink-card", href: "#", "data-home": "", onclick: e => { e.preventDefault(); goSheet(th, sid); } },
    thumb(th, sid), h("span", {}, h("b", {}, sheetTitle(sh, sid)), h("span", { class: "meta" }, "Offered again further down: write there")));
}

// ---------- the Write page (a phone, or anyone who wants a finger to draw) ----------
let FOCUS = null;
const typing = e => { const t = e.target; return t && t.closest && !!t.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])"); };
export function openFocus(th, sid) {
  closeFocus();
  const sheet = new Sheet(th, sid, { mode: "focus" });
  const done = () => closeFocus();
  const bar = h("div", { class: "ink-focus-tb", role: "toolbar", "aria-label": "Pen" });
  const sc = h("div", { class: "ink-focus-s" }, h("div", { class: "ink-pad" }, sheet.el));
  const back = document.activeElement;
  const page = h("div", { class: "ink-focus", role: "dialog", "aria-modal": "true", tabindex: "-1", "data-th": th, "aria-label": "Write on " + sheet.model().title },
    h("div", { class: "ink-focus-h" }, h("b", {}, sheet.model().title), button("Done", done, { kind: "primary", size: "s", cls: "ink-done" })),
    sc, bar);
  const send = sheet.send = button("Send", () => { closeFocus(); dispatchEvent(new CustomEvent("ink:send", { detail: { th, sids: [sid] } })); }, { kind: "primary", size: "s", cls: "ink-send", title: "Send what you wrote" });
  send.disabled = !(K.inkPending(th)?.sheets || []).includes(sid);
  const place = movable(bar, page, sheet.ac.signal);
  // a way out that is always on screen, wherever the header ends up
  const shut = button("Close", done, { kind: "icon", size: "s", icon: "close", cls: "ink-close", title: "Close the Write page (what you wrote stays)" });
  import("./toolbar.js").then(m => { bar.replaceChildren(place.grip, ...m.toolRow(th, { dock: "focus" }), h("hr"), send, shut); place(); }).catch(() => {});
  const key = e => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".ink-bubble")) { e.preventDefault(); done(); } };
  addEventListener("keydown", key, { signal: sheet.ac.signal });
  document.body.append(page);
  FOCUS = { page, sheet, back };
  document.documentElement.setAttribute("data-ink-focus", "");
  sheet.open(sc);
  // zoom: − and + by the title (the % between them goes back to the sheet's width), a pinch, Ctrl/⌘ and the wheel (a trackpad's
  // pinch), and Ctrl/⌘ with + − 0
  const mid = () => [sc.clientWidth / 2, sc.clientHeight / 2];
  const pct = h("button", { type: "button", class: "ink-zoom-n", title: "Back to the sheet's width", "aria-label": "Zoom 100%, back to the sheet's width" }, "100%");
  const zb = (label, ic) => h("button", { type: "button", class: "ink-zoom-b", title: label, "aria-label": label }, icon(ic));
  const zin = zb("Zoom in", "plus"), zout = zb("Zoom out", "minus");
  zin.onclick = () => sheet.zoomAt(1.25, ...mid()); zout.onclick = () => sheet.zoomAt(.8, ...mid()); pct.onclick = () => sheet.zoomAt(1 / (sheet.zoom || 1), ...mid());
  sheet.onzoom = z => { const n = Math.round(z * 100); pct.textContent = n + "%"; pct.setAttribute("aria-label", tr(`Zoom ${n}%, back to the sheet's width`)); zin.disabled = z >= ZMAX - 1e-3; zout.disabled = z <= ZMIN + 1e-3; };
  const zg = h("span", { class: "ink-zoom", role: "group", "aria-label": "Zoom" }, zout, pct, zin);
  page.firstElementChild.insertBefore(zg, page.firstElementChild.lastElementChild);
  const pp = paperPick(th, sid); sheet.ppx = [pp]; page.firstElementChild.insertBefore(pp, zg); sheet.paint();
  sc.addEventListener("wheel", e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault(); const r = sc.getBoundingClientRect();
    sheet.wheelZoom(Math.exp(-Math.max(-50, Math.min(50, e.deltaMode ? e.deltaY * 16 : e.deltaY)) * .01), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false, signal: sheet.ac.signal });
  // Safari on a Mac pinches with gesture events, not the wheel; on an iPad the fingers' own pointers do it (Sheet.move)
  let gz = null;
  const gp = e => { const r = sc.getBoundingClientRect(); return [(e.clientX ?? r.left + r.width / 2) - r.left, (e.clientY ?? r.top + r.height / 2) - r.top]; };
  sc.addEventListener("gesturestart", e => { e.preventDefault(); if (sheet.touches && sheet.touches.size) return; const p = gp(e); gz = { z: sheet.liveZ(), E: sheet.elAt(...p) }; }, { signal: sheet.ac.signal });
  sc.addEventListener("gesturechange", e => { e.preventDefault(); if (gz && e.scale > 0) sheet.liveSet(gz.z * e.scale, gz.E, ...gp(e)); }, { signal: sheet.ac.signal });
  sc.addEventListener("gestureend", e => { e.preventDefault(); if (gz) { gz = null; sheet.liveEnd(); } }, { signal: sheet.ac.signal });
  addEventListener("keydown", e => {
    if (e.altKey || typing(e)) return;
    // Ctrl/⌘ with + − 0; and, as in drawing apps, Shift+0 or Shift+1 back to 100% (the sheet's width)
    const f = e.ctrlKey || e.metaKey ? { "=": 1.25, "+": 1.25, "-": .8, "_": .8, "0": 1 / (sheet.zoom || 1) }[e.key]
      : e.shiftKey && e.code === "Digit0" ? 1 / (sheet.zoom || 1) : 0;
    if (e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "Digit1") {   // Fit: the whole sheet in view, never past its width
      e.preventDefault(); const z = sheet.zoom || 1, hh = sheet.c.offsetHeight / z;
      sheet.zoomAt(Math.max(ZMIN, Math.min(1, (sc.clientHeight - 16) / hh)) / z, sc.clientWidth / 2, 0);
      requestAnimationFrame(() => { const r = sheet.c.getBoundingClientRect(), v = sc.getBoundingClientRect(); sc.scrollTop += r.top + r.height / 2 - (v.top + sc.clientHeight / 2); sc.scrollLeft += r.left + r.width / 2 - (v.left + sc.clientWidth / 2); });
      return;
    }
    if (!f) return;
    e.preventDefault(); sheet.zoomAt(f, ...mid());
  }, { signal: sheet.ac.signal });
  // a mouse moves the page with Space held (or the middle button) and a drag, as in drawing apps; a pen or finger already can
  let space = false, grab = null;
  const keyNative = () => { const a = document.activeElement; return a && a !== page && a !== document.body && a.matches(":focus-visible"); };   // a keyboard user's Space still presses the focused button
  addEventListener("keydown", e => {
    if (e.code !== "Space" || typing(e) || keyNative()) return;
    e.preventDefault(); if (!space) { space = true; page.setAttribute("data-pan", ""); }
  }, { capture: true, signal: sheet.ac.signal });
  const spaceUp = e => { if (e.code && e.code !== "Space") return; if (e.type === "keyup" && space) e.preventDefault(); space = false; if (!grab) page.removeAttribute("data-pan"); };
  addEventListener("keyup", spaceUp, { capture: true, signal: sheet.ac.signal });
  addEventListener("blur", spaceUp, { signal: sheet.ac.signal });
  sc.addEventListener("pointerdown", e => {
    if (e.pointerType !== "mouse" || !(e.button === 1 || (e.button === 0 && space))) return;
    e.preventDefault(); e.stopPropagation();
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop };
    page.setAttribute("data-pan", "grab");
    try { sc.setPointerCapture(e.pointerId); } catch (err) {}
  }, { capture: true, signal: sheet.ac.signal });
  sc.addEventListener("pointermove", e => {
    if (!grab || e.pointerId !== grab.id) return;
    e.stopPropagation();
    sc.scrollLeft = grab.l - (e.clientX - grab.x); sc.scrollTop = grab.t - (e.clientY - grab.y);
  }, { capture: true, signal: sheet.ac.signal });
  const letGo = e => { if (!grab || e.pointerId !== grab.id) return; e.stopPropagation(); grab = null; space ? page.setAttribute("data-pan", "") : page.removeAttribute("data-pan"); };
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) sc.addEventListener(t, letGo, { capture: true, signal: sheet.ac.signal });
  sc.addEventListener("auxclick", e => { if (e.button === 1) e.preventDefault(); }, { signal: sheet.ac.signal });   // no autoscroll or paste
  page.focus({ preventScroll: true });
}
/** The Write page's toolbar sits on an edge of the page: dragged (by its grip or any bare part of it) it follows the hand, and let
 *  go it slides to the nearest edge, lying along it (the person, 113021176091: "make the palette bar snap to edges"). On the left
 *  or right it stands upright. The place is kept as {edge, t}: t the share along the edge, so it survives a turned iPad. Arrow
 *  keys on the grip move it along its edge, or across to the edge they point at. */
const TB = "dash.ink.tb", EDGES = ["top", "right", "bottom", "left"], M = 12;
export function movable(bar, page, signal, { key = TB, top: headOf = () => page.firstElementChild.offsetHeight, fallback = { edge: "bottom", t: .5 } } = {}) {
  const grip = h("button", { type: "button", class: "ink-grip", "aria-label": "Move the toolbar", title: "Drag to move the toolbar; it settles on the nearest edge" });
  let at = null, from = null;
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (v && EDGES.includes(v.edge) && Number.isFinite(v.t)) at = { edge: v.edge, t: Math.max(0, Math.min(1, v.t)) };
    else if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) at = { edge: v[1] < .25 ? "top" : "bottom", t: v[0] };   // the old free place
  } catch (e) {}
  at ||= { ...fallback };
  const area = () => { const top = headOf(); return { l: 0, t: top, w: page.clientWidth, h: page.clientHeight - top }; };
  const xy = (edge, t) => {
    const A = area(), w = bar.offsetWidth, hh = bar.offsetHeight, inset = edge === "bottom" ? M + safeBottom() : M;
    if (edge === "top" || edge === "bottom") return [A.l + M + t * Math.max(0, A.w - w - 2 * M), edge === "top" ? A.t + M : A.t + A.h - hh - inset];
    return [edge === "left" ? A.l + M : A.l + A.w - w - M, A.t + M + t * Math.max(0, A.h - hh - 2 * M)];
  };
  const put = ([x, y]) => Object.assign(bar.style, { left: Math.round(x) + "px", top: Math.round(y) + "px", bottom: "auto", translate: "none" });
  const side = e => (bar.dataset.edge = e, e === "left" || e === "right" ? bar.setAttribute("aria-orientation", "vertical") : bar.setAttribute("aria-orientation", "horizontal"));
  const place = (glide = false) => {
    side(at.edge);
    const go = () => put(xy(at.edge, at.t));
    if (!glide || matchMedia("(prefers-reduced-motion: reduce)").matches) { bar.removeAttribute("data-gliding"); return go(); }
    bar.setAttribute("data-gliding", ""); go();
    clearTimeout(bar._glide); bar._glide = setTimeout(() => bar.removeAttribute("data-gliding"), 260);
  };
  const keep = () => { try { localStorage.setItem(key, JSON.stringify(at)); } catch (e) {} };
  /** The edge nearest the bar's middle; across a wide page the bar would rather lie flat, so the sides need to be clearly nearer. */
  const nearest = () => {
    const A = area(), b = bar.getBoundingClientRect(), p = page.getBoundingClientRect();
    const cx = b.left - p.left + b.width / 2, cy = b.top - p.top + b.height / 2;
    const d = { top: cy - A.t, bottom: A.t + A.h - cy, left: (cx - A.l) * 1.4, right: (A.l + A.w - cx) * 1.4 };
    return { A, cx, cy, edge: EDGES.reduce((a, e) => d[e] < d[a] ? e : a, "bottom") };
  };
  /** Settle on the nearest edge, at the share along it where the bar was let go. */
  const snap = () => {
    const { A, cx, cy, edge } = nearest();
    side(edge);   // upright or flat first: its size along the edge depends on it
    const w = bar.offsetWidth, hh = bar.offsetHeight, cl = n => Math.max(0, Math.min(1, n));
    const t = edge === "top" || edge === "bottom" ? cl((cx - w / 2 - A.l - M) / Math.max(1, A.w - w - 2 * M)) : cl((cy - hh / 2 - A.t - M) / Math.max(1, A.h - hh - 2 * M));
    at = { edge, t }; keep(); place(true);
  };
  bar.addEventListener("pointerdown", e => {
    if (e.target !== bar && e.target !== grip) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault(); const r = bar.getBoundingClientRect(); from = [e.pointerId, e.clientX - r.left, e.clientY - r.top, e.clientX, e.clientY, false];
    bar.removeAttribute("data-gliding");
    bar.setPointerCapture(e.pointerId);
  }, { signal });
  bar.addEventListener("pointermove", e => {
    if (!from || e.pointerId !== from[0]) return;
    if (!from[5] && Math.hypot(e.clientX - from[3], e.clientY - from[4]) < 4) return;
    if (!from[5]) { from[5] = true; bar.setAttribute("data-dragging", ""); }
    const p = page.getBoundingClientRect(), w = bar.offsetWidth, hh = bar.offsetHeight, top = headOf();
    put([Math.max(0, Math.min(page.clientWidth - w, e.clientX - p.left - from[1])), Math.max(top, Math.min(page.clientHeight - hh, e.clientY - p.top - from[2]))]);
    page.dataset.snapTo = nearest().edge;   // the edge it will settle on lights while it is carried
  }, { signal });
  const end = e => { if (!from || e.pointerId !== from[0]) return; const moved = from[5]; from = null; bar.removeAttribute("data-dragging"); delete page.dataset.snapTo; if (moved) snap(); };
  bar.addEventListener("pointerup", end, { signal }); bar.addEventListener("pointercancel", end, { signal }); bar.addEventListener("lostpointercapture", end, { signal });
  grip.addEventListener("keydown", e => {
    const k = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" }[e.key]; if (!k) return;
    e.preventDefault();
    const flat = at.edge === "top" || at.edge === "bottom", along = flat ? k === "left" || k === "right" : k === "top" || k === "bottom";
    if (along) at = { edge: at.edge, t: Math.max(0, Math.min(1, at.t + (k === "left" || k === "top" ? -.1 : .1))) };
    else if (k !== at.edge) at = { edge: k, t: .5 };
    keep(); place(true);
  }, { signal });
  addEventListener("resize", () => place(), { signal });
  place.grip = grip; place.at = () => ({ ...at }); return place;
}
let SAB = null;   // the phone's home bar: env() can't be read from script, so a probe that is as tall as it
const safeBottom = () => {
  if (!SAB || !SAB.isConnected) { SAB = h("div", { "aria-hidden": "true", style: "position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none" }); document.body.append(SAB); }
  return SAB.offsetHeight;
};
export function closeFocus() {
  if (!FOCUS) return;
  const back = FOCUS.back, FOCUS_TH = FOCUS.sheet.th; FOCUS.sheet.ac.abort(); FOCUS.page.remove(); FOCUS = null;
  if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
  document.documentElement.removeAttribute("data-ink-focus");
  dispatchEvent(new CustomEvent("ink:change", { detail: { th: FOCUS_TH, pendOnly: true } }));   // what waited under the page draws now
}
