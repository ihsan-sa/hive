// Ink over the chat (thread 112515205dbf; design ~/designs/ink-chat/HANDOFF.md §2-4).
// A Pencil draws anywhere over the messages, always; a mouse or trackpad draws only with the pen on (Pen D in the header);
// a finger never draws here, it scrolls. Each stroke belongs to the message under it (sheet m-<postid>, in that message's
// units: 800 across its width, from its top-left), so it scrolls with the message and goes in the next send as that
// message's ink. A closed loop shows the bubble: Ask about this, Side chat, Clear. Reading, selecting, scrolling, pins and
// links are untouched while the pen is off: the layer takes no pointer at all.
import { h, s } from "../core/dom.js";
import { S, can } from "../core/store.js";
import { button } from "../ui/kit.js";
import { here, boxSideChat } from "../ui/sidechat.js";
import { W } from "./grammar.js";
import * as K from "./store.js";
import { inkLayerSvg, agHit, keepGone } from "./sheet.js";
import { outline, isLoop, bbox, snapShape, nearStroke } from "./draw.js";
import { findIn, frameOf, zoomOf } from "./snap.js";
import "./toolbar.js";   // the keys and the iPad row
import { sync as typeSync } from "./type.js";   // Write text: the Pencil writes into the Reply box

const NO_START = "a,button,input,textarea,select,summary,label,iframe,video,audio,[contenteditable],.ink-sheet,.ink-bubble,.cp,.sc-pin,[data-ink-skip]";
const box = () => document.querySelector("#main .cm-msgs");
const layerEl = () => document.querySelector("#main .ink-over");
/** The chat the messages box shows, if the person can write in it. */
function chatTh() {
  const b = box(); if (!b || !can("post")) return null;
  const k = b.dataset.key || ""; return k.startsWith("m:") ? k.slice(2) : null;
}
const artOf = id => { const b = box(); return b && b.querySelector(`article.msg[data-key="${CSS.escape(id)}"]`); };
/** The message a point belongs to: the one under it, else the nearest one level with it (its margins), within 48 px. */
function artAt(x, y) {
  const b = box(); if (!b) return null;
  let best = null, d = 49;
  for (const a of b.querySelectorAll("article.msg")) {
    const r = a.getBoundingClientRect(); if (r.bottom < y - 60 || r.top > y + 60) continue;
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (dy < d && S.byId[a.dataset.key]) { d = dy; best = a; if (!dy && x >= r.left && x <= r.right) break; }
  }
  return best;
}

// ---------- drawing ----------
let cur = null;   // {th, sid, art, id, t, c, w, p, lasso, erase, pid, x0, y0, t0, moved, live, holdT, holdAt, snap, stylus}
let stylusAt = 0;
// The message the pen is on and where its top stood when it came down: the chat holds it there while the pen writes or rubs, and for the
// pause between two strokes, instead of following a new message (views/comms.js heldOpen). 8 s: a pen down that long without a move has lost its lift.
let HAND = null;
const handOn = art => { const h = inkHand(); if (!h || h.key !== art.dataset.key) HAND = { key: art.dataset.key, top: art.getBoundingClientRect().top }; HAND.at = performance.now(); };
export const inkDown = () => !!cur && !!HAND && performance.now() - HAND.at < 8000;
export const inkHand = () => HAND && performance.now() - HAND.at < (cur ? 8000 : 2000) ? HAND : null;
/** The reader went elsewhere (a scroll, a send, a jump): nothing is held, unless the pen is down. */
export const inkLetGo = () => { if (!inkDown()) HAND = null; };
// the frame's place is read once a stroke, not on every point: each read made the browser lay the page out again (k3335). A
// scroll, a resize or any change that redraws the ink (draw below) reads it afresh.
const frameRect = art => { if (cur && cur.art === art) return cur.fr || (cur.fr = frameOf(art).getBoundingClientRect()); return frameOf(art).getBoundingClientRect(); };
const unitPt = (art, e) => { const r = frameRect(art), k = W / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, e.pointerType === "pen" ? e.pressure : .5]; };
const wants = e => K.TOOL.t !== "text" && (e.pointerType === "pen" || (e.pointerType === "mouse" && K.TOOL.pen && e.button === 0));

document.addEventListener("pointerdown", e => {
  if (e.pointerType === "pen" && !K.TOOL.pencil) K.setTool("pencil", true);   // with Write text in hand, this brings the pad (ink/type.js)
  // a stroke whose lift never came (the capture went with a redraw, the browser took the touch) ends here, so the chat can't go
  // deaf to the pen (the person, 113021176091: "stops working or writing temporarily"); the same pointer pressing again means its lift was missed
  if (cur && wants(e) && (e.pointerId === cur.pid || performance.now() - cur.t0 > 50)) up({ pointerId: cur.pid, pointerType: e.pointerType, clientX: -1e4, clientY: -1e4 });
  if (cur || !wants(e) || !e.target.closest) return;
  if (!e.target.closest("#main .cm-msgs") || e.target.closest(NO_START)) return;
  const th = chatTh(), art = th && artAt(e.clientX, e.clientY); if (!art) return;
  if (e.pointerType === "pen" && !K.TOOL.pencil) K.setTool("pencil", true);
  closeBubble(); K.handMoved();   // redraws nobody asked for wait while the pen is on the chat (app.js schedule): one under a stroke stalled it
  e.preventDefault();   // no text selection, no focus change; a mouse click still follows a tap, a Pencil's is made on pointerup
  const sid = "m-" + art.dataset.key, t = K.TOOL.t;
  steady(art); follow(art);
  const was = !!inkHand(); handOn(art);   // before cur is set: the last line's place counts for 2 s, not 8
  cur = { was, th, sid, art, pid: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, target: e.target, stylus: performance.now() - stylusAt < 600 };
  if (t === "eraser") { cur.erase = true; ring(e, art); if (!K.inkOff()) erase(unitPt(art, e)); }   // never erases what is hidden on a bare tap
  else Object.assign(cur, { id: K.sid(), t: t === "hl" ? "hl" : "pen", c: K.toolColour(t), w: Math.round(K.toolWidth(t) * zoomOf(frameOf(art)) * 10) / 10, p: [unitPt(art, e)], lasso: t === "lasso" });
  try { box().dispatchEvent(new Event("rc-hand")); box().setPointerCapture(e.pointerId); } catch (er) {}
  addEventListener("pointermove", move, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", cancel, true);
}, true);

function move(e) {
  if (!cur || e.pointerId !== cur.pid) return;
  e.preventDefault(); K.handMoved(); handOn(cur.art);
  if (!cur.moved && Math.hypot(e.clientX - cur.x0, e.clientY - cur.y0) < 6) return;
  if (!cur.moved) { cur.moved = true; document.body.setAttribute("data-ink-drawing", ""); K.setInkOff(false); }   // a stroke brings hidden drawings back, a tap does not
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const ev of evs.length ? evs : [e]) {
    const p = unitPt(cur.art, ev);
    if (cur.erase) { erase(p); continue; }
    const q = cur.p.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) < .8) continue;
    cur.p.push(p);
    if (!cur.holdAt || Math.hypot(p[0] - cur.holdAt[0], p[1] - cur.holdAt[1]) > 3) hold(p);
  }
  if (!cur.erase) liveDraw(); else ring(e, cur.art);
}
// The eraser's ring: what it rubs out, under the pen and moving with it, as it hovers and as it rubs (person, thread
// 11281131e5a7, 2026-11-29: "the eraser icon doesnt move when i erase"). Its size is the reach of erase() below.
let RING = null, ringK = .9;
function ring(e, art) {
  if (!RING || !RING.isConnected) { RING = h("div", { class: "ink-erring", "aria-hidden": "true" }); document.body.append(RING); }
  if (art) { const w = frameRect(art).width; if (w) ringK = w / W; }
  const d = 2 * 8 * ringK;
  RING.style.transform = `translate(${e.clientX - d / 2}px,${e.clientY - d / 2}px)`; RING.style.width = RING.style.height = d + "px";
}
function unring() { if (RING) { RING.remove(); RING = null; } }
addEventListener("pointermove", e => {
  if (cur) return;
  const over = K.TOOL.t === "eraser" && ((e.pointerType === "pen" && !e.buttons) || (e.pointerType === "mouse" && K.TOOL.pen)) && e.target.closest && e.target.closest("#main .cm-msgs") && !e.target.closest(NO_START);
  if (over) ring(e, e.target.closest("article.msg")); else if (RING) unring();
}, { capture: true, passive: true });
addEventListener("ink:tool", () => { if (K.TOOL.t !== "eraser" && !cur) unring(); });
function hold(p) {
  cur.holdAt = p; clearTimeout(cur.holdT);
  const c = cur;
  c.holdT = setTimeout(() => {   // held still: the stroke becomes the shape it meant
    if (cur !== c || c.t === "hl" || c.lasso) return;
    const sn = snapShape(c.p); if (!sn) return;
    c.p = sn.p; c.snap = sn.k; liveDraw();
  }, 500);
}
// what the eraser touches goes from view at once and from the ink as one step (one undo) when it lifts: erasing each stroke as it
// was touched saved and redrew the chat for every one, and a long rub lagged (the person, 113021176091)
const inkPath = (sid, id) => { const m = MARKS.get(sid); return m && m.svg.querySelector(`path[data-id="${CSS.escape(id)}"]`); };
function erase(p) {
  const gone = cur.gone ||= new Set();
  for (const st of K.ownStrokes(cur.th, cur.sid)) if (!gone.has(st.id) && nearStroke(st, p[0], p[1], 8)) { gone.add(st.id); const el = inkPath(cur.sid, st.id); if (el) el.style.display = "none"; }
  // an agent's mark over the message goes too, whole, as on a sheet: a note when the eraser passes over its words, a line or ring it touches
  const m = MARKS.get(cur.sid); if (!m) return;
  cur.ag ||= [...m.svg.querySelectorAll(".ink-layer:not([data-hidden]) > g.ink-ag[data-id]:not([data-erased])")];
  for (const g of cur.ag) { const id = g.dataset.id; if (gone.has(id) || !agHit(g, p[0], p[1], 9)) continue; gone.add(id); g.setAttribute("data-erased", ""); }
}
function stop() {
  removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", cancel, true);
  document.body.removeAttribute("data-ink-drawing");
  if (cur) clearTimeout(cur.holdT);
  const c = cur, h = inkHand(); cur = null;
  if (c) { HAND = c.moved || c.was ? h : null; if (HAND) HAND.at = performance.now(); }   // a tap holds nothing of its own; a dot between two lines keeps their hold
  if (LIVE) LIVE.remove(); LIVE = null;
  if (c && c.erase) { unring(); paint(); }   // a lift takes it away; a pen hovering (or a mouse) brings it back on its next move
  return c;
}
// The capture can go while the pen is still down (a redraw moved or replaced the chat; a5515 traced it 0-10 ms after the press, R-1202-a):
// ending the stroke there dropped it as a tap. So a lost capture does nothing: the window listeners above hear the moves and the lift
// either way, and a lift that never comes ends the stroke at the next press (pointerdown above). Taking the capture back fought
// whatever had taken it (the paper's own sheet).
function cancel(e) { if (cur && e.pointerId === cur.pid) { const c = stop(); if (c.gone) for (const id of c.gone) { const el = inkPath(c.sid, id); if (el) el.style.display = ""; const m = MARKS.get(c.sid); if (m && id.startsWith("a:")) for (const g of m.svg.querySelectorAll(`g.ink-ag[data-id="${CSS.escape(id)}"]`)) g.removeAttribute("data-erased"); } } }
function up(e) {
  if (!cur || e.pointerId !== cur.pid) return;
  const c = stop(), quick = performance.now() - c.t0 < 250;
  if (c.erase && c.gone && c.gone.size) K.eraseStrokes(c.th, c.sid, [...c.gone]);   // a tap that rubs one out counts too
  if (!c.moved) {
    // a tap passes through: a mouse's click follows by itself; a Pencil's touch was claimed, so its click is made here
    if (c.stylus && quick) { const el = document.elementFromPoint(e.clientX, e.clientY); if (el && el.click) el.click(); }
    return;
  }
  eatClick();
  if (c.erase) return;
  if (c.lasso) { const st = { id: c.id, t: "pen", c: "ink", w: 2, p: c.p }; bubble({ th: c.th, sid: c.sid, stroke: st, lasso: true }); return; }
  const st = { id: c.id, t: c.t, c: c.c, w: c.w, p: c.p.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(p[2] * 100) / 100]) };
  if (c.snap) st.snap = c.snap;
  const art = c.art.isConnected ? c.art : artOf(c.sid.slice(2)), at = art && pinOf(art, st.p); if (at) st.at = at;
  K.addStroke(c.th, c.sid, st, { title: "Ink on a message" });
  if (st.t !== "hl" && isLoop(st.p, 14)) bubble({ th: c.th, sid: c.sid, stroke: st });
}
/** The click that ends a drag lands on whatever is under it: a stroke is not a click. */
function eatClick() {
  const eat = e => { e.stopPropagation(); e.preventDefault(); };
  addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => removeEventListener("click", eat, true), 60);
}
// iPad Safari: a Pencil on the messages would scroll them; claiming its touch keeps the stroke. While one is down, a palm
// resting on the glass doesn't scroll either. A finger alone still scrolls.
const claim = e => {
  if (!e.target.closest || !e.target.closest("#main .cm-msgs")) return;
  if ([...e.touches].some(t => t.touchType === "stylus")) {
    if (e.type === "touchstart" && e.target.closest(NO_START)) return;
    stylusAt = performance.now(); e.preventDefault();
  } else if (cur && cur.moved) e.preventDefault();
};
addEventListener("touchstart", claim, { passive: false, capture: true });
addEventListener("touchmove", claim, { passive: false, capture: true });

// ---------- the layer ----------
let LIVE = null;   // the stroke being drawn: an <svg> over its message
function liveDraw() {
  const L = layerEl(); if (!L || !cur) return;
  const fresh = !LIVE || !LIVE.isConnected;
  if (fresh) {
    const path = s("path", { class: "ink-s", "data-tool": cur.t === "hl" ? "hl" : null, style: cur.lasso ? "color:var(--accent);opacity:.7" : K.inkStyle(cur) });
    LIVE = s("svg", { class: "ink-mark ink-live", "aria-hidden": "true" }, path);
    // in first, then measured: the layer is display:none while empty (.ink-over:empty), and a hidden layer measures 0,0, so
    // the stroke under the pen was drawn off by the layer's own place until pen-up (person, thread 11281131e5a7, 2026-11-29)
    L.append(LIVE); cur.pl = null;
  }
  const r = cur.pl || (cur.pl = place(cur.art, L)); if (!r) return;
  if (fresh || LIVE._r !== r) { LIVE.setAttribute("viewBox", `0 0 ${W} ${r.H}`); Object.assign(LIVE.style, r.css); LIVE._r = r; }
  LIVE.firstChild.setAttribute("d", outline(cur));
}
/** Where message art's frame (snap.js frameOf) sits in the layer: {css, H (its height in units), k (px per unit), ar (its rect)}. */
function place(art, L) {
  const ar = frameRect(art), lr = L.getBoundingClientRect(); if (!ar.width) return null;
  const k = ar.width / W, z = Math.round(Math.max(1, Math.min(3, .85 / k)) * 100) / 100;
  return { k, z, H: Math.max(1, Math.round(ar.height / k)), ar, css: { left: ar.left - lr.left + "px", top: ar.top - lr.top + "px", width: ar.width + "px", height: ar.height + "px" } };
}

const MARKS = new Map();   // sid -> {svg, sig}
let raf = 0, full = false;
/** Redraw the ink on the next frame. onlyScroll: nothing changed but where the view is (see draw). */
export function paint(onlyScroll) { if (!onlyScroll) full = true; if (!raf) raf = requestAnimationFrame(draw); }
function draw() {
  raf = 0; const all = full; full = false;
  if (cur) cur.fr = cur.pl = null;
  const L = layerEl(), b = box(); if (!L || !b) return;
  const th = chatTh();
  if (!th) { if (L.firstChild) L.replaceChildren(); MARKS.clear(); return; }
  const mw = L.parentElement.getBoundingClientRect(), br = b.getBoundingClientRect();
  Object.assign(L.style, { left: br.left - mw.left + "px", top: br.top - mw.top + "px", width: b.clientWidth + "px", height: br.height + "px" });
  const f = K.fold(th), sids = [...K.sheetIds(th)].filter(k => k.startsWith("m-"));
  const keep = new Set(), hid = sid => [...K.hidden(th, sid)].join();
  // In phases, reads then writes: a rect read after a write makes the browser lay the whole page out again, and with one read
  // and one write per message that was a full layout per inked message, every redraw (a 99-message chat with ink took 6 s of
  // an iPad-speed CPU to open; 3 Dec). 1: which messages need their ink put in (reads only).
  const todo = [];
  for (const sid of sids) {
    const art = artOf(sid.slice(2)); if (!art) continue;
    const was = MARKS.get(sid), on = was && was.svg.parentNode === art;
    // a scroll moves the ink already in its message with it: only ink coming near the view is put in (k3335: every scroll
    // frame read every message's place and compared all the unsent ink, and an iPad dropped frames)
    if (on && !all) { keep.add(sid); continue; }
    // near the view by the whole message, not its text: ink beside its pictures lies below the text, and it vanished
    // whenever the text was scrolled off (person, thread 11261907a87c)
    if (!on) { const a = art.getBoundingClientRect(); if (a.bottom < br.top - 300 || a.top > br.bottom + 300) continue; }
    todo.push([sid, art]);
  }
  // 2: hold their pictures at their remembered size (writes), 3: where each frame now sits (reads), 4: the ink itself (writes)
  for (const [, art] of todo) steady(art);
  const placed = todo.map(([sid, art]) => [sid, art, place(art, art)]);
  for (const [, art, r] of placed) if (r) { seen(art); if (!(cur && cur.art === art)) follow(art); }
  const built = [];
  for (const [sid, art, r] of placed) {
    if (!r) continue;
    const key = H => [th, f.n, f.last, K.pendVer(th, sid), Math.round(r.ar.width), H, hid(sid)].join("|"), sig = key(r.H);
    let m = MARKS.get(sid);
    if (!m || m.sig !== sig || m.svg.parentNode !== art) {
      const svg = inkLayerSvg(th, sid, r.H, { find: w => findIn(art, w, W / r.ar.width), play: true, z: r.z });
      svg.classList.add("ink-mark"); svg.dataset.sid = sid; svg.setAttribute("data-ext", "");
      if (cur && cur.sid === sid && cur.th === th) keepGone(svg, cur);
      // inside its message, placed against the message: it scrolls with the page itself, so it can't trail behind a fast scroll
      // (it was a layer over the list, moved on each scroll event, and on an iPad it lagged; person, thread 112515205dbf)
      if (m && m.svg.parentNode === art) m.svg.replaceWith(svg); else { if (m) m.svg.remove(); art.append(svg); }
      m = { svg, sig }; MARKS.set(sid, m); built.push({ m, art, r, key });
    } else if (m.due && !K.inkOff()) built.push({ m, art, r, key });
    Object.assign(m.svg.style, r.css);
    keep.add(sid);
  }
  // the message under the eraser keeps its room until the lift: a rubbed note counts for none, and the message shrank under the pen
  const held = cur && cur.erase ? built.find(x => x.m === MARKS.get(cur.sid)) : null;
  // so it is measured with the rubbed notes in (it still grows for a new one, and gets its room back when the list is rebuilt), and again at the lift
  const back = held && cur.gone ? [...held.m.svg.querySelectorAll("g.ink-ag[data-erased]")].filter(g => cur.gone.has(g.dataset.id)) : [];
  for (const g of back) g.removeAttribute("data-erased");
  room(built); if (held) held.m.due = true;
  for (const g of back) g.setAttribute("data-erased", "");
  for (const [sid, m] of MARKS) if (!keep.has(sid)) { m.svg.remove(); MARKS.delete(sid); }
  // under the pen, the pictures near the view load now, not when they scroll in: a stroke drawn beside one stays beside it
  if (K.TOOL.pen || K.TOOL.pencil) for (const img of b.querySelectorAll(".msg-thumb img[loading=lazy]")) {
    const r = img.getBoundingClientRect(); if (r.bottom > br.top - 1500 && r.top < br.bottom + 1500) img.loading = "eager";
  }
  seen(b); watch(b);
  if (BUB) BUB.place();
}

/** 5: a message grows to hold the agents' marks on it. A note under the last line of a one-line bubble hung out past the bubble's
 *  bottom, across its border and onto the next message. Only the agents' marks count: the person's own ink never grows a message,
 *  or the chat would shift under the pen. Reads, then writes; a mark sits in width units, so a taller frame doesn't move it, and
 *  the layer's height is set to match here, so the next frame doesn't lay it out again (and cut short its write-on). */
function room(built) {
  // hidden ink keeps the room it had, and CSS lets the message shrink meanwhile. Marks drawn while hidden (the page was opened with
  // the drawings off) can't be measured yet: they get their room when they're first shown
  const off = K.inkOff(); for (const { m } of built) m.due = off;
  if (!built.length || off) return;
  const low = built.map(({ m, r }) => {
    let b = null; try { b = m.svg.querySelector(".ink-layers").getBBox(); } catch (e) { /* not laid out */ }
    return b && b.height > 0 ? Math.ceil((b.y + b.height) * r.k + 8) : 0;
  });
  built.forEach(({ m, art, r, key }, i) => {
    const px = low[i], fr = frameOf(art), had = fr.hasAttribute("data-ink-h");
    if (!px) { if (had) { fr.removeAttribute("data-ink-h"); fr.style.removeProperty("--ink-h"); } return; }
    if (!had && px <= r.ar.height) return;
    fr.setAttribute("data-ink-h", ""); fr.style.setProperty("--ink-h", px + "px");
    if (px < r.ar.height) return;
    const H = Math.max(1, Math.round(px / r.k));
    m.svg.setAttribute("viewBox", `0 0 ${W} ${H}`); m.svg.style.height = px + "px"; m.sig = key(H);
  });
}

// ---------- the ground under the ink ----------
// A stroke sits in its message's units, from the top of the message's text; the pictures under the text grow when they load.
// One that loaded after a stroke was drawn beside a later picture left the stroke behind (person, thread 11261907a87c). So in
// a message with ink (or under the pen), its pictures load at once, and a picture seen before keeps the size it had from the
// first frame (remembered here, per picture and message width) instead of growing from a placeholder when it arrives.
const PK = "dash.ink.pics";
let PICS = null;
const pics = () => { if (!PICS) { try { PICS = JSON.parse(localStorage.getItem(PK)) || {}; } catch (e) { PICS = {}; } } return PICS; };
const cwOf = img => { const a = img.closest("article.msg"); return a ? Math.round(a.clientWidth) : 0; };
/** Make the pictures in art load now, and hold one still loading at the size it had last time. */
function steady(art) {
  for (const img of art.querySelectorAll(".msg-thumb img")) {
    if (img.loading === "lazy") img.loading = "eager";
    if (img.complete || img.dataset.inkHeld != null || img.closest("[data-broken]")) continue;   // complete: loaded, or broken
    const P = pics(), k = img.getAttribute("src"), m = P[k], cw = cwOf(img);
    if (m && Math.abs(m[0] - cw) <= 2) { img.style.width = m[1] + "px"; img.style.height = m[2] + "px"; img.dataset.inkHeld = ""; delete P[k]; P[k] = m; }   // used: newest
  }
}
// A picture with no size remembered still grows when it arrives, and a narrower chat moves the pictures against the text. A
// stroke drawn by a picture (below the text, or on a message that is all pictures) is pinned to it at pen-up: st.at = [which
// picture, where its corner was, in units, top or bottom]. While the stroke is not sent, it moves with that picture by however
// far the picture now sits from the pin, and the pin moves with it, so the same layout always gives the same place: a reload,
// a resize or a late picture can't move it twice (the review of thread 11261907a87c). The pin stays in this page; it isn't sent.
const thumbs = art => [...art.querySelectorAll(".msg-thumb")].filter(t => t.querySelector("img"));
const keyOf = (t, i) => i + ":" + t.querySelector("img").getAttribute("src");
const r1 = v => Math.round(v * 10) / 10;
function pinOf(art, pts) {
  const fr = frameOf(art), f = fr.getBoundingClientRect(); if (!f.width || !pts.length) return null;
  const k = W / f.width, b = bbox(pts), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (fr !== art && cy < f.height * k) return null;   // on the text: it moves with the text already
  let best = null, bd = Infinity;
  thumbs(art).forEach((t, i) => {
    const r = t.getBoundingClientRect(); if (!r.height) return;
    const L = (r.left - f.left) * k, T = (r.top - f.top) * k, R = (r.right - f.left) * k, B = (r.bottom - f.top) * k;
    const dx = cx < L ? L - cx : cx > R ? cx - R : 0, dy = cy < T ? T - cy : cy > B ? cy - B : 0, d = Math.hypot(dx, dy * 2);
    // the corner nearest it: the strokes grow with the text's width, the pictures don't, so one to the right of a picture is
    // kept by its right edge, one below it by its bottom (the review of thread 11261907a87c)
    if (d < bd) { bd = d; const e = (cy > B ? 1 : 0) | (cx > R ? 2 : 0); best = [keyOf(t, i), r1(e & 2 ? R : L), r1(e & 1 ? B : T), e]; }
  });
  return best;
}
/** Where pin at's picture sits now in art ([x, y] in units), or null if it isn't there. */
function spot(art, f, at) {
  const T = thumbs(art), src = at[0].slice(at[0].indexOf(":") + 1);
  const t = T.find((x, i) => keyOf(x, i) === at[0]) || (T.filter(x => x.querySelector("img").getAttribute("src") === src).length === 1 ? T.find(x => x.querySelector("img").getAttribute("src") === src) : null);
  const r = t && t.getBoundingClientRect(); if (!r || !r.height) return null;
  const k = W / f.width; return [((at[3] & 2 ? r.right : r.left) - f.left) * k, ((at[3] & 1 ? r.bottom : r.top) - f.top) * k];
}
function follow(art) {
  const th = chatTh(); if (!th || !art.dataset.key || !art.querySelector(".msg-thumb")) return;
  const sid = "m-" + art.dataset.key, pinned = K.ownStrokes(th, sid).filter(st => st.pending && st.at && st.p.length); if (!pinned.length) return;
  const f = frameOf(art).getBoundingClientRect(); if (!f.width) return;
  const moves = {};
  for (const st of pinned) {
    const z = spot(art, f, st.at); if (!z) continue;
    const d = [r1(z[0] - st.at[1]), r1(z[1] - st.at[2])]; if (d[0] || d[1]) moves[st.id] = d;
  }
  if (Object.keys(moves).length) K.shiftStrokes(th, sid, moves);
}
const unhold = img => { if (img.dataset.inkHeld != null) { img.style.width = img.style.height = ""; delete img.dataset.inkHeld; } };
if (typeof document !== "undefined") {
  document.addEventListener("load", e => {
    const img = e.target; if (!img || img.tagName !== "IMG" || !img.closest || !img.closest("#main .cm-msgs .msg-thumb")) return;
    unhold(img);
    paint();
    // remembered only for a message with ink, or while the pen is out (the next stroke may go by it)
    const a = img.closest("article.msg"), th = chatTh();
    if (!a || !th || !(K.TOOL.pen || K.TOOL.pencil || K.sheetIds(th).has("m-" + a.dataset.key))) return;
    PICS = null;   // another tab may have written since
    const r = img.getBoundingClientRect(), cw = cwOf(img), P = pics(), k = img.getAttribute("src");
    if (!r.width || !cw) return;
    const v = [cw, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10];
    const ks0 = Object.keys(P); if (P[k] && P[k].join() === v.join() && ks0[ks0.length - 1] === k) return;
    delete P[k]; P[k] = v;   // newest last: the oldest go first
    const ks = Object.keys(P); for (const x of ks.slice(0, Math.max(0, ks.length - 400))) delete P[x];
    try { localStorage.setItem(PK, JSON.stringify(P)); } catch (er) {}
  }, true);
  document.addEventListener("error", e => {
    const img = e.target; if (!img || img.tagName !== "IMG" || !img.closest || !img.closest("#main .cm-msgs .msg-thumb")) return;
    unhold(img); paint();   // a broken one shrinks to its tile
  }, true);
}
// A message that changes size with no scroll or resize to say so (a picture loading, the preview panel opening beside the
// chat, a re-render) moves its ink at once, not on the next scroll.
const RO = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => paint()) : null;
const SEEN = new Set();
function seen(el) {
  if (!RO || SEEN.has(el)) return;
  for (const x of SEEN) if (!x.isConnected) { RO.unobserve(x); SEEN.delete(x); }   // gone from the page: let it go
  SEEN.add(el); RO.observe(el);
}
// A re-render of a message drops its ink (the morph keeps only what the render makes): whatever the render, it comes straight back.
let MOB = null;
const MO = typeof MutationObserver !== "undefined" ? new MutationObserver(() => { for (const m of MARKS.values()) if (!m.svg.isConnected) { paint(); break; } }) : null;
function watch(b) { if (MO && MOB !== b) { MO.disconnect(); MOB = b; MO.observe(b, { childList: true, subtree: true }); } }
addEventListener("scroll", e => { if (e.target === document || (e.target.closest && e.target.closest("#main"))) { if (cur) cur.fr = cur.pl = null; paint(true); } }, { capture: true, passive: true });
addEventListener("resize", () => { if (cur) cur.fr = cur.pl = null; paint(); });
addEventListener("ink:change", () => { if (!K.writePage()) paint(); });
addEventListener("hashchange", () => { closeBubble(); paint(); });
/** After the chat view renders (comms.js frame). */
export function sync() {
  paint();
  // a list drawn again under the pen: messages get the room for their ink back in this frame, not the next, or all below them jumps for one
  if (inkHand()) { cancelAnimationFrame(raf); draw(); }
  typeSync();
}

// ---------- the bubble: Ask about this · Side chat · Clear ----------
let BUB = null;
export function closeBubble() { if (BUB) { BUB.ac.abort(); BUB.el.remove(); if (BUB.loop) BUB.loop.remove(); BUB = null; } }
/** After a closed loop (or a lasso): three choices beside the loop's top right, never over what it circles.
 *  sheet: the loop was a lasso on a writing space (its stroke is not kept unless the person asks about it). */
export function bubble({ th, sid, sheet = null, stroke, lasso = !!sheet, el: at = null, meta = null }) {   // at, meta: a file's page (onfile.js)
  closeBubble();
  const ref = () => { if (at) return at; if (sheet) return sheet.c; const a = artOf(sid.slice(2)); return a && frameOf(a); };
  const b = isLoop(stroke.p, 10) || bbox(stroke.p);
  const rect = () => { const el = ref(); if (!el || !el.isConnected) return null; const r = el.getBoundingClientRect(), k = r.width / W; return new DOMRect(r.left + b.x * k, r.top + b.y * k, b.w * k, b.h * k); };
  const keep = () => { if (lasso) K.addStroke(th, sid, { ...stroke, p: stroke.p.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, .5]) }, meta ? meta : sheet ? { title: sheet.model().title, h: sheet.H } : { title: "Ink on a message" }); };
  const focusMode = sheet && sheet.mode === "focus", main = here();
  const ask = () => {
    keep(); closeBubble();
    const go = () => { const t = document.querySelector("#main .cp-t"); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } };
    if (focusMode) import("./sheet.js").then(m => { m.closeFocus(); setTimeout(go, 60); }); else go();
  };
  const side = () => { const R = rect(); closeBubble(); if (!lasso) K.dropStroke(th, sid, stroke.id); if (R) boxSideChat(main, { left: R.left, top: R.top, right: R.right, bottom: R.bottom }); };
  const clear = () => { closeBubble(); if (!lasso) K.dropStroke(th, sid, stroke.id); };
  const el = h("div", { class: "ink-bubble", role: "toolbar", "aria-label": "What to do with what you circled" },
    button("Ask about this", ask, { kind: "primary", size: "s", cls: "ink-ask", title: "Ask about it in your next message (Enter)" }),
    main && !focusMode ? button("Side chat", side, { kind: "quiet", size: "s", icon: "chat", cls: "ink-side", title: "Ask about it in a side chat beside this one" }) : null,
    h("hr"),
    button("Clear", clear, { kind: "quiet", size: "s", cls: "ink-clear", title: lasso ? "Never mind" : "Remove the loop" }));
  const ak = el.querySelector(".ink-ask"); if (ak) ak.append(h("kbd", {}, "↵"));
  const ac = new AbortController();
  document.body.append(el);
  // a select loop is not kept as ink, so while the bubble asks what to do with it, a dashed copy shows what was circled
  const lp = lasso ? s("path", { d: "" }) : null, loop = lp ? s("svg", { class: "ink-loop", "aria-hidden": "true" }, lp) : null;
  if (loop) document.body.append(loop);
  const placeIt = () => {
    const R = rect(); if (!R) { closeBubble(); return; }
    if (loop) {
      const k = R.width / Math.max(1, b.w), ox = R.left - b.x * k, oy = R.top - b.y * k;
      lp.setAttribute("d", "M" + stroke.p.map(p => (ox + p[0] * k).toFixed(1) + " " + (oy + p[1] * k).toFixed(1)).join("L") + "Z");
    }
    const bw = el.offsetWidth, bh = el.offsetHeight, top = (document.querySelector("#main .cm-msgs") || document.body).getBoundingClientRect().top;
    let x = Math.min(innerWidth - bw - 8, Math.max(8, R.right - bw)), y = R.top - bh - 8;
    if (y < Math.max(8, top)) y = R.bottom + 8;   // no room above: under it
    if (y + bh > innerHeight - 8) { y = Math.max(8, R.top + 8); x = Math.min(innerWidth - bw - 8, R.right + 8); }   // nor under: beside it
    el.style.left = x + "px"; el.style.top = y + "px";
    if (R.bottom < top - 40 || R.top > innerHeight + 40) closeBubble();
  };
  BUB = { el, ac, loop, place: placeIt };
  placeIt();
  addEventListener("keydown", e => {
    if (e.key === "Escape") { e.stopPropagation(); closeBubble(); }
    else if (e.key === "Enter" && !e.shiftKey && !e.target.closest("input,textarea,[contenteditable]")) { e.preventDefault(); ask(); }
  }, { capture: true, signal: ac.signal });
  // drawing on, or a tap elsewhere, dismisses it (the loop stays as pending ink)
  addEventListener("pointerdown", e => { if (!el.contains(e.target)) closeBubble(); }, { capture: true, signal: ac.signal });
  addEventListener("scroll", () => placeIt(), { capture: true, passive: true, signal: ac.signal });
}
