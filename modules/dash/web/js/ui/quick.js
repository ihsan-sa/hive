// The quick-answer panel (the person, 11081242a38e): a waiting item on the home or a focus page opens here, on the right
// (a bottom sheet on a phone), with the question, the last few messages above it, and a box that sends through the
// chat's own path (composer.answer: same signing, outbox, sending/sent/failed and Retry). The page under it stays put.
import { h, tr, answerNo } from "../core/dom.js";
import { S, post, emit, sendFail } from "../core/store.js";
import { postHref, go } from "../core/router.js";
import { displayText, agentish, threadTitle } from "../core/model.js";
import { focusById, focusName, holdMove, loadFoci, pills } from "../core/foci.js";
import { mdPlain } from "../core/format.js";
import { agentRef } from "./refs.js";
import { lookA } from "./looka.js";
import { askId, laterKey, laterOf, waitingOn, rowWords, answerOf, opensAt, opensIn, namedIn, askedAt, asksSame, quotedAt, waitKind } from "../core/needs.js";
import { readChoices, kindOf, asksYes } from "../core/choices.js";
import { OUT, answer, answerFor, actions, notSent, replyTo, focusComposer, aimReply, yesNoFor, yesNoSay } from "./composer.js";
import { openPreview, previewKey } from "./preview.js";
import { picked } from "./pick.js";
import { boxOrigin, boxTakes, boxYes } from "./rootbox.js";
import { markdown } from "./markdown.js";
import { button } from "./kit.js";
import { icon } from "./icons.js";
import { optRow, otherRow, approvedSay } from "./optrow.js";
import { approvalState, pendingCards, onApproval, stepsOn } from "./approvals.js";
import { when } from "./when.js";
import { outFor, outButtons } from "./outyes.js";
import { choicesIn } from "./pick.js";
import { readyFor } from "./ready.js";
import { stepAsk, stepState, openStep } from "./stepask.js";
import { wordAsked, linesAsked, cardOrigin, openApproval, openPostApproval, THREAD_ID } from "./rootword.js";
import { chooseOpen, chooseState, ROWS, DOCK } from "../rich/choose.js";
import { fencesIn, answersText, picksOf, plainOther, DECIDE, OTHER } from "../rich/choose_parse.js";

const BEFORE = 4;   // messages shown above the question: enough to answer, not the whole thread
const Q = { w: null, opener: null, sent: [], update: null, full: false, conv: null, convTh: null };
const LONG = 280;   // characters past which the question clamps at four lines, with "Read more"
const refresh = () => Q.update && Q.update();
const phone = () => typeof matchMedia === "function" && matchMedia("(max-width: 699px)").matches;

/** Open the panel for a waiting item w ({th, text, t, src, post?, focus?, key?}). opener gets focus back on close. */
export function openQuick(w, opener) {
  if (!w) return;
  const g = target(w);
  if (g.th && typeof document !== "undefined" && document.documentElement.dataset.look === "a") return openConv(w, g, opener);   // the classic look keeps the answer panel below
  if (boxOrigin()) return boxReply(w);   // signed: the panel's own Send can't sign, so its rows open the reply in root's box instead (review of 11291649)
  const same = Q.w && keyOf(Q.w) === keyOf(w);
  Q.w = w; Q.opener = opener || (typeof document !== "undefined" ? document.activeElement : null);
  if (!same) { Q.sent = []; Q.full = false; }
  refresh();
  if (!phone()) requestAnimationFrame(() => { const el = document.querySelector(".qa-in"); if (el) el.focus(); });
  else requestAnimationFrame(() => { const el = document.querySelector(".qa-x"); if (el) el.focus(); });
}
/** Comment on a waiting item opens its conversation in the side panel, the question quoted in the reply box there (the person, 113012578158:
 *  "make the comment button bring up the chat in side panel with thread selected/in reply quoted"). The page under it stays put; the panel
 *  is the chat's own (ui/sidechat.js, its conv mode): every message, drafts on their way, and the chat's own box, signed or not.
 *  With that conversation already on screen, its own box answers instead. */
/** The box this chat already shows lights up for a moment: Comment pressed in the open chat only set the quote over it, so a second press changed nothing. */
function flashBox() { const b = document.querySelector(".cm-convo .cp-box, .cm .cp-box"); if (!b) return; b.removeAttribute("data-flash"); void b.offsetWidth; b.setAttribute("data-flash", ""); setTimeout(() => b.removeAttribute("data-flash"), 900); }
function openConv(w, g, opener, yn = "") {
  const mine = w.src === "reply";   // Reply on a focus page's For you here: a message, not something waiting, so no Later or Not needed
  const q = g.quote || (g.reply ? null : { who: g.focus ? focusName(g.focus) : threadTitle(g.th), where: mine ? "" : "Needs you", text: w.text });
  const on = /^#comms\/([^/?]+)/.exec(location.hash);
  if (on && decodeURIComponent(on[1]) === g.th) { g.reply ? replyTo(g.reply) : aimReply(g.th, null, q, true, g.to); if (yn && g.reply) yesNoFor(g.th, g.reply.id, yn === "no"); flashBox(); return; }
  if (Q.w) closeQuick();
  const o = opener instanceof Element ? opener : document.activeElement, row = o && o.closest && o.closest("[data-key]"), k = row && row.dataset.key, me = keyOf(w);
  const refocus = () => (k && document.querySelector(`#main [data-key="${CSS.escape(k)}"] :is(.dec-say, .cm-need-a)`)) || (m => { if (m && !m.hasAttribute("tabindex")) m.tabIndex = -1; return m; })(document.querySelector("#main"));   // its row answered and gone: the page, not <body>
  const undo = aimReply(g.th, g.reply, q, !phone() && !g.card, g.to);
  if (yn && g.reply) yesNoFor(g.th, g.reply.id, yn === "no");   // Approve or Deny: root's box shows its Yes and No under the reply; Comment doesn't
  Q.conv = me; Q.convTh = g.th;   // the thread it opened: a summary line's item has none of its own (target() finds it), so quickIs checks this one
  // closed: the opener reads as shut again and a box left empty loses the aim (no quote waiting in that conversation's draft)
  const onclose = () => { if (Q.conv === me) Q.conv = null; if (o && o.isConnected && o.hasAttribute("aria-expanded")) o.setAttribute("aria-expanded", "false"); undo(); };
  openPreview([{ chat: g.th, conv: true, name: tr("Conversation"), from: location.hash.split("?")[0], tools: mine ? null : () => [...laterButtons(w, null, "check"), moveErr(w)], at: g.reply ? g.reply.id : null, back: o && o !== document.body ? o : null, refocus, onclose }], 0);
  emit({ foci: true });   // the opener says it is open now, not at the next poll
}
export const quickOpen = () => !!Q.w;
/** aria-haspopup for a waiting item's opener: the classic look's answer panel is a dialog; look A opens the side panel, a page region, so no popup is announced. */
export const popup = () => (typeof document !== "undefined" && document.documentElement.dataset.look === "a" ? null : "dialog");
/** Whether w is the item open in the panel (its opener shows aria-expanded). */
export const quickIs = w => !!(w && ((Q.w && keyOf(Q.w) === keyOf(w)) || (Q.conv === keyOf(w) && previewKey() === "chat:" + (Q.convTh || w.th))));
export function closeQuick() {
  if (!Q.w) return false;
  const o = Q.opener; Q.w = null; Q.opener = null; Q.sent = []; refresh();
  if (o && o.isConnected) o.focus();
  return true;
}
/** Put w off (the person, 1108133400fb, 110813526b10): "later" moves it off the home and its count into Later on its focus page and on
 *  Waits on you; "moot" (Not needed) drops it; "back" brings it back. Shown at once here, kept by focus.py (the "later" action), so agents see it too.
 *  When it can't be saved the move is taken back here (a read of the foci fails too while the server is down, so it can't be left to that) and it
 *  throws: a button goes through moveTo, which says so on the item. keep: leave the move as it is on a failure (doneNote's own "back"). after: an answer still on its way: the
 *  row goes at once, and is saved as put away only when that has gone through. */
export function setLater(w, what, extra, keep = false, after = null) {
  // an item held off as another entry in other words (needs.js sameOf) comes back by that entry's key
  if (what === "back") GOING.delete(keyOf(w));
  if (what === "back" && (laterOf(w) || {}).what === "aside") {   // folded by the look, not by them: put back, it is not folded again (core/asklook.py show)
    const aside = { ...S.foci.aside }, id = askId(w), had = aside[id]; delete aside[id]; S.foci = { ...S.foci, aside }; emit({ foci: true });
    return post("/api/focus", { ask_show: { id: askId(w), text: w.text || "" } }).then(r => { loadFoci(true); return r; },
      e => { if (had !== undefined && !keep) { S.foci = { ...S.foci, aside: { ...S.foci.aside, [id]: had } }; emit({ foci: true }); } loadFoci(true); throw e; });
  }
  const F = S.foci || (S.foci = { foci: [], tags: {} }), held = what === "back" ? laterOf(w) || w.later : null, key = held ? held.key : laterKey(w);
  const rest = (F.later || []).filter(e => e.key !== key), was = (F.later || []).find(e => e.key === key);
  const put = what === "back" ? null : { key, what, th: w.th, focus: w.focus || (F.tags || {})[w.th] || null, text: w.text || "", t: w.t || null, from: "person", at: Date.now() / 1e3 };
  // back to how it stood, on the foci as they are now: only this move, and only while no newer entry for the item has come in
  const undo = () => { if (keep) return; const l = (S.foci.later || []).filter(e => e !== put);
    S.foci = { ...S.foci, later: was && !l.some(e => e.key === key) ? [was, ...l] : l }; emit({ foci: true }); };
  const fid = w.focus || (F.tags || {})[w.th] || null;
  // a new foci object, not F changed in place: the rail redraws when S.foci is a new one (comms.js syncThreads readSig), and kept its row's old word
  // until the next read of the foci (HA-12's drive: Later on the chat's top moved the count and the top, not the rail)
  S.foci = { ...F, later: put ? [put, ...rest] : rest };
  if (Q.w && keyOf(Q.w) === keyOf(w) && what !== "back") closeQuick();
  const hold = holdMove(key, put);   // a read that left before this press doesn't undo it
  emit({ foci: true });
  const save = () => post("/api/focus", { later: { what, key, th: w.th, focus: fid, text: w.text || "", t: w.t || null, ...(what === "back" ? { ask: askId(w) } : {}), ...(extra || {}) } });
  return (after ? after.then(save) : save()).then(r => { hold.saved(); loadFoci(true); return r; }, e => { hold.drop(); undo(); loadFoci(true); throw e; });
}
/** A press on Later, Not needed or Bring back. One that couldn't be saved puts the item back where it was and says so on it (moveErr) until the next
 *  press: with the server down the row left the list and came back at some later read, with no word (drive_need_down.mjs). fail: a page that has
 *  its own error line (the chat's) takes the words instead. */
const MOVE_ERR = new Map();   // keyOf(w) -> the line
export function moveTo(w, what, fail) {
  const k = keyOf(w); MOVE_ERR.delete(k);
  return setLater(w, what).catch(e => { const say = tr(what === "back" ? "Couldn't bring it back:" : "Couldn't save that:") + " " + tr(String((e && e.message) || "can't reach the server").replace(/\.$/, "")) + ".";
    if (fail) return fail(say); MOVE_ERR.set(k, say); emit({ foci: true }); });
}
export function moveErr(w) { const say = MOVE_ERR.get(keyOf(w)); return say ? h("span", { class: "dec-st need-err", role: "status", "data-state": "failed" }, icon("info"), h("span", null, say)) : null; }
/** The two quiet buttons beside Answer. Each has an icon and its name as aria-label: the home's waiting rows show the icon alone (css §1), the panel shows both. */
const laterBtn = (label, ic, cls, title, fn) => { const b = button(label, e => { if (e) e.stopPropagation(); fn(); }, { size: "s", kind: "quiet", cls, title, icon: ic }); b.setAttribute("aria-label", tr(label)); return b; };
// moot: the icon for Not needed. The panel gives a tick, as a phone shows the icon alone there, next to the panel's own ×
export const laterButtons = (w, fail, moot = "close") => [
  laterBtn("Later", "clock", "nd-later", "Later: not now, move it out of the count", () => moveTo(w, "later", fail)),
  laterBtn("Not needed", moot, "nd-moot", "Not needed: it's obsolete or done, drop it", () => moveTo(w, "moot", fail)),
];
// A project's waiting line (always: its key is its place in the list, with or without a post taken from the needs file) and a row with no post of its own (a status line, an ask) are known by their words too, a live row aside (its words are the agent's state): the line an agent writes next in the same place
// is a new request, and took the answer sent to the one before ("Approved \u00b7 Sent" under a request nobody had answered: goal-to-board run 7, drive_need_next.mjs)
const wordsKey = w => (w.src !== "summary" && (w.post || w.src === "live") ? "" : "=" + String(w.text || "").replace(/\s+/g, " ").slice(0, 120));
const keyOf = w => (w.key || (w.post ? "p:" + w.post : w.src + ":" + w.th)) + (w.nth || "") + wordsKey(w);

/** Approve or Deny in one click (the person, 112915202c52: "i see What needs me like questions and i can approve deny or add comments. Those just
 *  get sent to the relevant thread"). It sends "Approved." or "Denied." through the chat's own path, as a reply to the question (a summary line
 *  goes quoted to the focus), shows Sending… then Sent on the row, and once sent puts the item away (the "moot" later entry, which agents see too).
 *  A new question in the thread is a new item, so the conversation goes on as new rows.
 *  With the server down the message is kept and goes later by itself, through a reload too: the card then reads what was said from the kept message
 *  (it.dec), or it offered Approve and Deny again and a second, opposite answer went after the first (drive_answer_kept.mjs). */
const DEC = new Map();   // keyOf(w) -> {yes, it, w, put}
export function decide(w, yes) {   // yes: true, false, "done", or one of choicesOf(w)
  yes = pressed(yes); const k = keyOf(w), at = yes.at && S.byId[yes.at], g = at ? { th: at.th, reply: at, to: null, quote: null } : target(w);   // an answer to a question card goes to the post that has it, in the card's own words
  const it = answer(g.th, at ? yes.say : (yes.say || WORD[yes]) + ".", { reply: g.reply, to: g.to, quote: g.quote || (g.reply ? null : { who: g.focus ? focusName(g.focus) : threadTitle(g.th), where: "Needs you", text: w.text }),
    dec: { k, yes, w: { key: w.key, src: w.src, th: w.th, post: w.post, focus: w.focus, text: w.text, t: w.t } } });
  cardSays(yes, { busy: true, it });
  follow(k, { yes, it, w, put: false }); emit({ foci: true });
  return it;
}
/** Watch a card's answer until it is sent or leaves the outbox, and once sent put the card away. */
function follow(k, d) {
  DEC.set(k, d);
  // the outbox redraws only the chat; the page with the row hears of Sent or Couldn't send from here
  const { it } = d; let was = notSent(it) ? "failed" : it.state, told = ""; const tick = setInterval(() => {
    const out = it.state !== "sent" && !OUT.includes(it);
    const now = notSent(it) ? "failed" : it.state;
    if (now !== was || out) { was = now; emit({ foci: true }); }
    if ((out ? "out" : now) !== told) { told = out ? "out" : now; if (out) cardBack(d.yes); else cardSays(d.yes, now === "sent" ? { sent: it.id || "sent" } : now === "failed" ? { it, err: it.err || tr("Couldn't send") } : { it, busy: true }); }
    if (was === "sent") putAway(d);
    if (was === "sent" || out) clearInterval(tick); }, 300);
  return d;
}
/** The card of a sent answer leaves the list, once; a put-away that couldn't be saved is tried again, or it stood on "Sent" for good. */
function putAway(d, n = 0) {
  if (d.put && !n) return;
  d.put = true; setTimeout(() => setLater(d.w, "moot", null, true).catch(() => { if (n < 8) putAway(d, n + 1); }), n ? Math.min(60e3, 2500 * 2 ** n) : 2500);
}
setTimeout(() => { for (const it of OUT) if (it.dec && it.dec.k && it.dec.w && !DEC.has(it.dec.k)) follow(it.dec.k, { yes: it.dec.yes, it, w: it.dec.w, put: false }); });   // kept from before a reload
/** What a waiting row asks of the person (the person, 112918483255: "not every need me is a yes no question so not all need approval yes no
 *  option"), and what it gets: "yn", a yes or a no, has Yes and No, or Approve and Deny (core/choices.js asksYes says which); "choice" has a button for each choice;
 *  "todo", a thing to do (run a line, open a link, pay), has Done, sending "Done." when it's done; "words", a thing to say or a notice ("an agent stopped with an error"),
 *  has Comment alone, which the others have too. The pass that writes a row's sentence names its answer (core/needs.js answerOf). A row without one, as an ask newer than
 *  the last pass, is read from its words: approve, allow, should, can and is ask for a go; which, what, how, choose and decide for words. There a lead "**Project** (…):" or
 *  "Phone's agent A:" is skipped, so the project's own name never decides it, and a line with a question in it is never a todo: Done would put
 *  the card away and leave the agent that asked with no answer (design round, 12220226634b). */
/** The question card (a choose fence, rich/choose.js) a row stands for while it is still to answer, or null: {p, code, d}. It is in the row's own post, or in the post the row opens at when that one asks the same.
 *  The row then has the card's own choices, and a press answers the card. A row's Yes was a message of its own: the card in the chat went on asking, and could be answered the other way (J22,
 *  1225175170b2). i is the question the row asks (askedOf), or -1 when none of them is, and the row then has no card's choices (12262127db3d's row
 *  asked the one that was still open, and sent its answer beside the card). unsure: it could be one or another, so the row has no choices at all. One that needs the person's word keeps its Approve, as a press here is no word. */
const NEEDS_WORD = /\b(?:your|their|the person['\u2019]s) word\b/i, unsafe = t => /@|\b(?:yes|approved?|standing)\s*:/i.test(t);   // the server turns these down as an answer (dash.py answers_line)
const about = t => new Set((String(t || "").toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).filter(x => !/^(?:pick|choose|options?|answer|reply|which|what|with|this|that|from|your|they|them|before|after|until|january|february|march|april|june|july|august|september|october|november|december)$/.test(x)).map(x => x.slice(0, 6)));
function fenceOf(w, open = chooseOpen) {
  if ((answerOf(w) || {}).kind === "do") return null;
  const own = w.post && S.byId[w.post], o = askPost(w);
  for (const p of new Set([own, o])) {
    if (!p || !agentish(p.from) || p.via || !/^[ \t]*(?:`{3,}|~{3,})[ \t]*choose\b/m.test(p.text || "") || NEEDS_WORD.test(p.text)) continue;
    const fs = fencesIn(p.text), f = fs[0]; if (fs.length !== 1 || !open(p, f.code, f.d)) continue;
    const qs = f.d.questions, words = about(`${w.text} ${rowWords(w)}`), n = askedOf(qs, w, words), i = Math.max(-1, n), x = qs[Math.max(0, i)];
    if ([...qs.map(y => y.q), ...x.options.map(y => y.label)].some(unsafe)) continue;   // the answer names every question of the card
    const says = (i < 0 ? qs : [x]).flatMap(y => [y.q, y.note, f.d.title, ...y.options.flatMap(o => [o.label, o.then])]).join(" ");
    if (p === own ? [...about(says)].some(y => words.has(y)) : asksSame(w, p, x.q)) return { p, i, unsure: n === UNSURE, ...f };   // a post can ask for two things: the row's own words say which one it is
  }
  return null;
}
/** Which of a card's questions a row asks. The one whose options are the row's own, and when the row's words have a word that only one question has, that has to be the same one: with "Glossy" and "Matt" under
 *  both, "Pick the paper for the back cover" answered the front cover (12270438231c). -1 when no question has the row's options; UNSURE when these two don't settle on one. */
const UNSURE = -2;
function askedOf(qs, w, words) {
  if (qs.length < 2) return 0;
  const all = qs.map((_, k) => k), fit = all.filter(k => sameOptions(qs[k], w)); if (!fit.length) return -1;
  const own = qs.map(q => about(`${q.q} ${q.note}`)), named = all.filter(k => [...own[k]].some(y => words.has(y) && !own.some((o, j) => j !== k && o.has(y))));
  const one = named.length ? fit.filter(k => named.includes(k)) : fit;
  return one.length === 1 ? one[0] : UNSURE;
}
/** Whether the options the pass gave a row are those of this question: as many, in the same order, each with a word of its own in common. */
const sameOptions = (x, w) => { const os = (answerOf(w) || {}).options || []; return os.length === x.options.length && os.every((o, k) => { const has = about(`${x.options[k].label} ${x.options[k].then}`); return [...about(o)].some(y => has.has(y)); }); };
/** The card's choices as a row has them: plain data, since a press waits in the outbox and through a reload. at: the post with the card; i: which of its questions. */
function cardChoices({ p, code, d, i }) {
  const x = d.questions[i], one = (key, label, then, rec, badge) => ({ key, label, full: then ? `${label}: ${then}` : label, then, rec, badge, at: p.id, code, i });
  return [...x.options.map(o => one(o.key, o.label, o.then, o.rec, o.key)), one(DECIDE, tr("Not sure, you decide"), "", false, String.fromCharCode(Math.max(...x.options.map(o => o.key.charCodeAt(0))) + 1))];
}
/** A card's choice as it is pressed. say and picks: the whole reply with this answer in it, and what the server looks up. What was answered in the chat for the card's other questions and not
 *  sent goes along (was, which a press that fails puts back); one with no answer says so. */
function pressed(c) {
  const p = c && c.at && S.byId[c.at], f = p && fencesIn(p.text)[0]; if (!f) return c;
  const had = chooseState(p, c.code).answers, was = f.d.questions.map((_, k) => (had[k] ? { ...had[k] } : null)), as = was.map((a, k) => (k === c.i ? { key: c.key } : a));
  return { ...c, was, say: answersText(f.d, as), picks: picksOf(f.d, as) };
}
/** Words typed on the card for another of its questions that a press on the row can't send: still in the box under Other, or, with root's signed box on, words only the person can send
 *  (plainOther). The press then sends nothing. It is put on the card, which opens in its chat at those words: sent from the row they were left out, and gone from the card (12270438231c). */
function typedElsewhere(w, c, opener) {
  const p = c.at && S.byId[c.at], f = p && fencesIn(p.text)[0]; if (!f) return false;
  const s = chooseState(p, c.code), rest = f.d.questions.map((_, k) => k).filter(k => k !== c.i), find = fn => rest.find(fn) ?? -1;
  const typing = !s.other.trim() || s.typing === c.i ? -1 : s.typing >= 0 ? s.typing : find(k => !s.answers[k]), at = typing >= 0 ? typing : boxOrigin() ? find(k => (s.answers[k] || {}).key === OTHER && !plainOther(s.answers[k].text)) : -1;
  if (at < 0) return false;
  s.answers[c.i] = { key: c.key }; Object.assign(s, { at, typing, held: true, err: "" }); emit({ dock: true });
  if (DOCK.on(p)) DOCK.open(p, "choose", c.code); else if (lookA()) openConv(w, { ...target(w), th: p.th, reply: p, to: null, quote: null, card: true }, opener); else location.hash = postHref(p.th, p.id);
  toCard(p.id);
  return true;
}
/** The cursor goes to the words typed on post id's card, or to its picked row, once the chat has drawn it: they are what is left to send. On a phone they are only brought into view: its keyboard would cover them. */
function toCard(id, n = 60) {
  const q = document.querySelector(`.qp[data-key="${CSS.escape(id)}"]`), el = q && (q.querySelector(".qp-type input") || q.querySelector(".qp-o.on"));
  if (!el) { if (n) requestAnimationFrame(() => toCard(id, n - 1)); }
  else if (phone()) (q.querySelector(".qp-f") || el).scrollIntoView({ block: "nearest" }); else el.focus({ preventScroll: true });
}
/** The card in the chat shows a row's answer on its way, refused or sent, as if it was pressed there: the chat could be opened and answered the other way before the reply was read back. */
function cardSays(c, now) {
  const p = c && c.at && S.byId[c.at]; if (!p) return;
  const was = c.was || [], i = c.i || 0, answers = was.length > 1 ? was.map((a, k) => (k === i ? { key: c.key } : a)) : [{ key: c.key }];
  Object.assign(chooseState(p, c.code), { answers, busy: false, err: "", it: null, sent: "", edit: false, held: false, ...now }); emit({ dock: true });
}
/** A press that didn't go: the card has the answers it had before, and asks again. */
const cardBack = c => cardSays(c, { answers: (c && c.was) || [] });
/** And the other way round: a card answered in its chat takes the rows that stand for it off the list at once, a project card's line too, which stayed until its agent took it off the card. */
ROWS.settle = (p, code) => { for (const w of waitingOn().filter(w => { const f = !needsWord(w) && fenceOf(w, () => true); return f && f.p.id === p.id && f.code.trim() === String(code).trim(); })) setLater(w, "moot").catch(() => putAway({ w })); };
/** Whether one of w's posts asks for a root word, which only that word's own card gives. */
const needsWord = w => [w.post && S.byId[w.post], askPost(w)].some(p => p && wordAsked(p));
/** The choices w's card can offer, or null: none when its post asks for a root word. */
export function choicesOf(w) {
  const p = w.post && S.byId[w.post], o = askPost(w); if (needsWord(w)) return null;
  const f = fenceOf(w); if (f && f.i >= 0) return cardChoices(f);
  if (f && f.unsure) return null;   // no choices: the button to write opens the card
  return readChoices(w.text, p && agentish(p.from) ? p.text : "", rowWords(w), answerOf(w)) || (boxOrigin() && kindOf(w.text, rowWords(w), null, false, answerOf(w)) === "words" ? numbered(p || o) : null);
}
/** The choices of a post that asks with a plain "1. … 2. …" list. Where this page can send for itself they stand under the message (ui/pick.js); with
 *  root's box on they had no buttons at all. Here they go the way every choice goes: a line from the dash that says it is an answer. */
function numbered(p) {
  const cs = p && agentish(p.from) ? choicesIn(displayText(p)) : []; if (!cs.length) return null;
  return cs.map(c => { const t = String(c.words || "").replace(/[`@\x00-\x1f\x7f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim(), cut = t.length > 120 ? t.slice(0, 119).trimEnd() + "\u2026" : t;
    return { key: String(c.n), label: c.words || `Go with ${c.n}`, full: c.words || "", say: !cut || /\b(?:yes|approved?)\s*:/i.test(cut) ? `Go with ${c.n}` : `Go with ${c.n}: ${cut}` }; });
}
export const needKind = w => kindOf(quotedAt(w) ? w.text + " yes:" : w.text, rowWords(w), choicesOf(w), needsWord(w), answerOf(w));   // asked again with its button (needs.js quotedAt): Approve, though the row says "send the line"
export const yesNo = w => needKind(w) === "yn";
/** Whether w's row (the home's, the card in its chat) also draws the numbered answers its post p lists (ui/pick.js). Not when its own buttons are the whole answer: its choices, or the Yes
 *  and No its sentence was written for. The row then had two sets for one question. One already tapped stays, with its countdown and Undo. */
export const picksToo = (w, p) => { const k = needKind(w); return !!picked(p) || !(k === "choice" || (k === "yn" && answerOf(w))); };
const WORD = { true: "Approved", false: "Denied", done: "Done" }, saidOf = y => (y && y.label === "No" ? answerNo() : y && y.label) || WORD[y];
/** The two answers of a sentence that says "Say yes to …" (core/choices.js asksYes): the card has its words, Yes and No, and they are what is sent. */
const YES = { key: "yes", label: "Yes", say: "Yes" }, NO = { key: "no", label: "No", say: "No" }, refused = y => !y || y.key === "no";
/** "Say yes if …" offers just Yes and No: the two buttons of any yes/no, and a press still goes the way a choice goes. */
const pairOf = w => { const cs = choicesOf(w) || []; return cs.length === 2 && cs[0].key === "yes" && cs[1].key === "no" ? cs : null; };
const pairButtons = ([yes, no], press, btn) => ({
  yes: button("Yes", press(yes), { ...btn, cls: "dec-yes", icon: "check", title: "Answers \u201cYes\u201d" }),
  no: button(answerNo(), press(no), { ...btn, cls: "dec-no", icon: "close", title: "Answers \u201cNo\u201d" }) });
/** One row per choice, the same as in the question panel (ui/optrow.js), and "Other" last for an answer in the person's own words. A press is an
 *  answer to the agent that asked, never an approval or the word for a purchase. What a choice comes to stands under its words when the question
 *  doesn't say it already: a price or a date in the post that asked was only in the button's tip, which a phone never shows (12220454c9c3). */
const same = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}$%.]+/gu, " ").replace(/[. ]+$/, "").trim();
function choiceRows(w, press, other) {
  const said = same(rowWords(w));
  return h("div", { class: "dec-rows qp-os", role: "group", "aria-label": tr("Choices") }, (choicesOf(w) || []).map((c, i) => {
    if (c.at) return optRow({ badge: c.badge, label: c.label, then: c.then || null, rec: c.rec, cls: "dec-pick", attrs: { "data-key": "ch:" + c.key, "data-pick": c.key, title: `Answers \u201c${c.full}\u201d` }, onclick: press(c) });   // the question card's own rows
    const one = /^[a-z0-9]$/i.test(c.key), bare = one && same(c.label) === c.key, full = String(c.full || "").trim(), at = full.toLowerCase().startsWith(c.label.toLowerCase()) ? full.slice(c.label.length) : full;
    const more = at.replace(/^[\s,.:;\u2013\u2014-]+/, "").replace(/^\(([^()]*)\)\.?$/, "$1"), say = !bare && same(more) && !said.includes(same(more));
    return optRow({ badge: one ? c.key.toUpperCase() : String.fromCharCode(65 + i), label: bare ? full || c.label : c.label === "No" ? answerNo() : c.label, then: say ? more : null, cls: "dec-pick",
      attrs: { "data-key": "ch:" + c.key, "data-pick": c.key, title: `Answers \u201c${c.full}\u201d` }, onclick: press(c) }); }),
    otherRow({ cls: "dec-say cm-need-a", ...other }));
}
/** A waiting row's actions: Approve, Deny, Comment (opens the panel), then Later and Not needed as icons. After Approve or Deny: what was
 *  sent and its state, with Retry if it couldn't go. open is the row's answerer (null where this address can't post: no actions then). */
/** The root word a yes/no row stands for, or null: {th, a, p: the post that asks for it}. It is the backticked `yes: ...` line of the post the row opens at, or of the row's own post. When neither asks one,
 *  a newer agent post in its conversation (from the last 3 days for a summary line with no post) that asks one for the same act: by its place alone, the C$700 kit's Approve
 *  offered to publish a website and the Epstein PDFs' to copy another archive (J22). Its Approve opens root's card with those words, as the post's own button does: "Approved."
 *  sent as a message is no word (the person, 12122044e3a2: "clicking approve should make it be approved"). */
export function rowWord(w) {
  if (!cardOrigin()) return null;
  const g = target(w), own = g.post || (w.post && S.byId[w.post]) || null, word = p => (p && agentish(p.from) && THREAD_ID.test(p.th || "") ? wordAsked(p) : null);
  let p = [askPost(w), own].find(word) || null;
  if (!p && g.th) { const since = own ? own.t : Date.now() - 3 * 86400e3;
    for (let i = S.posts.length - 1; i >= 0; i--) { const q = S.posts[i]; if (q.th !== g.th) continue; if (q.t < since) break;
      const a = word(q); if (a && asksSame(w, q, a)) { p = q; break; } } }
  return p ? { th: p.th, a: word(p), p } : null;
}
const wordTitle = rw => `Approve "${rw.a}". You confirm it on the next page.`;
/** A row's words and its post's, where an email it points at is named (ui/outyes.js). */
const rowText = w => { const p = w.post && S.byId[w.post]; return [w.text, p && p.text].filter(Boolean).join("\n"); };
/** The Hive's message about a script this row stands for, while it waits: the row's own post, or the open one in its conversation from the agent that
 *  asks here, when the row's words are about running or approving something. "Approved." from a row runs nothing, and the script isn't in the row,
 *  so the row opens that message, where Approve is under the script (ui/stepask.js). */
const ABOUT_STEP = { yn: /\b(script|step|approv\w*|allow\w*|permission|run|sandbox)\b/i, todo: /\bscript\b|\bapprove step\b/i };
export function rowStep(w) {
  const p = w.post && S.byId[w.post];
  if (p && stepAsk(p)) return stepState(p).key === "open" ? p : openStep(p.th);
  const g = target(w), q = g.reply || g.post, about = ABOUT_STEP[needKind(w)];
  if (!about || (q && wordAsked(q)) || rowWord(w) || !about.test(rowWords(w))) return null;
  return openStep(g.th, q && agentish(q.from) && q.from !== "starter" ? q.from : null);
}
/** A waiting row's actions. When the row points at an email waiting on the person (ui/outyes.js), its Yes and No come first, in place of
 *  Approve and Deny: they take the email card's own path. */
export function decideBar(w, open, { panel = false } = {}) {
  if (!open) return null;
  const bar = boxOrigin() ? signedBar(w, panel) : openBar(w, open, panel), r = decided(w) ? null : readyOf(w);
  return r ? h("div", { class: "dec-all" }, r, bar) : bar;
}
/** The parts of a waiting item's answers. Look A has one order everywhere, in the panel over the message box (ui/askcard.js, data-panel) and in a list row
 *  (data-line): the quiet ones on the left, and what settles it last on the right, where the question panel has its own button. The classic look keeps
 *  the answers first, then Comment, then Later. */
function lay(panel, attrs, { lead, rows, yes, no, say }, later) {
  const end = h("span", { class: "dec-later" }, later);
  return panel || lookA() ? h("div", { class: "dec", [panel ? "data-panel" : "data-line"]: "", ...attrs }, lead, rows, h("div", { class: "qp-f", "data-key": "f" }, rows ? null : say, end, no || yes ? h("span", { class: "dec-main" }, no, yes) : null))
    : h("span", { class: "dec", ...attrs }, lead, rows, yes, no, rows ? null : say, end);
}
/** What the agent got ready for a thing to do (ui/ready.js): the message to send or the order to pay for, over the row's buttons. */
function readyOf(w) {
  if (outFor(w, rowText(w)).length || !["todo", "words"].includes(needKind(w))) return null;
  const g = target(w), p = askPost(w) || g.post || null;
  return readyFor(w, rowWords(w), p, [...new Set([g.th, p && p.th, w.th].filter(Boolean))]);
}
/** The button that opens the box, and its tip: Answer where writing is all there is to do, Comment beside the buttons that answer. */
const sayOf = kind => (kind === "words" ? ["Answer", "Write your own answer"] : ["Comment", "Comment: write an answer"]);
function openBar(w, open, panel) {
  const d = decided(w);
  if (d) return h("span", { class: "dec-st", role: "status", "data-yes": refused(d.yes) ? null : "", "data-state": d.state },
    icon(d.state === "failed" ? "info" : refused(d.yes) ? "close" : "check"),
    h("span", null, d.state === "failed" ? sendFail(`Couldn't send ${saidOf(d.yes)}`, d.err) : `${saidOf(d.yes)} · ${d.state === "sent" ? "Sent" : "Sending…"}`),
    d.state === "failed" ? button("Retry", e => { e && e.stopPropagation(); d.retry(); }, { size: "s", cls: "dec-retry" }) : null,
    d.state === "failed" ? button("Undo", e => { e && e.stopPropagation(); d.undo(); }, { size: "s", kind: "quiet", cls: "dec-back", title: tr("Take it back and choose again") }) : null);
  const stop = fn => e => { if (e) { e.stopPropagation(); e.preventDefault(); } fn(e); };
  const lat = laterButtons(w), out = outFor(w, rowText(w)), step = out.length ? null : rowStep(w), kind = out.length ? "out" : step ? "step" : needKind(w), rw = kind === "yn" ? rowWord(w) : null, given = rw ? approvalState(rw.p) : "", says = kind === "yn" && !rw && asksYes(rowWords(w), answerOf(w));
  const btn = panel ? { size: null, kind: null } : { size: "s" }, pair = kind === "choice" ? pairOf(w) : null, yes = says
    ? button("Yes", stop(() => decide(w, YES)), { ...btn, cls: "dec-yes", icon: "check", title: "Answers \u201cYes\u201d" })
    : rw ? button("Approve", stop(() => openApproval(rw.th, rw.a)), { ...btn, cls: "dec-yes", icon: "check", title: wordTitle(rw) })
    : button("Approve", stop(() => decide(w, true)), { ...btn, cls: "dec-yes", icon: "check", title: "Approve: sends \u201cApproved.\u201d to the conversation" });
  return lay(panel, { "data-kind": kind, "data-word": rw ? "" : null }, {
    lead: [moveErr(w), out.length ? outButtons(out) : null,
      step ? button("Open the script", stop(() => { location.hash = postHref(step.th, step.id); }), { size: "s", cls: "dec-step", title: "Approve and Deny are under the script" }) : null,
      kind === "cards" ? cardsButton(w, stop) : null],
    rows: kind === "choice" && !pair ? choiceRows(w, c => stop(e => typedElsewhere(w, c, e && e.target) || decide(w, c)), { onclick: stop(open), attrs: { "data-key": "say", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), title: "Write your own answer" } }) : null,
    yes: given ? null : kind === "yn" ? yes : kind === "todo" ? button("Done", stop(() => decide(w, "done")), { ...btn, cls: "dec-done", icon: "check", title: "Done: tells the conversation you've done it" }) : null,
    no: given ? approvedSay(given) : kind === "yn" ? button(says ? answerNo() : "Deny", stop(() => decide(w, says ? NO : false)), { ...btn, cls: "dec-no", icon: "close", title: says ? "Answers \u201cNo\u201d" : "Deny: sends \u201cDenied.\u201d to the conversation" }) : null,
    say: h("button", { type: "button", class: "btn dec-say cm-need-a", "data-size": "s", "aria-haspopup": popup(), "aria-expanded": String(quickIs(w)), title: sayOf(kind)[1], onclick: stop(open) }, icon("chat"), h("span", null, sayOf(kind)[0])),
    ...(pair ? pairButtons(pair, c => stop(() => decide(w, c)), btn) : null) }, lat);
}
/** With root's signed box on, the page can't send for the person: Approve, Deny and Comment open the conversation with the box replying to the
 *  question, and the box's own Yes (held 0.6 s: a signed approve: of that post) and No answer it (the person, 11291600: "chat and premade yes no
 *  boxes that send signed yes no"). yn: "yes" or "no", the one pressed; "" for Comment, which shows neither. A row with no post of its own (a summary
 *  line) opens its conversation with the cursor in the box. */
function boxReply(w, opener, yn = "", g = target(w)) {
  if (g.th && document.documentElement.dataset.look === "a") return openConv(w, g, opener, yn);   // look A: the side panel, as unsigned; its box there is root's too (rootbox.js "side")
  const p = g.reply;
  if (p) { replyTo(p); if (yn) yesNoFor(p.th, p.id, yn === "no"); return; }
  // no agent post to reply to (a summary line, a status bar): its words go quoted over the box, and the dash attaches them once the signed
  // message posts (composer.js "loose"); before, the conversation opened with nothing to say what was answered (the person, 1201005353aa)
  if (g.th) { aimReply(g.th, null, g.quote || { who: g.focus ? focusName(g.focus) : threadTitle(g.th), where: "Needs you", text: w.text }, true, g.to); go("comms", g.th); focusComposer(); }
}
/** A line that asks for several approvals (CARDS): the way to its cards, and a note that says each is approved on its own card. */
function cardsButton(w, stop) {
  const th = target(w).th, why = "Each action has its own card in the conversation: approve each one there. One press here can't cover them.";
  return [th ? button("Open the cards", stop(() => go("comms", th)), { size: "s", cls: "dec-cards", icon: "check", title: why }) : null,
    h("span", { class: "dec-out-n meta", role: "note" }, tr(why))];
}
/** Done with root's signed box on (the person, 113016409f9c: "done should send the message in thread automatically saying it's done -- like a one
 *  line -- and then dismiss the card ... ideally dont make it bring up a whole separate page"). The page can't sign, so the card goes at once and
 *  the dash posts the line itself, as "dash", saying it was a button press (dash.py focus_do, later.done): to the agent that asked, when one did.
 *  A choice goes the same way, with its words (c.say), and the line says it is an answer and not an approval. With no agent's post to answer the
 *  line says what the card said, and is for the agent whose message in that conversation the row opens at (dash.py finds one when there is none). It
 *  is never a reply to that message: `opens` may be the closest match, not the one that asked. */
function doneNote(w, c) {
  c = pressed(c); const g = target(w), p = g.reply, o = p ? null : askPost(w), at = p || (o && o.th === g.th ? o : null), k = keyOf(w);
  const on = GOING.get(k), say = c ? c.say : "";
  if (on && on.say === say) return on.going;   // pressed again while the first is on its way: one press, one line in the conversation (122519346cce)
  DONE_ERR.delete(k);
  const fail = e => { DONE_ERR.set(keyOf(w), { c, err: String((e && (e.message || e)) || "no answer") }); if (c && c.at) emit({ foci: true }); else setLater(w, "back", null, true).catch(() => {}); };   // a card's row was never saved as put away
  const going = (c && c.at ? cardNote(w, c) : setLater(w, "moot", { done: true, ...(c ? { choice: c.say } : {}), done_th: g.th, reply: p ? p.id : null, to: at ? at.from : null, card: c ? null : settles(w, g.th), ...(p ? {} : { say: rowWords(w) }) }))
    .then(r => { if (r && r.err) fail(r.err); }, fail).finally(() => { if ((GOING.get(k) || {}).going === going) GOING.delete(k); });
  GOING.set(k, { say, going });
  return going;
}
/** The approval still waiting in the chat that Done on w settles, by its post's id, or null. Only when the row's own words ask for the approval and for nothing else, and so does its post: "Make an account at the print
 *  shop" stands on the post that also asks to approve the upload, and its Done closed that approval (12270438231c). It is the one the row's own post asks, else the one it opens at. */
function settles(w, th) {
  if (![rowWords(w), w.text].some(onApproval)) return null;
  const cs = pendingCards(th).filter(c => linesAsked(c.p) < 2 && stepsOn(c.p) !== false), c = [w.post, opensAt(w)].map(id => cs.find(x => x.p.id === id)).find(Boolean); return c ? c.p.id : null;
}
/** A press on a row that has its question card's choices: the row goes at once, and the answer goes the way a press on the card itself does (rich/choose.js send, dash.py answers). The row is
 *  saved as put away only once the answer is on the board: saved together, a refused answer with the page closed by then took the question off the list with nobody told. */
function cardNote(w, c) {
  cardSays(c, { busy: true });
  const sent = post("/api/focus", { answers: { th: S.byId[c.at].th, post: c.at, picks: c.picks } }).then(r => { if (r && r.ok === false) throw Error(r.error || "no answer"); cardSays(c, { sent: (r && r.said) || "sent" }); return r; })
    .catch(e => { cardBack(c); throw e; });
  setLater(w, "moot", null, false, sent).catch(() => sent.then(() => putAway({ w }), () => {}));   // answered, but not saved as put away: that is tried again
  return sent;
}
const GOING = new Map();   // keyOf(w) -> {say, going}: the Done or choice still being saved; Bring back clears it
/** A Done or a choice whose line couldn't post: the card comes back with this error and Retry (a choice: its buttons again) (aabe2, 113017565b68: not a silent catch). */
export const doneErr = w => DONE_ERR.get(keyOf(w));   // a press that couldn't be posted: its line stays open (views/yours.js)
const DONE_ERR = new Map();   // keyOf(w) -> {c, err}: the choice, if it was one, and the error text
/** The signed card's buttons. Approve and Deny, for a yes/no whose post an agent wrote, open root's box on it. One with no such post (a summary line, an ask that
 *  the person's own message stands for) has nothing there for the box to sign: its Yes quoted the line over the box and stopped (the person, 1201005353aa:
 *  "approval buttons dont work sometimes"; J22, 12251751e723). It has Yes and No, never Approve, and a press goes as a choice's does: the answer, and no approval. */
function signedBar(w, panel) {
  // clicks are delegated (core/dom.js delegate): e.currentTarget is the document, so the button comes as n; it is the panel's opener and focus-back
  const stop = fn => (e, n) => { if (e) { e.stopPropagation(); e.preventDefault(); } fn(e, n); };
  const g = target(w), out = outFor(w, rowText(w)), kind = out.length ? "out" : needKind(w), rw = kind === "yn" ? rowWord(w) : null;
  // while a post it names is still on its way (the older board is read last), Approve, which only opens the box: a Yes that turned into it as the post landed had answered without the approval asked there
  const known = S.history && [w.post, opensAt(w)].every(id => !id || S.byId[id]);
  const pair = kind === "choice" ? pairOf(w) : kind === "yn" && !rw && !g.reply && known ? [YES, NO] : null, yn = kind === "yn" && !pair && (!!rw || boxTakes(g.th));
  // the post a No answers: the row's own, or the one that asks for its root word
  const p = g.reply || (rw && rw.p), no = p && !g.reply ? { ...g, th: p.th, reply: p, quote: null, to: null } : g;
  const derr = DONE_ERR.get(keyOf(w)), says = yn && asksYes(rowWords(w), answerOf(w));
  const btn = panel ? { size: null } : { size: "s" }, on = panel && yn && p ? yesNoSay(p.th, p.id) : "", box = (yn, at) => stop((e, n) => boxReply(w, n || (e && e.target), yn, at));
  // Approve where the box has no Yes for this post (it names money, say): root's page for the post itself, in one step, as for a post with a line of its own
  const q = yn && !rw ? g.reply : null, given = rw ? approvalState(rw.p) : q ? approvalState(q) : "", whole = q && !boxYes(q);
  return lay(panel, { "data-signed": "", "data-kind": kind }, {
    lead: [moveErr(w),
      derr ? h("span", { class: "dec-st", role: "status", "data-state": "failed" }, icon("info"), h("span", null, derr.c ? `Couldn't post ${derr.c.label}: ${derr.err}` : `Couldn't post Done: ${derr.err}`)) : null,
      out.length ? outButtons(out) : null, kind === "cards" ? cardsButton(w, stop) : null],
    rows: kind === "choice" && !pair ? choiceRows(w, c => stop((e, n) => typedElsewhere(w, c, n || (e && e.target)) || doneNote(w, c)), { onclick: box(""), attrs: { "data-key": "say", title: "Write your own answer" } }) : null,
    yes: on || given ? null : yn ? (rw ? button("Approve", stop(() => openApproval(rw.th, rw.a)), { ...btn, cls: "dec-yes", icon: "check", title: wordTitle(rw) })
      : button(says ? "Yes" : "Approve", whole ? stop((e, n) => { if (!openPostApproval(q)) boxReply(w, n || (e && e.target), "yes"); }) : box("yes"), { ...btn, cls: "dec-yes", icon: "check", title: whole ? wordTitle({ a: rowWords(w) }) : "Then press Yes in the message box and hold it" }))
      : kind === "todo" ? button(derr ? "Retry" : "Done", stop(() => doneNote(w)), { ...btn, cls: "dec-done", icon: "check", title: "Done: tells the conversation you've done it and clears this" }) : null,
    no: given ? approvedSay(given) : on ? h("span", { class: "qp-say", role: "status" }, on) : yn ? button(says && !rw ? answerNo() : "Deny", box("no", no), { ...btn, cls: "dec-no", icon: "close", title: "Then press No in the message box" }) : null,
    say: h("button", { type: "button", class: "btn dec-say cm-need-a", "data-size": "s", title: sayOf(kind)[1], onclick: box("") }, icon("chat"), h("span", null, sayOf(kind)[0])),
    ...(pair ? pairButtons(pair, c => stop(() => doneNote(w, c)), btn) : null) }, laterButtons(w));
}
/** The decision sent from w's row, or null: {yes, state: "sending"|"sent"|"failed", err, retry}. Once sent it puts the item away, once. */
export function decided(w) {
  const k = keyOf(w); let d = DEC.get(k);
  if (d && d.it.state !== "sent" && !OUT.includes(d.it)) { DEC.delete(k); d = null; }   // discarded, taken back to edit, or gone to another tab
  if (!d) { const it = answerFor(k); if (!it) return null;
    if (it.away) return { yes: it.dec.yes, state: "sending", err: "", retry: () => {}, undo: () => {} };
    d = follow(k, { yes: it.dec.yes, it, w, put: false }); }
  const state = notSent(d.it) ? "failed" : d.it.state === "sent" ? "sent" : "sending";
  if (state === "sent") putAway(d);
  return { yes: d.yes, state, err: d.it.err || "", retry: () => { actions.retry(d.it); emit({ foci: true }); },
    undo: async () => { if (await actions.takeBack(d.it)) DEC.delete(k); emit({ foci: true }); } };
}

/** The agent's post the row opens at (core/needs.js opensAt), once it is read in: the question the panel shows, and the first place its word is looked for. Which post an answer
 *  replies to stays with `post`: `opens` may be the closest match, not a post the ask names. */
const askPost = w => { const o = S.byId[opensAt(w)]; return o && agentish(o.from) ? o : null; };
/** Where a row is answered and how: {th, reply, to, quote, focus, post}. A row whose own post an agent wrote answers that post, a card's line that took a file row's post too (needs.js
 *  saidBySummary), so Approve and Comment reach the agent that asked (the person, 1201005353aa). Any other is answered in the conversation it opens in (needs.js opensIn), the one that shows
 *  its buttons: a card's line opened one chat and its Yes was posted in another. Its words go quoted, to the project itself only where the line names no conversation and opens in the project's own. */
function target(w) {
  const f = w.focus ? focusById(w.focus) : null, p = w.post && S.byId[w.post], q = p && agentish(p.from) ? p : null, th = q ? q.th : opensIn(w);
  if (q || w.src !== "summary") return { th, reply: q, to: null, quote: null, focus: f, post: q || askPost(w) || p || null };
  return { th, reply: null, to: f && th === w.th && !namedIn(w).length ? f.id : null, quote: { who: f ? focusName(f) : (lookA() ? "Project" : "Focus"), where: "Needs you", text: w.text }, focus: f, post: askPost(w) };
}

function send(el) {
  const text = el.value.trim(); if (!text || !Q.w) return;
  const g = target(Q.w);
  const it = answer(g.th, text, { reply: g.reply, to: g.to, quote: g.quote });
  Q.sent.push(it); el.value = ""; refresh();
}

const who = p => (p.from === "person" ? "You" : p.from);
function msg(p, cls, reply) {
  return h("li", { class: ["qa-p", cls], "data-key": p.id, "data-me": p.from === "person" ? "" : null },
    h("div", { class: "qa-pm" }, h("b", null, who(p)), cls === "qa-ask" ? h("span", { class: "qa-mark" }, reply ? "The message" : "The question") : null, when(p.t)),
    h("div", { class: "qa-pb" }, markdown(displayText(p))));
}
const stateWord = it => (it.state === "failed" ? "Couldn't send" : it.state === "sent" ? "Sent" : "Sending…");

/** The panel, or null when none is open. Rendered by the home and the focus page (views/comms.js frame, views/focus.js). */
export function quickPanel(update) {
  Q.update = update;
  const w = Q.w; if (!w) return null;
  const g = target(w), d = S.threads.get(g.th), posts = d ? d.posts : [];
  const reading = !S.fresh && !posts.length;
  const at = g.post ? posts.indexOf(g.post) : -1;
  // Above the question: the BEFORE messages before it; below it, everything since, so an answer sent here lands under it.
  // A summary line or a bar line has no post: it splits at its time (11081336a101: a sent answer jumped above the
  // question and looked lost). With no time either, the last BEFORE messages go above.
  const asked = askedAt(w), cut = at >= 0 ? at : asked ? (i => (i < 0 ? posts.length : i))(posts.findIndex(p => p.t > asked)) : posts.length;
  const before = posts.slice(Math.max(0, cut - BEFORE), cut);
  const after = posts.slice(at >= 0 ? at + 1 : cut);
  const reply = w.src === "reply";   // Reply on a focus page's For you here (views/focus.js): a message, not something waiting
  const where = g.focus && !reply ? focusName(g.focus) : threadTitle(g.th);
  const head = w.src === "summary" ? (lookA() ? "From the project summary" : "From the focus summary") : reply ? "Reply" : !lookA() ? "Waiting on you" : waitKind(w) === "thoughts" ? "Your thoughts wanted" : "Blocked on you";
  const pending = Q.sent.filter(it => !(it.id && S.byId[it.id]) || it.state !== "sent");
  const done = Q.sent.some(it => it.state === "sent");
  const qtext = g.post ? mdPlain(displayText(g.post)).replace(/^(@\S+\s+)+/, "").replace(/\s+/g, " ").trim() : rowWords(w);
  const long = qtext.length > LONG;
  const by = g.post ? [reply ? "From " : "Asked by ", g.post.from === "person" ? "you" : agentRef(g.post.from, { dot: false, pill: true }), " · ", when(g.post.t)]
    : asked ? ["Since ", when(asked)] : [];
  return h("div", { class: "qa-wrap", "data-key": "qa" },
    h("div", { class: "scrim qa-scrim", "data-dim": "", "aria-hidden": "true", onclick: () => closeQuick() }),
    h("aside", { class: "qa", role: "dialog", "aria-modal": "false", "aria-labelledby": "qa-q", "data-key": "qa:" + keyOf(w), "data-src": w.src,
      onkeydown: e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); closeQuick(); } } },
      h("div", { class: "qa-grab", "aria-hidden": "true" }),
      // The question heads the panel and names the dialog (review 110814055a7a: it sat below the context under a generic heading).
      h("header", { class: "qa-hd" },
        h("div", { class: "qa-ht" },
          h("p", { class: "qa-k" }, h("span", { class: "qa-kw" }, head), " · ", h("span", { class: "qa-src", title: where }, where)),
          h("h2", { id: "qa-q", class: "qa-q", "data-clamp": long && !Q.full ? "" : null }, pills(qtext)),
          long ? button(Q.full ? "Show less" : reply ? "Show the whole message" : "Read more", () => { Q.full = !Q.full; refresh(); }, { size: "s", kind: "quiet", cls: "qa-more" }) : null,
          by.length ? h("p", { class: "meta qa-by" }, ...by) : null),
        button("Close", () => closeQuick(), { kind: "icon", icon: "close", cls: "qa-x", title: "Close (Esc)" })),
      h("div", { class: "qa-body" },
        reading ? h("p", { class: "meta qa-note", role: "status" }, "Reading the conversation…") : null,
        !reading && before.length ? h("ol", { class: "qa-ctx", "aria-label": "Before the question" }, before.map(p => msg(p))) : null,
        !reading && !posts.length ? h("p", { class: "meta qa-note" }, w.src === "summary" ? (lookA() ? "This project has no conversation yet. Your answer starts it, and reaches whoever looks after the project." : "This focus has no conversation yet. Your answer starts it, and reaches whoever looks after the focus.") : "No messages here yet. Your answer starts the conversation.") : null,
        g.post ? h("ol", { class: "qa-ctx", "aria-label": reply ? "The message" : "The question" }, msg(g.post, "qa-ask", reply)) : null,
        after.length ? h("ol", { class: "qa-ctx", "aria-label": reply ? "Since the message" : "Since the question" }, after.map(p => msg(p))) : null,
        pending.length ? h("ul", { class: "qa-out", "aria-live": "polite" }, pending.map(it => h("li", { class: "qa-o", "data-key": "o" + it.lid, "data-state": it.state },
          h("p", { class: "qa-ot" }, it.text),
          h("p", { class: "meta qa-os" }, stateWord(it), it.state === "failed" && it.err ? ": " + it.err : "",
            it.state === "failed" && !it.boxed ? button("Retry", () => { actions.retry(it); refresh(); }, { size: "s", cls: "qa-retry" }) : null)))) : null),
      h("div", { class: "qa-f" },
        h("textarea", { class: "input qa-in", "data-key": "in:" + keyOf(w), rows: 3, placeholder: done ? "Add something…" : reply ? "Your reply…" : "Your answer…", "aria-label": reply ? "Your reply" : "Your answer",
          onkeydown: (e, n) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !phone()) { e.preventDefault(); send(n || e.target); } } }),
        h("div", { class: "qa-fa" },
          h("a", { class: "btn qa-open", href: postHref(g.th, g.post && g.post.th === g.th ? g.post.id : ""), onclick: () => { Q.w = null; Q.opener = null; Q.sent = []; refresh(); } }, "Open the conversation"),
          ...(reply ? [] : laterButtons(w)),
          button("Send", e => send(e.target.closest(".qa").querySelector(".qa-in")), { kind: "primary", cls: "qa-send" })))));
}
