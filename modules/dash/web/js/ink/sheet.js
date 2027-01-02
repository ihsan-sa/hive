// A writing space in the chat (thread 112515205dbf; design ~/designs/ink-chat/HANDOFF.md §1-3).
// ```ink with no on= offers a sheet: printed problem on ruled (grid, dot, blank) paper the person writes on with a Pencil, a pen,
// a mouse drag, or a finger on the Write page. ```ink on=<id> draws on one: in the agent's post it is a card that jumps to the
// sheet, and on the sheet it is a layer in that agent's pen that writes itself on once.
// The sheet is a live element (the pybox.js pattern): one per chat and sheet id, kept across the chat's redraws.
import { h, s, tr } from "../core/dom.js";
import { S, UNSURE, unsure } from "../core/store.js";
import { agentLabel, capFirst } from "../core/model.js";
import { chatCtx, chatView, inChat } from "../rich/artifact.js";
import { printedNodes, picSrc } from "./printed.js";
import { button } from "../ui/kit.js";
import { studyButton } from "../ui/study.js";   // the camera on a real board, the Hive watching with you
import { icon } from "../ui/icons.js";
import { parseInk, inkBox, W, LINE, G } from "./grammar.js";
import { span, mark, lag, log as slog, watch as watchStalls } from "./stall.js";
import * as K from "./store.js";
import { putPic, picItem, picUrl } from "./pics.js";
import { outline, outlineOf, markParts, bbox, snapShape, nearStroke, isLoop, writeMs, noteMs, plen, FAR, setMeasure, handJitter, handSlope, noteBox, hitBox, blocked, circuits, chartEdge, PLOTS, clearLabel, besidePic, nodeName, PARTS } from "./draw.js";

// Notes are measured in the hand font they are drawn in, so they wrap and keep clear of each other as drawn (the person,
// 120116155d82: "sometimes their text overlaps"). The font is the device's own (css --hand), so it is read off the page.
let MCTX = null, MFONT = null, HANDOK = 0; const MW = new Map();
// What the lasso's Copy or Cut took (Paste brings it back, in any sheet of this page), and what the clipboard says meanwhile, so
// a paste can tell this ink from a picture copied elsewhere afterwards.
let CLIP = null;
const CLIP_SAY = "Ink from the whiteboard";
const PEN_NAMES = { ink: "Black", blue: "Blue", red: "Red", green: "Green", orange: "Orange", purple: "Purple", pink: "Pink", teal: "Teal" };
if (typeof document !== "undefined") setMeasure((str, n) => {
  if (!MFONT) { try { MFONT = getComputedStyle(document.documentElement).getPropertyValue("--hand").trim() || "cursive"; MCTX = document.createElement("canvas").getContext("2d"); } catch (e) { return 0; } }
  if (!MCTX) return 0;
  // the bundled face may still be loading: widths taken in a fallback are dropped once it lands, and the sheets lay out again
  if (!HANDOK && document.fonts) { HANDOK = 1; document.fonts.load('22px "Hive Hand"').then(() => { MW.clear(); dispatchEvent(new CustomEvent("ink:change", { detail: { font: true } })); }).catch(() => {}); }
  const k = n + "\0" + str; let v = MW.get(k);
  if (v === undefined) { MCTX.font = `${n}px ${MFONT}`; v = MCTX.measureText(str).width * 1.02 + n * .1; if (MW.size > 5000) MW.clear(); MW.set(k, v); }
  return v;
});

const LIVE = new Map();   // th \0 sid -> {el, ghost, sheet}
const COLORS = { red: "var(--mk-red)", violet: "var(--mk-violet)", purple: "var(--mk-violet)", teal: "var(--mk-teal)", orange: "var(--mk-orange)", blue: "var(--pen-blue)", green: "var(--pen-green)", black: "var(--ink)" };
export const sheetTitle = (sh, sid) => sid === "board" ? "Whiteboard" : /^m-/.test(sid) ? msgName(S.byId[sid.slice(2)]) : /^f-/.test(sid) && sh && sh.name ? `${sh.name}, page ${sh.p || 1}` : (sh && sh.title) || "Writing space";
const msgName = post => !post ? "a message" : K.isPerson(post.from) ? "your message" : capFirst(agentLabel(post.from) || post.from) + "'s message";
/** A sheet named in a sentence ("Ink on your message and Problem 1"): the sheet's own title, the whiteboard, whose message. */
export const placeName = (th, sid) => {
  const sh = th ? K.fold(th).sheets.get(sid) : null, post = /^m-/.test(sid) ? S.byId[sid.slice(2)] : null;
  return sid === "board" ? "the whiteboard" : /^m-/.test(sid) ? (!post ? "a message" : K.isPerson(post.from) ? "your message" : (agentLabel(post.from) || post.from) + "'s message")
    : /^f-/.test(sid) ? (sh && sh.name ? `${sh.name}, page ${sh.p || 1}` : "a file") : (sh && sh.title) || "a writing space";
};
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Per-sheet choices kept on this device: the paper under the ink and how the sheet sits in the chat (the person, 113021176091)
const FOLD = "dash.ink.fold", PAPER = "dash.ink.paper", TONE = "dash.ink.tone";
const kept = k => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
const BIG = "dash.ink.big";   // th\0sid -> 1: sheets written on here while their printed problem was set bigger (Sheet.printSize)
const folds = () => kept(FOLD), papers = () => kept(PAPER);
export const PAPERS = [["ruled", "Ruled"], ["grid", "Grid"], ["dot", "Dots"], ["blank", "Blank"]];
// the paper's tone: the dash's own surface, white paper even in the dark (what a printout looks like), a soft grey that is easy on
// the eyes, or near-black paper even in a light app (the person, 121221101fd3: "make it so I can change between light and dark").
// A pick holds for its sheet and becomes this device's tone for sheets not set yet ("*"); "theme" keeps a sheet on the app's theme,
// shown as Match app ("Theme" didn't say it follows the app: design pass 12-15 #8).
export const TONES = [["", "Match app"], ["light", "Light"], ["soft", "Soft"], ["dark", "Dark"]];
export const toneOf = (th, sid) => { const all = kept(TONE), v = all[th + "\0" + sid] || all["*"] || ""; return v === "theme" ? "" : v; };
const appDark = () => { const t = document.documentElement.dataset.theme; return t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches); };
/** Whether a sheet's paper shows dark now: Dark, or Match app or Soft in a dark app. */
export const darkPaper = (th, sid) => { const t = toneOf(th, sid); return t === "dark" || (t !== "light" && appDark()); };
export function setTone(th, sid, v) {
  const all = kept(TONE); all[th + "\0" + sid] = all["*"] = v || "theme";
  try { localStorage.setItem(TONE, JSON.stringify(all)); } catch (e) {}
  dispatchEvent(new CustomEvent("ink:paper", { detail: null }));   // every sheet: those not set follow the new default
}
// the sun/moon by the Paper button: one tap flips the paper between light and dark from what it shows now. A ⋯ menu has none: its
// Light and Dark chips are the one tap there, and a Dark paper row under them was a second switch for the same thing that read
// checked while Match app was chosen too (design pass 12-15 #8).
const dkSync = b => { const [th, sid] = b.inkKey, d = darkPaper(th, sid), l = d ? "Light paper" : "Dark paper";
  if (b.dataset.dark === String(d)) return;
  b.dataset.dark = String(d);
  b.replaceChildren(icon(d ? "sun" : "moon")); b.title = l; b.setAttribute("aria-label", l); };
let DKON = false;
const dkWatch = () => {
  if (DKON) return; DKON = true;
  const all = () => { for (const b of document.querySelectorAll(".ink-pp-dk")) if (b.inkKey) dkSync(b); };
  addEventListener("ink:paper", all);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", all);
  new MutationObserver(all).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
};
/** The paper of a sheet as shown here: the person's pick, else what the agent asked for, else ruled. */
export const paperOf = (th, sid, asked) => papers()[th + "\0" + sid] || asked || "dot";
export function setPaper(th, sid, v, key = PAPER) {
  const all = kept(key), k = th + "\0" + sid;
  if (v) all[k] = v; else delete all[k];
  try { localStorage.setItem(key, JSON.stringify(all)); } catch (e) {}
  dispatchEvent(new CustomEvent("ink:paper", { detail: { th, sid } }));
}
/** The paper picker: a button that opens four swatches (ruled, grid, dots, blank) and the paper's tone under them. With rows (in a
 *  ⋯ menu) the swatches and tones show inline under a "Paper" heading, and the sun/moon is left out: the tones are right there. */
export function paperPick(th, sid, { rows = false } = {}) {
  const menu = h("div", rows ? { class: "ink-pp-m", role: "group", "aria-label": "Paper" } : { class: "ink-pp-m", role: "menu", "aria-label": "Paper", hidden: "" });
  const opts = PAPERS.map(([v, label]) => h("button", { type: "button", role: "menuitemradio", class: "ink-pp-o", "data-v": v, onclick: e => { e.stopPropagation(); setPaper(th, sid, v); rows ? mark() : shut(); } },
    h("span", { class: "ink-pp-sw", "data-paper": v }), h("span", {}, label)));
  const tones = TONES.map(([v, label]) => h("button", { type: "button", role: "menuitemradio", class: "ink-pp-t", "data-v": v, onclick: e => { e.stopPropagation(); setTone(th, sid, v); mark(); } }, label));
  menu.append(h("div", { class: "ink-pp-r", role: "group", "aria-label": "Pattern" }, ...opts), h("div", { class: "ink-pp-tr", role: "group", "aria-label": "Tone" }, ...tones));
  let cell = null;
  const mark = () => { const cur = paperOf(th, sid, cell.dataset.cur), tone = toneOf(th, sid); for (const o of opts) o.setAttribute("aria-checked", String(o.dataset.v === cur)); for (const o of tones) o.setAttribute("aria-checked", String(o.dataset.v === tone)); };
  if (rows) {
    cell = h("div", { class: "ink-pp ink-pp-rows" }, h("div", { class: "ink-mh" }, icon("layers"), h("span", {}, tr("Paper"))), menu);
    cell.mark = mark; cell.shut = () => {};
    addEventListener("ink:paper", () => { if (cell.isConnected) mark(); });
    requestAnimationFrame(mark);
    return cell;
  }
  const dk = button("Dark paper", e => { e.stopPropagation(); setTone(th, sid, darkPaper(th, sid) ? "light" : "dark"); dkSync(dk); if (!menu.hidden) mark(); }, { kind: "icon", size: "s", icon: "moon", cls: "ink-pp-dk" });
  dk.inkKey = [th, sid]; dkSync(dk); dkWatch();
  const b = button("Paper", () => menu.hidden ? open() : shut(), { kind: "icon", size: "s", icon: "layers", cls: "ink-pp-b" });
  b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
  cell = h("span", { class: "ink-pp" }, dk, b, menu);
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
/** A ⋯ menu: b opens and shuts menu; a tap outside cell, or Escape, shuts it (Escape then goes no further, so the page stays).
 *  Arrow keys move between its rows. */
export function popMenu(b, menu, cell = b.parentNode) {
  let ac = null;
  const rows = () => [...menu.querySelectorAll("button:not([disabled])")].filter(x => x.offsetParent);
  const shut = (back = false) => { if (menu.hidden) return; menu.hidden = true; b.setAttribute("aria-expanded", "false"); if (ac) ac.abort(); ac = null; if (back) b.focus({ preventScroll: true }); };
  const open = () => {
    if (!menu.hidden) return;
    menu.hidden = false; b.setAttribute("aria-expanded", "true"); menu.dispatchEvent(new Event("ink:open"));
    ac = new AbortController();
    const box = cell || b.parentNode;
    addEventListener("pointerdown", e => { if (!box.isConnected || !box.contains(e.target)) shut(); }, { capture: true, signal: ac.signal });
    addEventListener("keydown", e => { if (!box.isConnected) { shut(); return; } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(true); } }, { capture: true, signal: ac.signal });
    const r = rows(); (menu.querySelector("[aria-checked=true]") || r[0])?.focus({ preventScroll: true });
  };
  b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
  b.addEventListener("click", () => menu.hidden ? open() : shut());
  menu.addEventListener("keydown", e => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return;
    const r = rows(), i = r.indexOf(document.activeElement); if (!r.length) return;
    e.preventDefault(); r[(i + d + r.length) % r.length].focus();
  });
  return { open, shut };
}
const moreBtn = (cls, title) => h("button", { type: "button", class: cls, "aria-label": tr("More"), title: tr(title) }, icon("more"));
const menuRow = (ic, label, on, cls = "") => h("button", { type: "button", role: "menuitem", class: ("ink-mi " + cls).trim(), onclick: on }, icon(ic), h("span", {}, tr(label)));
const fitRow = on => {
  // the key's name as the keyboard prints it, from the old title's translation ("Pos1" in German, "Inicio" in Spanish), set as text
  // so lang() doesn't read it as the Home page (design pass 12-15 #9)
  const r = menuRow("fit", "All your work in view", on, "ink-mi-home"), key = (/\(([^()]+)\)\s*$/.exec(tr("All your work in view (Home)")) || [])[1];
  r.setAttribute("aria-keyshortcuts", "Home");
  if (key) { const k = h("kbd", { "aria-hidden": "true" }); k.textContent = key; r.append(k); }
  return r;
};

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
  const R = r.getBoundingClientRect(); if (!R.width && !R.height) return null;
  // the letters beside the words, on their line and the lines either side, near enough for a ring round them to run through
  // (draw.js ringRound keeps off them: a ring round "sin(x²)" cut the = before it and the + after it). Words that wrap are left be
  const hs = [...r.getClientRects()].map(q => q.height).filter(Boolean), near = [];
  if (hs.length && R.height < 1.5 * Math.max(...hs)) {
    const ax = R.height * 2, g = document.createRange();
    for (let j = Math.max(0, i - 120); j < Math.min(flat.length, i + want.length + 120); j++) {
      if ((j >= i && j < i + want.length) || flat[j] === " ") continue;
      const [n, o] = map[j]; if (o >= n.nodeValue.length || /\s/.test(n.nodeValue[o])) continue;
      try { g.setStart(n, o); g.setEnd(n, o + 1); } catch (e) { continue; }
      const q = g.getBoundingClientRect();
      if (q.width && q.right > R.left - ax && q.left < R.right + ax && q.bottom > R.top - R.height && q.top < R.bottom + R.height) near.push(q);
    }
  }
  if (near.length) R.near = near;
  return R;
}
/** A box on the page (a client rect) in sheet units: C the frame's rect, k units per pixel; with the letters beside it (wordsRect). */
export const toUnits = (R, C, k) => {
  const b = { x: (R.left - C.left) * k, y: (R.top - C.top) * k, w: R.width * k, h: R.height * k };
  if (R.near) b.near = R.near.map(q => toUnits(q, C, k));
  return b;
};

// ---------- an agent's layer as SVG ----------
/** One mark as a <g class=ink-ag>: paths in its pen and its note, with write-on timing from `at` (ms). Returns {g, at} or null. */
function markG(m, seed, own, find, H, at, pen, z = 1, id = null) {
  let p; try { p = markParts(m, seed, own, find, H, z); } catch (e) { console.warn("ink mark", m, e); return null; } if (!p) return null;
  const g = s("g", { class: "ink-ag", "data-k": p.k, "data-id": id, style: [m.color && COLORS[m.color] ? `--ag:${COLORS[m.color]}` : pen ? `--ag:${pen}` : "", m.weight ? `--wt:${m.weight}` : ""].filter(Boolean).join(";") || null });
  for (const raw of p.paths) {
    // a part is a path, or {d, fill, solid, dash}: a light fill inside a ring or box, a filled dot, a dashed line
    const q = typeof raw === "string" ? { d: raw } : raw, d = q.d, len = plen(d), dur = q.fill ? 260 : writeMs(d);
    const cls = [q.fill ? "f" : "", q.solid ? "s" : "", q.dash ? "dash" : ""].filter(Boolean).join(" ") || null;
    const a = s("path", { d, class: cls, style: `--len:${len};--at:${at}ms;--dur-w:${dur}ms` + (p.hl ? `;stroke-width:calc(${p.hl}px * var(--z, 1))` : "") });
    g.append(a); at += q.fill && !q.solid ? 0 : Math.round(dur * .85);
    // the pen's second, fainter pass a hair off the first: what makes it read as ink
    if (p.k !== "hl" && !q.fill && !q.dash) g.append(s("path", { d, class: "sh", transform: "translate(.7 .5)", style: `--len:${len};--at:${at - Math.round(dur * .85)}ms;--dur-w:${dur}ms` }));
  }
  // a chart's small words: its tick numbers, the axis names, the formula
  // the hand's unevenness (draw.js handJitter), seeded by the mark so it stays put when the board redraws
  const hs = id ?? seed;
  (p.texts || []).forEach((t, ti) => {
    const e = s("text", { class: "ink-note ink-tick", x: t.x, y: t.y, style: `--at:${at}ms;--dur-w:120ms;font-size:${t.n}px` });
    if (t.rich) {   // a table cell: its maths laid out as a note's is
      const r1 = v => Math.round(v * 10) / 10;
      t.rich.forEach((l, li) => l.items.forEach((it, ii) => e.append(s("tspan", { x: r1(t.x + it.x), y: r1(t.y + l.base + it.y), style: it.n !== t.n ? `font-size:${r1(it.n)}px` : null, ...handJitter(it.s, it.n, `${hs}:${ti}:${li}:${ii}`) }, it.s))));
      for (const l of t.rich) for (const q of l.paths) g.append(s("path", { class: "mb", d: q.d, transform: `translate(${r1(t.x + q.x)} ${r1(t.y + l.base + q.y)})` }));
    } else e.append(s("tspan", { ...handJitter(t.lines[0], t.n, `${hs}:${ti}`) }, t.lines[0]));
    g.append(e); at += 40;
  });
  if (p.note) {
    const N = p.note, t = s("text", { class: "ink-note", x: N.x, y: N.y, style: `--at:${at}ms;--dur-w:${noteMs(N.lines)}ms;font-size:${N.n}px` });
    const r1 = v => Math.round(v * 10) / 10, signs = [];
    // each piece at its own place and size: an exponent raised and smaller, a fraction's parts over and under its bar (draw.js layNote)
    // and each line a touch uphill or down, its maths signs with it
    if (N.rich) N.rich.forEach((l, li) => {
      const k = handSlope(hs, li);
      l.items.forEach((it, ii) => t.append(s("tspan", { x: r1(N.x + it.x), y: r1(N.y + l.base + it.y + k * it.x), style: it.n !== N.n ? `font-size:${r1(it.n)}px` : null, ...handJitter(it.s, it.n, `${hs}:${li}:${ii}`, k) }, it.s)));
      for (const q of l.paths) signs.push(s("path", { class: "mb", d: q.d, transform: `translate(${r1(N.x + q.x)} ${r1(N.y + l.base + q.y + k * q.x)})`, style: `--len:${plen(q.d)};--at:${at + 200}ms;--dur-w:300ms` }));
    });
    else N.lines.forEach((l, i) => t.append(s("tspan", { x: N.x, y: r1(N.y + i * N.n * 1.15), ...handJitter(l, N.n, `${hs}:${i}`, handSlope(hs, i)) }, l)));
    g.append(t, ...signs); at += noteMs(N.lines);
  }
  if (p.embed) { g._emb = { ...p.embed, box: p.box }; g.append(s("rect", { class: "ink-embox", x: p.box.x, y: p.box.y, width: p.box.w, height: p.box.h })); g._nb = p.box; return { g, at, box: p.box, nb: p.box }; }
  const nb = noteBox(p);
  if (nb) g._nb = nb;
  return { g, at: at + 120, box: p.box, nb, note: p.note, texts: p.texts };
}

// ---------- laying out a layer: notes keep clear of each other and of the person's writing ----------
/** Boxed lasso: the rectangle from a to b as a closed path, four points a side, so it reads as a loop the way a drawn one does. */
function boxPoly([x0, y0], [x1, y1]) {
  const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], out = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out.push([c[i][0] + (c[i + 1][0] - c[i][0]) * j / 4, c[i][1] + (c[i + 1][1] - c[i][1]) * j / 4]);
  out.push([x0, y0]); return out;
}
/** A mark with its points moved down by f(y) (f from the notes pushed down above them, so what an agent laid out under a note
 *  moves with it: the arrows to it, the next lines). */
const shifted = (m, f) => ({ ...m, pts: (m.pts || []).map(([x, y]) => [x, y + f(y)]) });
/** All an agent layer's marks as <g>s in g, laid out: a note (text) that would run into an earlier note or the person's ink
 *  moves down until it is clear, and everything the layer drew below it moves down as much. A mark tied to printed words, or
 *  marked exact, stays where it was put. notes: the note boxes already on the sheet (added to); ink: the person's strokes sent
 *  before this layer, with their boxes ({p, b}). Returns the write-on time used. */
/** The id of mark i of a layer: a:<post>:<i>, and a:<post>.<n>:<i> for the nth fence on this sheet in one post (n > 1). */
const markId = (l, nth, i) => "a:" + l.post + (nth > 1 ? "." + nth : "") + ":" + i;
/** The straight lines of a layer's circuit: its wires, and its parts from end to end. */
const wiring = marks => marks.flatMap(m => PARTS.has(m.k) && m.pts?.length > 1 ? m.pts.slice(1).map((p, i) => [...m.pts[i], ...p]) : []);
/** Is the point on one of these wires or parts? A plain dot there is a node of the circuit, and is named like one. */
const onWire = ([x, y], lines) => lines.some(([x1, y1, x2, y2]) => x > Math.min(x1, x2) - 6 && x < Math.max(x1, x2) + 6 && y > Math.min(y1, y2) - 6 && y < Math.max(y1, y2) + 6);
function layLayer(g, l, { own, ink, notes, find, H, pen, z, at = 0, skip = 0, seed = l.who, nth = 1, idOf = i => markId(l, nth, i) }) {
  const steps = [];   // [y, d]: from y down, d units lower
  const f = y => { let d = 0; for (const [y0, dd] of steps) if (y >= y0) d += dd; return d; };
  // this layer's own notes, laid out: a box aimed at one of them fits round the note as drawn, as a box on the person's ink fits
  // their strokes (draw.js markParts). The tutor aims by the baseline, and a fraction's numerator rises above it: the bench's
  // bayes-1 box cut through 0.9(0.2) with its lower half empty (SB-28)
  const mine = [];
  // and round one it writes after the box: the notes after a box, laid where they are written (pushed down later, the box stays)
  const ahead = [], later = i => {
    for (let k = i + 1; k < l.marks.length; k++) {
      const m = l.marks[k]; if (m.k !== "text" || k in ahead) continue;
      let p = null; try { p = markParts(!(m.anchor || m.exact) && steps.length ? shifted(m, f) : m, seed + ":" + k, own, find, H, z); } catch (e) { }
      ahead[k] = p && noteBox(p);
    }
    return ahead.slice(i + 1).filter(Boolean);
  };
  const circ = circuits(l.marks), laid = [];
  const wires = () => wiring(steps.length ? l.marks.map(q => q.anchor || q.exact ? q : shifted(q, f)) : l.marks);   // where the circuit stands now: words pushed down above it took it along
  const among = (m, i, x) => circ.some(([a, b, i0, l, e]) => i > i0 && m.pts[0][1] >= a - 40 && m.pts[0][1] <= b + 8 && x >= l - 40 && x <= e + 40);
  l.marks.forEach((m, i) => {
    const fixed = m.anchor || m.exact;
    let mm = !fixed && steps.length ? shifted(m, f) : m;
    const plot = PLOTS.has(m.k);
    if (plot) mm = { ...mm, near: laid.slice(), edge: chartEdge(m, l.marks) };   // a graph's words keep off those of the graphs before it, and end before the one beside it
    // an arrow curves round the notes laid before it, as it does round the person's writing (draw.js arrowBow)
    if (m.k === "arrow" && !m.anchor && !m.straight && (m.pts || []).length === 2 && notes.length) mm = { ...mm, avoid: notes.slice() };
    if (m.k === "check" && notes.length) mm = { ...mm, avoid: notes.slice() };   // a tick keeps off them (draw.js tickSpot)
    const by = m.k === "box" ? mine.concat(later(i)) : [];
    let r = markG(mm, seed + ":" + i, by.length ? own.concat(by) : own, find, H, at, pen, z, idOf(i));
    if (r && r.nb && m.k === "text" && !fixed) {
      let push = 0, b = r.nb;
      for (let k = 0; k < 40; k++) { const low = blocked({ ...b, y: b.y + push }, notes, ink); if (low == null) break; push = low + 6 - b.y; }
      // words written among a circuit's parts (+ v_gs − across a gap) step aside alone: the wires after them stay on their parts
      if (push > 0 && push < 4000) {
        const to = among(m, i, b.x + b.w / 2) ? clearLabel(b, notes, ink, r.note?.n || 24) : null;
        // no clear place near by (a photo takes up all of it): down it goes, like any other words
        if (to && blocked({ ...b, x: b.x + to.dx, y: b.y + to.dy }, notes, ink) == null) mm = { ...mm, pts: mm.pts.map(([x, y]) => [x + to.dx, y + to.dy]) };
        else { steps.push([m.pts[0][1], push]); mm = shifted(m, f); }
        r = markG(mm, seed + ":" + i, own, find, H, at, pen, z, idOf(i));
      }
    } else if (r && r.nb && r.note && m.label && !["graph", "stems", "axes", "zplane", "splane"].includes(m.k)) {
      // a mark's label ("right!" by a tick, a word under a ring): the mark stays where it was put, its words move down until clear
      // of other notes (the person, 12011654b6e6: a tick's label ran through a circle's); the person's ink doesn't move it
      // clear of the person's writing too: a tick's label ran through the answer it was ticking (the person's ZX1, 22:10)
      // and off a photo of their working, into the margin beside it: the words ran across the very lines the ring was about
      const line = m.k === "arrow" || m.k === "line";
      const side = m.anchor ? null : besidePic(r.nb, r.box, m.label, line ? r.note.y : r.box.y + Math.min(r.box.h, 40) / 2 + 7, r.note.n, notes, ink, m.k === "arrow" && !m.straight ? mm.pts[0] : null);
      const { dx, dy } = side ? { dx: 0, dy: 0 } : m.k === "node" || m.k === "dot" && onWire(mm.pts[0], wires()) ? nodeName(r.nb, mm.pts[0], notes, ink, wires()) : clearLabel(r.nb, notes, ink, r.note.n, r.note.up);
      if (side || ((dx || dy) && dy < 2000)) r = markG({ ...mm, ...(side || { ldx: dx, ldy: dy }) }, seed + ":" + i, own, find, H, at, pen, z, idOf(i));
    }
    if (!r) return;
    if (r.g._emb) { r.g._emb.post = l.post; g.dataset.emb = ""; }   // paintEmbeds looks only in layers that have one
    g.append(r.g);
    if (r.nb) { r.nb.end = m.pts?.[0]?.[1] >= FAR; notes.push(r.nb); }   // end: aimed at the paper's end, so it moves down with it
    if (r.nb && m.k === "text") mine.push(r.nb);
    if (plot && r.texts) laid.push(...r.texts);
    if (i >= skip) at = r.at; else r.g.dataset.drawn = "";
  });
  // a long answer writes itself on in about 4 s at most, every part sped up alike: 19 marks took over 14 s, and the person waited
  // for the end of a drawing to read it
  const T = 4000;
  if (at > T) { const f = T / at; for (const e of g.querySelectorAll("[style*='--at']")) e.setAttribute("style", e.getAttribute("style").replace(/--at:(\d+(?:\.\d+)?)ms/, (m0, v) => `--at:${Math.round(v * f)}ms`).replace(/--dur-w:(\d+(?:\.\d+)?)ms/, (m0, v) => `--dur-w:${Math.max(120, Math.round(v * f))}ms`)); at = T; }
  return at;
}
/** Does the eraser at (x, y), radius r, touch agent mark g? Its note's box, or a point along its lines (sampled once, every 5 units). */
export function agHit(g, x, y, r) {
  if (g._m) { const [k, tx, ty] = g._m; x = (x - tx) / k; y = (y - ty) / k; r /= k; }   // a mark the person moved: its own units
  const nb = g._nb;
  if (nb && x > nb.x - r && x < nb.x + nb.w + r && y > nb.y - r && y < nb.y + nb.h + r) return true;
  // the mark's box first: sampling every mark's lines on the first rub took 3 s on the person's iPad (zx1, 21:13, a long sheet)
  if (!g._bb) { try { const b = g.getBBox(); g._bb = { x: b.x - 8, y: b.y - 8, w: b.width + 16, h: b.height + 16 }; } catch (e) { g._bb = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 }; } }
  const bb = g._bb; if (x < bb.x - r || x > bb.x + bb.w + r || y < bb.y - r || y > bb.y + bb.h + r) return false;
  if (!g._pts) {
    g._pts = [];
    for (const p of g.querySelectorAll("path")) { try { const L = p.getTotalLength(); for (let t = 0; t <= L; t += 5) { const q = p.getPointAtLength(t); g._pts.push([q.x, q.y]); } } catch (e) {} }
  }
  const rr = (g.dataset.k === "hl" ? r + 7 : r + 2) ** 2;
  return g._pts.some(q => (q[0] - x) ** 2 + (q[1] - y) ** 2 <= rr);
}
// ---------- agents' marks the person moved or resized (the lasso) ----------
/** The scale and shift an adj item (store.js editStrokes) puts on its mark: its laid box b lands on its box p, in proportion. */
const adjM = a => { const k = (a.p[1][0] - a.p[0][0]) / (a.b[2] || 1); return [k, a.p[0][0] - a.b[0] * k, a.p[0][1] - a.b[1] * k]; };
const mAttr = m => `matrix(${+m[0].toFixed(4)} 0 0 ${+m[0].toFixed(4)} ${+m[1].toFixed(1)} ${+m[2].toFixed(1)})`;
/** Put mark g where adj item a says (none: where it was laid). An SVG transform, so a note's words scale as words, sharp. Left
 *  alone while the hand is dragging it (_v). */
function placeAg(g, a) {
  const m = a ? adjM(a) : null; g._m = m; if (g._v !== undefined) return;
  const t = m ? mAttr(m) : null; if (g.getAttribute("transform") !== t) t ? g.setAttribute("transform", t) : g.removeAttribute("transform");
}
/** Mark g's laid box [x, y, w, h], before the person moved it (a live block's own box; else what it draws). */
function agBase(g) {
  if (!g._lb) { const n = g._emb ? g._emb.box : null; if (n) g._lb = [n.x, n.y, n.w, n.h]; else { try { const b = g.getBBox(); g._lb = b.width || b.height ? [b.x, b.y, b.width, b.height] : null; } catch (e) { g._lb = null; } } }
  return g._lb;
}
/** Where mark g shows now: [[x0, y0], [x1, y1]] in sheet units. */
function agBox(g) {
  const b = agBase(g); if (!b) return null; const [k, tx, ty] = g._v || g._m || [1, 0, 0];
  return [[b[0] * k + tx, b[1] * k + ty], [(b[0] + b[2]) * k + tx, (b[1] + b[3]) * k + ty]];
}
const strokeP = (st, pend) => s("path", { class: "ink-s", d: outlineOf(st), "data-tool": st.t === "hl" ? "hl" : null, "data-pending": pend ? "" : null, "data-id": st.id, style: K.inkStyle(st) });

/** After a repaint in the middle of a rub: what this rub (cur.gone) took out stays out of view, and it goes on over the marks as they
 *  are drawn now. An answer landing, or the send being confirmed, brought rubbed ink back under the eraser until it lifted. */
export function keepGone(root, cur) {
  if (!cur || !cur.gone) return; cur.ag = null;
  for (const e of root.querySelectorAll("[data-id]")) if (cur.gone.has(e.dataset.id)) e.matches("g.ink-ag") ? e.setAttribute("data-erased", "") : e.style.display = "none";
}

/** The ink on a sheet with no paper of its own (a message, the whiteboard): the agents' layers and the person's strokes, in an
 *  <svg class=ink-svg> 800 units wide and H high. find(words) places @"words" anchors; play starts fresh layers' write-on. */
export function inkLayerSvg(th, sid, H, { find = null, play = false, z = 1 } = {}) {
  const gL = s("g", { class: "ink-layers" }), gO = s("g", { class: "ink-own" }), hid = K.hidden(th, sid);
  const sh = K.fold(th).sheets.get(sid), own = K.ownStrokes(th, sid), pics = K.ownPics(th, sid), sent = [];
  const gone = new Set(); if (sh) for (const l of sh.layers) if (l.own) for (const e of l.erase) gone.add(e);
  const erased = K.erasedIds(th, sid), adj = K.adjOf(th, sid), notes = [], ink = [], nIn = new Map();
  const sentAt = new Map(); if (sh) for (const l of sh.layers) if (l.own) for (const st of l.strokes) sentAt.set(st.id, l.t);
  if (sh) for (const l of sh.layers) {
    if (l.own) { for (const st of l.strokes) if (!gone.has(st.id)) { sent.push(ownBox(st)); ink.push({ p: st.p, b: sent.at(-1) }); } continue; }
    if (l.cleared) continue;
    const g = s("g", { class: "ink-layer", "data-who": l.who, "data-post": l.post }), pen = K.agentPen(th, l.who);
    const nth = (nIn.get(l.post) || 0) + 1; nIn.set(l.post, nth);
    layLayer(g, l, { own: sent.slice(), ink: inkBefore(inkOf(own, pics, sentAt), l.t), notes, find, H, pen, z, nth });
    for (const c of g.children) { if (erased.has(c.dataset.id)) c.setAttribute("data-erased", ""); placeAg(c, adj.get(c.dataset.id)); }
    if (hid.has(l.who)) continue;
    if (play && K.shouldPlay(l.post)) { K.markPlayed(l.post); for (const c of g.children) c.setAttribute("data-new", ""); }
    gL.append(g);
  }
  gO.append(...own.map(st => strokeP(st, st.pending)));
  gO.toggleAttribute("data-hidden", hid.has("person"));
  return s("svg", { class: "ink-svg" + (z > 1 ? " ink-z" : ""), viewBox: `0 0 ${W} ${Math.max(1, H)}`, "aria-hidden": "true", style: z > 1 ? `--z:${z}` : null }, gL, gO);
}

// what makes printed text worth the chat's renderer: maths in $…$ or \(…\), bold, a list or heading line, or a blank line between paragraphs
const RICH = /\$[^$\n]+\$|\\\(|\*\*[^*\n]+\*\*|^\s*(?:[-*] |\d+[.)] |#{1,4} )|\n\s*\n/m;
// When a stroke was drawn, read from its id (5 base-36 digits of Date.now(), K.sid), unwrapped near ref: is it from before ref?
// An agent's answer keeps clear of all the ink the person had drawn by the time it was posted, sent or not: written while the
// answer was on its way, it was covered (the person, 12051528ae24: "it writes over new stuff i just wrote"). Ink drawn later never
// moves an answer already there. The same on every device and after a reload.
const M36 = 36 ** 5;
/** When stroke id was drawn: its 5 digits unwrapped to the last time at or before ref, ref being when it was sent (or now, unsent).
 *  A stroke is always drawn before it is sent, so this is never ambiguous (unwrapped near the answer's time instead, a stroke drawn
 *  now looked older than an answer of 6 to 17 hours ago, and every stroke laid those answers out again). */
const drawnAt = (id, ref) => { const v = parseInt(String(id).slice(0, 5), 36); if (!Number.isFinite(v)) return 0; let t = ref - (ref % M36) + v; if (t > ref + 60e3) t -= M36; return t; };
/** The person's ink an answer posted at time t keeps clear of: every stroke drawn before t. */
const inkBefore = (all, t) => all.filter(x => x.tm < t);
const BB = new WeakMap(), bboxOf = p => { let b = BB.get(p); if (!b) BB.set(p, b = bbox(p)); return b; };   // a stroke's box, worked out once
/** The box of something the person put on the sheet; a picture's says that it is one. */
const ownBox = st => st.k === "pic" ? { ...bbox(st.p), pic: true } : { ...bbox(st.p), p: st.p, hl: st.t === "hl" };   // p: the pen's own points, for a ring aimed at part of a long line (draw.js lineAim)
/** The person's strokes and pictures as notes keep clear of them ({id, p, b, tm}, pic: true for a picture, whose p is its two
 *  corners), in the order drawn. tm: when drawn, from sentAt (stroke id -> when its post was sent), else now. A picture counts by
 *  its whole box: a note on a photo of the question hid the part it was about (H4 found it; D4 in the H4 audit). */
const inkOf = (own, pics, sentAt, now = Date.now()) => [...own, ...pics].map(st => ({ id: st.id, p: st.p, b: bboxOf(st.p), tm: drawnAt(st.id, sentAt.get(st.id) || now), ...(st.k === "pic" ? { pic: true } : null) })).sort((a, b) => a.tm - b.tm);
const strokeKey = st => st.id + ":" + st.p.length + ":" + (st.p[0] ? st.p[0][0] + "," + st.p[0][1] : "");
const polyD = pts => pts.length ? "M" + pts.map(q => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L") + "Z" : "";
/** Is (x, y) inside the polygon? (even-odd rule) */
function inPoly(x, y, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
}
// ---------- what an image or embed mark shows ----------
const FENCE_ANY = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\n]*)\n([\s\S]*?)\n {0,3}\1[ \t]*$/gm;
/** The other blocks of a post, in order: {info, lang, title, code}. */
function blocksOf(text) {
  const out = []; let m; FENCE_ANY.lastIndex = 0;
  while ((m = FENCE_ANY.exec(String(text || "")))) {
    const info = m[2].trim(), lang = (info.match(/^[^\s=]+/) || [""])[0].toLowerCase();
    if (lang === "ink") continue;
    const t = info.match(/(?:^|\s)title=(?:"([^"]*)"|(\S+))/);
    out.push({ info, lang, title: t ? (t[1] ?? t[2]) : "", code: m[3] });
  }
  return out;
}
/** Fill el with the picture or the block an embed mark names: a file of the post or on the board for image; for embed, the
 *  post's block with that title, its kind (plot, html, chart, mermaid, svg), or its number (1 = first). Built by the chat's own
 *  renderers, so a page runs in the same sealed frame as in the chat. */
function fillEmbed(el, e) {
  const post = S.byId[e.post], say = t => el.replaceChildren(h("div", { class: "ink-emb-x" }, t));
  if (e.kind === "image") {
    const src = picSrc(e.ref, post);
    if (!src) { say(`No picture "${e.ref}" here`); return; }
    el.append(h("img", { src, alt: e.ref, draggable: "false", loading: "lazy" }));
    return;
  }
  const bs = blocksOf(post && post.text), ref = String(e.ref || "").trim().toLowerCase();
  const b = !ref ? bs[0] : bs.find(x => x.title.toLowerCase() === ref) || bs.find(x => x.lang === ref) || (/^\d+$/.test(ref) ? bs[+ref - 1] : null) || bs.find(x => x.title.toLowerCase().includes(ref));
  if (!b) { say(`No block "${e.ref}" in this answer`); return; }
  import("../rich/blocks.js").then(m => { try { const f = chatView(null, () => inChat(post.th, post.id, () => m.fenceBlock(b.info, b.code))); el.replaceChildren(f); } catch (err) { say("This block couldn't be drawn"); } }).catch(() => say("This block couldn't be drawn"));
}

// ---------- thumbnails (cards, chips) ----------
/** A small picture of part of a sheet: own strokes and the given marks, cropped to them. A card's marks are what it is about, so
 *  its picture is cropped to them and shows only the person's writing near them, fainter (H4 audit T4): a card of a busy sheet was
 *  the whole sheet at 72 px, a grey smudge with the marks a fleck in it, and each card carried every stroke's outline. */
/** Marks tied to words (`underline @"cos(x²)"`) find their words where the sheet shows them (thumbPlace), so the card is cropped
 *  to the marks with the printed lines under them, drawn as faint bars; a word not found gets a stand-in word box, one under the
 *  other, and the card keeps the whole sheet (R-1125-s). A card at 72 px is a tenth of the sheet's size: the marks keep a pen's
 *  width there (css .ink-thumb), not a tenth of one, which left a card of tied marks nearly blank (#13, 14 Dec). */
const THUMBS = new Map();   // th\0sid -> {key, ob: boxes, pens: [{t, c, sk: sketches, all: joined}]}: worked out once per sheet for all its cards
/** A stroke as a thin line through about a dozen of its points: at 72 px wide a card can't show more. */
const sketchOf = st => {
  const p = st.p, n = p.length; if (!n) return "";
  const k = Math.max(1, Math.ceil(n / 12)), r = q => `${Math.round(q[0])} ${Math.round(q[1])}`;
  let d = "M" + r(p[0]); for (let i = k; i < n - 1; i += k) d += "L" + r(p[i]); return d + (n > 1 ? "L" + r(p[n - 1]) : "l0 0");
};
export function thumb(th, sid, { marks = null, who = null, w = 72, hgt = 48 } = {}) {
  // A card is 72 px wide: it shows what its answer drew, with a light sketch of the person's strokes near it (every few points, as
  // a line). Each card drawing the whole sheet as outlines (1,500 strokes, 25 cards) blocked an iPad-paced open of a chat for
  // 5.4 s (6 Dec, and again after the 13 Dec update: a 10 s freeze on opening, 14:07). A card with no marks (a sheet's own card,
  // the box's chip) shows the whole sheet as that sketch. Sketches, boxes and the joined lines are worked out once per sheet.
  const sv = s("svg", { class: "ink-thumb", "aria-hidden": "true" }), sh = th ? K.fold(th).sheets.get(sid) : null;
  const place = thumbPlace(th, sid, sh), bars = place ? place.bars() : [];
  let row = 0; const stand = a => ({ x: 40, y: 40 + 70 * row++, w: Math.min(W - 80, 16 * String(a).length + 24), h: 26 });
  const find = a => (place && place.find(a)) || stand(a);
  const own = th ? K.ownStrokes(th, sid) : [];
  const key = own.length ? own.length + "|" + own[0].id + "|" + own[own.length - 1].id + "|" + own[own.length - 1].p.length : "0", got = th && THUMBS.get(th + "\0" + sid);
  let T = got && got.key === key ? got : null;
  if (!T) {
    const pens = new Map(), ob = [];
    for (const st of own) {
      const k = (st.t === "hl" ? "hl" : "pen") + "|" + (st.c || "ink"), e = pens.get(k) || pens.set(k, { t: st.t === "hl" ? "hl" : "pen", c: st.c, sk: [], at: [] }).get(k);
      const b = bbox(st.p); ob.push(b); e.sk.push(sketchOf(st)); e.at.push(b);
    }
    for (const e of pens.values()) e.all = e.sk.join("");
    T = { key, ob, pens: [...pens.values()] };
    if (th) THUMBS.set(th + "\0" + sid, T);
  }
  const line = (e, d, light) => s("path", { class: "ink-sk", d, "vector-effect": "non-scaling-stroke", "data-tool": e.t === "hl" ? "hl" : null, "data-light": light ? "" : null, style: K.inkStyle(e) });
  const mb = [], gs = [];
  if (marks) { let i = 0; for (const m of marks) { const r = markG(m, (sid || "") + i++, T.ob, find, (sh && sh.h) || 400, 0, who && th ? K.agentPen(th, who) : null); if (r) { gs.push(r.g); mb.push(r.box); if (r.nb) mb.push(r.nb); } } }
  const span = bs => bs.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x1: Math.max(a.x1, b.x + b.w), y1: Math.max(a.y1, b.y + b.h) }), { x: 1e9, y: 1e9, x1: -1e9, y1: -1e9 });
  // cropped to the marks and the printed lines they sit on, unless a word one is tied to wasn't found: its stand-in sits at the top
  // left, not where the mark is, so the card keeps the whole sheet. A crop is at least NEAR units wide (release 2.3.277).
  const near = mb.length > 0 && row === 0, NEAR = 320;
  const keep = near ? mb.concat(bars.filter(b => !b.pic && b.y < Math.max(...mb.map(x => x.y + x.h)) && b.y + b.h > Math.min(...mb.map(x => x.y)))) : T.ob.concat(bars, mb);
  const bb = keep.length ? span(keep) : { x: 0, y: 0, x1: W, y1: 160 };
  let bw = Math.max(near ? NEAR : 80, bb.x1 - bb.x + 40), bh = Math.max(50, bb.y1 - bb.y + 40); const asp = w / hgt;
  if (bw / bh > asp) bh = bw / asp; else bw = bh * asp;
  const cx = (bb.x + bb.x1) / 2, cy = (bb.y + bb.y1) / 2, vb = { x: Math.round(cx - bw / 2), y: Math.round(cy - bh / 2), w: Math.round(bw), h: Math.round(bh) };
  // the printed lines first, under everything: a bar each, as thick as half a line of text
  const tb = bars.filter(b => !b.pic && hitBox(b, vb, 0)), pics = bars.filter(b => b.pic && hitBox(b, vb, 0)), r1 = v => Math.round(v);
  if (tb.length) sv.append(s("path", { class: "ink-tp", "stroke-width": r1(tb.reduce((a, b) => a + b.h, 0) / tb.length), d: tb.map(b => `M${r1(b.x + b.h / 2)} ${r1(b.y + b.h / 2)}H${r1(Math.max(b.x + b.h / 2, b.x + b.w - b.h / 2))}`).join("") }));
  if (pics.length) sv.append(s("path", { class: "ink-tp", "data-pic": "", d: pics.map(b => `M${r1(b.x)} ${r1(b.y)}h${r1(b.w)}v${r1(b.h)}h${-r1(b.w)}z`).join("") }));
  if (near) {
    // the person's strokes within reach of the answer's marks are drawn light behind
    const nr = { x: bb.x - 240, y: bb.y - 160, x1: bb.x1 + 240, y1: bb.y1 + 160 };
    for (const e of T.pens) { let d = ""; for (let i = 0; i < e.sk.length; i++) { const b = e.at[i]; if (b.x < nr.x1 && b.x + b.w > nr.x && b.y < nr.y1 && b.y + b.h > nr.y) d += e.sk[i]; } if (d) sv.append(line(e, d, true)); }
  } else for (const e of T.pens) sv.append(line(e, e.all, false));
  sv.append(...gs);
  sv.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  return sv;
}

/** Where a thumbnail finds a mark's words and the printed lines, in sheet units: {find(words) -> box or null, bars() -> [box]}, or
 *  null. Read off the sheet itself when it is on the page and laid out (ink on a message: off that message's body, as ink/snap.js
 *  places it), else off the printed text laid out as the sheet lays it. Kept per element, width and text, so a chat redraw
 *  doesn't measure the words again. */
const PLACES = new WeakMap();   // element -> {key, bars, found}
function thumbPlace(th, sid, sh) {
  if (typeof document === "undefined") return null;
  if (/^m-/.test(sid)) {
    const art = document.querySelector(`#main article.msg[data-key="${CSS.escape(sid.slice(2))}"]`);
    const fr = art && (art.querySelector(":scope > .msg-c > .msg-b") || art);
    return fr ? domPlace(fr, ".ink-over,.sc-in,svg,.katex-mathml,button", art, fr) : null;
  }
  const v = th && LIVE.get(th + "\0" + sid), sheet = v && v.sheet;
  const got = sheet && sheet.c.isConnected && sheet.k ? domPlace(sheet.c, ".katex-mathml", sheet.p, sheet.p) : null; if (got) return got;
  const o = sh && sh.offers.length ? sh.offers.at(-1).parsed : null;
  return o && o.printed ? laidOut(o.printed) : null;
}
/** frame: the box the sheet's units are laid on; words are looked for in root (as ink/snap.js looks), lines drawn from text. */
function domPlace(frame, skip, root, text) {
  const C = frame.getBoundingClientRect(); if (!C.width) return null;
  const k = W / C.width, key = Math.round(C.width) + ":" + text.textContent.length + (frame.dataset.print || ""), u = R => toUnits(R, C, k);
  let c = PLACES.get(frame); if (!c || c.key !== key) PLACES.set(frame, c = { key, bars: null, found: new Map() });
  return {
    find: words => { if (!c.found.has(words)) { const R = wordsRect(root, words, skip); c.found.set(words, R ? u(R) : null); } return c.found.get(words); },
    bars: () => c.bars || (c.bars = lineBars(text, skip, u)),
  };
}
/** The lines of text under root as boxes, one per line, half a line box high (about the letters' x-height), and its pictures whole. */
function lineBars(root, skip, u) {
  const rows = [], r = document.createRange();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  for (let n; (n = walk.nextNode());) {
    if (!n.nodeValue.trim()) continue;
    r.selectNodeContents(n);
    for (const q of r.getClientRects()) {
      if (q.width < 1 || q.height < 1) continue;
      const b = u(q), mid = b.y + b.h / 2, row = rows.find(o => Math.abs(o.mid - mid) < Math.max(o.h, b.h) / 2);
      if (row) { row.x = Math.min(row.x, b.x); row.x1 = Math.max(row.x1, b.x + b.w); row.h = Math.max(row.h, b.h); } else rows.push({ x: b.x, x1: b.x + b.w, mid, h: b.h });
    }
  }
  const out = rows.map(o => ({ x: o.x, y: o.mid - o.h * .25, w: o.x1 - o.x, h: o.h * .5 }));
  for (const im of root.querySelectorAll("img")) { const q = im.getBoundingClientRect(); if (q.width && q.height) out.push({ ...u(q), pic: true }); }
  return out;
}
/** Printed text laid out as .ink-sheet-p lays it, without a sheet on the page: 7% in, wrapped 3% short of the right edge, at 2.5%
 *  of the width a letter and LINE a line (on a phone 3.6% and two lines). The words are measured in the page's own font; maths and
 *  markdown are read as their plain text, so a word inside a formula may not be found (it then gets its stand-in). */
let LCTX = null; const LAID = new Map();
function laidOut(printed) {
  const z = innerWidth <= 560, n = z ? W * .036 : W * .025, lh = z ? 2 * LINE : LINE, x0 = W * .07, wrap = W * .9, key = (z ? "z" : "") + printed;
  let v = LAID.get(key);
  if (!v) {
    if (!LCTX) { try { LCTX = document.createElement("canvas").getContext("2d"); } catch (e) {} if (!LCTX) return null; }
    LCTX.font = `${n}px ${getComputedStyle(document.body).fontFamily}`;
    const mw = t => LCTX.measureText(t).width, ls = [];
    const plain = String(printed).replace(/\$\$?|\\[()[\]]|\*\*|`/g, "").replace(/^\s*(?:[-*] |\d+[.)] |#{1,4} )/gm, "");
    for (const para of plain.split("\n")) {
      const words = para.trim().split(/\s+/).filter(Boolean); if (!words.length) continue;   // a blank line is an empty block, no height
      let cur = ""; for (const wd of words) { const t = cur ? cur + " " + wd : wd; if (cur && mw(t) > wrap) { ls.push(cur); cur = wd; } else cur = t; }
      ls.push(cur);
    }
    const lines = ls.map((t, i) => ({ t, y: i * lh, w: mw(t) })), flat = ls.join(" ").toLowerCase(), th = n * 1.2;
    v = {
      bars: () => lines.map(l => ({ x: x0, y: l.y + lh / 2 - n * .3, w: l.w, h: n * .6 })),
      find: words => {
        const want = String(words).replace(/\s+/g, " ").trim().toLowerCase(), i = want ? flat.indexOf(want) : -1; if (i < 0) return null;
        let at = 0, a = null;
        for (const l of lines) {   // the lines the words run over: from where they start to where they end
          const s0 = Math.max(i, at), s1 = Math.min(i + want.length, at + l.t.length);
          if (s1 > s0) { const x = x0 + mw(l.t.slice(0, s0 - at)), x1 = x0 + mw(l.t.slice(0, s1 - at)), y = l.y + (lh - th) / 2; a = a ? { x: Math.min(a.x, x), y: a.y, x1: Math.max(a.x1, x1), y1: y + th } : { x, y, x1, y1: y + th }; }
          at += l.t.length + 1;
        }
        return a && { x: a.x, y: a.y, w: a.x1 - a.x, h: a.y1 - a.y };
      },
    };
    if (LAID.size > 200) LAID.clear(); LAID.set(key, v);
  }
  return v;
}

// ---------- how far the paper reaches ----------
const ZMIN = .25, ZMAX = 4;   // the Write page's zoom, as a share of the sheet's width
const union = (a, b) => b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a;

/** New ink on the Write page: how much of a box shows in the view v (after a slide by x, y), and whether it shows as well as it can. */
/** The strip along the bottom that the dock covers: 72 px in one row, 132 where it stands in two (an iPad held upright, a phone). */
export const dockPad = v => { const r = document.querySelector(".ink-focus .ink-dock")?.getBoundingClientRect(); return r && r.height && v.bottom - r.bottom < 80 && r.top > v.top + v.height / 2 ? Math.max(72, v.bottom - r.top + 4) : 72; };
const inkSeen = (b, v, x = 0, y = 0, pad = 0) => Math.max(0, Math.min(b.right - x, v.right) - Math.max(b.left - x, v.left)) * Math.max(0, Math.min(b.bottom - y, v.bottom - pad) - Math.max(b.top - y, v.top));
const inkShown = (b, v, part = .9, pad = dockPad(v)) => inkSeen(b, v, 0, 0, pad) >= part * Math.min(b.right - b.left, v.width) * Math.min(b.bottom - b.top, v.height - pad);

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
      // in a narrow chat the paper, widen and collapse go into a ⋯ (the same rows as the Write page's ⋯)
      const moreB = button("More", null, { kind: "icon", size: "s", icon: "more", cls: "ink-more-b" }); moreB.title = tr("Paper, widen and collapse");
      const wideR = menuRow("expand", "Widen", () => { m.shut(); this.wideB.click(); }), foldR = menuRow("chevron-up", "Collapse", () => { m.shut(); this.foldB.click(); });
      const moreM = h("div", { class: "ink-more-m", role: "menu", "aria-label": "More", hidden: "" }, paperPick(th, sid, { rows: true }), h("hr"), wideR, foldR);
      moreM.addEventListener("ink:open", () => { wideR.lastChild.textContent = tr(this.fold === "wide" ? "Narrow" : "Widen"); foldR.lastChild.textContent = tr(this.fold === "shut" ? "Expand" : "Collapse"); });
      const moreC = h("span", { class: "ink-sheet-more" }, moreB, moreM), m = popMenu(moreB, moreM, moreC);
      tools.push(paperPick(th, sid), this.wideB, this.foldB, moreC, button("Write", () => openFocus(th, sid), { kind: "quiet", size: "s", icon: "open", cls: "ink-write", title: "Open the Write page" }));
    }
    this.head = h("div", { class: "ink-sheet-h" }, this.title, this.who, ...tools);
    this.p = h("div", { class: "ink-sheet-p" });
    this.gPrint = s("g", { class: "ink-printed" }); this.gOwn = s("g", { class: "ink-own" }); this.gLayers = s("g", { class: "ink-layers" }); this.gLive = s("g", { class: "ink-live" });
    this.gSel = s("g", { class: "ink-sel" });
    this.svg = s("svg", { class: "ink-svg", viewBox: `0 0 ${W} ${6 * LINE}`, "aria-hidden": "true" }, this.gPrint, this.gLayers, this.gOwn);
    // the stroke under the pen (and the selection, the eraser's ring) on a layer of its own: in the same picture as the rest, every
    // move of the Pencil repainted the whole sheet, 2,700 shapes on the person's ZX1, and writing lagged as it filled (the person, 120216254323)
    this.svgLive = s("svg", { class: "ink-svg ink-svg-live", viewBox: `0 0 ${W} ${6 * LINE}`, "aria-hidden": "true" }, this.gSel, this.gLive);
    // The page's own :has() rules make every element added anywhere cost a walk of the whole page (29 ms a stroke on a desktop with
    // the person's 2,700-shape ZX1, ~0.15 s on the iPad; 0.2 ms without them): while the hand writes, the board adds no elements.
    // The stroke under the pen and the eraser's ring are made once and only change shape.
    this.livePath = s("path", { class: "ink-s" }); this.hoverEl = s("circle", { class: "ink-hover", r: 0, display: "none" });
    this.gLive.append(this.livePath, this.hoverEl);
    this.paper = h("div", { class: "ink-paper" });
    this.c = h("div", { class: "ink-sheet-c", "data-paper": "dot" }, this.paper, this.p, this.svg, this.svgLive, h("div", { class: "ink-grow" }));
    this.wrap = h("div", { class: "ink-sheet-w" }, this.c);   // what a collapsed sheet clips to a strip
    this.f = h("div", { class: "ink-sheet-f" });
    this.el = h("div", { class: "ink-sheet", "data-mode": mode, "data-own": "", "data-sig": sid, "data-key": "ink-" + sid, "data-sheet": sid, "data-empty": "" }, this.head, this.wrap, this.f);
    this.el._sheet = this;
    if (mode === "msg" || mode === "focus") {
      const c = this.c;
      // the live log (stall.js): a Pencil press that started no stroke, and why the board was in that state
      c.addEventListener("pointerdown", e => { try { this.down(e); } finally { if (e.pointerType === "pen" && !(this.cur && this.pid === e.pointerId) && !this.drag) slog("pen-ignored", { target: String(e.target && e.target.getAttribute && e.target.getAttribute("class") || e.target && e.target.tagName).slice(0, 40), btn: e.button }); } }, sig);
      c.addEventListener("pointermove", e => this.move(e), sig);
      c.addEventListener("pointerup", e => this.up(e), sig);
      c.addEventListener("pointercancel", e => { slog("cancel", { ptr: e.pointerType, mine: e.pointerId === this.pid }); this.up(e, true); }, sig);
      c.addEventListener("pointerleave", () => this.unhover(), sig);
      // A tap or a plain click on the sheet (or its title line) opens its page (the person, 112720497dfd); a scroll sends no click, a drag still draws.
      if (mode === "msg") this.el.addEventListener("click", e => {
        const tap = this.tap; this.tap = false;
        if (!th || e.target.closest("a, button, input, .rc-im, .ink-sheet-f, .ink-pp-m")) return;
        if (this.fold === "shut" && this.wrap.contains(e.target)) { this.setFold(""); return; }   // a collapsed sheet opens where it is
        if (tap || (this.head.contains(e.target) && !getSelection().toString())) openFocus(th, sid);
      }, sig);
      // iPad Safari: a Pencil on a pan-y surface would scroll; claiming its touch keeps the stroke (a finger still scrolls)
      // and a palm on the sheet while the Pencil writes (or just lifted) must not scroll the chat under it (the person, 120116155d82).
      // A Pencil tap on the lasso's menu or a button on the sheet is a tap: cancelling its touch took the click with it.
      const stylus = e => {
        const pen = [...e.touches].some(t => t.touchType === "stylus");
        if (pen && e.target.closest && e.target.closest(".ink-selm, a, button, input, textarea, select, .ink-emb")) return;
        if (pen || (e.cancelable && this.penBusy())) e.preventDefault();
      };
      c.addEventListener("touchstart", stylus, { passive: false, signal: this.ac.signal });
      c.addEventListener("touchmove", stylus, { passive: false, signal: this.ac.signal });
      // under the Write page the chat's copy waits until it closes (closeFocus says so again)
      addEventListener("ink:change", e => {
        if (e.detail && e.detail.font) { for (const c of this.lg.values()) c.g.remove(); this.lg.clear(); this.paint(); return; }   // the hand font landed: notes laid out again in it
        if ((!e.detail || e.detail.th === th) && !(mode === "msg" && K.writePage())) this.paint();
      }, sig);
      addEventListener("ink:tool", () => this.toolAttr(), sig);
      addEventListener("ink:colour", e => { if (this.sel && this.el.isConnected && !e.defaultPrevented) {   /* one sheet takes it */ e.preventDefault(); this.selColour(e.detail.k); } }, sig);   // toolbar.js colour
      this.toolAttr();
      // a pointer whose capture went while still down (a redraw moved the sheet in the page) takes it back and keeps writing: ending
      // the stroke there cut it short and grew the paper under the pen (drive_ink_stress, R-1202-a). Off the page, or if the browser
      // won't give it back, the stroke ends, so it can't be left open (the person, 113021176091: "stops working or writing temporarily").
      c.addEventListener("lostpointercapture", e => {
        const carry = !!this.drag && e.pointerId === this.drag.id; if (!carry && (!this.cur || e.pointerId !== this.pid)) return;
        try { if (c.isConnected) { c.setPointerCapture(e.pointerId); if (c.hasPointerCapture(e.pointerId)) return; } } catch (er) {}
        slog("lost-capture", { ptr: e.pointerType }); this.up(e, carry);
      }, sig);
    }
    if (mode !== "static") addEventListener("ink:paper", e => { if (!e.detail || (e.detail.th === th && e.detail.sid === sid)) this.paint(); }, sig);
    if (mode === "msg" && th) {
      this.fold = folds()[th + "\0" + sid] || "";
      this.foldAttr();
      addEventListener("resize", () => { if (this.fold === "wide") this.widen(); }, sig);
    }
    // maths and pictures arrive late; measured on the next frame: measured inside the observer, the repaint changed the size again and
    // looped ("ResizeObserver loop", six times in the person's log at 20:42 while they zoomed)
    this.ro = new ResizeObserver(() => { if (this.roRaf) return; this.roRaf = requestAnimationFrame(() => { this.roRaf = 0; if (!this.ac.signal.aborted) this.measure(); }); }); this.ro.observe(this.c); this.ro.observe(this.p);
    // KaTeX draws the maths after the text is printed (lazy.js): the line gets narrower but often keeps its rows and size, so neither
    // the observer above nor measure() saw it, and a mark on printed words (@"…") stayed where the source text had been (the student:
    // "the agent writing appears in the wrong place"; drive_ink_tutorplace). A change inside the printed text lays those marks out again.
    this.mo = new MutationObserver(() => { this.pv = (this.pv || 0) + 1; if (this.moRaf) return; this.moRaf = requestAnimationFrame(() => { this.moRaf = 0; if (!this.ac.signal.aborted) { this.figDone = false; this.paint(); } }); });
    this.mo.observe(this.p, { childList: true, subtree: true, characterData: true });
    this.io = new IntersectionObserver(es => { for (const e of es) { this.seen = e.isIntersecting && mode !== "snap"; if (this.seen) this.play(); } }, { threshold: .25 }); this.io.observe(this.el);
    this.ac.signal.addEventListener("abort", () => { this.ro.disconnect(); this.io.disconnect(); this.mo.disconnect(); });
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
    // the small Files card that opened by itself floats over the pane's right side (preview.js autoFiles): the sheet stops short of it,
    // or its own "Back to the message's width" lands under the card (drive_ink_stress at 1280 wide, 12-16)
    const card = document.querySelector("aside.pv[data-auto]"), cr = card && card.getClientRects().length ? card.getBoundingClientRect() : null;
    const right = cr && cr.left > P.left + P.width / 2 ? Math.min(P.left + P.width - pad, cr.left - 16) : P.left + P.width - pad;
    const want = Math.min(1400, right - P.left - pad); if (want <= E.width + 8) return;
    const left = Math.min(right - want, Math.max(P.left + pad, Math.min(E.left, P.left + (P.width - want) / 2)));
    el.style.width = want + "px"; el.style.marginLeft = left - E.left + "px";
  }
  /** What the sheet is now: its offer, its layers, the person's ink. */
  model() {
    const f = this.th ? K.fold(this.th) : null, sh = f && f.sheets.get(this.sid);
    const o = this.offer || (sh && sh.offers.length ? sh.offers.at(-1).parsed : null);
    const info = o ? o.info : { paper: "dot", h: 6 * LINE };
    return { sh, info, printed: o ? o.printed : "", figure: o ? o.marks : [], layers: sh ? sh.layers : [], by: sh && sh.by, title: sheetTitle(sh || (o && { title: o.info.title }), this.sid) };
  }
  measure() {
    const w = this.c.clientWidth; if (!w) return;
    this.k = W / w;
    // under 520 px the printed text grows to 3.6cqw (css .ink-sheet-p): the agents' notes and strokes grow with it, so they stay
    // as readable as the problem they mark
    const z = w / (this.zoom || 1) <= 520 ? 1.44 : 1;   // the screen's width, not the zoomed sheet's
    if (z !== this.z) { this.z = z; this.svg.classList.toggle("ink-z", z > 1); this.svg.style.setProperty("--z", z); this.measured = false; }
    this.big = w <= 520; if (this.printSize()) this.measured = false;   // the width the css sets the print by: a zoomed-in phone has the usual print
    // rows: the sheet lines (LINE units) the printed problem covers, whatever its line height at this width
    const rows = this.rowsNow();
    if (rows !== this.rows || !this.measured || Math.round(w) !== this.w) { this.rows = rows; this.w = Math.round(w); this.measured = true; this.figDone = false; this.paint(); }
  }
  rowsNow() { return this.p.textContent.trim() ? Math.ceil(this.p.scrollHeight * this.k / LINE - .05) : 0; }
  /** A narrow screen sets the printed problem bigger (css .ink-sheet-p), and its last lines then run through work written under it
   *  on a wider one. A sheet whose work starts above the bigger text's end keeps the problem at the size it was written under.
   *  Work written on this screen under the bigger text keeps that (BIG). Asked again when an answer, a Send or a picture comes in, never mid-stroke, nor off the page (no height there). */
  printSize() {
    const key = this.big && this.th ? [this.model().layers.length, this.p.textContent.length, "md" in this.p.dataset, [...this.p.querySelectorAll("img")].filter(i => i.naturalWidth).length].join() : "";
    if (key === this.pk || this.cur || !this.k || !this.c.clientWidth) return false; this.pk = key;
    const was = this.c.dataset.print; delete this.c.dataset.print; const end = this.p.scrollHeight * this.k;
    if (key && !kept(BIG)[this.th + "\0" + this.sid] && K.ownStrokes(this.th, this.sid, true).some(st => st.k !== "adj" && Array.isArray(st.p) && st.p.some(q => q[1] < end))) this.c.dataset.print = "kept";
    return was !== this.c.dataset.print;
  }
  /** Find printed words on this sheet: their box in sheet units, or null (an @"words" anchor). */
  find(words) {
    if (!this.c.isConnected || !this.k) return null;
    const R = wordsRect(this.p, words), C = this.c.getBoundingClientRect(); if (!R) return null;
    return toUnits(R, C, W / C.width);   // not this.k: a sheet zoomed out to hold wide ink is drawn smaller than it is laid out
  }
  /** Lay the drawing and the paper over what shows. In a message, ink past the sheet's edges zooms the whole sheet out to fit;
   *  on the Write page (this.view, grown by roam) the page scrolls over it, and what was in view stays put as it grows. */
  lay(more) {
    if (this.zl && this.mode === "focus") return;   // mid-pinch: laid out when the hands stop (liveEnd lays it)
    const H = this.H, box = inkBox(this.th ? K.ownStrokes(this.th, this.sid, true) : [], H);
    const focus = this.mode === "focus" && this.sc, was = this.view;
    this.box = box;
    // the Write page's paper: what was laid and what is asked, but never past reach() (a view grown while zoomed out shrinks back)
    const clip = (a, R) => [Math.max(a[0], Math.min(R[0], box[0])), Math.max(a[1], Math.min(R[1], box[1])), Math.min(a[2], Math.max(R[2], box[2])), Math.min(a[3], Math.max(R[3], box[3]))];
    const v = focus ? (this.view = clip(union(union(box, was), more), this.reach())) : box, [x0, y0, x1, y1] = v, w = x1 - x0, hh = y1 - y0;
    // nothing moved (most pen lifts): no writes, and above all no scroll read, which forced a layout of the whole sheet (~40 ms a
    // lift on a desktop, the person's ~290 ms pen-lift stalls on the iPad)
    const lkey = v.join() + ":" + H + ":" + this.mode + ":" + (focus ? this.base : "");
    if (lkey === this.lkey && !more) return;
    this.lkey = lkey;
    const plain = !x0 && !y0 && x1 === W && y1 === H, pc = n => n * 100 + "%";
    this.svg.setAttribute("viewBox", `${x0} ${y0} ${w} ${hh}`); this.svgLive.setAttribute("viewBox", `${x0} ${y0} ${w} ${hh}`);
    for (const el of [this.svg, this.svgLive, this.paper]) Object.assign(el.style, plain ? { left: "", top: "", width: "", height: "" } : { left: pc(x0 / W), top: pc(y0 / H), width: pc(w / W), height: pc(hh / H) });
    if (this.mode === "msg") {
      const f = W / w;
      Object.assign(this.c.style, plain ? { transform: "", transformOrigin: "", marginBottom: "" } : { transform: `scale(${f}) translate(${pc(-x0 / W)}, ${pc(-y0 / H)})`, transformOrigin: "0 0", marginBottom: pc((hh * f - H) / W) });
    }
    if (!focus) return;
    const s = this.base / W, sc = this.sc, at = [sc.scrollLeft, sc.scrollTop];
    Object.assign(sc.firstChild.style, { width: w * s + "px", height: hh * s + "px" });
    Object.assign(this.el.style, { width: this.base + "px", left: -x0 * s + "px", top: -y0 * s + "px" });
    if (was) this.put(x0 !== was[0] ? at[0] + (was[0] - x0) * s : null, y0 !== was[1] ? at[1] + (was[1] - y0) * s : null);
  }
  /** The Write page opens in scroller sc: the sheet at its width, a screen of paper on every side of it. */
  open(sc) {
    this.sc = sc; this.fit(); this.measure(); this.paint();
    const s = this.base / W, sw = Math.ceil(sc.clientWidth / s / G) * G, sh = Math.ceil(sc.clientHeight / s / G) * G;
    this.view = union(this.view, [-sw, -sh, W + sw, this.H + sh]); this.lay();
    // the sheet's top 16 px under the header, as All your work in view leaves it: flush, the tutor's ring round the first line was cut by the header
    sc.scrollLeft = -this.view[0] * s - (sc.clientWidth - this.base) / 2; sc.scrollTop = -this.view[1] * s - 16;
    this.size = [sc.clientWidth, sc.clientHeight];   // with its scrollbars, which the paper laid above brings
    this.keep();
    sc.addEventListener("scroll", () => { this.rc = null; if (this.keep()) this.roam(); else this.turn(); if (this.newLeft?.length) this.lookSoon(); }, { passive: true, signal: this.ac.signal });
    // a hand on the board (a finger, the Pencil, the wheel, a pinch) stops a glide where it is: glideBy()
    for (const t of ["pointerdown", "wheel", "gesturestart"]) sc.addEventListener(t, () => this.halt(), { capture: true, passive: true, signal: this.ac.signal });
    sc.addEventListener("pointermove", e => { if (e.pointerType === "pen" && !this.glide?.tap) this.halt(); }, { capture: true, passive: true, signal: this.ac.signal });   // a Pencil held above the glass is about to write, unless it just tapped "New ink"
    this.ac.signal.addEventListener("abort", () => this.halt(true));
    addEventListener("resize", () => { this.rc = null; }, { signal: this.ac.signal });
    // the scroller's own size, not the window's: on a phone the bars around it settle after the resize event
    const ro = new ResizeObserver(() => this.turn()); ro.observe(sc); this.ac.signal.addEventListener("abort", () => ro.disconnect());
  }
  fit() { this.lkey = null; this.base = Math.max(280, Math.min(1000, this.sc.clientWidth - 24)) * (this.zoom || 1); this.el.style.width = this.base + "px"; this.size = [this.sc.clientWidth, this.sc.clientHeight]; }
  /** Scroll to (l, t), null leaving one alone. Safari scrolls by whole pixels and drops the rest, so a sheet closed and opened again,
   *  or turned, slid a pixel each time: the nearest one there. */
  put(l, t) { const sc = this.sc; for (const [k, n] of [["scrollLeft", l], ["scrollTop", t]]) if (n !== null) { sc[k] = n; if (n - sc[k] > .5) sc[k] = Math.round(n); } }
  /** The paper point at the view's top left corner, for turn(): by the time it runs, a taller view may have cut the scroll short at
   *  the paper's end. So a scroll event that comes with a new size goes to turn() instead: false. */
  keep(now) {
    const sc = this.sc, v = this.view, s = this.base / W;
    if (!now && (sc.clientWidth !== this.size[0] || sc.clientHeight !== this.size[1])) return false;
    if (now || !this.zl) this.spot = [v[0] + sc.scrollLeft / s, v[1] + sc.scrollTop / s];
    return true;
  }
  /** A turned iPad or a resized window: what was in the middle of the view stays there. */
  turn() {
    this.lkey = null;   // lay() writes the page again
    this.halt();   // a glide's distance was measured at the old size
    const sc = this.sc, [w, h] = this.size;
    if (!sc.clientWidth || (sc.clientWidth === w && sc.clientHeight === h)) return;
    this.pinch = null; this.pan1 = null; if (this.zl) this.liveEnd();
    // read the zoom and the view only after liveEnd(): mid-pinch it lays the sheet out at a new zoom and scroll, and the old ones
    // put the wrong line at the top (the student, 2026-12-13: "zooming still sometimes makes me jump somewhere")
    const s = this.base / W, v = this.view;
    // a turn (a new width) keeps the middle of what showed; a new height alone keeps its top line. The tutor's row lands in the header
    // after open(), and on a phone it wraps the header to two lines: keeping the middle slid the problem's first line under it
    const tall = sc.clientWidth === w, oy = tall ? 0 : h / 2;
    // the kept place only where the paper's end cut the scroll short; a glide or a finger may have moved on in this same frame
    const at = (i, n, max) => { const k = (this.spot[i] - v[i]) * s; return v[i] + (k > max && n >= max - 1 ? k : n) / s; };
    const l = at(0, sc.scrollLeft, sc.scrollWidth - sc.clientWidth), t = at(1, sc.scrollTop, sc.scrollHeight - sc.clientHeight);
    let x = l + w / 2 / s, y = t + oy / s;
    // not moved by hand since the last turn: the same point as then, so the rounding of each turn doesn't add up
    const m = this.mid; if (m && !tall && Math.max(Math.abs(m.at[0] - l), Math.abs(m.at[1] - t)) * s < 1) [x, y] = m.p;
    this.fit(); this.lay();
    // more paper can bring in a scrollbar, which narrows the view: centre again until the size holds
    for (let i = 0; i < 3; i++) {
      const s2 = this.base / W, cw = sc.clientWidth, ch = sc.clientHeight, v2 = this.view; this.size = [cw, ch];
      this.put((x - v2[0]) * s2 - cw / 2, (y - v2[1]) * s2 - (tall ? 0 : ch / 2));
      this.roam();
      if (sc.clientWidth === cw && sc.clientHeight === ch && this.view === v2) break;
    }
    // (where the paper's end stopped it, what shows now is the new middle)
    this.keep(true); const c = this.paperAt(sc.clientWidth / 2, sc.clientHeight / 2);
    this.mid = tall || Math.max(Math.abs(c[0] - x), Math.abs(c[1] - y)) * this.base / W > 1 ? null : { p: [x, y], at: this.spot };
  }
  /** Zoom the Write page by f about the point (cx, cy) of the scroller, which stays under the fingers (person, thread
   *  11281131e5a7: "make it possible to zoom in and out on the infinite pages"). From a quarter to four times the sheet's width. */
  /** The paper point under (cx, cy), a point in the scroller's box. */
  paperAt(cx, cy) { const sc = this.sc, v = this.view, s = this.base / W; return [v[0] + (sc.scrollLeft + cx) / s, v[1] + (sc.scrollTop + cy) / s]; }
  zoomAt(f, cx, cy) {
    this.lkey = null;   // lay() writes the page again
    const sc = this.sc, v = this.view; if (!sc || !v) return;
    this.pinch = null; if (this.zl) this.liveEnd();   // (fingers still on the glass take hold again from this zoom, not snap back)
    const [x, y] = this.paperAt(cx, cy); this.zoomTo((this.zoom || 1) * f, x, y, cx, cy);
  }
  /** Zoom to z with the paper point (x, y) under (cx, cy). */
  zoomTo(z, x, y, cx, cy) {
    const sc = this.sc; if (!sc || !this.view) return;
    const z0 = this.zoom || 1; z = Math.max(ZMIN, Math.min(ZMAX, z));
    this.pan1 = null;   // a finger panning takes hold again where the paper now is (home, the zoom buttons, a turn)
    if (Math.abs(z - z0) >= 1e-3) { this.zoom = z; this.fit(); }
    // paper for a screen past every side of what will show, before the scroll is set, so the point can stay under the fingers
    const s2 = this.base / W, cw = sc.clientWidth, ch = sc.clientHeight, R = this.reach(), cl = (n, i) => Math.max(R[i & 1], Math.min(R[2 + (i & 1)], n));
    this.lay([cl(x - (cx + cw) / s2, 0), cl(y - (cy + ch) / s2, 1), cl(x + (2 * cw - cx) / s2, 0), cl(y + (2 * ch - cy) / s2, 1)]);
    const v2 = this.view;
    this.put((x - v2[0]) * s2 - cx, (y - v2[1]) * s2 - cy); this.keep(true); this.mid = null;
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
    // the paper stops at reach(), as it will be laid out when the hands stop: past it, the lay clipped the paper and the scroll
    // clamped, and a pinch near the edge landed far from where the fingers left it (1760 px: thread 12122052eedd)
    {
      // (a screen past the sheet and its ink, unrounded: reach() rounds its margin to the grid, and clamping to that moved the paper
      // in steps as the zoom changed; this bound lies inside reach(), so the landing can always put the paper here)
      const s0 = this.base / W, s2 = s0 * z / (this.zoom || 1), [cw, ch] = this.size || [sc.clientWidth, sc.clientHeight], b = this.box || [0, 0, W, this.H || 0];
      const R = [Math.max(-FAR, b[0] - cw / s2), Math.max(-FAR, b[1] - ch / s2), Math.min(FAR, b[2] + cw / s2), Math.min(FAR, b[3] + ch / s2)];
      const px = E[0] / s0, py = E[1] / s0, x0 = Math.max(R[0], Math.min(R[2] - cw / s2, px - cx / s2)), y0 = Math.max(R[1], Math.min(R[3] - ch / s2, py - cy / s2));
      cx = (px - x0) * s2; cy = (py - y0) * s2;
    }
    const z0 = this.zoom || 1, k = z / z0, L = parseFloat(this.el.style.left) || 0, T = parseFloat(this.el.style.top) || 0;
    const t = [sc.scrollLeft + cx - L - k * E[0], sc.scrollTop + cy - T - k * E[1]];
    this.zl = { z, k, t, E, cx, cy };
    Object.assign(this.el.style, { transformOrigin: "0 0", transform: `translate(${t[0]}px,${t[1]}px) scale(${k})` });
    this.el.setAttribute("data-zooming", "");
    if (this.onzoom) this.onzoom(z);
  }
  /** Lay the sheet out at the zoom that shows, the same point under the same place. */
  liveEnd() {
    this.lkey = null;   // lay() writes the page again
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
  /** How far the paper may reach: the sheet and everything on it, and a screen past that on every side (at the zoom that
   *  shows). Endless paper let a stray pinch or fling carry the view far into blank paper, and the work seemed gone (the person,
   *  12011652739a: "i pinched in a weird way and suddenly my work disappeared"). Writing out there moves the edge with it. */
  reach() {
    const sc = this.sc, s = this.base / W, b = this.box || [0, 0, W, this.H || 0];
    const [cw, ch] = this.size || (sc ? [sc.clientWidth, sc.clientHeight] : [800, 800]);   // as last measured: no layout read per lift
    const mx = Math.ceil(cw / s / G) * G, my = Math.ceil(ch / s / G) * G;
    return [Math.max(-FAR, b[0] - mx), Math.max(-FAR, b[1] - my), Math.min(FAR, b[2] + mx), Math.min(FAR, b[3] + my)];
  }
  /** Home: everything on the sheet in view, at most at the sheet's width, its top at the top when it is taller than the screen. */
  home() {
    this.lkey = null;   // lay() writes the page again
    const sc = this.sc; if (!sc || !this.view) return;
    if (this.zl) { this.zl = null; this.el.style.transform = this.el.style.transformOrigin = ""; this.el.removeAttribute("data-zooming"); }
    this.pinch = null;
    const b = union(inkBox(this.th ? K.ownStrokes(this.th, this.sid) : [], this.H || 0), [0, 0, W, this.H || 0]);
    const base1 = this.base / (this.zoom || 1), cw = sc.clientWidth, ch = sc.clientHeight, bw = b[2] - b[0], bh = b[3] - b[1];
    const z = Math.max(ZMIN, Math.min(1, (cw - 32) * W / (base1 * bw)));
    const s = base1 * z / W, tall = bh * s > ch - 32;
    this.zoomTo(z, (b[0] + b[2]) / 2, tall ? b[1] : (b[1] + b[3]) / 2, cw / 2, tall ? 16 : ch / 2);
  }
  /** Endless paper: whenever the view comes within half a screen of an edge, a screen more is laid there. */
  roam() {
    const sc = this.sc, v = this.view; if (!sc || !v || !sc.clientWidth || this.zl) return;
    const s = this.base / W, cw = sc.clientWidth, ch = sc.clientHeight, sw = Math.ceil(cw / s / G) * G, sh = Math.ceil(ch / s / G) * G;
    const n = v.slice(), R = this.reach();
    if (sc.scrollLeft < cw / 2 && v[0] > R[0]) n[0] -= sw;
    if (sc.scrollTop < ch / 2 && v[1] > R[1]) n[1] -= sh;
    if (sc.scrollWidth - sc.scrollLeft - cw < cw / 2 && v[2] < R[2]) n[2] += sw;
    if (sc.scrollHeight - sc.scrollTop - ch < ch / 2 && v[3] < R[3]) n[3] += sh;
    if (n.every((x, i) => x === v[i])) return;
    this.lay(n);
  }
  paint() { return span("paint", () => this.paintNow()); }
  paintNow() {
    const M = this.model(), th = this.th, sid = this.sid;
    if (this.titleT !== M.title) { this.titleT = M.title; this.title.replaceChildren(M.title); }   // only when it changed: each element put in costs a walk of the page (svgLive)
    const paper = this.c.dataset.paper = this.mode === "static" || !this.th ? M.info.paper || "dot" : paperOf(this.th, this.sid, M.info.paper);
    const tone = this.mode === "static" || this.mode === "snap" || !this.th ? "" : toneOf(this.th, this.sid);   // the picture sent is light paper (snap.js)
    for (const t of this.mode === "focus" && this.sc ? [this.c, this.sc] : [this.c]) if (tone) t.dataset.tone = tone; else delete t.dataset.tone;   // the Write page's paper runs past the sheet
    for (const pp of [...this.el.querySelectorAll(".ink-pp"), ...(this.ppx || [])]) pp.dataset.cur = M.info.paper || "dot";   // the paper the sheet asked for, under the person's pick
    if (this.fold === "wide" && this.el.isConnected && !this.wided) { this.wided = true; this.widen(); }   // a sheet built off the page widens once it is on it
    // printed text and figure: rebuilt only when the offer changes
    const psig = M.printed + "\0" + JSON.stringify(M.figure);
    if (this.psig !== psig) {
      this.psig = psig; this.figDone = false;
      const at = M.sh && M.sh.offers.findLast(o => o.parsed.printed === M.printed), post = at && S.byId[at.post];
      this.p.replaceChildren(...(M.printed ? printedNodes(M.printed, post) : []));
      delete this.p.dataset.md;
      // Printed text with maths or formatting in it ($…$, **bold**, a list, paragraphs) is drawn as the chat draws a message: KaTeX,
      // bold, lists. Line by line in plain characters, a worked page of maths was "impossible to read" (the person, 12031225fd75).
      if (M.printed && RICH.test(M.printed)) {
        const want = psig;
        import("../ui/markdown.js").then(m => {
          if (this.psig !== want) return;
          // Pictures the problem carries (a data: image, a file of this post) are drawn as the plain path draws them: markdown
          // leaves an image as a link, so each one goes in as a mark and comes back out as the picture (a drawn triangle was lost).
          // \uE010 and \uE011, not markdown's own \uE000 (one in the text turns its maths off).
          const pics = [], src = M.printed.replace(/!\[([^\]\n]*)\]\(\s*([^)\s]+)\s*\)/g, (all, alt, at) => {
            const u = picSrc(at, post); if (!u) return all;
            pics.push(h("img", { class: "ink-pic", src: u, alt: alt || "Picture", draggable: "false" })); return `\uE010${pics.length - 1}\uE011`;
          });
          const d = post && S.threads.get(post.th);   // files: a name -> where map, as the chat passes it (an array threw on a bare file name)
          let el; try { el = m.markdown(src, m.filesNamed(d ? d.posts : post ? [post] : []), (post && post.t) || true); } catch (e) { return; }
          if (pics.length) {
            const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), ts = []; while (w.nextNode()) if (w.currentNode.data.includes("\uE010")) ts.push(w.currentNode);
            for (const t of ts) t.replaceWith(...t.data.split(/\uE010(\d+)\uE011/).map((x, i) => i % 2 ? pics[+x] : x).filter(x => x !== ""));
          }
          this.p.replaceChildren(el); this.p.dataset.md = ""; this.measured = false; this.measure();
        }).catch(() => {});
      }
    }
    if (this.big && this.printSize()) { this.rows = this.rowsNow(); this.figDone = false; }
    const top = this.rows * LINE, own = th ? K.ownStrokes(th, sid) : [], pend = th && Object.hasOwn(K.pend(th).sheets, sid) ? K.pend(th).sheets[sid] : null;
    // height: the rows the problem takes, the writing lines asked for, and room for everything drawn
    let H = top + (M.info.h || 6 * LINE), low = 0;
    for (const st of own) for (const p of st.p) if (p[1] > low) low = p[1];
    const pics = th ? K.ownPics(th, sid) : [];
    for (const st of pics) if (st.p[1][1] > low) low = st.p[1][1];
    for (const l of M.layers) if (l.h && l.h > H) H = l.h;
    // and room for the agents' marks: a mark is drawn at most 400 below the paper (draw.js markParts), so paper that only reached
    // the person's ink pulled an answer written under it up onto one line (the person's zx1, 120116155d82: three notes stacked)
    for (const l of M.layers) if (!l.own && !l.cleared) for (const m of l.marks || []) for (const p of m.pts || []) if (p[1] < FAR) low = Math.max(low, p[1] + (m.k === "text" ? 80 : 0));
    if (pend && pend.h > H) H = pend.h;
    H = Math.max(H, Math.ceil((low + 40) / LINE) * LINE) + this.extra;
    if (this.mode === "focus") {   // the Write page: at least the screen's height of paper (from the scroller, so it can't feed on itself)
      // the scroller's height as last measured (fit, turn): reading it here forced a layout at every pen lift (14 ms a stroke on a
      // desktop); on the Write page the sheet's own head and foot are not shown
      const sc = this.sc || this.c.closest(".ink-focus-s"), room = sc ? (this.size ? this.size[1] : sc.clientHeight) : 0;
      if (room > 0) H = Math.max(H, Math.floor((room * (this.k || 1)) / LINE) * LINE);
    }
    const bare = H; if (pics.length) H = Math.max(H, this.foot || 0);   // foot: what words under a photo needed at the last paint (below)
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
    this.paintPics(pics, hid.has("person"));
    // the agents' layers: each built once (its own snap boxes are the person's ink sent before it), then kept
    const keep = new Set(), sentBefore = [], ink = [], notes = [];
    // sent and unsent, erased left out, each with when it was drawn (from the post that sent it, or now), in time order; worked out
    // again only when the ink changes (each paint redid it for every answer: 40 ms a stroke at an iPad's pace on ZX1)
    const inkKey = own.length + ":" + (own[0] && own[0].id) + ":" + (own.at(-1) && own.at(-1).id) + ":" + M.layers.length + ":" + pics.map(st => st.id).join(",");
    if (this.inkKey !== inkKey) {
      const sentAt = new Map(); for (const l of M.layers) if (l.own) for (const st of l.strokes) sentAt.set(st.id, l.t);
      this.allInk = inkOf(own, pics, sentAt);
      this.inkKey = inkKey;
    }
    const allInk = this.allInk, upTo = t => { let lo = 0, hi = allInk.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (allInk[mid].tm < t) lo = mid + 1; else hi = mid; } return lo; };
    const gone = new Set(); for (const l of M.layers) if (l.own) for (const e of l.erase) gone.add(e);
    const erased = th ? K.erasedIds(th, sid) : new Set(), adj = th ? K.adjOf(th, sid) : new Map();
    const nIn = new Map();
    for (const l of M.layers) {
      if (l.own) { for (const st of l.strokes) if (!gone.has(st.id)) { sentBefore.push(ownBox(st)); ink.push({ p: st.p, b: sentBefore.at(-1) }); } continue; }
      if (l.cleared) continue;
      const nth = (nIn.get(l.post) || 0) + 1; nIn.set(l.post, nth);
      // a layer is laid out again when what it keeps clear of changed: the person's ink before it, the notes before it, the width
      const nsig = notes.length + ":" + Math.round(notes.reduce((a, b) => a + b.y + b.h + b.x * .01, 0));
      const nInk = upTo(l.t);
      const key = l.post + ":" + nth, sig = sentBefore.length + ":" + nInk + ":" + nsig + ":" + (this.k ? 1 : 0) + ":" + this.rows + ":" + (this.z || 1) + (this.c.dataset.print || "") + ":" + (l.code.includes("@") ? (this.w || 0) + "/" + (this.pv || 0) : "") + ":" + l.code.length;   // width matters only to marks on printed words (@"…"): every zoom step laid out every answer again
      keep.add(key);
      let c = this.lg.get(key);
      if (!c || c.sig !== sig) {
        const g = s("g", { class: "ink-layer", "data-who": l.who, "data-post": l.post });
        const pen = K.agentPen(th, l.who), mark0 = notes.length;
        const fresh = !c && this.mode !== "snap" && K.shouldPlay(l.post);
        // the marks the whiteboard already drew while this post was being written don't write themselves on a second time
        const skip = fresh ? K.streamedTake(l.who, th, sid) : 0;
        if (skip || (fresh && this.drafts?.has(l.who))) { for (const m of [...(this.newLeft || []), ...(this.glide?.ms || []), ...(this.slid?.ms || [])]) if (m.by === l.who) m.by = l.post; const on = this.shownBy?.get(l.who); if (on) this.shownBy.set(l.post, on); }   // the "New ink" button leads to them still
        if (skip && this.drafts && this.drafts.has(l.who)) this.setDraft(l.who, null);
        layLayer(g, l, { own: sentBefore.slice(), ink: allInk.slice(0, nInk), notes, find: w => this.find(w), H, pen, z: this.z || 1, skip, nth });
        if (c) c.g.replaceWith(g); else this.gLayers.append(g);
        c = { g, sig, post: l.post, pend: fresh || (c && c.pend), notes: notes.slice(mark0) };
        if (fresh) (this.fresh ||= []).push(g);
        this.lg.set(key, c);
      } else notes.push(...c.notes);
      c.g.toggleAttribute("data-hidden", hid.has(l.who));
      for (const e of c.g.children) { e.toggleAttribute("data-erased", erased.has(e.dataset.id)); placeAg(e, adj.get(e.dataset.id)); }
    }
    keepGone(this.gLayers, this.cur);
    for (const [k, c] of this.lg) if (!keep.has(k)) { c.g.remove(); this.lg.delete(k); }
    this.laid = { notes, ink, own: sentBefore };
    // words that went under a photo can end below the paper, and a sheet in the chat cuts off what does: paper under them too
    this.foot = pics.length ? Math.ceil((Math.max(0, ...notes.filter(b => !b.end).map(b => b.y + b.h).filter(y => y < FAR)) + 8) / LINE) * LINE : 0;
    const need = Math.max(bare, this.foot);
    if (need !== H) { this.H = H = need; this.c.style.setProperty("--h", H); this.lay(); this.paintPics(pics, hid.has("person")); }   // the photos are placed in parts of the height
    if (this.mode !== "snap") this.paintEmbeds();
    if (this.newLeft?.length) this.lookSoon();   // the "New ink" button makes room for what was just written, once the pen rests
    if (this.sel) this.selShow();   // what a reply still being written keeps clear of (setDraft)
    if (this.seen) this.play();
    // header: who has written here (only when more than one hand has)
    const authors = [];
    if (own.length) authors.push(["person", "var(--pen-ink)", "You"]);
    for (const l of M.layers) if (!l.own && !l.cleared && !authors.some(a => a[0] === l.who)) authors.push([l.who, K.agentPen(th, l.who), capFirst(agentLabel(l.who) || l.who)]);
    const whoK = authors.map(a => a[0] + (hid.has(a[0]) ? "-" : "")).join(",");
    if (this.whoK !== whoK) this.whoK = whoK, this.who.replaceChildren(...(authors.length > 1 ? authors.map(([w, c, n]) => h("button", { type: "button", style: `--c:${c}`, "aria-pressed": String(!hid.has(w)), title: hid.has(w) ? `Show ${n}'s ink` : `Hide ${n}'s ink`, onclick: () => K.toggleHidden(th, sid, w) }, n)) : []));
    // state and footer
    const n = pend ? pend.strokes.length : 0, er = pend ? pend.erase.length : 0;
    this.el.toggleAttribute("data-empty", !own.length && !M.layers.some(l => !l.own && !l.cleared && l.marks.length) && !er);
    this.el.toggleAttribute("data-pending", !!(n || er));
    const footK = n + "," + er;
    if (this.footK === footK) {} else if (this.footK = footK, n || er) {
      const what = [n ? plural(n, "stroke") : null, er ? plural(er, "erased mark") : null].filter(Boolean).join(", ") + ", not sent yet";
      // the count changes with every stroke: only its words change, the buttons stay (a rebuilt footer was a page-wide walk a stroke)
      if (this.fSay && this.fSay.isConnected) this.fSay.firstChild.nodeValue = tr(what);
      else this.f.replaceChildren(this.fSay = h("span", {}, what),
        button("Undo", () => K.undo(th), { kind: "quiet", size: "s", icon: "undo" }),
        button("Send work", () => dispatchEvent(new CustomEvent("ink:send", { detail: { th, sids: [sid] } })), { kind: "primary", size: "s" }));
    } else { this.f.replaceChildren(); this.fSay = null; }
    if (this.send) {
      this.send.disabled = !!this.sending || !(n || er);
      if ((n || er) && !this.sending && (this.send.dataset.state === "sent" || this.send.dataset.state === "err")) { this.send.textContent = tr("Send"); delete this.send.dataset.state; }
    }
  }
  // ---------- the lasso's selection ----------
  /** What the loop goes round: the person's strokes with most of their points inside it, their pictures whose middle is, and
   *  agents' marks (notes, drawings, live blocks) whose middle is, to move and resize (the person, 12121943ae1e). */
  inLoop(poly) {
    if (!this.th || poly.length < 6) return [];
    const b = bbox(poly), out = [];
    for (const st of K.ownStrokes(this.th, this.sid, true)) {
      if (st.k === "adj") continue;
      if (st.k === "pic") { const [[x0, y0], [x1, y1]] = st.p; if (inPoly((x0 + x1) / 2, (y0 + y1) / 2, poly)) out.push(st.id); continue; }
      const sb = bbox(st.p); if (sb.x > b.x + b.w || sb.x + sb.w < b.x || sb.y > b.y + b.h || sb.y + sb.h < b.y) continue;
      let n = 0; for (const q of st.p) if (inPoly(q[0], q[1], poly)) n++;
      if (n >= st.p.length * .6) out.push(st.id);
    }
    for (const g of this.agMarks()) { const q = agBox(g); if (q && inPoly((q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2, poly)) out.push(g.dataset.id); }
    return out;
  }
  /** The agents' marks that show (not erased, not hidden), and one by id. */
  agMarks() { return this.gLayers.querySelectorAll(".ink-layer:not([data-hidden]) > g.ink-ag[data-id]:not([data-erased])"); }
  agG(id) { return this.gLayers.querySelector(`.ink-layer:not([data-hidden]) > g.ink-ag[data-id="${CSS.escape(id)}"]:not([data-erased])`); }
  /** An agent's mark the person moves for the first time: a new adj item where it was laid (store.js editStrokes). */
  agSeed() {
    const r = v => Math.round(v * 10) / 10;
    return ref => { const g = this.agG(ref), b = g && agBase(g); return b ? { k: "adj", ref, b: b.map(r), p: [[r(b[0]), r(b[1])], [r(b[0] + b[2]), r(b[1] + b[3])]] } : null; };
  }
  /** The selected agents' marks drawn as fn turns their transform (a drag, a resize; none: back where they are). */
  agLive(fn) {
    if (!this.sel) return; let emb = false;
    for (const id of this.sel.ids) {
      if (!String(id).startsWith("a:")) continue;
      const g = this.agG(id); if (!g) continue;
      const m = fn ? fn(g._m || [1, 0, 0]) : g._m;
      if (fn) g._v = m; else delete g._v;
      m ? g.setAttribute("transform", mAttr(m)) : g.removeAttribute("transform");
      if (g._emb) emb = true;
    }
    if (emb) this.paintEmbeds();
  }
  /** Each selected agent's mark put where the sheet now says (after a move lands, before the repaint). */
  agPlace() {
    const A = K.adjOf(this.th, this.sid);
    for (const id of this.sel ? this.sel.ids : []) if (String(id).startsWith("a:")) { const g = this.agG(id); if (g) { delete g._v; g._m = undefined; placeAg(g, A.get(id)); } }
    this.paintEmbeds();
  }
  /** The person's top picture under (x, y), if any (a tap with the lasso picks it). */
  picAt(x, y) {
    const ps = this.th ? K.ownPics(this.th, this.sid) : [];
    for (let i = ps.length - 1; i >= 0; i--) { const [[x0, y0], [x1, y1]] = ps[i].p; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return ps[i]; }
    return null;
  }
  /** Select items by id; poly is the loop drawn round them (none for a paste, a duplicate or a picture put in: the box shows). */
  select(ids, poly) { this.tapOff(); this.sel = { ids: new Set(ids), poly: poly ? poly.map(q => [q[0], q[1]]) : null }; this.selShow(); }
  unselect() {
    if (!this.sel) return; if (this.drag) this.agLive(null); this.sel = null; if (K.TOOL.t === "lasso") K.setTool("t", "pen");
    this.gSel.replaceChildren(); this.gSel.removeAttribute("transform"); if (this.ownAll) this.paintOwn(this.ownAll); this.picSel();
    if (this.selM) { this.selM.remove(); this.selM = null; }
  }
  /** What is selected: the person's items, and agents' marks as {id, k: "ag", p: their box}. */
  selItems() {
    const ids = this.sel ? this.sel.ids : null; if (!ids) return [];
    const out = K.ownStrokes(this.th, this.sid, true).filter(st => ids.has(st.id));
    for (const id of ids) if (String(id).startsWith("a:")) { const g = this.agG(id), q = g && agBox(g); if (q) out.push({ id, k: "ag", p: q }); }
    return out;
  }
  /** The selected items the person can copy (their own: an agent's mark stays the agent's). */
  selOwn() { return this.selItems().filter(st => st.k !== "ag"); }
  meta() { return { title: this.model().title, h: this.H }; }
  /** Draw the selection: its loop (dashed) or box, the items in it riding on the selection layer, the resize handle at its
   *  bottom right corner, and its menu above it. */
  selShow() {
    const sel = this.sel; if (!sel) return;
    const d = this.drag; if (d) this.agLive(null);   // measured where it was picked up, put back under the hand at the end
    const items = this.selItems();
    if (!items.length) { this.unselect(); return; }
    const b = bbox(items.flatMap(st => st.p));
    sel.ink = [b.x, b.y, b.x + b.w, b.y + b.h]; sel.box = { x: b.x - 6, y: b.y - 6, w: b.w + 12, h: b.h + 12 };
    const k = W / (this.rect().width || W), hx = sel.box.x + sel.box.w, hy = sel.box.y + sel.box.h;
    // the selected items ride with the selection (drawn here, left out of the sheet's own paths and pictures), so a drag or a
    // resize moves one small layer
    const pics = items.filter(st => st.k === "pic").map(st => {
      const [[x0, y0], [x1, y1]] = st.p, u = picUrl(st, () => this.paint());
      return s("image", { class: "ink-sel-pic", href: u || "", x: x0, y: y0, width: x1 - x0, height: y1 - y0, preserveAspectRatio: "none" });
    });
    this.gSel.replaceChildren(s("rect", { class: "ink-selbox", x: sel.box.x, y: sel.box.y, width: sel.box.w, height: sel.box.h, rx: 6 }), ...pics,
      ...items.filter(st => !st.k).map(st => strokeP(st, false)), ...(sel.poly ? [s("path", { class: "ink-lasso", d: polyD(sel.poly) })] : []),
      s("circle", { class: "ink-selh", cx: hx, cy: hy, r: 12 * k }));   // 24 px across, for a finger
    if (this.ownAll) this.paintOwn(this.ownAll);
    this.picSel();
    this.gSel.removeAttribute("transform");
    // the menu, in the order the person's note app has it; what can't apply to this selection isn't shown (an agent's mark can be
    // moved, resized, deleted, saved and asked about, but stays the agent's: no copies, no recolouring)
    const own = items.some(st => st.k !== "ag"), ink = items.some(st => !st.k), col = !!this.selCol && ink;
    const msig = [own, ink, col].map(Number).join("");
    if (this.selM && this.selM.dataset.sig !== msig) { this.selM.remove(); this.selM = null; }
    const menu = !this.selM;
    if (menu) {
      const b2 = (label, fn, ic) => button(label, fn, { kind: "quiet", size: "s", icon: ic });
      const row = col ? h("div", { class: "ink-selc", role: "group", "aria-label": "Colour" }, ...Object.keys(K.PENS).map(c => h("button", { type: "button", class: "ink-sw", "data-c": c, "aria-label": PEN_NAMES[c] || c, title: PEN_NAMES[c] || c, style: `--c:${K.PENS[c]}`, onclick: () => this.selColour(c) }))) : null;
      this.selM = h("div", { class: "ink-selm", role: "toolbar", "aria-label": "Selection", "data-sig": msig },
        ink ? h("button", { type: "button", class: "btn ink-selcb", "data-kind": "quiet", "data-size": "s", "aria-pressed": String(col), onclick: () => { this.selCol = !this.selCol; this.selShow(); } }, tr("Colour")) : null,
        own ? b2("Duplicate", () => this.selDup(), "plus") : null, own ? b2("Cut", () => this.selCut()) : null, own ? b2("Copy", () => this.selCopy(), "copy") : null,
        b2("Delete", () => this.selDel(), "trash"), b2("Save as picture", () => this.selSave()), b2("Ask about it", () => this.selAsk()), b2("Done", () => this.unselect()), row);
      this.penTaps(this.selM);
      this.c.append(this.selM);
      this.selMW = null;
    }
    // the menu sits above the selection, inside the sheet's width; where that is off the top of the screen (on a phone it wraps to
    // three rows, so a selection near the sheet's top has no room above it), below the selection, clear of its handle
    const cw = this.c.clientWidth || 1, H = this.H || 1, pc = n => Math.round(n * 1e4) / 100 + "%";
    if (!this.selMW) this.selMW = [this.selM.offsetWidth * W / cw, this.selM.offsetHeight * W / cw];
    const [mw, mh] = this.selMW, x = Math.max(0, Math.min(sel.box.x, W - mw)), up = sel.box.y - mh - 8;
    const y = this.rect().top + up / k < 0 ? hy + 20 * k : up;
    Object.assign(this.selM.style, { left: pc(x / W), top: pc(Math.max(y, -2000) / H), translate: "", visibility: "" });
    if (menu && this.reply) this.reply.lift(true);   // the "New ink" button stands off the menu
    // something arrived while it is carried or resized: it stays under the hand, not back where it was picked up until the next move
    if (d) d.resize ? this.selScale(d.o, d.f) : this.selShift(d.dx, d.dy);
  }
  /** A Pencil tap on a button of menu M is clicked here on the lift: on the iPad its own click did not come, four taps on 13 Dec
   *  01:59 left the selection up (freezewatch "dead pen"). The browser's click that may still follow is eaten, so it acts once. */
  penTaps(M) {
    let penAt = 0, penB = null;
    M.addEventListener("pointerdown", e => { penB = e.pointerType === "pen" && e.target.closest ? e.target.closest("button") : null; });
    M.addEventListener("pointerup", e => { const b = penB; penB = null; if (!b || e.pointerType !== "pen") return; const el = document.elementFromPoint(e.clientX, e.clientY); if (!el || b !== el.closest("button")) return; penAt = performance.now(); b.click(); });
    M.addEventListener("click", e => { if (e.isTrusted && performance.now() - penAt < 800) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }
  /** The person's pictures that are selected hide on the paper (the selection layer draws them). */
  picSel() { if (this.picEls) for (const [id, el] of this.picEls) el.toggleAttribute("data-sel", !!this.sel && this.sel.ids.has(id)); }
  /** While dragging: the selection drawn moved by (dx, dy), committed when the hand lifts. */
  selShift(dx, dy) {
    const t = dx || dy ? `translate(${dx.toFixed(1)} ${dy.toFixed(1)})` : null;
    this.agLive(t ? m => [m[0], m[1] + dx, m[2] + dy] : null);
    t ? this.gSel.setAttribute("transform", t) : this.gSel.removeAttribute("transform");
    if (this.selM) this.selM.style.translate = t ? `${(dx / W) * this.c.clientWidth}px ${(dy / W) * this.c.clientWidth}px` : "";
  }
  /** While resizing: the selection drawn scaled by f from its top left corner o. */
  selScale(o, f) {
    this.agLive(f === 1 ? null : m => [m[0] * f, o[0] + (m[1] - o[0]) * f, o[1] + (m[2] - o[1]) * f]);
    if (f === 1) { this.gSel.removeAttribute("transform"); if (this.selM) this.selM.style.visibility = ""; return; }
    this.gSel.setAttribute("transform", `translate(${o[0]} ${o[1]}) scale(${f.toFixed(3)}) translate(${-o[0]} ${-o[1]})`);
    if (this.selM) this.selM.style.visibility = "hidden";
  }
  selDel() { const ids = [...this.sel.ids]; this.unselect(); K.eraseStrokes(this.th, this.sid, ids); }
  selAsk() {
    const sel = this.sel, b = sel.box, poly = sel.poly || [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
    this.unselect();
    import("./over.js").then(m => m.bubble({ th: this.th, sid: this.sid, sheet: this, stroke: { id: K.sid(), t: "pen", c: "ink", w: 2, p: poly.map(q => [q[0], q[1], .5]) } }));
  }
  /** Copy: the selection is kept in this page (with pictures by reference) and the clipboard says so, so a paste here brings the
   *  ink back and a picture copied elsewhere afterwards still pastes as that picture. */
  selCopy(viaEvent) {
    const items = this.selOwn(); if (!items.length) return false;
    CLIP = items.map(({ id, pending, at, ...rest }) => ({ ...rest, p: rest.p.map(q => q.slice()) }));
    if (!viaEvent) try { navigator.clipboard.writeText(tr(CLIP_SAY)).catch(() => {}); } catch (e) {}
    this.selShow();
    return true;
  }
  /** Cut: what was copied goes (an agent's mark in the selection stays, as it can't be pasted). */
  selCut(viaEvent) {
    if (!this.selCopy(viaEvent)) return;
    const ids = this.selOwn().map(st => st.id), rest = [...this.sel.ids].filter(id => !ids.includes(id));
    if (rest.length) { this.sel = { ...this.sel, ids: new Set(rest), poly: null }; this.selShow(); } else this.unselect();
    K.eraseStrokes(this.th, this.sid, ids);
  }
  selDup() {
    const items = this.selOwn(); if (!items.length) return;
    const d = 24, poly = this.sel.poly && this.sel.poly.map(q => [q[0] + d, q[1] + d]);
    const ids = K.addStrokes(this.th, this.sid, items.map(st => ({ ...st, p: st.p.map(q => [q[0] + d, q[1] + d, q[2]]) })), this.meta());
    this.sel = null; this.select(ids, poly);
  }
  selColour(c) { const ids = K.recolourStrokes(this.th, this.sid, [...this.sel.ids], c); this.sel = { ...this.sel, ids: new Set(ids) }; this.selShow(); }
  /** Paste what was copied, centred on at (the last place the hand touched, else the middle of the view). */
  paste(at) {
    if (!CLIP || !this.th) return false;
    const c = at || this.lastTap || this.viewMid(), b = bbox(CLIP.flatMap(st => st.p));
    let dx = c[0] - (b.x + b.w / 2), dy = c[1] - (b.y + b.h / 2);
    if (b.y + dy < 0) dy = -b.y;
    if (this.mode !== "focus") dx = Math.max(-b.x, Math.min(W - b.x - b.w, dx));   // a sheet in a message has no paper past its sides
    const r = v => Math.round(v * 10) / 10;
    const ids = K.addStrokes(this.th, this.sid, CLIP.map(st => ({ ...st, p: st.p.map(q => [r(q[0] + dx), r(q[1] + dy), q[2]]) })), this.meta());
    this.sel = null; this.select(ids, null);
    return true;
  }
  /** A picture of items (the person's strokes and pictures, by their points) and agents' marks gs (their drawn <g>s), on a clear
   *  background without the paper, at twice the size they show. light: in light paper's colours (a picture saved to share); else
   *  as the sheet shows them now. */
  async inkPng(items, gs = [], light = false) {
    if (!items.length && !gs.length) return null;
    const { paintSvg } = await import("./snap.js");
    const pad = 8, b0 = bbox([...items.flatMap(st => st.p), ...gs.flatMap(g => agBox(g) || [])]), bx = b0.x - pad, by = b0.y - pad, w = b0.w + 2 * pad, hh = b0.h + 2 * pad;
    const sc0 = Math.max(.25, Math.min(8000 / w, 8000 / hh, Math.sqrt(16e6 / (w * hh))));   // a canvas an iPad can hold
    const pics = [];
    for (const st of items.filter(st => st.k === "pic")) {   // pictures under the ink, as on the paper
      const u = picUrl(st) || await new Promise(r => { picUrl(st, () => r(picUrl(st))); setTimeout(() => r(null), 3000); }); if (!u) continue;
      const img = new Image(); img.src = u; try { await img.decode(); pics.push([st, img]); } catch (e) {}
    }
    if (!this.c.isConnected) return null;
    const R = this.c.getBoundingClientRect(), ku = (R.width || W) / W, sc = Math.min(Math.max(2, 2 * ku), sc0);
    const cv = h("canvas", { width: Math.ceil(w * sc), height: Math.ceil(hh * sc) }), ctx = cv.getContext("2d");
    for (const [st, img] of pics) { const [[a, b], [c, d]] = st.p; ctx.drawImage(img, (a - bx) * sc, (b - by) * sc, (c - a) * sc, (d - b) * sc); }
    const T = new DOMMatrix([sc / ku, 0, 0, sc / ku, -(R.left / ku + bx) * sc, -(R.top / ku + by) * sc]);
    // the strokes drawn for a moment beside the selection layer (same styles), painted, and taken off before the screen shows them
    const g = s("g", { class: "ink-own" }, ...items.filter(st => !st.k).map(st => strokeP(st, false)));
    if (light) for (const e of g.querySelectorAll("[data-tool=hl]")) e.style.mixBlendMode = "multiply";
    this.gSel.after(g);
    if (light) for (const e of [g, ...gs]) e.style.colorScheme = "light";
    try { for (const e of gs) paintSvg(ctx, e, T); paintSvg(ctx, g, T); }
    finally { g.remove(); if (light) for (const e of gs) e.style.colorScheme = ""; }
    const blob = await new Promise(res => cv.toBlob(b => res(b), "image/png"));
    if (blob) blob.units = [w, hh];   // its size on the sheet
    return blob;
  }
  /** Save as picture: the selection as a PNG, to the share sheet on a phone or a tablet, else to the downloads. */
  async selSave() {
    const items = this.selItems(), gs = items.filter(st => st.k === "ag").map(st => this.agG(st.id)).filter(Boolean);
    const [b, sh] = await Promise.all([this.inkPng(items.filter(st => st.k !== "ag"), gs, true), import("../ui/share.js")]).catch(() => []);
    if (!b) { this.say("That picture couldn't be made"); return; }
    const d = new Date(), z = n => String(n).padStart(2, "0");
    const name = `${tr("Selection")} ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.png`;
    const file = new File([b], name, { type: "image/png" }), did = await sh.shareFile(file);
    if (did === "late") this.picReady(async () => { const again = await sh.shareFile(file); if (!again || again === "late") sh.download(b, name, 60e3); });
    else if (!did) sh.download(b, name, 60e3);
  }
  /** The picture took so long to draw that the phone wants a new tap before it opens its share sheet: a Save button for that tap,
   *  in place of the selection's menu (the two would lie on each other on a phone). */
  picReady(save) {
    this.unselect(); this.tapOff();
    const at = this.viewMid(), H = this.H || 1, pc = n => Math.round(n * 1e4) / 100 + "%", b2 = (label, fn) => button(label, () => { this.tapOff(); fn(); }, { kind: "quiet", size: "s" });
    const m = this.tapM = h("div", { class: "ink-selm ink-tapm", role: "group", "aria-label": "Your picture is ready" }, h("span", { role: "status" }, "Your picture is ready"), b2("Save", save), b2("Done", () => {}));
    this.penTaps(m); this.c.append(m);
    const cw = this.c.clientWidth || 1, mw = m.offsetWidth * W / cw;
    Object.assign(m.style, { left: pc(Math.max(0, Math.min(at[0] - mw / 2, W - mw)) / W), top: pc(at[1] / H) });
  }
  /** Paste Image: what was copied, flattened into one picture at at (as the paper shows it now, on a clear background). */
  async pastePic(at) {
    if (!CLIP || !this.th) return false;
    const b = await this.inkPng(CLIP).catch(() => null);
    if (!b) { this.say("That picture couldn't be made"); return false; }
    return (await this.insertPics([new File([b], "ink.png", { type: "image/png" })], at, b.units)).length > 0;
  }
  /** The middle of what shows of the sheet, in sheet units. */
  viewMid() {
    const sc = this.mode === "focus" && (this.sc || this.c.closest(".ink-focus-s")), R = (sc || this.c).getBoundingClientRect(), C = this.rect();
    const x = Math.max(C.left, Math.min(C.right, R.left + R.width / 2)), y = Math.max(C.top, Math.min(C.bottom, R.top + R.height / 3));
    return this.pt({ clientX: x, clientY: y, pointerType: "mouse" });
  }
  /** Pictures put on the sheet (Photo, a paste, a drop): each one movable and resizable, the first centred on at, the rest under
   *  it; selected once they land, as one undo step. */
  async insertPics(files, at, units) {
    files = [...(files || [])].filter(f => f && /^image\//.test(f.type || ""));
    if (!files.length || !this.th) return [];
    const c = at || this.lastTap || this.viewMid(), items = [], kept = [];
    for (const f of files) {
      const r = await putPic(f); if (!r) continue;
      kept.push(r.kept);
      const it = (units && !items.length ? picItem(r.src, units[0], units[1], c[0], c[1], false) : picItem(r.src, r.w, r.h, c[0], c[1])), last = items.at(-1);
      if (last) { const dy = last.p[1][1] + 16 - it.p[0][1]; it.p = it.p.map(q => [q[0], q[1] + dy, 0]); }
      items.push(it);
    }
    if (!items.length) { this.say("That picture couldn't be read"); return []; }
    const ids = K.addStrokes(this.th, this.sid, items, this.meta());
    this.sel = null; this.select(ids, null);
    Promise.all(kept).then(k => k.every(Boolean) || this.say("This picture is kept only until the page closes: send it before then"));
    return ids;
  }
  /** Photo: the device's picker (the camera or the photo library on an iPad). */
  pickPhoto(at) {
    const inp = h("input", { type: "file", accept: "image/*", multiple: "", hidden: "" });
    inp.addEventListener("change", () => { this.insertPics(inp.files, at); inp.remove(); }, { once: true });
    document.body.append(inp); inp.click();
    setTimeout(() => inp.remove(), 120e3);
  }
  /** A tap with the lasso on empty paper: Paste, Paste Image and Photo, at that spot; long (a press held still), Paste and Paste
   *  Image, as in the person's note app. */
  tapMenu(at, long) {
    this.tapOff();
    const H = this.H || 1, pc = n => Math.round(n * 1e4) / 100 + "%";
    const b2 = (label, fn, ic) => button(label, () => { this.tapOff(); fn(); }, { kind: "quiet", size: "s", icon: ic });
    this.tapM = h("div", { class: "ink-selm ink-tapm", role: "toolbar", "aria-label": "Put here", "data-long": long ? "" : null },
      b2("Paste", () => this.pasteAt(at, false)), b2("Paste Image", () => this.pasteAt(at, true)),
      long ? null : b2("Photo", () => this.pickPhoto(at), "image"), long ? null : b2("Done", () => {}));
    this.c.append(this.tapM);
    const cw = this.c.clientWidth || 1, mw = this.tapM.offsetWidth * W / cw, mh = this.tapM.offsetHeight * W / cw;
    Object.assign(this.tapM.style, { left: pc(Math.max(0, Math.min(at[0] - mw / 2, W - mw)) / W), top: pc(Math.max(0, at[1] - mh - 12) / H) });
  }
  /** Paste or Paste Image from a menu, at at: a picture on the device's clipboard (a screenshot, a photo copied elsewhere) lands as a
   *  picture either way; else what was copied here comes back as ink (Paste, selected to move) or as one flat picture (Paste Image). */
  async pasteAt(at, asPic) {
    let f = null;
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const its = await Promise.race([navigator.clipboard.read(), new Promise((ok, no) => setTimeout(no, 8000))]);
        let ours = false;
        for (const it of its) {
          const ty = it.types.find(x => /^image\//.test(x));
          if (ty && !f) f = new File([await it.getType(ty)], "pasted." + ty.split("/")[1], { type: ty });
          if (CLIP && it.types.includes("text/plain") && (await (await it.getType("text/plain")).text()) === tr(CLIP_SAY)) ours = true;
        }
        if (ours) f = null;
      }
    } catch (e) {}   // not allowed, or nothing there: what was copied here
    if (f) return this.insertPics([f], at);
    if (!CLIP) { this.say("Nothing to paste"); return; }
    return asPic ? this.pastePic(at) : this.paste(at);
  }
  /** A press held still on empty paper for half a second opens Paste / Paste Image there (the Pencil, a finger on the Write page,
   *  or a mouse). A palm (a touch while the Pencil writes or just wrote) doesn't. */
  longPress(e) {
    if (e.pointerType === "touch" && this.lp && this.lp.type === "pen") return;   // a palm landing beside the Pencil
    this.lpOff();
    if (!e.isPrimary || !this.th || (e.pointerType === "touch" && (this.mode !== "focus" || this.cur || Date.now() - Math.max(this.penAt || 0, this.penNear || 0) < 1500))) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest && e.target.closest("a, button, .rc-im, input, .ink-emb")) return;
    const at = this.pt(e), lp = this.lp = { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, at: e.timeStamp };
    lp.t = setTimeout(() => {
      if (this.lp !== lp) return; this.lp = null;
      if (this.drag || this.pinch || (this.touches && this.touches.size > 1) || (this.palms && this.palms.has(lp.id)) || !this.emptyAt(at)) return;
      // its own dot stays until the lift: a pen that rested, then writes on, keeps its stroke and the menu goes (move); lifted still, the dot goes (up)
      if (this.cur && this.pid === lp.id) { if (!this.cur.erase && this.cur.p.length > 1) { const b = bbox(this.cur.p); if (b.w + b.h > 6) return; } lp.ripe = true; this.lp = lp; }
      else if (this.cur) return;   // something else is writing
      this.press = null; this.tap = false;
      this.tapMenu(at, true);
    }, HOLD_MS);
  }
  lpOff() { if (this.lp) { clearTimeout(this.lp.t); this.lp = null; } }
  /** Nothing of the person's or an agent's under (x, y): no stroke, picture, mark or selection. */
  emptyAt([x, y]) {
    if (this.picAt(x, y) || K.ownStrokes(this.th, this.sid).some(st => nearStroke(st, x, y, 10))) return false;
    const b = this.sel && this.sel.box; if (b && x > b.x - 14 && x < b.x + b.w + 14 && y > b.y - 14 && y < b.y + b.h + 14) return false;
    for (const g of this.gLayers.querySelectorAll(".ink-layer:not([data-hidden]) > g.ink-ag[data-id]:not([data-erased])")) if (agHit(g, x, y, 8)) return false;
    return true;
  }
  tapOff() { if (this.tapM) { this.tapM.remove(); this.tapM = null; } }
  /** A short word on the sheet, where the menus show, for a few seconds (a picture that couldn't be read). */
  say(t) {
    this.tapOff();
    const at = this.viewMid(), H = this.H || 1, pc = n => Math.round(n * 1e4) / 100 + "%", m = this.tapM = h("div", { class: "ink-selm ink-tapm", role: "status" }, h("span", {}, t));
    this.c.append(m); Object.assign(m.style, { left: pc(Math.max(0, at[0] - W / 4) / W), top: pc(at[1] / H) });
    setTimeout(() => { if (this.tapM === m) this.tapOff(); }, 4000);
  }
  /** The person's pictures, under the ink (paper to write on, as an agent's page picture is): one <img> each, kept from paint to
   *  paint; an edited picture (a new id) keeps the element that showed the same file. */
  paintPics(pics, hidden) {
    if (!pics.length && !this.picWrap) return;
    if (!this.picWrap) { this.picWrap = h("div", { class: "ink-pics" }); this.svg.before(this.picWrap); }
    this.picWrap.toggleAttribute("data-hidden", hidden);
    const had = this.picEls || new Map(), ids = new Set(pics.map(p => p.id)), spare = [...had].filter(([id]) => !ids.has(id)).map(x => x[1]), next = new Map();
    const H = this.H || 1, pc = n => Math.round(n * 1e4) / 100 + "%";
    let prev = null;
    for (const st of pics) {
      const u = picUrl(st, () => this.paint()) || "";
      let el = had.get(st.id);
      if (!el) { const i = spare.findIndex(e => e.dataset.u === u); if (i >= 0) el = spare.splice(i, 1)[0]; }
      if (!el) el = h("img", { class: "ink-pic-i", alt: "", draggable: "false", decoding: "async" });
      if (el.dataset.u !== u) { el.dataset.u = u; if (u) el.src = u; else el.removeAttribute("src"); }
      const [[x0, y0], [x1, y1]] = st.p;
      Object.assign(el.style, { left: pc(x0 / W), top: pc(y0 / H), width: pc((x1 - x0) / W), height: pc((y1 - y0) / H) });
      el.toggleAttribute("data-sel", !!this.sel && this.sel.ids.has(st.id));
      if (prev ? prev.nextSibling !== el : this.picWrap.firstChild !== el) prev ? prev.after(el) : this.picWrap.prepend(el);   // in the sheet's order: the last put in is on top
      prev = el; next.set(st.id, el);
    }
    for (const el of spare) el.remove();
    this.picEls = next;
  }
  /** Pictures and live blocks an agent placed on the sheet (`image`, `embed` marks): HTML over the ink, at the mark's place in
   *  sheet units, so they scroll and zoom with the paper. Each is built once and kept; an erased or hidden one goes. */
  paintEmbeds() {
    const want = new Map();
    // only layers marked as holding one are searched: the search over every mark ran on each repaint of a full sheet
    for (const L of this.gLayers.querySelectorAll(":scope > .ink-layer[data-emb]:not([data-hidden])")) for (const g of L.children) if (g._emb && g._emb.post && !g.hasAttribute("data-erased")) want.set(g.dataset.id, [g._emb, g._v || g._m]);
    if (!want.size && !this.embs) return;
    const had = this.embs || new Map(); this.embs = new Map();
    if (want.size && !this.embWrap) { this.embWrap = h("div", { class: "ink-embs" }); this.svg.before(this.embWrap); }   // under the ink: a page picture is paper to write on (the person, 12031444625c)
    const H = this.H || 1, pc = n => Math.round(n * 1e4) / 100 + "%";
    for (const [id, [e, m]] of want) {
      let el = had.get(id);
      if (!el) { el = h("div", { class: "ink-emb", "data-k": e.kind }); fillEmbed(el, e); this.embWrap.append(el); }
      const [k, tx, ty] = m || [1, 0, 0];   // moved or resized by the person: a real width, so a plot draws itself at its new size
      Object.assign(el.style, { left: pc((e.box.x * k + tx) / W), top: pc((e.box.y * k + ty) / H), width: pc(e.box.w * k / W), minHeight: e.kind === "image" ? "" : pc(e.box.h * k / H) });
      this.embs.set(id, el); had.delete(id);
    }
    for (const el of had.values()) el.remove();
  }
  /** The person's strokes, one path each, kept from paint to paint: only what changed touches the page. */
  paintOwn(own) {
    // The person's strokes as a few long paths, each holding up to 40 strokes of one pen (colour, highlighter, sent or not), not one
    // element a stroke: a new stroke extends the last path's shape, and the page's :has() rules never see an element come or go (see
    // svgLive). A path is rebuilt only when the strokes in it change; erased strokes and the selection are left out of them.
    this.ownAll = own;
    const hide = new Set([...(this.erasing || []), ...(this.sel ? this.sel.ids : [])]);
    const CH = 40, chunks = (this.chunks ||= new Map()), want = new Map(), counts = new Map();
    for (const st of own) {
      const g = (st.t === "hl" ? "hl" : "pen") + "|" + (st.c || "ink") + "|" + (st.pending ? 1 : 0), i = counts.get(g) || 0; counts.set(g, i + 1);
      const key = g + "|" + Math.floor(i / CH);
      let w = want.get(key); if (!w) want.set(key, w = { g, sts: [], sig: "" });
      if (!hide.has(st.id)) { w.sts.push(st); w.sig += strokeKey(st) + ";"; }
    }
    for (const [key, w] of want) {
      let c = chunks.get(key);
      if (!c) {
        const [t, col, pend] = w.g.split("|");
        c = { el: s("path", { class: "ink-s", "data-tool": t === "hl" ? "hl" : null, "data-pending": pend === "1" ? "" : null, style: K.inkStyle({ t, c: col }) }), sig: null };
        chunks.set(key, c); this.gOwn.append(c.el);
      }
      if (c.sig !== w.sig) { c.el.setAttribute("d", w.sts.map(outlineOf).join(" ")); c.sig = w.sig; }
    }
    for (const [key, c] of chunks) if (!want.has(key)) { c.el.remove(); chunks.delete(key); }
  }
  /** A scribble over ink: the strokes it covers (and an agent's notes under it) are erased, as one undo step. True when it was one.
   *  It must sweep back and forth across its own width at least 6 times (5 turns), each sweep at least half of that width, and lie
   *  over ink. Turns are found with some give (12% of the width), so the Pencil's jitter doesn't split a sweep. The old rule (any
   *  turn after 30% of the width) took 112 of the person's 734 strokes for scribbles, so writing over ink erased it (121221141593),
   *  and missed real scribbles, whose jitter reset every sweep. Under the new rule, none of the 734 counts and a jittery scribble does,
   *  over a wide word or a single tall letter. */
  scratch(st) {
    const p = st.p; if (p.length < 12) return false;
    const b = bbox(p); if (Math.max(b.w, b.h) < 14) return false;
    // the sweeps run the way the pen travels most: side to side over any shape (a tall 2 too); up and down only when the scribble is
    // taller than wide, since up-and-down sweeps moving along a line are how a cursive m or w is written
    let tx = 0, ty = 0; for (let i = 1; i < p.length; i++) { tx += Math.abs(p[i][0] - p[i - 1][0]); ty += Math.abs(p[i][1] - p[i - 1][1]); }
    const ax = tx >= ty ? 0 : 1; if (ax && b.w > b.h) return false;
    const ext = ax ? b.h : b.w; if (ext < 10) return false;
    const give = Math.max(2, ext * .12), turns = [p[0][ax]];
    let far = p[0][ax], dir = 0;
    for (let i = 1; i < p.length; i++) {
      const v = p[i][ax];
      if (dir >= 0 && v > far) { far = v; dir ||= 1; } else if (dir <= 0 && v < far) { far = v; dir ||= -1; }
      if (dir === 1 && v < far - give) { turns.push(far); far = v; dir = -1; } else if (dir === -1 && v > far + give) { turns.push(far); far = v; dir = 1; }
    }
    turns.push(far);
    let long = 0; for (let i = 1; i < turns.length; i++) if (Math.abs(turns[i] - turns[i - 1]) >= ext * .5) long++;
    if (long < 6) return false;
    const pad = 4, inside = q => q[0] > b.x - pad && q[0] < b.x + b.w + pad && q[1] > b.y - pad && q[1] < b.y + b.h + pad;
    const own = K.ownStrokes(this.th, this.sid).filter(o => o.p.length && o.p.filter(inside).length >= o.p.length * .6);
    const ag = [...this.gLayers.querySelectorAll(".ink-layer:not([data-hidden]) > g.ink-ag[data-id]:not([data-erased])")].filter(g => {
      const n = g._nb, [k, tx, ty] = g._m || [1, 0, 0], cx = (n ? n.x + n.w / 2 : 0) * k + tx, cy = (n ? n.y + n.h / 2 : 0) * k + ty;
      return n && cx > b.x - pad && cx < b.x + b.w + pad && cy > b.y - pad && cy < b.y + b.h + pad;   // where it shows: it may have been moved
    });
    if (!own.length && !ag.length) return false;   // a zigzag over nothing is just ink
    K.eraseStrokes(this.th, this.sid, [...own.map(o => o.id), ...ag.map(g => g.dataset.id)]);
    return true;
  }
  /** Repaint the person's strokes on the next frame (the eraser rubbing, the selection changing). */
  ownSoon() { this.ownRaf ||= requestAnimationFrame(() => { this.ownRaf = 0; if (this.ownAll) this.paintOwn(this.ownAll); }); }
  /** Start the write-on of layers that are fresh, once the sheet is on screen. */
  play() {
    for (const c of this.lg.values()) if (c.pend) {
      c.pend = false; K.markPlayed(c.post);
      for (const g of c.g.children) if (!g.hasAttribute("data-drawn")) g.setAttribute("data-new", "");
    }
  }
  /** A reply still being written: its marks on this sheet so far, in that agent's pen (live.js). Each mark writes itself on as it
   *  arrives; marks = null takes the draft away (its post has landed, or the run stopped). */
  setDraft(who, marks) {
    const all = (this.drafts ||= new Map());
    let d = all.get(who);
    if (!marks || !marks.length) { if (d) { d.g.remove(); all.delete(who); this.shownBy?.delete(who); const G = this.glide, l = this.newLeft || [], on = l.filter(m => m.by !== who); for (const g of [G, this.slid]) if (g) g.ms = g.ms.filter(m => m.by !== who); if (on.length < l.length) this.newInk(on, ...this.togo(), !!G); } return; }
    if (!this.gDraft) { this.gDraft = s("g", { class: "ink-draft" }); this.gLayers.after(this.gDraft); }
    const key = JSON.stringify(marks);
    if (d && d.key === key) { d.at = Date.now(); return; }
    // laid out as its post will be (the same seeds, clear of the same notes and ink), so nothing moves when the post lands; only
    // the marks that are new since the last read write themselves on
    const L = this.laid || { notes: [], ink: [], own: [] }, had = d ? d.n : 0;
    // an answer still being written keeps clear of all the ink on the sheet now
    L.ink = this.th ? inkOf(K.ownStrokes(this.th, this.sid), K.ownPics(this.th, this.sid), new Map()) : L.ink;
    const g = s("g", { class: "ink-layer", "data-who": who });
    const others = [...all].filter(([w]) => w !== who).flatMap(([, x]) => x.notes || []), notes = [...L.notes, ...others], n0 = notes.length;
    layLayer(g, { who, post: "draft", marks }, { own: L.own.slice(), ink: L.ink.slice(), notes, find: w => this.find(w), H: Math.max(this.H, ...marks.flatMap(m => (m.pts || []).map(p => p[1] < FAR ? p[1] : 0))), pen: K.agentPen(this.th, who), z: this.z || 1, skip: had, idOf: () => null });   // marks below the paper drawn where written, not pulled up (paint gives them paper when the post lands)
    let added = null;
    [...g.children].forEach((e, i) => { if (i >= had) { e.setAttribute("data-new", ""); added = e; } });
    if (d) d.g.replaceWith(g); else this.gDraft.append(g);
    all.set(who, { g, key, n: marks.length, at: Date.now(), notes: notes.slice(n0) });
    K.streamedSet(who, this.th, this.sid, marks.length);
    if (added) { (this.fresh ||= []).push(added); this.reveal(); }
  }
  /** On the whiteboard: new agent ink below or beside what shows slides into view (unless the person is writing). asked = they
   *  opened this answer from its card. */
  reveal(asked) {
    const gs = (this.fresh || []).filter(g => g.isConnected), sc = this.sc; this.fresh = [];
    if (!sc || !gs.length) return;
    const v = sc.getBoundingClientRect(), c = this.c.getBoundingClientRect(), k = c.width / W, ms = [], posts = new Set();
    for (const g of gs) {
      const L = g.closest(".ink-layer"), by = L?.dataset.post || L?.dataset.who, whole = g === L; if (whole) posts.add(by);
      for (const e of whole ? L.children : [g]) {
        const b = e.getBoundingClientRect(), m = { x: (b.left - c.left) / k, y: (b.top - c.top) / k, w: b.width / k, h: b.height / k, by };   // on the sheet, so a zoom or a slide later doesn't lose it
        if ((b.width || b.height) && (asked || !whole || !(this.shownBy?.get(by) || []).some(o => Math.hypot(o.x - m.x, o.y - m.y) < 24))) ms.push(m);
      }
    }
    const G = this.glide, S = this.slid, just = S && performance.now() - S.t < 1500 ? S.ms : [], old = m => m.t && performance.now() - m.t > 1500;   // a slide that has only just ended showed its ink for a blink
    const all = [...new Set([...(G ? G.ms : this.newLeft || []), ...just])].filter(m => !posts.has(m.by) && !old(m)).concat(ms), to = this.wayTo(ms);   // what the button still holds, or a slide is on its way to, stays with it
    // Under a hand that writes or moves the board nothing slides; the button is offered once the hand is off (until 30 Dec such an
    // answer got neither, and its marks off the screen went unsaid)
    if (this.handOn()) { for (const m of all) if (!inkShown(this.onView(m), v)) m.t = 0; if (G) G.ms = all; this.newLeft = all; clearTimeout(this.newInkT); this.sawUnder(); this.afterHand(); return; }
    // Far away (more than about a screen): the board stays where the person is, and a small button offers the way there. Scrolled
    // there by itself, the view lurched across the sheet in the middle of a tap (the person, 1205154232b3: "clicking somewhere makes
    // it jump elsewhere"; on ZX1 the answers sit 4,000 units to the right of where they write).
    if (to && asked && ms.every(m => !inkSeen(this.onView(m), v))) { this.toInk(all); return; }
    const go = to && (to.dx || to.dy) && Math.abs(to.dy) <= v.height * .75 && Math.abs(to.dx) <= v.width * .75 && !this.loses(gs, v, to.dx, to.dy, asked);
    if (G) G.ms = all;
    this.newInk(all, ...(go ? this.slideRoom(to.dx, to.dy) : this.togo()), go || !!G);
    if (go) this.glideBy(to.dx, to.dy, all);
  }
  /** A hand is writing, drawing, carrying a selection, or moving the board. */
  handOn() { return !!(this.penBusy() || this.cur || this.drag || this.grabbed || this.zl || this.pan1 || this.pinch); }
  /** Fingers that have all said nothing for 4 s (held still, or their lift was lost) hold the board no more; the next move takes hold anew. */
  restHands() { const now = Date.now(); if ((this.pan1 || this.pinch) && ![...(this.touches || new Map()).keys()].some(id => !this.palms.has(id) && now - (this.tSeen.get(id) || 0) < 4000)) this.endPinch(); }
  afterHand() {
    clearTimeout(this.handT);
    this.handT = setTimeout(() => {
      this.handT = 0; if (!this.sc || this.ac.signal.aborted) return;
      this.sawUnder(); this.restHands(); if (this.handOn()) this.afterHand(); else this.newInk(this.newLeft || [], ...this.togo(), !!this.glide);
    }, 200);
  }
  /** Marks that stood on the screen for over half a second while the hand was on count as seen: the button doesn't lead back to them. */
  sawUnder() {
    const v = this.sc.getBoundingClientRect();
    this.newLeft = (this.newLeft || []).filter(m => { m.on = inkShown(this.onView(m), v) ? (m.on || 0) + 1 : 0; if (m.on > 3) this.noteSeen(m); return m.on <= 3; });
  }
  /** As much of a slide by dx, dy as the paper laid so far allows. */
  slideRoom(dx, dy) { const sc = this.sc, to = (at, d, end) => Math.max(0, Math.min(end, at + d)) - at; return [to(sc.scrollLeft, dx, sc.scrollWidth - sc.clientWidth), to(sc.scrollTop, dy, sc.scrollHeight - sc.clientHeight)]; }
  /** A box on the sheet as it stands on the screen now, or after a slide by dx, dy. */
  onView(m, dx = 0, dy = 0) { const c = this.c.getBoundingClientRect(), k = c.width / W, left = c.left + m.x * k - dx, top = c.top + m.y * k - dy; return { left, top, right: left + m.w * k, bottom: top + m.h * k }; }
  /** The slide that brings the nearest of these marks that don't show into view, with those beside it that fit on the screen too:
   *  {dx, dy, m: that mark}, or null when all of them show. dx = dy = 0: it is taller than the screen and its top is here already. */
  wayTo(ms) {
    const v = this.sc.getBoundingClientRect(), low = v.bottom - dockPad(v), third = v.top + v.height / 3;
    const fits = r => r.right - r.left <= v.width - 24 && r.bottom - r.top <= low - v.top - 8;
    const way = r => [r.right > v.right ? Math.min(r.right - v.right + 24, Math.max(0, r.left - v.left - 24)) : r.left < v.left ? r.left - v.left - 24 : 0,
      r.bottom > low ? (r.top < v.top + 8 || (r.top < third && !fits(r)) ? Math.min(0, r.top - v.top - 8) : r.top < third ? r.bottom - low : Math.min(r.bottom - low, r.top - third)) : r.top < v.top + 8 ? r.top - third : 0];
    const at = ms.map(m => ({ m, r: this.onView(m) })).filter(o => !inkShown(o.r, v)).map(o => ({ ...o, d: Math.hypot(...way(o.r)) })).sort((a, b) => a.d - b.d);
    if (!at.length) return null;
    let r = at[0].r;   // the top of the new ink a third of the way down, unless all of it fits under what was in view
    for (const o of at) { const u = { left: Math.min(r.left, o.r.left), right: Math.max(r.right, o.r.right), top: Math.min(r.top, o.r.top), bottom: Math.max(r.bottom, o.r.bottom) }; if (fits(u)) r = u; }
    const [dx, dy] = way(r); return { dx, dy, m: at[0].m };
  }
  /** Would a slide by dx, dy take away what the person is looking at? This answer's marks on the screen stay on it (30 Dec: a tick in the
   *  next column slid the first slip and its red note away), and so does the person's own work: most of it when the slide goes
   *  sideways, the lines nearest the new ink when it goes down. While an answer is written the board follows it down, so only its marks
   *  beside the person's lines hold the board then. */
  loses(gs, v, dx, dy, asked) {
    const p = this.c.getBoundingClientRect(), z = p.width / W, beside = r => (this.allInk || []).some(({ b }) => { const x = p.left + b.x * z, y = p.top + b.y * z; return r.top < y + b.h * z && r.bottom > y && r.left < x + (b.w + 160) * z && r.right > x - 160 * z; });
    for (const L of new Set(gs.map(g => g.closest(".ink-layer")))) for (const g of L?.children || []) { const b = g.getBoundingClientRect(), a = inkSeen(b, v); if (a && inkSeen(b, v, dx, dy) < a * .9 && (L.dataset.post || beside(b))) return true; }
    const side = Math.abs(dx) > v.width * .1;   // less than that is a nudge
    if (asked || this.gOwn.hasAttribute("data-hidden") || (!side && Math.abs(dy) < v.height * .4)) return false;   // a short slide up or down is like turning to the next line
    const c = this.c.getBoundingClientRect(), k = c.width / W, inV = (x, y) => x > v.left && x < v.right && y > v.top && y < v.bottom; let was = 0, still = 0;
    for (const { b } of this.allInk || []) { const x = c.left + (b.x + b.w / 2) * k, y = c.top + (b.y + b.h / 2) * k; if (inV(x, y)) { was++; if (inV(x - dx, y - dy)) still++; } }
    return still < was * (side ? .75 : .25);
  }
  /** Slide the Write page's scroller by (dx, dy), frame by frame. A hand on the board stops it where it is (the listeners in open(),
   *  and the checks below for a pinch, a pan, the Pencil or a zoom), so the paper is still under the fingers when they take hold.
   *  A native smooth scroll (behavior: "smooth") kept running under a pinch that began during it: the paper slid 12-21 px from
   *  under the fingers (drive_ink_zoomjump). tap = they asked for it: a Pencil held over the glass after its tap doesn't stop it. ms = the new
   *  ink it is for: only at its end does what shows count as seen, and stopped on the way it leaves the button for the rest. at = the mark a tap goes to. Paper laid above the view mid-glide (roam(), lay()) moves the start with it. */
  glideBy(dx, dy, ms, tap, at) {
    const sc = this.sc; this.halt(true); if (!sc || (!dx && !dy)) return;
    const end = l => { this.slid = { ms: l, t: performance.now() }; if (at) this.noteSeen(at); this.newInk(l.filter(m => m !== at)); };   // the paper may have grown on the way
    const held = () => this.pinch || this.pan1 || this.zl || (tap ? this.cur : this.penBusy());
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { if (held()) { this.newInk(ms); return; } sc.scrollBy(dx, dy); end(ms); return; }
    let x0 = sc.scrollLeft, y0 = sc.scrollTop; const t0 = performance.now(), T = Math.min(480, 220 + Math.hypot(dx, dy) * .5);
    const G = this.glide = { x: x0, y: y0, raf: 0, ms, tap, at, togo: () => this.slideRoom(x0 + dx - sc.scrollLeft, y0 + dy - sc.scrollTop) };
    const step = now => {
      if (this.glide !== G) return;
      if (held()) { this.halt(); return; }
      x0 += sc.scrollLeft - G.x; y0 += sc.scrollTop - G.y;   // whatever moved it since the last frame (new paper above) carries the start along
      const k = Math.min(1, (now - t0) / T), e = 1 - (1 - k) ** 3;
      sc.scrollLeft = x0 + dx * e; sc.scrollTop = y0 + dy * e; G.x = sc.scrollLeft; G.y = sc.scrollTop;   // read back: rounded, or held at the edge
      if (k < 1) G.raf = requestAnimationFrame(step); else { this.glide = null; end(G.ms); }
    };
    G.raf = requestAnimationFrame(step);
  }
  halt(quiet) { const G = this.glide; if (!G) return; cancelAnimationFrame(G.raf); this.glide = null; if (!quiet) this.newInk(G.ms); }
  /** What is left of the slide under way. */
  togo() { return this.glide ? this.glide.togo() : [0, 0]; }
  /** "New ink" with an arrow toward it, on the Write page, for those of these marks that don't show once a slide by dx, dy is done:
   *  a tap goes to the nearest. Gone once all of them were shown, or as newLate() says. */
  newInk(ms, dx = 0, dy = 0, going) {
    const page = this.sc && this.sc.closest(".ink-focus"); if (!page) return;
    const v = this.sc.getBoundingClientRect(), left = this.newLeft = ms.filter(m => !inkShown(this.onView(m, dx, dy), v));
    for (const m of left) { m.t = 0; m.since ||= performance.now(); }
    if (!going) for (const m of ms) if (!left.includes(m)) this.noteSeen(m); else if (!m.half && inkShown(this.onView(m), v, .5)) { m.half = true; this.noteSeen({ by: m.by }); }   // half of it shows: its answer was seen, and the button leads to the rest for 30 s
    let b = page.querySelector(".ink-newink"); clearTimeout(this.newInkT);
    if (!left.length) { if (b) b.remove(); return; }
    if (!b) {
      b = h("button", { type: "button", class: "ink-newink" }); page.append(b); const free = () => setTimeout(() => b.removeAttribute("data-held"), 350);   // a tap's click comes a moment after the finger is up
      b.onpointerdown = e => { b.setAttribute("data-held", ""); b.palm = e.pointerType === "touch" && this.penBusy(); }; b.onpointerup = b.onpointercancel = b.onpointerleave = free;
    }
    const past = (a, b, lo, hi) => { const c = (a + b) / 2; return c - Math.max(lo, Math.min(hi, c)) || Math.max(0, b - hi) || Math.min(0, a - lo); };   // how far off its middle is, or what sticks out
    const [x, y] = left.map(m => this.onView(m, dx, dy)).map(r => [past(r.left, r.right, v.left, v.right), past(r.top, r.bottom, v.top, v.bottom - dockPad(v))]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];
    b.textContent = tr("New ink") + " " + (Math.abs(y) >= Math.abs(x) ? (y >= 0 ? "↓" : "↑") : (x > 0 ? "→" : "←"));
    b.onclick = e => { if (!b.palm || !e.detail) this.toInk(this.newLeft); };   // the side of the hand, as the pen lifts, is no tap
    if (this.reply) this.reply.lift(true);
    this.newInkT = setTimeout(() => this.newLate(), Math.max(1000, Math.min(30000, ...left.map(m => this.newFor(m)))));
  }
  /** How long the button still leads to this mark: 30 s from when it came, or from when the person last saw another mark of its answer.
   *  An answer they have seen nothing of keeps the button (31 Dec: one landed wholly off the screen, the button left after 30 s, and
   *  the board looked as if nobody had answered). */
  newFor(m) { const t = Math.max(0, ...(this.shownBy?.get(m.by) || []).map(o => o.t)); return t ? 30000 - performance.now() + Math.max(t, m.since) : Infinity; }
  newLate() {
    if (!this.sc || this.ac.signal.aborted) return;
    if (this.handT || this.handOn()) { this.newInkT = setTimeout(() => this.newLate(), 1000); return; }
    const on = [...this.c.querySelectorAll(".ink-layer:not([data-hidden])")].filter(L => L.querySelector(":scope > :not([data-erased])")).flatMap(L => [L.dataset.post, L.dataset.who]);   // hidden or rubbed out since: nothing to lead to
    this.newInk((this.newLeft || []).filter(m => this.newFor(m) > 500 && on.includes(m.by)), ...this.togo(), !!this.glide);
  }
  /** The board moved, or was written on, with the button up: once it has stood still for 0.6 s and no hand is on it, what shows counts as seen. */
  lookSoon() {
    clearTimeout(this.lookT);
    this.lookT = setTimeout(() => { if (!this.sc || this.ac.signal.aborted || this.glide || this.handT) return; if (this.handOn()) this.lookSoon(); else this.newInk(this.newLeft || []); }, 600);
  }
  /** A mark was on the screen while its answer was written: the button doesn't offer it again when the post lands. */
  noteSeen(m) { m.t ||= performance.now(); const all = (this.shownBy ||= new Map()); if (!all.has(m.by)) all.set(m.by, []); all.get(m.by).push(m); }
  /** Go to the nearest of these marks that doesn't show; the button stays for the rest, and for that one where the paper ended short of it. */
  toInk(ms) {
    this.restHands();
    if (this.glide) ms = [...new Set([...this.glide.ms.filter(m => m !== this.glide.at), ...ms])];   // tapped while the last slide still ran
    const v = this.sc.getBoundingClientRect(), all = ms; let to, dy, x = 0, y = 0;
    for (;;) {
      to = this.wayTo(ms); if (!to) break;
      dy = to.dx || to.dy ? to.dy : Math.min(this.onView(to.m).bottom - v.bottom + dockPad(v), v.height * .75); [x, y] = this.slideRoom(to.dx, dy);
      if (Math.abs(x) >= 2 || Math.abs(y) >= 2) break;
      ms = ms.filter(m => m !== to.m);   // past where the paper may reach(): the button would lead nowhere
    }
    if (!to) { if (!this.glide) this.newInk([]); return; }   // a slide in its last frames ends by itself, and says then what is left
    if (this.glide) ms = all;   // the paper may still grow under that slide
    const there = Math.abs(x - to.dx) < 2 && Math.abs(y - dy) < 2;
    this.newInk(there ? ms.filter(m => m !== to.m) : ms, x, y, true); this.glideBy(to.dx, dy, ms, true, there ? to.m : null);
  }
  /** Play a layer again (its card was clicked). */
  replay(post) {
    for (const c of this.lg.values()) if (c.post === post) for (const g of c.g.children) { g.removeAttribute("data-new"); void g.getBoundingClientRect(); g.setAttribute("data-new", ""); }
  }

  // ---------- input ----------
  /** Where the sheet is on screen. On the Write page it is kept until a scroll, a zoom or a resize moves it: read at every press, it
   *  made the browser lay out the whole sheet again after each stroke (150 ms a press on a full sheet at an iPad's pace). */
  rect() {
    if (this.mode !== "focus") return this.c.getBoundingClientRect();
    if (!this.rc || this.zl) this.rc = this.c.getBoundingClientRect();
    return this.rc;
  }
  pt(e, r = this.rect()) {
    const k = W / r.width; let x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    // in a message a stroke stops at the sheet's edges (more paper is on the Write page)
    if (this.mode !== "focus" && this.box) { x = Math.max(this.box[0], Math.min(this.box[2], x)); y = Math.max(this.box[1], y); }
    return [x, y, e.pointerType === "pen" ? e.pressure : .5];
  }
  down(e) {
    if (!this.th) return;
    if (wbOwns(e)) return;   // the app's own pen layer has this one; its points come as one stroke through wbPencil.stroke
    lag(e, "down"); mark("down " + e.pointerType);
    // the Pencil on the paper (or any touch on the Write page) leaves a text field that still had the cursor: the strokes'
    // preventDefault kept it focused, and iOS then put its Paste menu on the next finger tap (the person, 121221141593)
    if ((e.pointerType === "pen" || this.mode === "focus") && !(e.target.closest && e.target.closest(".ink-emb, input, textarea, [contenteditable]"))) {
      const a = document.activeElement; if (a && a !== document.body && a.matches("input, textarea, select, [contenteditable], iframe")) a.blur();
    }
    K.handMoved();
    if (e.target.closest && e.target.closest(".ink-selm")) return;   // the selection's menu (or the lasso tap's) works as itself
    if (!this.cur) this.lastTap = this.pt(e);   // where Paste and Photo put things
    this.tapOff();
    this.longPress(e);
    // the Pencil, or a second finger (a pinch), while a finger carries the selection: it goes back where it was and the new hand wins
    if (this.drag && this.drag.touch && e.pointerId !== this.drag.id && (e.pointerType === "pen" || e.pointerType === "touch")) this.up({ pointerId: this.drag.id, pointerType: "touch" }, true);
    // a Pencil or mouse that carried it and never lifted (the lift was lost) lets go at the next press of the Pencil or the mouse
    if (this.drag && !this.drag.touch && e.pointerId !== this.drag.id && e.pointerType !== "touch") this.up({ pointerId: this.drag.id, pointerType: "pen" }, true);
    // a palm, or a finger landing while the Pencil writes or another finger is down, is not a hand carrying the selection
    const handy = e.pointerType !== "touch" || !(this.penBusy() || (this.touches && this.touches.size) || Math.min(e.width || 0, e.height || 0) > 110);
    if (this.sel && !this.cur && !this.drag && handy) {   // the lasso's selection: pressed inside it, it moves with the hand; anywhere else lets it go
      const p = this.pt(e), b = this.sel.box, pad = 14, hr = 26 * W / (this.rect().width || W);
      // its corner handle resizes it: the points scale from the top left corner, the lines keep their width
      if (Math.hypot(p[0] - b.x - b.w, p[1] - b.y - b.h) < hr && (e.pointerType !== "mouse" || e.button === 0)) {
        e.preventDefault(); e.stopPropagation();
        try { this.c.setPointerCapture(e.pointerId); } catch (err) {}
        const i = this.sel.ink;
        if (e.pointerType === "touch" && this.mode === "focus") this.touchDown(e);   // counted, so a second finger can still pinch
        this.drag = { id: e.pointerId, touch: e.pointerType === "touch", resize: true, x: p[0], y: p[1], o: [i[0], i[1]], span: Math.max(1, (i[2] - i[0]) + (i[3] - i[1])), f: 1 }; this.el.setAttribute("data-dragging", "");
        return;
      }
      if (p[0] > b.x - pad && p[0] < b.x + b.w + pad && p[1] > b.y - pad && p[1] < b.y + b.h + pad && (e.pointerType !== "mouse" || e.button === 0)) {
        e.preventDefault(); e.stopPropagation();
        try { this.c.setPointerCapture(e.pointerId); } catch (err) {}
        if (e.pointerType === "touch" && this.mode === "focus") this.touchDown(e);
        this.drag = { id: e.pointerId, touch: e.pointerType === "touch", x: p[0], y: p[1], dx: 0, dy: 0 }; this.el.setAttribute("data-dragging", "");
        return;
      }
      // a press outside lets the selection go and draws nothing; the Pencil is a pen again (the lasso is one-shot). With the lasso
      // left on, the next presses drew more loops instead of ink, and writing seemed frozen (the person, 1202131378b1, 18:13)
      if (e.pointerType !== "touch") { this.unselect(); e.preventDefault(); return; }
    }
    // The Pencil always writes: a stroke whose lift never arrived is finished here, and a palm that started one is dropped. Waiting
    // for that lift left the sheet deaf to the pen.
    // The same holds for a mouse (it has one button to press): a press while a stroke is open means its release was lost.
    if (this.cur && (e.pointerType === "pen" || (e.pointerType === "mouse" && this.curType === "mouse"))) {
      if (this.curType === e.pointerType) this.up({ pointerId: this.pid, pointerType: this.curType, clientX: -1e4, clientY: -1e4 }); else this.cancel();
    }
    if (e.isPrimary) this.tap = false;
    // where a press began, to tell a tap from a stroke; a palm resting while (or just after) the Pencil writes is not a tap
    if (this.mode === "msg") this.press = e.isPrimary && !this.cur && !(e.pointerType === "touch" && Date.now() - (this.penAt || 0) < 1500) ? { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 } : null;
    if (e.pointerType === "touch" && this.mode === "focus") this.touchDown(e);
    if (this.cur && (e.pointerType !== "touch" || this.curType !== "touch")) return;   // a palm or a second pointer while writing
    if (e.pointerType === "touch") {
      if (this.mode !== "focus") return;   // a finger scrolls, except on the Write page
      // two fingers (or any touch, once a Pencil writes) move the page; a finger that was drawing stops
      if (K.TOOL.pencil || this.touches.size > 1) { if (this.cur && this.curType === "touch") this.cancel(); this.pan = true; return; }
    } else if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest && e.target.closest("a, button, .rc-im, input, .ink-emb")) return;   // a picture or live block on the sheet works as itself
    if (e.pointerType === "pen") { if (!K.TOOL.pencil) K.setTool("pencil", true); else K.penciled(); }
    if (e.pointerType === "pen" && this.touches) { for (const id of this.touches.keys()) this.palms.add(id); this.endPinch(); }
    e.preventDefault();
    const at = this.pt(e), t = K.TOOL.t;
    try { this.c.setPointerCapture(e.pointerId); } catch (err) {}   // a pointer that already lifted can't be captured; the stroke still starts
    this.pid = e.pointerId; this.curType = e.pointerType;
    if (this.mode !== "focus") this.el.setAttribute("data-writing", "");   // on the Write page nothing shows it, and setting it restyled every shape on the sheet
    const bx = this.el.closest(".cm-msgs"); if (bx) bx.dispatchEvent(new Event("rc-hand"));   // writing up the chat lets go of its end (goSheet letGo)
    if (t === "eraser") { this.cur = { erase: true, gone: new Set() }; this.hover(e); this.erase(at); return; }
    this.unhover();
    this.cur = { id: K.sid(), t: t === "hl" ? "hl" : "pen", c: K.toolColour(t), w: K.toolWidth(t), p: [at], lasso: t === "lasso", box: t === "lasso" && K.TOOL.lasso === "box" };
    this.pred = null;
    const lp = this.livePath;
    lp.setAttribute("class", this.cur.lasso ? "ink-lasso" : "ink-s");
    if (this.cur.t === "hl") lp.setAttribute("data-tool", "hl"); else lp.removeAttribute("data-tool");
    if (this.cur.lasso) lp.removeAttribute("style"); else lp.setAttribute("style", K.inkStyle(this.cur));
    lp.setAttribute("d", "");
    this.hold(at, e.timeStamp);
  }
  move(e) {
    if (this.lp && e.pointerId === this.lp.id && Math.hypot(e.clientX - this.lp.x, e.clientY - this.lp.y) > 8) { if (this.lp.ripe) this.tapOff(); this.lpOff(); }   // it moved: not a long press
    if (this.drag && e.pointerId === this.drag.id) {
      const p = this.pt(e), d = this.drag; d.dx = p[0] - d.x; d.dy = p[1] - d.y;
      if (d.resize) d.f = Math.max(.1, Math.min(20, 1 + (d.dx + d.dy) / d.span));
      this.dragRaf ||= requestAnimationFrame(() => { this.dragRaf = 0; const g = this.drag; if (g) g.resize ? this.selScale(g.o, g.f) : this.selShift(g.dx, g.dy); });
      return;
    }
    // the eraser's ring shows where it will rub, under a Pencil held above the glass or a mouse; a pen shows no dot (the person,
    // 113021176091: "remove the little dot that follows the pencil tip")
    if (e.pointerType === "pen" && !e.buttons) this.penNear = Date.now();   // a Pencil hovering over the glass: the hand on it is a palm
    if (!this.cur && (e.pointerType === "pen" || e.pointerType === "mouse") && !e.buttons) { if (K.TOOL.t === "eraser" || !this.hoverEl.hasAttribute("display")) this.hover(e); if (e.pointerType === "pen") return; }
    if (this.touches && this.touches.has(e.pointerId)) { this.tSeen.set(e.pointerId, Date.now()); this.touchAt = Date.now(); }
    if (this.pan && this.touches && this.touches.has(e.pointerId)) {
      const was = this.touches.get(e.pointerId), sc = this.c.closest(".ink-focus-s");
      if (!this.mover(e)) { this.touches.set(e.pointerId, [e.clientX, e.clientY]); return; }   // a palm: the paper stays put
      const live = this.movers();
      // two fingers: the paper under the point between them stays under it as they move, spread (zoom in) or close (zoom out)
      const two = () => { const [a, b] = live.map(id => this.touches.get(id)); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
      const m0 = live.length === 2 ? two() : null;
      this.touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (!sc) return;
      // the scroller's place, read once a gesture: a layout read at every move, after roam() wrote the paper, cost a whole layout
      const g = this.pinch || this.pan1, r = (g && g.r) || sc.getBoundingClientRect();
      if (m0) {
        // measured from where the pinch began, so the small steps of each finger don't add up to drift; the point between the
        // fingers stays under them, so a pinch also pans. Fingers that land closer than 40 px only pan (their spread is too small
        // to measure a zoom by), and a pinch that closes that far stays a pinch: falling back to a scroll at half speed for those
        // frames slipped the paper (thread 12122052eedd)
        this.pan1 = null;
        if (!this.pinch) this.pinch = { z: this.liveZ(), d: m0[2] > 40 ? m0[2] : 0, E: this.elAt(m0[0] - r.left, m0[1] - r.top), r };
        let m1 = two(), P = this.pinch;
        // fingers that landed close and spread: the zoom is measured from here on, from where the paper shows now (no jump)
        if (!P.d && m1[2] > 40) P = this.pinch = { z: this.liveZ(), d: m1[2], E: this.elAt(m1[0] - r.left, m1[1] - r.top), r };
        this.liveSet(P.d ? P.z * m1[2] / P.d : P.z, P.E, m1[0] - r.left, m1[1] - r.top);
      } else {
        // one finger: the paper point it took hold of stays under it. Adding each small step to the scroll drifted, since the
        // scroll rounds every step (32 px over one slow pan: thread 12122052eedd)
        if (this.pinch || this.zl) { this.pinch = null; this.liveEnd(); }   // the other finger turned palm mid-pinch: what it zoomed stays
        if (!this.pan1 || this.pan1.id !== e.pointerId) this.pan1 = { id: e.pointerId, P: this.paperAt(was[0] - r.left, was[1] - r.top), r };
        const v = this.view, s = this.base / W, P = this.pan1.P, x = (P[0] - v[0]) * s - (e.clientX - r.left), y = (P[1] - v[1]) * s - (e.clientY - r.top);
        sc.scrollLeft = x; sc.scrollTop = y;
        // against an edge the paper stops, and turning back moves it at once: hold the point now under the finger
        if (Math.abs(sc.scrollLeft - x) > 1 || Math.abs(sc.scrollTop - y) > 1) this.pan1.P = this.paperAt(e.clientX - r.left, e.clientY - r.top);
      }
      return;
    }
    this.moved(e);
    if (e.pointerType === "pen" && e.buttons && !this.drag && (!this.cur || e.pointerId !== this.pid)) { this.ghost = (this.ghost || 0) + 1; if (this.ghost === 4) slog("pen-moving-no-stroke", { other: !!this.cur && e.pointerId !== this.pid }); } else this.ghost = 0;
    if (!this.cur || e.pointerId !== this.pid) return;
    lag(e, "move");
    K.handMoved();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], r = this.rect();
    for (const ev of evs.length ? evs : [e]) {
      const p = this.pt(ev, r);
      if (this.cur.erase) { this.erase(p); continue; }
      if (this.cur.box) { this.cur.p = boxPoly(this.cur.p[0], p); continue; }   // Boxed: a rectangle from where it began
      const q = this.cur.p.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) < .8) continue;
      this.cur.p.push(p);
      if (Math.hypot(p[0] - this.holdAt[0], p[1] - this.holdAt[1]) > 3) { const ts = ev.timeStamp || e.timeStamp; this.unsnap(ts); this.hold(p, ts); }
    }
    if (this.cur.erase) { this.hover(e); return; }   // the eraser's ring moves with it as it rubs (person, thread 11281131e5a7)
    // where the Pencil is about to be (Safari 18.2+, Chrome): drawn on the end of the live line for this frame only, never kept in
    // the stroke, so the ink keeps up with the tip instead of trailing it by a frame (projects/hive-board, thread 12122024586b)
    this.pred = null;
    if (e.pointerType === "pen" && !this.cur.box && !this.cur.lasso && e.getPredictedEvents) {
      let q = this.cur.p.at(-1); const out = [];
      for (const ev of e.getPredictedEvents().slice(0, 3)) { const p = this.pt(ev, r); if (Math.hypot(p[0] - q[0], p[1] - q[1]) < .8 || Math.hypot(p[0] - q[0], p[1] - q[1]) > 40) continue; out.push(p); q = p; }
      if (out.length) this.pred = out;
    }
    // the line under the pen is drawn once a frame, however many points arrive in it
    this.liveRaf ||= requestAnimationFrame(() => { this.liveRaf = 0; const c = this.cur; if (c && !c.erase) this.livePath.setAttribute("d", c.lasso ? polyD(c.p) : outline(this.pred ? { ...c, p: c.p.concat(this.pred) } : c)); });
  }
  hover(e) {
    if (!this.th || K.TOOL.t !== "eraser") { this.unhover(); return; }
    const [x, y] = this.pt(e), t = K.TOOL.t;
    const d = this.hoverEl; d.removeAttribute("display");
    d.setAttribute("cx", x); d.setAttribute("cy", y); d.setAttribute("r", t === "eraser" || t === "hl" ? 8 : 2);
    d.setAttribute("data-t", t); d.style.color = t === "hl" ? K.HLS[K.TOOL.hc] || K.HLS["hl-yellow"] : K.PENS[K.TOOL.c] || K.PENS.ink;
  }
  unhover() { if (this.hoverEl && !this.hoverEl.hasAttribute("display")) this.hoverEl.setAttribute("display", "none"); }
  /** The stroke under the pen gone from view (its element stays, for the next one). */
  clearLive() { this.livePath.setAttribute("d", ""); }
  // ---------- palm rejection (the person, 120116155d82: "the page moves when my palm is on it") ----------
  // On the Write page a touch is a palm when it is broad, lands while the Pencil writes or just after it lifted, or is on the glass
  // when the Pencil comes down; a palm never moves the paper until it lifts. Once a Pencil has written, a finger never draws: one
  // finger scrolls once it has moved 12 px, two fingers pan and pinch, and of two that landed apart the first is taken for a palm.
  touchDown(e) {
    this.touchAt = Date.now();
    const now = Date.now(), t = (this.touches ||= new Map()), seen = (this.tSeen ||= new Map()), at = (this.tAt ||= new Map()), palms = (this.palms ||= new Set());
    // a touch whose lift never came (the hand left the glass off the page, the browser took it) would hold the page in "two
    // fingers" for good, and a finger could never draw again: drop any that has said nothing for 4 s
    let lost = false;
    for (const [id, ts] of seen) if (now - ts > 4000) { t.delete(id); seen.delete(id); at.delete(id); palms.delete(id); if (this.tStart) this.tStart.delete(id); lost = true; }
    if (lost) { this.pinch = this.pan1 = null; if (this.zl) this.liveEnd(); }   // and the pinch or pan they held: a new one starts fresh
    if (!t.size) this.pan = false;
    t.set(e.pointerId, [e.clientX, e.clientY]); seen.set(e.pointerId, now); at.set(e.pointerId, now);
    (this.tStart ||= new Map()).set(e.pointerId, { x: e.clientX, y: e.clientY, go: false, w: Math.min(e.width || 0, e.height || 0) });
    // broad as a palm: iPad Safari reports a fingertip 40-70 px across, so only a contact both ways wider than that counts (a
    // 56 px cut marked fingers as palms and the page would not move: the person, 1201164636d0)
    if (this.penBusy() || Math.min(e.width || 0, e.height || 0) > 110) palms.add(e.pointerId);
  }
  /** The Pencil is writing, or lifted less than 0.7 s ago (between words). */
  penBusy() { const t = Date.now(); return (this.cur && this.curType === "pen") || t - (this.penAt || 0) < 700 || t - (this.penNear || 0) < 300; }
  /** The touches that may move the page: not palms, at most two. */
  movers() {
    if (!this.touches) return [];
    let ids = [...this.touches.keys()].filter(id => !this.palms.has(id));
    if (ids.length > 2) return [];   // three or more: a hand
    // two that landed apart: the first was a hand resting, the second a finger come to scroll
    if (K.TOOL.pencil && ids.length === 2 && Math.abs(this.tAt.get(ids[0]) - this.tAt.get(ids[1])) > 350) {
      const old = this.tAt.get(ids[0]) < this.tAt.get(ids[1]) ? ids[0] : ids[1]; this.palms.add(old); ids = ids.filter(id => id !== old);
    }
    return ids;
  }
  /** May this touch's move move the page? The Pencil busy turns every touch on the glass into a palm and ends a pinch. */
  mover(e) {
    if (this.penBusy()) { for (const id of this.touches.keys()) this.palms.add(id); this.endPinch(); return false; }
    // once a Pencil writes, one finger scrolls the page (the person, 120116155d82: "make finger gestures and strokes just move the
    // page"), but only after it has really moved: a palm resting on the glass shifts a few pixels and must not drag the page
    const st = this.tStart && this.tStart.get(e.pointerId);
    if (st && !st.go) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 12) return false; st.go = performance.now(); }
    // of two contacts that landed apart, one that stays still while the other moves is a hand resting: it neither pinches nor
    // slows the scroll. Two that landed together are a pinch, and a thumb held still while a finger spreads is the commonest
    // pinch: taking the thumb for a palm stopped the zoom after 0.2 s and the finger dragged the page (thread 12122052eedd)
    // pinch. A still contact broader than any fingertip or flat thumb (90 px: the side of a hand, under the 110 px palm cut) is a
    // hand from the finger's first move, before it can zoom. One that stays still 0.2 s while the finger moves is a hand if it
    // landed apart, or farther than a thumb reaches from where the finger landed (420 px); a wide pinch with both fingers moving
    // never waits here
    const t0 = this.tAt.get(e.pointerId);
    for (const id of this.movers()) {
      const o = this.tStart.get(id);
      if (id === e.pointerId || !o || o.go || !st || !st.go) continue;
      if (o.w > 90 || (performance.now() - st.go > 200 && (Math.abs(this.tAt.get(id) - t0) > 350 || Math.hypot(o.x - st.x, o.y - st.y) > 420))) this.palms.add(id);
    }
    const ok = this.movers().includes(e.pointerId);
    if (!ok) this.endPinch();
    return ok;
  }
  endPinch() { this.pan1 = null; if (this.pinch) { this.pinch = null; this.liveEnd(); } }
  moved(e) { const q = this.press; if (q && e.pointerId === q.id) q.far = Math.max(q.far, Math.hypot(e.clientX - q.x, e.clientY - q.y)); }
  hold(p, ts) {
    this.holdAt = p; this.holdTs = ts; clearTimeout(this.holdT);
    this.holdT = setTimeout(() => this.snapNow(), HOLD_MS);   // held still: the stroke becomes the shape it meant
  }
  snapNow() {
    if (!this.cur || this.cur.erase || this.cur.t === "hl" || this.cur.lasso) return false;
    const sn = snapShape(this.cur.p); if (!sn) return false;
    this.cur.raw = { p: this.cur.p, n: sn.p.length };
    this.cur.p = sn.p; this.cur.snap = sn.k; this.livePath.setAttribute("d", outline(this.cur));
    return true;
  }
  /** The pen moved on or lifted at ts: if by the events' own times it had rested less than HOLD_MS, the page was stuck and the timer ran
   *  before the queued move or lift (Safari's engine does that), so the shape goes and the stroke is as it was drawn. */
  unsnap(ts) {
    const c = this.cur, raw = c && c.raw; if (!raw) return;
    delete c.raw;   // a real rest: the shape stays, whatever the pen does next
    if (ts - this.holdTs < HOLD_MS) { c.p = raw.p.concat(c.p.slice(raw.n)); delete c.snap; }
  }
  /** The eraser rubs: what it touches goes from view at once, and from the sheet as one step (one undo) when it lifts. Erasing
   *  each stroke as it was touched repainted the sheet and saved it for every one, which lagged a long rub. */
  erase(p) {
    const gone = this.cur.gone;
    for (const st of K.ownStrokes(this.th, this.sid)) if (!gone.has(st.id) && nearStroke(st, p[0], p[1], 8)) {
      gone.add(st.id); (this.erasing ||= new Set()).add(st.id); this.ownSoon();
    }
    // an agent's mark goes too, whole: a note when the eraser passes over its words, a line or a ring when it touches it
    this.cur.ag ||= [...this.gLayers.querySelectorAll(".ink-layer:not([data-hidden]) > g.ink-ag[data-id]:not([data-erased])")];
    for (const g of this.cur.ag) {
      const id = g.dataset.id; if (gone.has(id) || !agHit(g, p[0], p[1], 9)) continue;
      gone.add(id); g.setAttribute("data-erased", "");
    }
  }
  unerase(cur) {
    if (!cur || !cur.gone) return;
    if (this.erasing) { for (const id of cur.gone) this.erasing.delete(id); this.ownSoon(); }
    for (const id of cur.gone) {
      if (id.startsWith("a:")) for (const g of this.gLayers.querySelectorAll(`g.ink-ag[data-id="${CSS.escape(id)}"]`)) g.removeAttribute("data-erased");
    }
    this.paintEmbeds();   // a picture or a live block a repaint took away meanwhile
  }
  cancel() { clearTimeout(this.holdT); this.unerase(this.cur); this.cur = null; this.clearLive(); this.el.removeAttribute("data-writing"); }
  up(e, cancelled) {
    mark((cancelled ? "cancel " : "up ") + (e.pointerType || ""));
    if (this.lp && e.pointerId === this.lp.id) {
      // A long press leaves no dot. A page stuck over HOLD_MS can run the timer before a lift that came long ago (Safari's engine does; Chrome
      // hands over the lift first): by the events' own times that pen never rested, so its dot or short dash stays and the menu goes.
      if (this.lp.ripe && e.timeStamp - this.lp.at < HOLD_MS) this.tapOff();
      else if (this.lp.ripe && this.cur && this.pid === e.pointerId) this.cancel();
      this.lpOff();
    }
    if (this.drag && e.pointerId === this.drag.id) {
      const d = this.drag; this.drag = null; this.el.removeAttribute("data-dragging");
      // a finger that carried it is off the glass (a cancel by a new hand leaves it down, still counted for the pan)
      if (d.touch && e.clientX !== undefined && this.touches) { this.touches.delete(e.pointerId); this.tSeen.delete(e.pointerId); this.tAt.delete(e.pointerId); this.palms.delete(e.pointerId); if (this.tStart) this.tStart.delete(e.pointerId); }
      if (!this.sel) return;   // let go mid-drag (Escape, Undo): nothing to land
      if (d.resize) {
        if (cancelled || Math.abs(d.f - 1) < .01) { this.selScale(d.o, 1); return; }
        const was = this.sel; this.sel = null;
        const ids = K.scaleStrokes(this.th, this.sid, [...was.ids], d.o, d.f, this.agSeed()), o = d.o, f = d.f;
        this.sel = { ...was, ids: new Set(ids), poly: was.poly && was.poly.map(q => [o[0] + (q[0] - o[0]) * f, o[1] + (q[1] - o[1]) * f]) };
        this.agPlace(); this.selShow();
        return;
      }
      if (cancelled || Math.hypot(d.dx, d.dy) < 1) { this.selShift(0, 0); return; }
      // the move repaints the sheet as it lands, and the old ids are gone by then: the selection follows to the new ones after
      const was = this.sel; this.sel = null;
      const ids = K.moveStrokes(this.th, this.sid, [...was.ids], d.dx, d.dy, this.agSeed());
      this.sel = { ...was, ids: new Set(ids), poly: was.poly && was.poly.map(q => [q[0] + d.dx, q[1] + d.dy]) };
      this.agPlace(); this.selShow();
      return;
    }
    this.moved(e);
    K.handMoved();
    if (e.pointerType === "pen") this.penAt = Date.now();
    // A tap: a finger or a click that stayed put, or the Pencil on a sheet you haven't written on (with ink there, its tap is a dot). Not with the pen or eraser on.
    const q = this.press, mine = q && q.id === e.pointerId;
    if (mine) this.press = null;
    const tap = !!mine && !cancelled && q.far < (e.pointerType === "mouse" ? 4 : 10) && (e.pointerType === "touch" || (!K.TOOL.pen && K.TOOL.t !== "eraser" && (e.pointerType !== "pen" || !K.ownStrokes(this.th, this.sid).length)));
    if (tap) this.tap = true;
    if (this.touches && this.touches.has(e.pointerId)) {
      this.touches.delete(e.pointerId); this.tSeen.delete(e.pointerId); this.tAt.delete(e.pointerId); this.palms.delete(e.pointerId); if (this.tStart) this.tStart.delete(e.pointerId);
      if (this.movers().length < 2) this.endPinch();
      if (!this.touches.size) this.pan = false;
    }
    if (!this.cur || e.pointerId !== this.pid) return;
    clearTimeout(this.holdT);
    this.unsnap(e.timeStamp);
    const cur = this.cur; this.cur = null; this.el.removeAttribute("data-writing");
    if (cur.erase) { if (cancelled) this.unerase(cur); else if (cur.gone.size) { K.eraseStrokes(this.th, this.sid, [...cur.gone]); this.erasing = null; } return; }
    if (tap) { this.clearLive(); return; }   // it opens the page, so it leaves no dot
    if (cancelled && cur.p.length < 3) { this.clearLive(); return; }
    if (cur.lasso) {
      // like Notability: what the loop goes round is selected, to move or delete; a loop round nothing (printed words, an agent's
      // marks) still asks about what it circled
      const ids = this.inLoop(cur.p), lb = bbox(cur.p);
      if (ids.length && !cancelled) { this.clearLive(); this.select(ids, cur.p); return; }
      // a tap with the lasso: a picture of the person's under it is selected; empty paper offers Paste and Photo there
      if (!cancelled && lb.w < 12 && lb.h < 12) {
        this.clearLive();
        const at = cur.p[0], pic = this.picAt(at[0], at[1]);
        if (pic) this.select([pic.id], null); else this.tapMenu([at[0], at[1]]);
        return;
      }
      const b = isLoop(cur.p, 10) || bbox(cur.p), r = this.c.getBoundingClientRect(), k = r.width / W;
      const R = new DOMRect(r.left + b.x * k, r.top + b.y * k, b.w * k, b.h * k);
      const st = { id: cur.id, t: "pen", c: "ink", w: 2, p: cur.p };
      this.clearLive();
      import("./over.js").then(m => m.bubble({ th: this.th, sid: this.sid, R, sheet: this, stroke: st }));
      if (K.TOOL.t === "lasso") K.setTool("t", "pen");   // one-shot, as a selection is: the next stroke is ink
      return;
    }
    const st = { id: cur.id, t: cur.t, c: cur.c, w: cur.w, p: cur.p.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(p[2] * 100) / 100]) };
    if (cur.snap) st.snap = cur.snap;
    this.clearLive();
    // scratch out: a tight zigzag over ink erases what it covers, as on paper (the person, 12051524d374: new ways of writing)
    if (st.t === "pen" && !cur.snap && this.scratch(st)) return;
    // writing near the bottom grows the paper two lines, once the pen lifts: growing under a moving pen shifted the chat as it wrote
    if (this.mode !== "focus" && Math.max(...st.p.map(q => q[1])) > this.H - LINE * 1.2) this.extra += 2 * LINE;
    K.addStroke(this.th, this.sid, st, { title: this.model().title, h: this.H });
    if (this.big && !this.c.dataset.print && st.p.some(q => q[1] < (this.rows + 1) * LINE)) { const b = kept(BIG), key = this.th + "\0" + this.sid; if (!b[key]) try { localStorage.setItem(BIG, JSON.stringify(Object.fromEntries([...Object.entries(b).slice(-199), [key, 1]]))); } catch (e) {} }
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
  box.dispatchEvent(new Event("rc-fly"));   // and on the way there the chat leaves the list alone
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
  // the whiteboard lives on the Write page, not in the chat (views/board.js is the electronics bench's serial panel, not this)
  if (sid === "board") { openFocus(th, "board", post); return; }
  if (/^m-/.test(sid)) {
    const art = document.querySelector(`#main article.msg[data-key="${CSS.escape(sid.slice(2))}"]`);
    if (art) { K.setInkOff(false); toInk(art, post) || art.scrollIntoView({ block: "center", behavior: "smooth" }); letGo(); art.classList.remove("msg-flash"); void art.offsetWidth; art.classList.add("msg-flash"); }
    return;
  }
  if (/^f-/.test(sid)) {   // a file's page (ink/onfile.js): to it when that file is open in the panel
    const pg = document.querySelector(`aside.pv .pg-sheet[data-ink-sid="${CSS.escape(sid)}"]`);
    if (pg) pg.scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }
  const sh = liveSheet(th, sid); if (!sh) return;
  sh.el.scrollIntoView({ block: "center", behavior: "smooth" }); letGo(); sh.flash();
  if (post) setTimeout(() => sh.replay(post), 350);
}

// ---------- the fence ----------
/** ```ink: an offer draws the sheet; on= draws a card in the agent's post that jumps to the sheet. */
/** The Write page outlines every stroke of its sheet on its first open: 2,552 strokes held the iPad for about 1 s (13 Dec 17:23),
 *  2.9 s at 4x CPU in a test browser, 0.6 s once outlined. So a chat with sheets has their strokes outlined in small slices while
 *  nothing else happens (outlineOf keeps each one), and the first open finds them done. Up to 5,000 strokes: its cache holds 6,000. */
const WARMED = new Set();
function warmSheets(th) {
  if (WARMED.has(th)) return; WARMED.add(th);
  let todo = null, i = 0;
  const step = () => {
    const w = K.inkWait(); if (w > 0) { setTimeout(step, w + 300); return; }   // the pen or the Write page comes first
    if (!todo) { todo = []; try { for (const sid of K.fold(th).sheets.keys()) if (!String(sid).startsWith("m-")) todo.push(...K.ownStrokes(th, sid)); } catch (e) {} todo = todo.slice(-5000); }
    const t0 = performance.now();
    while (i < todo.length && performance.now() - t0 < 6) outlineOf(todo[i++]);
    if (i < todo.length) setTimeout(step, 16);
  };
  setTimeout(step, 1500);
}
export function inkFigure(code, { title, info } = {}) {
  const r = parseInk(info || "", code), ctx = chatCtx();
  if (!ctx || !ctx.th) return staticSheet(r);
  const th = ctx.th, post = S.byId[ctx.id];
  warmSheets(th);
  if (!post || K.isPerson(post.from)) return staticSheet(r);
  if (r.info.on) {   // a sheet the chat lacked: this post offers it blank (store.js fold), so the sheet is drawn here, with the marks on it
    const sh = K.fold(th).sheets.get(r.info.on);   // (no offer of its own: a real one posted later is what it then shows)
    return sh && sh.adopted && sh.home === post.id ? liveEl(th, r.info.on, null) : markCard(th, post, r, code);
  }
  const sid = K.offerId(post, info || "", code), sh = K.fold(th).sheets.get(sid);
  if (sh && sh.home && sh.home !== post.id) return homeCard(th, sid, sh);
  return liveEl(th, sid, r);
}
function staticSheet(r) {
  const sheet = new Sheet(null, r.info.id || "x", { mode: "static", offer: r });
  return sheet.el;
}
function markCard(th, post, r, code) {
  const sid = r.info.on, sh = K.fold(th).sheets.get(sid);
  if (!SEEN.has(post.id)) { SEEN.add(post.id); queueMicrotask(() => { const v = liveSheet(th, sid); if (v) v.paint(); }); }
  const n = r.marks.filter(m => m.k !== "clear").length, k = r.skipped.length;
  const kinds = {}; for (const m of r.marks) if (m.k !== "clear") kinds[m.k === "text" ? "note" : m.k] = (kinds[m.k === "text" ? "note" : m.k] || 0) + 1;
  const what = Object.entries(kinds).slice(0, 4).map(([w, c]) => c > 1 ? `${c} ${w}s` : w).join(", ");
  const missing = !/^m-|^board$|^f-/.test(sid) && !(sh && sh.offers.length);   // f-: a file's page, drawn on in the panel
  const name = sheetTitle(sh, sid);
  const meta = missing ? `No sheet "${sid}" in this chat` : [plural(n, "mark"), what, k ? `${plural(k, "line")} skipped` : null].filter(Boolean).join(" · ");
  return h("a", { class: "ink-card", href: "#", "data-err": missing || k ? "" : null, style: `--ag:${K.agentPen(th, post.from)}`,
    title: k ? "Skipped: " + r.skipped.map(x => x.raw.trim()).join(" | ") : sid === "board" ? "Open the whiteboard" : missing ? `Go to ${name}` : `Go to ${name} · double-click to open the whiteboard`,
    onclick: e => { e.preventDefault(); twice(post.id + sid, () => goSheet(th, sid, post.id), missing || /^m-|^board$/.test(sid) ? null : () => openFocus(th, sid, post.id)); } },
    thumb(th, sid, { marks: sh?.layers.find(l => l.post === post.id && l.code === code)?.marks || r.marks, who: post.from }),
    h("span", {}, h("b", {}, r.marks.some(m => m.k === "clear") && !n ? `Cleared its marks on ${name}` : `Marked up ${name}`), h("span", { class: "meta" }, meta)));
}
/** A card's click goes to its sheet; a second click (or tap) within 0.4 s opens the whiteboard on it (the person, 120116155d82).
 *  Counted by time rather than dblclick, which a double tap on an iPad does not always send. */
let LASTC = null;
function twice(key, one, two) {   // key: which card (not the element: the chat may redraw it between the taps)
  if (!two) { one(); return; }
  // the first click waits a moment: going to the sheet scrolls the chat, and the second click would land on something else
  if (LASTC && LASTC.key === key) { clearTimeout(LASTC.timer); LASTC = null; two(); return; }
  if (LASTC) { clearTimeout(LASTC.timer); LASTC.one(); }
  LASTC = { key, one, timer: setTimeout(() => { const c = LASTC; LASTC = null; if (c) c.one(); }, 320) };
}
function homeCard(th, sid, sh) {
  return h("a", { class: "ink-card", href: "#", "data-home": "", title: "Go to the sheet · double-click to open the whiteboard", onclick: e => { e.preventDefault(); twice("home" + sid, () => goSheet(th, sid), () => openFocus(th, sid)); } },
    thumb(th, sid), h("span", {}, h("b", {}, sheetTitle(sh, sid)), h("span", { class: "meta" }, "Offered again further down: write there")));
}

// ---------- the Write page (a phone, or anyone who wants a finger to draw) ----------
let FOCUS = null;
/** The Write page's sheet, if it is open (snap.js waits for its Pencil to rest before taking a picture). */
export const focusSheet = () => FOCUS && FOCUS.sheet;
const typing = e => { const t = e.target; return t && t.closest && !!t.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])"); };
// Where the Write page was on each sheet, kept on this device: it opens there again, or at the person's latest writing when that is
// out of the view they left (the person, 12131010d824: "opening whiteboard after closing doesnt always bring me back to most recent
// place i wrote"). It opened at the sheet's top, at its width, every time: fine for work near the top, lost for work further down.
const VIEW = "dash.ink.view";
function keepView(sheet) {
  const sc = sheet.sc; if (!sc || !sheet.view || !sc.clientWidth || !sc.clientHeight || !sheet.th) return;
  if (sheet.zl) try { sheet.liveEnd(); } catch (e) {}   // a pinch still live: where it was going
  const all = kept(VIEW), [x, y] = sheet.paperAt(sc.clientWidth / 2, sc.clientHeight / 2);
  all[sheet.th + "\0" + sheet.sid] = { z: +(sheet.zoom || 1).toFixed(3), x: Math.round(x), y: Math.round(y), t: Date.now() };
  const v = all[sheet.th + "\0" + sheet.sid]; v.p = lastPost(sheet.th);   // for unseenAgain: the chat's newest message, and the answers not seen yet
  v.n = [...new Set([...(sheet.waits || []), ...(sheet.newLeft || []).filter(m => sheet.newFor(m) === Infinity).map(m => m.by)])].slice(-20);
  const ks = Object.keys(all); if (ks.length > 80) ks.sort((a, b) => (all[a].t || 0) - (all[b].t || 0)).slice(0, ks.length - 80).forEach(k => delete all[k]);
  try { localStorage.setItem(VIEW, JSON.stringify(all)); } catch (e) {}
}
const lastPost = th => S.threads.get(th)?.posts?.at(-1)?.t || 0;   // the board's clock, not this device's (core/answers.js)
/** Opened again: "New ink" leads to the answers that stood unseen when the board was closed, until they are seen, and for its usual
 *  30 s to the newest that came since: that one may have been read in the chat. */
function unseenAgain(sheet, v, shown) {
  sheet.waits = v?.n?.filter(id => [...sheet.lg.values()].some(L => L.post === id && L.g.hasAttribute("data-hidden")));   // its ink is hidden: next time
  if (!v || !sheet.sc || sheet.ac.signal.aborted) return;
  const had = new Set([shown, ...(sheet.newLeft || []).map(m => m.by)]), on = [...sheet.lg.values()].filter(L => !had.has(L.post) && !L.g.hasAttribute("data-hidden"));
  const at = L => S.byId[L.post]?.t || 0, last = v.p != null && on.filter(L => at(L) > v.p).sort((a, b) => at(b) - at(a))[0];
  const c = sheet.c.getBoundingClientRect(), k = c.width / W, ms = [];
  for (const L of on) if (v.n?.includes(L.post) || L === last) {
    for (const e of L.g.children) { const b = e.getBoundingClientRect(); if ((b.width || b.height) && !e.hasAttribute("data-erased")) ms.push({ x: (b.left - c.left) / k, y: (b.top - c.top) / k, w: b.width / k, h: b.height / k, by: L.post }); }
    if (!v.n?.includes(L.post)) sheet.noteSeen({ by: L.post });
  }
  if (ms.length) { sheet.newLeft = [...(sheet.newLeft || []), ...ms]; sheet.lookSoon(); }
}
// where to open: [zoom, x, y on the paper, the share of the view's height that point sits at], or null for the sheet's top at its width
function restoreView(sheet) {
  const sc = sheet.sc, cw = sc.clientWidth, ch = sc.clientHeight; if (!cw || !ch) return null;
  const v = kept(VIEW)[sheet.th + "\0" + sheet.sid], sv = v && [v.z, v.x, v.y].every(Number.isFinite) ? v : null;
  const mine = K.ownStrokes(sheet.th, sheet.sid, true).filter(st => st.k !== "adj" && Array.isArray(st.p) && st.p.length), last = mine[mine.length - 1];
  if (!sv && !last) return null;   // nothing written here and never left: the top of the sheet, at its width
  const z = sv ? Math.max(ZMIN, Math.min(ZMAX, sv.z)) : 1, s = sheet.base / (sheet.zoom || 1) * z / W;
  if (last) {
    const xs = last.p.map(p => p[0]), ys = last.p.map(p => p[1]), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const end = last.p[last.p.length - 1], m = 24 / s;
    // the view left still shows where the latest stroke ended: back to exactly that view, zoom and all
    if (sv && Math.abs(end[0] - sv.x) <= cw / 2 / s - m && Math.abs(end[1] - sv.y) <= ch / 2 / s - m) return [z, sv.x, sv.y, .5];
    // else the latest stroke a little above the middle, at the zoom left; the sheet centred across when the stroke is on it and the
    // sheet fits across
    const x = z <= 1 + 1e-3 && b[0] >= 0 && b[2] <= W ? W / 2 : (b[0] + b[2]) / 2;
    return [z, x, (b[1] + b[3]) / 2, .45];
  }
  // the view left shows next to none of the sheet at this window's size (left on a wide screen and opened on a phone, or the iPad
  // turned): it opened on bare ruled paper with the work out of sight. Its middle is brought onto the sheet, centred across when
  // the sheet fits
  const hw = cw / 2 / s, hh = ch / 2 / s, H = sheet.H || 0, m = 48 / s;
  if (Math.min(W, sv.x + hw) - Math.max(0, sv.x - hw) < m || Math.min(H, sv.y + hh) - Math.max(0, sv.y - hh) < Math.min(m, H))
    return [z, W * s <= cw ? W / 2 : Math.max(0, Math.min(W, sv.x)), Math.max(0, Math.min(H, sv.y)), .5];
  return [z, sv.x, sv.y, .5];
}
// The view chosen, held there while the page settles: on a phone the helps arrive a moment after the sheet opens and wrap the header
// to three rows, which takes about 90 px off the top of the scroller; the point chosen stays at its place in what is left. Held until
// the person touches the sheet or a couple of seconds pass.
function holdView(sheet, sc, sig) {
  const to = restoreView(sheet); if (!to) return;
  const [z, x, y, fy] = to, put = () => sc.clientWidth && sc.clientHeight && sheet.zoomTo(z, x, y, sc.clientWidth / 2, sc.clientHeight * fy);
  put();
  const ro = new ResizeObserver(put), off = () => { ro.disconnect(); clearTimeout(tm); }, tm = setTimeout(off, 2500);
  ro.observe(sc); sig.signal.addEventListener("abort", off);
  ["pointerdown", "wheel", "keydown"].forEach(t => sc.addEventListener(t, off, { once: true, passive: true, signal: sig.signal }));
}
export function openFocus(th, sid, post = null) {
  closeFocus();
  const sheet = new Sheet(th, sid, { mode: "focus" });
  const done = () => closeFocus();
  const bar = h("div", { class: "ink-focus-tb", role: "toolbar", "aria-label": "Pen" });
  // the dock: the pen bar and the tutor's pill (tutor.js) side by side at the foot; the pen bar can be lifted out to an edge (movable)
  const dock = h("div", { class: "ink-dock" }, bar);
  const sc = h("div", { class: "ink-focus-s" }, h("div", { class: "ink-pad" }, sheet.el));
  const back = document.activeElement;
  // the top bar holds four things: Done, the title, Study call and ⋯ (paper, zoom, fit, and on a phone Picture)
  const study = studyButton({ thread: th, cls: "ink-hb ink-study" });
  { const l = study.textContent; study.replaceChildren(icon("phone"), h("span", { class: "ink-hb-l" }, l)); study.setAttribute("aria-label", l); }
  const doneB = h("button", { type: "button", class: "ink-hb ink-done", title: tr("Back to the chat; what you wrote stays"), onclick: done }, icon("chevron-left"), h("span", {}, tr("Done")));
  const moreB = moreBtn("ink-hb ink-more-b", "Paper, zoom and more"), moreM = h("div", { class: "ink-more-m", role: "menu", "aria-label": "More", hidden: "" });
  const head = h("div", { class: "ink-focus-h" }, doneB, h("b", {}, sheet.model().title), study, moreB, moreM);
  const page = h("div", { class: "ink-focus", role: "dialog", "aria-modal": "true", tabindex: "-1", "data-th": th, "aria-label": "Write on " + sheet.model().title },
    head, sc, dock);
  // Send keeps the board open: the answer writes itself on here (live.js), with its words in a card under the header (the person,
  // 120116155d82). Done or Close goes back to the chat.
  const send = sheet.send = button("Send", () => {
    if (send.disabled) return;
    if (!note.hidden) dispatchEvent(new CustomEvent("ink:retry", { detail: { th } }));   // what didn't go goes with it
    sheet.sending = true; send.disabled = true; send.dataset.state = "sending"; send.textContent = tr("Sending…");
    clearTimeout(sheet.sendT); sheet.sendT = setTimeout(() => { if (!sheet.sending || !send.isConnected) return; sheet.sending = false; sendSay("Send", "", 0); delete send.dataset.state; sheet.paint(); }, 20000);   // never stuck: whatever became of it, Send works again
    dispatchEvent(new CustomEvent("ink:send", { detail: { th, sids: [sid], stay: true } }));
  }, { kind: "primary", size: "s", cls: "ink-send", title: "Send what you wrote; the board stays open for the answer" });
  send.disabled = !(K.inkPending(th)?.sheets || []).includes(sid);
  const sendSay = (word, state, ms) => { send.textContent = tr(word); send.dataset.state = state; clearTimeout(send._t); if (ms) send._t = setTimeout(() => { if (send.isConnected) { send.textContent = tr("Send"); delete send.dataset.state; } }, ms); };
  // Sent ✓ only once the Hive has the message (ui/composer.js deliver says ink:sent). It used to show as soon as the ink left pending,
  // which offline was a tick on work that never went (the person, 12121943ae1e). When it can't go, a note under the header says so and
  // stays: what was written stays on the board, and goes by itself when the device is back online (or with Try again, after a refusal).
  const noteSay = h("span", {}, "");
  const retry = button("Try again", () => {
    retry.disabled = true; noteSay.textContent = tr("Sending…"); send.dataset.state = "sending"; send.textContent = tr("Sending…");
    dispatchEvent(new CustomEvent("ink:retry", { detail: { th } }));
    clearTimeout(note._t); note._t = setTimeout(() => { if (retry.disabled && !note.hidden) { note.hidden = true; sendSay("Send", "", 0); delete send.dataset.state; sheet.paint(); dispatchEvent(new CustomEvent("ink:state", { detail: { th } })); } }, 20000);   // never stuck on Sending…
  }, { size: "s", cls: "ink-note-retry" });
  const note = h("div", { class: "ink-focus-note", role: "status", hidden: "" }, noteSay, retry);
  const ours = d => d && d.th === th && (!d.sids || d.sids.includes(sid));
  addEventListener("ink:gone", e => { if (!ours(e.detail)) return; note.hidden = true; if (send.dataset.state === "err") { sendSay("Send", "", 0); delete send.dataset.state; } sheet.paint(); dispatchEvent(new CustomEvent("ink:state", { detail: { th } })); }, { signal: sheet.ac.signal });
  addEventListener("ink:sent", e => {
    if (!ours(e.detail)) return;
    clearTimeout(sheet.sendT); clearTimeout(note._t); sheet.sending = false; note.hidden = true; send.title = tr("Send what you wrote; the board stays open for the answer");
    sendSay("Sent ✓", "sent", 2200); sheet.paint();
    dispatchEvent(new CustomEvent("ink:state", { detail: { th } }));   // another one still out shows the note again
  }, { signal: sheet.ac.signal });
  addEventListener("ink:senderr", e => {
    const d = e.detail; if (!ours(d)) return;
    clearTimeout(sheet.sendT); clearTimeout(note._t); sheet.sending = false; send.title = tr(String(d.msg || "").replace(/\.+$/, "")) || "";
    sendSay("Not sent", "err", 0); sheet.paint();
    noteSay.textContent = tr(unsure(d.msg) ? UNSURE : d.net ? "No connection. What you wrote is kept and goes by itself when you're back online." : "Not sent. What you wrote is kept; Try again sends it.");
    note.dataset.net = d.net ? "1" : ""; retry.disabled = false;
    note.style.top = (page.firstChild.offsetHeight + 8) + "px"; note.hidden = false;
  }, { signal: sheet.ac.signal });
  page.append(note);
  const place = movable(bar, page, sheet.ac.signal, { dock });
  import("./toolbar.js").then(m => { bar.replaceChildren(place.grip, ...m.toolRow(th, { dock: "focus" }), h("hr"), send); place(); }).catch(() => {});
  const key = e => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".ink-bubble")) { e.preventDefault(); done(); } };
  addEventListener("keydown", key, { signal: sheet.ac.signal });
  // the selection's keys, as in drawing apps: Ctrl/⌘ with C X V D, Delete, and Escape lets it go. Copy, Cut and Paste go through
  // the clipboard's own events too, so a picture copied from elsewhere pastes in (onPaste), and Ctrl/⌘+V with nothing from the
  // system clipboard (Safari asks first) still pastes the board's own copy.
  const sig = { signal: sheet.ac.signal };
  let pasted = 0;
  addEventListener("keydown", e => {
    if (e.altKey || typing(e) || e.defaultPrevented) return;
    const cmd = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (sheet.drag) { if (cmd || e.key === "Escape" || e.key === "Delete" || e.key === "Backspace") e.preventDefault(); return; }   // not while it is carried
    if (sheet.sel && e.key === "Escape") { e.preventDefault(); sheet.unselect(); return; }
    if (sheet.sel && !cmd && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); sheet.selDel(); return; }
    if (cmd && k === "d" && sheet.sel) { e.preventDefault(); sheet.selDup(); return; }
    // Safari sends no copy or cut event with no text selected, so the keys copy here; the event, where it comes, copies the same
    if (cmd && (k === "c" || k === "x") && sheet.sel && !(getSelection() && getSelection().toString())) { k === "x" ? sheet.selCut() : sheet.selCopy(); return; }
    if (cmd && k === "v") { const n = ++pasted; setTimeout(() => { if (n === pasted && !sheet.ac.signal.aborted) sheet.paste(); }, 120); }
  }, { capture: true, ...sig });
  const clip = cut => e => {
    if (!sheet.sel || sheet.drag || typing(e) || (getSelection() && getSelection().toString())) return;
    e.preventDefault();
    try { e.clipboardData.setData("text/plain", tr(CLIP_SAY)); } catch (er) {}
    cut ? sheet.selCut(true) : sheet.selCopy(true);
  };
  document.addEventListener("copy", clip(false), sig);
  document.addEventListener("cut", clip(true), sig);
  document.addEventListener("paste", e => {
    if (typing(e)) return;
    pasted++;   // the keydown's fallback stands down: this paste is handled here
    const d = e.clipboardData, files = d ? [...d.files].filter(f => /^image\//.test(f.type)) : [];
    const text = d ? d.getData("text/plain") : "";
    e.preventDefault();
    if (files.length && !(CLIP && text === tr(CLIP_SAY))) sheet.insertPics(files);
    else sheet.paste();
  }, sig);
  // a picture dropped on the sheet lands where it was let go
  sc.addEventListener("dragover", e => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }, sig);
  sc.addEventListener("drop", e => {
    const files = [...(e.dataTransfer?.files || [])].filter(f => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault(); sheet.insertPics(files, sheet.pt(e));
  }, sig);
  document.body.append(page);
  FOCUS = { page, sheet, back };
  dispatchEvent(new CustomEvent("ink:state", { detail: { th } }));   // ink from here still out (offline, or kept from before a reload): the note shows
  document.documentElement.setAttribute("data-ink-focus", "");
  sheet.open(sc);
  try { holdView(sheet, sc, sheet.ac); } catch (e) { console.warn("ink view", e); }
  // kept when it closes, and when the app goes to the background (an iPad may end it there without a close)
  addEventListener("pagehide", () => keepView(sheet), sig);
  document.addEventListener("visibilitychange", () => { if (document.hidden) keepView(sheet); }, sig);
  watchStalls(sheet, sheet.ac.signal);
  import("./tutor.js").then(m => { if (!sheet.ac.signal.aborted) m.tutorBar(sheet, page, th, sid); }).catch(e => console.warn("ink tutor", e));   // Tutor, Hint, Check, Next, Show, Auto   // notes what ran when the board stalls (stall.js); sent with the next ink
  import("./live.js").then(m => { if (!sheet.ac.signal.aborted) m.liveBoard(sheet, page, th, sid); }).catch(e => console.warn("ink live", e));
  // opened from an agent's card: its marks in view, writing themselves on again
  if (post) setTimeout(() => { if (sheet.ac.signal.aborted) return; for (const c of sheet.lg.values()) if (c.post === post) (sheet.fresh ||= []).push(c.g); sheet.reveal(true); sheet.replay(post); }, 120);
  const left = kept(VIEW)[th + "\0" + sid]; sheet.waits = left?.n?.filter(id => id !== post);
  if (post) setTimeout(() => unseenAgain(sheet, left, post), 1800); else unseenAgain(sheet, left);   // after the way to the answer that was asked for
  // zoom: − and + by the title (the % between them goes back to the sheet's width), a pinch, Ctrl/⌘ and the wheel (a trackpad's
  // pinch), and Ctrl/⌘ with + − 0
  const mid = () => [sc.clientWidth / 2, sc.clientHeight / 2];
  const pct = h("button", { type: "button", class: "ink-zoom-n", title: "Back to the sheet's width", "aria-label": "Zoom 100%, back to the sheet's width" }, "100%");
  const zb = (label, ic) => h("button", { type: "button", class: "ink-zoom-b", title: label, "aria-label": label }, icon(ic));
  const zin = zb("Zoom in", "plus"), zout = zb("Zoom out", "minus");
  zin.onclick = () => sheet.zoomAt(1.25, ...mid()); zout.onclick = () => sheet.zoomAt(.8, ...mid()); pct.onclick = () => sheet.zoomAt(1 / (sheet.zoom || 1), ...mid());
  sheet.onzoom = z => { const n = Math.round(z * 100); pct.textContent = n + "%"; pct.setAttribute("aria-label", tr(`Zoom ${n}%, back to the sheet's width`)); zin.disabled = z >= ZMAX - 1e-3; zout.disabled = z <= ZMIN + 1e-3; };
  // the ⋯ menu: paper, zoom, All your work in view (a row of its own, away from −: next to −, a slightly wide tap on zoom-out sent
  // the person to the top, 1205154232b3), and on a phone Picture, which leaves the pen bar there. The fit row says what it does in
  // its label, not in a hover title a finger never sees, with the Home key beside it (design pass 12-15 #9); the key's name comes
  // from the title's translation ("Pos1" in German), since the app's word "Home" is the Home page, not the key.
  const zg = h("span", { class: "ink-zoom", role: "group", "aria-label": "Zoom" }, zout, pct, zin);
  const pp = paperPick(th, sid, { rows: true }); sheet.ppx = [pp];
  const more = popMenu(moreB, moreM, head);
  moreM.append(pp, h("hr"), h("div", { class: "ink-mi ink-mi-zoom" }, icon("search"), h("span", {}, tr("Zoom")), zg),
    fitRow(() => { more.shut(); sheet.home(); }),
    menuRow("image", "Picture", () => { more.shut(); bar.querySelector("[data-a=photo]")?.click(); }, "ink-mi-pic"));
  moreM.lastChild.title = tr("Put a picture on the sheet");
  sheet.paint();
  sc.addEventListener("wheel", e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault(); const r = sc.getBoundingClientRect();
    sheet.wheelZoom(Math.exp(-Math.max(-50, Math.min(50, e.deltaMode ? e.deltaY * 16 : e.deltaY)) * .01), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false, signal: sheet.ac.signal });
  // Safari on a Mac pinches with gesture events, not the wheel; on an iPad the fingers' own pointers do it (Sheet.move)
  let gz = null;
  const gp = e => { const r = sc.getBoundingClientRect(); return [(e.clientX ?? r.left + r.width / 2) - r.left, (e.clientY ?? r.top + r.height / 2) - r.top]; };
  // On an iPad Safari sends these alongside the fingers' pointers: two pinches fighting over one sheet could fling it far from the
  // work (the person, 12011652739a). They count only where no touch pointer has been seen for a second (a Mac's trackpad).
  const fingersNow = () => (sheet.touches && sheet.touches.size) || Date.now() - (sheet.touchAt || 0) < 1000;
  sc.addEventListener("gesturestart", e => { e.preventDefault(); gz = null; if (fingersNow()) return; const p = gp(e); gz = { z: sheet.liveZ(), E: sheet.elAt(...p) }; }, { signal: sheet.ac.signal });
  // when fingers take over, their pinch (begun on the gesture's live zoom) starts again from the zoom kept, as when a finger is lost
  sc.addEventListener("gesturechange", e => { e.preventDefault(); if (gz && fingersNow()) { gz = null; sheet.pinch = sheet.pan1 = null; sheet.liveEnd(); return; } if (gz && e.scale > 0) sheet.liveSet(gz.z * e.scale, gz.E, ...gp(e)); }, { signal: sheet.ac.signal });
  sc.addEventListener("gestureend", e => { e.preventDefault(); if (gz) { gz = null; sheet.liveEnd(); } }, { signal: sheet.ac.signal });
  addEventListener("keydown", e => {
    if (e.altKey || typing(e)) return;
    // Ctrl/⌘ with + − 0; and, as in drawing apps, Shift+0 or Shift+1 back to 100% (the sheet's width)
    const f = e.ctrlKey || e.metaKey ? { "=": 1.25, "+": 1.25, "-": .8, "_": .8, "0": 1 / (sheet.zoom || 1) }[e.key]
      : e.shiftKey && e.code === "Digit0" ? 1 / (sheet.zoom || 1) : 0;
    if (e.key === "Home" && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); sheet.home(); return; }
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
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; sheet.grabbed = true;
    page.setAttribute("data-pan", "grab");
    try { sc.setPointerCapture(e.pointerId); } catch (err) {}
  }, { capture: true, signal: sheet.ac.signal });
  sc.addEventListener("pointermove", e => {
    if (!grab || e.pointerId !== grab.id) return;
    e.stopPropagation();
    sc.scrollLeft = grab.l - (e.clientX - grab.x); sc.scrollTop = grab.t - (e.clientY - grab.y);
  }, { capture: true, signal: sheet.ac.signal });
  const letGo = e => { if (!grab || e.pointerId !== grab.id) return; e.stopPropagation(); grab = null; sheet.grabbed = false; space ? page.setAttribute("data-pan", "") : page.removeAttribute("data-pan"); };
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) sc.addEventListener(t, letGo, { capture: true, signal: sheet.ac.signal });
  sc.addEventListener("auxclick", e => { if (e.button === 1) e.preventDefault(); }, { signal: sheet.ac.signal });   // no autoscroll or paste
  page.focus({ preventScroll: true });
}
/** The Write page's toolbar sits on an edge of the page: dragged (by its grip or any bare part of it) it follows the hand, and let
 *  go it slides to the nearest edge, lying along it (the person, 113021176091: "make the palette bar snap to edges"). On the left
 *  or right it stands upright. The place is kept as {edge, t}: t the share along the edge, so it survives a turned iPad. Arrow
 *  keys on the grip move it along its edge, or across to the edge they point at.
 *  With a dock, the bottom is the dock: there the bar is docked, in the dock's flow beside the tutor (no data-edge, no inline
 *  place), and a drag lifts it out; let go near the bottom, it goes back in. */
const TB = "dash.ink.tb", EDGES = ["top", "right", "bottom", "left"], M = 12;
export function movable(bar, page, signal, { key = TB, top: headOf = () => page.firstElementChild.offsetHeight, fallback = { edge: "bottom", t: .5 }, dock = null } = {}) {
  const grip = h("button", { type: "button", class: "ink-grip", "aria-label": "Move the toolbar", title: "Drag to move the toolbar; it settles on the nearest edge" });
  let at = null, from = null, hand = null;
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (v && (EDGES.includes(v.edge) || (dock && v.edge === "dock")) && Number.isFinite(v.t)) at = { edge: v.edge, t: Math.max(0, Math.min(1, v.t)) };
    else if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) at = { edge: v[1] < .25 ? "top" : "bottom", t: v[0] };   // the old free place
  } catch (e) {}
  at ||= { ...fallback };
  if (dock && at.edge === "bottom") at = { edge: "dock", t: .5 };   // with a dock, the bottom is the dock
  const docked = () => dock && bar.parentNode === dock;
  const area = () => { const top = headOf(); return { l: 0, t: top, w: page.clientWidth, h: page.clientHeight - top }; };
  const xy = (edge, t) => {
    const A = area(), w = bar.offsetWidth, hh = bar.offsetHeight, inset = edge === "bottom" ? M + safeBottom() : M;
    if (edge === "top" || edge === "bottom") return [A.l + M + t * Math.max(0, A.w - w - 2 * M), edge === "top" ? A.t + M : A.t + A.h - hh - inset];
    return [edge === "left" ? A.l + M : A.l + A.w - w - M, A.t + M + t * Math.max(0, A.h - hh - 2 * M)];
  };
  const put = ([x, y]) => Object.assign(bar.style, { left: Math.round(x) + "px", top: Math.round(y) + "px", bottom: "auto", translate: "none" });
  const side = e => (bar.dataset.edge = e, e === "left" || e === "right" ? bar.setAttribute("aria-orientation", "vertical") : bar.setAttribute("aria-orientation", "horizontal"));
  /** Into the dock, first, before the tutor: no edge and no place of its own. */
  const toDock = () => {
    if (!docked()) dock.prepend(bar);
    delete bar.dataset.edge; bar.setAttribute("aria-orientation", "horizontal");
    for (const p of ["left", "top", "bottom", "translate"]) bar.style.removeProperty(p);
  };
  /** Out of the dock, onto the page, where it was on screen. */
  const lift = () => {
    if (!docked()) return;
    const r = bar.getBoundingClientRect(), p = page.getBoundingClientRect();
    page.append(bar); put([r.left - p.left, r.top - p.top]);
  };
  const place = (glide = false) => {
    if (at.edge === "dock") { bar.removeAttribute("data-gliding"); return toDock(); }
    if (docked()) lift();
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
    // while carried, the hand says where it goes: a long bar's middle can sit far from the grip that holds it
    const cx = hand ? hand[0] - p.left : b.left - p.left + b.width / 2, cy = hand ? hand[1] - p.top : b.top - p.top + b.height / 2;
    const d = { top: cy - A.t, bottom: A.t + A.h - cy, left: (cx - A.l) * 1.4, right: (A.l + A.w - cx) * 1.4 };
    return { A, cx, cy, edge: EDGES.reduce((a, e) => d[e] < d[a] ? e : a, "bottom") };
  };
  /** Settle on the nearest edge, at the share along it where the bar was let go; the bottom, with a dock, is the dock. */
  const snap = () => {
    const { A, cx, cy, edge } = nearest();
    if (dock && edge === "bottom") { at = { edge: "dock", t: .5 }; keep(); place(); return; }
    side(edge);   // upright or flat first: its size along the edge depends on it
    const w = bar.offsetWidth, hh = bar.offsetHeight, cl = n => Math.max(0, Math.min(1, n));
    const t = edge === "top" || edge === "bottom" ? cl((cx - w / 2 - A.l - M) / Math.max(1, A.w - w - 2 * M)) : cl((cy - hh / 2 - A.t - M) / Math.max(1, A.h - hh - 2 * M));
    at = { edge, t }; keep(); place(true);
  };
  bar.addEventListener("pointerdown", e => {
    if (e.target !== bar && e.target !== grip) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault(); const r = bar.getBoundingClientRect(); from = [e.pointerId, e.clientX - r.left, e.clientY - r.top, e.clientX, e.clientY, false];
    bar.removeAttribute("data-gliding"); hand = null;
    bar.setPointerCapture(e.pointerId);
  }, { signal });
  bar.addEventListener("pointermove", e => {
    if (!from || e.pointerId !== from[0]) return;
    if (!from[5] && Math.hypot(e.clientX - from[3], e.clientY - from[4]) < 4) return;
    if (!from[5]) {
      from[5] = true; bar.setAttribute("data-dragging", "");
      if (docked()) { lift(); try { bar.setPointerCapture(from[0]); } catch (er) {} }   // moving it in the page keeps the capture, but make sure
    }
    const p = page.getBoundingClientRect(), w = bar.offsetWidth, hh = bar.offsetHeight, top = headOf();
    put([Math.max(0, Math.min(page.clientWidth - w, e.clientX - p.left - from[1])), Math.max(top, Math.min(page.clientHeight - hh, e.clientY - p.top - from[2]))]);
    hand = [e.clientX, e.clientY]; page.dataset.snapTo = nearest().edge;   // the edge it will settle on lights while it is carried
  }, { signal });
  const end = e => { if (!from || e.pointerId !== from[0]) return; const moved = from[5]; from = null; bar.removeAttribute("data-dragging"); delete page.dataset.snapTo; if (moved) snap(); hand = null; };
  bar.addEventListener("pointerup", end, { signal }); bar.addEventListener("pointercancel", end, { signal }); bar.addEventListener("lostpointercapture", end, { signal });
  grip.addEventListener("keydown", e => {
    const k = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" }[e.key]; if (!k) return;
    e.preventDefault();
    if (at.edge === "dock") { if (k === "bottom") return; at = { edge: k, t: .5 }; }   // out of the dock to the edge it points at
    else {
      const flat = at.edge === "top" || at.edge === "bottom", along = flat ? k === "left" || k === "right" : k === "top" || k === "bottom";
      if (along) at = { edge: at.edge, t: Math.max(0, Math.min(1, at.t + (k === "left" || k === "top" ? -.1 : .1))) };
      else if (k !== at.edge) at = dock && k === "bottom" ? { edge: "dock", t: .5 } : { edge: k, t: .5 };
    }
    keep(); place(true); grip.focus({ preventScroll: true });   // moving between dock and page drops the focus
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
  try { keepView(FOCUS.sheet); } catch (e) {}
  const back = FOCUS.back, FOCUS_TH = FOCUS.sheet.th; FOCUS.sheet.ac.abort(); FOCUS.page.remove(); FOCUS = null;
  if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
  document.documentElement.removeAttribute("data-ink-focus");
  import("../ui/sidechat.js").then(m => m.paint()).catch(() => {});   // the side-chat marks waited while the page was open
  dispatchEvent(new CustomEvent("ink:change", { detail: { th: FOCUS_TH, pendOnly: true } }));   // what waited under the page draws now
  dispatchEvent(new CustomEvent("ink:focusclosed", { detail: { th: FOCUS_TH } }));   // the Hive Board app goes back to its list (hiveBoard below)
}

/* ---------- Hive Board, the iPad app (projects/hive-board) ----------
 * It opens a sheet as /?wb=<sheet>#comms/<thread> (&new=1: a whiteboard made just now on a thread nobody has posted in) and wants
 * the Write page alone. Its Pencil's double-tap and squeeze come in as window.wbPencil.tap(action) / .squeeze(action, x, y), the
 * action being what the person's Pencil settings say: "eraser" (switch to the eraser and back), "previous" (back to the last tool),
 * "palette" (the tools and colours where the Pencil is) or "ignore". wbPencil is made only where the app's message handler
 * (webkit.messageHandlers.hiveBoard) is, so a browser never has it; app.js loads this part only there or with ?wb= in the address. */
const WB_SID = /^[\w.-]{1,60}$/;
let wbPrev = "pen", wbLast = null, wbPal = null;
const toApp = m => { try { window.webkit.messageHandlers.hiveBoard.postMessage(m); } catch (e) {} };
export function hiveBoard() {
  const app = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.hiveBoard);
  if (app && !window.wbPencil) {
    document.documentElement.setAttribute("data-hive-board", "");
    wbLast = K.TOOL.t;
    addEventListener("ink:tool", () => { if (K.TOOL.t !== wbLast) { wbPrev = wbLast; wbLast = K.TOOL.t; } });
    wbNative = window.__hbNativeInk === 1;   // set by the app before the page loads, only while its "Draw the stroke natively" switch is on
    window.wbPencil = Object.freeze({ tap: a => pencilDo(a), squeeze: (a, x, y) => pencilDo(a, x, y), ...(wbNative ? { stroke: wbStroke } : {}) });
    if (wbNative) wbWatch();
    // Done, Close or Esc: back to the app's list, unless another sheet opened in its place
    addEventListener("ink:focusclosed", e => setTimeout(() => { if (!FOCUS) toApp({ type: "close", th: e.detail && e.detail.th }); }, 0));
    toApp({ type: "ready" });
  }
  const q = new URLSearchParams(location.search), sid = q.get("wb"), m = /^#comms\/(.+)$/.exec(location.hash);
  if (!sid || !m || !WB_SID.test(sid)) return;
  let th; try { th = decodeURIComponent(m[1]); } catch (e) { return; }
  const t0 = Date.now(), fresh = q.get("new") === "1";
  // An old sheet waits for its posts: the first read holds about a day of the board, the rest comes after (core/store.js backfill)
  const go = () => {
    const have = K.fold(th).sheets.has(sid);
    if (!fresh && !have && !S.history && Date.now() - t0 < 20000) return setTimeout(go, 150);
    openFocus(th, sid);
    toApp({ type: "open", th, sid, title: FOCUS ? FOCUS.sheet.model().title : sid, found: have || fresh });
    wbTool();
  };
  go();
}
/* The app's native pen (projects/hive-board HiveBoard/NativeInk.swift, behind its hidden switch, off by default). The app draws the
 * stroke in flight itself, from the Pencil's coalesced and predicted touches, where the page says a pen writes; the page tells it
 * the tool and where the paper is ({type:"tool", pen, color, width, alpha, area, holes}, all in CSS pixels of the window), and
 * the finished points come back as wbPencil.stroke([[x, y, p, ms]...]) (the app's form; {x, y, p, t} objects work too), played
 * through the sheet's own down, move and up so the stroke is saved the way a Pencil's is. The times stand in for the hold timer,
 * which a replay never waits for: a pen that rested HOLD_MS before the lift (the app's last point is the lift) snaps to its shape.
 * It answers the points the stroke kept, or false (no page, not a pen, a selection up):
 * the app then stops taking strokes until the page sends the tool again. A real Pencil press where the app takes strokes is left
 * to the app (wbOwns), so a stroke is never saved twice. */
const WB_PID = 9999, WB_MAX = 20000, HOLD_MS = 500;
let wbNative = false, wbSent = null, wbSentAt = "", wbRaf = 0;
const wbIn = (x, y, r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
function wbOwns(e) {
  const m = wbSent;
  return !!(wbNative && m && m.pen && e.pointerType === "pen" && e.pointerId !== WB_PID && wbIn(e.clientX, e.clientY, m.area) && !m.holes.some(r => wbIn(e.clientX, e.clientY, r)));
}
function wbHex(v) {
  const el = h("span", { style: `position:absolute;visibility:hidden;color:${v}` }); (FOCUS ? FOCUS.page : document.body).append(el);
  const c = getComputedStyle(el).color; el.remove();
  const n = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
  return n ? "#" + n.slice(1, 4).map(x => (+x).toString(16).padStart(2, "0")).join("") : "#000000";
}
const wbBox = r => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
function wbToolNow() {
  if (!FOCUS || !wbNative) return { type: "tool", pen: false };
  const s = FOCUS.sheet, t = K.TOOL.t, sc = s.c.closest(".ink-focus-s"), r = s.c.getBoundingClientRect(), v = sc ? sc.getBoundingClientRect() : r;
  // the paper as far as it shows: the sheet inside its scroller, inside the window
  const area = [Math.max(r.left, v.left, 0), Math.max(r.top, v.top, 0), Math.min(r.right, v.right, innerWidth), Math.min(r.bottom, v.bottom, innerHeight)];
  const pen = !!s.th && (t === "pen" || t === "hl") && !s.sel && !s.drag && area[2] - area[0] > 20 && area[3] - area[1] > 20;
  if (!pen) return { type: "tool", pen: false };
  // where a Pencil does something else: the bars and menus over the paper, and the pictures, live blocks and buttons on it
  const over = [...FOCUS.page.children].filter(el => el !== sc && !el.contains(sc)), on = [...s.c.parentElement.querySelectorAll("a, button, input, .rc-im, .ink-emb, .ink-selm")];
  const holes = over.concat(on, [...document.querySelectorAll(".ink-tb, .ink-wb-pal")]).map(el => el.getBoundingClientRect())
    .filter(b => b.width > 0 && b.height > 0 && b.right > area[0] && b.left < area[2] && b.bottom > area[1] && b.top < area[3])
    .sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 16).map(wbBox);
  const hl = t === "hl", key = K.toolColour(t);
  return { type: "tool", pen: true, color: wbHex(hl ? (K.HLS[key] || K.HLS["hl-yellow"]) : (K.PENS[key] || K.PENS.ink)), width: Math.round(K.toolWidth(t) * r.width / W * 100) / 100, alpha: hl ? .45 : 1, area: area.map(Math.round), holes };
}
/** Tell the app the tool and the paper, when it changed (the next frame, so a burst of scrolls sends one). */
function wbTool(now) {
  if (!wbNative) return;
  const send = () => { wbRaf = 0; const m = wbToolNow(), j = JSON.stringify(m); if (j !== wbSentAt) { wbSent = m; wbSentAt = j; toApp(m); } };
  if (now) { cancelAnimationFrame(wbRaf); return send(); }
  wbRaf ||= requestAnimationFrame(send);
}
function wbWatch() {
  const re = () => wbTool();
  for (const t of ["ink:tool", "resize", "ink:focusclosed"]) addEventListener(t, re);
  addEventListener("scroll", re, { capture: true, passive: true });
  addEventListener("pointerup", re, { capture: true });   // a selection made or let go, a bar opened
  addEventListener("keyup", re, { capture: true });
  if (window.visualViewport) visualViewport.addEventListener("resize", re);
  new ResizeObserver(re).observe(document.documentElement);
}
function wbStroke(pts) {
  if (!wbNative || !FOCUS || !Array.isArray(pts) || !pts.length || pts.length > WB_MAX) return false;
  const s = FOCUS.sheet, t = K.TOOL.t;
  if (!s.th || (t !== "pen" && t !== "hl") || s.sel || s.drag) { wbTool(true); return false; }
  const ok = pts.map(q => Array.isArray(q) ? { x: q[0], y: q[1], p: q[2], t: q[3] } : q).filter(q => q && Number.isFinite(q.x) && Number.isFinite(q.y))
    .map(q => ({ x: q.x, y: q.y, p: Number.isFinite(q.p) ? Math.max(0, Math.min(1, q.p)) : .5, t: Number.isFinite(q.t) ? q.t : null }));
  // the app takes its pen back on a false answer: the tool goes again, even unchanged, so the next stroke is the app's once more
  const no = () => { wbSentAt = ""; wbTool(); return false; };
  if (!ok.length) return no();
  const ev = (q, b) => ({ pointerId: WB_PID, pointerType: "pen", isPrimary: true, button: 0, buttons: b, clientX: q.x, clientY: q.y, pressure: q.p, width: 1, height: 1,
    target: s.c, preventDefault() {}, stopPropagation() {}, getCoalescedEvents: () => [], getPredictedEvents: () => [] });
  s.down(ev(ok[0], 1));
  if (!s.cur || s.pid !== WB_PID) return no();
  let at = s.holdAt, since = ok[0].t;   // when the pen came to the place it rests at (the sheet's own hold() moves holdAt)
  for (const q of ok.slice(1)) { s.move(ev(q, 1)); if (s.holdAt !== at) { at = s.holdAt; since = q.t; } }
  const end = ok.at(-1).t;
  if (since != null && end != null && end - since >= HOLD_MS) s.snapNow();
  const n = s.cur.p.length;
  s.up(ev(ok.at(-1), 0));
  wbTool();
  return n;
}
function pencilDo(a, x, y) {
  if (!FOCUS) return false;
  const T = K.TOOL.t;
  if (wbPal && a !== "palette") palShut();
  if (a === "eraser") K.setTool("t", T === "eraser" ? (wbPrev && wbPrev !== "eraser" ? wbPrev : "pen") : "eraser");
  else if (a === "previous") K.setTool("t", wbPrev && wbPrev !== T ? wbPrev : T === "pen" ? "eraser" : "pen");
  else if (a === "palette") { wbPal ? palShut() : palOpen(x, y); }
  else return false;
  return true;
}
function palShut() { if (wbPal) { wbPal.ac.abort(); wbPal.el.remove(); wbPal = null; } }
function palOpen(x, y) {
  const ac = new AbortController();
  const el = h("div", { class: "ink-tb ink-wb-pal", "data-dock": "focus", role: "toolbar", "aria-label": "Pen" });
  wbPal = { el, ac };
  import("./toolbar.js").then(m => {
    if (wbPal?.el !== el) return;
    el.replaceChildren(...m.toolRow(FOCUS ? FOCUS.sheet.th : null, { dock: "focus" }));
    (FOCUS ? FOCUS.page : document.body).append(el);
    const r = el.getBoundingClientRect(), px = Number.isFinite(x) ? x : innerWidth / 2, py = Number.isFinite(y) ? y : innerHeight / 2;
    el.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, px - r.width / 2)) + "px";
    el.style.top = Math.max(8, Math.min(innerHeight - r.height - 8, py - r.height - 24)) + "px";
    // a pick closes it (after the button did its work); so does a touch anywhere else
    // (the colour well and its popover open in place: they leave the palette open)
    el.addEventListener("click", e => { const b = e.target.closest("button"); if (b && !b.closest("[data-u],.ink-csw,.ink-cpop")) setTimeout(palShut, 0); }, { signal: ac.signal });
    addEventListener("pointerdown", e => { if (!el.contains(e.target)) palShut(); }, { capture: true, signal: ac.signal });
    addEventListener("ink:focusclosed", palShut, { signal: ac.signal });
  }).catch(() => palShut());
}
