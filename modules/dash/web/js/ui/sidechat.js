// Side chats (the person, 11251257161d): ask about one part of a conversation without leaving it. Highlight words, draw a box
// over part of a message, or right-click a message, and a side chat opens in the side panel (preview.js), the way a comment
// opens beside a document. Each one is a /btw side thread (dash.py BTW: a fresh agent that reads the main conversation, answers
// there and touches nothing), so the main conversation and its agent never see it. What was asked about stays marked in the
// chat: the words highlighted, a box drawn round them, and a numbered pin at the message's edge that opens that side chat.
//
// Where a mark sits is kept in this browser (localStorage "sc.anchors": the post, the offset and the words), and the first
// message of the side thread carries the quote too, so another browser still shows the pin and the quote, finding the words again.
import { h, tr, morph } from "../core/dom.js";
import { S, subscribe, emit, can, jget, OUTSIDE, heldStill, streamDrafts } from "../core/store.js";
import { threadHref } from "../core/router.js";
import { displayText, btwText, btwParent, threadTitle, postSource, inConversation } from "../core/model.js";
import { ago, short, clock, dayName, now, MIN } from "../core/format.js";
import { button, icon } from "./kit.js";
import { jump, message, messageHead, messageReceipt, localMessage, draftMessage, marksSig } from "./message.js";
import { shownByAsk } from "./pick.js";
import { composer, sideKey, sideTail, releaseSide, outFor, outSig, actions, dropZone, moveDraft } from "./composer.js";
import { openPreview, closePreview, previewKey, headEnd, panelLink } from "./preview.js";
import { textOf, selected, askQuote } from "../rich/ask.js";
import { confirm } from "./dialog.js";
import { markdown } from "./markdown.js";
import { sigOf } from "../rich/math.js";

const app = () => !!(S.app && S.app.app);
// Look A (looka.js) draws the panel as a plain chat: no numbered badges, no help blocks (the person, 11281459d01a: "Should be like a real chat").
const LA = () => document.documentElement.dataset.look === "a";
const hashThread = () => { const m = /^#comms\/([^/?]+)/.exec(location.hash); return m ? decodeURIComponent(m[1]) : null; };
/** The main conversation on screen, if side chats can be opened from it here. */
export const here = () => { const th = hashThread(); return th && app() && can("post") && !btwParent(th) ? th : null; };

// ---- the side chats of a conversation, and what each is about ----
const firstT = th => { const d = S.threads.get(th); return (d && (d.first || (d.posts[0] && d.posts[0].t))) || 0; };
/** main's side chats, oldest first: side chat 1 is the first one asked. */
// dash.py cuts the parent's name in a side thread's name to 90 characters and root's box to 55, so a longer one matches by its start
// (a signed side question's first post carries the whole name, and btwParent reads it).
const ofMain = (t, main) => { const p = btwParent(t); return p === main || (!!p && ((main.length > 90 && p === main.slice(0, 90)) || (main.length > 55 && p === main.slice(0, 55)))); };
export const sideChats = main => [...S.threads.keys()].filter(t => ofMain(t, main) && !gone(t)).sort((a, b) => firstT(a) - firstT(b));

// Resolve and Delete (the person, 11281131e5a7 post 1129141000e5), kept in this browser beside the marks (localStorage "sc.state",
// as "sc.anchors"): a resolved side chat draws no mark and no pin and sits under Resolved in the list, where it can be reopened;
// a deleted one leaves the list and the chat. The board's posts stay as they are: posts are history.
// A question asked in a resolved side chat after it was resolved opens it again.
const SKEY = "sc.state";
const ST = (() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })();
const saveState = () => { try { localStorage.setItem(SKEY, JSON.stringify(ST)); } catch (e) {} };
function gone(th) { return !!ST[th] && ST[th].s === "deleted"; }
const askedT = th => { const d = S.threads.get(th), ps = d ? d.posts : []; for (let k = ps.length - 1; k >= 0; k--) if (ps[k].from === "person") return ps[k].t || 0; return 0; };
export function resolved(th) { const x = ST[th]; return !!x && x.s === "resolved" && !(askedT(th) > x.t); }
function setState(th, s) {
  if (s) ST[th] = { s, t: Date.now() }; else delete ST[th];
  saveState();
  if (cur) cur.sig = "";
  emit("sidechat");   // the panel, the marks and the conversation head's count of side chats draw again
  paint();
}
/** Resolve side chat th: its mark and pin go, and it waits under Resolved in the list. */
export const resolveSideChat = th => setState(th, "resolved");
export const reopenSideChat = th => setState(th, null);
/** Delete side chat th, after a confirm: out of the list and the chat (its posts stay on the board). */
export function deleteSideChat(th, main = btwParent(th)) {
  const f = firstOf(th), q = f && f.q ? short(f.q.split("\n")[0], 80) : null;
  confirm({ title: tr("Delete this side chat?"), ok: "Delete", kind: "danger",
    body: [q ? h("p", null, "“" + q + "”") : null, "It leaves the list of side chats, and its mark leaves the chat. The messages stay on the board."],
    onOk: () => {
      const open = cur && cur.it.chat === th;
      delete AN[th]; saveAnchors(); RCACHE.delete(th);
      setState(th, "deleted");
      if (open && main) openSideList(main);
    } });
}

const KEY = "sc.anchors", KEEP = 400;
const AN = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
function saveAnchors() {
  const ks = Object.keys(AN);
  if (ks.length > KEEP) ks.sort((a, b) => (AN[a].t || 0) - (AN[b].t || 0)).slice(0, ks.length - KEEP).forEach(k => delete AN[k]);
  try { localStorage.setItem(KEY, JSON.stringify(AN)); } catch (e) {}
}
// The first message of a side chat: the question, then a quote of what it is about (quoteBlock).
const HEAD_RE = /\n\n> (Highlighted in|Boxed in|About) (.+?)'s message ([0-9a-f]{6,20}):\n((?:>[^\n]*(?:\n|$))*)\s*$/;
const KINDS = { "Highlighted in": "text", "Boxed in": "box", "About": "msg" };
const HEADS = { text: "Highlighted in", box: "Boxed in", msg: "About" };
const FIRST = new Map();   // post id + length -> {q, kind, who, post, quote}
/** What the first message says: the question, and what it quotes. */
function firstOf(th) {
  const d = S.threads.get(th), p = d && d.posts[0];
  if (!p) return null;
  // a question signed in root's box has no quote under it: what it is about is in the post's own fields (side_of, reply_to, highlight)
  const on = p.side_of && p.reply_to ? S.byId[p.reply_to] : null;
  const k = p.id + ":" + (p.text || "").length + (on ? ":on" : "");
  if (FIRST.has(k)) return FIRST.get(k);
  const t = displayText(p), m = p.side_of ? null : HEAD_RE.exec(t);
  const out = m ? { q: btwText(t.slice(0, m.index)).trim(), kind: KINDS[m[1]], who: m[2], post: m[3], quote: m[4].split("\n").map(l => l.replace(/^> ?/, "")).join("\n").trim() }
    : p.side_of && p.reply_to ? signedFirst(p, t, on, AN[th])
    : { q: btwText(t).trim(), kind: null, who: null, post: null, quote: "", signed: !!p.side_of };
  FIRST.set(k, out);
  return out;
}
function signedFirst(p, t, on, kept) {
  const kind = kept && kept.kind ? kept.kind : p.highlight ? "text" : "msg";
  const all = !p.highlight && kind === "msg" && on ? displayText(on).trim() : "";
  return { q: btwText(t).trim(), kind, who: on ? whoOf(on) : (kept && kept.who) || "", post: p.reply_to, quote: p.highlight || (all.length > 600 ? all.slice(0, 600).trimEnd() + " …" : all), signed: true };
}
/** Where a side chat's mark is: the one this browser kept, else the post its first message quotes. */
function anchorOf(th) {
  if (AN[th]) return AN[th];
  const f = firstOf(th);
  return f && f.post ? { kind: f.kind, post: f.post, raw: f.kind === "msg" ? "" : quoteRaw(f.quote) } : null;
}
/** The words to find for a quote: a formula is quoted as its LaTeX, which the chat doesn't show as such, so it becomes a gap the words on either side are found around. */
export const quoteRaw = q => q.replace(/＠/g, "@").replace(/\$\$?[^$]*\$\$?/g, GAP).replace(/\s+/g, " ").trim().slice(0, 400);
const whoOf = p => (p.from === "person" ? "your" : p.from + "'s");
/** Whose message a side chat is on, as its head says it: no agent codes outside a pill (the person, 11281131e5a7). */
const whose = who => (who === "your" || who === "the person" || who === "person" ? "your message" : "the agent's message");

// ---- the text of a message, as offsets: what a mark holds on to ----
const SKIP = "button,input,textarea,.rc-bar,.rc-tools,.rc-fig-note,svg,.katex-mathml,annotation,style,script,.sc-in,.ink-over,.ink-sheet-h";
export const bodyOf = art => art && (art.querySelector(".msg-b .md") || art.querySelector(".msg-b") || art.querySelector(".md"));
function texts(root) {
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  let n, at = 0;
  while ((n = w.nextNode())) { out.push({ n, at }); at += n.nodeValue.length; }
  return out;
}
/** A range's place in a message: {at, len, raw}. */
function offsets(r, root) {
  let a = -1, z = -1, raw = "";
  for (const { n, at } of texts(root)) {
    if (!r.intersectsNode(n)) continue;
    const s = n === r.startContainer ? r.startOffset : 0, e = n === r.endContainer ? r.endOffset : n.nodeValue.length;
    if (e <= s) continue;
    if (a < 0) a = at + s;
    z = at + e; raw += n.nodeValue.slice(s, e);
  }
  return a < 0 ? null : { at: a, len: z - a, raw: raw.slice(0, 300) };
}
const GAP = "\u2063";   // where a formula was in a quote
/** Where `words` are in `all`, ignoring spaces and line breaks (a quote has them between paragraphs, the text nodes don't): [start, end] or null. */
function findLoose(all, words, from = 0) {
  const map = [], hay = [];
  for (let i = 0; i < all.length; i++) if (!/\s/.test(all[i])) { hay.push(all[i]); map.push(i); }
  const nd = words.replace(/＠/g, "@").replace(/\s+/g, "");
  if (!nd) return null;
  const st = map.findIndex(i => i >= from), k = st < 0 ? -1 : hay.join("").indexOf(nd, st);
  return k < 0 ? null : [map[k], map[k + nd.length - 1] + 1];
}
/** The range a mark covers now: at its offset if the words are still there, else where the words are found. */
export function rangeAt(root, a) {
  if (!a || !a.raw) return null;
  const ts = texts(root), all = ts.map(t => t.n.nodeValue).join("");
  let at = a.at, len = a.len || a.raw.length;
  if (a.raw.includes(GAP) || all.slice(at, at + a.raw.length) !== a.raw) {
    // the words on either side of any formula: from the first to the last, found in order
    const bits = a.raw.split(GAP).map(b => b.trim()).filter(b => b.replace(/\s/g, "").length > 1);
    let first = bits.length ? findLoose(all, bits[0]) : null, last = first;
    if (first && bits.length > 1) last = findLoose(all, bits.at(-1), first[1]) || first;
    if (!first) { const bit = (bits[0] || "").slice(0, 40); first = last = bit.replace(/\s/g, "").length > 3 ? findLoose(all, bit) : null; }
    if (!first) return null;
    at = first[0]; len = last[1] - first[0];
  }
  const r = document.createRange(), end = at + len;
  let set = false;
  for (const { n, at: o } of ts) {
    const l = n.nodeValue.length;
    if (!set && at < o + l) { r.setStart(n, at - o); set = true; }
    if (set && end <= o + l) { r.setEnd(n, end - o); return r; }
  }
  return null;
}

/** What a side chat is about, from a range in message `art`: kind "text" (highlighted) or "box" (box: its rectangle, relative to the message). */
export function anchorFromRange(r, art, kind = "text", box = null, words = null) {
  const p = S.byId[art.dataset.key], root = bodyOf(art);
  if (!p || !root) return null;
  const o = r ? offsets(r, root) : null;
  const quote = (words != null ? words : r ? textOf(r.cloneContents()) : "").replace(/\n{3,}/g, "\n\n").trim();
  return { kind, post: p.id, who: whoOf(p), at: o ? o.at : 0, len: o ? o.len : 0, raw: o ? o.raw : "", box, quote, t: Date.now() };
}
/** What a side chat about the whole message holds: the start of what it says. */
function anchorOfMsg(art) {
  const p = S.byId[art.dataset.key], root = bodyOf(art);
  if (!p) return null;
  const all = root ? textOf(root).replace(/\n{3,}/g, "\n\n").trim() : displayText(p);
  return { kind: "msg", post: p.id, who: whoOf(p), at: 0, len: 0, raw: "", box: null, quote: all.length > 600 ? all.slice(0, 600).trimEnd() + " …" : all, t: Date.now() };
}
// The quote under the question in the first message, for the agent. An @ would wake whoever it names (dash.py calls_someone), so it can't stay one.
function quoteBlock(a) {
  if (!a || !a.post) return "";
  const q = (a.quote || "(no text: a picture or figure)").slice(0, 1500).replace(/@/g, "＠");
  return `\n\n> ${HEADS[a.kind] || "About"} ${a.who === "your" ? "the person" : a.who.replace(/'s$/, "")}'s message ${a.post}:\n` + q.split("\n").map(l => "> " + l).join("\n");
}

// ---- opening one in the side panel ----
const OPENQ = new Set();      // threads whose quote is shown in full
let FLASH = null;
const itemOf = (th, main) => ({ chat: th, main, name: tr("Side chat") });

/** Open side thread `th` of `main` in the side panel. */
export function openSideChat(th, { main = btwParent(th) } = {}) {
  if (!main) return;
  const kids = sideChats(main), items = kids.map(t => itemOf(t, main));
  let i = kids.indexOf(th);
  if (i < 0) { items.push(itemOf(th, main)); i = items.length - 1; }
  openPreview(items, i);
}
/** A new side chat about `anchor` (null: about the conversation as a whole), its box ready to type in. */
export function newSideChat(main, anchor) {
  if (!main) return;
  const items = sideChats(main).map(t => itemOf(t, main));
  items.push({ chat: "new", main, name: tr("New side chat"), anchor: anchor || null });
  openPreview(items, items.length - 1);
}
/** The list of main's side chats, with New side chat and Draw a box. */
export function openSideList(main) { if (main) openPreview([{ chat: "list", main, name: tr("Side chats") }], 0); }

let cur = null;   // {it, api, unsub, sig, nodes, fast}
/** Draw item `it` in the panel (preview.js show): api is the panel's head, body, foot and what it can do. */
export function showChat(it, api) {
  if (cur) drop();
  cur = { it, api, sig: "", nodes: new Map(), drafts: null, fast: null };
  api.root.setAttribute("aria-label", tr(it.conv ? "Conversation" : it.chat === "list" ? "Side chats" : "Side chat"));
  api.body.replaceChildren();
  api.body.scrollTop = 0;
  api.foot.replaceChildren();
  api.foot.hidden = it.chat === "list";
  if (it.chat === "list") releaseSide();
  draw(true);
  const fine = !matchMedia("(pointer:coarse)").matches;
  drawFoot(fine);
  cur.unsub = subscribe(() => { if (!api.alive()) { stop(); return; } draw(); drawFoot(); });
  paint();
}
function drop() { if (cur.unsub) cur.unsub(); clearTimeout(cur.fast); cur = null; }
function stop() { if (cur) { drop(); releaseSide(); } paint(); }
/** Where a chat's draft, files and messages on their way are kept: a new side chat's under its conversation's own key. */
const chatKey = it => (it.chat === "new" ? sideKey(it.main) : it.chat);
// The foot is the main chat's own prompt box (composer.js): attach, mention, model, Markdown, drafts and Send work as they do there.
function drawFoot(focus) {
  if (!cur || cur.it.chat === "list") return;
  if (!cur.api.alive()) return stop();
  const { it, api } = cur, kind = it.anchor ? it.anchor.kind : null;
  if (it.chat === "new") sideTail(sideKey(it.main), quoteBlock(it.anchor), it.anchor || null);
  const ph = it.conv ? "Your answer…" : it.chat !== "new" ? "Ask a follow-up…" : kind === "box" ? "Ask about what's in the box…" : kind === "text" ? "Ask about the highlighted text…" : kind === "msg" ? "Ask about this message…" : "Ask a side question…";
  const mine = cur;
  const node = composer({ thread: chatKey(it), update: () => { if (cur === mine) { draw(); drawFoot(); } }, place: "side", placeholder: ph, autofocus: !!focus, onEsc: closePreview });
  if (api.foot.firstChild) morph(api.foot.firstChild, node); else api.foot.append(node);
}
// A new side chat's first message is on the board (composer.js sends it and says where): its mark is kept, wherever the
// panel is by now, and a panel still showing it goes on to its thread.
addEventListener("cp:side", e => {
  const { key, thread, about: an } = e.detail || {};
  if (an) { const { kind, post: pid, who, at, len, raw, box } = an; AN[thread] = { kind, post: pid, who, at, len, raw, box, t: Date.now() }; saveAnchors(); }
  // Another new side chat opened meanwhile (about something else) stays as it is.
  if (!cur || cur.it.chat !== "new" || key !== sideKey(cur.it.main) || JSON.stringify(cur.it.anchor || null) !== JSON.stringify(an || null)) { paint(); return; }
  const it = cur.it, typing = cur.api.foot.contains(document.activeElement);
  moveDraft(key, thread);
  it.chat = thread; it.name = tr("Side chat");
  cur.api.mark(); draw(true); drawFoot(typing); paint();
});

function draw(force) {
  if (!cur || heldStill(() => draw(force), force ? "side-force" : "side")) return;
  if (!cur.api.alive()) return stop();
  const { it, api } = cur;
  const th = it.chat, list = th === "list", d = !list && th !== "new" ? S.threads.get(th) : null, posts = d ? d.posts : [];
  const kids = it.conv ? [] : sideChats(it.main);
  const out = list ? "" : outSig(chatKey(it));
  const key = list ? "" : chatKey(it), nOut = key ? outFor(key).length : 0, mine = key === cur.outKey && nOut > cur.outN; cur.outKey = key; cur.outN = nOut;   // a message just sent here: show it, however far up the reader was (E503)
  const ds = list || th === "new" ? [] : draftsOf(th, posts);
  const sig = [th, S.ver, marksSig(), posts.length, posts.length && posts.at(-1).id, posts.length && (posts.at(-1).text || "").length, out, draftSig(ds), OPENQ.has(th), kids.length, list ? kids.map(t => (S.threads.get(t) || { posts: [] }).posts.length).join() : ""].join("|");
  if (!list && th !== "new") watchDrafts(th);
  if (!force && sig === cur.sig) return;
  cur.sig = sig;
  api.head.replaceChildren(headOf(it, kids));
  const box = api.body, atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
  if (list) { const next = listOf(it, kids); if (box.firstChild) morph(box.firstChild, next); else box.append(next); return; }
  chatOf(it, posts, ds);
  // a waiting item's conversation opens on its question, the messages before it above and the reply box below
  const q = force && it.conv && it.at && cur.nodes.get(it.at);
  if (q && q.node.isConnected) box.scrollTop = Math.max(0, q.node.offsetTop - box.offsetTop - 48);
  else if (atEnd || force || mine) box.scrollTop = box.scrollHeight;
}

// ---- a reply being written here, and the code its run has run, as under the main chat's messages (comms.js syncDrafts) ----
const posted = (a, posts) => a.draft && posts.some(p => p.from === a.name && p.t > now() - 10 * MIN && String(p.text || "").includes(a.draft.text.trim().slice(0, 60)));
function draftsOf(th, posts) {
  const fast = cur.drafts && cur.drafts.th === th ? cur.drafts.ds : [];
  return [...fast.map(f => ({ ...(S.running?.get(f.name) || {}), name: f.name, draft: f.draft, steps: f.steps || [], more: f.more || 0 })),
    ...(S.live ? S.live.agents : []).filter(a => a.alive !== false && a.draft && a.draft.thread === th && !fast.some(f => f.name === a.name)).map(a => ({ ...a, steps: [] }))]   // the live read's steps is a count, not the list
    .map(a => (posted(a, posts) ? { ...a, draft: null } : a)).filter(a => a.draft || (a.steps && a.steps.length));
}
const draftSig = ds => ds.map(a => a.name + ":" + (a.draft ? a.draft.text.length : "-") + ":" + (a.steps || []).map(s => (s.running ? "r" : "d") + (s.out || "").length).join("/")).join();
/** While a question waits for its reply, a reply is being written or an agent works here, read just the drafts several times a second. */
function watchDrafts(th) {
  const mine = cur;
  if (mine.fast || !can("read")) return;
  const wait = () => {
    if (cur !== mine || mine.it.chat !== th) return 0;
    const ps = (S.threads.get(th) || { posts: [] }).posts, last = ps.at(-1);
    if (last && last.from === "person" && last.t > now() - MIN) return 100;
    if ((mine.drafts && mine.drafts.ds.some(x => x.draft)) || (S.live ? S.live.agents : []).some(a => a.alive !== false && a.draft && a.draft.thread === th)) return 200;
    if ((S.live ? S.live.agents : []).some(a => a.alive !== false && a.thread === th) || (mine.drafts && mine.drafts.ds.length)) return 500;
    return 0;
  };
  if (!wait()) { if (mine.drafts) { mine.drafts = null; queueMicrotask(() => { if (cur === mine) draw(); }); } return; }
  const tick = async () => {
    if (cur !== mine || mine.it.chat !== th) return;
    if (!mine.api.alive()) return stop();
    try { const sd = streamDrafts(th), ds = sd !== undefined ? sd : await jget("/api/drafts?steps=1&thread=" + encodeURIComponent(th)); if (cur !== mine || mine.it.chat !== th) return; mine.drafts = { th, ds: Array.isArray(ds) ? ds : [] }; draw(); } catch (e) { /* the 1.5 s poll still carries drafts */ }
    if (cur !== mine) return;
    const ms = wait();
    if (ms) mine.fast = setTimeout(tick, ms);
    else { mine.fast = null; mine.drafts = null; draw(); }
  };
  mine.fast = setTimeout(tick, 0);
}

function headOf(it, kids) {
  if (it.conv) return headConv(it);
  const th = it.chat, i = kids.indexOf(th), f = i >= 0 ? firstOf(th) : null, a = th === "new" ? it.anchor : i >= 0 ? anchorOf(th) : null;
  if (LA()) return headA(it, th, i, f && f.kind ? f : a, f);
  const title = th === "list" ? tr("Side chats") : th === "new" ? tr("New side chat") : f && f.q ? short(f.q.split("\n")[0], 80) : tr("Side chat");
  const fa = f && f.kind ? f : a;
  const about = fa && fa.kind ? `${HEADS[fa.kind]} ${whose(fa.who)}` : th === "list" ? "" : "About the whole conversation";
  const meta = th === "list" ? `${kids.length ? kids.length + " in " : "About "}${short(threadTitle(it.main), 40)}` : [i >= 0 ? `Side chat ${i + 1} of ${kids.length}` : null, i >= 0 && resolved(th) ? "Resolved" : null, about].filter(Boolean).join(" · ");
  const { items, i: at } = cur.api, n = items.length;
  return h("div", { class: "pv-t" },
    th === "list" ? null : button("All side chats", () => openSideList(it.main), { kind: "icon", icon: "bands", size: "s", cls: "pv-files sc-all" }),
    h("b", { class: "pv-badge", "data-kind": "chat" }, i >= 0 ? String(i + 1) : th === "list" ? String(kids.length) : "+"),
    h("div", { class: "pv-n" }, h("span", { class: "pv-fn", title }, title), meta ? h("span", { class: "meta" }, meta) : null),
    n > 1 ? h("span", { class: "pv-nav" },
      button("Previous side chat", () => cur.api.go(-1), { kind: "icon", icon: "chevron", size: "s", cls: "pv-prev" }),
      h("span", { class: "meta" }, `${at + 1} / ${n}`),
      button("Next side chat", () => cur.api.go(1), { kind: "icon", icon: "chevron", size: "s", cls: "pv-next" })) : null,
    i >= 0 ? h("span", { class: "pv-tools" }, doneBtns(th, it.main)) : null,
    endOf(th, i));
}

// A waiting item's conversation (ui/quick.js openConv): its name and project, the item's Later and Not needed, Open the conversation, and the panel's tools.
const CONV_MAX = 60;   // messages drawn: the conversation's own page has the rest
function headConv(it) {
  const th = it.chat, title = threadTitle(th), f = (S.foci && S.foci.tags || {})[th], fo = f && (S.foci.foci || []).find(x => x.id === f);
  return h("div", { class: "pv-t sc-ha sc-conv" },
    h("div", { class: "pv-n" }, h("span", { class: "pv-fn", title }, title), h("span", { class: "meta" }, fo ? fo.name || fo.id : tr("Conversation"))),
    it.tools ? h("span", { class: "pv-tools" }, h("span", { class: "sc-conv-later" }, it.tools())) : null,
    headEnd({ open: h("a", { class: "btn", "data-kind": "icon", "data-size": "s", href: threadHref(th), title: tr("Open the conversation"), "aria-label": tr("Open the conversation") }, icon("open")) }));
}

// The end of a side chat's head, as every panel's (preview.js headEnd): open it as its own conversation (this tab: it is one of
// the person's), Copy link to it on this page (?panel=chat:<id>), Expand, Close. The list and a new chat's box have no address.
const endOf = (th, i) => headEnd({ open: i >= 0 ? h("a", { class: "btn", "data-kind": "icon", "data-size": "s", href: threadHref(th), title: tr("Open as its own conversation"), "aria-label": tr("Open as its own conversation") }, icon("open")) : null,
  link: i >= 0 ? panelLink("chat:" + th) : null });

// Resolve (or Reopen, once resolved) and Delete, in the head of an open side chat.
const doneBtns = (th, main) => resolved(th)
  ? [button("Reopen", () => reopenSideChat(th), { size: "s", kind: "quiet", icon: "undo", cls: "sc-reopen", title: tr("Reopen: show its mark and pin in the chat again") })]
  : [button("Resolve", () => resolveSideChat(th), { kind: "icon", icon: "check", size: "s", cls: "sc-resolve", title: tr("Resolve: hide its mark and pin (it stays under Resolved in the list)") }),
     button("Delete side chat", () => deleteSideChat(th, main), { kind: "icon", icon: "trash", size: "s", cls: "sc-del" })];
// Look A's head, as a chat app's thread view: back to the list, what was asked, whose message it is about, and the panel's tools.
function headA(it, th, i, fa, f) {
  const title = th === "list" ? tr("Side chats") : th === "new" ? tr("New side chat") : f && f.q ? short(f.q.split("\n")[0], 80) : tr("Side chat");
  const meta = th === "list" ? "" : (i >= 0 && resolved(th) ? "Resolved · " : "") + (fa && fa.kind ? "On " + whose(fa.who) : "On the whole conversation");
  return h("div", { class: "pv-t sc-ha" },
    th === "list" ? null : button("All side chats", () => openSideList(it.main), { kind: "icon", icon: "chevron", size: "s", cls: "pv-prev sc-back" }),
    h("div", { class: "pv-n" }, h("span", { class: "pv-fn", title }, title), meta ? h("span", { class: "meta" }, meta) : null),
    i >= 0 ? h("span", { class: "pv-tools" }, doneBtns(th, it.main)) : null,
    endOf(th, i));
}

// The quote at the top, drawn as the chat draws a message (an equation as an equation, not its $$ source); the box's height folds it, Show all opens it.
const quoteOf = q => h("blockquote", { class: "sc-q", "data-own": "", "data-sig": sigOf(q) }, markdown(q));
// The panel's body for one side chat: what it is about, then the messages, drawn as the main chat draws them (ui/message.js).
const GROUP = 10 * MIN;
const sameSource = (a, b) => { const x = postSource(a), y = postSource(b); return (x && x.name + x.how) === (y && y.name + y.how); };
function chatOf(it, posts, ds) {
  const th = it.chat, f = it.conv ? null : th !== "new" ? firstOf(th) : null, a = it.conv ? null : th === "new" ? it.anchor : anchorOf(th);
  const quote = (f && f.quote) || (a && a.quote) || (a && a.raw) || "", kind = (f && f.kind) || (a && a.kind), postId = (f && f.post) || (a && a.post);
  const who = (f && f.who) || (a && a.who) || "";
  const long = quote.length > 280 || quote.split("\n").length > 4;
  const label = kind === "box" ? "In the box" : kind === "msg" ? "About" : kind === "text" ? "Highlighted" : null;
  const key = chatKey(it), pend = outFor(key), box = cur.api.body;
  let wrap = box.firstChild;
  if (!wrap || wrap.dataset.key !== "sc:" + key) {
    cur.nodes.clear();
    wrap = h("div", { class: "sc", "data-key": "sc:" + key, ...dropZone(key) },
      h("div", { class: "sc-top" }),
      h("div", { class: "cm-msgs sc-msgs sc-log", role: "log", "aria-live": "polite", "aria-label": it.conv ? "Messages" : "Side chat messages" }),
      h("div", { class: "sc-after" }));
    box.replaceChildren(wrap);
  }
  const [top, log, after] = wrap.children;
  const show = postId ? () => showInChat(th === "new" ? null : th, postId, a) : null, more = () => { OPENQ.has(th) ? OPENQ.delete(th) : OPENQ.add(th); draw(); };
  if (LA()) morph(top, h("div", { class: "sc-top" },
    quote ? h("section", { class: "sc-about sc-qa", "data-kind": kind, "data-key": "about", "data-open": OPENQ.has(th) ? "" : null },
      quoteOf(quote),
      h("div", { class: "sc-qa-f" },
        long ? h("button", { type: "button", class: "sc-more", onclick: more }, OPENQ.has(th) ? "Show less" : "Show all") : null,
        show ? h("button", { type: "button", class: "sc-more sc-show", onclick: show }, "Show in chat") : null)) : null));
  else morph(top, h("div", { class: "sc-top" },
    kind ? h("section", { class: "sc-about", "data-kind": kind, "data-key": "about", "data-open": OPENQ.has(th) ? "" : null },
      h("div", { class: "sc-about-h" },
        icon(kind === "box" ? "marquee" : kind === "msg" ? "chat" : "pin"),
        h("span", null, `${label} · ${whose(who)}`),
        postId ? h("button", { type: "button", class: "btn sc-show", "data-size": "s", "data-kind": "quiet", onclick: () => showInChat(th === "new" ? null : th, postId, a) }, "Show in chat") : null),
      quote ? quoteOf(quote) : null,
      quote && long ? h("button", { type: "button", class: "sc-more", onclick: () => { OPENQ.has(th) ? OPENQ.delete(th) : OPENQ.add(th); draw(); } }, OPENQ.has(th) ? "Show less" : "Show all") : null)
      : th === "new" ? h("section", { class: "sc-about", "data-kind": "all", "data-key": "about" }, h("div", { class: "sc-about-h" }, icon("chat"), h("span", null, "About this conversation as a whole"))) : null));
  const shown = it.conv ? posts.filter(p => !p.ev).slice(-CONV_MAX) : posts;
  if (it.conv) morph(top, h("div", { class: "sc-top" }, shown.length < posts.filter(p => !p.ev).length
    ? h("p", { class: "meta sc-earlier", "data-key": "earlier" }, "Earlier messages are in ", h("a", { href: threadHref(th) }, "the whole conversation"), ".")
    : !posts.length && !pend.length ? h("p", { class: "meta sc-earlier", "data-key": "earlier" }, "No messages here yet. Your answer starts the conversation.") : null));
  logOf(log, th, shown, f, pend, ds);
  morph(after, h("div", { class: "sc-after" },
    !it.conv && !posts.length && !pend.length && !LA() ? h("div", { class: "sc-empty", "data-key": "empty" },
      h("p", null, kind ? "Ask anything about this part of the conversation." : "Ask anything about this conversation."),
      h("p", { class: "meta" }, "A helper reads the conversation and answers here, so the main chat isn't interrupted. You can keep asking follow-ups.")) : null));
}
/** The messages, then those on their way, then replies being written. A post's node stays (opened folds, a running page) while it says the same. */
function logOf(log, th, posts, f, pend, ds) {
  const want = [], keep = new Set();
  let prev = null, day = null;
  for (let k = 0; k < posts.length; k++) {
    const p = posts[k];
    if (p.ev) continue;
    const d = dayName(p.t);
    if (d !== day) { day = d; prev = null; const id = "d:" + d; let c = cur.nodes.get(id); if (!c) cur.nodes.set(id, c = { node: h("div", { class: "cm-day", "data-key": id }, h("span", null, d)) }); keep.add(id); want.push(c.node); }
    // the first message is the question: its /btw and the quote under it are the card above
    const shown = k === 0 && f ? { ...p, disp: f.q, ...(f.signed ? { reply_to: null } : {}) } : p;
    const cont = !!prev && prev.from === p.from && !p.reply_to && p.t - prev.t < GROUP && prev.men.join() === p.men.join() && sameSource(prev, p);
    prev = p;
    const opts = { showThread: false, cont, side: true };
    const sig = [(p.text || "").length, p.text === undefined ? "" : p.text.slice(-40), cont, (p.files || []).length, p.stopped || "", S.cut[p.id]?.did || "", shown.disp === undefined ? "" : shown.disp.length].join("|");
    let c = cur.nodes.get(p.id);
    if (!c) cur.nodes.set(p.id, c = { sig, node: message(shown, opts) });
    else if (c.sig !== sig) { c.sig = sig; c.node = morph(c.node, message(shown, opts)); }
    else if (OUTSIDE.has(p.from) || S.ver !== c.ver) {   // names and receipts change with no new post (comms.js refreshHead)
      const head = c.node.querySelector(":scope > .msg-h, :scope > .msg-c > .msg-h"), rc = c.node.querySelector(":scope > .msg-rc, :scope > .msg-c > .msg-rc");
      if (head) morph(head, inConversation(th, () => messageHead(shown, opts)));
      if (rc && OUTSIDE.has(p.from)) morph(rc, messageReceipt(shown));
    }
    c.ver = S.ver;
    keep.add(p.id); want.push(c.node);
  }
  const byAsk = shownByAsk(log);   // an answer tapped on a question drawn here shows in the question
  for (const x of pend) if (!byAsk.has(x)) want.push(localMessage(x, actions));
  for (const x of ds) want.push(inConversation(th, () => draftMessage(x)));
  // lay them out in order, moving as little as can be: a moved node loses focus and a frame its page
  const old = new Map([...log.children].filter(n => /^(local|draft):/.test(n.dataset.key || "")).map(n => [n.dataset.key, n]));
  for (let i = 0; i < want.length; i++) {
    const o = old.get(want[i].dataset.key);
    if (o && o !== want[i]) want[i] = morph(o, want[i]);
    if (log.children[i] !== want[i]) log.insertBefore(want[i], log.children[i] || null);
  }
  while (log.children.length > want.length) log.lastElementChild.remove();
  for (const id of [...cur.nodes.keys()]) if (!keep.has(id)) cur.nodes.delete(id);
}

// The list of side chats: one row each, with New side chat and Draw a box above.
function listOf(it, kids) {
  const main = it.main;
  if (LA()) return listA(main, kids);
  const open = kids.filter(t => !resolved(t)), done = kids.filter(resolved);
  return h("div", { class: "sc sc-list" },
    h("div", { class: "sc-acts", "data-key": "acts" },
      button("New side chat", () => newSideChat(main, null), { icon: "plus", size: "s" }),
      button("Draw a box to ask", () => { if (innerWidth < 700) closePreview(); startBox(main); }, { icon: "marquee", size: "s", kind: "quiet" })),
    open.length ? h("ol", { class: "sc-rows", "data-key": "rows" }, open.map(t => {
      const f = firstOf(t) || { q: "" }, d = S.threads.get(t), last = d && d.posts.at(-1);
      return h("li", { "data-key": t }, h("button", { type: "button", class: "sc-row-b", onclick: () => openSideChat(t, { main }) },
        h("b", { class: "sc-num" }, String(kids.indexOf(t) + 1)),
        h("span", { class: "sc-row-t" },
          h("span", { class: "sc-row-q" }, short((f.q || threadTitle(t)).split("\n")[0], 120)),
          f.quote ? h("span", { class: "sc-row-s meta" }, (f.kind === "box" ? "Box: " : f.kind === "msg" ? "Message: " : "“") + short(f.quote.replace(/\s+/g, " "), 90) + (f.kind === "text" ? "”" : "")) : null),
        h("span", { class: "meta sc-row-a" }, last ? ago(last.t) : "")));
    })) : null,
    doneList(main, done),
    kids.length ? null : h("div", { class: "sc-empty sc-how", "data-key": "how" },
      h("p", null, h("b", null, "Ask about part of this conversation, on the side.")),
      h("ul", null,
        h("li", null, "Select some words in a message, then press Side chat (or right-click them)."),
        h("li", null, "Right-click a message and choose Draw a box, to box a table, a formula or part of a picture."),
        h("li", null, "Or start a side chat about the conversation as a whole.")),
      h("p", { class: "meta" }, "A helper answers in the side panel. The main conversation and its agent aren't interrupted, and what you asked about stays marked in the chat.")));
}

// Look A's list: rows as a chat list has them, the latest first; the words asked about in grey under each question.
const lastT = t => { const d = S.threads.get(t), l = d && d.posts.at(-1); return (l && l.t) || firstT(t); };
function listA(main, kids) {
  const open = kids.filter(t => !resolved(t)), done = kids.filter(resolved);
  return h("div", { class: "sc sc-list" },
    h("div", { class: "sc-acts", "data-key": "acts" },
      button("New side chat", () => newSideChat(main, null), { icon: "plus", size: "s", kind: "quiet" }),
      button("Draw a box", () => { if (innerWidth < 700) closePreview(); startBox(main); }, { icon: "marquee", size: "s", kind: "quiet" })),
    open.length ? h("ul", { class: "sc-rows", "data-key": "rows" }, open.sort((a, b) => lastT(b) - lastT(a)).map(t => {
      const f = firstOf(t) || { q: "" }, d = S.threads.get(t), last = d && d.posts.at(-1);
      return h("li", { "data-key": t }, h("button", { type: "button", class: "sc-row-b", onclick: () => openSideChat(t, { main }) },
        h("span", { class: "sc-row-t" },
          h("span", { class: "sc-row-q" }, short((f.q || threadTitle(t)).split("\n")[0], 120)),
          f.quote ? h("span", { class: "sc-row-s meta" }, short(f.quote.replace(/\s+/g, " "), 90)) : null),
        h("span", { class: "meta sc-row-a" }, last ? ago(last.t) : "")));
    })) : h("p", { class: "meta sc-none", "data-key": "how" }, done.length ? "No open side chats." : "Select words in a message, or right-click one, to ask about it here."),
    doneList(main, done));
}
// The resolved side chats, under the open ones: each opens as before, and Reopen puts its mark and pin back in the chat.
function doneList(main, done) {
  if (!done.length) return null;
  return h("section", { class: "sc-done", "data-key": "done", "aria-label": tr("Resolved side chats") },
    h("h3", { class: "meta sc-done-h" }, `Resolved (${done.length})`),
    h("ul", { class: "sc-rows" }, [...done].sort((a, b) => lastT(b) - lastT(a)).map(t => {
      const f = firstOf(t) || { q: "" };
      return h("li", { "data-key": t, "data-done": "" },
        h("button", { type: "button", class: "sc-row-b", onclick: () => openSideChat(t, { main }) },
          h("span", { class: "sc-row-t" },
            h("span", { class: "sc-row-q" }, short((f.q || threadTitle(t)).split("\n")[0], 120)),
            f.quote ? h("span", { class: "sc-row-s meta" }, short(f.quote.replace(/\s+/g, " "), 90)) : null)),
        button("Reopen", () => reopenSideChat(t), { size: "s", kind: "quiet", cls: "sc-reopen" }));
    })));
}

// Show in chat: scroll the conversation to the mark and make it blink.
function showInChat(th, postId, a) {
  const box = document.querySelector("#main .cm-msgs"), art = box && box.querySelector(`article.msg[data-key="${CSS.escape(postId)}"]`);
  if (!art) { jump(postId); return; }
  const r = a && a.raw ? rangeAt(bodyOf(art), a) : null, rr = r && r.getBoundingClientRect(), br = box.getBoundingClientRect();
  const top = rr && rr.height ? rr.top : art.getBoundingClientRect().top;
  box.scrollTop += top - br.top - box.clientHeight / 3;
  FLASH = th || "new"; forcePaint();
  if (!th) { art.setAttribute("data-flash", ""); setTimeout(() => art.removeAttribute("data-flash"), 1800); }
  setTimeout(() => { FLASH = null; forcePaint(); }, 1600);
}

// ---- the marks in the chat: inside each message ----
// Each message's marks sit in a box of their own inside its article (.sc-in, data-ext so a re-render leaves it alone), placed against the
// article: they scroll with the words, so a scroll draws nothing (the person, 11281131e5a7: the boxes must stay anchored on the chat).
let raf = 0;
/** Draw the marks again (soon): after a render, a resize, a new side chat. */
export function paint() { if (!raf) raf = requestAnimationFrame(drawMarks); }
// Each chat redraw asked for the marks again, and each time every marked message was measured: scrolling up a big chat (older
// messages loading) spent 1.5 s of an iPad-paced scroll here (6 Dec). Now they are measured again only when something they hang on
// changed: the side chats or their anchors, the message elements, which one is open or flashing, or a size (the observer: force).
let lastSig = null, force = true;
const forcePaint = () => { force = true; paint(); };
const RCACHE = new Map();   // thread -> {art, n, r}: the range found last time, while the message's text is the same
function marksOf(th, a, art) {
  const root = bodyOf(art);
  if (!root || !a.raw) return null;
  const n = root.textContent.length, c = RCACHE.get(th);
  if (c && c.art === art && c.n === n) return c.r;
  const r = rangeAt(root, a);
  RCACHE.set(th, { art, n, r });
  return r;
}
let ro = null;
const sized = new Set();   // the articles with marks, watched for a change of size (an image loading, the column narrowing)
function drawMarks() {
  raf = 0;
  // under the whiteboard's Write page the chat isn't drawn (content-visibility): measuring it there forced a layout of the whole
  // chat at every pen lift (about 27 ms a stroke on a desktop); the Write page draws them again as it closes (ink/sheet.js closeFocus)
  if (document.documentElement.hasAttribute("data-ink-focus")) return;
  const box = document.querySelector("#main .cm-msgs"), main = here(), want = new Map();
  if (box && main && box.dataset.key === "m:" + main) {
    const pk = previewKey(), open = pk && pk.startsWith("chat:") ? pk.slice(5) : null;
    const used = new Map();
    const add = (th, num, a) => {
      const art = box.querySelector(`article.msg[data-key="${CSS.escape(a.post)}"]`);
      if (!art) return;
      const out = want.get(art) || []; want.set(art, out);
      const ar = art.getBoundingClientRect(), ox = ar.left + art.clientLeft, oy = ar.top + art.clientTop;
      const on = th === open ? "" : null, fl = th === FLASH ? "" : null;
      const r = a.kind !== "msg" ? marksOf(th, a, art) : null;
      const rs = r ? [...r.getClientRects()].filter(x => x.width > 1 && x.height > 1) : [];
      let y = 8;
      if (rs.length) y = rs[0].top - oy;
      if (a.kind === "text") rs.forEach((x, j) => out.push(h("i", { class: "sc-hl", "data-k": `hl:${th}:${j}`, "data-th": th, "data-on": on, "data-flash": fl, style: `left:${x.left - ox}px;top:${x.top - oy}px;width:${x.width}px;height:${x.height}px` })));
      if (a.kind === "box") {
        let L, T, W, H;
        // the box as drawn while the message is as wide as it was; narrower or wider, around its words, or scaled across if it has none
        if (a.box && (Math.abs(a.box.aw - ar.width) < 2 || !rs.length)) { const k = a.box.aw ? ar.width / a.box.aw : 1; L = a.box.x * k; T = a.box.y; W = a.box.w * k; H = a.box.h; }
        else if (rs.length) { L = Math.min(...rs.map(x => x.left)) - 6 - ox; T = Math.min(...rs.map(x => x.top)) - 4 - oy; W = Math.max(...rs.map(x => x.right)) + 6 - ox - L; H = Math.max(...rs.map(x => x.bottom)) + 4 - oy - T; }
        if (L != null) { out.push(h("i", { class: "sc-box", "data-k": "box:" + th, "data-th": th, "data-on": on, "data-flash": fl, style: `left:${L}px;top:${T}px;width:${W}px;height:${H}px` })); y = T; }
      }
      // the pin: at the message's right edge, level with the mark; pins on one message stack so none hides another
      const taken = used.get(art) || []; used.set(art, taken);
      while (taken.some(v => Math.abs(v - y) < 26)) y += 26;
      taken.push(y);
      const f = firstOf(th), n = LA() ? "" : " " + num, label = f && f.q ? `Side chat${n}: ${short(f.q, 80)}` : `Side chat${n}`;
      out.push(h("button", { type: "button", class: "sc-pin", "data-k": "pin:" + th, "data-th": th, "data-n": LA() ? null : String(num), "data-on": on, "data-flash": fl, "data-wait": waitingIn(th) ? "" : null, title: label, "aria-label": label,
        style: `left:${ar.width - 13}px;top:${y - 2}px`, onclick: e => { e.stopPropagation(); openSideChat(th, { main }); } }, LA() ? icon("chat") : null));
    };
    const list = sideChats(main).map((th, k) => [th, k, !resolved(th) && anchorOf(th)]).filter(x => x[2] && x[2].post);
    const sig = [main, open, FLASH, cur && cur.it.chat, ...list.map(([th, k, a]) => { const art = box.querySelector(`article.msg[data-key="${CSS.escape(a.post)}"]`); return th + ":" + k + ":" + a.post + ":" + (art && art.querySelector(":scope > .sc-in") ? 1 : 0) + ":" + (waitingIn(th) ? 1 : 0); })].join("|");
    if (!force && sig === lastSig) return;
    lastSig = sig; force = false;
    list.forEach(([th, k, a]) => add(th, k + 1, a));
    if (open === "new" && cur && cur.it.chat === "new" && cur.it.anchor) add("new", "+", cur.it.anchor);
  }
  for (const [art, out] of want) {
    let w = art.querySelector(":scope > .sc-in");
    if (!w) { w = h("div", { class: "sc-in", "data-ext": "" }); art.append(w); }
    // keep the marks already there: a pin keeps focus and hover
    const had = new Map([...w.children].map(el => [el.dataset.k, el])), keep = new Set();
    for (const n of out) {
      const o = had.get(n.dataset.k);
      if (!o) { w.append(n); continue; }
      keep.add(o);
      for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
      for (const { name } of [...o.attributes]) if (name !== "data-hot" && !n.hasAttribute(name)) o.removeAttribute(name);
      if (o.childElementCount !== n.childElementCount) o.replaceChildren(...n.childNodes);
      o.onclick = n.onclick;
    }
    for (const el of had.values()) if (!keep.has(el)) el.remove();
    if (ro && !sized.has(art)) { sized.add(art); ro.observe(art); }
  }
  for (const w of document.querySelectorAll("#main .sc-in")) if (!want.has(w.parentNode)) w.remove();
  for (const art of sized) if (!want.has(art)) { sized.delete(art); if (ro) ro.unobserve(art); }
}
const waitingIn = th => { const d = S.threads.get(th), l = d && d.posts.at(-1); return !!(l && l.from === "person"); };

// Hovering a pin lights up its mark; a click on highlighted words opens their side chat.
document.addEventListener("pointerover", e => {
  const pin = e.target.closest && e.target.closest(".sc-in .sc-pin"), th = pin ? pin.dataset.th : null;
  for (const el of document.querySelectorAll("#main .sc-in > *")) { const on = !!th && el.dataset.th === th; if (el.hasAttribute("data-hot") !== on) el.toggleAttribute("data-hot", on); }
});
document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button !== 0 || !here() || document.body.hasAttribute("data-sc-box")) return;
  if (!e.target.closest || !e.target.closest("#main .cm-msgs article.msg") || e.target.closest("a,button,input,textarea,summary,[contenteditable]")) return;
  const s = getSelection(); if (s && !s.isCollapsed) return;
  for (const el of document.querySelectorAll("#main .sc-in .sc-hl")) {
    const r = el.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { openSideChat(el.dataset.th, { main: here() }); return; }
  }
});
// A change in the messages draws the marks again; the marks' own changes and the pen's (ink/over.js) don't.
const OWN = ".sc-in,.ink-mark,.ink-live";
const ownNode = n => n.nodeType === 1 && n.matches(OWN);
const ownRec = r => { const t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
  if (t && t.closest(OWN)) return true;
  return r.type === "childList" && [...r.addedNodes].every(ownNode) && [...r.removedNodes].every(n => n.nodeType === 1 && n.matches(".ink-mark,.ink-live")); };
let mo = null, moBox = null;
function watch() {
  const box = document.querySelector("#main .cm-msgs");
  if (box === moBox) return;
  if (mo) mo.disconnect();
  if (ro) ro.disconnect();
  sized.clear();
  moBox = box; mo = null; ro = null;
  if (!box) return;
  mo = new MutationObserver(rs => { if (rs.every(ownRec)) return; RCACHE.clear(); paint(); });
  mo.observe(box, { childList: true, subtree: true, characterData: true });
  let w = -1;
  ro = new ResizeObserver(es => { for (const e of es) if (e.target !== box || Math.round(e.contentRect.width) !== w) { if (e.target === box) w = Math.round(e.contentRect.width); RCACHE.clear(); forcePaint(); return; } });
  ro.observe(box);
}
addEventListener("resize", () => { RCACHE.clear(); paint(); });
addEventListener("previewchange", () => { if (cur && !cur.api.alive()) stop(); else paint(); });
addEventListener("hashchange", () => { closeMenu(); stopBox(); paint(); });
subscribe(() => paint());
/** After the chat view renders (comms.js frame): watch its messages and draw the marks. */
export function sync() { watch(); paint(); }

// ---- the right-click menu on a message ----
let menu = null;
function closeMenu() {
  if (!menu) return;
  const m = menu; menu = null; m.remove();
  removeEventListener("pointerdown", away, true); removeEventListener("keydown", menuKey, true); removeEventListener("scroll", closeOnScroll, true); removeEventListener("blur", closeMenu); removeEventListener("resize", closeMenu);
}
const away = e => { if (menu && !menu.contains(e.target)) closeMenu(); };
const closeOnScroll = e => { if (menu && !menu.contains(e.target)) closeMenu(); };
function menuKey(e) {
  if (!menu) return;
  const all = [...menu.querySelectorAll("[role=menuitem]")], i = all.indexOf(document.activeElement);
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
  if (e.key === "Tab") { e.preventDefault(); return; }
  const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (d) { e.preventDefault(); e.stopPropagation(); all[(i + d + all.length) % all.length].focus(); }
  else if (e.key === "Home" || e.key === "End") { e.preventDefault(); all[e.key === "Home" ? 0 : all.length - 1].focus(); }
}
const item = (label, ic, fn, hint) => h("button", { type: "button", role: "menuitem", class: "menu-i sc-mi", tabindex: -1, onclick: () => { closeMenu(); fn(); } }, icon(ic), h("span", null, label), hint ? h("span", { class: "meta sc-mk" }, hint) : null);
function placeMenu(x, y) {
  document.body.append(menu);
  const w = menu.offsetWidth, ht = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  menu.style.top = Math.max(8, y + ht > innerHeight - 8 ? y - ht : y) + "px";
  addEventListener("pointerdown", away, true); addEventListener("keydown", menuKey, true); addEventListener("scroll", closeOnScroll, true); addEventListener("blur", closeMenu); addEventListener("resize", closeMenu);
  const first = menu.querySelector("[role=menuitem]"); if (first) first.focus({ preventScroll: true });
}
// The pin's own menu (right-click or long-press on it, or the menu key on it): open, resolve or delete its side chat.
function pinMenu(x, y, th) {
  closeMenu();
  const main = here(), f = firstOf(th);
  menu = h("div", { class: "sc-menu menu", role: "menu", "aria-label": tr("Side chat") },
    f && f.q ? h("p", { class: "meta sc-mh" }, short(f.q.split("\n")[0], 46)) : null,
    item("Open", "chat", () => openSideChat(th, { main })),
    item("Resolve", "check", () => resolveSideChat(th), "hides the mark"),
    item("Delete…", "trash", () => deleteSideChat(th, main)));
  placeMenu(x, y);
}
document.addEventListener("contextmenu", e => {
  const pin = !e.shiftKey && e.target.closest && e.target.closest("#main .sc-in .sc-pin");
  if (!pin || !pin.dataset.th || pin.dataset.th === "new") return;
  e.preventDefault();
  const r = pin.getBoundingClientRect();
  pinMenu(e.clientX || r.left, e.clientY || r.bottom + 4, pin.dataset.th);
});
document.addEventListener("keydown", e => {
  if (!(e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) || menu) return;
  const pin = e.target.closest && e.target.closest("#main .sc-in .sc-pin");
  if (!pin || !pin.dataset.th || pin.dataset.th === "new") return;
  e.preventDefault(); e.stopPropagation(); kbAt = performance.now();
  const r = pin.getBoundingClientRect();
  pinMenu(r.left, r.bottom + 4, pin.dataset.th);
}, true);
function openMenu(x, y, art, p) {
  closeMenu();
  const main = here(), sel = selected(), mine = sel && sel.m === art ? sel : null;
  const kids = sideChats(main), onThis = kids.map((t, k) => [t, k + 1]).filter(([t]) => { const a = anchorOf(t); return a && a.post === p.id; });
  const range = mine && mine.r.cloneRange();
  menu = h("div", { class: "sc-menu menu", role: "menu", "aria-label": "Side chat" },
    mine ? [
      // the selection pop-up's two, in its order and words (rich/ask.js)
      item("Ask about this", "reply", () => askQuote(art, mine.text, p.at ? clock(p.at) : "", true)),
      item("Side chat", "chat", () => { newSideChat(main, anchorFromRange(range, art, "text")); getSelection().removeAllRanges(); }),
      item("Copy", "copy", () => navigator.clipboard && navigator.clipboard.writeText(mine.text)),
      h("hr")] : null,
    item("Side chat about this message", "chat", () => newSideChat(main, anchorOfMsg(art))),
    item("Draw a box to ask…", "marquee", () => startBox(main)),
    item("New side chat", "plus", () => newSideChat(main, null)),
    onThis.length ? [h("hr"), h("p", { class: "meta sc-mh" }, "On this message"),
      onThis.map(([t, k]) => { const f = firstOf(t); return item(short((f && f.q) || "Side chat", 46), LA() ? "chat" : "pin", () => openSideChat(t, { main }), LA() ? null : String(k)); })] : null,
    kids.length ? item(`All side chats (${kids.length})`, "bands", () => openSideList(main)) : null,
    h("p", { class: "meta sc-mfoot" }, "Shift + right-click: the browser's menu"));
  placeMenu(x, y);
}
document.addEventListener("contextmenu", e => {
  if (e.shiftKey || e.defaultPrevented || e.pointerType === "touch" || !here() || document.body.hasAttribute("data-sc-box")) return;
  const art = e.target.closest && e.target.closest("#main .cm-msgs article.msg");
  if (!art || e.target.closest("a,img,video,audio,iframe,canvas,input,textarea,[contenteditable],.sc-pin")) return;
  const p = S.byId[art.dataset.key];
  if (!p) return;
  e.preventDefault();
  if (performance.now() - kbAt < 800) return;   // the key already opened it (below)
  if (!e.clientX && !e.clientY) { menuAt(art, p); return; }   // from the keyboard: beside the message, not the page's corner
  openMenu(e.clientX, e.clientY, art, p);
});
// The menu key, or Shift+F10, on a message (or something in it) opens the same menu beside it, or beside the words selected in it.
let kbAt = 0;
function menuAt(art, p) {
  const sel = selected(), r = (sel && sel.m === art ? sel.r : null), rr = r && r.getBoundingClientRect(), ar = art.getBoundingClientRect();
  if (rr && rr.height) openMenu(rr.left, rr.bottom + 4, art, p);
  else openMenu(ar.left + 24, Math.max(ar.top, 0) + 24, art, p);
}
document.addEventListener("keydown", e => {
  if (!(e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) || menu || !here() || document.body.hasAttribute("data-sc-box")) return;
  const art = e.target.closest && e.target.closest("#main .cm-msgs article.msg");
  if (!art || e.target.closest("input,textarea,[contenteditable]")) return;
  const p = S.byId[art.dataset.key];
  if (!p) return;
  e.preventDefault(); kbAt = performance.now();
  menuAt(art, p);
});

// ---- drawing a box over part of the chat ----
let boxing = null;   // {main, hint, drag, x0, y0}
/** Box mode: the next drag over the messages draws a box, and a side chat opens about what is in it. */
export function startBox(main) {
  if (!main || boxing) return;
  closeMenu();
  getSelection().removeAllRanges();
  const hint = h("div", { class: "sc-hint", role: "status" }, icon("marquee"), h("span", null, "Drag a box over what you want to ask about"),
    button("Cancel (Esc)", () => stopBox(), { size: "s", kind: "quiet" }));
  boxing = { main, hint, drag: null };
  document.body.append(hint);
  document.body.setAttribute("data-sc-box", "");
  addEventListener("pointerdown", boxDown, true); addEventListener("keydown", boxKey, true);
}
function stopBox() {
  if (!boxing) return;
  const b = boxing; boxing = null;
  b.hint.remove(); if (b.drag) b.drag.remove();
  document.body.removeAttribute("data-sc-box");
  removeEventListener("pointerdown", boxDown, true); removeEventListener("keydown", boxKey, true);
  removeEventListener("pointermove", boxMove, true); removeEventListener("pointerup", boxUp, true); removeEventListener("pointercancel", boxCancel, true);
}
const boxKey = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopBox(); } };
function boxDown(e) {
  if (!boxing || e.button !== 0 || boxing.hint.contains(e.target)) return;
  const box = e.target.closest && e.target.closest("#main .cm-msgs");
  if (!box) { stopBox(); return; }
  e.preventDefault(); e.stopPropagation();
  boxing.x0 = e.clientX; boxing.y0 = e.clientY;
  boxing.drag = h("div", { class: "sc-drag", style: `left:${e.clientX}px;top:${e.clientY}px;width:0;height:0` });
  document.body.append(boxing.drag);
  addEventListener("pointermove", boxMove, true); addEventListener("pointerup", boxUp, true); addEventListener("pointercancel", boxCancel, true);
}
const rectOf = (e) => ({ left: Math.min(boxing.x0, e.clientX), top: Math.min(boxing.y0, e.clientY), right: Math.max(boxing.x0, e.clientX), bottom: Math.max(boxing.y0, e.clientY) });
function boxMove(e) {
  if (!boxing || !boxing.drag) return;
  e.preventDefault();
  const R = rectOf(e);
  Object.assign(boxing.drag.style, { left: R.left + "px", top: R.top + "px", width: R.right - R.left + "px", height: R.bottom - R.top + "px" });
}
const boxCancel = () => stopBox();
function boxUp(e) {
  if (!boxing) return;
  e.preventDefault(); e.stopPropagation();
  const R = rectOf(e), main = boxing.main;
  stopBox();
  boxSideChat(main, R);
}
/** The message a screen rectangle covers most of (a point: the one under it). */
export function msgUnder(R) {
  const box = document.querySelector("#main .cm-msgs"), small = R.right - R.left < 10 && R.bottom - R.top < 10;
  if (!box) return null;
  let art = null, best = 0;
  for (const m of box.querySelectorAll("article.msg")) {
    const r = m.getBoundingClientRect();
    const ov = small ? (R.left >= r.left && R.left <= r.right && R.top >= r.top && R.top <= r.bottom ? 1 : 0) : Math.max(0, Math.min(r.right, R.right) - Math.max(r.left, R.left)) * Math.max(0, Math.min(r.bottom, R.bottom) - Math.max(r.top, R.top));
    if (ov > best) { best = ov; art = m; }
  }
  return art && S.byId[art.dataset.key] ? art : null;
}
/** A side chat about what a screen rectangle covers (a drawn box, or a loop drawn with the pen: ink/over.js). */
export function boxSideChat(main, R) {
  const art = msgUnder(R), small = R.right - R.left < 10 && R.bottom - R.top < 10;
  if (!art) return;
  if (small) { newSideChat(main, anchorOfMsg(art)); return; }
  const got = wordsIn(art, R), ar = art.getBoundingClientRect();
  const cl = { left: Math.max(R.left, ar.left), top: Math.max(R.top, ar.top), right: Math.min(R.right, ar.right), bottom: Math.min(R.bottom, ar.bottom) };
  const a = anchorFromRange(got.r, art, "box", { x: Math.round(cl.left - ar.left), y: Math.round(cl.top - ar.top), w: Math.round(cl.right - cl.left), h: Math.round(cl.bottom - cl.top), aw: Math.round(ar.width) }, got.text);
  if (a) newSideChat(main, a);
}
// The words whose middle is inside the box (a formula counts whole, as its LaTeX), in reading order, and the range from the first to the last.
export function wordsIn(art, R) {
  const root = bodyOf(art), out = [];
  if (!root) return { r: null, text: "" };
  const inside = r => { const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; return r.width > 0 && x >= R.left && x <= R.right && y >= R.top && y <= R.bottom; };
  const hits = (r) => r.right >= R.left && r.left <= R.right && r.bottom >= R.top && r.top <= R.bottom;
  let first = null, last = null, lastY = null;
  const seenTex = new Set(), rg = document.createRange();
  for (const { n } of texts(root)) {
    rg.selectNodeContents(n);
    if (!hits(rg.getBoundingClientRect())) continue;
    const kx = n.parentElement.closest(".katex");
    if (kx) {
      if (seenTex.has(kx)) continue; seenTex.add(kx);
      const kr = kx.getBoundingClientRect();
      if (!inside(kr)) continue;
      const tex = kx.querySelector('annotation[encoding="application/x-tex"]');
      push(tex ? (kx.closest(".katex-display") ? `$$${tex.textContent}$$` : `$${tex.textContent}$`) : kx.textContent, kr, n, 0, n, n.nodeValue.length);
      continue;
    }
    for (const m of n.nodeValue.matchAll(/\S+/g)) {
      rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
      const r = rg.getBoundingClientRect();
      if (inside(r)) push(m[0], r, n, m.index, n, m.index + m[0].length);
    }
  }
  function push(w, r, sn, so, en, eo) {
    if (lastY != null) out.push(Math.abs(r.top - lastY) > r.height * 0.6 ? "\n" : " ");
    out.push(w); lastY = r.top;
    if (!first) first = [sn, so];
    last = [en, eo];
  }
  let r = null;
  if (first) { r = document.createRange(); r.setStart(first[0], first[1]); r.setEnd(last[0], last[1]); }
  return { r, text: out.join("").replace(/ *\n */g, "\n") };
}
