// The composer: write a message, attach files (button, paste or drop), name an agent with @, reply, send.
// Up and Down walk the person's past messages like a shell's history; Tab finishes what they've started typing from them.
// App mode only (can("post")). Everything lives here, outside the render, so polls never touch what the person is doing:
// - a draft per thread (text, reply, quote, chosen recipient, name), kept in localStorage, so it survives leaving and reloading;
//   a quote ("Ask about this") and a reply are chips above the box, never text in it (R7 step 2: nothing is pasted into the box);
//   the quote still goes in front of the words on the wire (quotePrefix), since the core ignores the post's quote field;
// - interrupt mode (R7 step 2): the Interrupt link on the line above the box arms it; only then does Send (or Enter) interrupt;
// - OUT, messages on their way: they show at once as "Sending…", settle when the board has them, and a failed one keeps
//   its text and offers Retry, Edit and Discard. The board is append-only, so nothing here suggests unsending a posted one.
import { uploadFile } from "../core/upload.js";
import { h, lit, tr, selecting } from "../core/dom.js";
import { stopNow } from "../actions.js";
import { S, OUTSIDE, can, emit, jget, post, poll, loadApp, fullEnded, kept, keep as keepTyped, KEPT_NOTE, UNSURE, unread, answered200 } from "../core/store.js";
import { simpleOn, hiveName } from "../core/simple.js";
import { foci, focusById, focusOf, focusName, listed, threadLine } from "../core/foci.js";
import { go, moves } from "../core/router.js";
import { isAgent, agentish, isRunning, agentCard, agentMono, agentLabel, labelCodes, capFirst, ownStep, plainStep, summing, inConversation, agentStatus, threadPeople, partner, displayText, chatText, typedText, threadTitle, threadState, modelName } from "../core/model.js";
import { short, mdPlain, now, fix, excerpt } from "../core/format.js";
import { backBeside, button, fieldErr, fileTile, icon, input, invalid, statusDot } from "./kit.js";
import { fileKind } from "./filekind.js";
import { sixSeven } from "../core/sixseven.js";
import { startCall, phoneReady, inCall } from "./phone.js";
import { startStudy } from "./study.js";
import { run as eggRun } from "../core/easter.js";
import { wordBoxButton, wordBoxOn, wordBoxToggle, wordBoxIsOpen, wordBoxPanel, forCard, replyWord, cardWhy, openApproval, backFromCard, leftBy, sawApproval } from "./rootword.js";
import { approveLabel, kindOf } from "./wordkind.js";
import { rootBox, boxOrigin, boxTakes, boxSides, focusBox, boxFiles, boxLeft } from "./rootbox.js";
import { runMeta } from "./runmeta.js";
import { delivery } from "./message.js";   // circular, used only at render time
import { TOOL as INK_TOOL, inkPending, clearPending, clearSent, pend as inkPend, fold as inkSheets, writePage, pinHold, unpinHold, holdKept } from "../ink/store.js";
import { thumb as inkThumb, sheetTitle, openFocus } from "../ink/sheet.js";
import { afterClose } from "./backclose.js";
import { lookA } from "./looka.js";
import { newPic, takePic, dropPic } from "./heldpic.js";

// menu: which of the bar's menus is open (to | add | aa | model), or false. mode: thread → "interrupt" while armed.
// sent: thread → the interrupt just sent there ({who, it, at, seen}), for the live line's stopping → reading → normal.
// Two boxes can be on screen: the conversation's and a side chat's (sidechat.js). th is the one in use (the @ list, menus and
// history are its own); slot: which thread each place holds; md and sig are kept per thread. focus: true puts the cursor in the
// conversation's box, a thread's key in that box.
/** On a phone an empty box nobody is writing in rests as one row: +, the words, the mic, Send (css/phone.css; the person, 12241112204d: "everything's
 *  just too big"). A tap in its field opens it, and it stays open until a press outside it finds it empty, so no button moves away under a finger. */
const REST = { open: null };
if (typeof document !== "undefined") document.addEventListener("focusin", e => {   // here and not on the node: core/dom.js hands out no focusin
  const c = e.target.classList?.contains("cp-t") && e.target.closest(".cp"); if (c) { REST.open = c.getAttribute("data-key"); c.removeAttribute("data-rest"); }
});
if (typeof document !== "undefined") document.addEventListener("click", e => {
  if (!REST.open || e.target.closest?.(".cp,.pop,[role=menu],[role=listbox],[role=dialog],dialog,.sheet") || !e.target.isConnected) return;
  REST.open = null; document.querySelectorAll(".cp[data-empty]").forEach(n => n.setAttribute("data-rest", ""));
}, true);
const CP = { update: null, side: null, th: undefined, slot: {}, focus: false, ac: null, menu: false, drag: false, sig: {}, md: new Set(), hist: null, mode: {}, sent: {} };
// The secret box (the person, 11041306e4d2): a name and a hidden value saved straight to /api/secret. The value never enters the draft, the board or localStorage.
const SB = { th: null, open: false, rows: [{ name: "", value: "" }], say: "", tone: null, busy: false, lost: false };
const refresh = () => { if (CP.update) CP.update(); if (CP.side) CP.side(); };
/** What CP.focus holds to put the cursor in th's box: the side chat's if it is there, else the conversation's. */
const aim = th => (th && CP.slot.side === th ? th : true);
/** A new side chat's box has no thread yet: its draft and its messages on their way are kept under its conversation's. */
export const sideKey = main => "side:" + main;
const sideMain = th => (th && th.startsWith("side:") ? th.slice(5) : null);
const NOREPLY = new Set();   // anchors of new side chats whose reply was taken off in root's box
function use(th) { if (CP.th === th) return false; CP.th = th; CP.ac = null; CP.menu = false; CP.hist = null; return true; }
/** The side chat's box is gone (the panel closed or shows something else): the keys act on the conversation's box again. */
/** What goes after the words of a side chat's first message (the quoted post), said by the panel before it is sent. */
export const sideTail = (key, tail, about) => SIDE.set(key, { tail, about });
export function releaseSide() { CP.side = null; delete CP.slot.side; if (CP.slot.main !== undefined) use(CP.slot.main); }
export const IMGNAME = /\.(png|jpe?g|gif|webp)$/i;
const size = n => (n >= 1048576 ? fix((n / 1048576), 1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " kB" : n + " B");

// ---- drafts ----
const D = new Map();
const dkey = th => "draft:" + (th || "(new)");
export function draft(th) {
  const k = dkey(th); let d = D.get(k);
  if (!d) {
    let v = {}; try { v = JSON.parse(localStorage.getItem(k) || "{}"); } catch (e) {}
    d = { th: th || null, text: v.text || "", replyId: v.reply || null, reply: null, quote: v.quote || null, to: v.to || null, name: v.name || "", naming: !!v.name, model: v.model || "", effort: v.effort || "", focus: v.focus || "", track: v.track || "", auto: !!v.auto, files: [], fsig: "", err: "" };
    D.set(k, d); loadFiles(d);
    // A reload puts the draft back and the caret in it (R-1111-r16a), but not on a phone, where it would raise the keyboard.
    if (d.text && performance.now() < 8000 && innerWidth > 600) CP.focus = true;
  }
  if (!d.reply && d.replyId && S.byId[d.replyId]) d.reply = S.byId[d.replyId];
  return d;
}
/** What is typed under one key and not sent goes on under another: a new side chat's box, once its first message made the thread. */
export function moveDraft(from, to) {
  const a = draft(from); if (!a.text && !a.files.length && !a.quote) return;
  const b = draft(to); Object.assign(b, { text: a.text, files: a.files, quote: a.quote, model: a.model, effort: a.effort }); keep(b);
  Object.assign(a, { text: "", files: [], quote: null }); keep(a);
}
/** Is there unsent text or an unsent file left in this thread's composer (this browser only)? */
export function hasDraft(th) {
  const d = D.get(dkey(th)); if (d && (d.text.trim() || d.files.length)) return true;
  if (!d && HELD.has(dkey(th))) return true;
  try { return !!(JSON.parse(localStorage.getItem(dkey(th)) || "{}").text || "").trim(); } catch (e) { return false; }
}
/** The next new chat goes in this project (and named track in it), from a project page's New chat. auto: the page picked it, not the picker,
 *  so an abandoned one is let go once the home or another New chat is opened. "" lets go of one the page picked. */
export function newChatIn(focus, track) {
  const d = draft(null); if (!focus && !d.auto) return;
  d.focus = focus || ""; d.track = focus && track || ""; d.auto = !!focus; keep(d);
}
/** Which project the new chat in root's box goes to: its send carries none, so rootbox.js files the chat once it is posted. took() lets the pick go. */
const filing = () => { const d = draft(null); return d.focus ? { focus: d.focus, track: d.track || "" } : null; };
const filingTook = () => { const d = draft(null); d.focus = d.track = ""; d.auto = false; keep(d); refresh(); };
function keep(d) {
  const k = dkey(d.th), rid = d.reply ? d.reply.id : d.replyId, was = !!d.nokeep; d.nokeep = !!window.nothingKept;
  try { if (d.text || rid || d.quote || d.to || d.name || d.model || d.effort || d.focus) localStorage.setItem(k, JSON.stringify({ text: d.text, reply: rid, quote: d.quote, to: d.to, name: d.name, model: d.model, effort: d.effort, focus: d.focus, track: d.track || "", ...(d.auto ? { auto: true } : {}) })); else localStorage.removeItem(k); } catch (e) { d.nokeep = true; }
  d.nokeep = d.nokeep && !!d.text.trim(); if (d.nokeep !== was) refresh();   // storage full or blocked: a line under the box says so, and closing the page asks first
  keepFiles(d);
}
// Files attached and not sent stay with the draft too, until sent or removed (the person, 11300015c8aa: "drafts should exist as well as for
// attached material"). localStorage holds text only, so the files themselves go to IndexedDB under the draft's key and come back on a reload.
const FDB = "hive-draft-files", FST = "files";
let fdb = null;
const fopen = () => fdb || (fdb = new Promise((ok, no) => { const r = indexedDB.open(FDB, 1); r.onupgradeneeded = () => r.result.createObjectStore(FST); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }).catch(() => null));
const fsig = fs => fs.filter(f => f.file && !f.ink).map(f => f.name + ":" + f.size).join("|");
// The browser writes them in the background, a 3 MB one for a second or more on a busy disk. Until that is done, and for as long as the browser has
// no room for them, a reload would lose them: the browser asks before the page goes, and a line under the files says so (some phones never ask).
const HELD = new Set();   // the draft keys with files in the store, for hasDraft: a box not opened since the reload has none in D
const held = (k, on) => { if (HELD.has(k) === on) return; if (on) HELD.add(k); else HELD.delete(k); emit({ drafts: true }); };   // the list's Draft mark
function keepFiles(d) {
  const sig = fsig(d.files); if (sig === d.fsig) return; d.fsig = sig;
  const k = dkey(d.th), v = d.files.filter(f => f.file && !f.ink).map(f => f.file), n = d.fput = (d.fput || 0) + 1;
  d.hold = v.length ? "saving" : ""; d.holdSay = d.holdSay && !!v.length;
  if (v.length) setTimeout(() => { if (d.fput === n && d.hold === "saving" && !d.holdSay) { d.holdSay = true; refresh(); } }, 800);
  fdo("readwrite", s => (v.length ? s.put(v, k) : s.delete(k))).then(r => {
    if (r !== null) { held(k, !!v.length); if (FBC) FBC.postMessage(k); }
    if (d.fput !== n) return;   // changed again meanwhile: the later write answers
    const said = d.holdSay; d.hold = v.length && r === null ? "lost" : ""; d.holdSay = !!d.hold; if (said || d.hold) refresh();
  });
}
const fromStore = v => (Array.isArray(v) ? v : []).filter(f => f instanceof Blob).map(f => ({ file: f, name: f.name, size: f.size, url: IMGNAME.test(f.name) ? newPic(f) : null }));
function loadFiles(d) {
  const k = dkey(d.th);
  fdo("readonly", s => s.get(k)).then(v => {
    if (!Array.isArray(v) || !v.length || D.get(k) !== d) return;
    const fresh = !d.files.length; d.files.unshift(...fromStore(v));
    if (fresh) d.fsig = fsig(d.files); else keepFiles(d);   // already in the store as they are, unless one was attached meanwhile
    refresh();
  });
}
// Two tabs, one draft: the files another tab attached, removed or sent. Without this a later change here wrote over that tab's files in the store.
const FBC = typeof BroadcastChannel === "function" ? new BroadcastChannel(FDB) : null;
if (FBC) FBC.onmessage = e => {
  const k = e.data, d = D.get(k);
  fdo("readonly", s => s.get(k)).then(v => {
    held(k, Array.isArray(v) && !!v.length);
    if (d && D.get(k) === d && !d.hold) {   // this tab's own files still being written, or with no room for them, stay
      const now = fromStore(v), sig = fsig(now);
      if (sig !== fsig(d.files)) { for (const f of d.files) if (f.url && !f.ink) dropPic(f.url); d.files = [...now, ...d.files.filter(f => f.ink || !f.file)]; d.fsig = sig; }
    }
    refresh();
  });
};
addEventListener("beforeunload", e => { if ([...D.values()].some(d => d.hold && d.files.length || d.nokeep && d.text.trim()) || OUT.some(x => onlyHere(x) || (window.nothingKept || !storing) && x.state !== "sent")) { e.preventDefault(); e.returnValue = ""; } });
/** Run one request on the file store (IndexedDB); resolves to its result, or null when the browser has no store or refuses. */
const fdo = (mode, f) => fopen().then(db => db && new Promise(ok => { const t = db.transaction(FST, mode), r = f(t.objectStore(FST)); t.oncomplete = () => ok(r.result === undefined ? true : r.result); t.onerror = t.onabort = () => ok(null); })).catch(() => null);
fdo("readonly", s => s.getAllKeys()).then(v => { for (const k of Array.isArray(v) ? v : []) if (String(k).startsWith("draft:")) HELD.add(k); if (HELD.size) emit({ drafts: true }); });
const field = th => document.querySelector(`.cp[data-key="${CSS.escape("cp:" + (th || "(new)"))}"] .cp-t`);
// Two tabs, one draft: another tab typed, picked or sent in a thread this tab has open, so this tab's copy follows it. Without this a
// stale copy here wrote over the other tab's text on its next keystroke, and a Send there left the sent text in this box to go twice.
window.addEventListener("storage", e => {
  if (e.key === null) { for (const k of [...D.keys()]) if (!D.get(k).files.length) D.delete(k); refresh(); return; }
  if (!e.key.startsWith("draft:")) return;
  const d = D.get(e.key); if (!d) return;
  let v = {}; try { v = JSON.parse(e.newValue || "{}") || {}; } catch (x) {}
  const el = field(d.th);
  if (e.newValue && el && document.hasFocus() && document.activeElement === el) return;   // typing here now: this tab's next keystroke wins
  const rid = v.reply || null;
  if ((d.reply ? d.reply.id : d.replyId) !== rid) d.reply = null;
  Object.assign(d, { text: v.text || "", replyId: rid, quote: v.quote || null, to: v.to || null, name: v.name || "", naming: d.naming || !!v.name, model: v.model || "", effort: v.effort || "", focus: v.focus || "", track: v.track || "" });
  if (el && el.value !== d.text) { el.value = d.text; mdSync(el); }
  refresh();
});

// thread -> the post whose reply shows root's Yes and No: only after the person pressed Approve or Deny on that post's card (ui/quick.js).
// A plain Reply, Quote or Comment never does (the person, 1212194579d3: "I dont need to 'yes no' approval when i reply to a message").
const YN = new Map();   // -> {id, no}: no when it was Deny
/** Root's box answering post id in thread th shows its Yes and No: the card's Approve was pressed, or its Deny (no). */
export function yesNoFor(th, id, no = false) { if (th && id) { YN.set(th, { id, no }); refresh(); } }
/** Do Yes and No for post id stand over th's box now? */
export const yesNoOn = (th, id) => !!id && YN.get(th)?.id === id && draft(th).replyId === id;
// Root's box has its own link to root's page for the post it answers, and this page isn't told when it is pressed. So what stood in the box as the page
// was left is what an approval that comes back is for: that post, unless Deny was the one pressed.
addEventListener("pagehide", () => { const b = boxLeft(); leftBy(b.pressed, b.th, yesNoOn(b.th, b.post) && !YN.get(b.th).no ? b.post : ""); });
/** What the panel says in place of its buttons while root's Yes and No for that post are up, and until the pressed one is on the board; else "". */
export const yesNoSay = (th, id) => id && OUT.some(it => it.boxed && it.state !== "failed" && it.th === th && it.reply && it.reply.id === id && /^(?:yes|no)[.!]?$/i.test(it.text.trim())) ? tr("Sending…") : yesNoOn(th, id) ? tr(YN.get(th).no ? "Press No below." : "Press Yes below, then hold it.") : "";
/** Start a reply to a post from anywhere: opens its thread and puts the cursor in the composer. */
export function replyTo(p) {
  YN.delete(p.th);
  const d = draft(p.th); d.reply = p; d.replyId = p.id; d.to = null;
  if (boxOrigin() && d.quote && d.quote.post && d.quote.post !== p.id) d.quote = null;   // another post's marked words don't go with this reply
  keep(d);
  if (CP.slot.side === p.th && document.querySelector(".pv .cp")) { CP.focus = p.th; return refresh(); }   // a Reply in the side chat answers in its own box
  CP.focus = true; go("comms", p.th); refresh();
}
/** Esc: close the @ list or a menu, else leave interrupt mode, else drop a quote, else cancel a reply. True if it did something. */
export function cancelReply() {
  if (CP.ac) { CP.ac = null; refresh(); return true; }
  if (CP.menu) { CP.menu = false; refresh(); return true; }
  if (CP.th && CP.mode[CP.th]) { disarm(CP.th); return true; }
  const d = CP.th !== undefined && D.get(dkey(CP.th));
  if (d && d.quote) { d.quote = null; keep(d); refresh(); return true; }
  if (!d || !(d.reply || d.replyId)) return false;
  d.reply = null; d.replyId = null; keep(d); refresh(); return true;
}
export const focusComposer = () => { fill(null); CP.focus = true; refresh(); };
/** Text a button put in th's draft, shown in its box at once: a redraw leaves a box with the caret in it alone, and the home's has it from the start (arriveIn). */
function fill(th) { const el = field(th), t = draft(th).text; if (el && el.value !== t) { el.value = t; mdSync(el); } }
/** Ready th's box to answer: replying to post p, or with quote q over it when there is no post to reply to ({who, where, text}), the cursor there.
 *  It moves no page: the box is wherever th's composer is drawn (the side panel's, for a waiting item's Comment: ui/quick.js openQuick). */
export function aimReply(th, p, q, focus = true, to = null) {
  YN.delete(th);
  const d = draft(th), was = { reply: d.reply, replyId: d.replyId, quote: d.quote, to: d.to };
  if (p) { d.reply = p; d.replyId = p.id; d.quote = null; } else if (q) { d.reply = null; d.replyId = null; d.quote = { who: q.who || "", where: q.where || "", text: String(q.text || ""), code: false, ...(q.kind ? { kind: q.kind } : {}), ...(Array.isArray(q.files) && q.files.length ? { files: q.files.filter(x => typeof x === "string").slice(0, 20), at: +q.at || Date.now() } : {}) }; }
  d.to = to || null; keep(d); if (focus) CP.focus = th; refresh();
  const set = { reply: d.reply, quote: d.quote, to: d.to };
  // Undo, for a panel closed with nothing written: the box goes back to the reply, quote and recipient it had, so a look at a waiting item leaves no aim behind
  return () => { const e = draft(th); if (e.text.trim() || e.files.length || e.reply !== set.reply || e.quote !== set.quote || e.to !== set.to) return; Object.assign(e, was); keep(e); refresh(); };
}
/** Puts text under the words already in th's box, which stay. was: what the same button put there before; still there as it was, it is swapped. */
export function addText(th, text, was = "") {
  const d = draft(th), old = d.text.trimEnd(); d.text = was && old.includes(was) ? old.replace(was, () => text) : old ? old + "\n\n" + text : text;
  keep(d); fill(th); CP.focus = aim(th); refresh();
}
/** Put text in a thread's box (null: the home's) and the cursor after it, on the person's own click (Stuff to address's "Go through them with an agent"). Nothing is sent: they edit or send it. */
export function prefill(th, text) { const d = draft(th); if (!d.text.trim()) { d.text = text; keep(d); fill(th); } CP.focus = aim(th); refresh(); }
/** Address the next message in a thread to who (the To menu's choice) and put the cursor in the box. Nothing is typed for the person. */
export function sayTo(th, who) {
  const d = draft(th); if (who) { d.to = who; keep(d); }
  CP.focus = aim(th); refresh();
}
/** Interrupt mode (R7 step 2): open th's conversation with the box armed to interrupt who. Nothing is sent until the person
 *  presses Interrupt (or Enter) there; Esc or × goes back to an ordinary message. From the Interrupt link and Agents › Now. */
export function armInterrupt(th, who) {
  if (!th) return;
  const d = draft(th);
  if (who && recipient(th).who !== who) { d.to = who; keep(d); }
  CP.mode[th] = "interrupt"; CP.menu = false; CP.ac = null; CP.focus = aim(th);
  if (CP.slot.side !== th) go("comms", th);   // armed from the side chat's own box: the conversation stays
  refresh();
}
function disarm(th) { if (!CP.mode[th]) return; delete CP.mode[th]; CP.focus = th; refresh(); }

/** Quote a piece of a message above a thread's box ("Ask about this", a summary's Reply) and put the cursor there.
 *  q: {who, where, text, code}. Only one quote at a time: a new one replaces it. The person's words stay as they are. */
export function quoteRef(th, q) {
  const d = draft(th); d.quote = { who: q.who || "", where: q.where || "", text: String(q.text || ""), code: !!q.code };
  if (q.post) {   // the post it was taken from: root's box takes a quote as the marked part of a reply to that post, so the newest quote picks the reply
    d.quote.post = q.post;
    if (boxOrigin() && (d.reply ? d.reply.id : d.replyId) !== q.post) { d.reply = null; d.replyId = null; }
  }
  keep(d);
  CP.focus = aim(th); refresh();   // a quote from the side chat goes to its box
}
const QMAX = 12;
/** The quote as it goes on the board: "> who, where:" and at most QMAX quoted lines, before the person's words.
 *  A longer quote keeps its start and its last two lines (where Ask puts a plot's slider values or what a page reported). */
export function quotePrefix(q) {
  const lines = q.text.replace(/\s+$/, "").split("\n");
  let body = lines.length > QMAX ? [...lines.slice(0, QMAX - 3), "…", ...lines.slice(-2)] : lines;
  body = body.map(l => (l.length > 300 ? l.slice(0, 299) + "…" : l));
  if (q.code && lines.length > 1) body = ["```", ...body, "```"];
  return `> ${[q.who, q.where].filter(Boolean).join(", ")}:\n` + body.map(l => "> " + l).join("\n") + "\n\n";
}
const MARK_MAX = 600;   // the longest marked part root's box takes
/** The part of a post's own text that quoted words come from: what is drawn drops Markdown marks, and root's box only takes a part
 *  found word for word in the post. The words as given when no such part is found (the box then says it can't match them). */
export function verbatim(raw, sel) {
  raw = String(raw || ""); let out = String(sel || "").trim();
  if (!raw.includes(out)) {
    // link targets, footnote marks and list numbers are in the text but not on the screen
    const hidden = [...raw.matchAll(/\]\([^)\n]*\)|\[\^[^\]\n]*\]|^[ \t]*\d+[.)](?=[ \t])/gm)].map(m => [m.index, m.index + m[0].length]);
    const marks = s => [...s.matchAll(/[\p{L}\p{N}]/gu)];
    const have = marks(raw).filter(m => !hidden.some(([a, b]) => m.index >= a && m.index < b)), want = marks(out).map(m => m[0]);
    const at = want.length ? have.map(m => m[0]).join("\u0000").indexOf(want.join("\u0000")) : -1;
    if (at >= 0) {
      const i = have.map(m => m[0]).join("\u0000").slice(0, at).split("\u0000").length - 1, last = have[i + want.length - 1];
      let a = have[i].index, b = last.index + last[0].length;
      const head = out.match(/^[^\p{L}\p{N}]*/u)[0], tail = out.match(/[^\p{L}\p{N}]*$/u)[0];
      if (head && raw.slice(a - head.length, a) === head) a -= head.length;
      if (tail && raw.startsWith(tail, b)) b += tail.length;
      for (const m of ["**", "`"]) if ((raw.slice(a, b).split(m).length - 1) % 2) {   // a pair the part cuts in half is taken whole
        if (raw.slice(0, a).endsWith(m)) a -= m.length; else if (raw.startsWith(m, b)) b += m.length;
      }
      out = raw.slice(a, b);
    }
  }
  if (out.length > MARK_MAX) { const cut = out.slice(0, MARK_MAX + 1).search(/\s\S*$/); out = out.slice(0, cut > 0 ? cut : MARK_MAX).trimEnd(); }
  return out;
}
const QUOTE_HEAD = /^> [^\n]*:\n(?:>[^\n]*\n)*\n/;

// ---- who it goes to ----
// The server's rule (person_post in dash.py, /api/target): a plain message wakes whoever posted last in the thread.
// The person thinks of it as the agent they've been talking to, so that is the default here, and when the two differ
// the message is sent with that name in front. Typing @name, replying, or choosing in the To menu overrides it.
const TG = { asked: {}, v: {} };   // per thread: the conversation's box and a side chat's ask at once
// A late answer draws the box again once the words selected on the page are let go, or after 20 s (as app.js does): it took them from under the reader
const calm = (n = 0) => { if (selecting() && n < 20) setTimeout(calm, 1000, n + 1); else refresh(); };
function serverWho(th) {
  if (sideMain(th)) return null;   // a new side chat has no thread to ask about yet
  if (TG.asked[th] !== S.ver) { TG.asked[th] = S.ver; jget("/api/target?thread=" + encodeURIComponent(th)).then(t => { TG.v[th] = t; calm(); }).catch(() => {}); }
  return TG.v[th] || null;
}
const MODEL_WORDS = ["opus", "sonnet", "haiku", "fable", "astra"];
/** A focus id in a message is a name too (hive post, the person 110717432468): it reaches the focus's keeper. {id, keeper} or null. */
function focusWord(w) { const f = focusById(w); return f ? { id: f.id, keeper: f.keeper || null } : null; }
/** A thread named with @ gets a copy of the message, for the agent last in it (hive post); its own thread is no target. */
const threadWord = (w, th) => (w !== th && S.threads.has(w) && listed(w) ? w : null);
/** The agent a typed @word reaches: the agent itself, a focus's keeper (a new one in the focus's own thread when nobody keeps it), or null. */
function wordTarget(w, th) {
  if (w === "new" || MODEL_WORDS.includes(w) || isAgent(w)) return w;
  const f = focusWord(w); if (f) return f.keeper || (th && (th === f.id || th === (focusById(f.id).thread || f.id)) ? "new" : null);
  return null;
}
function namedWord(text, th) {
  for (const m of text.matchAll(/(?:^|\s)@([\w.-]+)/g)) if (wordTarget(m[1], th)) return m[1];
  return null;
}
const named = (text, th) => { const w = namedWord(text, th); return w ? wordTarget(w, th) : null; };
/** Was p stopped by the person in this conversation, with nothing from it since? */
function stoppedHere(th, p) {
  const ps = S.threads.get(th)?.posts || [];
  for (let i = ps.length - 1; i >= 0; i--) { if (ps[i].from === p) return false; if (ps[i].stopped === p && ps[i].from === "dash") return true; }
  return false;
}
/** Who answered the person's last message in p's place: p had ended without a word on it, so its heir did (post 122616194378). null when p did, or runs. */
function answeredFor(th, p) {
  if (!S.live || isRunning(p) || S.pending[p]) return null;
  const ps = S.threads.get(th)?.posts || [];
  for (let i = ps.length - 1, who = null; i >= 0; i--) {
    const q = ps[i]; if (q.from === p) { if (!q.men.length || q.men.includes("person")) return null; continue; }
    if (OUTSIDE.has(q.from)) return who;
    if (!who && isAgent(q.from) && !q.men.length && q.via !== "relay") who = q.from;   // the last one that spoke to the person, not a note to an agent
  }
  return null;
}
/** {who: name | "new" | null, why: reply | named | chosen | partner | last | first, server: who the server would wake} */
export function recipient(th) {
  if (!th) return { who: "new", why: "first" };
  if (sideMain(th)) return { who: "new", why: "btw" };
  const d = draft(th), s = serverWho(th), sv = s && s.who;
  if (isBtw(d.text) || d.to === "btw") return { who: "new", why: "btw", server: sv };   // typed /btw, or "A new agent, on the side" in To
  if (d.reply) return { who: agentish(d.reply.from) ? d.reply.from : sv, why: "reply", server: sv };
  const w = namedWord(d.text, th); if (w) return { who: wordTarget(w, th), why: "named", server: sv, to: w };
  if (d.to) return { who: wordTarget(d.to, th) || d.to, why: "chosen", server: sv, to: d.to };
  // E203c: right after Stop, the next message goes back to the agent that was stopped (named, so the starter starts it again), on its own model
  const lp = S.threads.get(th)?.posts.at(-1);
  if (lp && lp.stopped && lp.from === "dash" && isAgent(lp.stopped)) return { who: lp.stopped, why: "last", server: sv, stopped: true };
  const p = partner(th);
  // The one it talked to was stopped and another agent took over: the box is for the one at work, or Stop is missing for its whole run.
  const heir = p && !isRunning(p) && stoppedHere(th, p) && S.live ? S.live.agents.find(a => a.thread === th && a.alive && a.name) : null;
  if (heir) return { who: heir.name, why: "last", server: sv };
  const took = p && answeredFor(th, p); if (took) return { who: took, why: "last", server: sv };
  if (p) return { who: p, why: sv && sv !== p ? "partner" : "last", server: sv };
  // The target is fetched when the board changes, and a run starting doesn't change the board: an agent already running here still counts.
  const run = !sv && S.live && S.live.agents.find(a => a.thread === th && a.alive && a.name);
  return { who: sv || (run ? run.name : "new"), why: sv || run ? "last" : "first", server: sv };
}
const STEP = /^(approve|deny) step [0-9a-f]{6}-[0-9a-f]{8}$/i;   // core/broker.py takes this line alone: on a line of its own, so no name goes before it
function wire(th, d, r) {
  if (th && !d.quote && (d.dec || r.why !== "btw") && STEP.test(d.text.trim())) return d.text.trim();   // dec: a press on the message goes to the broker whatever the box is set to
  let t = (d.quote ? quotePrefix(d.quote) : "") + (d.text.trim() ? d.text : "");   // files with no words go as they are: the post shows them, no "Attached:" line
  if (r.why === "btw" && !isBtw(t)) t = "/btw " + t;   // picked in the To menu: the wire carries it, the box never shows it
  if (!th || r.why === "reply" || r.why === "named" || r.why === "first" || r.why === "btw") return t;   // /btw goes to a fresh agent in a side thread (person_post)
  if (!t && r.why !== "chosen") return "";   // files with no words and no To picked: nothing is added to the text (R7 step 2)
  if (r.to && r.to !== r.who && !named(t, th)) return "@" + r.to + " " + t;   // a focus picked in the To menu: hive post finds its keeper and marks the post
  if (r.who === "new") return "@new " + t;
  if (r.who && (r.who !== r.server || r.stopped)) return "@" + r.who + " " + t;   // stopped: unnamed, a killed agent's message goes to its heir
  return t;
}

/** "/btw question": a side question about this conversation, answered in its own side thread so this one's agent never sees it. */
export const isBtw = t => /^\s*\/btw(\s|$)/i.test(t || "");

const SIDE = new Map();   // a new side chat's key -> what goes after its question (the quote it is about, sidechat.js)

// ---- messages on their way ----
export const OUT = [];
let lid = 0;
// A message that wasn't sent (no network, the Hive down) stays through a reload (WCAG 2.2.5): its words, who it's to and what it answers are
// kept in this browser until it is sent or discarded. Its files (a voice memo) are kept too, in IndexedDB under "out:<uid>", from the moment
// Send is pressed (the person, 12011330060f; 11281812dde9: no recording may be lost); if the browser couldn't keep one, it says to attach it again.
const UNSENT = "hive.cp.unsent";
// Two tabs share it (the Hive open twice): each item has its own uid, a save merges with what the other tabs keep instead of overwriting it,
// a tab hears the others' changes (the storage event) so a message sent or discarded there leaves here too, and Try again claims the item
// first, so the other tab drops it rather than offering to post it a second time.
const TAB = Math.random().toString(36).slice(2, 10);
// The sending tab renews its claim while it sends (deliver), so one this old belongs to a tab that was closed or killed. Were it wrong, the message
// would only be asked for twice: the server posts a uid once (dash.py post_once).
const CLAIM_MS = 15000;
const NET_ERR = "no connection. It goes by itself when you're back online";
/** Its files are on this page only: not in the browser's store (still being written, or refused) and not on the Hive yet. A reload loses them, so the browser asks first. */
const onlyHere = x => !!x.unkept && !x.refs && x.state !== "sent";
let storing = true;   // false: this browser keeps nothing (storage full or blocked), so a message missing from it wasn't sent elsewhere
const readUnsent = () => { try { const v = JSON.parse(localStorage.getItem(UNSENT) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const writeUnsent = v => { try { v.length ? localStorage.setItem(UNSENT, JSON.stringify(v)) : localStorage.removeItem(UNSENT); storing = true; } catch (e) { storing = false; } };
const claimedElsewhere = x => !!x && !!x.by && x.by !== TAB && Math.abs(Date.now() - (x.at || 0)) < CLAIM_MS;   // abs: a claim from ahead of a clock that was set back would hold for as long as the clock was off
// One still on its way is kept as "goes by itself" (net): if this tab is closed or killed before the answer, the next one sends it again.
const pack = x => ({ uid: x.uid, th: x.th, shown: x.shown, text: x.text, wire: x.wire, reply: x.reply ? { id: x.reply.id, from: x.reply.from, text: x.reply.text, th: x.reply.th } : null,
  quote: x.quote, about: x.about || null, ...(x.state === "sending" ? { by: TAB, at: Date.now() } : {}), to: x.to, name: x.name, model: x.model, effort: x.effort, focus: x.focus, track: x.track, t: x.t, err: x.err, net: x.net || x.state === "sending" || undefined, dec: x.dec || undefined, inks: x.inks && x.inks.length ? x.inks : undefined, refs: x.refs || null, lost: x.refs ? [] : x.files.map(f => f.name).concat(x.lost || []) });
/** Write this tab's unsent messages, keeping the ones other tabs hold; gone: uids sent, discarded or taken back into a box here. */
function saveUnsent(gone = []) {
  const mine = OUT.filter(x => x.state === "failed" && !x.boxed || (x.tried && x.state === "sending")), here = new Set(OUT.map(x => x.uid));
  for (const uid of gone) fdo("readwrite", s => s.delete("out:" + uid));
  writeUnsent(readUnsent().filter(x => x.uid && !here.has(x.uid) && !gone.includes(x.uid)).concat(mine.map(pack)));
}
// Its kept files come back from the file store; Try again waits for the same read (outLoad), so a press before it lands doesn't
// take the "attach it again" path and delete the stored recording (a loaded machine, 2026-12-10).
const outLoad = (it, why) => it.loading ||= fdo("readonly", s => s.get("out:" + it.uid)).then(v => {
  if (!Array.isArray(v) || it.files.length || !it.lost.every(n => v.some(f => f.name === n))) return;
  it.files = v.map(f => ({ file: f, name: f.name, size: f.size, url: IMGNAME.test(f.name) ? newPic(f) : null }));
  it.lost = []; it.err = why; it.lid = ++lid; if (netDue(it)) netSoon(3000); refresh();   // it was left out of the first try: its file wasn't back yet
});
const restore = x => {
  const why = String(x.err || (x.net ? NET_ERR : "it didn't reach the Hive")).replace(/\.+$/, "").replace(/\. Attach .* again$/, "");
  const it = { ...x, lid: ++lid, files: [], interrupt: false, uploading: false, state: "failed", tried: true, by: undefined, at: undefined,
    err: why + (x.lost && x.lost.length ? `. Attach ${x.lost.join(", ")} again` : "") };
  if (it.lost && it.lost.length) outLoad(it, why);
  if (it.inks && it.inks.length) keepInk(it);
  return it;
};
// Its ink goes back on the board, as it was when it went, until it is sent or discarded (a reload offline used to show the sheet without it).
/** Discarded, or taken back into the box to edit: its ink isn't kept on screen any more, and the Write page drops its note. */
function inkGone(it) { unpinHold(it.uid); if (inkSids(it).length) dispatchEvent(new CustomEvent("ink:gone", { detail: { th: it.th, sids: inkSids(it) } })); }
function keepInk(it) {
  pinHold(it.uid, it.th, it.inks);
  fdo("readonly", s => s.get("out:" + it.uid)).then(async v => {
    if (!Array.isArray(v) || !OUT.includes(it)) return;
    const urls = {}; for (const f of v) if (f instanceof Blob && IMGNAME.test(f.name)) urls[f.name] = URL.createObjectURL(f);
    for (const f of v) { const sid = f instanceof Blob && (/^ink-(.+)\.json$/.exec(f.name) || [])[1]; if (!sid) continue;
      try { holdKept(it.uid, it.th, sid, JSON.parse(await f.text()), urls); } catch (e) {} }
  }).catch(() => {});
}
{ const v = readUnsent(); let fixed = false;
  for (const x of v) { if (!x.uid) { x.uid = TAB + "-" + (lid + 1); fixed = true; } OUT.push(restore(x)); }   // a list saved before uids: number it once
  if (fixed) writeUnsent(v); }
// A reload or a closed tab ends this tab's sends: give up their claim on the way out, so Try again works at once on the next load.
window.addEventListener("pagehide", () => { const v = readUnsent(), my = v.filter(x => x.by === TAB); if (my.length) { for (const x of my) { delete x.by; delete x.at; } writeUnsent(v); } });
// Another tab changed the list: drop what it sent, discarded or is sending now; show what failed there.
window.addEventListener("storage", e => { if (e.key === UNSENT || e.key === null) syncUnsent(); });
let syncT = 0;
function syncUnsent() {
  const v = readUnsent(), by = new Map(v.map(x => [x.uid, x])); let changed = false;
  for (let i = OUT.length - 1; i >= 0; i--) { const x = OUT[i]; if (x.state !== "failed" || x.boxed) continue; const s = by.get(x.uid); if (!s || claimedElsewhere(s)) { unpinHold(x.uid); OUT.splice(i, 1); changed = true; } }
  const have = new Set(OUT.map(x => x.uid));
  for (const x of v) if (x.uid && !have.has(x.uid) && !claimedElsewhere(x)) { OUT.push(restore(x)); changed = true; }
  if (changed) { refresh(); if (!netT && OUT.some(netDue)) netSoon(); }
  clearTimeout(syncT); if (v.some(claimedElsewhere)) syncT = setTimeout(syncUnsent, CLAIM_MS + 500);   // that tab may be killed before it is done: then its message comes back here
}
// The pictures of the file preview's boxes (markup.js viaBox) ride over the box as a "notes" quote, attached by rootbox.js once the box says
// "posted" or the bubble lands. On the person's phone neither came through and the picture was lost (12011941519c): so a notes quote is also
// attached here, whenever the person's post in that thread naming its first picture shows on the board, and the dash takes one attach per post.
const LANDED = new Set();
function landNotes() {
  for (const d of D.values()) {
    const q = d.quote; if (!d.th || !q || q.post || q.kind !== "notes" || !Array.isArray(q.files) || !q.files.length || !q.at) continue;
    const name = String(q.files[0]).split("/").pop(), ps = (S.threads.get(d.th) || {}).posts || [];
    const p = ps.find(p => p.from === "person" && p.t >= q.at - 2000 && !LANDED.has(p.id) && String(p.text || "").includes(`[picture: ${name}]`)); if (!p) continue;
    LANDED.add(p.id);
    post("/api/focus", { attach: { th: d.th, post: p.id, who: q.who || "", where: q.where || "", text: q.text || "", kind: "notes", files: q.files } })
      .then(r => { if (!r || !r.ok) throw new Error(r && r.error || "unknown error"); if (d.quote === q) { d.quote = null; keep(d); } d.err = ""; refresh(); },
        e => { d.err = tr("The pictures of your boxes didn't attach") + ": " + tr(String(e && e.message || e)); refresh(); });
  }
}
function prune() {
  landNotes();
  for (let i = OUT.length - 1; i >= 0; i--) if (OUT[i].id && S.byId[OUT[i].id] || OUT[i].boxed && (boxLanded(OUT[i]) || !OUT[i].hold && Date.now() - OUT[i].t > 120e3)) { passOn(OUT.splice(i, 1)[0]); }
}
// The landed post draws the picture this page still has (message.js attachment; heldpic.js moves the loaded element into it), so it doesn't go blank while the same picture loads again.
const HAD = new Map();
const hadKey = (id, f) => id + "/" + f.size + "/" + f.name;
export function hadUrl(id, f) {
  // the post is often drawn before prune() sees it: its bubble, still in OUT, has the picture
  const same = x => x.url && x.name === f.name && x.size === f.size;
  for (const it of OUT) if (it.files.some(same) && (it.id || (it.boxed ? boxLanded(it) && it.id : (landedPost(it) || {}).id)) === id) return it.files.find(same).url;
  return HAD.get(hadKey(id, f)) || null;
}
function passOn(it) {
  for (const f of it.files) if (f.url) { const k = hadKey(it.id, f); if (it.id && !HAD.has(k)) HAD.set(k, f.url); else dropPic(f.url); }
  while (HAD.size > 20) { const [k, u] = HAD.entries().next().value; HAD.delete(k); URL.revokeObjectURL(u); }
}
// Root's signed box (rootbox.js) sends on its own; it tells this page "sending" the moment Send is pressed, so the bubble shows at once, as the
// page's own box does (the person, 11291600: "it takes too long for messages to get sent when i click send. it should be instant"). Nothing here
// posts it: the bubble is only drawn, settles when the board has the post (its id from "posted", or the same words from the person after it
// began), and goes if the box says "not-sent" (its words stay in the box). If the board never gets it, it turns red and says why (rootbox.js follow;
// it.hold keeps it up till then): a 74 MB zip was dropped while the page said Sent (12272223ae6e). It is never kept as unsent, so no Try again could post it unsigned.
// One post settles one bubble (CLAIMED), and only a post from at most 2 s before Send was pressed: the same words said twice don't take both.
// Root's time can be up to 4 min before the press (the box fetches it ahead), so a post already on the page at the press never counts (it.old),
// and of two bubbles with the same words the older one settles first: a second files-only send ("A file.") took the first one's post and
// vanished (12231321dd8d). A new conversation (th null) lands as the post that starts one.
const CLAIMED = new Set();
const sameWords = (p, it) => p.from === "person" && String(p.text || "").trim() === it.text.trim();
const boxPosts = th => th ? (S.threads.get(th) || {}).posts || [] : S.posts || [];
const boxLanded = it => { const ps = boxPosts(it.th);
  if (it.id || OUT.find(x => x.boxed && !x.id && x.th === it.th && x.text.trim() === it.text.trim()) !== it) return false;
  const t0 = it.at || it.t;   // root's clock once the box said "sent" (rootbox.js sent): a device clock a few seconds fast left the bubble unmatched (120517407c69)
  for (let i = ps.length - 1; i >= 0 && ps[i].t >= t0 - 2000; i--) {
    const p = ps[i]; if (!sameWords(p, it) || CLAIMED.has(p.id) || it.old.has(p.id) || !it.th && p.th !== p.id) continue;
    CLAIMED.add(p.id); it.id = p.id; return true;   // the id: rootbox.js reap attaches a Needs-you quote to it when the box's "posted" comes late
  }
  return false; };
export function boxSending(th, text, files = [], reply = null) {
  const it = { lid: ++lid, uid: TAB + "-b" + Date.now().toString(36) + "-" + lid, th: th || null, text: String(text || ""), files: files.map(f => ({ ...f, url: f.file && IMGNAME.test(f.name) ? takePic(f.file) : null })), reply, quote: null, interrupt: false, to: null, state: "sending", boxed: true, t: Date.now() };
  it.old = new Set(boxPosts(it.th).filter(p => sameWords(p, it)).map(p => p.id));
  OUT.push(it); refresh(); return it;
}
/** how: "gone", "sent" (id once the board has it), or "failed" with the reason in id's place. */
export function boxSettle(it, how, id) {
  const i = OUT.indexOf(it); if (i < 0) return;
  if (how === "gone") { for (const f of OUT.splice(i, 1)[0].files) if (f.url) dropPic(f.url); }
  else if (how === "failed") { it.state = "failed"; it.err = id; }
  else { it.state = "sent"; it.err = ""; if (id) { it.id = id; CLAIMED.add(id); it.hold = false; } }
  refresh();
}
/** Messages for one thread (or null: new work) not on the board yet. */
export function outFor(th) { prune(); const l = OUT.filter(x => x.th === (th || null)), up = onBoard(th, l); return up.size ? l.filter(x => !up.has(x)) : l; }
// A board update can bring a post before the server's answer to its send does: its bubble isn't drawn beside it (12240846d7e7). Only not drawn:
// it stays in OUT until the answer, so a send that fails still shows. The same for one whose answer was lost (net), until netRetry settles it.
// One post hides one bubble, the oldest first.
function onBoard(th, l) {
  const up = new Set(), used = new Set(); if (!th || sideMain(th)) return up;
  for (const it of l) if (!it.boxed && !it.id && (it.state === "sending" || it.state === "failed" && it.net)) { const p = landedPost(it, used); if (p) { used.add(p.id); up.add(it); } }
  return up;
}
// A quiet resend looks as it did: no redraw. The net mark redraws one the Hive refused on its way back: it kept "goes by itself" and never went (2026-12-13).
export const outSig = th => outFor(th).map(x => x.lid + (x.quiet && x.state === "sending" ? "failed" : x.state) + (x.net ? "n" : "") + (x.boxed && x.err || "") + (x.uploading ? "u" : "") + (x.keepNote ? "k" + x.unkept : "")).join();

// The new chat a send started opens by itself, unless you moved on meanwhile (another page, or New chat again): then the page and what you
// type stay (12240846d7e7). Still there and typing on: those words are for the chat just started, so they go along to its box.
// On the phone with the menu open it waits until the menu is shut: every change of address shuts it, so it went away under your finger (01010224a117).
function openSent(it) {
  if (it.moves !== moves()) return;
  const d = document.documentElement;
  if (d.hasAttribute("data-drawer")) { const o = new MutationObserver(() => { if (d.hasAttribute("data-drawer")) return; o.disconnect(); setTimeout(() => afterClose(() => openSent(it)), 0); }); o.observe(d, { attributes: true, attributeFilter: ["data-drawer"] }); return; }
  const el = field(null), typing = !!el && document.activeElement === el;
  moveDraft(null, it.th); if (typing) CP.focus = true;
  go("comms", it.th);
}
// quiet: a resend that goes by itself (netRetry). Its bubble keeps "Not sent … goes by itself" while it tries (message.js), it tries once with
// no waits (netRetry has its own), and a file shows no "Uploading…": after a reload with the Hive down the bubble said "Uploading…" for 30 s.
const ANSWER_MS = 30e3;   // no answer by then (a link that is connected but dead): "Not sent", and it goes again by itself. The server gives a repeat the first try's answer, so a slow one isn't posted twice.
async function deliver(it, quiet) {
  it.state = "sending"; it.quiet = !!quiet; if (!quiet) { it.err = ""; it.moves = moves(); } refresh();
  // A long upload or a slow answer renews this tab's claim, so another tab doesn't offer to send it a second time.
  const claim = setInterval(() => saveUnsent(), CLAIM_MS / 3);
  saveUnsent();
  try {
    if (!it.refs) { it.uploading = !it.quiet && it.files.length > 0; refresh(); const refs = []; for (const f of it.files) refs.push(await uploadFile(f.file, undefined, it.quiet)); it.refs = refs; it.uploading = false; }
    const res = await post("/api/post", { uid: it.uid, text: it.wire, thread: sideMain(it.th) || it.th || it.name || null, reply_to: it.reply ? it.reply.id : null, files: it.refs, simple: simpleOn(), model: it.model || null, effort: simpleOn() ? null : it.effort || null, quote: it.quote || null, ...(it.interrupt ? { interrupt: true } : {}), ...(!it.th && it.focus ? { focus: it.focus, ...(it.track ? { track: it.track } : {}) } : {}), ...(kindOf(it.wire)[0] ? { plain_word: true } : {}) }, { signal: AbortSignal.timeout?.(ANSWER_MS) });   // send() sent it here, not to the card, on purpose (no card for it): dash.py stale_word
    it.id = res.id; it.state = "sent"; it.quiet = false; const thr = it.th;
    if (inkSids(it).length) { unpinHold(it.uid); dispatchEvent(new CustomEvent("ink:sent", { detail: { th: thr, sids: inkSids(it) } })); }   // the Write page says Sent ✓ only now (sheet.js openFocus)
    if (res.id) CLAIMED.add(res.id);
    if (!it.th && res.thread) { it.th = res.thread; openSent(it); loadApp(); }   // the server files it under the focus picked in the box (and the agent gets that group's instructions, E37); a failure leaves it in Misc, where the title menu can file it
    else if (sideMain(thr) && res.thread) { it.th = res.thread; window.dispatchEvent(new CustomEvent("cp:side", { detail: { key: thr, thread: res.thread, uid: it.uid, about: it.about || null } })); loadApp(); }   // a new side chat: the panel goes on to its thread
    else if (res.thread && res.thread !== it.th) { it.th = res.thread; it.aside = true; it.text = it.text.replace(/^\s*\/btw\s*/i, ""); import("./sidechat.js").then(m => m.openSideChat(res.thread, { main: thr })); loadApp(); }   // /btw: it lives in the side thread, opened as a side chat beside this one (sidechat.js); stay here
    poll();
  } catch (e) {
    // "Not sent" shows at once. On a busy disk the browser's own save of the file can take much longer than a refused upload: waiting for it here
    // kept the bubble at "Uploading…" with nothing going (k5029). A reload in that gap loses the file, so the bubble says to keep the page open.
    // One the browser refused to keep (no room) says that at once, and for as long as it waits.
    it.keepNote = it.unkept === "lost" && onlyHere(it);
    if (it.unkept === "saving") setTimeout(() => { if (it.unkept === "saving" && it.state === "failed" && onlyHere(it)) { it.keepNote = true; refresh(); } }, 800);
    it.state = "failed"; it.quiet = false; it.tried = true; it.net = unreachedErr(e); it.uploading = false;
    it.err = unread(e) ? UNSURE : it.net ? NET_ERR : simpleOn() && !/sign in|read-only/.test(e.message) ? "Check your connection, then try again." : e.message;
    if (inkSids(it).length) dispatchEvent(new CustomEvent("ink:senderr", { detail: { th: it.th, sids: inkSids(it), msg: it.err, net: it.net, uid: it.uid } }));
    if (it.net) netSoon(); }
  clearInterval(claim); if (it.state === "sent") fdo("readwrite", s => s.delete("out:" + it.uid));
  saveUnsent(); refresh();
}
// Not reached at all (offline, or the Hive down), or no answer came back: it goes again by itself (netRetry), and its bubble says so. It may have
// landed, and then the server gives the first try's answer (dash.py post_once). A refusal waits for Try again.
const unreachedErr = e => navigator.onLine === false || !!(e && e.unreached) || /couldn't be reached|connection to your Hive dropped/.test(String((e && e.message) || ""));
/** The sheets whose ink a message carries (ink-<sheet>.json from snap.js inkPack; the same names come back from the file store after a reload). */
const inkSids = it => it.inks || (it.files || []).map(f => (/^ink-(.+)\.json$/.exec(f.name) || [])[1]).filter(Boolean);
// Sends that didn't reach the Hive go again by themselves (SB-10): soon after the device says it is back online, and every so often while
// the page is open (Wi-Fi that is up but doesn't reach the Hive), at 5 s, 10 s, 20 s ... up to every 2 minutes. One tab does it (a lock;
// the others hear its claim and drop their copies), one message after another, oldest first. One whose file has to be attached again waits.
const netDue = x => x.state === "failed" && x.net && !(x.lost && x.lost.length && !x.refs);
let netT = 0, netN = 0;
// A connection that dropped after the Hive took the post looks the same as one that never reached it. The server posts a uid once; the page also
// looks for itself, so the bubble settles as soon as the board has it: before it goes again, a post from the person in that thread that ends with the words sent (the server only puts its notes and the name in
// front: dash.py person_post) and has its files, from at most 2 s before Send, settles it instead.
function landedPost(it, used = CLAIMED) {
  if (!it.th || sideMain(it.th)) return null;   // new work and a new side chat: the post makes the thread, so there is nothing to look in
  const ps = (S.threads.get(it.th) || {}).posts || [], want = String(it.wire || "").trim(), names = (it.files || []).map(f => f.name);
  for (let i = ps.length - 1; i >= 0 && ps[i].t >= it.t - 2000; i--) {
    const p = ps[i], have = (p.files || []).map(f => f.name);
    if (p.from !== "person" || CLAIMED.has(p.id) || used.has(p.id) || it.old && it.old.has(p.id) || !(want || names.length) || !String(p.text || "").trim().endsWith(want) || !names.every(n => have.includes(n))) continue;
    return p;
  }
  return null;
}
function netLanded(it) {
  const p = landedPost(it); if (!p) return false;
  CLAIMED.add(p.id); it.id = p.id; it.state = "sent"; it.err = ""; it.net = false;
  if (inkSids(it).length) { unpinHold(it.uid); dispatchEvent(new CustomEvent("ink:sent", { detail: { th: it.th, sids: inkSids(it) } })); }
  fdo("readwrite", s => s.delete("out:" + it.uid)); saveUnsent(); refresh(); return true;
}
function netSoon(ms) { clearTimeout(netT); netT = setTimeout(netRetry, ms ?? Math.min(120e3, 5000 * 2 ** netN++)); }
async function netRetry() {
  netT = 0;
  if (navigator.onLine === false || !OUT.some(netDue)) return;   // the online event starts it again
  try { await poll(); } catch (e) {}   // the board first: a send whose answer was lost on the way may have landed
  const run = async () => { for (const it of OUT.filter(netDue)) if (OUT.includes(it) && it.state === "failed" && !netLanded(it)) await actions.retry(it, true); };
  try { if (navigator.locks) await navigator.locks.request("hive.cp.net", { ifAvailable: true }, l => l && run()); else await run(); } catch (e) {}
  if (OUT.some(netDue)) netSoon(); else netN = 0;
}
addEventListener("online", () => { netN = 0; netSoon(800); });
addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !netT && OUT.some(netDue)) netSoon(500); });
if (OUT.some(netDue)) netSoon(3000);   // kept from before a reload
function queue(th, d, r, interrupt = false) {
  const it = { lid: ++lid, uid: TAB + "-" + Date.now().toString(36) + "-" + lid, th: th || null, text: d.text, files: d.files, reply: d.reply, quote: d.quote || null, interrupt, to: th ? r.who : null, name: th ? null : d.name.trim() || null, wire: wire(th, d, r), model: d.model || null, effort: d.effort || null, focus: th ? null : d.focus || null, track: th || !d.focus ? null : d.track || null, dec: d.dec || undefined, state: "sending", err: "", t: now() };
  const main = sideMain(th);
  if (main) { const s = SIDE.get(th) || {}; it.shown = d.text; it.tail = s.tail || ""; it.about = s.about || null; it.wire += it.tail; it.text = d.text; }
  // Kept as unsent from now, words and files: a reload, or a tab closed or killed before the answer, and it goes from the next one.
  it.tried = true;
  if (it.files.length) { it.unkept = "saving"; fdo("readwrite", s => s.put(it.files.map(f => f.file), "out:" + it.uid)).then(r => {
    it.unkept = r === null ? "lost" : "";   // refused (no room): the file is on this page only, and the bubble keeps saying so until it goes
    const said = it.keepNote; it.keepNote = !!it.unkept && it.state === "failed" && onlyHere(it); if (said || it.keepNote) refresh(); }); }
  it.inks = inkSids(it); pinHold(it.uid, th, it.inks);   // its strokes stay on screen however long it waits to go (ink/store.js)
  it.old = new Set(boxPosts(it.th).filter(p => p.from === "person").map(p => p.id));   // on the board before Send: never this message
  OUT.push(it); deliver(it);
  return it;
}
/** Send. It interrupts (dash.py person_post, hive post --interrupt) only when the box is armed and the agent it goes to still works:
 *  Enter or Send in an ordinary box never does. */
function send(th) {
  const d = draft(th), ink = th && !d.inking ? inkPending(th) : null;
  if (!d.text.trim() && !d.files.length && !ink) return;
  if (ink) { packInk(th, d); return; }
  if (d.text.trim() === "/67" && !d.files.length) { d.text = ""; keep(d); const el = field(th); if (el) el.value = ""; refresh(); sixSeven(); return; }
  if (!d.files.length && /^\/(party|bees|matrix|rave)$/.test(d.text.trim())) { const t = d.text.trim(); d.text = ""; keep(d); const el = field(th); if (el) el.value = ""; refresh(); eggRun(t); return; }   // easter egg, not sent
  if (!sideMain(th) && forCard(th, d.text, d.files)) {   // a yes: line: root's card shows it and Confirm there sends it (k2992); the draft stays until it did
    const why = cardWhy(d.text);   // what the card would refuse, said here in the box instead
    if (why) { d.err = why; d.cardErr = true; refresh(); return; }
    d.err = ""; d.cardErr = false; openApproval(th, d.text, true); return;
  }
  const covers = !sideMain(th) && replyWord(th, d);
  if (covers) {   // "i approve this" to a post that asks for a yes: opens the card with that post's exact line (the person, 11250911be84)
    const why = cardWhy(covers);
    if (why) { d.err = why; refresh(); return; }
    d.err = ""; openApproval(th, covers, true, d.text); return;
  }
  const r = recipient(th), int = !!th && CP.mode[th] === "interrupt" && busyWho(th, r) === r.who;
  const it = queue(th, d, r, int);
  if (th) delete CP.mode[th];
  if (int) CP.sent[th] = { who: r.who, it, at: Date.now(), seen: 0 };
  Object.assign(d, { text: "", files: [], reply: null, replyId: null, quote: null, to: null, name: "", naming: false, err: "", model: "", effort: "", focus: "", track: "", auto: false }); keep(d);   // the focus resets: a new conversation starts with no focus (the person, 2026-11-08)
  if (CP.th === th) { CP.ac = null; CP.menu = false; CP.hist = null; } if (!SB.open) SB.say = "";
  const el = field(th); if (el) { el.value = ""; if (!writePage()) el.focus(); }   // morph leaves a focused field alone, so clear it here; under the whiteboard a focus would raise the keyboard
  refresh(); window.dispatchEvent(new CustomEvent("cp:sent", { detail: { th } }));
}
// Ink not sent yet (ink/store.js) goes with the message (thread 112515205dbf): per sheet a .json of the strokes and a .png of what
// they were drawn on, and one line in the text ("✎ Wrote on sheet X ..."), so an agent that never heard of ink reads the line and
// opens the picture. Send carries it with or without words.
function packInk(th, d) {
  d.inking = true; d.err = ""; refresh();
  import("../ink/snap.js").then(m => m.inkPack(th)).then(({ files, lines, packed }) => {
    for (const f of files) d.files.push({ file: f, name: f.name, size: f.size, url: null, ink: true });
    if (lines.length) d.text = (d.text.trim() ? d.text.replace(/\s+$/, "") + "\n\n" : "") + lines.join("\n");
    clearSent(th, packed);
    send(th); d.inking = false; refresh();
  }).catch(e => { d.inking = false; d.err = tr("The ink couldn't be sent") + ": " + tr(String(e && e.message || e)); refresh(); dispatchEvent(new CustomEvent("ink:senderr", { detail: { th, msg: d.err } })); });
}
/** The chip over the box while ink waits: what it is on, a thumbnail, and × (gone after a 10 s undo). */
const INKX = new Map();   // th -> {sheets, t}: discarded ink, put back by Undo within 10 s
function inkLabel(th, sids) {
  const msgs = sids.filter(k => k.startsWith("m-")), rest = sids.filter(k => !k.startsWith("m-"));
  if (sids.length === 1 && sids[0] === "board") return "Ink on the whiteboard";
  if (sids.length && sids.every(k => k.startsWith("f-"))) {   // ink on a file's pages (ink/onfile.js): "Ink on deck.pdf p2"
    const ms = sids.map(k => inkFold(th, k) || {}), names = new Set(ms.map(m => m.name || "a file"));
    if (names.size === 1) { const ps = ms.map(m => m.p).filter(Boolean).sort((a, b) => a - b); return `Ink on ${[...names][0]}` + (ps.length ? (ps.length === 1 ? " p" : " pp ") + ps.join(", ") : ""); }
    return `Ink on ${names.size} files`;
  }
  if (!msgs.length && rest.length === 1) return "Your work on " + sheetTitle(inkFold(th, rest[0]), rest[0]);
  if (msgs.length === 1 && !rest.length) { const p = S.byId[msgs[0].slice(2)]; return p && isAgent(p.from) ? `Ink on ${agentLabel(p.from)}'s message` : p && p.from === "person" ? "Ink on your message" : "Ink on a message"; }
  if (!rest.length) return `Ink on ${msgs.length} messages`;
  return `Ink in ${sids.length} places`;
}
const inkFold = (th, sid) => {
  const sent = inkSheets(th).sheets.get(sid), wait = inkPend(th).sheets[sid];
  return sid.startsWith("f-") ? (wait && wait.name ? wait : sent || wait || null) : sent || wait || null;   // a file's page: the waiting ink has its file's name
};
function inkChip(th, d, ink) {
  const n = ink.strokes;
  return h("div", { class: "ink-chip", "data-key": "ink", role: "status" },
    inkThumb(th, ink.sheets[0], { w: 44, hgt: 32 }),
    h("span", {}, h("b", {}, inkLabel(th, ink.sheets)), h("small", {}, d.inking ? "Packing the ink…" : n ? `${n} stroke${n === 1 ? "" : "s"}, not sent yet` : "Erasing, not sent yet")),
    h("button", { type: "button", class: "ink-x", "aria-label": "Discard this ink", title: "Discard this ink", disabled: d.inking ? "" : null, onclick: () => {
      const v = inkPend(th); INKX.set(th, { sheets: JSON.parse(JSON.stringify(v.sheets)), t: Date.now() });
      clearPending(th); refresh(); setTimeout(() => { const x = INKX.get(th); if (x && Date.now() - x.t >= 9900) { INKX.delete(th); refresh(); } }, 10000);
    } }, icon("close")));
}
function inkUndoChip(th) {
  return h("div", { class: "ink-chip", "data-key": "inkx", role: "status" },
    h("span", {}, h("b", {}, "Ink discarded"), h("small", {}, "Undo puts it back")),
    h("button", { type: "button", class: "btn", "data-size": "s", onclick: () => {
      const x = INKX.get(th); if (!x) return; INKX.delete(th);
      const v = inkPend(th); Object.assign(v.sheets, x.sheets);
      try { localStorage.setItem("ink:" + th, JSON.stringify(v)); } catch (e) {}
      window.dispatchEvent(new CustomEvent("ink:change", { detail: { th } })); refresh();
    } }, "Undo"));
}
// The box shows the ink waiting to go a moment after the pen lifts, once for a run of strokes: a render at each pen-up held up the next stroke.
let inkT = 0;
addEventListener("ink:change", e => { const th = e.detail && e.detail.th; if (!writePage() && (CP.update || CP.side) && document.querySelector(`.cp[data-key="${CSS.escape("cp:" + (th || ""))}"]`)) { clearTimeout(inkT); inkT = setTimeout(refresh, 180); } });
// Send work on a writing space (ink/sheet.js).
addEventListener("ink:send", e => {
  const { th, stay } = e.detail || {}; if (!th) return;
  // Send work on a sheet: straight out, unless words wait in the box to go with it. From the whiteboard (stay) it goes straight out
  // with them, and the person stays on the board to watch the answer arrive (the person, 120116155d82)
  if (stay || !draft(th).text.trim()) { send(th); return; }
  CP.focus = aim(th); refresh(); requestAnimationFrame(() => { const t = field(th); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } });
});
// The Write page asks, when it opens, whether ink from it is still out (kept from before a reload, or sent from the chat): it shows the note.
addEventListener("ink:state", e => {
  const th = e.detail && e.detail.th, it = th && OUT.find(x => x.th === th && x.state === "failed" && inkSids(x).length);
  if (it) dispatchEvent(new CustomEvent("ink:senderr", { detail: { th, sids: inkSids(it), msg: it.err, net: !!it.net, uid: it.uid } }));
});
// Try again on the Write page (sheet.js openFocus): the ink that didn't go goes again; ink that never left (its packing failed) is sent now.
addEventListener("ink:retry", async e => {
  const th = e.detail && e.detail.th; if (!th) return;
  const out = OUT.filter(x => x.th === th && x.state === "failed" && inkSids(x).length);
  if (!out.length) { if (inkPending(th)) send(th); return; }
  for (const it of out) if (OUT.includes(it) && it.state === "failed") await actions.retry(it);
});
// A board button (ink/tutor.js: Tutor, Hint, Check, Next, Show, Auto): its words go first, then any words already in the box, with
// the ink waiting on the board, and the person stays on the board.
addEventListener("ink:ask", e => {
  const { th, text } = e.detail || {}; if (!th || !text) return;
  const d = draft(th); d.text = text + (d.text.trim() ? "\n\n" + d.text.trim() : ""); keep(d);
  send(th);
});
// Lists carry on (the person, 11040216f6f2): Enter at the end of "1. x" or "- x" starts the next item,
// Enter on an empty item ends the list, and Enter anywhere else sends as before.
export const ITEM = /^([ \t]*)(?:([-*•])|(\d{1,3})([.)]))[ \t]+(.*)$/;
function listEnter(th, n) {
  const v = n.value, at = n.selectionStart;
  if (at !== n.selectionEnd || (v[at] && v[at] !== "\n")) return false;
  const start = v.lastIndexOf("\n", at - 1) + 1, m = ITEM.exec(v.slice(start, at));
  if (!m) return false;
  const [, ind, bul, num, sep, rest] = m;
  let nv, caret;
  if (!rest.trim()) { nv = v.slice(0, start) + v.slice(at); caret = start; }
  else { const mark = ind + (bul || (+num + 1) + sep) + " "; nv = v.slice(0, at) + "\n" + mark + v.slice(at); caret = at + 1 + mark.length; }
  n.value = nv; n.setSelectionRange(caret, caret); mdSync(n);
  const d = draft(th); d.text = nv; keep(d); refresh();
  return true;
}
// Markdown formatting (the person, 11052100): wrap the selection in marks, or prefix its lines. Ctrl/Cmd+B bold, I italic, E code, K link.
function fmt(th, kind) {
  const n = field(th); if (!n) return;
  const v = n.value, a = n.selectionStart, b = n.selectionEnd, sel = v.slice(a, b);
  let nv, s0, s1;
  const wrap = (l, r, ph) => { const t = sel || ph; nv = v.slice(0, a) + l + t + r + v.slice(b); s0 = a + l.length; s1 = s0 + t.length; };
  if (kind === "bold") wrap("**", "**", "bold");
  else if (kind === "italic") wrap("*", "*", "italic");
  else if (kind === "code") { if (sel.includes("\n")) { nv = v.slice(0, a) + "```\n" + sel + "\n```" + v.slice(b); s0 = a + 4; s1 = s0 + sel.length; } else wrap("`", "`", "code"); }
  else if (kind === "link") { wrap("[", "](url)", "text"); s0 = a + 1 + (sel || "text").length + 2; s1 = s0 + 3; }
  else {
    const ls = v.lastIndexOf("\n", a - 1) + 1, block = v.slice(ls, b);
    const out = block.split("\n").map((x, k) => kind === "ol" ? (k + 1) + ". " + x : kind === "quote" ? "> " + x : "- " + x).join("\n");
    nv = v.slice(0, ls) + out + v.slice(b); s0 = ls; s1 = ls + out.length;
  }
  n.value = nv; n.focus(); n.setSelectionRange(s0, s1);
  const d = draft(th); d.text = nv; keep(d); n.dispatchEvent(new Event("input", { bubbles: true }));
}
const FMT = [["bold", "B", "Bold (Ctrl+B)"], ["italic", "I", "Italic (Ctrl+I)"], ["code", "</>", "Code (Ctrl+E)"], ["link", "Link", "Link (Ctrl+K)"], ["ul", "•", "Bulleted list"], ["ol", "1.", "Numbered list"], ["quote", "❝", "Quote"]];
// The format row folds behind "Aa" (design item 17): open or shut is kept in this browser. Shortcuts work either way; simple view has no Aa.
const fmtOpen = () => { try { return !simpleOn() && localStorage.getItem("hive.cp.fmt") === "1"; } catch (e) { return false; } };
const fmtToggle = () => { try { localStorage.setItem("hive.cp.fmt", fmtOpen() ? "0" : "1"); } catch (e) {} };
const fmtBar = th => h("span", { class: "cp-fmt", "data-key": "fmt", role: "group", "aria-label": "Formatting" }, FMT.map(([k, t, ti]) =>
  h("button", { type: "button", class: "cp-fb cp-fb-" + k, title: ti, "aria-label": ti, onmousedown: e => e.preventDefault(), onclick: () => fmt(th, k) }, t)));
// Live rendering (the person, 11052110): the text box stays a plain textarea (its text made transparent); a layer behind it
// draws the same characters styled. Nothing changes width, so the two stay aligned: the marks stay, dimmed, around styled text.
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|(?<![\w])_[^_\n]+_(?![\w]))|(\[[^\]\n]+\]\([^)\n]*\))/g;
function mdInline(line, out) {
  let last = 0;
  for (const m of line.matchAll(INLINE)) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const cls = m[1] ? "md-code" : m[2] ? "md-b" : m[3] ? "md-i" : "md-a";
    const k = m[4] ? 0 : m[1] || m[3] ? 1 : 2, t = m[0];   // mark width: ` and * and _ are 1, ** and __ are 2
    out.push(k ? h("span", { class: cls }, h("span", { class: "md-x" }, t.slice(0, k)), t.slice(k, -k), h("span", { class: "md-x" }, t.slice(-k))) : h("span", { class: cls }, t));
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
}
function mdLayer(text) {
  const out = []; let fence = false;
  text.split("\n").forEach((line, i, all) => {
    if (i) out.push("\n");
    if (/^\s*```/.test(line)) { fence = !fence; out.push(h("span", { class: "md-code md-fence" }, line)); return; }
    if (fence) { out.push(h("span", { class: "md-code" }, line)); return; }
    const m = /^(\s*)(?:(#{1,6}[ \t]+)|(>[ \t]?)|([-*•][ \t]+)|(\d{1,3}[.)][ \t]+))/.exec(line);
    if (m) { if (m[1]) out.push(m[1]); out.push(h("span", { class: m[2] ? "md-h" : "md-mk" }, m[0].slice(m[1].length))); line = line.slice(m[0].length); if (m[2]) { out.push(h("span", { class: "md-h" }, line)); return; } }
    mdInline(line, out);
  });
  out.push("\n");   // keeps the last empty line's height, as a textarea does
  return out;
}
/** Redraw the layer behind a text box. The box's own text turns transparent only while the layer provably lines up
 *  (same wrapped height as the box); otherwise the layer is dropped and the box shows its plain text, so it can never glitch. */
function mdSync(n) {
  const tw = n.parentNode, bd = tw && tw.querySelector(".cp-bd"); if (!bd) return;
  if (!n.value) { tw.removeAttribute("data-md"); bd.setAttribute("data-sig", ""); CP.md.delete(mdKey(n)); return; }
  const fresh = bd.getAttribute("data-sig") !== n.value;
  if (fresh) { bd.replaceChildren(...mdLayer(n.value)); bd.setAttribute("data-sig", n.value); }
  // Reads that force a layout (computed style, widths, heights) run only when the text or the box's width changed:
  // typing and idle re-renders no longer reflow the whole page each time.
  const w = n.clientWidth, h = n.scrollHeight, key = w + "|" + h + "|" + n.className;
  if (!fresh && bd.getAttribute("data-geo") === key) { if (CP.md.has(mdKey(n))) { tw.setAttribute("data-md", ""); bd.scrollTop = n.scrollTop; } return; }
  tw.setAttribute("data-md", "");   // shown so it can be measured; dropped below if it doesn't line up
  if (bd.getAttribute("data-w") !== String(w) || !bd.style.fontSize) {
    const c = getComputedStyle(n);
    // The font by its parts: computed "font" reads empty in this browser, and the layer then drew 14 px letters over a phone's 16 px box (2026-12-23).
    for (const k of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontKerning", "fontVariantNumeric", "fontVariantLigatures", "fontFeatureSettings", "textRendering", "padding", "lineHeight", "letterSpacing", "wordSpacing", "tabSize", "textIndent"]) bd.style[k] = c[k];
    bd.style.width = w + "px"; bd.setAttribute("data-w", String(w));   // the box's wrapping width, scrollbar excluded
  }
  const ok = Math.abs(bd.scrollHeight - h) <= 1;
  bd.setAttribute("data-geo", key);
  if (ok) bd.scrollTop = n.scrollTop;
  if (!ok) tw.removeAttribute("data-md"); ok ? CP.md.add(mdKey(n)) : CP.md.delete(mdKey(n));   // CP.md: a redraw keeps the attribute, so the text never flashes plain
}
let mdRaf = 0;
const mdWant = new Set();   // the boxes (by thread) waiting for that redraw
const mdKey = n => { const k = (n.closest(".cp")?.getAttribute("data-key") || "").slice(3); return k === "(new)" ? null : k; };
/** One layer redraw per frame, however many keys or re-renders asked for it. */
function mdSoon(th) { mdWant.add(th); if (mdRaf) return; mdRaf = requestAnimationFrame(() => { mdRaf = 0; for (const x of mdWant) { const t = field(x); if (t) mdSync(t); } mdWant.clear(); }); }
/** Send a short message for the person from a button (Carry on, Answer). Shows like any other. */
export function say(th, text, to) {
  if (boxOrigin()) return toBox(th, null);
  const r = to ? { who: to, why: "chosen", server: (TG.v[th] || {}).who } : recipient(th);
  queue(th, { text, files: [], reply: null, quote: null, name: "" }, r); refresh();
}
/** With root's signed box on, the page never posts words for the person (an unsigned yes would pass for theirs): a send from outside the
 *  conversation opens it with the box replying instead, and nothing goes. The stub it returns is never in the outbox. */
function toBox(th, reply, text = "") {
  if (reply && agentish(reply.from)) replyTo(reply); else { CP.focus = true; go("comms", th); refresh(); }
  return { th, text, state: "box", t: Date.now(), lid: "box" + Date.now() };
}
/** Answer from outside the conversation (the quick-answer panel, ui/quick.js): the same queue, signing, outbox and Retry as the box.
 *  reply: the post answered (it goes to its author, as a reply does); to: a name or focus id to address it to; quote: shown above the words.
 *  dec: what a waiting card's press said ({k, yes, w}, ui/quick.js decide), kept with the message through a reload.
 *  Returns the outbox item, whose state goes sending, sent or failed. */
export function answer(th, text, { reply = null, to = null, quote = null, dec = null } = {}) {
  if (boxOrigin()) return toBox(th, reply, text);
  const s = serverWho(th), sv = (s && s.who) || null;
  const r = reply ? { who: agentish(reply.from) ? reply.from : sv, why: "reply", server: sv } : to ? { who: to, why: "chosen", server: sv } : recipient(th);
  const it = queue(th, { text, files: [], reply, quote, name: "", dec }, r); refresh();
  return it;
}
/** The answer already given on the card k: the message on its way or waiting to go again, or one another tab is sending now; null when none. */
export const answerFor = k => OUT.find(x => x.dec && x.dec.k === k) || readUnsent().map(x => x.dec && x.dec.k === k && claimedElsewhere(x) ? { dec: x.dec, state: "sending", away: true } : null).find(Boolean) || null;
/** Not sent, also while it tries again by itself: its card keeps Couldn't send, Retry and Undo the whole time. */
export const notSent = it => it.state === "failed" || (it.state === "sending" && !!it.quiet);
export const actions = {
  /** Undo on an answer that couldn't be sent. A try of its own may be under way: wait for it, and take back only what didn't land. False: it was sent. */
  takeBack: async it => {
    for (let n = 0; it.state === "sending" && n < 100; n++) await new Promise(r => setTimeout(r, 100));
    if (it.state === "sending" || it.state === "sent" || (it.net && netLanded(it))) return false;
    if (OUT.includes(it)) actions.discard(it);
    return true;
  },
  // A file lost in a reload can't go again by itself: posting the words alone would leave out what they're about, so Try again
  // puts the message back in its box with the file to attach (WCAG 3.3.4), and nothing is posted until Send.
  retry: async (it, quiet) => {
    if (it.boxed) return;   // signed in root's box: this page would post it unsigned
    if (!OUT.includes(it)) return refresh();   // discarded or taken back since the button was drawn: splicing it out again took the last message in the list, another one
    if (it.state === "sending") { if (it.quiet && !quiet) { it.quiet = false; it.uploading = it.files.length > 0 && !it.refs; refresh(); } return; }   // Try again during a resend that went by itself: show it going, never post it twice
    if (it.loading) { await it.loading; if (it.state !== "failed" || !OUT.includes(it)) return; }   // its kept file was still being read back after a reload; a second press meanwhile goes no further
    // Sent, discarded or being sent from another tab since this one drew it: drop it here rather than post it twice.
    const v = readUnsent(), mine = v.find(x => x.uid === it.uid);
    if (it.net && claimedElsewhere(mine)) return netSoon(Math.max(500, mine.at + CLAIM_MS + 200 - Date.now()));   // that tab may be gone (killed while it sent): it stays here, and goes once the claim is old
    if (it.tried && storing && (!mine || claimedElsewhere(mine))) { unpinHold(it.uid); OUT.splice(OUT.indexOf(it), 1); refresh(); return; }
    if (it.refs || !(it.lost && it.lost.length)) { if (mine) { mine.by = TAB; mine.at = Date.now(); writeUnsent(v); } return deliver(it, quiet); }
    const lost = it.lost; actions.edit(it);
    const d = draft(it.th); d.err = `Attach ${lost.join(", ")} again, then Send.`; refresh();
  },
  edit: it => {
    const d = draft(it.th);
    d.text = d.text.trim() ? d.text + "\n\n" + it.text : it.text; d.files = d.files.concat(it.files); d.reply ||= it.reply; d.quote ||= it.quote; keep(d);
    inkGone(it); OUT.splice(OUT.indexOf(it), 1); saveUnsent([it.uid]); CP.focus = it.th || true; const el = field(it.th); if (el) el.value = d.text; refresh();
  },
  discard: it => { inkGone(it); OUT.splice(OUT.indexOf(it), 1); saveUnsent([it.uid]); for (const f of it.files) if (f.url) dropPic(f.url); refresh(); },
};

// ---- voice memo: a record button, shown only while the voice module's service is proven working (S.app.voice) ----
// Seamless (the person, 11042046fbe8): the bar switches to recording on pointerdown, before the mic opens; pressing the
// mic again (or letting go after holding it) sends the memo with whatever is typed; × throws it away; Esc too.
// The waveform canvas sits in a data-own span so re-renders never reset it, and the timer is written straight to the DOM.
// Dictation (VOICE.md V3, everyday E18i): with the phone service ready the same mic is in "text" mode: the recording goes to
// the phone's Whisper on the machine (/api/phone/transcribe, 16 kHz mono PCM) and its words land in the box to edit before Send.
const REC = { gen: 0, state: null, rec: null, stream: null, chunks: [], t0: 0, th: undefined, sendOnStop: true, down: 0, ctx: null, mode: "memo", busy: null };
// The mic records a voice memo: any length, in the browser, uploaded when it is sent (the person, 12011330060f). Dictation takes at most
// about 10 minutes (the machine's limit), so the mic does it only where there is no voice service; it stays in the + menu.
const micMode = () => !(S.app && S.app.voice) && phoneReady() ? "text" : "memo";
// While recording, each few seconds of sound also goes to the file store ("rec:<id>"), so a crash or a reload doesn't lose it: the next
// load attaches it to the box. A lock held while recording tells another tab that this one isn't cut off.
function recKeep(th) {
  const id = "rec:" + TAB + "-" + Date.now().toString(36); let n = 0, release = () => {}, wake = null;
  if (navigator.locks) navigator.locks.request(id, () => new Promise(ok => { release = ok; })).catch(() => {});
  if (navigator.wakeLock) navigator.wakeLock.request("screen").then(w => { wake = w; }).catch(() => {});   // a phone that sleeps stops recording
  return {
    add: (blob, name) => { const k = `${id}:${String(n++).padStart(7, "0")}`; fdo("readwrite", s => { s.put({ th, name, type: blob.type }, id); return s.put(blob, k); }); },
    drop: () => { if (wake) wake.release().catch(() => {}); fdo("readwrite", s => s.delete(IDBKeyRange.bound(id, id + ":\uffff"))).then(release); },
    stopped: () => { if (wake) wake.release().catch(() => {}); },
  };
}
function recRecover() {
  if (!navigator.locks) return;
  fdo("readonly", s => s.getAllKeys(IDBKeyRange.bound("rec:", "rec:\uffff"))).then(keys => {
    for (const id of Array.isArray(keys) ? keys.filter(k => k.split(":").length === 2) : []) navigator.locks.request(id, { ifAvailable: true }, async lock => {
      if (!lock) return;
      const meta = await fdo("readonly", s => s.get(id)), parts = await fdo("readonly", s => s.getAll(IDBKeyRange.bound(id + ":", id + ":\uffff")));
      if (!meta || !meta.name || !Array.isArray(parts) || !parts.length) return;
      const th = meta.th; addFiles(th, [new File(parts, meta.name, { type: meta.type })]);
      draft(th).err = `A recording that was cut off is attached (${meta.name}). Send it, or remove it.`;
      await fdo("readwrite", s => s.delete(IDBKeyRange.bound(id, id + ":\uffff"))); refresh();
    }).catch(() => {});
  });
}
if (!/^\/si?\//.test(location.pathname)) setTimeout(recRecover, 0);   // not on a share link's page: a cut-off recording waits for the app
const NO_MIC = "The microphone isn't available: allow it for this page and try again.", NO_REC = "This browser can't record audio.";
/** The microphone's own error goes with the next thing done in the box: it says why one press failed, and nothing after that. */
const micErrGone = d => { if (d.err !== NO_MIC && d.err !== NO_REC) return false; d.err = ""; return true; };
let micD = null;   // the draft that shows it: leaving the chat clears it there
addEventListener("hashchange", () => { if (micD && micErrGone(micD)) refresh(); micD = null; });
function recStart(th, mode = micMode()) {
  if (REC.state || REC.busy) return;
  const d = draft(th); micErrGone(d);
  if (!navigator.mediaDevices || !window.MediaRecorder) { d.err = NO_REC; micD = d; refresh(); return; }
  Object.assign(REC, { state: "starting", th, chunks: [], t0: 0, sendOnStop: true, mode });
  const AC = window.AudioContext || window.webkitAudioContext;
  try { REC.ctx = AC ? new AC() : null; } catch (e) { REC.ctx = null; }   // made inside the gesture, so it isn't born suspended
  refresh(); startWave();
  navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
    if (REC.state !== "starting") { stream.getTracks().forEach(t => t.stop()); return; }   // stopped before the mic opened
    const rec = new MediaRecorder(stream, { audioBitsPerSecond: 48000 });   // clear speech at about 22 MB an hour
    const kept = recKeep(th), t = new Date(), p = n => String(n).padStart(2, "0");
    const fname = type => `voice-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}.${/mp4/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm"}`;
    Object.assign(REC, { rec, stream });
    rec.ondataavailable = e => { if (!e.data.size) return; REC.chunks.push(e.data); const type = rec.mimeType || e.data.type || "audio/webm"; kept.add(e.data, fname(type)); };
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const type = rec.mimeType || "audio/webm";
      const f = new File(REC.chunks, fname(type), { type });
      const th = REC.th, go = REC.sendOnStop && f.size > 0, text = REC.mode === "text";
      recReset();
      kept.stopped();
      if (go && text) dictate(th, f).finally(kept.drop);
      else if (go) { addFiles(th, [f]); if (draft(th).files.some(x => x.file === f)) send(th); kept.drop(); } else { kept.drop(); refresh(); }
    };
    if (REC.ctx) { try { REC.ctx.createMediaStreamSource(stream).connect(REC.an); } catch (e) {} }
    rec.start(5000); REC.t0 = Date.now(); REC.state = "rec"; refresh();
  }).catch(() => { recReset(); d.err = NO_MIC; micD = d; refresh(); });
}
function recStop(sendIt) {
  if (!REC.state) return;
  REC.sendOnStop = sendIt;
  if (REC.rec && REC.rec.state !== "inactive") REC.rec.stop();
  else { recReset(); refresh(); }
}
function recReset() {
  if (REC.ctx) REC.ctx.close().catch(() => {});
  Object.assign(REC, { state: null, rec: null, stream: null, chunks: [], ctx: null, an: null, down: 0 });
}
// The recording -> 16 kHz mono int16 (the browser decodes and resamples it) -> the machine's Whisper -> words at the end of the box.
async function dictate(th, blob) {
  const d = draft(th); d.err = ""; REC.busy = th || null; refresh();
  try {
    const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
    let buf; try { buf = await ac.decodeAudioData(await blob.arrayBuffer()); } finally { ac.close().catch(() => {}); }
    const n = Math.max(1, Math.ceil(buf.duration * 16000)), off = new OfflineAudioContext(1, n, 16000), src = off.createBufferSource();
    src.buffer = buf; src.connect(off.destination); src.start();
    const f = (await off.startRendering()).getChannelData(0), pcm = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
    const r = await fetch("/api/phone/transcribe", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Hive-Dash": "1" }, body: pcm.buffer });
    let j = r.ok ? await answered200(r) : await r.json().catch(() => ({}));
    // The machine saved the recording first and is still turning it into words (a long memo on the CPU): ask again until it's done.
    for (let t = Date.now(); r.ok && j.pending && Date.now() - t < 30 * 60000; ) {
      const q = await fetch(`/api/phone/transcribe/${encodeURIComponent(j.pending)}`, { headers: { "X-Hive-Dash": "1" } }).catch(() => null);
      const a = q && q.ok ? await q.json().catch(() => null) : null;
      if (a) j = a; else await new Promise(ok => setTimeout(ok, 5000));
    }
    if (j.pending) throw new Error("it's taking over 30 minutes");
    // A phone service started before E18i has no /transcribe until it restarts: keep the recording, attached and unsent.
    if (r.status === 404) { REC.busy = null; addFiles(th, [blob]); if (!d.err) d.err = "This computer's phone service needs a restart before it can turn speech into text, so the recording is attached as a voice memo instead. Send it, or remove it."; refresh(); return; }
    if (!r.ok || j.error) throw new Error(j.error || `error ${r.status}`);
    const words = (j.text || "").trim();
    if (!words) {
      d.err = j.why === "not the enrolled voice" ? "That didn't sound like your enrolled voice, so no words were added." : "No words were heard in that recording.";
      if ((j.seconds || 0) >= 10) { addFiles(th, [blob]); d.err += " The recording is attached as a voice memo, so it isn't lost. Send it, or remove it."; }
    }
    else {
      d.text = d.text.trim() ? d.text.replace(/\s*$/, " ") + words : words; keep(d);
      const el = field(th); if (el) el.value = d.text;
      CP.focus = aim(th);
    }
  } catch (e) {
    // Never lose a recording: keep it attached as a voice memo the person can send, or remove.
    addFiles(th, [blob]);
    d.err = `The recording couldn't be turned into text (${e.message || e}), so it's attached as a voice memo. Send it, or remove it.`;
  }
  REC.busy = null; refresh();
}
// Press on the mic: start at once. Held past 450 ms and let go: that was push-to-talk, so send.
// The hold is timed by the two events' own times (when the finger went down and came up), not by when the page got to them: on a busy
// phone or machine the first draw of the bar took over 450 ms, so a quick tap counted as a hold and the recording was dropped (2026-12-10).
// Let go while the mic is still opening: nothing is recorded yet, so it goes on as after a tap and a second press sends (it used to stop
// there with no recording and no word, 2026-12-30).
function micDown(th, e) {
  if (e.button !== 0 || REC.state) return;
  REC.down = Date.now(); const t0 = e.timeStamp; recStart(th, micMode());
  window.addEventListener("pointerup", u => { REC.upAt = Date.now(); if (REC.down && u.timeStamp - t0 > 450 && REC.th === th && REC.state === "rec") recStop(true); }, { once: true });
}
// Live waveform, drawn every frame: the mic level (fast attack, slower fall) adds a bar every 45 ms and the bars glide left between.
function startWave() {
  const ctx = REC.ctx, gen = ++REC.gen; let an = null;
  if (ctx) { an = ctx.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0; REC.an = an; if (ctx.state === "suspended") ctx.resume().catch(() => {}); }
  const buf = new Uint8Array(512), lv = [], STEP = 45, BW = 3;
  let lvl = 0, last = performance.now();
  const frame = now => {
    if (!REC.state || REC.gen !== gen) return;
    if (an && REC.state === "rec") {
      an.getByteTimeDomainData(buf);
      let sq = 0; for (const v of buf) sq += (v - 128) * (v - 128);
      const x = Math.min(1, Math.sqrt(sq / buf.length) / 40);
      lvl = x > lvl ? x : lvl * 0.85 + x * 0.15;
    }
    while (now - last > STEP) { last += STEP; lv.push(lvl); if (lv.length > 300) lv.shift(); }
    const c = document.querySelector(".cp-wave"), tm = document.querySelector(".cp-rtime");
    if (tm) tm.textContent = recTime();
    if (c) {
      const w = c.clientWidth, hgt = c.clientHeight, dpr = window.devicePixelRatio || 1, cw = Math.round(w * dpr), chh = Math.round(hgt * dpr);
      if (c.width !== cw || c.height !== chh) { c.width = cw; c.height = chh; }
      const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
      g.fillStyle = c._col || (c._col = getComputedStyle(c).color || "#888");
      const off = ((now - last) / STEP) * BW, n = Math.ceil(w / BW) + 1;
      for (let i = 0; i < n; i++) {
        const v = i < lv.length ? lv[lv.length - 1 - i] : 0, bh = Math.max(2, v * hgt), xx = w - (i + 1) * BW - off;
        if (xx < -BW) break;
        g.globalAlpha = i < lv.length ? 1 : 0.35; g.fillRect(xx, (hgt - bh) / 2, 2, bh);
      }
      g.globalAlpha = 1;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
const recTime = () => { const s = REC.t0 ? Math.floor((Date.now() - REC.t0) / 1000) : 0; return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function recBar(th) {
  if (!(S.app && S.app.voice) && !phoneReady()) return null;
  if (REC.busy !== null && REC.busy === (th || null)) return h("span", { class: "meta cp-dictating", "data-key": "dict", role: "status" }, "Turning your words into text…");
  const txt = (REC.state && REC.th === th ? REC.mode : micMode()) === "text";
  // Keyed, so the mic's node isn't morphed into × under the pointer; and the click that ends a press is ignored.
  const keyed = (k, b) => { b.setAttribute("data-key", k); return b; }, guard = f => () => { if (Date.now() - (REC.upAt || 0) >= 500) f(); };
  if (REC.state && REC.th === th) return [
    keyed("rx", button("Discard the voice memo", guard(() => recStop(false)), { kind: "icon", size: "s", icon: "close", cls: "cp-rx", title: "Throw this recording away (Esc)." })),
    h("span", { class: "cp-wavebox", "data-key": "wave", "data-own": "", "data-sig": "w", "data-state": REC.state }, h("canvas", { class: "cp-wave", "aria-label": "Live recording level" })),
    h("span", { class: "meta cp-rtime", "data-key": "rtime", "aria-live": "off" }, recTime()),
    txt ? keyed("rec", button("Put the words in the box", guard(() => recStop(true)), { kind: "icon", size: "s", icon: "stop", cls: "cp-rec cp-dict", title: "Stop: the words go in the box for you to edit before you send." }))
      : keyed("rec", button("Send the voice memo", guard(() => recStop(true)), { kind: "icon", size: "s", icon: "stop", cls: "cp-rec", title: "Stop and send the voice memo with what you've typed." }))];
  const b = txt ? keyed("mic", button("Dictate", guard(() => recStart(th, "text")), { kind: "icon", size: "s", icon: "mic", cls: "cp-mic", title: "Dictate: press to start and again to stop, or hold to talk and let go. Your words go in the box to edit before you send; they are turned into text on the machine your Hive runs on." }))
    : keyed("mic", button("Record a voice memo", guard(() => recStart(th, "memo")), { kind: "icon", size: "s", icon: "mic", cls: "cp-mic", title: "Record a voice memo: press to start, press again to send, or hold to talk and let go. It is transcribed and summarized on the machine your Hive runs on." }));
  b._on = { ...b._on, pointerdown: e => micDown(th, e) };
  return b;
}

// ---- files ----
function addFiles(th, list) {
  const d = draft(th); d.err = "";
  for (let f of list) {
    if (f.size > 4 * 1073741824) { d.err = `${f.name} is over 4 GB, so it can't be attached.`; continue; }
    if (/^image\.\w+$/i.test(f.name)) { const t = new Date(), p = n => String(n).padStart(2, "0"); f = new File([f], `pasted-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}.${f.name.split(".").pop()}`, { type: f.type }); }
    d.files.push({ file: f, name: f.name, size: f.size, url: IMGNAME.test(f.name) ? newPic(f) : null });
  }
  keepFiles(d); refresh();
}
// A share from another app (the manifest's share_target, E118): sw.js kept its words and files under ?shared=ID; they go into the new
// conversation's box as if typed and attached, and the entry is deleted. Nothing is sent. The title only leads when it isn't already in the text.
export function sharedText(m) {
  const text = String(m.text || "").trim(), url = String(m.url || "").trim(), title = String(m.title || "").trim();
  return [title && !text.includes(title) ? title : "", text, url && !text.includes(url) ? url : ""].filter(Boolean).join("\n");
}
async function takeShared() {
  const id = (new URLSearchParams(location.search).get("shared") || "").replace(/[^a-z0-9]/g, "");
  if (!id) return;
  const q = new URLSearchParams(location.search); q.delete("shared");
  history.replaceState(history.state, "", location.pathname + (q.size ? "?" + q : "") + location.hash);
  try {
    const c = await caches.open("hive-shared"), base = `share-in/${id}/`, meta = await c.match(base + "meta");
    if (!meta) return;
    const m = await meta.json(), files = [];
    for (let i = 0; i < (m.files || 0); i++) {
      const r = await c.match(base + i); if (!r) continue;
      files.push(new File([await r.blob()], decodeURIComponent(r.headers.get("x-name") || "shared-" + (i + 1)), { type: r.headers.get("content-type") || "" }));
    }
    for (const k of await c.keys()) if (new URL(k.url).pathname.includes("/" + base)) await c.delete(k);
    if (files.length) addFiles(null, files);
    const t = sharedText(m);
    if (t) { const d = draft(null); d.text = d.text.trim() ? d.text.trimEnd() + "\n\n" + t : t; keep(d); const el = field(null); if (el) { el.value = d.text; mdSync(el); } }   // morph leaves a focused field alone
    CP.focus = true; refresh();
  } catch (e) { /* no caches here: the box stays as it was */ }
}
if (typeof location !== "undefined" && /[?&]shared=/.test(location.search)) setTimeout(takeShared, 0);
// A screenshot from Win+Shift+S then Ctrl+V: the files of a paste, from clipboardData.files or, where a browser lists it only there, its items.
const pastedFiles = e => {
  const c = e.clipboardData; if (!c) return [];
  const fs = [...(c.files || [])];
  return fs.length ? fs : [...(c.items || [])].filter(i => i.kind === "file").map(i => i.getAsFile()).filter(Boolean);
};
const pasteName = f => { if (!/^image\.\w+$/i.test(f.name)) return f; const t = new Date(), p = n => String(n).padStart(2, "0"); return new File([f], `pasted-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}.${f.name.split(".").pop()}`, { type: f.type }); };
const typing = n => n && n.nodeType === 1 && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
// Ctrl+V with the cursor anywhere on the page but a field (on a message, a chip, a button, the page itself: after a Reply or a quote it is often
// there) attaches the picture to the box on screen: the side chat's if the paste came from inside it, else the conversation's. Root's box gets it
// as a message (boxFiles); the page's own box takes it as if pasted there. A paste inside a field is that field's own (its onpaste, or the box's frame).
if (typeof document !== "undefined") document.addEventListener("paste", e => {
  if (e.defaultPrevented || typing(e.target)) return;
  const fs = pastedFiles(e); if (!fs.length) return;
  const side = !!(e.target && e.target.closest && e.target.closest(".sc,aside.pv[data-kind=chat]")) && CP.slot.side !== undefined;
  const th = side ? CP.slot.side : CP.slot.main;
  if (th === undefined) return;   // no box on this page: nothing to attach to
  e.preventDefault();
  const named = fs.map(pasteName);
  if (boxOrigin() && (side ? boxSides(boxOrigin()) && boxTakes(sideMain(th) || th) : boxTakes(th))) { if (boxFiles(side ? "side" : "main", named)) return; }
  addFiles(th, named); CP.focus = side ? aim(th) : true; refresh();
});
const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
/** Props for the element files can be dropped on (the whole conversation). */
export function dropZone(th) {
  const k = "cp:" + (th || "(new)"), on = () => CP.drag === k;
  return {
    "data-drag": on() ? "" : null,
    ondragover: e => { if (!hasFiles(e)) return; e.preventDefault(); if (!on()) { CP.drag = k; refresh(); } },
    ondragleave: (e, n) => { if (on() && !n.contains(e.relatedTarget)) { CP.drag = false; refresh(); } },
    ondrop: e => { if (!hasFiles(e)) return; e.preventDefault(); CP.drag = false; addFiles(th, e.dataTransfer.files); CP.focus = th || true; refresh(); },
  };
}

// ---- model picker: shows what the message will start on (default, the picked one, or an @model typed in the text) ----
const MODEL_LABELS = { opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", fable: "Fable", astra: "Astra" };
function typedModel(text) { const w = named(text); return MODEL_WORDS.includes(w) ? w : null; }
/** A new conversation's focus (the person, 110715182bab): the home card it is filed under, Misc when none. Prefilled when it starts from a focus. */
function focusPick(d) {
  const fs = foci(); if (!fs.length && !d.focus) return null;
  const open = CP.menu === "focus", f0 = d.focus && fs.find(f => f.id === d.focus), t0 = f0 && d.track && (f0.tracks || []).find(t => t.id === d.track), label = d.focus ? (f0 ? f0.name || f0.id : d.focus) + (t0 ? " › " + (t0.name || t0.id) : "") : (lookA() ? "No project" : "No focus");
  const pick = v => { if (v !== d.focus) d.track = ""; d.focus = v; d.auto = false; keep(d); CP.menu = false; refresh(); };
  return h("div", { class: "pop cp-fpop", "data-key": "focus" },
    h("button", { type: "button", class: "dd cp-fbtn", "data-picked": d.focus ? "" : null, "aria-haspopup": "listbox", "aria-expanded": String(open), "aria-label": (lookA() ? "Project: " : "Focus: ") + label,
      title: t0 ? label : (lookA() ? "The project this chat goes in" : "Which focus this conversation is filed under on the home; No focus leaves it in Other"), onclick: toggle("focus") },
      h("span", { class: "cp-lab", "aria-hidden": "true" }, (lookA() ? "Project" : "Focus")), icon("folder", { cls: "cp-ficon" }), h("span", { class: "cp-fname" }, t0 ? t0.name || t0.id : label), icon("chevron")),
    open ? h("div", { class: "menu cp-fmenu", role: "listbox", "aria-label": (lookA() ? "Project" : "Focus"), "data-side": "bottom-end", "data-w": "wide", "data-key": "fm" },
      menuHead((lookA() ? "Put it in a project" : "Filed under on the home"), "h"),
      menuItem((lookA() ? "No project" : "No focus"), (lookA() ? "Leaves it in Chats" : "Leaves it in Other"), () => pick(""), { role: "option", key: "f:", sel: !d.focus }),
      fs.map(f => menuItem(f.name || f.id, null, () => pick(f.id), { role: "option", key: "f:" + f.id, sel: f.id === d.focus })),
      d.focus && !f0 ? menuItem(d.focus, null, () => pick(d.focus), { role: "option", key: "f:cur", sel: true }) : null) : null);
}
/** The same pick over root's signed box. A plain select: its list opens over the framed box and closes by itself, where a menu of ours could not. */
function projPick(d) {
  const fs = foci(); if (!fs.length && !d.focus) return null;
  const f0 = fs.find(f => f.id === d.focus), t0 = f0 && d.track && (f0.tracks || []).find(t => t.id === d.track);
  const name = f => focusName(f) + (f === f0 && t0 ? " › " + (t0.name || t0.id) : "");
  return h("label", { class: "cp-proj", "data-key": "proj", "data-picked": d.focus ? "" : null }, icon("folder"),
    h("select", { "aria-label": "Project", title: "The project this chat goes in", value: d.focus,
      onchange: (e, n) => { if (n.value !== d.focus) d.track = ""; d.focus = n.value; d.auto = false; keep(d); refresh(); } },
      h("option", { value: "", selected: !d.focus ? "" : null }, "No project"),
      fs.map(f => h("option", { value: f.id, selected: f.id === d.focus ? "" : null, "data-content": "" }, name(f))),
      d.focus && !f0 ? h("option", { value: d.focus, selected: "" }, d.focus) : null));
}
// ---- @ names: agents, foci and threads, each with where it is and what it's on (the person, 11071752e4c2) ----
/** The words a row is found by, lower-cased: name, model, thread name and title, its status line, its focus. */
const words = (...xs) => xs.filter(Boolean).join(" ").toLowerCase();
const agentThread = n => { const L = S.running.get(n), s = S.lastSess[n]; return (L && L.thread) || (s && s.thread) || null; };
const modelOf = n => { const r = agentCard(n)[0]; return r && r.v !== "login default" ? r.short : ""; };
/** The words a thread's tags give it (R8's `tags` on posts, "kind:id"): the ids, and the focus's or thread's name for each. */
function tagWords(th) {
  const d = th && S.threads.get(th), out = new Set();
  for (const p of d ? d.posts.slice(-80) : []) for (const t of Array.isArray(p.tags) ? p.tags : []) {
    const [k, ...rest] = String(t).split(":"), id = rest.join(":") || k; out.add(id);
    if (k === "focus") { const f = focusById(id); if (f) out.add(focusName(f)); } else if (k === "thread") out.add(threadTitle(id));
  }
  return [...out].join(" ");
}
/** What an agent says about itself: `hive me --about` first, else its `hive me` line. */
const selfLine = n => { const m = S.agentStatus && S.agentStatus[n]; return (m && (m.about || m.text)) || ""; };
/** One row: {kind: agent | focus | thread | word, word (what @ inserts), head (its name words), hay (every word it is found by), ...what the row shows}. */
function agentRow(n) {
  const th = agentThread(n), f = th ? focusById(focusOf(th)) : null, me = S.agentStatus && S.agentStatus[n];
  const line = (th && threadLine(th)) || selfLine(n);
  return { kind: "agent", word: n, model: modelOf(n), th, title: th ? threadTitle(th) : "", line, focus: f ? focusName(f) : "", head: words(n, th, th && threadTitle(th)),   // found through its thread's name, it is as close as the thread
    hay: words(n, modelOf(n), th, th && threadTitle(th), line, me && me.about, me && me.text, f && focusName(f), tagWords(th)) };
}
function focusRow(f) {
  return { kind: "focus", word: f.id, name: focusName(f), keeper: f.keeper || null, aim: f.aim || "", head: words(f.id, focusName(f)),
    hay: words(f.id, f.name, f.aim, f.keeper, f.thread, f.summary && f.summary.text, f.thread && tagWords(f.thread), "focus") };
}
function threadRow(th) {
  const f = focusById(focusOf(th));
  return { kind: "thread", word: th, title: threadTitle(th), line: threadGist(th), focus: f ? focusName(f) : "", head: words(th, threadTitle(th)),
    hay: words(th, threadTitle(th), threadLine(th), f && focusName(f), tagWords(th), "thread conversation") };
}
/** A conversation's line in the @ list: its status line, or else who spoke last and the first words they said (R10 #3: a row with only its id
 *  told nobody which conversation it was). */
function threadGist(th) {
  const l = threadLine(th); if (l) return l;
  const d = S.threads.get(th), p = d && d.posts[d.posts.length - 1]; if (!p) return "";
  const t = mdPlain(String(displayText(p) || "")).split("\n").map(x => x.trim()).find(Boolean) || "";
  return t ? `${p.from === "person" ? "You" : p.from}: ${short(t, 90)}` : "";
}
/** Rows in the order they're offered: this thread's agents, running agents, the foci, recent agents, then threads active this week, new and the model words. */
function acRows(th) {
  const seen = new Set(), out = [], add = r => { if (r && !seen.has(r.word)) { seen.add(r.word); out.push(r); } };
  if (th) for (const n of threadPeople(th)) if (isAgent(n)) add(agentRow(n));
  for (const n of S.running.keys()) add(agentRow(n));
  for (const f of foci()) add(focusRow(f));
  for (let i = S.sessions.length - 1; i >= 0 && i > S.sessions.length - 40; i--) if (S.sessions[i].name) add(agentRow(S.sessions[i].name));
  const week = now() - 7 * 86400e3;
  for (let i = S.posts.length - 1; i >= 0 && S.posts[i].t > week; i--) { const t = S.posts[i].th; if (t && t !== th && listed(t)) add(threadRow(t)); }
  add({ kind: "word", word: "new", head: "new", hay: "new a new agent" });
  MODEL_WORDS.forEach(w => add({ kind: "word", word: w, head: w, hay: w + " model" }));
  return out;
}
/** The @ list's three groups, in this order, and how many rows each shows. A "word" row (new, a model) sits with the agents. */
const GROUPS = () => [["agent", "Agents", 5], ["focus", lookA() ? "Projects" : "Focuses", 3], ["thread", "Conversations", 4]];   // asked at each draw: looka.js loads after this file
const groupOf = r => (r.kind === "word" ? "agent" : r.kind);
/** How close a row is to the typed words: a name that starts with a word beats one that holds it, which beats a title, which
 *  beats a hit only in its status line, tags or summary. */
function closeness(r, ws) {
  let n = 0;
  for (const w of ws) n += r.word.toLowerCase().startsWith(w) ? 4 : r.word.toLowerCase().includes(w) ? 3 : (r.head || "").includes(w) ? 2 : 1;
  return n;
}
/** The rows for what's typed after @, grouped Agents, Focuses, Conversations, the closest first in each and the closest group first. Nothing typed: this thread's
 *  agents, the foci, then other agents, and a new one. Typed: every word must appear in the row's words, so "ui design" finds the
 *  agent whose thread's status line, tags or focus say so. */
function acNames(th, q) {
  const rows = acRows(th), ws = q.split(/\s+/).filter(Boolean);
  let pick;
  if (!ws.length) {
    const here = new Set(th ? threadPeople(th) : []), own = rows.filter(r => r.kind === "agent" && here.has(r.word)), fx = rows.filter(r => r.kind === "focus");
    const rest = rows.filter(r => r.kind === "agent" && !here.has(r.word)).slice(0, Math.max(0, 9 - own.length - fx.length));
    pick = [...own, ...rest, rows.find(r => r.word === "new"), ...fx].filter(Boolean);
    return GROUPS().flatMap(([k]) => pick.filter(r => groupOf(r) === k));
  }
  const hit = rows.filter(r => ws.every(w => r.hay.includes(w))).map((r, i) => ({ r, i, c: closeness(r, ws) }));
  hit.sort((a, b) => b.c - a.c || a.i - b.i);
  const best = k => { const x = hit.find(x => groupOf(x.r) === k); return x ? x.c : -1; };   // the group holding the closest row leads; ties keep Agents, Focuses, Conversations
  return GROUPS().map((g, i) => [g, i]).sort((a, b) => best(b[0][0]) - best(a[0][0]) || a[1] - b[1])
    .flatMap(([[k, , max]]) => hit.filter(x => groupOf(x.r) === k).slice(0, max).map(x => x.r));
}
/** The @ list's rows with a small heading over each group (the # list has one kind, so no headings). */
function acList(th) {
  const a = CP.ac, out = []; let last = null;
  if (a.none) return [h("div", { class: "cp-none meta", role: "status", "data-key": "none" }, `No one matches “${a.q.trim()}”`)];
  a.items.forEach((r, i) => {
    const g = a.mark === "#" ? null : groupOf(r);
    if (g && g !== last) { out.push(h("div", { class: "menu-h", role: "presentation", "data-key": "h:" + g }, GROUPS().find(x => x[0] === g)[1])); last = g; }
    out.push(h("button", { type: "button", role: "option", class: "cp-opt", "data-key": r.word, "data-kind": r.kind, "aria-selected": String(i === a.i), onclick: () => acPick(th, r.word) }, ...optRow(r, a.mark || "@")));
  });
  return out;
}
/** Threads that start with q, most recently active first. */
function acThreads(q) {
  const out = [];
  for (let i = S.posts.length - 1; i >= 0 && out.length < 8; i--) { const t = S.posts[i].th; if (t && !out.includes(t) && t.toLowerCase().startsWith(q)) out.push({ kind: "thread", word: t, title: threadTitle(t), line: threadLine(t) }); }
  return out;
}
/** The list opens at @ or # and follows what's typed; after @ the words may have spaces in them (a search), until the first word is
 *  a name the list knows (then the person has their name and is writing the message), or nothing matches any more. */
function acCheck(el, th) {
  const before = el.value.slice(0, el.selectionStart), m = simpleOn() ? null : before.match(/(?:^|\s)@([\w.-]*(?: [\w.-]*){0,3})$/) || before.match(/(?:^|\s)(#)([\w.-]*)$/);
  const mark = m ? (m[1] === "#" ? "#" : "@") : "@", q = m ? (mark === "#" ? m[2] : m[1]) : "";
  const first = q.split(" ")[0].toLowerCase(), done = mark === "@" && first && (q.includes(" ") || q === first) && !!wordTarget(first, th) || (mark === "@" && !!threadWord(first, th) && q !== first);
  const items = m && !done ? (mark === "#" ? acThreads(q.toLowerCase()) : acNames(th, q.toLowerCase())) : [];
  const at = el.selectionStart - q.length - 1;
  const next = items.length && !(items.length === 1 && items[0].word === q) ? { q, mark, at, items, i: 0 }
    : m && !done && mark === "@" && q.trim() && !items.length ? { q, mark, at, items: [], i: 0, none: true } : null;   // R10 #8: say nothing matches rather than vanish
  const key = a => a && (a.none ? "\u0000none:" + a.q.trim() : a.items.map(r => r.word).join(" "));
  // It opens down when there's more room below the box than above: at home the box sits near the top and an up list was cut off
  // under the app bar (the person, 110819233249)
  // Opened down, it is held to the room left under the box and scrolls inside, so it shows whole on a short screen (drive_at_menu).
  if (next) { const r = el.getBoundingClientRect(), b = (el.closest(".cp") || el).getBoundingClientRect(); next.down = innerHeight - r.bottom > r.top; next.room = next.down ? Math.max(160, Math.floor(innerHeight - b.bottom - 16)) : 0; }
  if (key(next) !== key(CP.ac) || next && (next.down !== CP.ac.down || next.room !== CP.ac.room)) { CP.ac = next; return true; }
  if (next) CP.ac.at = next.at, CP.ac.q = next.q;
  return false;
}
function acPick(th, n) {
  const el = field(th), a = CP.ac; if (!el || !a) return;
  const d = draft(th), v = el.value.slice(0, a.at) + (a.mark || "@") + n + " " + el.value.slice(a.at + 1 + a.q.length);
  el.value = v; d.text = v; keep(d);
  const c = a.at + n.length + 2; el.focus(); el.setSelectionRange(c, c);
  CP.ac = null; refresh();
}
// ---- past messages ----
/** What the person has sent, from every thread and from any door, newest first, each text once. Messages still on their way count: Up right after Enter brings back that one. */
function pastSent() {
  const out = [], seen = new Set(), add = t => { t = t.trim(); if (t && !seen.has(t)) { seen.add(t); out.push(t); } };
  for (let i = OUT.length - 1; i >= 0; i--) if (!OUT[i].id || !S.byId[OUT[i].id]) add(OUT[i].text);
  for (let i = S.posts.length - 1; i >= 0 && out.length < 500; i--) if (S.posts[i].from === "person") { const t = typedText(S.posts[i]).replace(QUOTE_HEAD, ""); if (!/^Attached: /.test(t)) add(t); }   // a files-only post's "Attached: <names>" line was never typed
  return out;
}
function recallTo(th, n, text) {
  const d = draft(th); d.text = text; keep(d);
  n.value = text; n.setSelectionRange(text.length, text.length); refresh();   // morph leaves a focused field alone
}
/** Still on what Up, Down or Tab put there: not edited, and the caret not moved into it (then the arrows are the caret's again). */
const walking = n => { const w = CP.hist; return !!w && n.value === (w.i < 0 ? w.was : w.list[w.i]) && n.selectionStart === n.value.length && n.selectionEnd === n.value.length; };
/** Up, Down: true if it took the key. Up starts only from an empty box, so it never takes the place of a draft. */
function histStep(th, n, up) {
  if (!walking(n)) {
    if (!up || n.value.trim()) return false;
    const list = pastSent(); if (!list.length) return false;
    CP.hist = { list, i: -1, was: n.value, tab: false };
  }
  const w = CP.hist;
  if (up ? w.i >= w.list.length - 1 : w.i < 0) return true;
  w.i += up ? 1 : -1;
  recallTo(th, n, w.i < 0 ? w.was : w.list[w.i]);
  if (w.i < 0) CP.hist = null;
  return true;
}
/** Tab: the newest past message that starts with what's typed; Tab again, the one before. False with nothing to offer, and false past the
 *  oldest match (the walk ends there, the text stays), so Tab always leaves the box in the end: no keyboard trap (WCAG 2.1.2, drive_app_keys). */
function histTab(th, n) {
  if (walking(n) && CP.hist.tab) { const w = CP.hist; if (w.i + 1 >= w.list.length) { CP.hist = null; return false; } w.i++; recallTo(th, n, w.list[w.i]); return true; }
  const typed = n.value, low = typed.toLowerCase();
  if (!typed.trim() || n.selectionStart !== typed.length || n.selectionEnd !== typed.length) return false;
  const list = pastSent().filter(t => t.length > typed.length && t.toLowerCase().startsWith(low));
  if (!list.length) return false;
  CP.hist = { list, i: 0, was: typed, tab: true };
  recallTo(th, n, list[0]);
  return true;
}
/** What a row of the @ list or the To menu shows: the dot, the word, then agent · model · its thread · that thread's status line;
 *  a focus with who keeps it; a thread with its title and status line. No working / not-working words: the dot says that. */
function optRow(r, mark = "@", { here } = {}) {
  const m = (x, cls = "meta") => (x ? h("span", { class: cls }, x) : null), sep = x => (x ? h("span", { class: "meta cp-sep", "aria-hidden": "true" }, "·") : null);
  if (r.kind === "focus") return [h("span", { class: "cp-fx", "aria-hidden": "true" }, "◆"), h("b", null, mark + r.word), m(r.name !== r.word ? r.name : ""), sep(1), m(r.keeper ? "reaches the agent looking after it" : "starts a new agent in its conversation", "meta cp-line")];
  if (r.kind === "thread") return mark === "#" ? [h("span", { class: "cp-fx", "aria-hidden": "true" }, "#"), h("b", null, mark + r.word), m(r.title !== r.word ? r.title : "", "meta cp-title"), sep(r.line), m(r.line)]
    : [h("span", { class: "cp-fx", "aria-hidden": "true" }, "#"), h("b", { class: "cp-ttl" }, r.title || r.word), m("@" + r.word, "meta cp-id"), sep(r.line), m(r.line, "meta cp-line")];   // the title leads, as on the rail; the id is what gets inserted
  if (r.kind === "word") return [statusDot("none"), h("b", null, mark + r.word), m(r.word === "new" ? "a new agent, with this conversation to read" : "a new agent on this model")];
  const inHere = here && r.th === here;
  return [statusDot(agentStatus(r.word).key, { live: S.running.has(r.word) }), h("b", null, mark + r.word), m(r.model, "meta cp-model"), sep(r.model && r.th && !inHere),
    inHere ? null : m(r.th ? (r.title && r.title !== r.th ? r.title : r.th) : "", "meta cp-title"), sep(r.line), m(r.line, "meta cp-line")];
}

// ---- secret box ----
const SECRET_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,63}$/, NOT_NAME = /\.(md|py|js|mjs|json|jsonl|sh|txt|png|toml|ya?ml|html|css)$/i;
/** The names in one post that it asks to have saved: backticked names in a sentence that both says secret/token/lock/API key and
 * asks for it (save, paste, add...), or in the list a "Save these with the lock:" opens. A post only talking about secrets names nothing
 * (test_login and ring were offered as secrets because a post mentioned the box, the person, 11050054b0b9). */
function askedNames(text) {
  const out = []; let list = false;
  for (const s of String(text).split(/(?<=[.!?])\s+|\n/)) {
    const prose = s.replace(/`[^`]*`/g, ""), item = /^\s*([-*]|\d+\.)\s/.test(s);
    const ask = /\b(secrets?|tokens?|lock|api keys?)\b/i.test(prose) && /\b(save|paste|add|put|store|drop|enter)\b/i.test(prose);
    if (ask || (list && item)) for (const m of s.matchAll(/`([^`\s]+)`/g)) {
      const n = m[1]; if (SECRET_NAME.test(n) && !NOT_NAME.test(n) && !/^[0-9a-f]{5,12}$/.test(n)) out.push(n);
    }
    if (ask) list = prose.trimEnd().endsWith(":"); else if (!item && s.trim()) list = false;
  }
  return out;
}
/** The secret names agents asked for in this thread, newest ask first, without the ones already saved (the person, 11041441b379). */
export function wantedSecrets(th, have = []) {
  const d = th && S.threads.get(th); if (!d) return [];
  const saved = new Set(have.map(r => r.name)), out = [];   // by name: board times carry no zone, so "saved since the ask" can't be told reliably
  for (const p of d.posts.slice(-12).reverse()) {
    if (p.from === "person" || !(isAgent(p.from) || /^[a-z][0-9a-f]{4,}$/.test(p.from))) continue;
    const named = askedNames(p.text);
    for (const n of named) if (!saved.has(n) && !out.includes(n)) out.push(n);
    if (named.length) break;   // the newest ask only, even if it's all saved: an older one may name secrets the agent has since dropped
  }
  return out.slice(0, 8);
}
async function openSecrets(th) {
  SB.open = true; SB.say = ""; SB.rows = [{ name: "", value: "" }]; refresh();
  let have = []; try { have = await jget("/api/secrets"); } catch (e) {}
  const want = wantedSecrets(th, Array.isArray(have) ? have : []);
  if (want.length && SB.open && !SB.rows.some(r => r.name || r.value)) { SB.rows = want.map(name => ({ name, value: "", asked: true })); refresh(); }
  queueMicrotask(() => document.querySelector(SB.rows[0].asked ? ".cp-sval" : ".cp-sname")?.focus());
}
const closeSecrets = () => { keepTyped("composer", null); SB.open = false; SB.lost = false; SB.rows = [{ name: "", value: "" }]; refresh(); };
const dropSecrets = () => { SB.say = ""; closeSecrets(); };   // the person closed it: an old complaint goes with it, unlike the "Saved" line a save leaves
async function saveSecret() {
  if (SB.busy) return;   // Enter pressed twice in the value box (drive_app_twice): the first save is still on its way, so a second would save it again
  // What is missing is said beside the box it belongs to (WCAG 3.3.1, drive_app_errors), not only in the line above the rows.
  const rows = SB.rows.filter(r => r.name.trim() || r.value);
  SB.rows.forEach(r => { r.bad = {}; });
  const blank = rows.length ? rows.filter(r => !r.name.trim()) : SB.rows.slice(0, 1);
  if (blank.length) { for (const r of blank) r.bad = { name: "Give it a name, like github-token.", value: r.value ? "" : "Paste its value here." }; SB.say = ""; return refresh(); }
  const todo = rows.filter(r => r.value);
  if (!todo.length) { for (const r of rows) r.bad = { value: "Paste its value here, then save." }; SB.say = ""; return refresh(); }
  SB.busy = true; SB.say = ""; refresh();
  const done = [];
  try { for (const r of todo) { await post("/api/secret", { name: r.name.trim(), value: r.value }); done.push(r.name.trim()); r.value = ""; } }
  catch (e) {
    SB.say = (done.length ? `Saved ${done.join(", ")}. ` : "") + e.message; SB.tone = "bad";
    // Full mode ended with the box open: it stays open with the names typed and the way back above them (WCAG 3.3.1, 2.2.5); the values go.
    if (fullEnded(e)) { SB.lost = true; for (const r of SB.rows) r.value = ""; keepTyped("composer", SB.rows.filter(r => !done.includes(r.name.trim())).map(r => r.name)); }
  }
  SB.rows = SB.rows.filter(r => !done.includes(r.name.trim()));
  if (!SB.say) {
    SB.say = `Saved ${done.join(", ")}. ${done.length > 1 ? "They" : "It"} can't be shown again; tell the agent ${done.length > 1 ? "their names" : "its name"}.`; SB.tone = "good";
    if (!SB.rows.length) closeSecrets(); else SB.open = true;
  }
  SB.busy = false; refresh();
}
function secretRow() {
  const one = SB.rows.length === 1, asked = SB.rows.some(r => r.asked);
  return h("div", { class: "cp-secret", "data-key": "secret" },
    h("div", { class: "cp-shead", "data-key": "head" },   // the buttons on top, clear of the rows (the person, 11041445a01e)
      h("p", { class: "meta cp-sask" }, asked ? (one ? "The agent asked for this one. Paste its value:" : "The agent asked for these. Paste each value; empty ones are skipped:") : "Saved on the machine, never posted in chat."),
      button(one ? "Save secret" : "Save secrets", saveSecret, { kind: "primary", size: "s", busy: SB.busy, title: "Saved to ~/.config/h2/secrets/<name>, mode 600. Never posted; the board only gets its name." }),
      h("button", { type: "button", class: "cp-x", title: "Close", "aria-label": "Close the secret box", onclick: dropSecrets }, "×")),
    SB.rows.map((r, i) => { const b = r.bad || {}, fix = k => { if (b[k]) { b[k] = ""; refresh(); } };
      return h("div", { class: "cp-srow", "data-key": "r" + i },
      h("div", { class: "cp-scell", "data-key": "n" }, input({ class: "input cp-sname", placeholder: "Name, like github-token", "aria-label": "Secret name", autocomplete: "off", value: r.name, ...invalid("err-sn" + i, b.name), oninput: (e, n) => { r.name = n.value; if (n.value.trim()) fix("name"); } }), fieldErr("err-sn" + i, b.name)),
      h("div", { class: "cp-scell", "data-key": "v" }, input({ class: "input cp-sval", type: "password", placeholder: r.asked ? "Value for " + r.name : "Value", "aria-label": "Secret value" + (r.name ? " for " + r.name : ""), autocomplete: "new-password", value: r.value, ...invalid("err-sv" + i, b.value), oninput: (e, n) => { r.value = n.value; if (n.value) fix("value"); },
        onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); saveSecret(); } else if (e.key === "Escape") dropSecrets(); } }), fieldErr("err-sv" + i, b.value))); }));
}

// ---- pieces ----
// The bar's menus (To, +, Aa, model) close on a click outside their pop, and on Esc (cancelReply).
document.addEventListener("pointerdown", e => {
  if (CP.menu && !e.target.closest?.(".cp .pop")) { CP.menu = false; refresh(); }
}, true);
const toggle = m => () => { CP.menu = CP.menu === m ? false : m; CP.ac = null; refresh(); };
// A menu opens up from the box, or down when there's more room below: at home the box sits near the top and an up menu ran under the app bar (the person, 1108184885d2)
const toggleRoom = m => (e, b) => { const r = (b || e.target.closest("button")).getBoundingClientRect(); CP.down = CP.down || {}; CP.down[m] = innerHeight - r.bottom > r.top; CP.room = Math.round(Math.max(innerHeight - r.bottom, r.top)) - 12; toggle(m)(); };
const sideFor = (m, end) => (CP.down && CP.down[m] ? "bottom-" : "top-") + (end ? "end" : "start");
const mono = agentMono;
/** The avatar box: two letters and the status dot for an agent, a glyph for anything else. */
const av = (n, glyph) => h("span", { class: "av", "data-size": "s", "aria-hidden": "true" }, glyph || mono(n), glyph ? null : statusDot(agentStatus(n).key, { live: S.running.has(n) }));
const menuHead = (t, key) => h("div", { class: "menu-h", role: "presentation", "data-key": key || "h:" + t }, t);
const menuSep = key => h("div", { class: "menu-sep", role: "presentation", "data-key": key });
/** One menu row: a bold label over a small line. off: no backing yet, so it shows dimmed with the title "not yet". */
function menuItem(label, sub, onClick, { ic, key, cls, off, role = "menuitem", sel, right, title } = {}) {
  return h("button", { type: "button", class: ["menu-i", cls], role, "data-key": key || label, "aria-disabled": off ? "true" : null, title: off ? "not yet" : title || null,
    "aria-selected": role === "option" ? String(!!sel) : null, "aria-checked": role === "menuitemcheckbox" ? String(!!sel) : null, onclick: off ? null : onClick },
    ic ? icon(ic) : null, h("span", { class: "menu-i-t" }, h("b", null, label), sub ? h("small", null, sub) : null), right ? h("span", { class: "menu-i-r" }, right) : null);
}

// Text size in conversations (Aa): --read-scale, kept in this browser.
const SIZES = [["0.9", "Small"], ["1", "Default"], ["1.15", "Large"], ["1.3", "Larger"]];
const readScale = () => { try { const v = localStorage.getItem("hive.cp.read"); return SIZES.some(s => s[0] === v) ? v : "1"; } catch (e) { return "1"; } };
function setRead(v) { try { localStorage.setItem("hive.cp.read", v); } catch (e) {} document.documentElement.dataset.read = v; refresh(); }
document.documentElement.dataset.read = readScale();
const sizeWord = () => SIZES.find(s => s[0] === readScale())[1];

// An agent the log hasn't reached yet (the first load reads only its tail, so an older conversation's agent isn't in S.agents) is still an agent:
// without this the To button showed its bare code beside a "+" avatar, as if it were a new agent.
/** The To button: who this goes to, as an avatar and a name. Why (a reply, a name typed) is in its title. */
function toChip(th, r) {
  const f = r.to && focusWord(r.to), n = r.who, btw = r.why === "btw";
  // The app look names no code (E10): an agent goes by its place in this conversation ("the agent", "Agent B"), or by agentLabel if it isn't in it; the code stays in the menu and on hover.
  const nm = !n || n === "new" || !agentish(n) || !(S.app && S.app.app) ? n : inConversation(th, () => agentLabel(n));
  const label = btw ? "a new agent, on the side" : f ? focusName(focusById(f.id)) + (n && n !== "new" ? ` → ${nm}` : " → a new agent") : n === "new" ? "a new agent" : nm || "…";
  const why = { reply: "you're replying to it", named: "named in your message", chosen: "you chose it" }[r.why];
  return h("button", { type: "button", class: "cp-to", "data-new": !f && !(n && n !== "new" && agentish(n)) ? "" : null, "aria-haspopup": "listbox", "aria-expanded": String(CP.menu === "to"),
    title: btw ? "A side question. A new agent answers it in another conversation, and the agent here doesn't see it." : `Who this goes to${why ? ` (${why})` : ""}. Change it here, or type @ and a name.`, onclick: toggle("to") },
    h("span", { class: "cp-hp" }, "To"), f ? av(null, "◆") : n && n !== "new" && agentish(n) ? inConversation(th, () => av(n)) : av(null, "+"), h("b", null, label), icon("chevron"));
}
function toMenu(th, r) {
  const d = draft(th), names = threadPeople(th).filter(isAgent), pick = n => { d.to = n; keep(d); CP.menu = false; refresh(); field(th)?.focus(); };
  const chosen = r.why === "btw" ? "btw" : r.to || r.who;
  const opt = (rr, glyph, label, sub) => h("button", { type: "button", role: "option", class: "menu-i cp-opt", "data-kind": rr.kind, "data-key": rr.word, "aria-selected": String(chosen === rr.word), onclick: () => pick(rr.word) },
    glyph ? av(null, glyph) : av(rr.word), h("span", { class: "menu-i-t" }, h("b", null, label), sub ? h("small", null, sub) : null));
  const agentOpt = n => { const a = agentRow(n), where = a.th && a.th !== th ? (a.title && a.title !== a.th ? a.title : a.th) : "";
    return opt(a, null, Said(th, n), [a.model, where, a.line, n === partner(th) ? "you've been talking to it" : ""].filter(Boolean).join(" · ")); };   // the name the To button shows (E10), not the code
  return h("div", { class: "menu cp-menu", role: "listbox", "aria-label": "Send to", "data-side": "top-end", "data-w": "wide", "data-key": "menu" },
    menuHead("Send to"),
    names.map(agentOpt),
    opt({ kind: "word", word: "new" }, "+", "A new agent", "Starts here, with this conversation to read"),
    foci().length ? menuHead((lookA() ? "A project: the agent looking after it gets this" : "A focus: its keeper gets it, marked with the focus"), "h:foci") : null,
    foci().map(f => { const x = focusRow(f); return opt(x, "◆", x.name, x.keeper ? "Reaches the agent looking after it" : "Starts a new agent in its conversation"); }),
    menuSep("sep"),
    opt({ kind: "word", word: "btw" }, "+", "A new agent, on the side", "Answers in its own conversation; nobody here sees it"),
    h("p", { class: "cp-menu-n", "data-key": "note" }, r.why === "partner"
      ? `${Said(th, r.server)} wrote here last, so a message with no name would wake it. You've been talking to ${said(th, r.who)}, so Hive sends it there.`
      : (lookA() ? "Typing @ in your message searches agents, projects and conversations; a name there sends it to that agent instead." : "Typing @ in your message searches agents, focuses and conversations; a name there sends it to that agent instead.")));
}

// ---- model: what the message starts (or moves) its agent on; the default, the picked one, or an @model typed in the text ----
const MODELS = [["opus", "Opus", "Most capable, uses the most of your plan"], ["sonnet", "Sonnet", "Fast and capable, for most jobs"], ["haiku", "Haiku", "Quickest, for small jobs"], ["fable", "Fable", ""], ["astra", "Astra", ""]];
// The app look says an agent's place in this conversation in its hover words too (E10); the developer look keeps the code.
const said = (th, n) => (S.app && S.app.app && n && agentish(n) ? inConversation(th, () => agentLabel(n)) : n);
const Said = (th, n) => (S.app && S.app.app && n && agentish(n) ? capId(said(th, n)) : n);
const modelWords = row => (!row ? "its model" : row.v === "login default" ? "the default model" : row.v);   // the model, inside a note's sentence
const capId = s => (/\d/.test(s || "") ? s : capFirst(s));   // "the agent" → "The agent", but an id (cd34e) keeps its case
function modelPick(d, r, th) {
  // An agent already running stays on its model for this run; a pick here is kept by the starter and holds from its next run.
  const who = r && r.who, live = who && who !== "new" && isRunning(who);
  const def = (S.app && S.app.default_model) || "", typed = typedModel(d.text), cur = typed || d.model || "";
  // A sleeping agent wakes on the model it last ran on, not the default for new agents.
  const known = who && who !== "new" && !MODEL_WORDS.includes(who), row = known && agentCard(who).find(x => x.k === "Model");
  const nm = row && (row.v === "login default" ? "Default model" : row.v);
  const first = live ? nm || "Its model" : row ? nm : def ? MODEL_LABELS[def] || def : "Model";
  const note = live ? `${Said(th, who)} is on ${modelWords(row)} for this run` : row ? `${Said(th, who)}'s next run uses ${modelWords(row)}` : def ? `New agents start on ${MODEL_LABELS[def] || def}` : "The model a new agent starts on";
  const label = cur ? MODEL_LABELS[cur] || cur : first, open = CP.menu === "model";
  const pick = v => { d.model = v; keep(d); CP.menu = false; refresh(); };
  return h("div", { class: "pop cp-mpop", "data-key": "model" },
    h("button", { type: "button", class: "dd cp-model", "data-picked": d.model ? "" : null, "data-value": cur, "aria-haspopup": "listbox", "aria-expanded": String(open), "aria-label": "Model: " + (label === "Model" ? "Default" : label), title: note + ". Pick another to change it.", onclick: (e, b) => { const r = (b || e.target.closest(".cp-model")).getBoundingClientRect(); CP.mdown = innerHeight - r.bottom > r.top; toggle("model")(); } }, h("span", { class: "cp-lab", "aria-hidden": "true" }, "Model"), label === "Model" ? "Default" : label, icon("chevron")),
    open ? h("div", { class: "menu cp-mmenu", role: "listbox", "aria-label": "Model", "data-side": CP.mdown ? "bottom-end" : "top-end", "data-w": "wide", "data-key": "mm" },
      menuHead(note, "h"),
      [["", first, live || row ? "Leave it as it is" : "The default"], ...MODELS.filter(([v]) => live || row || v !== def).map(([v, l, s]) => [v, v === "astra" ? l : modelName(v), s])].map(([v, l, s]) =>
        menuItem(l, s, () => pick(v), { role: "option", key: "m:" + v, sel: cur === v, cls: "cp-mopt" })),
      menuSep("sep"),
      h("p", { class: "cp-menu-n", "data-key": "foot" }, "The agent uses your pick from its next run on. Typing @opus or @sonnet in the message does the same.")) : null);
}

// ---- effort: how hard the message's agent thinks, for Claude runs. A run's effort is fixed when it starts, so like the model it holds from the next run ----
const EFFORTS = [["low", "Low", "Quickest, for small jobs"], ["medium", "Medium", ""], ["high", "High", "Thinks harder, uses more of your plan"], ["xhigh", "Extra high", ""], ["max", "Max", "Thinks hardest, uses the most"]];
function effortPick(d, r, th) {
  const who = r && r.who, known = who && who !== "new" && !MODEL_WORDS.includes(who), live = known && isRunning(who);
  const row = known && agentCard(who).find(x => x.k === "Effort"), held = (known && S.live && S.live.efforts && S.live.efforts[who]) || "";
  const m = typedModel(d.text) || d.model || (known ? (S.live && S.live.chosen && S.live.chosen[who]) || "" : (S.app && S.app.default_model) || "");
  const other = m === "astra" || m.includes(":") || (!typedModel(d.text) && !d.model && row && row.claude === false);
  if (other && d.effort) d.effort = "";   // never sent for a run that can't use it
  const cur = d.effort || "", shown = cur || held, open = !other && CP.menu === "effort";
  const now = row && row.v !== "not seen yet" && row.v !== "not recorded" ? row.v : "";
  const note = other ? "Effort applies to Claude runs only" : live ? (now ? `${Said(th, who)} is at ${now} effort for this run` : `${Said(th, who)} keeps its effort for this run`) : known ? (held ? `${Said(th, who)}'s next run uses ${held} effort` : `${Said(th, who)}'s next run uses Claude's default effort`) : "The effort a new agent starts at";
  const pick = v => { d.effort = v; keep(d); CP.menu = false; refresh(); };
  return h("div", { class: "pop cp-mpop cp-epop", "data-key": "effort" },
    h("button", { type: "button", class: "dd cp-model cp-effort", disabled: other, "data-picked": cur ? "" : null, "data-shown": shown ? "" : null, "data-value": cur, "aria-haspopup": "listbox", "aria-expanded": String(open), "aria-label": "Effort: " + (other ? "Claude only" : shown ? (EFFORTS.find(([v]) => v === shown) || [, shown])[1] : "Default"), title: note + (other ? "" : ". Pick one to change it."), onclick: (e, b) => { const r = (b || e.target.closest(".cp-effort")).getBoundingClientRect(); CP.mdown = innerHeight - r.bottom > r.top; toggle("effort")(); } },
      // Label and value like the Model and Focus pills beside it, so "Effort" alone never reads as a missing value (round 16)
      h("span", { class: "cp-lab", "aria-hidden": "true" }, "Effort"), h("span", { class: "cp-ev" }, other ? "Claude only" : shown ? (EFFORTS.find(([v]) => v === shown) || [, shown])[1] : "Default"), other ? null : icon("chevron")),
    open ? h("div", { class: "menu cp-mmenu", role: "listbox", "aria-label": "Effort", "data-side": CP.mdown ? "bottom-end" : "top-end", "data-w": "wide", "data-key": "em" },
      menuHead(note, "h"),
      [["", "As is", held ? `Leave it at ${held}` : "Claude's default"], ...EFFORTS].map(([v, l, s]) =>
        menuItem(l, s, () => pick(v), { role: "option", key: "e:" + v, sel: cur === v, cls: "cp-mopt" })),
      menuSep("sep"),
      h("p", { class: "cp-menu-n", "data-key": "foot" }, live ? "A run's effort can't change once it has started. The agent uses your pick from its next run on. Claude runs only." : "The agent uses your pick from its next run on. Claude runs only.")) : null);
}

/** The word shell's box draws its own To, Model and Effort (rootword.js tells it these): the same names, defaults and notes this box would show.
 *  Labels only: the shell signs what the person picks there, and the text is never sent from here. */
export function shellHints(th) {
  if (simpleOn()) return null;
  const r = recipient(th), n = r.who, cut = (s, k) => String(s || "").slice(0, k);
  const nm = n === "new" ? "a new agent" : !agentish(n) || !(S.app && S.app.app) ? n : inConversation(th, () => agentLabel(n));
  const opt = w => { const a = agentRow(w), where = a.th && a.th !== th ? (a.title && a.title !== a.th ? a.title : a.th) : "";
    return [w, cut(Said(th, w), 40), cut([a.model, where, w === partner(th) ? "you've been talking to it" : ""].filter(Boolean).join(" · "), 90), cut(inConversation(th, () => mono(w)), 2)]; };
  const known = n && n !== "new" && !MODEL_WORDS.includes(n), live = known && isRunning(n), row = known && agentCard(n).find(x => x.k === "Model");
  const def = (S.app && S.app.default_model) || "", mv = row && (row.v === "login default" ? "Default model" : row.v);
  const ml = live ? mv || "Its model" : row ? mv : def ? MODEL_LABELS[def] || def : "Default";
  const mn = live ? `${Said(th, n)} is on ${modelWords(row)} for this run` : row ? `${Said(th, n)}'s next run uses ${modelWords(row)}` : def ? `New agents start on ${MODEL_LABELS[def] || def}` : "The model a new agent starts on";
  const erow = known && agentCard(n).find(x => x.k === "Effort"), held = (known && S.live && S.live.efforts && S.live.efforts[n]) || "";
  const el = held ? (EFFORTS.find(([v]) => v === held) || [, held])[1] : "Default";
  const now = erow && erow.v !== "not seen yet" && erow.v !== "not recorded" ? erow.v : "";
  const en = live ? (now ? `${Said(th, n)} is at ${now} effort for this run` : `${Said(th, n)} keeps its effort for this run`) : known ? (held ? `${Said(th, n)}'s next run uses ${held} effort` : `${Said(th, n)}'s next run uses Claude's default effort`) : "The effort a new agent starts at";
  // at: the name wire() would put in front of the text (the agent you've been talking to, when the server would wake another), so the shell's send goes where its To says
  const at = th && (r.why === "partner" || r.why === "last") && n && n !== "new" && n !== r.server && agentish(n) ? n : "";
  return { to: [n === "new" || agentish(n) ? n : "", cut(nm || "…", 40), n && n !== "new" && agentish(n) ? cut(inConversation(th, () => mono(n)), 2) : "+", at], opts: th ? threadPeople(th).filter(isAgent).slice(0, 12).map(opt) : [],
           model: [cut(ml, 30), cut(mn, 120)], effort: [cut(el, 20), cut(en, 120)] };
}

/** The lock's click: open the secret box, or say why it can't open in limited mode. */
function secretClick(th) {
  if (SB.open && SB.th !== th) closeSecrets();
  SB.th = th;
  if (SB.open && SB.lost) { dropSecrets(); return; }
  if (!can("secrets")) { SB.open = false; SB.tone = "bad"; SB.say = "Full mode has ended. Sign in again, then press the lock."; refresh(); return; }
  if (SB.open) dropSecrets(); else openSecrets(th);
}
const secretsOn = () => can("secrets") || SB.lost || !!(S.app && S.app.secrets_on && S.app.mode === "expired");

// Your tools (112618018b19): the tool servers your agents connected, each opening Try your own tools in the side panel with its tools
// showing. ui/mcptry.js arrives the first time the + menu opens; with the modules right only, as in Settings › Connectors.
let Tools = null, toolsLoad = null;
function toolItems(then) {
  if (!can("modules")) return null;
  if (!Tools) { toolsLoad ||= import("./mcptry.js").then(m => { Tools = m; refresh(); }, () => { toolsLoad = null; }); return null; }
  const list = Tools.menuTools(refresh).slice(0, 6);
  // one hint for them all, under the heading, not the same line under each (design pass 12-11, finding 14); a plug, since a chain reads as copy link
  return list.length ? [menuSep("sep-tools"), menuHead("Your tools", "h-tools"), h("div", { class: "menu-h menu-hint", role: "presentation", "data-key": "h-tools-hint" }, tr("Each runs its tools in the side panel")),
    list.map(x => menuItem(x.name, null, then(() => Tools.openTool(x.name)), { ic: "plug", key: "tool:" + x.name, title: tr("Run its tools in the side panel") }))] : null;
}
// + Start: a whiteboard or a document begun from the box, written in, then sent (the person, 12121943ae1e). In a chat the whiteboard
// is that chat's own (Send puts it there) and the document's Ask the Hive answers there; at home the whiteboard is a new chat, as the
// iPad app makes one (wb-<date>-<hex>: the first Send starts its agent, dash.py person_post).
const today = () => { const t = new Date(), p = n => String(n).padStart(2, "0"); return [t.getFullYear(), p(t.getMonth() + 1), p(t.getDate())]; };
// WB_DRAFT: the home whiteboard not sent yet. + › Whiteboard opens it again while its chat has no post, so one begun and left is
// picked up, not left behind for a new chat each time; the first Send forgets it (review of 12-13, finding 2).
const WB_DRAFT = "dash.wb.draft";
addEventListener("cp:sent", e => { try { if (e.detail && localStorage.getItem(WB_DRAFT) === e.detail.th) localStorage.removeItem(WB_DRAFT); } catch (_) {} });
function newBoard(th) {
  if (th) { openFocus(th, "board"); return; }
  // At home it opens on a new chat. The page opens once the address has moved there and the + menu is shut: a page change closes what
  // is open over the page, a step at a time (ui/backclose.js), and would shut a Write page opened before it finished.
  let last = null; try { last = localStorage.getItem(WB_DRAFT); } catch (e) {}
  th = last && /^wb-\d{8}-[0-9a-f]{6}$/.test(last) && !(S.threads.get(last) || { posts: [] }).posts.length ? last
    : "wb-" + today().join("") + "-" + [...crypto.getRandomValues(new Uint8Array(3))].map(b => b.toString(16).padStart(2, "0")).join("");
  try { localStorage.setItem(WB_DRAFT, th); } catch (e) {}
  addEventListener("hashchange", () => afterClose(() => requestAnimationFrame(() => openFocus(th, "board"))), { once: true });
  go("comms", th);
}
// The document's name: the chat's first words and the date (Documents takes letters, digits, dots, dashes and underscores), a -2 on if
// that name is taken. The chat it came from is kept for the writer (views/writer.js askThread), so its questions go back there.
const MONTHS = `Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec`.split(" ");   // a file name's date, never shown as words (template literal: test/lang_left.mjs reads double-quoted strings)
export const DOC_FROM = "dash.write.from";
async function newDoc(th, d) {
  const words = (th ? String(threadTitle(th) || "") : "").normalize("NFKD").replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6).join("-").slice(0, 48);
  const [, m, day] = today(), base = (words || "Notes") + "-" + MONTHS[+m - 1] + "-" + +day;
  d.err = ""; refresh();
  for (let n = 1; n <= 20; n++) {
    try {
      const r = await post("/api/write", { do: "create", folder: "projects/writing", name: n === 1 ? base : base + "-" + n, kind: "md" });
      if (th) try {
        const all = JSON.parse(localStorage.getItem(DOC_FROM) || "{}"); delete all[r.path]; all[r.path] = th;
        const ks = Object.keys(all); for (const k of ks.slice(0, Math.max(0, ks.length - 50))) delete all[k];   // the 50 newest
        localStorage.setItem(DOC_FROM, JSON.stringify(all));
      } catch (e) {}
      go("docs", "w/" + r.path); return;
    } catch (e) {
      if (/already there/.test(e && e.message || "") && n < 20) continue;
      d.err = tr("The document couldn't be made") + ": " + tr(String(e && e.message || e)); refresh(); return;
    }
  }
}
/** Coming to the home or to a conversation, the caret goes in the box, so what is typed next is not lost to F (full screen) and D (the pen).
 *  Not on a phone or a tablet, where it would raise the keyboard; not with the pen on, whose keys pick its tools; and not when the person has
 *  since put the focus somewhere else, or something is open over the page. from: what had the focus as they came. Root's signed box is left
 *  as it was: it is a frame, and with the caret in it the page would hear none of its own keys. */
function arriveIn(th, from) {
  const t = field(th), a = document.activeElement;
  if (!t || a === t || innerWidth <= 600 || matchMedia("(pointer:coarse)").matches || (th && INK_TOOL.pen)) return;
  if (a && a !== document.body && a !== from || a && a.matches("input,textarea,select,[contenteditable]") || document.querySelector("dialog[open],[aria-modal=true]")) return;
  t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length);
}
/** What can be started from a box: [key, icon, name, what it does, start]. A document only where the library module, which keeps them, is installed (/api/app `writing`). The + menu lists them; over the signed box they are buttons (startRow). */
const starts = (th, d) => [
  ["wb-new", "whiteboard", "Whiteboard", th ? "Opens this chat's whiteboard; Send puts your work here" : "Draw and write; Send starts a conversation with it", () => newBoard(th)],
  can("files") && S.app.writing ? ["doc-new", "doc", "Document", th ? "A page to write in; the Hive answers here" : "A page to write in, kept in Documents", () => newDoc(th, d)] : null].filter(Boolean);
/** Whiteboard and Document over the signed box: its own + has only what goes in a message, so on that page nothing else starts a document, or a whiteboard from home.
 *  Plain buttons, not a menu: a menu here would open against the framed box, and a press in the frame could not close it. */
function startRow(th, d) {
  return h("div", { class: "cp-start", role: "group", "aria-label": "Start", "data-key": "start" },
    starts(th, d).map(([key, ic, name, what, go1]) => { const b = button(name, go1, { kind: "quiet", size: "s", icon: ic, title: what }); b.dataset.key = key; return b; }),
    !th && S.app && !simpleOn() ? projPick(d) : null);
}
/** +: files, a voice memo, a secret, a call; your tools; at home, Name it…; Start a whiteboard or document; on a phone, Text size (Aa is hidden there). */
function addPop(th, d, update) {
  const open = CP.menu === "add", then = f => (e, b) => { const cp = b.closest(".cp"); CP.menu = false; refresh(); f(cp); };
  // Off items say why (everyday E18f): the browser lends a microphone only to https or localhost, and voice may still be building or not on this install.
  const mic = !!(window.isSecureContext && navigator.mediaDevices), voice = !!(S.app && S.app.voice) && mic, call = phoneReady() && !inCall(), dict = phoneReady() && mic;
  const why = ready => !mic ? "The microphone needs https, or this computer" : ready ? null : lookA() ? "Not set up yet: see Settings › Devices and sign-in" : "Not set up yet: see Settings › This device";
  // When two or more off items share one reason, it is said once under them, not under each (design re-check 12-10, 7).
  const callShown = !(sideMain(th) || (th && CP.slot.side === th)), callWhy = !call && !inCall() ? why(false) : null;
  const offs = [!dict && why(false), !voice && why(S.app && S.app.voice), callShown && callWhy].filter(Boolean);
  const once = offs.length > 1 && offs.every(w => w === offs[0]) ? offs[0] : null, sub = w => (w === once ? null : w);
  return h("div", { class: "pop cp-addpop", "data-key": "add" },
    h("button", { type: "button", class: "btn cp-attach", "data-kind": "icon", "data-size": "s", "aria-label": "Attach", title: "Attach files, a voice memo or a secret", "aria-haspopup": "menu", "aria-expanded": String(open), onclick: toggleRoom("add") }, icon("plus")),
    open ? h("div", { class: "menu cp-addmenu", role: "menu", "aria-label": "Add to the message", style: CP.room ? `--room:${CP.room}px` : null, "data-side": sideFor("add"), "data-key": "am" },
      menuItem("Files from this device", "Or paste or drop them in the box", then(cp => cp.querySelector(".cp-pick").click()), { ic: "file", key: "files" }),
      menuItem("Dictate", dict ? "Your words go in the box to edit" : sub(why(false)), then(() => recStart(th, "text")), { ic: "mic", key: "dictate", off: !dict }),
      menuItem("Voice memo", voice ? "Transcribed on this computer" : sub(why(S.app && S.app.voice)), then(() => recStart(th, "memo")), { ic: "mic", key: "voice", off: !voice }),
      menuItem("A secret", "Saved on this computer; only its name is posted", then(() => secretClick(th)), { ic: "lock", key: "secret", off: !secretsOn() }),
      !callShown ? null : menuItem("Voice call", callWhy ? sub(callWhy) : th ? "A new agent picks up, reads this conversation and talks with you" : "Talk with the Hive", then(() => startCall(th ? { thread: th } : {})), { ic: "phone", key: "call", cls: "cp-call", off: !call }),
      !callShown ? null : menuItem("Study call", callWhy ? sub(callWhy) : "Point a camera at your board to show it to the Hive", then(() => startStudy(th ? { thread: th } : {})), { ic: "eye", key: "study", cls: "cp-study", off: !call }),
      once ? h("div", { class: "menu-h menu-hint", role: "presentation", "data-key": "h-off" }, tr(once)) : null,
      menuSep("sep-start"), menuHead("Start", "h-start"),
      starts(th, d).map(([key, ic, name, what, go1]) => menuItem(name, what, then(go1), { ic, key })),
      open ? toolItems(then) : null,
      !th && !simpleOn() ? [menuSep("sep-n"), menuItem("Name it…", "Otherwise it is called by its first words", then(() => { d.naming = true; refresh(); queueMicrotask(() => document.querySelector(".cp-name")?.focus()); }), { ic: "edit", key: "name" })] : null,
      h("div", { class: "only-phone", "data-key": "ph", role: "presentation" }, menuSep("sep-t"),
        menuItem("Text size", null, () => { const i = SIZES.findIndex(s => s[0] === readScale()); setRead(SIZES[(i + 1) % SIZES.length][0]); }, { key: "size", right: sizeWord(), title: "Text size in conversations; press again for the next size" })),
      // look A: the bar keeps only + and the microphone; Aa, the secret lock and the approval shield live here (k3340)
      h("div", { class: "only-a", "data-key": "la", role: "presentation" }, menuSep("sep-a"),
        menuItem("Text size", null, () => { const i = SIZES.findIndex(s => s[0] === readScale()); setRead(SIZES[(i + 1) % SIZES.length][0]); }, { key: "size-a", right: sizeWord(), title: "Text size in conversations; press again for the next size" }),
        simpleOn() ? null : menuItem("Formatting bar", "Bold, code, links, lists", () => { fmtToggle(); refresh(); }, { role: "menuitemcheckbox", key: "fmt-a", sel: fmtOpen() }),
        update && wordBoxOn() ? menuItem("Approval box", "Text starting yes: there counts as your word", then(() => wordBoxToggle(update)), { ic: "shield", key: "wb-a", sel: wordBoxIsOpen() }) : null)) : null);
}
/** Aa: text size in conversations, and the formatting bar. */
function aaPop(th) {
  const open = CP.menu === "aa", cur = readScale();
  return h("div", { class: "pop cp-aapop hide-phone", "data-key": "aa" },
    h("button", { type: "button", class: "btn cp-aa", "data-kind": "icon", "data-size": "s", "aria-label": "Text size and formatting", title: "Text size and formatting", "aria-haspopup": "menu", "aria-expanded": String(open), "data-on": fmtOpen() ? "" : null, onmousedown: e => e.preventDefault(), onclick: toggleRoom("aa") }, "Aa"),
    open ? h("div", { class: "menu cp-aamenu", role: "menu", "aria-label": "Text size", "data-side": sideFor("aa"), "data-key": "aam" },
      menuHead("Text size in conversations", "h"),
      h("div", { class: "menu-seg", "data-key": "seg" }, h("div", { class: "seg", role: "radiogroup", "aria-label": "Text size", onkeydown: e => {   // arrows move the choice, as in any radio group
          const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!k) return;
          e.preventDefault(); const i = SIZES.findIndex(s => s[0] === readScale()), v = SIZES[(i + k + SIZES.length) % SIZES.length][0]; setRead(v);
          requestAnimationFrame(() => document.querySelector(`.cp-aamenu [data-size-v="${v}"]`)?.focus()); } },
        SIZES.map(([v, w]) => h("button", { type: "button", role: "radio", "aria-checked": String(cur === v), "data-size-v": v, tabindex: cur === v ? "0" : "-1", onclick: () => setRead(v) }, w)))),
      menuSep("sep"),
      menuItem("Formatting bar", "Bold, code, links, lists", () => { fmtToggle(); refresh(); }, { role: "menuitemcheckbox", key: "fmt", sel: fmtOpen(), cls: "cp-fmtbox" })) : null);
}

/** After an interrupt is sent, the live line follows it: stopping (until the agent has the message), then reading for 20 s, then normal. */
function livePhase(th, who) {
  const s = CP.sent[th]; if (!s || s.who !== who) return null;
  if (s.it.state === "failed") { delete CP.sent[th]; return null; }
  const p = s.it.id && S.byId[s.it.id];
  if (!s.seen) {
    if (p && delivery(p, who)?.key === "seen") { s.seen = Date.now(); setTimeout(refresh, 20100); }
    else if (Date.now() - s.at > 300e3) { delete CP.sent[th]; return null; }
    else return "stopping";
  }
  if (Date.now() - s.seen < 20e3) return "reading";
  delete CP.sent[th]; return null;
}
function doingWords(who) {
  if (summing(S.running.get(who))) return "is writing itself a summary, then carries on";
  const L = S.running.get(who), raw = L && String(L.doing || "").trim(), appLook = S.app && S.app.app, x = appLook && raw ? plainStep(raw) : raw;
  if (!x || (appLook && ownStep(raw))) return "is working";
  return /^[A-Z][a-z]+ing\b/.test(x) ? "is " + x[0].toLowerCase() + x.slice(1) : "is working: " + x;
}
/** The line above the box while the agent this goes to works: what it is doing, and the way to reach it now. */
function liveLine(th, who, phase, armed) {
  const txt = phase === "stopping" ? "is stopping its current step…" : phase === "reading" ? "stopped and is reading your message" : doingWords(who);
  let arm = null;
  if (!phase && !armed && !(S.app && S.app.app)) { arm = button("Interrupt", () => armInterrupt(th, who), { kind: "quiet", size: "s", icon: "pause", cls: "cp-arm", title: `Reach ${said(th, who)} now, without waiting for its step to end` }); arm.setAttribute("aria-describedby", "cp-arm-d"); }
  return h("div", { class: "cp-live", "data-key": "live", "data-phase": phase || null },
    statusDot(agentStatus(who).key, { live: !phase || phase === "stopping" }),
    h("span", { class: "grow" }, h("b", null, Said(th, who)), " " + txt, phase ? null : runMeta(S.running.get(who) || {})),
    arm, arm ? h("span", { class: "vh", id: "cp-arm-d", "data-key": "armd" }, "Opens interrupt mode. Nothing is sent until you press Interrupt again.") : null);
}
/** The Interrupt button for a running agent, for the conversation's status strip (the person, 11081336a82e: one line per agent,
 *  not the strip and a second line over the box). null while the box is armed or an interrupt is on its way. */
export function interruptButton(th, who) {
  if (!th || !who || CP.mode[th] === "interrupt" || livePhase(th, who)) return null;
  const b = button("Interrupt", () => armInterrupt(th, who), { kind: "quiet", size: "s", icon: "pause", cls: "cp-arm", title: `Reach ${said(th, who)} now, without waiting for its step to end. Nothing is sent until you press Interrupt again.` });
  return b;
}
function intNote(th, who) {
  return h("div", { class: "cp-int", role: "status", "data-key": "int" }, icon("pause"),
    h("span", null, h("b", null, `Interrupt ${said(th, who)}.`), " It stops its current step and reads this at once. Work in that step may be done again. Esc goes back to an ordinary message."),
    h("button", { type: "button", class: "cp-x", title: "Cancel the interrupt (Esc)", "aria-label": "Cancel the interrupt", onclick: () => disarm(th) }, "×"));
}
const chipText = s => (matchMedia("(max-width: 699px)").matches ? excerpt(s, 60, 40) : excerpt(s));   // the whole 200 characters took seven lines above the box at 320 px
function replyChip(d) {
  const p = d.reply;
  return h("div", { class: "cp-reply", "data-key": "reply" }, icon("reply"),
    h("span", null, h("b", null, "Replying to ", p.from === "person" ? "yourself" : simpleOn() ? hiveName() : said(d.th || p.th, p.from)), " · ", h("q", null, chipText(mdPlain(chatText(p))))),
    h("button", { type: "button", class: "cp-x", title: "Cancel the reply (Esc)", "aria-label": "Cancel the reply", onclick: () => { d.reply = null; d.replyId = null; keep(d); refresh(); } }, "×"));
}
function quoteChip(d) {
  const q = d.quote, first = q.text, say = t => (d.th ? inConversation(d.th, () => labelCodes(t)) : labelCodes(t));   // the chip is read by the person: no agent code in the app look (the quote itself goes as written)
  return h("div", { class: "cp-reply cp-quote", "data-key": "quote" }, icon("reply"),
    h("span", null, h("b", null, q.kind === "notes" ? "Attaching" : "Quoting " + ([q.who && say(q.who), q.where].filter(Boolean).join(", ") || "a message")), " · ", h("q", null, chipText(say(first)))),
    h("button", { type: "button", class: "cp-x", title: "Remove the quote (Esc)", "aria-label": "Remove the quote", onclick: () => { d.quote = null; keep(d); refresh(); } }, "×"));
}
function filesRow(th, d) {
  return h("div", { class: "cp-files", "data-key": "files" }, d.files.map((f, i) => h("span", { class: "cp-file", "data-key": i + f.name, "data-img": f.url ? "" : null },
    f.url ? h("img", { src: f.url, alt: "" }) : fileTile(fileKind(f.name)),
    h("span", { class: "cp-fn" }, h("span", null, lit(f.name)), h("span", { class: "meta" }, fileKind(f.name).word, " · ", size(f.size))),
    h("button", { type: "button", class: "cp-x", title: "Remove " + f.name, "aria-label": "Remove " + f.name, onclick: () => { const [x] = d.files.splice(i, 1); if (x.url) dropPic(x.url); keepFiles(d); refresh(); } }, "×"))),
    d.holdSay ? h("p", { class: "cp-hold", role: "status", "data-key": "hold" }, d.hold === "lost" ? "Your browser couldn't save these files. Send them before you close or reload this page." : "Keep this page open: its file is still being saved.") : null);
}
/** Who the message would reach while it works (the agent it goes to, running now), or null. Only then can it interrupt. */
/** E203i, E203k: the running agent this box reaches, in the app's look, or null. Its Stop is here (sendStop with an empty box, stopSend with words), not in the strip. */
export function boxAgent(th) { return S.app && S.app.app ? busyWho(th, recipient(th)) : null; }
function busyWho(th, r) { return th && !simpleOn() && r.who && r.who !== "new" && r.why !== "btw" && isAgent(r.who) && isRunning(r.who) ? r.who : null; }

const waitsHere = (th, who) => { const st = threadState(th); return st.key === "asks" && st.who === who; };

/** composer({thread, update, place}): thread null is new work. place: thread | home | start (only changes the wording). */
export function composer({ thread, update, place = "thread", autofocus, top, placeholder, onEsc }) {
  const side = place === "side", slot = side ? "side" : "main";
  if (!thread && !side && draft(null).auto && !/^#comms\/(~|%7E)new/i.test(location.hash)) newChatIn("");   // the home: a project page's New chat was left unsent
  CP[side ? "side" : "update"] = update;
  const th = thread || null;
  // Framed by the word shell, this page keeps its own box (the person, 11250859f162: the shell's separate box lost the focus picker, file chips and
  // the home's top place). No .cp-shell stand-in is drawn, so tellShell reports col null and the shell hides its box.
  if (CP.slot[slot] !== th) { CP.slot[slot] = th; use(th); }   // a box newly on screen is the one in use; then whichever was touched last (focusin, below)
  // k3014: with word_composer set, root's own box (framed, cross-origin) takes this place, so every message is signed as the person.
  // Side chats take it too (the person, 1129155969f3). A new side chat's first question: the box is told the conversation, side, the post
  // asked about and the marked words (it takes no typed text from this page), and names the new thread itself. A box whose ready doesn't
  // list side leaves that one question to the page's box, which sends it as a /btw with the quote under it.
  const origin = boxOrigin(), fresh0 = side ? sideMain(th) : null;
  if (origin && (fresh0 ? boxSides(origin) && boxTakes(fresh0) : boxTakes(th))) {
    // the same focus asks the page's own box takes below (a Reply, a chat opened, a quote): root's box gets the cursor instead
    if ((CP.focus === true && !side) || CP.focus === th && th || autofocus === true) { CP.focus = false; queueMicrotask(() => focusBox(place)); }
    if (fresh0) {
      const about = (SIDE.get(th) || {}).about || null, key = JSON.stringify(about);
      const post = about && about.post && !NOREPLY.has(key) ? about.post : null;
      // a whole message's quote is only its start as drawn: the post's id says it all
      const marked = post && about.kind !== "msg" && about.quote && about.quote.length <= 600 ? about.quote : null;
      return rootBox({ thread: fresh0, side: true, reply: post, highlight: marked, about, hints: shellHints(fresh0), top, place,
        cb: { refresh, dropReply: () => { if (post && !NOREPLY.has(key)) { NOREPLY.add(key); refresh(); } } } });
    }
    const d = draft(th);
    // A Reply is just a reply: the box shows its Yes and No only after Approve or Deny on that post's card (YN). The person, 1212194579d3: "I dont
    // need to 'yes no' approval when i reply to a message.. I can just say myself". Typed words that name an action are still filed by root as
    // plain words (projects/word-shell/BOX.md).
    // words quoted from a post (highlight then Reply, Ask, Quote) go along as the marked part of a reply to it; this box draws no quote of its own
    const rid = d.reply ? d.reply.id : d.replyId, q = d.quote && d.quote.post && (!rid || rid === d.quote.post) ? d.quote : null;
    const reply = rid || (q && q.post);
    // A quote with no post of its own (a Needs-you summary line's Comment): root's box takes no quote, so its chip shows over the box and,
    // once the person's signed message posts, the dash attaches the words to it as a reply (rootbox.js posted, dash.py focus_do attach).
    // The person, 1201005353aa: "comment on needs me ... doesnt attacht the needs me".
    const loose = !reply && d.quote && !d.quote.post ? d.quote : null;
    return rootBox({ thread: th, reply, highlight: q ? verbatim((S.byId[reply] || {}).text, q.text) : null, yesno: !!(reply && YN.get(th)?.id === reply), hints: shellHints(th), top: [side ? null : startRow(th, d), top || null, loose ? quoteChip(d) : null, d.err ? h("p", { class: "cp-err", role: "alert", "data-key": "err" }, d.err) : null], place,
      cb: { refresh, ...(!th && !side ? { filing, filingTook } : {}), quote: () => { const x = draft(th); return !x.reply && !x.replyId && x.quote && !x.quote.post ? { who: x.quote.who, where: x.quote.where, text: x.quote.text, ...(x.quote.kind ? { kind: x.quote.kind } : {}), ...(x.quote.files ? { files: x.quote.files } : {}) } : null; },
        dropQuote: () => { const x = draft(th); if (x.quote && !x.quote.post) { x.quote = null; keep(x); refresh(); } },
        dropReply: () => { const x = draft(th); if (x.reply || x.replyId || (x.quote && x.quote.post)) { x.reply = null; x.replyId = null; if (x.quote && x.quote.post) x.quote = null; keep(x); refresh(); } } } });
  }
  const d = draft(th), r = recipient(th), k = "cp:" + (th || "(new)"), ink = th ? inkPending(th) : null, inkx = th && INKX.has(th), empty = !d.text.trim() && !d.files.length && !ink;
  if ((CP.focus === true && !side) || CP.focus === th && th || autofocus === true) { CP.focus = false; queueMicrotask(() => { const t = field(th); if (t && document.activeElement !== t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }); }
  else if (autofocus) queueMicrotask(() => arriveIn(th, autofocus.from));
  mdSoon(th);   // after the render lands, so the layer copies the box's font and padding
  sawApproval(letGo);   // words that went out for approval and now show in their thread leave the box (the phone's return brings no ?approved)
  CP.sig[th] = (named(d.text, th) || "") + "|" + empty + "|" + isBtw(d.text) + "|" + forCard(th, d.text, d.files) + "|" + !!replyWord(th, d);
  const busy = busyWho(th, r);
  if (th && CP.mode[th] && !busy) delete CP.mode[th];   // the agent stopped (or the To changed): nothing left to interrupt
  const armed = !!(th && CP.mode[th] === "interrupt");
  const lw = busy || (th && CP.sent[th] && CP.sent[th].who), phase = th && lw ? livePhase(th, lw) : null;
  const ph = !armed && placeholder ? placeholder : armed ? (S.app && S.app.app ? "Tell it what to do instead…" : `Tell ${busy} what to do instead…`) : !th ? "Say what you want done" : simpleOn() ? "Message" : r.who === "new" ? "Message a new agent" : r.who && !(S.app && S.app.app) ? `Reply to ${r.who}…` : "Reply…";   // the app look names no code in the box (E10)
  // The names typed in the secret box before full mode ended come back, box open, after the sign-in (store.js keep); values never are kept.
  const back = kept("composer");
  if (!side && Array.isArray(back) && back.length && !SB.back && !SB.open && can("secrets")) { SB.back = true; SB.th = th; SB.open = true; SB.rows = back.map(name => ({ name: String(name), value: "" })); SB.say = KEPT_NOTE + " Type each value again, then Save."; SB.tone = null; }
  const covers = replyWord(th, d), approve = forCard(th, d.text, d.files) || !!covers;   // Send becomes Approve on a yes: line, armed or not: it opens root's confirm card, and send() takes that path first
  const sendWord = approve ? approveLabel(covers || d.text) : armed ? "Interrupt" : place === "thread" || side ? "Send" : "Start";
  const mine = CP.th === th, ac = mine ? CP.ac : null, menu = mine ? CP.menu : false, fresh = !!sideMain(th);   // fresh: a side chat not started yet
  const held2 = CP.menu; if (!mine) CP.menu = false;   // the pop-ups read CP.menu: only the box in use draws them
  const plain = empty && !busy && !armed && !d.to && !d.focus && !d.model && !d.effort && !d.name && !d.reply && !d.quote && !d.naming && !menu && !fmtOpen() && !(REC.state && REC.th === th) && !(SB.th === th && SB.open);
  const node = h("div", { class: "cp", "data-key": k, "data-place": place, "data-mode": armed ? "interrupt" : null, "data-fmt": fmtOpen() ? "" : null, "data-empty": plain ? "" : null, "data-rest": plain && REST.open !== k ? "" : null,
    onfocusin: () => { if (use(th)) refresh(); }, onpointerdown: () => { if (use(th)) refresh(); }, ...(th ? {} : dropZone(null)) },  // a thread's composer is inside its conversation's zone
    d.err ? h("p", { class: "cp-err", role: "alert", "data-key": "err" }, d.err) : null,
    d.nokeep ? h("p", { class: "cp-hold", role: "status", "data-key": "nokeep" }, "Your browser can't save what you type here. Send it before you close or reload this page.") : null,
    side ? null : wordBoxPanel(th, update),
    top || null,  // the conversation's status strip: a tab on the box's top edge
    // the strip already names a working agent and carries its Interrupt (or, folded, the head's ⋯ does): the line over the box shows only an interrupt on its way.
    // An agent waiting on the person's answer isn't working: the question above already says so, and there is nothing to interrupt.
    // In the app look a Stop and send has one status line, the receipt under the message (message.js), so none is drawn here for it.
    (phase ? !(S.app && S.app.app) : busy && !(top && (top.querySelector(`[data-key="run:${busy}"]`) || top.hasAttribute("data-folded"))) && !waitsHere(th, busy)) ? liveLine(th, lw, phase, armed) : null,
    h("div", { class: "cp-box", "data-key": "box" },
      armed || d.reply || d.quote || d.files.length || ink || inkx || (SB.th === th && (SB.open && (can("secrets") || SB.lost) || SB.say)) || (!th && d.naming) ? h("div", { class: "cp-top", "data-key": "top" },
        armed ? intNote(th, busy) : null,
        d.reply ? replyChip(d) : null,
        d.quote ? quoteChip(d) : null,
        ink || inkx ? h("div", { class: "ink-chips", "data-key": "inks" }, ink ? inkChip(th, d, ink) : inkUndoChip(th)) : null,
        d.files.length ? filesRow(th, d) : null,
        SB.th === th && SB.open && (can("secrets") || SB.lost) ? secretRow() : null,
        SB.th === th && SB.say ? h("p", { class: "meta cp-ssay", "data-tone": SB.tone, role: "status", "data-key": "ssay" }, SB.say) : null,
        SB.th === th && SB.say && SB.tone === "bad" ? backBeside() : null,
        !th && d.naming ? h("div", { class: "cp-name-row", "data-key": "name" }, input({ class: "input cp-name", placeholder: "A short name, like fix-contact-form", "aria-label": "Name for this job", value: d.name, oninput: (e, n) => { d.name = n.value; keep(d); } })) : null) : null,
      ac ? h("div", { class: "cp-ac", role: "listbox", "aria-label": "Names", "data-key": "ac", ...(ac.down ? { "data-down": "", style: `max-height:${ac.room}px;overflow-y:auto` } : {}) }, acList(th)) : null,
      fmtOpen() ? fmtBar(th) : null,
      h("div", { class: "cp-tw", "data-key": "tw", ...(CP.md.has(th) ? { "data-md": "" } : {}) },
      // The layer carries the draft's own signature and nodes: with an empty one the morph wiped it on every re-render and the
      // next frame drew it back, a one-frame blank of the text under the box (drive_md caught it one run in six).
      // data-keep: morph stripped mdSync's font, width and geometry key each re-render, so until the next frame the layer sat at the
      // box's full width (scrollbar included) in the default font while data-md stayed on (sweep 2026-11-21: 356 px vs 341, 273 px tall vs 402),
      // and every re-render redid mdSync's forced-layout reads.
      h("div", { class: "cp-bd", "data-own": "", "data-keep": "style data-w data-geo", "data-sig": d.text, "aria-hidden": "true" }, ...(d.text ? mdLayer(d.text) : [])),
      h("textarea", { class: "cp-t", "data-key": "t", rows: 1, placeholder: ph, "aria-label": th ? "Message" : "What do you want done?", value: d.text, enterkeyhint: "send",
        oninput: (e, n) => {
          d.text = n.value; keep(d); CP.hist = null; mdSync(n);
          const moved = acCheck(n, th), sig = (named(d.text, th) || "") + "|" + (!d.text.trim() && !d.files.length) + "|" + isBtw(d.text) + "|" + forCard(th, d.text, d.files) + "|" + !!replyWord(th, d);
          if (d.cardErr) { const w = forCard(th, d.text, d.files) ? cardWhy(d.text) : ""; if (w !== d.err) { d.err = w; d.cardErr = !!w; refresh(); return; } }   // the approval's note follows the edit, and goes once it's fixed
          if (micErrGone(d) || moved || sig !== CP.sig[th]) refresh();
        },
        onkeydown: (e, n) => {
          use(th); const a = CP.ac;
          if (a && a.none && e.key === "Tab" && !a.tabbed) { a.tabbed = true; e.preventDefault(); return; }   // held once, so a slip doesn't leave the box; the second Tab goes on (no keyboard trap)
          if (a && a.items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); a.i = (a.i + (e.key === "ArrowDown" ? 1 : a.items.length - 1)) % a.items.length; refresh(); document.querySelector(".cp-ac [aria-selected=true]")?.scrollIntoView({ block: "nearest" }); return; }
          if (a && a.items.length && (e.key === "Enter" || e.key === "Tab") && !e.shiftKey) { e.preventDefault(); acPick(th, a.items[a.i].word); return; }
          if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
            if ((e.key === "ArrowUp" || e.key === "ArrowDown") && histStep(th, n, e.key === "ArrowUp")) { e.preventDefault(); return; }
            if (e.key === "Tab" && histTab(th, n)) { e.preventDefault(); return; }
          }
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) { const k = { b: "bold", i: "italic", e: "code", k: "link" }[e.key.toLowerCase()]; if (k && (n.value || k !== "link")) { e.preventDefault(); fmt(th, k); return; } }   // Ctrl+K in an empty box has nothing to link: it opens the quick switcher (switcher.js), as it does with the focus outside the box
          if (e.key === "Escape") { if (REC.state && REC.th === th) { e.preventDefault(); recStop(false); return; } if (cancelReply()) { e.stopPropagation(); e.preventDefault(); } else if (onEsc) { e.preventDefault(); e.stopPropagation(); onEsc(); } return; }
          if (e.key === "Enter" && e.shiftKey && !e.isComposing && listEnter(th, n)) { e.preventDefault(); return; }
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (e.ctrlKey || e.metaKey || !listEnter(th, n)) send(th); }
        },
        onscroll: (e, n) => { const bd = n.parentNode.querySelector(".cp-bd"); if (bd) bd.scrollTop = n.scrollTop; },
        onpaste: e => { const fs = pastedFiles(e); if (fs.length) { e.preventDefault(); addFiles(th, fs); } } })),
      h("div", { class: "cp-bar", "data-key": "bar" },
        h("input", { type: "file", multiple: true, hidden: true, class: "cp-pick", onchange: e => { addFiles(th, e.target.files); e.target.value = ""; } }),
        addPop(th, d, side ? null : update),
        simpleOn() ? null : aaPop(th),
        secretsOn() ? h("button", { type: "button", class: "btn cp-lock hide-phone", "data-kind": "icon", "data-size": "s", "aria-label": "Send a secret", title: "Send a secret: saved on this computer, only its name is posted", "aria-pressed": String(!!SB.open), onclick: () => secretClick(th) }, icon("lock")) : null,
        recBar(th),
        side ? null : wordBoxButton(update),
        h("div", { class: "cp-r", "data-key": "r" },
          simpleOn() || fresh ? null : th ? h("div", { class: "pop cp-topop", "data-key": "to" }, toChip(th, r), menu === "to" ? toMenu(th, r) : null)
            : d.naming ? h("span", { class: "meta cp-new" }, "A new agent starts on this") : null,
          !th && S.app && !simpleOn() ? focusPick(d) : null,
          simpleOn() ? null : modelPick(d, r, th),
          simpleOn() ? null : effortPick(d, r, th),
          // E203g (the E203e reader): while its agent runs and the box is empty, Send is Stop, where the chat apps put it; typing turns it back into Send
          // E203k (the E203j reader: Send, Stop and Interrupt at once): with words, the choice is Send (read after this step) or Stop and send
          // Stop and send and Send stay together when the row wraps (a narrow window left Send alone on a line)
          h("span", { class: "cp-go", "data-key": "go" },
          busy && !empty && !armed && !approve && S.app && S.app.app && !summing(S.running.get(busy)) ? stopSend(th, busy) : null,   // a summary it writes itself is no step to stop
          busy && empty && !armed && !approve && can("stop") && S.app && S.app.app ? sendStop(th, busy) : sendButton(sendWord, () => send(th), empty, approve ? (covers ? `${sendWord} (Enter). Opens a card that shows "${covers}", what the message you're answering asks. Confirm there sends it as your approval.` : `${sendWord} (Enter). Opens a card that shows these words; Confirm there sends them as your approval.`)
            : armed ? "Enter interrupts and sends · Esc cancels"
            : busy ? (summing(S.running.get(busy)) ? `${sendWord} (Enter). ${Said(th, busy)} reads it when its summary is done` : `${sendWord} (Enter). ${Said(th, busy)} reads it after its current step`) : side ? `${sendWord} (Enter). Shift+Enter for a new line.` : `${sendWord} (Enter). Shift+Enter for a new line. Edit your last message from its Edit button.`, armed && !approve))))),
    // E203l (the E203k reader): what each of the two does is on screen, not only in a tooltip a phone never shows
    busy && !empty && !armed && !approve && S.app && S.app.app && !summing(S.running.get(busy)) ? h("p", { class: "cp-wait", "data-key": "wait" }, "Send waits for the current step to end. Stop and send tries to cut that step short.") : null);
  CP.menu = held2;
  return node;
}
function sendStop(th, who) {
  const b = button("Stop", () => stopNow(who), { kind: "primary", icon: "stop", cls: "cp-send cp-stop", title: `Stop ${said(th, who)} now. Type to send a message instead.` });
  b.setAttribute("aria-label", tr(`Stop ${said(th, who)} now`)); return b;
}
function stopSend(th, who) {
  const say = `Stop ${said(th, who)} now and send this, without waiting for its step to end`;
  const b = button("Stop and send", () => { CP.mode[th] = "interrupt"; send(th); }, { kind: "quiet", size: "s", cls: "cp-stopsend", title: say });
  b.setAttribute("data-key", "stopsend"); return b;
}
// The hint lines under the box went into the send button's name and title (the Nov 8 handoff §8.1); the queued line under your bubble says the busy part.
function sendButton(word, fn, empty, say, armed) {
  const b = button(word, fn, { kind: "primary", icon: armed ? "pause" : "arrow-up", disabled: empty, cls: "cp-send", title: say + (armed ? "" : " ↑ past messages · Tab completes") });
  b.setAttribute("aria-label", tr(armed ? `${word}. ${say}` : say)); return b;   // the name starts with the visible word in every state
}
// Back from root's confirm card with ?approved: it sent the yes: line, so the box it came from lets go of those words (rootword.js backFromCard).
// After this module's graph has run (rootword.js imports this one, so its consts may not be set yet while this body runs).
// letGo: the box lets go of approved words the way a send does: the text, and the reply or quote they answered. post: that post was approved on its own
// page, so only a reply to it that has no words goes.
function letGo(th, text, post = null) {
  const d = draft(th);
  if (post) YN.delete(th);
  if (d.text.trim() !== text || (post && d.replyId !== post)) return;
  Object.assign(d, { text: "", reply: null, replyId: null, quote: null, err: "", cardErr: false }); keep(d);
  const el = field(th); if (el) el.value = "";   // morph leaves a focused field alone
}
queueMicrotask(() => backFromCard(letGo));
