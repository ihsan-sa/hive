// Write text: the Pencil's handwriting anywhere over the chat goes into the Reply box (the person, thread 120515563c83:
// "Writing text on chat doesn't add it to sending box"). iPadOS Scribble turns handwriting into text only in a text field, so
// while the Write text tool is in hand and a Pencil has been used here, a clear text field (the pad) lies over the messages.
// Scribble writes into the pad; every change is mirrored into the composer (what was there, a space, then the pad's text), so
// the Reply box shows it and Send sends it. A finger still scrolls the chat and taps what is under the pad; a mouse or trackpad
// passes through. Writing on a sheet, drawing or circling: pick Pen, Highlighter or Select in the same row.
import { h } from "../core/dom.js";
import { can } from "../core/store.js";
import * as K from "./store.js";

const box = () => document.querySelector("#main .cm-msgs");
const field = () => document.querySelector("#main .cp .cp-t");
const thNow = () => { const b = box(), k = b && b.dataset.key || ""; return k.startsWith("m:") && k.length > 2 && can("post") ? k.slice(2) : null; };
let PAD = null, base = null, tick = 0, penAt = 0;

/** Copy the pad into the Reply box, after what the box held when the pad took focus. */
function mirror() {
  const t = field(); if (!t || base === null) return;
  const v = base + PAD.value;
  if (t.value !== v) { t.value = v; t.dispatchEvent(new Event("input", { bubbles: true })); }
}
function start() {
  const t = field(); const v = t ? t.value : "";
  base = v && !/\s$/.test(v) ? v + " " : v; PAD.value = "";
}
function end() { if (PAD) { if (PAD.value) mirror(); PAD.value = ""; } base = null; }

function make() {
  const p = h("textarea", { class: "ink-type", "data-ext": "", "data-key": "ink-type", "aria-label": "Write here with the Pencil: it goes in the Reply box",
    autocomplete: "off", autocapitalize: "sentences", spellcheck: "false", rows: 1 });
  p.addEventListener("focus", start);
  p.addEventListener("input", () => { if (base === null) start(); mirror(); });
  p.addEventListener("blur", end);
  // a finger: scroll the chat and tap through; the Pencil is left to Scribble (iOS tells them apart by touchType)
  let y0 = 0, x0 = 0, ly = 0, lt = 0, v = 0, moved = false, raf = 0;
  p.addEventListener("touchstart", e => {
    const t = e.changedTouches[0]; if (!t) return;
    if (t.touchType === "stylus") { penAt = performance.now(); return; }
    e.preventDefault(); cancelAnimationFrame(raf);
    x0 = t.clientX; y0 = ly = t.clientY; lt = performance.now(); v = 0; moved = false;
  }, { passive: false });
  p.addEventListener("touchmove", e => {
    const t = e.changedTouches[0]; if (!t || t.touchType === "stylus") return;
    e.preventDefault(); const b = box(); if (!b) return;
    const now = performance.now(), dy = ly - t.clientY;
    if (Math.hypot(t.clientX - x0, t.clientY - y0) > 8) moved = true;
    b.scrollTop += dy; v = dy / Math.max(1, now - lt); ly = t.clientY; lt = now;
  }, { passive: false });
  p.addEventListener("touchend", e => {
    const t = e.changedTouches[0]; if (!t || t.touchType === "stylus") return;
    e.preventDefault();
    // A finger tap lets go of the pad. Left focused after the Pencil wrote, the pad is an empty text field under the finger, and iOS
    // put its Paste bubble on the next tap whenever something had been copied (the person, 121221141593). A palm that lands while
    // the Pencil writes keeps it: Scribble is still in the word. Scribble focuses the pad again by itself on the next word.
    if (!moved) { if (document.activeElement === p && performance.now() - penAt > 600) p.blur(); tapThrough(t.clientX, t.clientY); return; }
    const b = box(); if (!b || Math.abs(v) < .05) return;
    let last = performance.now();
    const glide = now => { const dt = now - last; last = now; b.scrollTop += v * dt; v *= Math.pow(.95, dt / 16); if (Math.abs(v) > .02) raf = requestAnimationFrame(glide); };
    raf = requestAnimationFrame(glide);
  }, { passive: false });
  p.addEventListener("wheel", e => { const b = box(); if (b) { e.preventDefault(); b.scrollBy(e.deltaX, e.deltaY); } }, { passive: false });
  // a mouse or trackpad pointer goes through to the messages until a Pencil comes back
  p.addEventListener("pointermove", e => { if (e.pointerType === "mouse") p.setAttribute("data-pass", ""); });
  return p;
}
function tapThrough(x, y) {
  PAD.style.pointerEvents = "none";
  const el = document.elementFromPoint(x, y);
  PAD.style.pointerEvents = "";
  if (el && el !== PAD) { const c = el.closest("a,button,summary,label,[tabindex]") || el; c.click(); if (c.matches("input,textarea,[contenteditable]")) c.focus(); }
}
addEventListener("pointermove", e => { if (PAD && e.pointerType === "pen") { penAt = performance.now(); PAD.removeAttribute("data-pass"); } }, true);
addEventListener("pointerdown", e => { if (PAD && e.pointerType === "pen") { penAt = performance.now(); PAD.removeAttribute("data-pass"); } }, true);

/** Put the pad over the messages, or take it away, as the tool and the page say. */
export function sync() {
  const b = box(), want = !!(b && K.TOOL.t === "text" && K.TOOL.pencil && thNow() && !document.querySelector(".ink-focus") && field());
  if (!want) { if (PAD) { if (document.activeElement === PAD) PAD.blur(); PAD.remove(); PAD = null; } clearInterval(tick); tick = 0; return; }
  if (!PAD) PAD = make();
  const host = b.parentNode;
  if (PAD.parentNode !== host) host.append(PAD);
  const st = PAD.style, L = b.offsetLeft + "px", T = b.offsetTop + "px", W = b.clientWidth + "px", H = b.clientHeight + "px";
  if (st.left !== L) st.left = L; if (st.top !== T) st.top = T; if (st.width !== W) st.width = W; if (st.height !== H) st.height = H;
  if (!tick) tick = setInterval(sync, 700);   // the chat's redraws can move or swap the box under it
}
addEventListener("ink:tool", sync);
addEventListener("hashchange", () => setTimeout(sync, 0));
addEventListener("resize", sync);
