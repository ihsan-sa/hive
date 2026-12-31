// The pen's tools (thread 112515205dbf; design ~/designs/ink-chat/HANDOFF.md "Toolbar").
// Desktop: one Pen D button in the chat header; on, the tool row opens beside it and a strip under the header says what the
// pointer does now. iPad: once a Pencil has touched the chat, a floating row sits at the top right, folding to one nib after 3 s
// without a stroke. The Write page (sheet.js openFocus) docks the same row in its header.
// Keys: D pen on/off (a one-key shortcut, so it checks oneKey); while it is on, P pen, H highlighter, E eraser, S select,
// 1-8 colour (1-4 the highlighter's colours while it is in hand), ⌘Z / ⇧⌘Z, Esc off. A colour picked while something is
// selected recolours it (sheet.js select).
import { h } from "../core/dom.js";
import { can } from "../core/store.js";
import { oneKey } from "../core/onekey.js";
import { icon } from "../ui/icons.js";
import * as K from "./store.js";

const TOOLS = [["text", "Write text: handwriting goes in the Reply box", "scribble", ""], ["pen", "Pen", "pen", "P"], ["hl", "Highlighter", "highlighter", "H"], ["eraser", "Eraser", "eraser", "E"], ["lasso", "Select: circle or tap to move, copy, recolour or ask", "lasso", "S"]];
const COLS = [["ink", "Black"], ["blue", "Blue"], ["red", "Red"], ["green", "Green"], ["orange", "Orange"], ["purple", "Purple"], ["pink", "Pink"], ["teal", "Teal"]];
const SZS = ["Fine", "Medium", "Broad"];
const LMS = [["free", "Freeform: draw round it", "lasso"], ["box", "Boxed: drag a box", "marquee"]];
const HLC = [["hl-yellow", "Yellow highlighter"], ["hl-green", "Green highlighter"], ["hl-pink", "Pink highlighter"], ["hl-blue", "Blue highlighter"]];
/** The Write page's four quick colours: the four pen colours used last, most recent first (shown in the palette's order, so
 *  they don't jump about). The rest, and the sizes, are in the popover behind the colour button. */
const RK = "h2.ink.recent";
let RECENT = (() => { try { const v = JSON.parse(localStorage.getItem(RK)); if (Array.isArray(v)) { const ok = [...new Set(v.filter(k => K.PENS[k] && COLS.some(c => c[0] === k)))].slice(0, 4); if (ok.length === 4) return ok; } } catch (e) {} return ["ink", "blue", "red", "green"]; })();
function used(k) {
  if (!COLS.some(c => c[0] === k)) return;
  RECENT = [k, ...RECENT.filter(x => x !== k)].slice(0, 4);
  try { localStorage.setItem(RK, JSON.stringify(RECENT)); } catch (e) {}
}
const thNow = () => { const b = document.querySelector("#main .cm-msgs"), k = b && b.dataset.key || ""; return k.startsWith("m:") && k.length > 2 && can("post") ? k.slice(2) : null; };
const focusTh = () => { const f = document.querySelector(".ink-focus"); return f && f.dataset.th; };
const inkTh = () => focusTh() || thNow();

/** The tool row: Write text (once a Pencil has been used), Pen, Highlighter, Eraser, Select | eight colours (the highlighter's four
 *  while it is in hand) | Undo, Redo. dock: "head", "float" or "focus". */
export function toolRow(th, { dock = "head" } = {}) {
  const lm0 = LMS.find(x => x[0] === K.TOOL.lasso) || LMS[0];   // Select's button wears its mode from the start, as mark() keeps it: a redraw put the plain one back
  const t = ([k, label, ic, key]) => h("button", { type: "button", class: "ink-t", "data-t": k, "aria-label": label, title: key ? `${label} (${key})` : label, "aria-pressed": String(shownT() === k),
    style: `--c:${toolCss()}`, "data-lm": k === "lasso" ? lm0[0] : null, onclick: () => pick(k) }, icon(k === "lasso" ? lm0[2] : ic));
  const hl = K.TOOL.t === "hl";
  const c = ([k, label], i) => h("button", { type: "button", class: "ink-sw", "data-c": k, "aria-label": label, title: `${label} (${i + 1})`, "aria-pressed": String(K.TOOL.c === k), hidden: hl ? "" : null, style: `--c:${K.PENS[k]}`, onclick: () => colour(k) });
  const hc = ([k, label], i) => h("button", { type: "button", class: "ink-sw", "data-hc": k, "aria-label": label, title: `${label} (${i + 1})`, "aria-pressed": String(K.TOOL.hc === k), hidden: hl ? null : "", style: `--c:${K.HLS[k]}`, onclick: () => colour(k) });
  const u = (k, label, ic, key) => h("button", { type: "button", class: "ink-t", "data-u": k, "aria-label": label, title: `${label} (${key})`, disabled: (k === "undo" ? K.canUndo(th) : K.canRedo(th)) ? null : "", onclick: () => { k === "undo" ? K.undo(inkTh() || th) : K.redo(inkTh() || th); } }, icon(ic));
  // the pen's and the highlighter's three sizes, while one of them is in hand; the lasso's two modes, while it is
  const sz = (label, i) => h("button", { type: "button", class: "ink-sz", "data-sz": i, "aria-label": label, title: label, "aria-pressed": String(szOf() === i), style: `--c:${toolCss()}`, onclick: () => size(i) });
  const lm = ([k, label, ic]) => h("button", { type: "button", class: "ink-t ink-lm", "data-lm": k, "aria-label": label, title: label, "aria-pressed": String(K.TOOL.lasso === k), onclick: () => { K.setTool("lasso", k); if (K.TOOL.t !== "lasso") pick("lasso"); } }, icon(ic));
  const t0 = shownT(), szs = () => h("span", { class: "ink-szs", role: "group", "aria-label": "Size", hidden: t0 === "pen" || t0 === "hl" ? null : "" }, ...SZS.map(sz));
  const sws = q => { const g = h("span", { class: "ink-sws", role: "group", "aria-label": "Colour", "data-quick": q ? "" : null }, ...COLS.map(c), ...HLC.map(hc));
    if (q) for (const b of g.querySelectorAll(".ink-sw[data-c]")) b.hidden = hl || !RECENT.includes(b.dataset.c);   // the quick four from the start, as mark() keeps them
    return g; };
  // the Write page: four quick colours, then the colour button with all eight and the sizes behind it. The strip in a chat and the
  // floating row have the whole row and the colour button: the width shows one or the other (.ink-on and data-dock=float in components.css)
  const colours = dock === "focus" ? [sws(true), cmore(sws, szs)] : [sws(false), szs(), cmore(sws, szs)];
  return [...TOOLS.filter(x => x[0] !== "text" || K.TOOL.pencil).map(t),   // Write text needs a Pencil (ink/type.js)
    h("span", { class: "ink-lms", role: "group", "aria-label": "Select", hidden: t0 === "lasso" ? null : "" }, ...LMS.map(lm)),
    h("hr"), ...colours, h("hr"),
    // Photo, on the Write page: the camera or the photo library on an iPad, a file on a computer (a paste or a drop works too)
    ...(dock === "focus" ? [h("button", { type: "button", class: "ink-t", "data-a": "photo", "aria-label": "Photo", title: "Put in a photo or picture (or paste or drop one)",
      onclick: () => import("./sheet.js").then(m => { const s = m.focusSheet(); if (s) s.pickPhoto(s.viewMid()); }) }, icon("image"))] : []),
    u("undo", "Undo", "undo", "⌘Z"), u("redo", "Redo", "redo", "⇧⌘Z")];
}
/** The colour button and its popover: all eight colours (the highlighter's four while it is in hand) and the sizes. A pick
 *  in it closes it; so do Escape and a touch outside. */
function cmore(sws, szs) {
  const pop = h("div", { class: "ink-cpop", role: "dialog", "aria-label": "Colours and sizes", hidden: "" }, sws(false), szs());
  const b = h("button", { type: "button", class: "ink-csw", "aria-label": "More colours and sizes", title: "More colours and sizes", "aria-haspopup": "dialog", "aria-expanded": "false" });
  { const hl = K.TOOL.t === "hl"; b.style.setProperty("--c", hl ? K.HLS[K.TOOL.hc] : K.PENS[K.TOOL.c]); b.toggleAttribute("data-cur", !hl && !RECENT.includes(K.TOOL.c)); }   // as mark() keeps it
  const w = h("span", { class: "ink-cw", "data-key": "cw", "data-own": "", "data-sig": "cw" }, b, pop);   // its own: a chat that redraws would shut it under the finger; mark() keeps it right
  let ac = null;
  const shut = (back = false) => { if (pop.hidden) return; pop.hidden = true; b.setAttribute("aria-expanded", "false"); ac?.abort(); ac = null; if (back) b.focus({ preventScroll: true }); };
  const open = () => {
    pop.hidden = false; b.setAttribute("aria-expanded", "true"); ac = new AbortController();
    addEventListener("pointerdown", e => { if (!w.contains(e.target)) shut(); }, { capture: true, signal: ac.signal });
    addEventListener("keydown", e => { if (!w.isConnected) shut(); else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(true); } }, { capture: true, signal: ac.signal });
    addEventListener("resize", () => { if (!b.getClientRects().length) shut(); }, { signal: ac.signal });   // turned or widened: the whole row is back
    (pop.querySelector(".ink-sw[aria-pressed=true]:not([hidden])") || pop.querySelector(".ink-sw:not([hidden])"))?.focus({ preventScroll: true });
  };
  b.onclick = () => pop.hidden ? open() : shut();
  pop.addEventListener("click", e => { if (e.target.closest(".ink-sw,.ink-sz")) { const byKey = e.detail === 0; setTimeout(() => shut(byKey), 0); } });
  return w;
}
function pick(k) {
  // on the Write page tapping Select again swaps freeform and boxed (its button wears the mode), so the pen bar keeps one width
  // whatever is in hand: two mode buttons coming and going moved every tool under the finger and could wrap the dock
  // (so do a narrow chat's strip and floating row, which have no room for them either)
  const lms = [...document.querySelectorAll(".ink-on .ink-lms, .ink-tb[data-dock=float] .ink-lms")];
  if (k === "lasso" && K.TOOL.t === "lasso" && (document.querySelector(".ink-focus-tb .ink-t[data-t=lasso]") || document.body.hasAttribute("data-ink-over") || lms.length && !lms.some(e => e.getClientRects().length))) { K.setTool("lasso", K.TOOL.lasso === "box" ? "free" : "box"); return; }
  // the eraser and select are one-shot from the colour's point of view; picking a tool turns the pen on (a mouse needs it to draw)
  K.setTool("t", k);
  if (k !== "text" && !K.TOOL.pen && !K.TOOL.pencil && !focusTh()) pen(true);
  wake();
}
/** A colour: with something selected on a sheet it recolours that (the sheet takes the event); otherwise the pen (or the
 *  highlighter, for its own colours) takes it, and the eraser or select gives way to the pen. */
function colour(k) {
  const hl = !!K.HLS[k];
  if (!dispatchEvent(new CustomEvent("ink:colour", { detail: { k }, cancelable: true }))) { wake(); return; }
  if (!hl) used(k);
  if (hl) { K.setTool("hc", k); if (K.TOOL.t !== "hl") K.setTool("t", "hl"); }
  else { K.setTool("c", k); if (K.TOOL.t !== "pen" && K.TOOL.t !== "hl") K.setTool("t", "pen"); else if (K.TOOL.t === "hl") K.setTool("hc", K.colourFor("hl", k)); }
  wake();
}
const szOf = () => K.TOOL.sz[K.TOOL.t === "hl" ? "hl" : "pen"];
// Write text with no Pencil writes as the pen (sheet.js draws any tool but the eraser, select and highlighter as the pen), and it is
// the tool a page starts with: the bar shows the pen in hand then, with its sizes, rather than no tool at all
const shownT = () => K.TOOL.t === "text" && !K.TOOL.pencil ? "pen" : K.TOOL.t;
/** A size dot: the pen's (or the highlighter's, while it is in hand) line width. */
function size(i) {
  const k = K.TOOL.t === "hl" ? "hl" : "pen";
  K.setTool("sz", { ...K.TOOL.sz, [k]: i });
  if (K.TOOL.t !== "pen" && K.TOOL.t !== "hl") K.setTool("t", "pen");
  wake();
}
const toolCss = () => K.TOOL.t === "eraser" || K.TOOL.t === "lasso" || shownT() === "text" ? "var(--ink)" : K.TOOL.t === "hl" ? K.HLS[K.TOOL.hc] : K.PENS[K.TOOL.c];

/** Pen on or off: a mouse draws on the chat only while it is on. */
export function pen(on = !K.TOOL.pen) {
  if (on === K.TOOL.pen) return;
  if (on) K.setInkOff(false);   // nobody draws what they can't see
  if (on && K.TOOL.t === "text") K.setTool("t", "pen");   // a mouse can't write text by hand: the pen is on to draw
  K.setTool("pen", on);
  if (on) document.body.setAttribute("data-ink-pen", ""); else document.body.removeAttribute("data-ink-pen");
}
/** The header's Pen button (comms.js head). */
export function penButton() {
  return h("button", { type: "button", class: "btn ink-pen", "data-size": "s", "aria-pressed": String(K.TOOL.pen), title: "Pen: draw on the messages, circle something to ask about it (D)", onclick: () => pen() },
    icon("pen"), h("span", { class: "ink-pen-l" }, "Pen"), h("kbd", {}, "D"));
}
/** Beside it, in a chat with drawings on its messages: hide them all, show them again. Sheets in posts stay. */
export function inkEyeButton(th) {
  const b = h("button", { type: "button", class: "btn ink-eye", "data-kind": "icon", onclick: () => { const off = !K.inkOff(); if (off) pen(false); K.setInkOff(off); } }, icon("eye"), icon("eye-off"));
  eyeState(b, th); return b;
}
function eyeState(b, th) {
  const off = K.inkOff(), say = off ? "Show drawings on messages" : "Hide drawings on messages";
  b.hidden = !K.hasDrawings(th); b.toggleAttribute("data-off", off); b.setAttribute("aria-label", say); b.title = say;
}
/** The strip under the header while the pen is on: the tool row, then what the pointer does now. (The design put the row in the
 *  header itself; a 390 px header has no room for it, so it rides in this strip at every width.) */
export function penStrip(th) {
  return h("div", { class: "ink-on", "data-key": "ink-on" },
    h("div", { class: "ink-tb", "data-dock": "head", role: "toolbar", "aria-label": "Pen" }, ...toolRow(th, { dock: "head" })),
    h("span", { class: "ink-on-say", role: "status" }, "Draw anywhere in the chat · circle something to ask about it"),
    h("span", { class: "ink-on-k" }, h("kbd", {}, "D"), " or ", h("kbd", {}, "Esc"), " to read again"));
}

// Every toolbar on the page shows the same state: re-marked on each change rather than re-rendered.
function mark() {
  const th = inkTh();
  const hl = K.TOOL.t === "hl";
  for (const b of document.querySelectorAll(".ink-t[data-t]")) { b.setAttribute("aria-pressed", String(shownT() === b.dataset.t)); b.style.setProperty("--c", toolCss()); }
  for (const b of document.querySelectorAll(".ink-sw[data-c]")) { b.setAttribute("aria-pressed", String(K.TOOL.c === b.dataset.c)); b.hidden = hl || (!!b.parentNode.closest("[data-quick]") && !RECENT.includes(b.dataset.c)); }
  // the colour button shows the colour in hand, ringed, when it isn't one of the quick four in sight (a phone shows none of them)
  const cur = hl ? K.HLS[K.TOOL.hc] : K.PENS[K.TOOL.c], off = hl || !RECENT.includes(K.TOOL.c);
  for (const b of document.querySelectorAll(".ink-csw")) { b.style.setProperty("--c", cur); b.toggleAttribute("data-cur", off && !hl); }
  // with Select in hand, its button shows the mode it is in (on the Write page and in a narrow chat, a second tap swaps them)
  for (const b of document.querySelectorAll(".ink-focus-tb .ink-t[data-t=lasso], .ink-on .ink-t[data-t=lasso], .ink-tb[data-dock=float] .ink-t[data-t=lasso]")) { const m = LMS.find(x => x[0] === K.TOOL.lasso) || LMS[0]; if (b.dataset.lm !== m[0]) { b.dataset.lm = m[0]; b.replaceChildren(icon(m[2])); } }
  for (const b of document.querySelectorAll(".ink-sw[data-hc]")) { b.setAttribute("aria-pressed", String(K.TOOL.hc === b.dataset.hc)); b.hidden = !hl; }
  for (const g of document.querySelectorAll(".ink-szs")) g.hidden = shownT() !== "pen" && shownT() !== "hl";
  for (const b of document.querySelectorAll(".ink-sz")) { b.setAttribute("aria-pressed", String(szOf() === +b.dataset.sz)); b.style.setProperty("--c", toolCss()); }
  for (const g of document.querySelectorAll(".ink-lms")) g.hidden = K.TOOL.t !== "lasso";
  for (const b of document.querySelectorAll(".ink-lm")) b.setAttribute("aria-pressed", String(K.TOOL.lasso === b.dataset.lm));
  for (const b of document.querySelectorAll(".ink-t[data-u]")) b.disabled = !th || !(b.dataset.u === "undo" ? K.canUndo(th) : K.canRedo(th));
  for (const b of document.querySelectorAll(".ink-pen")) b.setAttribute("aria-pressed", String(K.TOOL.pen));
  for (const b of document.querySelectorAll(".ink-eye")) eyeState(b, th);
  document.body.toggleAttribute("data-ink-off", K.inkOff());
  if (K.TOOL.pen) document.body.setAttribute("data-ink-pen", ""); else document.body.removeAttribute("data-ink-pen");
  document.body.dataset.inkTool = K.TOOL.t;
  // a chat's strip drawn before the Pencil's first touch gets its Write text now, not at the chat's next redraw
  if (K.TOOL.pencil) for (const r of document.querySelectorAll(".ink-on .ink-tb")) if (!r.querySelector(":scope>[data-t=text]")) r.prepend(toolRow(th)[0]);
  float();
}
addEventListener("ink:tool", mark);
addEventListener("ink:change", () => { mark(); wake(); });
addEventListener("hashchange", () => setTimeout(() => { if (!thNow()) pen(false); float(); }, 0));   // after the page has moved

if (typeof document !== "undefined" && document.body) document.body.toggleAttribute("data-ink-off", K.inkOff());

// ---------- iPad: the floating row ----------
let FL = null, foldT = 0;
function float() {
  const want = K.TOOL.pencil && thNow() && !focusTh();   // out of sight while the chat's own strip is in reach (components.css)
  if (!want) { if (FL) { FL.remove(); FL = null; over(); } return; }
  if (FL && FL.isConnected) return;
  FL = h("div", { class: "ink-tb", "data-dock": "float", role: "toolbar", "aria-label": "Pen" }, ...toolRow(thNow(), { dock: "float" }));
  FL.addEventListener("click", e => { if (FL && FL.hasAttribute("data-collapsed")) { e.stopPropagation(); e.preventDefault(); wake(); } }, true);
  document.body.append(FL);
  wake(); over();
}
/** Does a file, an agent's page, a sheet or the files card lie over the chat's own strip? Then the floating row is the one to use (body[data-ink-over]). */
let SEEN = [], SIZES = null;
function over() {
  if (typeof ResizeObserver === "undefined") return;
  const s = FL && document.querySelector(".ink-on .ink-tb"), ps = s ? [...document.querySelectorAll(".pv, body>.panel")] : [], rs = ps.map(p => p.getBoundingClientRect());
  const on = rs.length > 0 && [...s.querySelectorAll("button")].some(b => { const q = b.getBoundingClientRect(); return q.width > 0 && rs.some(r => Math.min(q.right, r.right) - Math.max(q.left, r.left) > 2 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 2); });
  if (on !== document.body.hasAttribute("data-ink-over")) { document.body.toggleAttribute("data-ink-over", on); if (on) wake(); }
  if (!SIZES) {   // asked again when the strip or a panel comes, goes, is dragged wider or has slid in, and when the chat gets another width (the sidebar pinned)
    SIZES = new ResizeObserver(over);
    const m = new MutationObserver(over);
    m.observe(document.body, { attributeFilter: ["data-pv", "data-pv-full", "data-panel"] });
    m.observe(document.documentElement, { attributeFilter: ["data-has-inkon", "data-has-pvauto", "data-has-tophid"] });
    addEventListener("resize", over);
    document.addEventListener("animationend", e => { if (FL && e.target.matches(".pv, .panel")) over(); });
  }
  const now = s ? [s, s.closest(".ink-on"), ...ps] : [];
  if (now.length !== SEEN.length || now.some((e, i) => e !== SEEN[i])) { SIZES.disconnect(); SEEN = now; now.forEach(e => SIZES.observe(e)); }
}
/** Open the floating row and fold it again 3 s later. */
function wake() {
  if (!FL) return;
  FL.removeAttribute("data-collapsed"); clearTimeout(foldT);
  foldT = setTimeout(() => { if (!FL) return; if (FL.querySelector(".ink-cpop:not([hidden])")) wake(); else if (!FL.matches(":hover,:focus-within")) FL.setAttribute("data-collapsed", ""); }, 3000);   // not while its colours are open
}

// ---------- keys ----------
// Escape does one thing: it turns the pen off only when it did nothing else. What closes on Escape sits all over the app and seldom marks the key as
// used, so the page itself is asked: from the key's way down (keys, below) to its last listener on the way back up, did anything on it change?
// Only a key the person pressed counts: the browser's Back shuts a menu with an Escape of its own (ui/backclose.js), and the pen stays on.
let escEnd = null;
function escWatch(e) {
  const real = r => r.type === "childList" || r.target.getAttribute(r.attributeName) !== r.oldValue;   // the same value set again is no change
  let did = false;
  const m = new MutationObserver(l => { did = did || l.some(real); });
  m.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true });
  if (escEnd) removeEventListener("keydown", escEnd);
  addEventListener("keydown", escEnd = x => {   // added now, so it runs after every listener that was there
    removeEventListener("keydown", escEnd); escEnd = null;
    did = did || m.takeRecords().some(real); m.disconnect();
    if (x === e && !did && !e.defaultPrevented && K.TOOL.pen) { e.preventDefault(); pen(false); }
  });
  setTimeout(() => m.disconnect());   // a key somebody stopped never gets there
}
addEventListener("keydown", e => {
  if (e.defaultPrevented || e.altKey || document.querySelector("dialog[open]")) return;
  const focus = !!focusTh(), th = inkTh();
  if (!th) return;
  const mod = e.metaKey || e.ctrlKey, typing = !!(e.target && e.target.closest && e.target.closest("input,textarea,select,[contenteditable]"));
  if (mod && !typing && (K.TOOL.pen || focus) && e.key.toLowerCase() === "z") {
    e.preventDefault(); e.shiftKey ? K.redo(th) : K.undo(th); return;
  }
  if (e.key === "Escape") { if (e.isTrusted && K.TOOL.pen && !focus && (!typing || e.target.closest(".cp-t")) && !mod && !e.repeat && !e.isComposing && !document.querySelector(".ink-bubble")) escWatch(e); return; }
  if (mod || e.key.length !== 1) return;
  if (!oneKey(e)) return;
  const k = e.key.toLowerCase();
  if (k === "d" && !focus) { e.preventDefault(); pen(); return; }
  if (!K.TOOL.pen && !focus) return;
  const tool = { p: "pen", h: "hl", e: "eraser", s: "lasso" }[k];
  if (tool) { e.preventDefault(); pick(tool); return; }
  const set = K.TOOL.t === "hl" ? HLC : COLS;
  if (/^[1-9]$/.test(k) && +k <= set.length) { e.preventDefault(); colour(set[+k - 1][0]); }
}, true);
