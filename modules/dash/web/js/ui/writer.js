// The writer (views/docs.js, #docs/w/<path>): the person's Markdown and LaTeX documents, edited in the dashboard with every version kept
// (the person, k3424: "a place to write LaTeX and Markdown documents, with versions and collaboration with the Hive"; k3426: Markdown and
// LaTeX together in one .md, drawn as it is typed, with autocomplete). The file on disk is the document: the server (library/writing.py
// through dash.py /api/write) keeps a version on every save, refuses a save that didn't start from the text on disk (409, with that text),
// and builds the PDF. An agent asked from here edits the same file in place; the poll picks its change up, or shows the clash when the
// person has typed meanwhile. One live element, kept across the app's redraws: docs.js returns a bare stand-in (data-own) carrying _real.
// A Markdown document is one page: what is typed turns into the finished text where it is typed (livemd.js; the person, 12232130faa3), and
// "Show the Markdown text" in the ⋯ menu gives the plain text field. A .tex has the text and its PDF side by side.
import { h, mount, tr } from "../core/dom.js";
import { jget, post, said } from "../core/store.js";
import { ago, plural } from "../core/format.js";
import { href, threadHref, go } from "../core/router.js";
import { boxOrigin, boxTakes } from "./rootbox.js";
import { aimReply, DOC_FROM, ITEM } from "./composer.js";
import { button, copyPress, seg, scrim, icon } from "./kit.js";
import { threadTitle } from "../core/model.js";

const isMac = /Mac|iP(hone|ad)/.test(navigator.platform || navigator.userAgent);
const MOD = isMac ? "⌘" : "Ctrl+";
const SAVE_MS = 1500, LONGEST_MS = 3000, ANSWER_MS = 30000, LATE_MS = 120000, CLOCK_MS = 300000, POLL_MS = 5000;   // a save waits for a pause in the typing, at most LONGEST_MS, and for its answer at most ANSWER_MS. CLOCK_MS: how far this device's clock may be from the Hive's
const enc = encodeURIComponent, MD = /\.(md|markdown)$/i;
const NARROW = 700;   // under this the page shows one side at a time (the text, or what it makes)
const VIEW = "dash.write.view";   // how the person last had a .tex on a wide screen: write, both or read
const LEFT = "dash.write.left:";   // and a path, a line end and the page load's own mark: words put aside there. Up to Dec 24 2026 the path stood alone
const PLAIN = "dash.write.plain";   // "1": they last had Markdown documents open as plain text
const plainKept = () => { try { return localStorage.getItem(PLAIN) === "1"; } catch (e) { return false; } };
const viewKept = () => { try { const v = localStorage.getItem(VIEW); return ["write", "both", "read"].includes(v) ? v : "both"; } catch (e) { return "both"; } };

let W = null;

/** The live writer for path, or its stand-in when it is already on the page. */
export function writer(path, ctx) {
  const fresh = !W || W.path !== path;
  if (fresh) { writerLeave(); W = make(path); }
  W.ctx = ctx;
  if (fresh) paint(W);   // the name and the way back at once, before the file is in
  if (!W.el.isConnected) return W.el;
  const c = W.el.cloneNode(false); c._real = W.el; return c;
}
/** Off the writer: timers stop and unsaved text is saved. */
export function writerLeave() {
  if (!W) return;
  const w = W; if (w.live) w.live.settle(); aside(w); W = null;   // what can't be saved now comes back when the document is opened here again
  clearInterval(w.pollT); w.sizeO.disconnect();
  removeEventListener("beforeunload", w.unload); removeEventListener("pagehide", w.hide); document.removeEventListener("visibilitychange", w.hide); document.removeEventListener("keydown", w.esc);
  save(w);
  if (w.live) w.live.leave();
}

function make(path) {
  const ta = h("textarea", { class: "wr-ta", spellcheck: "true", "aria-label": "Document text", "aria-autocomplete": "list", "aria-controls": "wr-ac", "aria-expanded": "false" });
  const ac = h("ul", { class: "wr-ac", id: "wr-ac", role: "listbox", "aria-label": "Suggestions", hidden: "" });
  const head = h("div", { class: "wr-head" }), bar = h("div", { class: "wr-bar" }), vbar = h("div", { class: "wr-vbar" }), pane = h("div", { class: "wr-pane" });
  const edit = h("div", { class: "wr-edit" }, ta, ac), view = h("div", { class: "wr-view" }, vbar, pane);
  const body = h("div", { class: "wr-body" }, edit, view);
  const el = h("div", { class: "wr", "data-own": "", "data-sig": path, "data-key": "wr:" + path }, head, bar, body);
  const w = { path, key: LEFT + path + HERE + "." + ++pages, el, ta, txt: ta, ac, head, bar, vbar, paneEl: pane, edit, body, live: null, d: null, base: "", saved: "", saving: false, again: false, err: null, note: null,
    conflict: null, buildRes: null, building: false, pane: null, cmp: null, tab: "write", view: viewKept(), narrow: innerWidth < NARROW, menu: null, gen: 0, since: 0, retry: false, sent: new Set(), n: 0, looking: false, acOpen: null, ask: "", asked: false, sending: false, keepName: null };
  w.unload = e => { if (W === w && dirty(w)) { keep(w); e.preventDefault(); e.returnValue = ""; } };
  addEventListener("beforeunload", w.unload);
  // Out of sight (another app, another tab) or closed: a phone may end the page there without a word, so this doesn't wait for the pause in the typing.
  w.hide = e => { if (W !== w) return; if (e.type === "pagehide" && w.live) w.live.settle(); if (e.type === "pagehide" || document.visibilityState === "hidden") save(w); };
  document.addEventListener("visibilitychange", w.hide); addEventListener("pagehide", w.hide);
  ta.addEventListener("input", () => typed(w));
  ta.addEventListener("keydown", e => keys(w, e));
  ta.addEventListener("blur", () => acClose(w));
  ta.addEventListener("click", () => acClose(w));
  ta.addEventListener("scroll", () => acClose(w));
  w.sizeO = new ResizeObserver(() => { const n = el.clientWidth < NARROW; if (el.clientWidth && n !== w.narrow) { w.narrow = n; w.menu = null; paint(w); } });
  w.sizeO.observe(el);
  // on the document: opening the menu redraws its button, and with the focus gone from the page's own box a listener there never heard the key
  w.esc = e => { if (e.key === "Escape" && W === w && el.isConnected && w.menu && !e.defaultPrevented) { e.preventDefault(); shut(w); } };
  document.addEventListener("keydown", w.esc);
  w.pollT = setInterval(() => {
    if (W !== w || !el.isConnected) return;
    if (w.retry && !w.conflict) w.d ? save(w) : load(w); else if (document.visibilityState === "visible") w.d ? refresh(w) : w.gone && load(w);   // one that was gone when it was opened may be back
  }, POLL_MS);
  load(w);
  return w;
}

/** After an edit made here: save soon, suggest, redraw the controls. */
function typed(w) { if (w.inserting || W !== w) return; w.note = null; w.asked = false; later(w); acCheck(w); paint(w); }

// A file whose lines all end the Windows way is written in without the \r, and saved with it again.
const winEnds = t => /\r\n/.test(t) && !/(^|[^\r])\n/.test(t);
const inText = t => winEnds(t) ? t.replace(/\r\n/g, "\n") : t;
const outText = (w, t) => w.crlf ? t.replace(/\n/g, "\r\n") : t;
/** The live text of a Markdown document, or null when its files can't be read: the plain text field then stays, and a line says so. */
async function liveText(w, text) {
  try {
    const { liveMd } = await import("./livemd.js");
    if (W !== w) return null;
    const live = liveMd({ text, label: "Document text", onInput: () => typed(w), onKey: e => keys(w, e), onAway: () => acClose(w) }), ta = live.ta;
    for (const [k, v] of [["aria-autocomplete", "list"], ["aria-controls", "wr-ac"], ["aria-expanded", "false"]]) ta.setAttribute(k, v);
    ta.addEventListener("blur", () => acClose(w)); ta.addEventListener("click", () => acClose(w)); live.view.scrollDOM.addEventListener("scroll", () => acClose(w), { passive: true });
    return live;
  } catch (e) { w.note = "Couldn't load the page that shows the finished text, so this is the Markdown text. Reload the page to try again."; return null; }
}
/** Which of the two the person writes in: the finished text or the Markdown text. The words, the caret and what is unsaved go along. */
async function writeIn(w, plain) {
  const old = w.ta, text = old.value, at = [old.selectionStart, old.selectionEnd], had = w.el.contains(document.activeElement);
  if (!plain && !w.live) { w.live = await liveText(w, text); if (W !== w) return; }
  const next = !plain && w.live ? w.live.ta : w.txt; if (next === old) return paint(w);
  if (next !== w.txt) w.live.swap(text);
  else { next.value = text; if (text === w.saved) w.saved = next.value; }   // a text field changes the line ends of a file that mixes them: nobody typed that
  acClose(w); w.ta = next; old.hidden = true; next.hidden = false;
  if (w.live && !w.live.el.isConnected) w.edit.prepend(w.live.el);
  paint(w); next.setSelectionRange(...at);
  if (had) { next.focus({ preventScroll: true }); seeCaret(w); }
}

async function load(w) {
  w.retry = w.gone = false;
  const ks = asides(w.path);   // read before the file: the save sent as the page was left may land in between
  try {
    const got = file(w), code = MD.test(w.path) && !plainKept() ? import("./livemd.js").catch(() => null) : null;   // both at once: the text shows when the slower one is in
    const d = await got; await code;
    let k = null, at = null; const done = [];   // words put aside that never got into the file, one page's at a time; and which of that page's texts did get in
    for (const x of ks) {
      x.own ??= mark(outText(d, x.text));
      at = x.text === d.text ? x.own : await reached(w, d, x.n, mine(x, x.late).set(x.own, Infinity));
      if (W !== w) return;   // this page was left: the open one still has to meet that text
      if (at !== x.own && (at || !x.same)) k = x;
      if (!x.key.includes(HERE)) {   // another tab's, or the app was loaded again: what it had sent may still be on its way
        if (k) late(w).clear();   // and what this tab had sent isn't what those words go on from
        const sent = new Set(x.same ? x.sent : [...x.sent, x.own]);   // also those on its list: the app may have sent one more as it closed
        for (const l of [...x.late, ...[...sent].map(m => ({ base: x.base, from: x.was, mark: m, t: x.t }))]) late(w).add(l);
      }
      if (x.base !== d.base) landed(w, x.base, at);
      if (k) break;
      done.push(x);
    }
    if (W !== w) return;
    if (d.kind === "md" && !plainKept() && !w.live) {
      w.live = await liveText(w, d.text); if (W !== w) return;
      if (w.live) { const had = document.activeElement === w.txt; w.edit.prepend(w.live.el); w.ta = w.live.ta; w.txt.hidden = true; if (had) w.ta.focus(); }
    }
    if (w.ta === w.txt) w.ta.value = d.text;
    w.d = d; w.loadErr = null; holds(w, d, w.ta.value);
    for (const x of done) forget(x.key, x.text);   // only now: this page has put aside what it needs of them
    if (k) {
      const alone = at ? at === d.mark : k.base === d.base;   // the file is what that page sent, or what it started from when nothing it sent got in: nobody else changed it
      put(w, k.text); w.fresh = !!k.fresh; w.sent = new Set([...k.sent, k.own]);
      if (!alone) { w.conflict = { ...d }; w.base = k.base; w.n = k.n; }
      w.from = { key: k.key, text: k.text }; keep(w);
      if (alone) later(w);
    }
  } catch (e) {
    w.retry = passing(e); w.gone = e.status === 404; w.loadErr = w.gone ? GONE : "Couldn't open it: " + tr(e.message);
    if (w.gone) w.left = ks.filter(k => !k.same);
  }
  paint(w);
}

// Words that may not be in the file yet are put aside on this device, under a key of this page load's own: two tabs never share one. They stay
// there until the file holds them, and come back when the document opens here again. held: what the device had no room for, as long as the app stays open.
const HERE = "\n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), held = new Map(); let pages = 0;
const warn = e => { if ([...held.values()].some(k => k.ask)) { e.preventDefault(); e.returnValue = ""; } };
function keep(w) {
  const text = w.ta.value, own = mark(outText(w, text));
  if (dirty(w)) w.sent.add(own);   // another page may take them from here and save them
  const k = { text, own, was: mark(outText(w, w.saved)), sent: [...w.sent], late: lately(w), same: text === w.saved, base: w.base, n: w.n, fresh: w.fresh, t: Date.now() };
  held.delete(w.key);
  try { localStorage.setItem(w.key, JSON.stringify(k)); } catch (e) {
    const ask = dirty(w); if (!ask) forget(w.key);   // the words are in the file: the older ones on the device can go, and nothing is asked before the app closes
    held.set(w.key, { ...k, ask, from: ask && w.from }); if (ask) { addEventListener("beforeunload", warn); return; }
  }
  if (w.from) forget(w.from.key, w.from.text); w.from = null;   // the one it took its words from: only now, or a full device would have neither
}
/** What is put aside under a key, or null. */
const under = key => { try { const k = held.get(key) || JSON.parse(localStorage.getItem(key)); return k && { t: 0, ...k, sent: [].concat(k.sent || []), late: [].concat(k.late || []), key }; } catch (e) { return null; } };
/** A newer page of this app has its words, and the device had no room for that one. */
const passed = k => [...held.values()].some(j => j.from?.key === k.key && j.from.text === k.text);
/** text: only while that is what stands there. A page that is still open may have put more aside since it was read. */
function forget(key, text) {
  const k = under(key); if (text != null && k?.text !== text) return;
  held.delete(key); try { localStorage.removeItem(key); } catch (e) {}
  if (k?.from) forget(k.from.key, k.from.text);
}
/** Also the words that are in the file, while a save without an answer could still take them out again. */
function aside(w) { if (dirty(w) || due(w)) keep(w); else forget(w.key); }
/** What any page put aside for this document: this tab's own first, which the person has just seen, then the oldest. */
function asides(path) {
  const keys = new Set(held.keys());
  try { for (const key of Object.keys(localStorage)) keys.add(key); } catch (e) {}
  return [...keys].filter(key => key === LEFT + path || key.startsWith(LEFT + path + "\n")).map(under).filter(k => typeof k?.text === "string" && !passed(k)).sort((a, b) => b.key.includes(HERE) - a.key.includes(HERE) || a.t - b.t);
}

/** Typed here and not known to be in the file. A text that was sent without an answer counts too, also when it was changed back since: the file may hold it. */
const dirty = w => !!w.d && (w.ta.value !== w.saved || w.sent.size > 0);
function later(w) { const now = Date.now(); w.since ||= now; clearTimeout(w.saveT); w.saveT = setTimeout(() => save(w), Math.max(0, Math.min(SAVE_MS, w.since + LONGEST_MS - now))); }
const GONE = "There's no such document, or it was moved.";
/** It may work in a moment: no answer, the Hive is busy or hit a problem. The poll tries again. */
const passing = e => !!e.unreached || e.status === 408 || e.status === 429 || e.status >= 500;
/** A text's mark, to know the text again without keeping it: its length as the versions give it, and a sum without the \r, because an older version is read without them (size: how long it was). */
const mark = (s, size) => { let x = 2166136261, n = 0; for (const c of s) { if (c !== "\r") x = Math.imul(x ^ c.codePointAt(0), 16777619); n++; } return (size ?? n) + "." + (x >>> 0); };

/** The saves of a document that have no answer, also those of a page that was left. One may still get in, for as long as the file is what it was sent for. After LATE_MS
 *  no network holds it any more; that counts from a page's last look at the file (w.seen), for one may have got in at any time since. in: this one did, so it can't again. */
const LATE = new Map(), late = w => LATE.get(w.path) || LATE.set(w.path, new Set()).get(w.path);
const lately = w => [...late(w)].filter(l => w.seen - l.t < LATE_MS);
/** Those that fit on the file as this page knows it, and on one another: two words deleted one after the other and typed again can both be taken out. */
function onto(w, l = lately(w)) {
  const open = l.filter(l => !l.in), fit = open.filter(l => l.base === w.base);
  for (const f of fit) fit.push(...open.filter(l => l.from === f.mark && !fit.includes(l)));
  return fit;
}
/** One may still get in. Also one that doesn't fit now: the file goes back to an earlier text when a word is typed again. */
const due = w => lately(w).some(l => !l.in);
const alike = (w, base, m) => [...late(w)].filter(l => l.base === base && l.mark === m);
/** The file turned out to hold this text, so a save of it got in, and those it fits on: of each the last one, if none is known to have. The same words later are somebody's own. */
function landed(w, base, m) {
  const fit = onto({ base }, [...late(w)]);
  for (let l = fit.find(l => l.mark === m); l; l = l.base !== base && fit.find(b => b.mark === l.from)) { const a = alike(w, l.base, l.mark); if (!a.some(l => l.in)) a.at(-1).in = "seen"; }
}
/** A save has its answer. One that got in stays on the list while another of the same text is on its way, or landed() would take that one for it. */
function answered(w, out, got) {
  if (!late(w).delete(out)) return;
  const l = alike(w, out.base, out.mark);
  if (!got) { if (out.in) landed(w, out.base, out.mark); return; }
  for (const o of l) if (o.in === "seen") o.in = "";
  if (l.some(o => !o.in)) { out.in = "yes"; late(w).add(out); }
}
/** The marks of what a page sent and nobody confirmed: its own saves, and the late ones that fit on the file as it knows it, each with the time until when it can have got in. */
function mine(w, l) {
  const by = new Map(); for (const x of onto(w, l)) by.set(x.mark, Math.max(by.get(x.mark) || 0, x.t + LATE_MS + CLOCK_MS));
  for (const m of w.sent) by.set(m, Infinity);
  return by;
}

/** Read from the Hive, for at most ANSWER_MS. An answer that breaks off counts as none. */
const read = u => jget(u, { signal: AbortSignal.timeout?.(ANSWER_MS) }).catch(e => { throw e.status || e.unreached ? e : Object.assign(Error(said(408)), { unreached: true }); });
let behind = 0;   // how far this device's clock is behind the Hive's, as far as the versions tell: the newest one can't be from later than now
/** The document as the Hive has it now. */
async function file(w) {
  const at = Date.now(), d = await read("/api/write/open?path=" + enc(w.path));
  behind = Math.max(behind, d.versions?.at(-1)?.t * 1000 - at || 0);
  return { ...d, text: inText(d.text), crlf: winEnds(d.text), mark: mark(d.text), at };
}
/** Which of these texts (their marks, each with its time) the file holds, or held at some time since its version n: the last one's mark, or null. Every save keeps a
 *  version, so this tells a save that got in without its answer from one that never did. Only what "you" saved counts, and only in time: someone may
 *  put an older text back, and the same words the next day are typed on another device. */
async function reached(w, d, n, marks) {
  const sizes = new Set([...marks.keys()].map(m => parseInt(m))), [now, ...older] = [...d.versions || []].reverse();   // the newest is the file itself
  const has = (m, v) => marks.has(m) && !(v.t * 1000 - behind > marks.get(m));
  if (now?.who === "you" && has(d.mark, now)) return d.mark;
  for (const v of older) {
    if (!(v.n >= n)) break;
    if (v.who !== "you" || !sizes.has(v.size)) continue;
    try { const m = mark((await read(`/api/write/version?path=${enc(w.path)}&n=${v.n}`)).text, v.size); if (has(m, v)) return m; }
    catch (e) { if (passing(e) && e.status !== 500) throw e; }   // one that can't be read counts as somebody else's
  }
  return null;
}
/** The file holds this text. What was put aside for it can go; what was typed since goes on from here. */
function holds(w, d, text = d.text) {
  w.saved = text; w.base = d.base; w.crlf = d.crlf; w.n = (w.d.versions || []).at(-1)?.n;
  w.sent.clear(); w.conflict = null; w.err = null; w.retry = false; w.seen = Math.max(w.seen || 0, d.at);
  const k = W !== w && under(w.key);   // a page that was left has put its words aside, and another one may have taken them since
  if (!dirty(w) && !due(w)) { forget(w.key); w.from = null; } else if (W === w || k && !passed(k)) keep(w);
}
/** The file isn't the one this page started from; got: the last text of this page's that reached it. True when nobody else changed it, so what was typed since can go in. */
function meet(w, d, got) {
  const now = w.ta.value;
  if (got) {
    if (d.mark === got && d.text !== now && !w.sent.has(got)) w.fresh = true;   // should a late save turn out to be the same words typed on another device, a version keeps them
    if (!w.conflict && (W === w || W?.path !== w.path)) landed(w, w.base, got);   // a page that was left leaves this to the open one, which still has to meet that text
    w.sent.add(got);
  }
  if (d.text === now || d.mark === got) { holds(w, d); return true; }
  if (W !== w) return false;
  if (got ? got === mark(outText(w, now)) : now === w.saved && !w.sent.size) { put(w, d.text); holds(w, d, w.ta.value); w.note = "The file changed outside the editor, so this shows the new text. The old one is under Versions."; }
  else { w.conflict = { ...d }; w.err = null; w.retry = false; }   // w.base stays the old one: words put aside now mustn't pass for typed on this file
  return false;
}

const going = new Map();   // a document's save that has no answer yet, also when its page was left
/** Save the text now; resolves when it is on disk (or refused). */
async function save(w) {
  clearTimeout(w.saveT); w.since = 0;
  if (!w.d) return;
  if (W === w) aside(w);   // first of all: a page that dies during a save mustn't take the words along
  if (w.conflict) return;
  if (w.saving) { w.again = true; return w.saving; }
  if (!dirty(w)) { w.retry = false; return; }   // else the poll would go on trying, and never look at the file
  w.gen++;
  const before = going.get(w.path), run = (async () => {
    // The words are back to what the file holds, and a page that was left still sends others: those first. They fit on this same file, so they would get in last.
    let busy = !!before; before?.then(() => busy = false);
    while (busy && w.ta.value === w.saved) await Promise.race([before, new Promise(r => setTimeout(r, SAVE_MS))]);
    const text = w.ta.value, out = { base: w.base, from: mark(outText(w, w.saved)), mark: mark(outText(w, text)), t: Date.now() }; w.sent.add(out.mark);
    for (const l of onto(w)) if (out.t - l.t > LATE_MS && w.sent.has(l.mark)) late(w).delete(l);   // w.sent holds those: hours without a connection mustn't pile them up
    late(w).add(out);
    try {
      const r = await post("/api/write", { do: "save", path: w.path, text: outText(w, text), base: out.base, ...(w.fresh ? { fresh: true } : {}) }, { signal: AbortSignal.timeout?.(ANSWER_MS), keepalive: !w.retry });
      if (!r.base) throw Object.assign(Error("can't reach the server"), { unreached: true });   // the answer broke off
      const now = W !== w && W?.path === w.path ? W : null;   // this page was left, and the document is open again
      if (going.get(w.path) === run && (!now || now.base === r.base && !now.saving)) answered(w, out, true);   // else that page is still being read, or a later save may have got in before this one: the open page meets this text at its next look
      if (r.versions) w.d.versions = r.versions;
      w.fresh = w.gone = false;
      holds(w, { base: r.base, crlf: w.crlf, at: out.t }, text);
    } catch (e) {
      if (!passing(e)) answered(w, out, false);   // it was refused
      try {
        if (e.status !== 409) throw e;
        const d = await file(w), got = await reached(w, d, w.n, mine(w));
        w.gone = false; w.d.versions = d.versions;
        if (d.base === w.base) w.retry = dirty(w);   // it was changed and changed back
        else if (meet(w, d, got)) w.again = dirty(w);
      } catch (e) { if (dirty(w)) { w.gone = e.status === 404; w.err = w.gone ? GONE : "Couldn't save: " + tr(e.message); w.retry = passing(e); } }   // else the file got these words from a page that was left
    }
  })();
  w.saving = run; going.set(w.path, run); paint(w);
  await run;
  if (going.get(w.path) === run) going.delete(w.path);
  w.saving = false; w.gen++;
  if (W === w) paint(w);
  if (w.again) { w.again = false; const k = under(w.key); if (W === w || k && !passed(k)) return save(w); }   // a page that was left stops once another one has taken its words over
}

/** The poll: the file as it is on disk. A change made outside (an agent, another tab) comes in when nothing is typed here; else the clash shows. */
async function refresh(w) {
  if (!w.d || w.saving || w.building || w.looking) return;
  const g = w.gen;
  let d, got = null;
  w.looking = true;
  try { d = await file(w); if (d.base !== (w.conflict || w).base) got = await reached(w, d, w.n, mine(w)); }
  catch (e) {   // no answer: the next one looks again. A document that is gone isn't "Saved"; but an answer that comes after a later save says nothing any more
    if (e.status === 404 && W === w && g === w.gen) { w.gone = true; if (!w.err) { w.err = GONE; paint(w); } }
    return;
  } finally { w.looking = false; }
  if (W !== w || g !== w.gen || w.saving) return;
  w.d.versions = d.versions; w.d.built = d.built; w.seen = d.at;
  if (w.gone) { w.gone = false; w.err = null; if (dirty(w)) later(w); }   // it's back
  if (!dirty(w)) aside(w);   // no save can get in any more: the text needn't stay on the device
  if (d.base !== (w.conflict || w).base && meet(w, d, got)) save(w);   // a clash that waits for the person shows the newest text too
  paint(w);
}
/** Replace the editor's text, keeping the caret where it was as far as the text allows. */
function put(w, text) {
  if (w.live && w.ta === w.live.ta) return w.live.swap(text);   // it changes only what differs, and its own place holds
  const ta = w.ta, a = ta.selectionStart, b = ta.selectionEnd, top = ta.scrollTop;
  ta.value = text;
  if (document.activeElement === ta) ta.setSelectionRange(Math.min(a, text.length), Math.min(b, text.length));
  ta.scrollTop = top;
}

function keys(w, e) {
  if (w.acOpen && acKeys(w, e)) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(w); }
  else if (mod && e.key === "Enter") { e.preventDefault(); build(w); }
  else if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.isComposing && kindOf(w) === "md" && w.ta === w.txt && nextItem(w)) e.preventDefault();
}
/** Enter in a Markdown list starts the next item, with the next number; on an empty item it ends the list. As in the message box
 *  (composer.js listEnter), but undo still works and an item can be split in the middle. */
function nextItem(w) {
  const ta = w.ta, v = ta.value, at = ta.selectionStart;
  if (at !== ta.selectionEnd) return false;
  const start = v.lastIndexOf("\n", at - 1) + 1, m = ITEM.exec(v.slice(start, at));
  if (!m) return false;
  const [, ind, bul, num, sep, rest] = m, box = /^\[[ xX]\](?:\s+|$)/.exec(rest), said = box ? rest.slice(box[0].length) : rest;
  if (said.trim()) return document.execCommand("insertText", false, "\n" + ind + (bul || (+num + 1) + sep) + " " + (box ? "[ ] " : ""));
  if (v[at] && v[at] !== "\n") return false;
  ta.setSelectionRange(start, at);
  return document.execCommand("delete");
}

async function build(w) {
  if (!w.d || w.building) return;
  await saved(w); if (!w.isSaved) return;   // or the PDF would be an older text's
  w.building = true; w.menu = null; showPane(w, "pdf");
  try {
    const r = await post("/api/write", { do: "build", path: w.path });
    w.buildRes = r;
    if (r.built) w.d.built = r.built;
    else if (!r.ok && w.d.built) w.d.built = { ...w.d.built, fresh: false };   // the PDF shown is now the last one that built, not this text's
  } catch (e) { w.buildRes = { ok: false, errors: [{ line: null, text: e.message }] }; }
  w.building = false;
  if (W === w) paint(w);
}

function goLine(w, n) {
  const ta = w.ta, ls = ta.value.split("\n"), at = ls.slice(0, Math.max(0, n - 1)).reduce((s, l) => s + l.length + 1, 0);
  w.tab = "write"; if (w.view === "read") w.view = "both"; if (w.narrow && kindOf(w) === "md") w.pane = null; paint(w);
  ta.focus(); ta.setSelectionRange(at, at + (ls[n - 1] || "").length);
  seeCaret(w);
}
/** Bring the caret into sight, a third of the way down. */
function seeCaret(w) {
  if (w.ta !== w.txt) return w.live.show(w.ta.selectionStart);
  w.ta.scrollTop = Math.max(0, caretAt(w, w.ta.selectionStart).top - w.ta.clientHeight / 3);
}

// ---- drawing ----
const kindOf = w => w.d ? w.d.kind : /\.tex$/.test(w.path) ? "tex" : "md";
const mainPane = w => kindOf(w) === "md" ? null : "pdf";   // what stands beside the text by itself; the versions, a comparison and a Markdown's PDF open there too
/** Which sides show: "write", "both" or "read". Something opened beside the text always shows, over it on a phone. */
function showing(w) {
  if (kindOf(w) === "md") return !w.pane ? "write" : w.narrow ? "read" : "both";
  const over = w.pane && w.pane !== mainPane(w);
  return w.narrow ? (w.tab === "view" ? "read" : "write") : over && w.view === "write" ? "both" : w.view;
}
function setView(w, v) {
  if (w.narrow) w.tab = v === "read" ? "view" : "write";
  else { w.view = v; try { localStorage.setItem(VIEW, v); } catch (e) {} }
  w.pane = null; w.cmp = null; paint(w);
}
function showPane(w, pane) {
  w.pane = pane; w.cmp = null; w.tab = "view";
  if (pane === mainPane(w) && w.view === "write") w.view = "both";   // for now only: the kept choice stays
  paint(w);
}
function shut(w) { w.menu = null; paint(w); }
/** The document is gone, so the words put aside for it can't be saved any more: they are shown, to be taken along. */
const leftOver = w => h("div", { class: "wr-left" }, h("p", null, "The last text typed here wasn't saved. It's still on this device:"),
  w.left.map(k => h("div", { class: "wr-left-b" }, h("pre", { translate: "no", tabindex: "0" }, document.createTextNode(k.text)), button("Copy text", (e, b) => copyPress(b, k.text), { size: "s", icon: "copy" }))));
/** After an error that may pass by itself: the poll goes on trying. */
const STOP = { ja: "。", hi: "। " };   // as these languages end a sentence
const trying = (w, s) => w.retry ? [/[.!?]$/.test(s) ? " " : STOP[document.documentElement?.lang] || ". ", h("span", null, "It keeps trying.")] : null;
function paint(w) {
  if (W !== w) return;
  const d = w.d, kind = kindOf(w), name = w.path.split("/").pop(), from = fromOf(w.path);
  w.pane ||= mainPane(w);
  const show = showing(w), p = w.pane;
  w.el.dataset.show = show; w.el.dataset.kind = kind;
  const st = !d ? null : w.err ? ["bad", "Not saved"] : w.conflict ? ["warn", "Changed in two places"] : w.saving ? ["quiet", "Saving…"] : dirty(w) ? ["quiet", "Edited"] : ["good", "Saved"];
  mount(w.head, h("div", { class: "wr-h" },
    h("a", { class: "wr-back", href: from ? threadHref(from) : href("docs") }, from ? "‹ Back to the chat" : "‹ Documents"),
    h("div", { class: "wr-title" }, h("h1", { class: "wr-name", title: "~/" + w.path }, name),
      st ? h("span", { class: "wr-st", "data-tone": st[0], role: "status" }, st[1]) : null),
    d ? h("div", { class: "wr-acts" },
      kind === "md" ? null : seg([["write", "Write"], w.narrow ? null : ["both", "Both"], ["read", "PDF"]].filter(Boolean), show, v => setView(w, v), { label: "Show" }),
      askButton(w), moreButton(w)) : null));
  mount(w.bar, h("div", { class: "wr-notes" },
    w.loadErr ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.loadErr, trying(w, w.loadErr)) : null,
    w.loadErr && w.left?.length ? leftOver(w) : null,
    w.err ? h("div", { class: "fmsg wr-bad", "data-tone": "bad", role: "alert" }, h("span", null, w.err, trying(w, w.err)), button("Try again", () => { if (dirty(w) && !w.conflict) { w.err = null; save(w); } else refresh(w); paint(w); }, { size: "s" })) : null,
    w.conflict ? h("div", { class: "fmsg wr-clash", "data-tone": "warn", role: "alert" },
      h("span", null, "The file changed outside the editor while you were typing here."),
      h("span", { class: "wr-clash-b" },
        button("Compare", () => showPane(w, "theirs"), { kind: "quiet", size: "s" }),
        button("Take theirs", () => { const c = w.conflict; put(w, c.text); w.fresh = false; holds(w, c, w.ta.value); if (w.gone) w.err = GONE; if (w.pane === "theirs") w.pane = null; paint(w); }, { size: "s" }),
        button("Keep mine", () => { holds(w, w.conflict); if (w.gone) w.err = GONE; w.fresh = true; if (w.pane === "theirs") w.pane = null; save(w); paint(w); }, { size: "s", kind: "primary" }))) : null,
    w.askErr && w.menu !== "ask" ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.askErr) : null,
    w.asked && d ? h("p", { class: "fmsg", role: "status" }, "Sent. An agent edits this file and its change shows up here. ", h("a", { href: threadHref(askThread(w)) }, "Open the conversation")) : null,
    w.note ? h("p", { class: "fmsg", role: "status" }, w.note) : null));
  w.ta.hidden = !d;
  if (!d) { mount(w.vbar, h("span")); mount(w.paneEl, w.loadErr ? h("span") : h("p", { class: "muted" }, "Reading…")); return; }
  mount(w.vbar, p ? paneHead(w) : h("span"));
  mount(w.paneEl, p === "pdf" ? pdfPane(w) : p === "versions" ? versionsPane(w) : p === "compare" ? comparePane(w) : p === "theirs" ? theirsPane(w) : h("span"));
}

/** The line over what shows beside the text: its name, what can be done with it, and the way back to the text alone. */
function paneHead(w) {
  const p = w.pane, b = w.d.built;
  return h("div", { class: "wr-ph" }, h("h2", { class: "wr-ph-t" }, p === "pdf" ? "PDF" : p === "theirs" ? "Compare" : "Versions"),
    p === "pdf" && b && b.pages ? pdfLink(w.path, b.t) : null,
    p === "pdf" ? button(w.building ? "Building…" : "Build PDF", () => build(w), { size: "s", busy: w.building, title: `Build the PDF (${MOD}Enter)`, cls: "wr-build" }) : null,
    p !== mainPane(w) ? button("Close", () => { w.pane = null; w.cmp = null; w.tab = "write"; paint(w); }, { kind: "icon", size: "s", icon: "close", cls: "wr-ph-x" }) : null);
}

/** Everything used now and then, behind one button: the PDF, the versions, where the file is. */
function moreButton(w) {
  const open = w.menu === "more", b = w.d.built, n = (w.d.versions || []).length;
  const item = (label, onclick, right) => h("button", { type: "button", class: "menu-i", role: "menuitem", onclick: () => { w.menu = null; onclick(); } }, label, right ? h("span", { class: "menu-i-r" }, right) : null);
  return h("span", { class: "wr-more pop" },
    h("button", { type: "button", class: "btn", "data-kind": "icon", "aria-haspopup": "menu", "aria-expanded": String(open), "aria-label": "More", title: "More", onclick: () => { w.menu = open ? null : "more"; paint(w); } }, icon("more")),
    open ? [scrim(() => shut(w)), h("div", { class: "menu", role: "menu", "data-side": "bottom-end", "data-w": "wide", "aria-label": "More" },
      item("Build PDF", () => build(w), w.narrow ? null : MOD + "Enter"),
      b && b.pages ? h("a", { class: "menu-i", role: "menuitem", href: pdfHref(w.path, b.t), target: "_blank", rel: "noopener", onclick: () => setTimeout(() => shut(w)) }, "Open PDF") : null,
      item("Versions", () => showPane(w, "versions"), n ? String(n) : null),
      kindOf(w) === "md" ? item(w.ta === w.txt ? "Show the finished text" : "Show the Markdown text", () => {
        const plain = w.ta !== w.txt; try { if (plain) localStorage.setItem(PLAIN, "1"); else localStorage.removeItem(PLAIN); } catch (e) {}
        writeIn(w, plain); }) : null,
      item("Download", () => download(w)),
      h("div", { class: "menu-sep" }),
      h("a", { class: "menu-i", role: "menuitem", href: threadHref(askThread(w)) }, "Open the conversation"),
      fromOf(w.path) ? h("button", { type: "button", class: "menu-i wr-ask-own", role: "menuitem", onclick: () => { dropFrom(w.path); shut(w); } }, "Ask in its own conversation instead") : null,
      h("div", { class: "menu-h wr-path", translate: "no" }, "~/" + w.path))] : null);
}

/** The document's own file, with the words typed a moment ago that aren't saved yet. */
function download(w) {
  const a = h("a", { href: URL.createObjectURL(new Blob([w.ta.value], { type: "text/plain;charset=utf-8" })), download: w.path.split("/").pop() });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); shut(w);
}

const pdfHref = (path, t) => "/api/write/pdf?path=" + enc(path) + "&t=" + t;
function pdfLink(path, t) {
  const a = button("Open PDF", null, { kind: "quiet", size: "s", href: pdfHref(path, t), title: "The last built PDF, in a new tab" });
  a.target = "_blank"; a.rel = "noopener"; return a;
}
function pdfPane(w) {
  const d = w.d, b = d.built, r = w.buildRes;
  const errs = r && !r.ok ? r.errors || [] : [];
  return h("div", { class: "wr-pdf" },
    w.building ? h("p", { class: "muted", role: "status" }, "Building the PDF…") : null,
    errs.length ? h("div", { class: "fmsg wr-errs", "data-tone": "bad", role: "alert" },
      h("b", null, "The build stopped:"),
      h("ul", null, errs.map((e, i) => h("li", { "data-key": "e" + i },
        e.line ? h("button", { type: "button", class: "wr-line", onclick: () => goLine(w, e.line), title: "Go to this line" }, "Line " + e.line) : null, e.line ? " " : null, e.text)))) : null,
    r && !r.ok && !errs.length ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, "The build stopped without saying why.") : null,
    r && !r.ok && r.log ? h("details", { class: "wr-log" }, h("summary", null, "The build's last lines"), h("pre", null, r.log)) : null,
    b && b.pages ? [
      !b.fresh && !w.building ? h("p", { class: "meta wr-old" }, errs.length ? "The last PDF that built, " + ago(b.t * 1000) + ", from an older text." : "Built " + ago(b.t * 1000) + " from an older text. Build PDF makes it again.") : h("p", { class: "meta" }, plural(b.pages, "page") + ", built " + ago(b.t * 1000)),
      h("div", { class: "wr-pages" }, Array.from({ length: b.pages }, (_, i) => h("img", { "data-key": "p" + (i + 1) + "@" + b.t, class: "wr-page", loading: "lazy", alt: "Page " + (i + 1),
        src: `/api/write/page?path=${enc(w.path)}&p=${i + 1}&t=${b.t}` })))]
      : !w.building && !errs.length ? h("p", { class: "muted" }, `No PDF yet. Build PDF (${MOD}Enter) makes one from this text.`) : null);
}

function versionsPane(w) {
  const vs = [...(w.d.versions || [])].reverse();
  if (!vs.length) return h("p", { class: "muted" }, "No versions yet. Every save keeps one.");
  return h("ul", { class: "wr-vers" }, vs.map((v, i) => h("li", { "data-key": "v" + v.n },
    h("button", { type: "button", class: "wr-ver", onclick: () => openCompare(w, v.n) },
      h("b", null, v.name || (i === 0 ? "Now" : "Version " + v.n)), h("span", { class: "muted" }, who(v.who) + " · " + ago(v.t * 1000)), h("span", { class: "meta" }, sizeWord(v.size))))));
}
const who = x => x === "you" ? "You" : x === "on disk" ? "Changed outside the editor" : x || "Saved";
const sizeWord = n => n >= 1024 ? Math.round(n / 1024) + " KB" : n + " characters";

async function openCompare(w, n) {
  await save(w);
  w.cmp = { a: n, lines: null, err: null }; w.keepName = null; w.pane = "compare"; paint(w);
  try { const r = await jget(`/api/write/compare?path=${enc(w.path)}&a=${n}`); if (w.cmp && w.cmp.a === n) w.cmp.lines = r.lines; }
  catch (e) { if (w.cmp) w.cmp.err = "Couldn't compare: " + tr(e.message); }
  paint(w);
}
function comparePane(w) {
  const c = w.cmp; if (!c) return h("span");
  const v = (w.d.versions || []).find(x => x.n === c.a) || { n: c.a };
  const same = c.lines && !c.lines.some(l => l.op === "add" || l.op === "del");
  return h("div", { class: "wr-cmp" },
    h("div", { class: "wr-cmp-h" },
      button("‹ Versions", () => { w.pane = "versions"; w.cmp = null; paint(w); }, { kind: "quiet", size: "s" }),
      h("b", null, (v.name ? v.name + " (version " + v.n + ")" : "Version " + v.n) + ", against now"),
      h("span", { class: "wr-cmp-b" },
        same ? null : button("Restore", () => restore(w, c.a), { size: "s", title: "Put this version's text back; the text now stays under Versions" }),
        w.keepName == null ? button(v.name ? "Rename" : "Keep this version", () => { w.keepName = v.name || ""; paint(w); requestAnimationFrame(() => w.paneEl.querySelector(".wr-keep input")?.focus()); }, { size: "s", kind: "quiet" }) : null)),
    w.keepName != null ? h("form", { class: "wr-keep", onsubmit: e => { e.preventDefault(); keepAs(w, c.a, e.target.querySelector("input").value); } },
      h("input", { class: "input", type: "text", maxlength: "80", placeholder: "A name, like Sent to the journal", "aria-label": "Name for this version", value: w.keepName, "data-key": "kn" }),
      button("Keep", null, { type: "submit", size: "s", kind: "primary" }), button("Cancel", () => { w.keepName = null; paint(w); }, { size: "s", kind: "quiet" })) : null,
    c.err ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, c.err) : null,
    !c.lines ? c.err ? null : h("p", { class: "muted", role: "status" }, "Comparing…")
      : same ? h("p", { class: "muted" }, "Same text as now.") : diffView(c.lines));
}
async function restore(w, n) {
  const c = w.cmp;
  try {
    const r = await read(`/api/write/version?path=${enc(w.path)}&n=${n}`);
    await saved(w); if (W !== w) return;   // the text now has to be a version before another one takes its place
    if (!w.isSaved) c.err = "Not restored: the document isn't saved yet";
    else {
      put(w, inText(r.text)); w.fresh = true; w.note = "Version " + n + " is back. The text before it is under Versions."; w.pane = null; w.cmp = null;
      await save(w);
    }
  } catch (e) { c.err = "Couldn't restore: " + tr(e.message); }
  paint(w);
}
async function keepAs(w, n, name) {
  try { const r = await post("/api/write", { do: "keep", path: w.path, n, name }); if (r.versions) w.d.versions = r.versions; w.keepName = null; }
  catch (e) { if (w.cmp) w.cmp.err = "Couldn't name it: " + tr(e.message); }
  paint(w);
}

function theirsPane(w) {
  const c = w.conflict;
  if (!c) return h("p", { class: "muted" }, "Nothing to compare: the clash is settled.");
  return h("div", { class: "wr-cmp" }, h("div", { class: "wr-cmp-h" }, h("b", null, "The file on disk, against your text"),
    h("span", { class: "meta" }, "Red is only on disk, green only here.")), diffView(lineDiff(c.text, w.ta.value)));
}
const diffView = lines => h("div", { class: "wr-diff", role: "table", "aria-label": "Changes" }, lines.map((l, i) => h("div", { class: "wr-dl", "data-op": l.op, role: "row", "data-key": "l" + i },
  h("span", { class: "wr-dm", "aria-label": l.op === "add" ? "added" : l.op === "del" ? "removed" : null }, l.op === "add" ? "+" : l.op === "del" ? "−" : ""),
  h("span", { class: "wr-dt" }, l.op === "skip" ? l.text.split(" ")[0] + " lines the same" : l.text || " "))));

/** Line changes from a to b, as writing.py changes() gives them: a plain LCS, with long same runs folded. Big texts fall back to whole blocks. */
export function lineDiff(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  let s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const xm = x.slice(s, x.length - e), ym = y.slice(s, y.length - e), mid = [];
  if (xm.length * ym.length > 4e6) { xm.forEach(t => mid.push({ op: "del", text: t })); ym.forEach(t => mid.push({ op: "add", text: t })); }
  else {
    const n = xm.length, m = ym.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = xm[i] === ym[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) { if (xm[i] === ym[j]) { mid.push({ op: "same", text: xm[i] }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) mid.push({ op: "del", text: xm[i++] }); else mid.push({ op: "add", text: ym[j++] }); }
    while (i < n) mid.push({ op: "del", text: xm[i++] }); while (j < m) mid.push({ op: "add", text: ym[j++] });
  }
  const all = x.slice(0, s).map(t => ({ op: "same", text: t })).concat(mid, x.slice(x.length - e).map(t => ({ op: "same", text: t }))), out = [];
  for (let k = 0; k < all.length;) {
    if (all[k].op !== "same") { out.push(all[k++]); continue; }
    let r = k; while (r < all.length && all[r].op === "same") r++;
    const run = all.slice(k, r);
    if (run.length > 6) out.push(...run.slice(0, 3), { op: "skip", text: run.length - 6 + " lines" }, ...run.slice(-3)); else out.push(...run);
    k = r;
  }
  return out;
}

// A document started from a chat's + menu (composer.js newDoc) remembers that chat: its Send goes back there, with or without a note.
function fromOf(path) { try { return JSON.parse(localStorage.getItem(DOC_FROM) || "{}")[path] || null; } catch (e) { return null; } }
// The tie is kept, so a second draft goes to the same chat as the first, and shown: the label names the chat, and "Ask in its own
// conversation instead" lets it go (review of 12-13, finding 4). composer.js newDoc keeps the 50 newest.
function dropFrom(path) { try { const all = JSON.parse(localStorage.getItem(DOC_FROM) || "{}"); delete all[path]; localStorage.setItem(DOC_FROM, JSON.stringify(all)); } catch (e) {} }
// Send goes only with the text on disk: save() never throws (a clash or an error is kept on w and shown), and a save already on its way
// is waited for, then the one typed after it. w.isSaved: nothing left unsaved, no clash, no error (review of 12-13, finding 3).
async function saved(w) {
  for (let i = 0; i < 3; i++) {
    await save(w);
    while (w.saving) await w.saving;
    if (w.err || w.conflict || !dirty(w)) break;
  }
  w.isSaved = !w.err && !w.conflict && !dirty(w);
}
function askThread(w) { return fromOf(w.path) || w.d.thread; }   // an empty Send's words go to the agent as the person's, in English (template literal, like tutor.js's)
/** The one main button: the document goes to the chat it was started in, or to its own conversation. */
function askButton(w) {
  const th = askThread(w), from = !!fromOf(w.path), label = from ? "Send to the chat" : "Ask the Hive";
  // With root's signed box on, the ask is written there, in the file's conversation, so it counts as the person's word; the dash attaches
  // the file's path under it once it posts (aff3f 1201122454c8: "a path is context, not an instruction"; dash.py focus attach, kind "file").
  if (boxOrigin() && boxTakes(th)) return button(w.sending ? "Saving…" : label, () => askBox(w), { kind: "primary", busy: w.sending, cls: "wr-ask-box", title: from ? threadTitle(th) : null });
  const open = w.menu === "ask";
  return h("span", { class: "wr-ask pop" },
    h("button", { type: "button", class: "btn wr-ask-b", "data-kind": "primary", "aria-haspopup": "dialog", "aria-expanded": String(open), onclick: () => {
      w.menu = open ? null : "ask"; w.asked = false; paint(w); if (!open) w.head.querySelector(".wr-ask-in")?.focus(); } }, label),
    open ? [scrim(() => shut(w)), h("form", { class: "menu wr-askf", role: "dialog", "aria-label": label, "data-side": "bottom-end", onsubmit: e => { e.preventDefault(); ask(w); } },
      h("label", { class: "wr-ask-l", for: "wr-ask-in" }, from ? ["Send to the chat", ": ", threadTitle(th)] : "Ask the Hive"),
      h("textarea", { class: "input wr-ask-in", id: "wr-ask-in", rows: "3", placeholder: from ? "Add a note, or just send it" : "Write the conclusion from my notes, fix the build…", "data-key": "ask", value: w.ask,
        oninput: e => { w.ask = e.target.value; }, onkeydown: e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ask(w); } } }),
      w.askErr ? h("p", { class: "fmsg", "data-tone": "bad", role: "alert" }, w.askErr) : null,
      h("div", { class: "wr-ask-row" }, button(w.sending ? "Sending…" : "Send", null, { type: "submit", kind: "primary", size: "s", busy: w.sending })))] : null);
}
async function askBox(w) {
  if (w.sending) return;
  w.sending = true; w.askErr = null; paint(w);
  try { await saved(w); } catch (e) { w.askErr = "Couldn't save: " + tr(e.message); w.sending = false; paint(w); return; }
  w.sending = false;
  if (!w.isSaved) { w.askErr = "Not sent: the document isn't saved yet"; paint(w); return; }
  const f = "~/" + w.path;
  aimReply(askThread(w), null, { who: "File editor", where: f, text: f, kind: "file" }, true);
  go("comms", askThread(w));
}
async function ask(w) {
  const from = fromOf(w.path), q = w.ask.trim() || (from ? `Here's my document.` : ""); if (!q || w.sending) return;
  w.sending = true; w.askErr = null; paint(w);
  try {
    await saved(w);
    if (!w.isSaved) { w.askErr = "Not sent: the document isn't saved yet"; w.sending = false; paint(w); return; }
    await post("/api/post", { text: q + "\n\n" + (from ? "(~/" + w.path + ", written in the dash editor. If you change it, edit the file in place; the editor keeps every version.)"
      : "(About ~/" + w.path + ", open in the dash editor. Edit the file in place; the editor picks up the change and keeps every version.)"), thread: askThread(w) });
    w.ask = ""; w.asked = true; w.menu = null;
  } catch (e) { w.askErr = "Couldn't send: " + tr(e.message); }
  w.sending = false;
  if (from && w.asked) { go("comms", from); return; }
  paint(w);
}

// ---- autocomplete: LaTeX commands, environments, the document's own labels and commands ----
// "|" marks where the caret goes.
// template literals, not quoted strings: they are LaTeX, never shown as words (test/lang_left.mjs reads only double-quoted strings)
const CMDS = `section{|} subsection{|} subsubsection{|} paragraph{|} chapter{|} textbf{|} textit{|} emph{|} underline{|} texttt{|} textsc{|} frac{|}{} sqrt{|}
  sum_{|}^{} int_{|}^{} prod_{|}^{} lim_{|} label{|} ref{|} eqref{|} cite{|} footnote{|} url{|} href{|}{} begin{|} end{|} item_|
  includegraphics[width=\\linewidth]{|} caption{|} centering usepackage{|} documentclass{|} newcommand{\\|}{} title{|} author{|} date{|} maketitle
  tableofcontents newpage clearpage vspace{|} hspace{|} mathbf{|} mathrm{|} mathbb{|} mathcal{|} text{|} operatorname{|} hat{|} bar{|} vec{|} dot{|}
  overline{|} binom{|}{} left( right) cdot times leq geq neq approx equiv sim propto infty partial nabla pm mp ldots cdots rightarrow Rightarrow
  leftarrow Leftarrow leftrightarrow mapsto to in notin subset subseteq cup cap forall exists neg land lor prime log ln exp sin cos tan max min arg det
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega Gamma
  Delta Theta Lambda Xi Pi Sigma Phi Psi Omega quad qquad hline toprule midrule bottomrule small large Large input{|} include{|} bibliography{|}
  bibliographystyle{|} noindent`.trim().split(/\s+/).map(s => s.replace("_|", " |"));
const ENVS = `equation equation* align align* gather itemize enumerate description figure table tabular center abstract quote verbatim minipage matrix pmatrix bmatrix cases proof theorem lemma document split multline`.split(" ");
const ENV_ARG = { tabular: "{ll}", minipage: "{\\linewidth}", figure: "[h]", table: "[h]" };
const REFS = /\\(?:ref|eqref|autoref|cref|Cref|pageref)\{([^{}\s]*)$/;

function acCheck(w) {
  const ta = w.ta, c = ta.selectionStart;
  if (c !== ta.selectionEnd) return acClose(w);
  const v = ta.value, before = v.slice(Math.max(0, c - 120), c);
  let m, items = [], from = c, whole = false;   // whole: a command that needs nothing more is written out
  if ((m = before.match(/\\(begin|end)\{([A-Za-z*]*)$/))) {
    const p = m[2], end = m[1] === "end";
    const open = end ? [...v.slice(0, c).matchAll(/\\begin\{([A-Za-z*]+)\}/g)].map(x => x[1]).reverse() : [];
    items = [...new Set(open.concat(ENVS))].filter(e => e.startsWith(p) && e !== p).map(e => ({ label: e, ins: end ? e + "}|" : e + "}" + (ENV_ARG[e] || "") + "\n|\n\\end{" + e + "}" }));
    from = c - p.length;
  } else if ((m = before.match(REFS))) {
    const p = m[1];
    items = [...new Set([...v.matchAll(/\\label\{([^{}]+)\}/g)].map(x => x[1]))].filter(l => l.startsWith(p) && l !== p).map(l => ({ label: l, ins: l + "}|" }));
    from = c - p.length;
  } else if ((m = before.match(/\\cite[tp]?\{(?:[^{}]*,)?\s*([^{},\s]*)$/))) {
    const p = m[1];
    items = [...new Set([...v.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^{}]+)\}/g)].map(x => x[1]))].filter(l => l.startsWith(p) && l !== p).map(l => ({ label: l, ins: l + "|" }));
    from = c - p.length;
  } else if ((m = before.match(/(?:^|[^\\])\\([A-Za-z]+)$/))) {
    const p = m[1], own = [...v.matchAll(/\\(?:re)?newcommand\*?\{?\\([A-Za-z]+)\}?|\\def\\([A-Za-z]+)|\\DeclareMathOperator\*?\{\\([A-Za-z]+)\}/g)].map(x => x[1] || x[2] || x[3]);
    const all = own.map(n => n).concat(CMDS), seen = new Set();
    whole = all.includes(p);
    for (const s of all) {
      const name = s.match(/^[A-Za-z]+/)[0];
      if (seen.has(name) || !name.startsWith(p) || (name === p && s === name)) continue;
      seen.add(name); items.push({ label: "\\" + name, hint: s.slice(name.length).replace("|", "").replace(/\{\}/g, "{…}") || null, ins: s.includes("|") ? s : s + "|" });
    }
    from = c - p.length;
  }
  items = items.slice(0, 8);
  if (!items.length) return acClose(w);
  // indent a block snippet like the line it starts on
  const ind = (v.slice(0, from).split("\n").pop().match(/^[ \t]*/) || [""])[0];
  for (const it of items) if (ind) it.ins = it.ins.replace(/\n/g, "\n" + ind);
  w.acOpen = { items, from, to: c, whole, i: Math.min(w.acOpen && w.acOpen.from === from ? w.acOpen.i : 0, items.length - 1) };
  acDraw(w);
}
function acDraw(w) {
  const o = w.acOpen, ac = w.ac, ta = w.ta;
  mount(ac.firstChild ? ac : ac, h("span"));
  ac.replaceChildren(...o.items.map((it, i) => h("li", { id: "wr-ac-" + i, role: "option", "aria-selected": String(i === o.i),
    onmousedown: e => e.preventDefault(), onclick: () => { o.i = i; acPick(w); } }, h("span", { class: "wr-ac-n" }, it.label), it.hint ? h("span", { class: "wr-ac-h" }, it.hint) : null)));
  ac.hidden = false;
  acSay(w, "wr-ac-" + o.i);
  let top, left;
  if (ta !== w.txt) { const c = w.live.caret(o.from, w.edit); top = c.top + c.h + 4; left = c.left; }
  else { const at = caretAt(w, ta.selectionStart); top = ta.offsetTop + at.top - ta.scrollTop + (parseFloat(getComputedStyle(ta).lineHeight) || 20); left = ta.offsetLeft + at.left - ta.scrollLeft; }
  ac.style.top = top + "px"; ac.style.left = Math.max(0, Math.min(left, w.edit.clientWidth - ac.offsetWidth)) + "px";
}
function acClose(w) {
  if (!w.acOpen) return;
  w.acOpen = null; w.ac.hidden = true; w.ac.replaceChildren();
  acSay(w, "");
}
/** Tell a screen reader which suggestion is chosen: in the text, and in a table's open cell, which has the keyboard then. */
function acSay(w, id) {
  for (const e of [w.ta, ...w.edit.querySelectorAll(".lmd-cell [contenteditable=true]")]) {
    if (e !== w.ta) { e.setAttribute("aria-autocomplete", "list"); e.setAttribute("aria-controls", "wr-ac"); }
    e.setAttribute("aria-expanded", String(!!id)); if (id) e.setAttribute("aria-activedescendant", id); else e.removeAttribute("aria-activedescendant");
  }
}
function acKeys(w, e) {
  const o = w.acOpen, ta = w.ta;
  // the caret has left the word, or leaves it with this key: a pick would now take the words in between with it
  if (ta.selectionStart !== o.to || ta.selectionEnd !== o.to || /^(ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(e.key)) { acClose(w); return false; }
  if (e.key === "Enter" && o.whole && !o.moved) { acClose(w); return false; }   // a finished command and Enter: a new line, not the next longer command
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); o.moved = true; o.i = (o.i + (e.key === "ArrowDown" ? 1 : o.items.length - 1)) % o.items.length; acDraw(w); return true; }
  if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); acPick(w); return true; }
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); acClose(w); return true; }
  return false;
}
function acPick(w) {
  const o = w.acOpen, it = o.items[o.i], ta = w.ta, to = ta.selectionStart, caret = it.ins.indexOf("|"), text = it.ins.replace("|", "");
  acClose(w);
  ta.focus();
  w.inserting = true;
  try {
    if (ta !== w.txt) w.live.insert(o.from, to, text);
    else {
      ta.setSelectionRange(o.from, to);
      let done = false; try { done = document.execCommand("insertText", false, text); } catch (e) {}
      if (!done) ta.setRangeText(text, o.from, to, "end");
    }
  } finally { w.inserting = false; }
  const at = o.from + (caret < 0 ? text.length : caret);
  ta.setSelectionRange(at, at);
  w.note = null; later(w); paint(w); acCheck(w);
}
/** Where character i of the textarea sits, from its top-left corner (a mirror div with the same box and type). */
function caretAt(w, i) {
  const ta = w.ta, cs = getComputedStyle(ta), m = w.mirror ||= document.createElement("div");
  for (const p of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "tabSize", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "boxSizing", "wordSpacing"]) m.style[p] = cs[p];
  Object.assign(m.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", top: "0", left: "-9999px", width: ta.offsetWidth + "px", borderStyle: "solid" });
  m.textContent = ta.value.slice(0, i);
  const s = document.createElement("span"); s.textContent = ta.value.slice(i, i + 1) || "."; m.append(s);
  document.body.append(m);
  const r = { top: s.offsetTop, left: s.offsetLeft };
  m.remove();
  return r;
}
