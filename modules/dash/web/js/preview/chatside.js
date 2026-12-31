// The part of the panel beside a chat that says how the work stands (the person, 12-21: it is hard to keep track of progress in a chat, and the project
// page's bullets are the part that works). From the top: what waits on you; then three lines of its status, each with the time it last changed: the one that
// says where it stands ("Waiting: ..."), then the ones new since your last look, then the oldest. One closed row holds the rest (their pick, 12260309e85d):
// the other lines with Reply, who is on it now (Interrupt, Stop), its jobs, its side chats and what it is part of (1223110433d2: a second panel under the
// head's ⋯ had those). Its files and links follow (preview/files.js), then the messages that came after the status. A part with nothing in it is not drawn, so the panel takes the shape of the work.
import { h, mount, selecting } from "../core/dom.js";
import { S, heldStill } from "../core/store.js";
import { firstSentence, mdPlain, fenceWords } from "../core/format.js";
import { displayText, inConversation, isAgent, oneAsk, askOn } from "../core/model.js";
import { lookA } from "../ui/looka.js";
import { waitsIn, waitOf, openHere, opensAt, waitKind } from "../core/needs.js";
import { openFor } from "../ui/threadmeta.js";
import { chatAsks } from "../ui/askcard.js";
import { flat, lineText, topicOf, liveAgo, sideParts } from "../views/comms.js";
import { exact } from "../ui/when.js";
import { jobNotice } from "../ui/message.js";
import { button } from "../ui/kit.js";
import { leaveSheet } from "../ui/preview.js";
import { lookedAt, sideOn } from "../ui/chatlook.js";
import { toldList } from "./told.js";
import { appsPart } from "./apps.js";

const LONG = 320, SHORT = 60, LATEST = 3, GRACE = 3 * 6e4, LINES = 3;
// The topic of the line that says where the work stands, which agents write last.
const PROMISE = /^(?:waiting|next)$/i, NEWER = 6e4;
const STATE = /^(?:waiting|blocked|needs the person|next|done|told to stop)$/i, UNFOLDED = new Set();
// Notes agents leave for each other in a line: a wait's command and a step's check.
function clean(t) {
  t = t.replace(/^\s*(?:[-*•]\s+)/, "").replace(/\s*\bwhen:\s*`[^`]*`/g, "");
  for (let i; (i = t.search(/\(check:/i)) >= 0;) { let d = 0, j = i; for (; j < t.length; j++) { if (t[j] === "(") d++; else if (t[j] === ")" && !--d) break; } t = t.slice(0, i).trimEnd() + t.slice(j + 1); }
  return t.trim();
}
// A paragraph as bullets, a sentence each; a short one stays with the one before it.
function split(t) {
  const out = [];
  for (const s of t.split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9@#`])/)) {
    if (out.length && (s.length < SHORT || out.at(-1).length < SHORT) && out.at(-1).length + s.length < LONG) out[out.length - 1] += " " + s; else out.push(s);
  }
  return out;
}
/** A status as {intro, items: [{text, at, more}]}: what the conversation is about, then a bullet a line. more: it goes on from the one above. */
export function bulletsOf(r) {
  const raw = String((r && r.text) || "").split("\n"), at = (r && r.line_at) || []; let n = -1, intro = "";
  const lines = [];
  for (const l of raw) { if (!l.trim()) continue; n++; const text = clean(l); if (text) lines.push({ text, at: (at[n] || r.at || 0) * 1e3 }); }
  if (lines.length > 1 && !topicOf(lines[0].text) && lines[0].text.length <= LONG) intro = lines.shift().text;
  const items = lines.flatMap(l => (lines.length === 1 && !intro) || l.text.length > LONG ? split(l.text).map((text, i) => ({ text, at: l.at, more: i > 0 })) : [l]);
  return { intro, items };
}

// What a message says, in a line or two: its first sentence, and the next where that one is only a lead-in ("Here's the shops list.").
function gist(text) {
  let t = mdPlain(fenceWords(String(text || "").replace(/^[ \t`]*yes:.*$/gmi, "")).replace(/!?\[([^\]\n]+)\]\([^\s)]+\)/g, "$1")).replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "").replace(/\s+/g, " ").trim(), out = "";
  while (t && out.length < SHORT) { const s = firstSentence(t); if (!s || (out && out.length + s.length > 200)) break; out += (out ? " " : "") + s; const i = t.indexOf(s); if (i < 0) break; t = t.slice(i + s.length).trim(); }
  return out;
}
const time = t => (t ? h("time", { class: "cs-at", datetime: new Date(t).toISOString(), title: exact(t) }, liveAgo(t)) : null);
const sec = (key, title, ...body) => h("section", { class: "cs-sec", "data-key": key, "aria-label": title || null }, title ? h("h3", { class: "pf-h", "aria-level": "2" }, title) : null, ...body);
// The reader is the person: the agent's "Needs the person: ..." reads "Needs you: ..." here, as the head's state does.
const THEM = /^(\**)Needs the person(?=\**:)/i;
const bullet = (l, key) => h("li", { "data-key": key }, h("span", { class: "cs-t", "data-content": "" }, lineText(l.text.replace(THEM, "$1Needs you"))), " ", l.more ? null : time(l.at), l.since ? [" ", h("span", { class: "cs-at cs-since" }, "You wrote after this")] : l.newer ? [" ", h("span", { class: "cs-at cs-newer" }, "A newer message came after this")] : null);
// A line that waits on you ("Waiting for you: your spending limit"). Its agent takes it off when it next writes the status, which can be a long job later: until then the line says you have written since.
const ON_YOU = /^(?:(?:waiting|blocked):? (?:for |on )?(?:you|your|the person)\b|needs (?:you|the person)\b)/i;
const yours = th => (((S.threads.get(th) || {}).posts || []).findLast(x => x.from === "person" && !x.ev) || {}).t || 0;

/** The newest messages: all there is without a status, and what the status can't know yet when they came after it. A chat of a few messages has them all in view, so they are not said twice. */
function latestOf(th, r, titled, p) {
  const all = ((S.threads.get(th) || {}).posts || []).filter(x => !x.ev); if (all.length <= LATEST) return null;
  const latest = all.filter(x => isAgent(x.from) && !jobNotice(x) && (!r || !r.at || x.t > r.at * 1e3 + GRACE)).slice(-LATEST).reverse().map(x => ({ x, text: gist(displayText(x)) })).filter(l => l.text);
  return latest.length ? sec("latest", titled ? "Messages since" : "Latest messages", h("ul", { class: "cs-list" }, latest.map(({ x, text }) => h("li", { "data-key": "p:" + x.id },
    h("button", { type: "button", class: "cs-t cs-go", title: "Show this message in the conversation", "data-content": "", onclick: () => p.jump(x.id) }, flat(lineText(text, { topic: false }))), " ", time(x.t))))) : null;
}
/** The parts of the panel: {top, end}, over the files and under them. */
function parts(th) {
  const r = (S.threadStatus || {})[th], base = lookedAt(th), p = sideParts(th), out = [];
  // on a phone this panel is a sheet over the chat: it goes, so the message it shows is there to read
  const jump = p.jump; p.jump = id => { leaveSheet(); jump(id); };
  const { intro, items } = r && r.text ? bulletsOf(r) : { intro: "", items: [] };
  const wrote = yours(th); for (const l of items) l.since = !l.more && l.at > 0 && wrote > l.at && ON_YOU.test(mdPlain(l.text).trim());
  const isNew = l => base > 0 && l.at > base, si = items.findLastIndex(l => STATE.test((topicOf(l.text) || {}).key || ""));
  // A line that promises ("Next: a first picture within the hour") stays until its agent writes the status again (the same words written again count: r.at, not the line's own time); a message that came after it may have kept the promise (run 8), so the line says one came.
  const wroteOn = (((S.threads.get(th) || {}).posts || []).findLast(x => !x.ev && isAgent(x.from) && !jobNotice(x)) || {}).t || 0;
  if (si >= 0 && !items[si].since && items[si].at > 0 && wroteOn > Math.max(items[si].at, (r.at || 0) * 1e3) + NEWER && PROMISE.test((topicOf(items[si].text) || {}).key || "")) items[si].newer = true;
  let sn = si < 0 ? 0 : 1; while (sn && items[si + sn] && items[si + sn].more) sn++;   // a long one is several bullets: they stay together
  const others = si < 0 ? items : items.filter((_, i) => i < si || i >= si + sn);
  const lines = [...(si < 0 ? [] : items.slice(si, si + sn)), ...others.filter(isNew), ...others.filter(l => !isNew(l))];
  const cut = lines.length > LINES + 1 ? LINES : lines.length, under = lines.slice(cut);   // one line alone isn't worth a row that hides it
  const list = ls => h("ul", { class: "cs-list" }, ls.map(l => bullet(l, "l:" + l.text.slice(0, 80))));
  const about = intro ? h("p", { class: "cs-intro", "data-key": "intro", "data-content": "" }, lineText(intro)) : null;
  if (about && !lines.length) out.push(about);
  if (lines.length) out.push(sec("stands", "Where it stands", list(lines.slice(0, cut))));
  const more = [], names = [];   // the closed row: what is in it, and what it says it holds
  if (about && lines.length) more.push(about);
  if (under.length) { more.push(sec("rest", null, list(under))); names.push(`${under.length} more lines`); }
  if (p.reply && (intro || items.length)) more.push(h("p", { class: "meta cs-reply", "data-key": "reply", title: p.by || null }, p.age, button("Reply", () => { leaveSheet(); p.reply(); }, { kind: "quiet", size: "s", title: "Reply about this summary" })));

  // What waits on you here: every row the Needs you list has for this conversation, then what the card over the messages holds. An ask you put away, or that the look found over, stays
  // off here too, and one whose line was closed goes by the list's own rule, so this and the chat's top agree. Until the half-hour summary is in, the chat's own open asks stand in for
  // the list's rows, read or not (needs.js openHere). Show goes where the list's row goes (needs.js opensAt): a row from the asks register has your own older message as its post.
  const w = waitOf(th), rows = waitsIn(th), own = openHere(th), o = own ? null : openFor(th), asks = [], shown = x => x.where === "now" || x.where === "older", postsOf = r => [r.post, r.opens, ...(r.alt || []).flatMap(a => [a.post, a.opens])];
  const away = new Set(rows.filter(x => !shown(x)).flatMap(x => postsOf(x.w))), put = (id, text, t, act = text) => { const k = act.replace(/\W+/g, " ").trim().toLowerCase().slice(0, 60); if (k && !asks.some(a => a.k === k || (id && a.id === id) || oneAsk(askOn([a.id], a.act), askOn([id], act)))) asks.push({ k, id, text, t, act }); };
  for (const x of rows) if (shown(x)) { const s = clean(mdPlain(x.say || x.text)); put((x.st && x.st.post && x.st.post.id) || opensAt(x.w) || null, s, x.t, x.src === "live" && !x.say ? s.replace(/^[^:]{0,60}:\s*/, "") : s); }   // act: without the agent's name, which made any two asks of one agent read as one
  for (const x of own ? own.map(r => r.st.post) : o ? o.items.slice(0, 4) : []) if (!away.has(x.id)) put(x.id, clean(mdPlain((/for you\W*:\W*(.+)/i.exec(x.text) || [])[1] || "")), x.t);
  // The list's own name for it, so the panel and the list say the same.
  const name = !lookA() ? "Waiting on you" : asks.length === 1 && w && w.where && waitKind(w.w) === "thoughts" ? "Your thoughts wanted" : "Blocked on you";
  const waits = !(asks.length && !chatAsks(th).length) ? null : (sec("waits", name, h("ul", { class: "cs-list cs-waits" }, asks.map(a => h("li", { "data-key": "w:" + a.k },
    h("span", { class: "cs-t", "data-content": "" }, lineText(a.text, { topic: false }), a.id && (S.byId[a.id] || {}).th === th ? [" ", button("Show", () => p.jump(a.id), { kind: "quiet", size: "s", cls: "cs-show", title: "Show this message in the conversation" })] : null), " ", time(a.t))))));

  const held = (key, title, ...body) => { more.push(sec(key, title, ...body)); names.push(title); };
  if (p.on.length) held("on", "On it now", h("div", { class: "cs-on" }, p.on));
  if (p.jobs) held("jobs", "Jobs", p.jobs);
  if (p.chats) held("chats", "Side chats", ...p.chats);
  if (p.parent) more.push(sec("parent", null, p.parent));
  const titled = !!(items.length || intro), latest = latestOf(th, r, titled, p);
  if (latest && !titled) out.push(latest);   // with no status they are the account of the work, so they lead
  if (names.length) out.push(h("details", { class: "cs-fold cs-more", "data-key": "more", open: UNFOLDED.has(th) ? "" : null, ontoggle: (e, n) => { if (e.target !== n) return; if (n.open) UNFOLDED.add(th); else UNFOLDED.delete(th); } },
    h("summary", { onclick: (e, n) => { if (n.parentNode.open) UNFOLDED.delete(th); else UNFOLDED.add(th); } }, names.flatMap((t, i) => [i ? " · " : null, h("span", null, t)])), h("div", { class: "cs-in-fold" }, more)));
  else { if (about && lines.length) out.unshift(more.shift()); out.push(...more); }   // nothing to fold: what it is about leads, as it did
  if (waits) out.unshift(waits);
  // What its agents were told, decided and were stopped on: last, so nothing above it moves when the counts arrive.
  const redraw = () => { for (const b of document.querySelectorAll(".cs[data-th]")) if (b.dataset.th === th) drawSide(b, th); };
  const told = toldList(th, { time, jump: p.jump, redraw }), apps = appsPart(th, { redraw });   // apps: the owner's switch for reading their mail, files and calendar (E456)
  const end = [latest && titled ? latest : null, apps ? sec("apps", "Connected apps", apps) : null, told ? sec("told", "How the agent worked", told) : null].filter(Boolean);
  return { top: out, end: end.length ? end : null, mark: p.mark };
}

/** The bullets of the conversation shown, or null where the panel keeps to its files (a shared link, a limited sign-in, no conversation). */
export function chatSide(th) {
  if (!th || !sideOn()) return null;
  const box = h("div", { class: "cs", "data-th": th }); drawSide(box, th); return box;
}
export function drawSide(box, th) {
  if (heldStill(() => drawSide(box, th), box)) return;   // feedback is open: a shorter status drawn under it moved the panel to its top in the picture (12231311ede6)
  const body = box.parentElement, pv = box.closest(".pv"), end = body && body.querySelector(":scope>.cs-end"), at = selecting() && getSelection().anchorNode;
  if (at && (box.contains(at) || (end && end.contains(at)))) return;   // words you are selecting stay put
  const p = inConversation(th, () => parts(th));
  mount(box, h("div", { class: "cs-in" }, p.top));
  box.toggleAttribute("data-empty", !box.querySelector(".cs-sec,.cs-intro"));
  if (end) mount(end, h("div", { class: "cs-in" }, p.end));
  const st = pv && pv.querySelector(".pv-h .cs-st"); if (st) mount(st, h("span", null, p.mark));   // the state, by the panel's name: the head's own row gives way to it (chat.css)
}
