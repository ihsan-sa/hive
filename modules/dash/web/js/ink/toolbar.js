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
const thNow = () => { const b = document.querySelector("#main .cm-msgs"), k = b && b.dataset.key || ""; return k.startsWith("m:") && k.length > 2 && can("post") ? k.slice(2) : null; };
const focusTh = () => { const f = document.querySelector(".ink-focus"); return f && f.dataset.th; };
const inkTh = () => focusTh() || thNow();

/** The tool row: Write text (once a Pencil has been used), Pen, Highlighter, Eraser, Select | eight colours (the highlighter's four
 *  while it is in hand) | Undo, Redo. dock: "head", "float" or "focus". */
export function toolRow(th, { dock = "head" } = {}) {
  const t = ([k, label, ic, key]) => h("button", { type: "button", class: "ink-t", "data-t": k, "aria-label": label, title: key ? `${label} (${key})` : label, "aria-pressed": String(K.TOOL.t === k),
    style: `--c:${toolCss()}`, onclick: () => pick(k) }, icon(ic));
  const hl = K.TOOL.t === "hl";
  const c = ([k, label], i) => h("button", { type: "button", class: "ink-sw", "data-c": k, "aria-label": label, title: `${label} (${i + 1})`, "aria-pressed": String(K.TOOL.c === k), hidden: hl ? "" : null, style: `--c:${K.PENS[k]}`, onclick: () => colour(k) });
  const hc = ([k, label], i) => h("button", { type: "button", class: "ink-sw", "data-hc": k, "aria-label": label, title: `${label} (${i + 1})`, "aria-pressed": String(K.TOOL.hc === k), hidden: hl ? null : "", style: `--c:${K.HLS[k]}`, onclick: () => colour(k) });
  const u = (k, label, ic, key) => h("button", { type: "button", class: "ink-t", "data-u": k, "aria-label": label, title: `${label} (${key})`, disabled: (k === "undo" ? K.canUndo(th) : K.canRedo(th)) ? null : "", onclick: () => { k === "undo" ? K.undo(inkTh() || th) : K.redo(inkTh() || th); } }, icon(ic));
  // the pen's and the highlighter's three sizes, while one of them is in hand; the lasso's two modes, while it is
  const sz = (label, i) => h("button", { type: "button", class: "ink-sz", "data-sz": i, "aria-label": label, title: label, "aria-pressed": String(szOf() === i), style: `--c:${toolCss()}`, onclick: () => size(i) });
  const lm = ([k, label, ic]) => h("button", { type: "button", class: "ink-t ink-lm", "data-lm": k, "aria-label": label, title: label, "aria-pressed": String(K.TOOL.lasso === k), onclick: () => { K.setTool("lasso", k); if (K.TOOL.t !== "lasso") pick("lasso"); } }, icon(ic));
  const t0 = K.TOOL.t;
  return [...TOOLS.filter(x => x[0] !== "text" || K.TOOL.pencil).map(t),   // Write text needs a Pencil (ink/type.js)
    h("span", { class: "ink-lms", role: "group", "aria-label": "Select", hidden: t0 === "lasso" ? null : "" }, ...LMS.map(lm)),
    h("hr"), h("span", { class: "ink-sws", role: "group", "aria-label": "Colour" }, ...COLS.map(c), ...HLC.map(hc)),
    h("span", { class: "ink-szs", role: "group", "aria-label": "Size", hidden: t0 === "pen" || t0 === "hl" ? null : "" }, ...SZS.map(sz)), h("hr"),
    // Photo, on the Write page: the camera or the photo library on an iPad, a file on a computer (a paste or a drop works too)
    ...(dock === "focus" ? [h("button", { type: "button", class: "ink-t", "data-a": "photo", "aria-label": "Photo", title: "Put in a photo or picture (or paste or drop one)",
      onclick: () => import("./sheet.js").then(m => { const s = m.focusSheet(); if (s) s.pickPhoto(s.viewMid()); }) }, icon("image"))] : []),
    u("undo", "Undo", "undo", "⌘Z"), u("redo", "Redo", "redo", "⇧⌘Z")];
}
function pick(k) {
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
  if (hl) { K.setTool("hc", k); if (K.TOOL.t !== "hl") K.setTool("t", "hl"); }
  else { K.setTool("c", k); if (K.TOOL.t !== "pen" && K.TOOL.t !== "hl") K.setTool("t", "pen"); else if (K.TOOL.t === "hl") K.setTool("hc", K.colourFor("hl", k)); }
  wake();
}
const szOf = () => K.TOOL.sz[K.TOOL.t === "hl" ? "hl" : "pen"];
/** A size dot: the pen's (or the highlighter's, while it is in hand) line width. */
function size(i) {
  const k = K.TOOL.t === "hl" ? "hl" : "pen";
  K.setTool("sz", { ...K.TOOL.sz, [k]: i });
  if (K.TOOL.t !== "pen" && K.TOOL.t !== "hl") K.setTool("t", "pen");
  wake();
}
const toolCss = () => K.TOOL.t === "eraser" || K.TOOL.t === "lasso" || K.TOOL.t === "text" ? "var(--ink)" : K.TOOL.t === "hl" ? K.HLS[K.TOOL.hc] : K.PENS[K.TOOL.c];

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
  for (const b of document.querySelectorAll(".ink-t[data-t]")) { b.setAttribute("aria-pressed", String(K.TOOL.t === b.dataset.t)); b.style.setProperty("--c", toolCss()); }
  for (const b of document.querySelectorAll(".ink-sw[data-c]")) { b.setAttribute("aria-pressed", String(K.TOOL.c === b.dataset.c)); b.hidden = hl; }
  for (const b of document.querySelectorAll(".ink-sw[data-hc]")) { b.setAttribute("aria-pressed", String(K.TOOL.hc === b.dataset.hc)); b.hidden = !hl; }
  for (const g of document.querySelectorAll(".ink-szs")) g.hidden = K.TOOL.t !== "pen" && K.TOOL.t !== "hl";
  for (const b of document.querySelectorAll(".ink-sz")) { b.setAttribute("aria-pressed", String(szOf() === +b.dataset.sz)); b.style.setProperty("--c", toolCss()); }
  for (const g of document.querySelectorAll(".ink-lms")) g.hidden = K.TOOL.t !== "lasso";
  for (const b of document.querySelectorAll(".ink-lm")) b.setAttribute("aria-pressed", String(K.TOOL.lasso === b.dataset.lm));
  for (const b of document.querySelectorAll(".ink-t[data-u]")) b.disabled = !th || !(b.dataset.u === "undo" ? K.canUndo(th) : K.canRedo(th));
  for (const b of document.querySelectorAll(".ink-pen")) b.setAttribute("aria-pressed", String(K.TOOL.pen));
  for (const b of document.querySelectorAll(".ink-eye")) eyeState(b, th);
  document.body.toggleAttribute("data-ink-off", K.inkOff());
  if (K.TOOL.pen) document.body.setAttribute("data-ink-pen", ""); else document.body.removeAttribute("data-ink-pen");
  document.body.dataset.inkTool = K.TOOL.t;
  float();
}
addEventListener("ink:tool", mark);
addEventListener("ink:change", () => { mark(); wake(); });
addEventListener("hashchange", () => setTimeout(() => { if (!thNow()) pen(false); float(); }, 0));   // after the page has moved

if (typeof document !== "undefined" && document.body) document.body.toggleAttribute("data-ink-off", K.inkOff());

// ---------- iPad: the floating row ----------
let FL = null, foldT = 0;
function float() {
  const want = K.TOOL.pencil && thNow() && !focusTh();
  if (!want) { if (FL) { FL.remove(); FL = null; } return; }
  if (FL && FL.isConnected) return;
  FL = h("div", { class: "ink-tb", "data-dock": "float", role: "toolbar", "aria-label": "Pen" }, ...toolRow(thNow(), { dock: "float" }));
  FL.addEventListener("click", e => { if (FL && FL.hasAttribute("data-collapsed")) { e.stopPropagation(); e.preventDefault(); wake(); } }, true);
  document.body.append(FL);
  wake();
}
/** Open the floating row and fold it again 3 s later. */
function wake() {
  if (!FL) return;
  FL.removeAttribute("data-collapsed"); clearTimeout(foldT);
  foldT = setTimeout(() => { if (FL && !FL.matches(":hover,:focus-within")) FL.setAttribute("data-collapsed", ""); }, 3000);
}

// ---------- keys ----------
addEventListener("keydown", e => {
  if (e.defaultPrevented || e.altKey || document.querySelector("dialog[open]")) return;
  const focus = !!focusTh(), th = inkTh();
  if (!th) return;
  const mod = e.metaKey || e.ctrlKey, typing = !!(e.target && e.target.closest && e.target.closest("input,textarea,select,[contenteditable]"));
  if (mod && !typing && (K.TOOL.pen || focus) && e.key.toLowerCase() === "z") {
    e.preventDefault(); e.shiftKey ? K.redo(th) : K.undo(th); return;
  }
  if (mod || e.key.length !== 1 && e.key !== "Escape") return;
  if (e.key === "Escape") { if (K.TOOL.pen && !focus && !typing && !document.querySelector(".ink-bubble")) { e.preventDefault(); e.stopPropagation(); pen(false); } return; }
  if (!oneKey(e)) return;
  const k = e.key.toLowerCase();
  if (k === "d" && !focus) { e.preventDefault(); pen(); return; }
  if (!K.TOOL.pen && !focus) return;
  const tool = { p: "pen", h: "hl", e: "eraser", s: "lasso" }[k];
  if (tool) { e.preventDefault(); pick(tool); return; }
  const set = K.TOOL.t === "hl" ? HLC : COLS;
  if (/^[1-9]$/.test(k) && +k <= set.length) { e.preventDefault(); colour(set[+k - 1][0]); }
}, true);
