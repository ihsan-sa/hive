// Ink in the chat (thread 112515205dbf; design ~/designs/ink-chat/HANDOFF.md): what is drawn where, folded from the board.
// Nothing new is kept on the server. A sheet is what its posts say:
//  - an agent's ```ink fence with no on= offers a sheet (the latest offer of an id is its home; earlier ones show as cards),
//  - an agent's ```ink on=<id> is a layer of marks on it,
//  - the person's ink goes as attachments of their next message: ink-<sheet>.json (the strokes) and ink-<sheet>.png (what the agent looks at).
// Until it is sent, the person's ink is pending in this browser (localStorage ink:<thread>), like a draft.
// Sheet ids: the fence's id=, else <postid>.<n> (the nth offer in that post); m-<postid> is the ink over a message; "board" the whiteboard.
import { S } from "../core/store.js";
import { parseInk, ruled, fences, W, LINE } from "./grammar.js";
import { bbox } from "./draw.js";

export { W, LINE };
// pendOnly: only the person's unsent ink changed, so what the board's posts fold to stays as it is
const say = (th, pendOnly = false) => dispatchEvent(new CustomEvent("ink:change", { detail: { th, pendOnly } }));
// Many ink files arrive at once when a chat opens (one per sheet and send): each said on its own redrew every sheet in the chat
// once per file (a 99-message chat with ink: about 4 s of an iPad-speed CPU, 3 Dec). Arrivals within 60 ms are said once.
const LATER = new Set(); let laterT = 0;
const sayLater = th => { LATER.add(th); if (!laterT) laterT = setTimeout(() => { laterT = 0; const ths = [...LATER]; LATER.clear(); for (const t of ths) say(t); }, 60); };

// ---- the hand: while it writes, redraws nobody asked for wait (app.js schedule) ----
let handAt = -1e9, handSince = 0;
// HAND_MAX was 8 s: after 8 s of steady writing a whole-dashboard redraw was let through mid-stroke, and on a big chat at an iPad's pace
// that froze the Pencil for up to 5 s (replay of the person's own ZX1 strokes on a chat message, 3 Dec). A minute: the chat catches up
// at the first pause of 2 s.
const HAND_GAP = 2000, HAND_MAX = 60000;   // 2 s: the person's own gaps between strokes are under 1.7 s nine times in ten (ZX1, 1 Dec)
export function handMoved() { const t = performance.now(); if (t - handAt > HAND_GAP) handSince = t; handAt = t; }
export const writePage = () => typeof document !== "undefined" && document.documentElement.hasAttribute("data-ink-focus");
/** How long a redraw should still wait for the pen, in ms (0: go). The Write page covers the app, so everything under it waits;
 *  writing on the chat itself holds a redraw until a pause, HAND_MAX at most. */
export function inkWait() {
  if (writePage()) return 1000;
  const t = performance.now(), left = handAt + HAND_GAP - t;
  return left > 0 && t - handSince < HAND_MAX ? left : 0;
}

// ---- the tool in hand (one for the whole page) ----
// t "text": the Pencil writes text into the Reply box (ink/type.js), the first tool for a Pencil (the person, thread 120515563c83).
// pencil: a Pencil has written on this device. Kept, on a touch screen, so the writing pad is there and a palm is told from a finger
// from the first stroke after a reload: before, the palm drew and moved the page until the Pencil touched again (the person, 120116155d82).
const PENCIL = "dash.ink.pencil";
const touchScreen = () => typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
// kept 12 hours from the Pencil's last use: lent to someone with no Pencil (or a touch laptop's pen used once), the finger draws again
const pencilKept = () => { try { const v = +localStorage.getItem(PENCIL); return touchScreen() && v > Date.now() - 12 * 3600e3; } catch (e) { return false; } };
// the pen's and the highlighter's size (three dots in the tray) and the lasso's mode, kept on this device
const SZ = "dash.ink.sz", LASSO = "dash.ink.lasso";
const kept = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const szKept = () => { try { const v = JSON.parse(kept(SZ, "{}")); return { pen: [0, 1, 2].includes(v.pen) ? v.pen : 1, hl: [0, 1, 2].includes(v.hl) ? v.hl : 1 }; } catch (e) { return { pen: 1, hl: 1 }; } };
export const TOOL = { t: "text", c: "ink", hc: "hl-yellow", pen: false, pencil: pencilKept(), sz: szKept(), lasso: kept(LASSO, "free") === "box" ? "box" : "free" };
if (typeof window !== "undefined") window.__inkTool = TOOL;   // for the whiteboard's live log (stall.js), which can't import this file in a cycle
let penSaved = 0;
/** The Pencil wrote now (sheet.js, at most once a minute): its 12 hours start again. */
export function penciled(v = true) { const t = Date.now(); if (v && t - penSaved < 60e3) return; penSaved = t; try { v ? localStorage.setItem(PENCIL, String(t)) : localStorage.removeItem(PENCIL); } catch (e) {} }
export function setTool(k, v) {
  TOOL[k] = v;
  if (k === "pencil") penciled(v);
  try { if (k === "sz") localStorage.setItem(SZ, JSON.stringify(v)); if (k === "lasso") localStorage.setItem(LASSO, v); } catch (e) {}
  dispatchEvent(new CustomEvent("ink:tool"));
}
// the person's pens (1-8 on the keyboard), named as the agent's grammar names colours so a note about "the teal line" means one
export const PENS = { ink: "var(--pen-ink)", blue: "var(--pen-blue)", red: "var(--pen-red)", green: "var(--pen-green)", orange: "var(--pen-orange)", purple: "var(--pen-purple)", pink: "var(--pen-pink)", teal: "var(--pen-teal)" };
/** The highlighter's own colours (1-4 while it is in hand). Keys apart from the pens': a highlight drawn before these existed carries
 *  the pen's colour of the time and stays yellow. */
export const HLS = { "hl-yellow": "var(--pen-hl)", "hl-green": "var(--hl-green)", "hl-pink": "var(--hl-pink)", "hl-blue": "var(--hl-blue)" };
const PEN2HL = { ink: "hl-yellow", orange: "hl-yellow", blue: "hl-blue", teal: "hl-green", green: "hl-green", red: "hl-pink", pink: "hl-pink", purple: "hl-pink" };
const HL2PEN = { "hl-yellow": "orange", "hl-green": "green", "hl-pink": "pink", "hl-blue": "blue" };
/** The colour key a stroke of tool t takes when recoloured to k (a pen key or a highlighter key). */
export const colourFor = (t, k) => t === "hl" ? (HLS[k] ? k : PEN2HL[k] || "hl-yellow") : (PENS[k] ? k : HL2PEN[k] || "ink");
/** The line widths of the three sizes: fine, medium (the width every stroke had before sizes) and broad. */
export const SIZES = { pen: [1.6, 2.8, 4.8], hl: [9, 16, 26] };
/** The line width the tool in hand writes with. */
export const toolWidth = t => t === "hl" ? SIZES.hl[TOOL.sz.hl] : SIZES.pen[TOOL.sz.pen];
/** The colour key the tool in hand writes with. */
export const toolColour = t => t === "hl" ? TOOL.hc : TOOL.c;
/** A stroke's inline style: a pen's colour, or a highlighter's fill. */
export const inkStyle = st => st.t === "hl" ? `--hl:${HLS[st.c] || HLS["hl-yellow"]}` : `color:${PENS[st.c] || PENS.ink}`;

// ---- the drawings on messages, hidden or shown (this device; person, thread 111014537970) ----
const OFF = "dash.ink.off";
let offNow = null;
export function inkOff() { if (offNow === null) { try { offNow = localStorage.getItem(OFF) === "1"; } catch (e) { offNow = false; } } return offNow; }
export function setInkOff(v) {
  if (v === inkOff()) return;
  offNow = v; try { v ? localStorage.setItem(OFF, "1") : localStorage.removeItem(OFF); } catch (e) {}
  dispatchEvent(new CustomEvent("ink:tool"));
}
addEventListener("storage", e => { if (e.key === OFF) { offNow = null; dispatchEvent(new CustomEvent("ink:tool")); } });
/** Whether any message in this chat has a drawing on it (the person's or an agent's). */
export const hasDrawings = th => !!th && [...sheetIds(th)].some(k => k.startsWith("m-"));

// ---- pending: the person's ink not sent yet ----
const PK = th => "ink:" + th;
const PEND = new Map();
const own = (o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined;
export function pend(th) {
  let v = PEND.get(th);
  if (!v) { try { v = JSON.parse(localStorage.getItem(PK(th)) || "null"); } catch (e) { v = null; } if (!v || typeof v.sheets !== "object") v = { sheets: {} }; PEND.set(th, v); }
  return v;
}
// Writing every unsent stroke to localStorage at each pen lift stalled the next one, so it waits for a short pause (WRITE_MAX at
// most), and goes at once when the page is hidden or left, or ink is sent or discarded (now).
const DIRTY = new Set(), WRITE_GAP = 400, WRITE_MAX = 2000;
let writeT = 0, dirtyAt = 0;
function flush() {
  clearTimeout(writeT); writeT = 0;
  for (const th of DIRTY) {
    const v = PEND.get(th); if (!v) continue;
    try { Object.keys(v.sheets).length ? localStorage.setItem(PK(th), JSON.stringify(v)) : localStorage.removeItem(PK(th)); } catch (e) {}
  }
  DIRTY.clear();
}
if (typeof document !== "undefined") { addEventListener("pagehide", flush); document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); }); }
function save(th, now = false) {
  const v = pend(th);
  for (const [k, s] of Object.entries(v.sheets)) if (!s.strokes.length && !s.erase.length) delete v.sheets[k];
  if (!DIRTY.size) dirtyAt = Date.now();
  DIRTY.add(th);
  if (now) flush(); else { clearTimeout(writeT); writeT = setTimeout(flush, Math.max(0, Math.min(WRITE_GAP, dirtyAt + WRITE_MAX - Date.now()))); }
  say(th, true);
}
// A count that goes up whenever a sheet's unsent ink changes (or every sheet's in a chat: a send, another tab): over.js redraws a
// message's ink when its count moved, instead of comparing all the pending ink, as text, on every scroll frame (k3335).
const PV = new Map(); let pvN = 0;
const touch = (th, sid) => PV.set(sid == null ? th : th + "\0" + sid, ++pvN);
export const pendVer = (th, sid) => Math.max(PV.get(th) || 0, PV.get(th + "\0" + sid) || 0);
const pSheet = (th, sid, meta) => { const v = pend(th); return own(v.sheets, sid) || (v.sheets[sid] = { strokes: [], erase: [], ...(meta || {}) }); };
// Undo and redo stay in this page: [{th, sid, add: stroke} | {th, sid, erase: id} | {th, sid, drop: stroke}]
const UNDO = [], REDO = [];
export function addStroke(th, sid, st, meta) {
  const p = pSheet(th, sid, meta); if (meta) Object.assign(p, meta);
  p.strokes.push(st); UNDO.push({ th, sid, add: st }); REDO.length = 0; touch(th, sid); save(th);
}
/** The eraser: the person's own strokes only. One not sent yet goes; a sent one is named in the next message's erase list. */
export function eraseStroke(th, sid, id) { eraseStrokes(th, sid, [id]); }
/** One rub of the eraser: every stroke it touched goes at once, as one undo step and one ink:change. Erasing stroke by stroke
 *  sent a change (and a repaint of every sheet) for each, mid-gesture (the person, 113021176091: "laggy"). */
export function eraseStrokes(th, sid, ids) {
  const p = pSheet(th, sid), ops = [];
  for (const id of ids) {
    const i = p.strokes.findIndex(x => x.id === id);
    if (i >= 0) { const [st] = p.strokes.splice(i, 1); ops.push({ th, sid, drop: st, at: i }); }
    else if (!p.erase.includes(id)) { p.erase.push(id); ops.push({ th, sid, erase: id }); }
  }
  if (!ops.length) return;
  UNDO.push(ops.length === 1 ? ops[0] : { th, sid, group: ops });
  REDO.length = 0; touch(th, sid); save(th);
}
const parts = o => o.group || [o];   // an undo entry's single ops (an eraser rub is a group)
export function dropStroke(th, sid, id) {   // a loop handed to a side chat, or Clear in the bubble: gone without an undo step
  const p = own(pend(th).sheets, sid); if (!p) return;
  p.strokes = p.strokes.filter(x => x.id !== id);
  for (const l of [UNDO, REDO]) for (let i = l.length - 1; i >= 0; i--) if (l[i].th === th && l[i].sid === sid && parts(l[i]).some(o => (o.add || o.drop || {}).id === id)) l.splice(i, 1);
  touch(th, sid); save(th);
}
/** The lasso moved the person's strokes by (dx, dy): an unsent one moves in place; a sent one is erased and drawn again where it
 *  went (a new id), as the next message says. One undo step. Returns the ids the strokes have now. */
/** Point q at (x, y), keeping its pressure if it has one (a picture's or a placed mark's corners have none). */
const pt = (q, x, y) => q.length > 2 ? [x, y, q[2]] : [x, y];
export function moveStrokes(th, sid, ids, dx, dy, seed) {
  const r = v => Math.round(v * 10) / 10;
  return editStrokes(th, sid, ids, st => ({ ...st, p: st.p.map(q => pt(q, r(q[0] + dx), r(q[1] + dy))) }), false, seed);
}
/** The selection's other edits, each one undo step, each returning the ids the items have now (sent ones get new ids, as a move):
 *  a new pen colour (pictures keep theirs), and a resize from corner o by f (the points scale, the line keeps its width). */
export function recolourStrokes(th, sid, ids, k) {
  return editStrokes(th, sid, ids, st => st.k ? null : (c => c === st.c ? null : { ...st, c })(colourFor(st.t, k)), true);
}
export function scaleStrokes(th, sid, ids, o, f, seed) {
  const r = v => Math.round(v * 10) / 10;
  return editStrokes(th, sid, ids, st => ({ ...st, p: st.p.map(q => pt(q, r(o[0] + (q[0] - o[0]) * f), r(o[1] + (q[1] - o[1]) * f))) }), false, seed);
}
/** Each item edited by fn (a changed copy, or null to leave it), as one undo step; keepRest: an item fn leaves keeps its id in the
 *  result, so the selection still holds it. An agent's mark (id a:<post>:<n>) is edited through the person's item that places it
 *  ({k: "adj", ref, b: its laid box [x, y, w, h], p: [corner, corner] where it is now}): the last one for it, or seed(id), a new
 *  one where it was laid; the result keeps the mark's id. Without seed (a recolour) an agent's mark is left as it is. */
function editStrokes(th, sid, ids, fn, keepRest = false, seed = null) {
  const p = pSheet(th, sid), ops = [], out = [], all = ownStrokes(th, sid, true);
  const sent = new Map(all.filter(x => !x.pending).map(x => [x.id, x])), adj = new Map(all.filter(x => x.k === "adj").map(x => [x.ref, x.id]));
  for (const ref of ids) {
    const isAg = String(ref).startsWith("a:"); if (isAg && !seed) { if (keepRest) out.push(ref); continue; }
    const id = isAg ? adj.get(ref) : ref, i = id ? p.strokes.findIndex(x => x.id === id) : -1;
    const old = i >= 0 ? p.strokes[i] : id ? sent.get(id) : seed(ref); if (!old) continue;
    const { pending, at, ...base } = old, ch = fn(base);
    if (!ch) { if (keepRest) out.push(ref); continue; }
    const moved = { ...ch, id: newId() };
    if (i >= 0) { p.strokes.splice(i, 1); ops.push({ th, sid, drop: old, at: i }); }
    else if (id && !p.erase.includes(id)) { p.erase.push(id); ops.push({ th, sid, erase: id }); }
    p.strokes.push(moved); ops.push({ th, sid, add: moved }); out.push(isAg ? ref : moved.id);
  }
  if (!ops.length) return out;
  UNDO.push({ th, sid, group: ops }); REDO.length = 0; touch(th, sid); save(th);
  return out;
}
/** New items at once (Duplicate, Paste, a picture put in): copies with new ids, one undo step. Returns their ids. */
export function addStrokes(th, sid, items, meta) {
  const p = pSheet(th, sid, meta), ops = [], out = []; if (meta) Object.assign(p, meta);
  for (const it of items) { const { pending, at, ...base } = it, st = { ...base, id: newId() }; p.strokes.push(st); ops.push({ th, sid, add: st }); out.push(st.id); }
  if (!ops.length) return out;
  UNDO.push(ops.length === 1 ? ops[0] : { th, sid, group: ops }); REDO.length = 0; touch(th, sid); save(th);
  return out;
}
const newId = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);
/** Pending strokes moved where the ground under them went (over.js: a picture above them loaded): {id: [dx, dy]}, in units.
 *  The stroke objects are the ones undo and redo hold, so they move too. */
export function shiftStrokes(th, sid, moves) {
  const p = own(pend(th).sheets, sid); if (!p) return;
  const r = v => Math.round(v * 10) / 10;
  for (const st of p.strokes) {
    const d = own(moves, st.id); if (!d) continue;
    st.p = st.p.map(q => [r(q[0] + d[0]), r(q[1] + d[1]), q[2]]);
    if (st.at) st.at = [st.at[0], r(st.at[1] + d[0]), r(st.at[2] + d[1]), st.at[3]];   // the picture it sits by (over.js pinOf)
  }
  touch(th, sid); save(th);
}
function apply(op, back) {
  if (op.group) { for (const o of back ? op.group.slice().reverse() : op.group) apply1(o, back); touch(op.th, op.sid); save(op.th); return; }
  apply1(op, back); touch(op.th, op.sid); save(op.th);
}
function apply1(op, back) {
  const p = pSheet(op.th, op.sid);
  if (op.add) { if (back) p.strokes = p.strokes.filter(x => x.id !== op.add.id); else p.strokes.push(op.add); }
  else if (op.drop) { if (back) p.strokes.splice(Math.min(op.at, p.strokes.length), 0, op.drop); else p.strokes = p.strokes.filter(x => x.id !== op.drop.id); }
  else if (op.erase) { if (back) p.erase = p.erase.filter(x => x !== op.erase); else p.erase.push(op.erase); }
}
export const canUndo = th => UNDO.some(o => o.th === th), canRedo = th => REDO.some(o => o.th === th);
export function undo(th) { for (let i = UNDO.length - 1; i >= 0; i--) if (UNDO[i].th === th) { const [o] = UNDO.splice(i, 1); apply(o, true); REDO.push(o); return true; } return false; }
export function redo(th) { for (let i = REDO.length - 1; i >= 0; i--) if (REDO[i].th === th) { const [o] = REDO.splice(i, 1); apply(o, false); UNDO.push(o); return true; } return false; }
/** How much is pending in this chat: {sheets: n, strokes: n}, or null. */
export function inkPending(th) {
  if (!th) return null;
  const v = pend(th), ks = Object.keys(v.sheets).filter(k => v.sheets[k].strokes.length || v.sheets[k].erase.length);
  return ks.length ? { sheets: ks, strokes: ks.reduce((n, k) => n + v.sheets[k].strokes.length, 0) } : null;
}
// Sent ink stays on screen until the board brings it back (its post, then its .json): no blink between Send and the fold.
const HOLD = new Map();   // th -> {sid -> {strokes, erase, t}}
// A second send of the same sheet before the first came back adds to what is held, so the first one's strokes don't drop off meanwhile.
function hold(th, sid, strokes, erase) {
  const hd = HOLD.get(th) || HOLD.set(th, {}).get(th), was = own(hd, sid), ids = new Set(strokes.map(x => x.id));
  hd[sid] = was ? { strokes: was.strokes.filter(x => !ids.has(x.id)).concat(strokes), erase: [...new Set([...was.erase, ...erase])], t: Date.now() } : { strokes, erase, t: Date.now() };
}
// Held ink normally goes after 2 minutes (the board has it by then). Ink whose message is still out (it didn't reach the Hive: offline, or
// waiting for Try again; ui/composer.js) is pinned and stays however long that takes; the 2 minutes start again once it has gone or is dropped.
const PINS = new Map();   // message uid -> {th, sids}
export function pinHold(uid, th, sids) { if (uid && th && sids && sids.length) PINS.set(uid, { th, sids }); }
export function unpinHold(uid) {
  const p = PINS.get(uid); if (!p) return; PINS.delete(uid);
  const hd = HOLD.get(p.th); for (const sid of p.sids) { const h = own(hd, sid); if (h) h.t = Date.now(); }
  touch(p.th);
}
const pinned = (th, sid) => { for (const p of PINS.values()) if (p.th === th && p.sids.includes(sid)) return true; return false; };
/** A message kept from before a reload (ui/composer.js restore): its ink (the ink-<sheet>.json it carries) is held on screen again, and pinned.
 *  urls: picture file name -> this page's url for it, so a picture put in shows as it did. */
export function holdKept(uid, th, sid, json, urls) {
  if (!th || !sid || !json || !Array.isArray(json.strokes)) return;
  const strokes = json.strokes.filter(x => x && x.id).map(x => x.k === "pic" && x.f && !x.src && urls && urls[x.f] ? { ...x, url: urls[x.f] } : x);
  hold(th, sid, strokes, Array.isArray(json.erase) ? json.erase : []);
  const p = PINS.get(uid); PINS.set(uid, { th, sids: p ? [...new Set([...p.sids, sid])] : [sid] });
  touch(th, sid); say(th);
}
export function clearPending(th, sid, { sent = false } = {}) {
  const v = pend(th);
  if (sent) for (const k of sid ? [sid] : Object.keys(v.sheets)) if (v.sheets[k]) hold(th, k, v.sheets[k].strokes, v.sheets[k].erase);
  if (sid) delete v.sheets[sid]; else v.sheets = {};
  for (const l of [UNDO, REDO]) for (let i = l.length - 1; i >= 0; i--) if (l[i].th === th && (!sid || l[i].sid === sid)) l.splice(i, 1);
  touch(th, sid); save(th, true);
}
/** After a send: only the strokes and erasures that went (packed, from snap.js inkPack) leave pending; they are held on screen
 *  until the board brings them back. Ink drawn while the message was being packed stays for the next one. */
export function clearSent(th, packed) {
  const v = pend(th);
  for (const [sid, k] of Object.entries(packed || {})) {
    const p = own(v.sheets, sid); if (!p) continue;
    const ids = new Set(k.strokes), er = new Set(k.erase);
    hold(th, sid, p.strokes.filter(x => ids.has(x.id)), p.erase.filter(e => er.has(e)));
    p.strokes = p.strokes.filter(x => !ids.has(x.id)); p.erase = p.erase.filter(e => !er.has(e));
    for (const l of [UNDO, REDO]) for (let i = l.length - 1; i >= 0; i--) { const o = l[i]; if (o.th === th && o.sid === sid && parts(o).some(q => ids.has((q.add || q.drop || {}).id) || er.has(q.erase))) l.splice(i, 1); }
  }
  touch(th); save(th, true);
}
/** Every sheet with ink in this chat: on the board, pending, or sent and not back yet. */
export const sheetIds = th => new Set([...fold(th).sheets.keys(), ...Object.keys(pend(th).sheets), ...Object.keys(HOLD.get(th) || {})]);
addEventListener("storage", e => { if (e.key && e.key.startsWith("ink:") && e.key !== "ink:played") { const th = e.key.slice(4); PEND.delete(th); DIRTY.delete(th); touch(th); say(th, true); } });

export const sid = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);

// ---- what was sent: the board's posts, folded ----
const JSON_CACHE = new Map(), TRIES = new Map();   // "<post>/<name>" -> data | "wait" | "err"
const fileUrl = (p, f) => `/files/${encodeURIComponent(p.id)}/${encodeURIComponent(f.name)}`;
const INKF = /^ink-(.+)\.json$/;
function inkJson(th, p, f) {
  const k = p.id + "/" + f.name, v = JSON_CACHE.get(k);
  if (v !== undefined) return v === "wait" || v === "err" ? null : v;
  JSON_CACHE.set(k, "wait");
  fetch(fileUrl(p, f)).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => { JSON_CACHE.set(k, j && j.v === 1 ? j : "err"); FOLD.delete(th); sayLater(th); }, () => {
    const n = (TRIES.get(k) || 0) + 1; TRIES.set(k, n); JSON_CACHE.set(k, "err");
    if (n < 5) setTimeout(() => { JSON_CACHE.delete(k); FOLD.delete(th); say(th); }, 5000 * n);
  });
  return null;
}
/** Does an offer print a figure: marks of its own, a picture, or a fence of another kind in its text? */
export const figure = r => r.marks.length > 0 || ["![", "```", "~~~"].some(x => r.printed.includes(x));
/** An answer's marks where the tutor meant them on sheet s (grammar.js ruled). first: the answer's first fence for s. A few marks
 *  can only be judged when all they may be about is known: not on a message, while ink hasn't loaded (wait), or by a printed
 *  figure whose foot didn't come with the last ink (top, snap.js), or that was printed after it. */
export function meant(s, marks, first = true) {
  const sent = s.layers.filter(l => l.own), msg = /^m-/.test(s.sid);
  const figs = s.offers.filter(o => figure(o.parsed)), ink = sent.at(-1), known = figs.every(o => ink?.top >= 0 && o.t < ink.t);
  const seen = first && !msg && !sent.some(l => l.wait) && known ? [...figs.map(o => o.parsed), ...s.layers.filter(l => !l.own)].flatMap(l => l.marks).map(reach) : null;
  return ruled(marks, sent, { of: s.sid === "board" ? "board" : /^f-/.test(s.sid) ? "page" : "", seen, top: figs.length ? ink?.top : null });
}
const DRAWN = new Set(["graph", "stems", "axes", "zplane", "splane", "image", "embed", "table", "block", "opamp", "path"]);
// about where a mark the tutor drew stands: a point small, words one line, a figure as large as they come. One tied to a word could be anywhere
const reach = m => { if (!m.pts?.length) return [-1 / 0, -1 / 0, 1 / 0, 1 / 0]; const b = bbox(m.pts), w = m.w || m.r * 2 || 0, h = m.h || m.r * 2 || 0;
  if (m.k === "text") return [b.x, b.y - LINE, b.x + 8 * (m.label || "").length, b.y + LINE];
  const [p, q] = DRAWN.has(m.k) ? [w || 480, h || 300] : [w / 2, h / 2]; return [b.x - p, b.y - q, b.x + b.w + p, b.y + b.h + q]; };
export const isPerson = who => who === "person";
const FOLD = new Map();   // th -> {n, sheets}
/** Every sheet in chat th: Map sid -> {sid, offers:[{post, n, parsed}], home, title, paper, h, layers:[...]}.
 *  A layer: {who, post, t, own: true, strokes, erase} or {who, post, t, marks, skipped}. */
export function fold(th) {
  const d = S.threads.get(th), posts = d ? d.posts : [];
  const c = FOLD.get(th); if (c && c.n === posts.length && c.last === (posts.at(-1) || {}).id) return c;
  const sheets = new Map(), agents = new Map(), byPost = new Map();
  const get = sid => { let s = sheets.get(sid); if (!s) { s = { sid, offers: [], home: null, title: null, paper: "dot", h: 6 * LINE, layers: [] }; sheets.set(sid, s); } return s; };
  for (const p of posts) {
    if (isPerson(p.from)) {
      for (const f of p.files || []) {
        const m = INKF.exec(f.name); if (!m) continue;
        const j = inkJson(th, p, f), s = get(m[1]);
        // a picture the person put on the sheet went as a file of a post (fp: this one, or the one that first sent it)
        const sts = j ? (j.strokes || []).map(st => st.k === "pic" && st.f ? { ...st, fp: st.fp || p.id, url: fileUrl({ id: st.fp || p.id }, { name: st.f }) } : st) : [];
        s.layers.push({ who: p.from, own: true, post: p.id, t: p.t, strokes: sts, erase: j ? j.erase || [] : [], wait: !j, h: j && j.h, top: j ? j.top : undefined });
        if (!s.title && j && j.title) s.title = j.title;
        if (j) for (const k of ["file", "name", "p", "rev"]) if (j[k] != null && s[k] == null) s[k] = j[k];   // a file's page (ink/onfile.js): the first version drawn on stays
      }
      continue;
    }
    if (!p.text || !/ink/i.test(p.text)) continue;
    let n = 0;
    for (const f of fences(p.text)) {
      const r = parseInk(f.info, f.code);
      if (r.info.on) {
        const s = get(r.info.on);
        if (!agents.has(p.from)) agents.set(p.from, agents.size % 4 + 1);
        if (r.marks.some(m => m.k === "clear")) for (const l of s.layers) if (l.who === p.from && !l.own) l.cleared = true;
        const l = { who: p.from, post: p.id, t: p.t, marks: meant(s, r.marks.filter(m => m.k !== "clear"), !(byPost.get(p.id) || []).some(x => x.sid === r.info.on)), skipped: r.skipped, code: f.code };
        s.layers.push(l); (byPost.get(p.id) || byPost.set(p.id, []).get(p.id)).push({ sid: r.info.on, layer: l });
      } else {
        const id = r.info.id || p.id + "." + n; n++;
        const s = get(id);
        s.offers.push({ post: p.id, t: p.t, who: p.from, n: n - 1, parsed: r, code: f.code });
        s.home = p.id; s.homeN = n - 1; s.title = r.info.title || s.title; s.paper = r.info.paper; s.h = r.info.h; s.lines = r.info.lines; s.by = p.from;
        if (r.marks.length && !agents.has(p.from)) agents.set(p.from, agents.size % 4 + 1);
      }
    }
  }
  // An agent's fence on a sheet the chat doesn't have (the tutor named one for a pasted picture, which has none; study bench divider-1,
  // 13 Dec): its post offers a blank sheet under that name, so the marks draw there instead of a "No sheet" card with nothing on it.
  for (const s of sheets.values()) {
    const l = s.layers[0];
    if (s.offers.length || !l || l.own || /^m-|^board$|^f-/.test(s.sid)) continue;
    s.offers.push({ post: l.post, who: l.who, n: -1, parsed: parseInk("", ""), code: "" }); s.home = l.post; s.homeN = -1; s.by = l.who; s.adopted = true;
  }
  const out = { n: posts.length, last: (posts.at(-1) || {}).id, sheets, agents, byPost };
  FOLD.set(th, out);
  return out;
}
addEventListener("ink:change", e => { if (e.detail && e.detail.th && !e.detail.pendOnly) FOLD.delete(e.detail.th); });
export const agentPen = (th, who) => { const n = fold(th).agents.get(who); return `var(--ag-${n || 1})`; };
/** The sheet id an offer fence in post id gets: its id=, else <post>.<n>, n counting the offers in that post (matched by its text). */
export function offerId(post, info, code) {
  const r = parseInk(info, code); if (r.info.id) return r.info.id;
  let n = 0;
  for (const f of fences(post && post.text)) { const q = parseInk(f.info, f.code); if (q.info.on) continue; if (!q.info.id && f.code === code) return post.id + "." + n; n++; }
  return (post ? post.id : "x") + "." + 0;
}

// ---- marks the whiteboard drew from a reply still being written (live.js): its post's layer doesn't write them on again ----
const STREAMED = new Map();   // who \0 th \0 sid -> {n, t}
export function streamedSet(who, th, sid, n) { STREAMED.set(who + "\0" + th + "\0" + sid, { n, t: Date.now() }); }
export function streamedTake(who, th, sid) {
  const k = who + "\0" + th + "\0" + sid, v = STREAMED.get(k); if (!v) return 0;
  STREAMED.delete(k); return Date.now() - v.t < 120e3 ? v.n : 0;
}

// ---- who is shown: per sheet, by author (this page only) ----
const HIDE = new Map();
export const hidden = (th, sid) => HIDE.get(th + "\0" + sid) || new Set();
export function toggleHidden(th, sid, who) {
  const k = th + "\0" + sid, s = new Set(hidden(th, sid)); s.has(who) ? s.delete(who) : s.add(who); HIDE.set(k, s); say(th);
}

// ---- the write-on plays once, and only for a fresh post ----
const PLAYED = "ink:played";
const played = () => { try { return new Set(JSON.parse(localStorage.getItem(PLAYED) || "[]")); } catch (e) { return new Set(); } };
export function shouldPlay(post) {
  const p = S.byId[post]; if (!p || Date.now() - p.t > 15 * 60e3) return false;
  return !played().has(post);
}
export function markPlayed(post) {
  const s = played(); if (s.has(post)) return; s.add(post);
  try { localStorage.setItem(PLAYED, JSON.stringify([...s].slice(-300))); } catch (e) {}
}

/** Every id the person has erased on a sheet, sent, held or pending: their own strokes' ids, and agents' marks as a:<post>:<n>
 *  (the person, 120116155d82: "make it possible for me to delete or erase agent text"). */
export function erasedIds(th, sid) {
  const out = new Set(), s = fold(th).sheets.get(sid), p = own(pend(th).sheets, sid), hd = own(HOLD.get(th), sid);
  if (s) for (const l of s.layers) if (l.own) for (const e of l.erase) out.add(e);
  for (const e of (p && p.erase) || []) out.add(e);
  for (const e of (hd && hd.erase) || []) out.add(e);
  return out;
}
/** All the person's strokes on a sheet, sent and pending, with erased ones taken out: [{...stroke, pending}]. Their pictures
 *  ({k: "pic", p: [corner, corner], src | f}) ride in the same list, so moves, undo and sending treat them alike; they are left
 *  out here unless pics is true (ownPics: only them), as are the items that place agents' marks the person moved (adjOf). */
export const ownPics = (th, sid) => ownStrokes(th, sid, true).filter(st => st.k === "pic");
/** Where the person moved or resized agents' marks on a sheet: mark id -> its adj item (editStrokes), the last one for each. */
export function adjOf(th, sid) { const m = new Map(); for (const st of ownStrokes(th, sid, true)) if (st.k === "adj") m.set(st.ref, st); return m; }
export function ownStrokes(th, sid, pics = false) {
  const s = fold(th).sheets.get(sid), p = own(pend(th).sheets, sid), sentGone = new Set(), sent = [];
  if (s) for (const l of s.layers) if (l.own) { for (const e of l.erase) sentGone.add(e); for (const st of l.strokes) sent.push(st); }
  const hd = HOLD.get(th), held = own(hd, sid), have = new Set(sent.map(x => x.id));
  if (held && ((Date.now() - held.t > 120e3 && !pinned(th, sid)) || (held.strokes.every(x => have.has(x.id)) && held.erase.every(e => sentGone.has(e))))) { delete hd[sid]; touch(th, sid); }
  const live = own(hd, sid), gone = new Set([...sentGone, ...(p ? p.erase : []), ...(live ? live.erase : [])]);
  const out = sent.filter(st => !gone.has(st.id));
  if (live) for (const st of live.strokes) if (!have.has(st.id) && !gone.has(st.id)) out.push(st);
  if (p) for (const st of p.strokes) out.push({ ...st, pending: true });
  return pics ? out : out.filter(st => !st.k);
}
